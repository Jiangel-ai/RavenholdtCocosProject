/** P1-B2+C fortress wire adapter: FIFO, global revision, UUIDv4, safe replay.
 * A transport outage/5xx is an UNKNOWN result. Never mint a new requestId for
 * the same operation. Block later commands until the uncertain one resolves.
 */
import { FORTRESS_ERROR_CODES } from '../FortressContracts';
import type { CommandAck, FortressCommand, FortressSnapshot, FortressTransport, FortressErrorCode } from '../FortressContracts';
import type { OnlineFortressBoot, OnlineResponse } from './OnlineFortressGateway';

const ROUTES: Record<FortressCommand['kind'],string>={
    upgrade:'/v1/fortress/upgrade',cancel:'/v1/fortress/upgrade/cancel',
    claim:'/v1/fortress/upgrade/claim',claimProduction:'/v1/fortress/production/claim',
    research:'/v1/fortress/tech/research',collect:'/v1/fortress/collect',
};
function parse(r:OnlineResponse): {code:number;msg:string;data:Record<string,unknown>|null}|null {
    try {
        const o=JSON.parse(r.body) as Record<string,unknown>;
        if (typeof o.code!=='number' || typeof o.msg!=='string') return null;
        return {code:o.code,msg:o.msg,data:o.data && typeof o.data==='object' && !Array.isArray(o.data) ? o.data as Record<string,unknown> : null};
    } catch (_) {return null;}
}
export interface OnlineFortressTransport extends FortressTransport {
    readonly stateRevision: string;
    readonly requestsSent: number;
    /** Pull fresh data after external device mutation, without modifying player assets. */
    refreshSnapshot(): Promise<FortressSnapshot>;
}
export function createOnlineFortressTransport(boot:OnlineFortressBoot): OnlineFortressTransport {
    let revision=boot.stateRevision;
    let last=boot.snapshot;
    let offline=false;
    let sent=0;
    let unresolved: string|null=null;
    let tail:Promise<unknown>=Promise.resolve();
    // Preserve the EXACT first wire payload, including expectedRevision, for every retry.
    const wireBodies=new Map<string,string>();
    const base=boot.session.baseUrl.replace(/\/$/,'');
    const bearer=boot.session.accessToken;
    const wire=boot.wire;
    const retry=(id:string, msg:string): CommandAck=>({requestId:id,code:FORTRESS_ERROR_CODES.INTERNAL,
        message:msg,snapshot:last,payload:null,replayed:false,retryable:true});
    const rejection=(id:string,code:FortressErrorCode,msg:string): CommandAck=>({
        requestId:id,code,message:msg,snapshot:last,
        payload:{ok:false,code,message:msg} as CommandAck['payload'],replayed:false,retryable:false,
    });
    async function fresh():Promise<FortressSnapshot> {
        const response=await wire.send('GET',base+'/v1/fortress/snapshot',bearer,null);
        const env=parse(response);const d=env?.data;
        if (response.status!==200 || env?.code!==0 || !d || !d.snapshot ||
            typeof d.stateRevision!=='string' || d.contentVersion!==boot.contentVersion) {
            throw new Error('ONLINE_RESYNC_FAILED');
        }
        revision=d.stateRevision as string;
        last=d.snapshot as FortressSnapshot;
        return last;
    }
    async function sendOne(cmd:FortressCommand,id:string): Promise<CommandAck> {
        if (offline || unresolved!==null && unresolved!==id) return retry(id,'PENDING_UNCERTAIN_COMMAND');
        const route=ROUTES[cmd.kind];
        const body=wireBodies.get(id) ?? JSON.stringify({requestId:id,expectedRevision:revision,
            expectedContentVersion:boot.contentVersion,cmd});
        if (!wireBodies.has(id)) wireBodies.set(id,body);
        let response:OnlineResponse;
        try { sent++; response=await wire.send('POST',base+route,bearer,body); }
        catch (_) { unresolved=id;return retry(id,'NETWORK_RESULT_UNKNOWN'); }
        // 5xx / invalid envelope are unknown; retry EXACT same request, never a new ID.
        const env=parse(response);
        if (response.status>=500 || env===null) {unresolved=id;return retry(id,'SERVER_RESULT_UNKNOWN');}
        if (response.status===409 && env.code===1002) {
            // Never retry endlessly with an outdated client content table.
            unresolved=null;
            return rejection(id,FORTRESS_ERROR_CODES.CONTENT_VERSION_MISMATCH,env.msg);
        }
        if (response.status===409 && env.code===3001) {
            try { await fresh(); } catch (_) {unresolved=id;return retry(id,'CONFLICT_RESYNC_UNAVAILABLE');}
            unresolved=null;
            return rejection(id,env.code as FortressErrorCode,env.msg);
        }
        if (response.status===401 || response.status===403) {
            // No re-login bypass. Force the caller to acquire a fresh SDK session.
            return rejection(id,env.code===1001?FORTRESS_ERROR_CODES.AUTH_REQUIRED:FORTRESS_ERROR_CODES.INTERNAL,env.msg);
        }
        if (!env.data || typeof env.data.stateRevision!=='string' ||
            !env.data.snapshot || typeof env.data.snapshot!=='object') {
            // Explicit 4xx invalid-input errors are safe terminal rejects; malformed 2xx are unknown.
            if (response.status>=400 && response.status<500) return rejection(id,FORTRESS_ERROR_CODES.INTERNAL,env.msg);
            unresolved=id;return retry(id,'MALFORMED_ACK_UNKNOWN');
        }
        const d=env.data;
        last=d.snapshot as FortressSnapshot;
        revision=d.stateRevision as string;
        unresolved=null;
        const known=new Set<number>(Object.values(FORTRESS_ERROR_CODES) as number[]);
        const code=(known.has(env.code)?env.code:FORTRESS_ERROR_CODES.INTERNAL) as FortressErrorCode;
        return {requestId:id,code,message:env.msg,snapshot:last,
            payload:(d.payload ?? null) as CommandAck['payload'],
            replayed:d.replayed===true,retryable:false};
    }
    return {
        get stateRevision(){return revision;},get requestsSent(){return sent;},
        dispatch(cmd,id){
            // Serialize both initial dispatches and retries, no stale expectedRevision races.
            const work=tail.then(()=>sendOne(cmd,id));
            tail=work.then(()=>undefined,()=>undefined);
            return work;
        },
        fetchSnapshot(id){
            return fresh().then(snapshot=>({requestId:id,code:FORTRESS_ERROR_CODES.OK,
                message:'ok',snapshot,payload:null,replayed:false,retryable:false} as CommandAck),
                ()=>retry(id,'RESYNC_UNAVAILABLE'));
        },
        refreshSnapshot: fresh,
        setOffline(v){offline=v;},isOffline(){return offline;},
    };
}
