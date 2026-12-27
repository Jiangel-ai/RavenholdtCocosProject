/** P1-B2+C: authenticated, server-owned fortress bootstrap and catalog contract.
 * Session secrets are memory-only and must come from the real auth SDK; never
 * save bearer/refresh tokens to localStorage. No implicit offline fallback.
 */
import type { FortressContent, FortressSnapshot } from '../FortressContracts';

export interface OnlineResponse { status: number; body: string }
export interface OnlineWire {
    send(method: 'GET'|'POST', url: string, bearer: string, body: string | null): Promise<OnlineResponse>;
}
export interface OnlineFortressSession {
    baseUrl: string;
    accessToken: string;
    /** Optional native secure-UUID port: required on platforms without WebCrypto. */
    uuidV4?: () => string;
    /** Testable wire port; production defaults to XHR with Bearer header. */
    wire?: OnlineWire;
    /** Optional persistent battle outbox. Stores command bytes only, never auth tokens. */
    battleOutbox?: {getItem(key:string):string|null;setItem(key:string,value:string):void};
}
export interface OnlineCatalog {
    contentVersion: number;
    contentReleaseId: string;
    resources: Array<{ id: string; name: string; visible: boolean }>;
    buildings: Array<{ id: string; name: string; maxLevel: number; regionId: string | null }>;
}
export interface OnlineFortressBoot {
    session: OnlineFortressSession;
    wire: OnlineWire;
    snapshot: FortressSnapshot;
    stateRevision: string;
    contentVersion: number;
    catalog: OnlineCatalog;
}
let session: OnlineFortressSession | null = null;
let onlineRequired = false;
/** Release bootstrap MUST set true before creating Fortress.scene. */
export function requireOnlineFortressSession(required=true): void { onlineRequired=required; }
export function isOnlineFortressRequired(): boolean { return onlineRequired; }

export function configureOnlineFortressSession(next: OnlineFortressSession): void {
    if (!next.baseUrl || !/^https:\/\//.test(next.baseUrl) && !/^http:\/\/127\.0\.0\.1(?::\d+)?\/?$/.test(next.baseUrl)) {
        throw new Error('FORTRESS_ONLINE_REQUIRES_HTTPS_OR_LOCAL_LOOPBACK');
    }
    if (!next.accessToken || next.accessToken.length < 32) throw new Error('FORTRESS_ONLINE_AUTH_MISSING');
    session = next;
}
export function clearOnlineFortressSession(): void { session = null; }
export function getOnlineFortressSession(): OnlineFortressSession | null { return session; }

export function secureOnlineRequestId(): string {
    if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
        throw new Error('SECURE_UUID_PROVIDER_UNAVAILABLE: use native Keystore/SDK UUID port');
    }
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 15) | 64; // UUIDv4
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, v => v.toString(16).padStart(2,'0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

export function createOnlineXhrWire(timeoutMs=10000): OnlineWire {
    return { send(method, url, bearer, body): Promise<OnlineResponse> {
        return new Promise((resolve, reject) => {
            if (typeof XMLHttpRequest === 'undefined') { reject(new Error('XHR_UNAVAILABLE')); return; }
            const xhr = new XMLHttpRequest();
            xhr.open(method,url,true);
            xhr.timeout=timeoutMs;
            xhr.setRequestHeader('Authorization','Bearer '+bearer);
            if (body !== null) xhr.setRequestHeader('Content-Type','application/json; charset=utf-8');
            xhr.onload=()=>resolve({status:xhr.status,body:xhr.responseText});
            xhr.onerror=()=>reject(new Error('NETWORK_UNCERTAIN'));
            xhr.ontimeout=()=>reject(new Error('NETWORK_UNCERTAIN'));
            xhr.send(body);
        });
    }};
}
function parseEnvelope(response: OnlineResponse): Record<string, unknown> {
    let decoded: unknown;
    try { decoded=JSON.parse(response.body); } catch (_) { throw new Error('INVALID_SERVER_JSON'); }
    if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) throw new Error('INVALID_SERVER_ENVELOPE');
    const env=decoded as Record<string,unknown>;
    if (response.status<200 || response.status>=300 || env.code!==0) {
        throw new Error(`ONLINE_REQUEST_REJECTED_HTTP_${response.status}_CODE_${String(env.code)}`);
    }
    if (!env.data || typeof env.data !== 'object' || Array.isArray(env.data)) throw new Error('INVALID_SERVER_DATA');
    return env.data as Record<string,unknown>;
}
export async function bootstrapOnlineFortress(s: OnlineFortressSession, local: FortressContent): Promise<OnlineFortressBoot> {
    const wire=s.wire ?? createOnlineXhrWire();
    const base=s.baseUrl.replace(/\/$/,'');
    // Idempotently create the server-owned profile (not a fortress grant).
    const bootstrap=await wire.send('POST',base+'/v1/player/bootstrap',s.accessToken,'{}');
    parseEnvelope(bootstrap);
    // Do not render or enable commands until both authority data AND content catalog match.
    const [state, catalogRaw] = await Promise.all([
        wire.send('GET',base+'/v1/fortress/snapshot',s.accessToken,null),
        wire.send('GET',base+'/v1/fortress/catalog',s.accessToken,null),
    ]);
    const data=parseEnvelope(state);
    const c=parseEnvelope(catalogRaw);
    if (!Array.isArray(c.resources) || !Array.isArray(c.buildings) ||
        typeof c.contentVersion!=='number' || typeof data.contentVersion!=='number') {
        throw new Error('FORTRESS_CATALOG_INVALID');
    }
    const catalog=c as unknown as OnlineCatalog;
    if (catalog.contentVersion!==local.version || data.contentVersion!==local.version) {
        throw new Error('FORTRESS_CONTENT_VERSION_MISMATCH');
    }
    const localResources=new Set(local.resources.map(r=>r.id));
    const localBuildings=new Set(local.buildings.map(b=>b.id));
    if (catalog.resources.some(r=>!localResources.has(r.id)) ||
        catalog.buildings.some(b=>!localBuildings.has(b.id))) {
        throw new Error('FORTRESS_CLIENT_CATALOG_OUTDATED');
    }
    if (!data.snapshot || typeof data.snapshot !== 'object' ||
        !Array.isArray((data.snapshot as FortressSnapshot).buildings) ||
        typeof data.stateRevision !== 'string' || !/^\d+$/.test(data.stateRevision)) {
        throw new Error('FORTRESS_SNAPSHOT_INVALID');
    }
    return {session:s,wire,snapshot:data.snapshot as FortressSnapshot,
        stateRevision:data.stateRevision,contentVersion:catalog.contentVersion,catalog};
}
