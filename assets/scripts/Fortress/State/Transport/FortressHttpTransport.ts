/**
 * S5-A · HTTP Transport（真服务端通道；M2 2D 的落地点）
 *
 * 定位：`FortressTransport` 接缝的**第二个实现**。M1 的实现是 `FortressMockServer`
 * （本地权威内核），本文件把它换成「对 `server/src/fortress/dev_server.py` 发真 HTTP」。
 * 上层（`FortressClient` / `FortressModule` / 全部 View）**零改动**——这正是
 * `State/Transport/FortressTransport.ts` 文件头写的「只加一个文件」。
 *
 * 四条硬规则（与 mock 同口径，缺一条就会出现「换真后才有的 bug」）：
 *   1. **回执形状只有一种**（`CommandAck`）。服务端包络是 `{code,msg,data,serverTime}`，
 *      本文件负责把 `data` 摊平成 ack，其余字段原样保留；形状不合契约 → 明确失败，
 *      绝不「猜一个快照」继续跑（假绿比红灯贵）。
 *   2. **传输失败 ≠ 业务拒绝**：网络错误 / 超时 / 非法 JSON → `retryable=true` + `payload=null`，
 *      客户端把命令留在 pending 里等着重放（04 §2.8 的 5000 同族语义）。反过来，
 *      **HTTP 4xx/5xx 是业务拒绝**（端点不存在、body 不合法）→ `retryable=false`，
 *      让玩家看见失败并把命令出队；若判成 retryable，一条打错的请求会被无限重放。
 *   3. **幂等键由调用方给，本文件只转发**。`collect` 没有独立端点（04 §2.4a 末段：
 *      「collect 没有端点，它是客户端聚合命令」），故这里按契约**扇出**：
 *      逐条 `claim`（子键 `<requestId>/c<queueId>`）+ 一次 `production/claim`（子键 `<requestId>/p`）。
 *      子键确定性派生，所以整条 collect 被重放时，每条子命令都会命中服务端幂等表 → 不重复生效。
 *   4. **快照只有一份真相**：`lastKnown` 只被「服务端回的快照」更新，不被本地预测影响。
 *      传输失败时回给它，客户端据此回滚——这是"失败也回权威真值"的唯一来源。
 *
 * 通道是**注入**的（`HttpChannel`）：产品侧用 `FortressXhrChannel`（Cocos 运行时是浏览器语义），
 * e2e 用 Node 的 http 模块。这样本文件零 IO、零全局对象，可以在 headless 里被直接驱动。
 */

import {
    BUILD_QUEUE_STATUS,
    FORTRESS_ENDPOINTS,
    FORTRESS_ERROR_CODES,
} from '../../FortressContracts';
import type {
    ClaimSuccess,
    CollectSuccess,
    CommandAck,
    FortressCommand,
    FortressErrorCode,
    FortressSnapshot,
    FortressTransport,
    ProductionClaimSuccess,
} from '../../FortressContracts';

// ─────────────────────────────────────────────────────────────────────────────
// 通道（唯一 IO 边界）
// ─────────────────────────────────────────────────────────────────────────────

/** 一次 HTTP 交换的原样结果：状态码 + 响应文本。通道**不解析** JSON（解析归本文件）。 */
export interface HttpExchange {
    status: number;
    body: string;
}

/**
 * HTTP 通道。实现方只做「发出去 / 把回应带回来」，不做业务判断：
 *   · 网络错误 / 超时 → **reject**（由本文件翻译成 retryable 回执）；
 *   · HTTP 层面的非 2xx → **resolve**（那是服务端说的话，不该被吞成"网络错误"）。
 */
export interface HttpChannel {
    send(method: 'GET' | 'POST', url: string, body: string | null): Promise<HttpExchange>;
}

export interface FortressHttpTransportOptions {
    /** 服务端根地址（例 `http://127.0.0.1:8765`），不带尾部斜杠也接受。 */
    baseUrl: string;
    channel: HttpChannel;
    /** 引导快照：客户端装配时手里那一份。传输失败时它会被当作"最后一次已知真值"回给上层。 */
    snapshot: FortressSnapshot;
}

export interface FortressHttpTransport extends FortressTransport {
    /** 当前已知的权威快照（只被服务端回执更新；测试对账用）。 */
    getSnapshot(): FortressSnapshot;
    /** 真发出去的请求数（离线分支不计数）。e2e 用它证明"这一条确实跨了 socket"。 */
    requestCount(): number;
}

// ─────────────────────────────────────────────────────────────────────────────
// 常量
// ─────────────────────────────────────────────────────────────────────────────

const HTTP_STATUS_OK_MIN = 200;
const HTTP_STATUS_OK_MAX = 299;

/** 写命令 → 端点（唯一来源是 `FORTRESS_ENDPOINTS`，本文件不另抄一份路径字符串）。 */
const ENDPOINT_OF_WRITE: Readonly<
    Record<'upgrade' | 'research' | 'cancel' | 'claim' | 'claimProduction', string>
> = {
    upgrade: FORTRESS_ENDPOINTS.UPGRADE,
    research: FORTRESS_ENDPOINTS.TECH_RESEARCH,
    cancel: FORTRESS_ENDPOINTS.UPGRADE_CANCEL,
    claim: FORTRESS_ENDPOINTS.UPGRADE_CLAIM,
    claimProduction: FORTRESS_ENDPOINTS.PRODUCTION_CLAIM,
};

/** collect 的子键分隔符：`<requestId>/c7`、`<requestId>/p`（确定性派生 = 可重放）。 */
const SUB_KEY_SEP = '/';
const SUB_KEY_CLAIM = 'c';
const SUB_KEY_PRODUCTION = 'p';

// ─────────────────────────────────────────────────────────────────────────────
// 小工具（本文件私有的形状守卫）
// ─────────────────────────────────────────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function cloneSnapshot(s: FortressSnapshot): FortressSnapshot {
    return JSON.parse(JSON.stringify(s)) as FortressSnapshot;
}

/** `'POST /fortress/upgrade'` → `{ method:'POST', path:'/fortress/upgrade' }`。 */
function splitSpec(spec: string): { method: 'GET' | 'POST'; path: string } {
    const at = spec.indexOf(' ');
    const method = spec.slice(0, at);
    const path = spec.slice(at + 1);
    if ((method !== 'GET' && method !== 'POST') || path.charAt(0) !== '/') {
        throw new Error(`FORTRESS_ENDPOINT_INVALID: ${spec}`);
    }
    return { method, path };
}

function trimTrailingSlash(s: string): string {
    return s.length > 0 && s.charAt(s.length - 1) === '/' ? s.slice(0, s.length - 1) : s;
}

/** 服务端包络（04 §2）：`{code, msg, data, serverTime}`。 */
interface Envelope {
    code: number;
    msg: string;
    data: unknown;
}

/** 契约里登记过的错误码集合（用于把"服务端回来的数字"收窄成联合类型）。 */
const KNOWN_ERROR_CODES: ReadonlySet<number> = new Set<number>(
    Object.keys(FORTRESS_ERROR_CODES).map(
        (k) => FORTRESS_ERROR_CODES[k as keyof typeof FORTRESS_ERROR_CODES],
    ),
);

/**
 * 包络 code → 契约错误码。
 * 未登记的码收窄为 `INTERNAL`（联合类型不允许塞任意数字），但**不丢证据**：
 * 原始数字会被拼进 message，日志里仍能看到服务端到底回了什么。
 */
function normalizeCode(env: Envelope): { code: FortressErrorCode; message: string } {
    if (KNOWN_ERROR_CODES.has(env.code)) {
        return { code: env.code as FortressErrorCode, message: env.msg };
    }
    return {
        code: FORTRESS_ERROR_CODES.INTERNAL,
        message: `${env.msg} [unregistered code=${env.code}]`,
    };
}

/** 解析包络；形状不合契约返回 null（调用方据此判"服务端没说人话"）。 */
function parseEnvelope(text: string): Envelope | null {
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch (_e) {
        return null;
    }
    if (!isRecord(raw)) return null;
    const code = raw.code;
    if (typeof code !== 'number') return null;
    const msg = typeof raw.msg === 'string' ? raw.msg : '';
    return { code, msg, data: raw.data };
}

/** claim 成功形状守卫：`ok===true` 且带 queueId/buildingId（不同 Success 类型靠字段区分）。 */
function asClaimSuccess(p: CommandAck['payload']): ClaimSuccess | null {
    if (p === null || p.ok !== true) return null;
    const c = p as ClaimSuccess;
    return typeof c.queueId === 'number' && typeof c.buildingId === 'string' ? c : null;
}

/** production/claim 成功形状守卫。 */
function asProductionSuccess(p: CommandAck['payload']): ProductionClaimSuccess | null {
    if (p === null || p.ok !== true) return null;
    const c = p as ProductionClaimSuccess;
    return isRecord(c.settleDelta) && isRecord(c.settleCapped) ? c : null;
}

function accumulate(acc: Record<string, number>, amounts: Record<string, number>): void {
    for (const r of Object.keys(amounts)) {
        acc[r] = (acc[r] ?? 0) + amounts[r];
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// 工厂
// ─────────────────────────────────────────────────────────────────────────────

export function createFortressHttpTransport(
    o: FortressHttpTransportOptions,
): FortressHttpTransport {
    const baseUrl = trimTrailingSlash(o.baseUrl);
    let lastKnown: FortressSnapshot = cloneSnapshot(o.snapshot);
    let offline = false;
    let requests = 0;

    /** 传输失败回执：payload=null + retryable=true（调用方必须重放，不许当业务失败）。 */
    function transportFailure(requestId: string, message: string): CommandAck {
        return {
            requestId,
            code: FORTRESS_ERROR_CODES.INTERNAL,
            message,
            snapshot: cloneSnapshot(lastKnown),
            payload: null,
            retryable: true,
            replayed: false,
        };
    }

    /** 业务拒绝回执（4xx/5xx、包络形状坏、端点未实现）：**不可重试**，重试只会再撞一次。 */
    function rejected(requestId: string, code: FortressErrorCode, message: string): CommandAck {
        return {
            requestId,
            code,
            message,
            snapshot: cloneSnapshot(lastKnown),
            payload: { ok: false, code, message },
            retryable: false,
            replayed: false,
        };
    }

    /** 真发一次（唯一 IO 调用点）。通道 reject 一律折叠成 null = 传输失败。 */
    async function send(
        method: 'GET' | 'POST',
        path: string,
        body: string | null,
    ): Promise<HttpExchange | null> {
        requests += 1;
        try {
            return await o.channel.send(method, baseUrl + path, body);
        } catch (_e) {
            return null;
        }
    }

    /**
     * 写命令的统一出口（collect 除外）：发 → 判 HTTP → 判包络 → 摊平成 ack。
     * 成功时更新 `lastKnown`（失败不更新：服务端没改状态）。
     */
    async function dispatchWrite(
        cmd: FortressCommand,
        requestId: string,
        spec: string,
    ): Promise<CommandAck> {
        const { method, path } = splitSpec(spec);
        const ex = await send(method, path, JSON.stringify({ requestId, cmd }));
        if (ex === null) return transportFailure(requestId, 'network: 请求未送达');
        const env = parseEnvelope(ex.body);
        if (ex.status < HTTP_STATUS_OK_MIN || ex.status > HTTP_STATUS_OK_MAX) {
            // 端点不存在 / body 不合法 / 未实现：业务拒绝，不是网络问题
            if (env === null) {
                return rejected(requestId, FORTRESS_ERROR_CODES.INTERNAL, `http ${ex.status}`);
            }
            const n = normalizeCode(env);
            return rejected(requestId, n.code, n.message);
        }
        if (env === null) return rejected(requestId, FORTRESS_ERROR_CODES.INTERNAL, '包络不是合法 JSON 对象');
        const ack = ackFromData(env, requestId);
        if (ack === null) return rejected(requestId, FORTRESS_ERROR_CODES.INTERNAL, 'data 不是 CommandAck 形状');
        return ack;
    }

    /**
     * 包络 `data` → `CommandAck`。`data` 必须含 `snapshot`（失败回执也要真值，客户端据此回滚）。
     * 注意 `payload` 可能是 null（`fetchSnapshot` / 传输失败），故只校验 snapshot。
     */
    function ackFromData(env: Envelope, requestId: string): CommandAck | null {
        if (!isRecord(env.data)) return null;
        const snapshotRaw = env.data.snapshot;
        if (!isRecord(snapshotRaw)) return null;
        const snapshot = snapshotRaw as unknown as FortressSnapshot;
        const payloadRaw = env.data.payload;
        const payload = (payloadRaw === undefined ? null : payloadRaw) as CommandAck['payload'];
        const replayed = env.data.replayed === true;
        const retryable = env.data.retryable === true;
        const n = normalizeCode(env);
        lastKnown = snapshot;
        return {
            requestId,
            code: n.code,
            message: n.message,
            snapshot: cloneSnapshot(snapshot),
            payload,
            retryable,
            replayed,
        };
    }

    /**
     * 聚合收取的**扇出**实现（04 §2.4a 末段：collect 无端点，是客户端聚合命令）。
     *
     * 顺序固定为「按 queueId 升序逐条 claim → 一次 production/claim」——与
     * `FortressAuthority.collectAll` 同序，因为收取事务内嵌了前置结算（写等级前按旧等级结算并
     * 推进 lastSettledAt），所以两种顺序终态相同，但**同序**才能让双端回执逐字段可比。
     *
     * 任一子命令传输失败 → 整条 collect 回 retryable：客户端会把这条 collect 留在 pending，
     * 恢复后重放；已生效的子命令因幂等表命中而不会重复结算（04 §2 幂等约定）。
     */
    async function collectFanOut(requestId: string): Promise<CommandAck> {
        const targets = lastKnown.buildQueue
            .filter((q) => q.status === BUILD_QUEUE_STATUS.COMPLETE_PENDING_CLAIM)
            .map((q) => q.queueId)
            .sort((a, b) => a - b);

        const claimed: Array<{ queueId: number; buildingId: string; fromLevel: number; toLevel: number }> = [];
        const seen = new Set<number>();
        const settleDelta: Record<string, number> = {};
        const settleCapped: Record<string, number> = {};
        let firstFailure: CommandAck | null = null;

        for (const queueId of targets) {
            const sub = requestId + SUB_KEY_SEP + SUB_KEY_CLAIM + String(queueId);
            const ack = await dispatchWrite({ kind: 'claim', queueId }, sub, ENDPOINT_OF_WRITE.claim);
            if (ack.retryable === true) return ack;          // 未送达：整条 collect 留待重放
            const ok = asClaimSuccess(ack.payload);
            if (ok === null) {
                // 单条失败不中断（与 collectAll 同口径：脏一条不吞掉整轮收益）
                if (firstFailure === null && ack.payload !== null && ack.payload.ok === false) {
                    firstFailure = ack;
                }
                continue;
            }
            if (!seen.has(ok.queueId)) {
                seen.add(ok.queueId);
                claimed.push({
                    queueId: ok.queueId,
                    buildingId: ok.buildingId,
                    fromLevel: ok.fromLevel,
                    toLevel: ok.toLevel,
                });
            }
            accumulate(settleDelta, ok.settleDelta);
            accumulate(settleCapped, ok.settleCapped);
        }

        const prod = await dispatchWrite(
            { kind: 'claimProduction' }, requestId + SUB_KEY_SEP + SUB_KEY_PRODUCTION,
            ENDPOINT_OF_WRITE.claimProduction,
        );
        if (prod.retryable === true) return prod;
        const prodOk = asProductionSuccess(prod.payload);
        if (prodOk === null && firstFailure === null
            && prod.payload !== null && prod.payload.ok === false) {
            firstFailure = prod;
        }
        if (prodOk !== null) {
            accumulate(settleDelta, prodOk.settleDelta);
            accumulate(settleCapped, prodOk.settleCapped);
        }

        // 一条都没成、且手里有具体原因 → 让玩家看见那条原因（否则"点了没反应"）
        if (claimed.length === 0 && prodOk === null && firstFailure !== null) {
            return rejected(requestId, firstFailure.code, firstFailure.message);
        }

        const snapshot = cloneSnapshot(lastKnown);
        const payload: CollectSuccess = {
            ok: true,
            snapshot,
            claimed,
            settleDelta,
            settleCapped,
        };
        return {
            requestId,
            code: FORTRESS_ERROR_CODES.OK,
            message: 'ok',
            snapshot: cloneSnapshot(snapshot),
            payload,
            retryable: false,
            replayed: false,
        };
    }

    return {
        dispatch(cmd: FortressCommand, requestId: string): Promise<CommandAck> {
            if (offline) {
                // 离线：命令**没送达**，不查幂等表、不落态；恢复后由客户端按序重放
                return Promise.resolve(transportFailure(requestId, 'offline'));
            }
            if (cmd.kind === 'collect') return collectFanOut(requestId);
            return dispatchWrite(cmd, requestId, ENDPOINT_OF_WRITE[cmd.kind]);
        },

        async fetchSnapshot(requestId: string): Promise<CommandAck> {
            if (offline) return transportFailure(requestId, 'offline');
            const { method, path } = splitSpec(FORTRESS_ENDPOINTS.SNAPSHOT);
            const ex = await send(method, path, null);
            if (ex === null) return transportFailure(requestId, 'network: 快照拉取失败');
            const env = parseEnvelope(ex.body);
            if (ex.status < HTTP_STATUS_OK_MIN || ex.status > HTTP_STATUS_OK_MAX || env === null) {
                if (env === null) {
                    return rejected(requestId, FORTRESS_ERROR_CODES.INTERNAL, `http ${ex.status}`);
                }
                const n = normalizeCode(env);
                return rejected(requestId, n.code, n.message);
            }
            if (!isRecord(env.data) || !isRecord(env.data.snapshot)) {
                return rejected(requestId, FORTRESS_ERROR_CODES.INTERNAL, '快照包络缺 snapshot');
            }
            lastKnown = env.data.snapshot as unknown as FortressSnapshot;
            const snapshot = cloneSnapshot(lastKnown);
            const n = normalizeCode(env);
            return {
                requestId,
                code: n.code,
                message: n.message,
                snapshot,
                payload: null,
                retryable: false,
                replayed: false,
            };
        },

        setOffline(next: boolean): void {
            offline = next;
        },
        isOffline(): boolean {
            return offline;
        },
        getSnapshot(): FortressSnapshot {
            return lastKnown;
        },
        requestCount(): number {
            return requests;
        },
    };
}
