/**
 * S4-B · 本地权威服务端（State/Transport 层，M1 的 transport 实现）
 *
 * 定位（03 §A.1 的分层 + 04 §5「服务端形态定案 Python」）：
 *   **本文件不是第二套规则**——它只是把 `State/FortressAuthority.ts` 的纯函数
 *   包成「有状态 + 幂等 + 回执」的服务端形态。校验顺序、结算公式、取整、状态机
 *   全部沿用权威层（与 `server/src/fortress/authority.py` 逐条对拍）。
 *   任何人想在这里补一条业务规则，都应该先问：为什么规则不放在权威层？
 *
 * 四项职责（只有这四项）：
 *   1. **幂等表**：以 `(requestId, 命令体指纹)` 为主键（M1 修复轮 / QA D4）。
 *      - 同 requestId + **同体** → 返回首次结果、不重复生效（04 §2 通用约定 / §3.8 idempotency_log）；
 *      - 同 requestId + **不同体** → `2023 IDEMPOTENCY_KEY_REUSED` 明确拒绝（绝不静默回首次结果）；
 *      - 重放时附**当前**权威快照——首次结果 + 最新快照才是"重试安全"的正确语义
 *        （返回旧快照会让客户端对账倒退）。
 *      - 冲突回执**不覆盖**表里的首条记录：首条命令的语义仍然是"这个键属于它"。
 *   2. **时钟注入**：唯一时间源是构造时传入的 `now()`，本文件零 `Date.now()`。
 *   3. **离线标志**：离线时任何 dispatch 都回 `retryable = true`（命令未送达），
 *      由客户端把命令留在 pending 里，恢复后重放（04 §2.8 的 5000 同族语义）。
 *   4. **外部真值变化入口**：`replaceSnapshot()` 模拟「另一台设备改了服务端状态」，
 *      这是乐观对账**回滚分支**的唯一可测入口（否则两端同内核，回滚永远测不到）。
 *
 * 纯 TS：零 `cc`、零 IO、零随机。`dispatch` 返回 Promise 是为了与 M2 的 HTTP 实现同形状
 * （真异步桥），本地实现只是 `Promise.resolve`（微任务），不改变时序语义。
 */

import type {
    CollectResult,
    CommandAck,
    FortressCommand,
    FortressContent,
    FortressErrorCode,
    FortressSnapshot,
    ProductionClaimResult,
    FortressTransport,
} from '../../FortressContracts';
import { FORTRESS_ERROR_CODES } from '../../FortressContracts';
import { commandFingerprint } from './FortressTransport';
import {
    advanceQueue,
    cancelUpgrade,
    claimProduction,
    claimUpgrade,
    collectAll,
    researchTech,
    upgradeBuilding,
} from '../FortressAuthority';

export interface FortressMockServerOptions {
    snapshot: FortressSnapshot;
    content: FortressContent;
    /** 时钟注入（唯一时间源）。每次命令现读，不缓存。 */
    now(): number;
}

export interface FortressMockServer extends FortressTransport {
    /** 当前权威快照（测试对账用；不推进任何状态）。 */
    getSnapshot(): FortressSnapshot;
    /** 模拟服务端真值被别处改变（另一台设备 / 运维修正）：整体替换权威快照。 */
    replaceSnapshot(next: FortressSnapshot): void;
    /** 幂等表里已记录的请求数（验收脚本用它确认"重放命中幂等表"）。 */
    idempotentHits(): number;
}

/** 幂等表条目：只存**首次结果**（payload + code + 命令体指纹），不存快照（快照必须是最新的）。 */
interface IdempotentEntry {
    /** 首次命令的规范形（`commandFingerprint`）；与本次命令不同 = 键被复用 → 2023 */
    fingerprint: string;
    code: FortressErrorCode;
    message: string;
    payload: CommandAck['payload'];
}

/** 深拷贝：快照是纯 JSON DTO（与权威层 `cloneSnapshot` 同一手法）。 */
function cloneSnapshot(s: FortressSnapshot): FortressSnapshot {
    return JSON.parse(JSON.stringify(s)) as FortressSnapshot;
}

export function createFortressMockServer(o: FortressMockServerOptions): FortressMockServer {
    const content = o.content;
    let authoritative: FortressSnapshot = cloneSnapshot(o.snapshot);
    let offline = false;
    let replayHits = 0;
    const idempotency = new Map<string, IdempotentEntry>();

    /** 传输失败回执：payload = null + retryable = true（调用方必须重放，见契约注释）。 */
    function transportFailure(requestId: string, message: string): CommandAck {
        return {
            requestId,
            code: FORTRESS_ERROR_CODES.INTERNAL,
            message,
            snapshot: cloneSnapshot(authoritative),
            payload: null,
            retryable: true,
            replayed: false,
        };
    }

    /**
     * 幂等键冲突回执（同 requestId + 不同命令体）。
     * 语义要点：**不可重试**（重试只会再撞同一个键）、**不改状态**、**不覆盖幂等表首条**，
     * 且必须让客户端看见（ok=false → 05 §D.4「没成功 → 反馈」）。
     * payload 用 `CommandFailure` 形状——它对 Upgrade/Cancel/Claim/ClaimProduction/Collect
     * 五种 Success 联合类型都合法（每种联合里都有失败分支），因此不需要按 kind 分叉。
     */
    function idempotencyConflict(requestId: string, first: string, now: string): CommandAck {
        const message = '幂等键已用于另一条命令：首次=' + first + ' 本次=' + now;
        return {
            requestId,
            code: FORTRESS_ERROR_CODES.IDEMPOTENCY_KEY_REUSED,
            message,
            snapshot: cloneSnapshot(authoritative),
            payload: { ok: false, code: FORTRESS_ERROR_CODES.IDEMPOTENCY_KEY_REUSED, message },
            retryable: false,
            replayed: false,
        };
    }

    /** 把权威层的结果包成回执；成功才推进权威快照（失败绝不写状态）。 */    function settleAck(requestId: string, payload: CommandAck['payload']): CommandAck {
        if (payload === null) {
            return transportFailure(requestId, 'empty payload');
        }
        if (payload.ok === true) {
            authoritative = payload.snapshot;
        }
        return {
            requestId,
            code: payload.ok === true ? FORTRESS_ERROR_CODES.OK : payload.code,
            message: payload.ok === true ? 'ok' : payload.message,
            // 失败也回权威快照：客户端据此**回滚**（不在乐观态上打补丁）
            snapshot: cloneSnapshot(authoritative),
            payload,
            retryable: false,
            replayed: false,
        };
    }

    /** 命令 → 权威层调用。**这里是唯一的业务分派点**，没有第二条规则来源。 */
    function execute(cmd: FortressCommand, requestId: string, nowMs: number): CommandAck {
        switch (cmd.kind) {
            case 'upgrade':
                if (cmd.buildingId === undefined) {
                    return transportFailure(requestId, 'upgrade 缺少 buildingId');
                }
                return settleAck(requestId, upgradeBuilding({
                    snapshot: authoritative,
                    content,
                    buildingId: cmd.buildingId,
                    nowMs,
                }));
            // 研发（M2-2B）：与升级共表但研位独立，`researchTech` 内部按 taskType 分流，
            // 本层只做"命令 → 权威纯函数"的接线，不重复任何校验（校验顺序在权威层，
            // 与 Python 侧逐条对拍；在这里补一条判断就会变成第三处口径）。
            case 'research':
                if (cmd.techId === undefined) {
                    return transportFailure(requestId, 'research 缺少 techId');
                }
                return settleAck(requestId, researchTech({
                    snapshot: authoritative,
                    content,
                    techId: cmd.techId,
                    nowMs,
                }));
            case 'cancel':
                if (cmd.queueId === undefined) {
                    return transportFailure(requestId, 'cancel 缺少 queueId');
                }                return settleAck(requestId, cancelUpgrade({
                    snapshot: authoritative,
                    content,
                    queueId: cmd.queueId,
                    nowMs,
                }));
            case 'claim':
                if (cmd.queueId === undefined) {
                    return transportFailure(requestId, 'claim 缺少 queueId');
                }
                return settleAck(requestId, claimUpgrade({
                    snapshot: authoritative,
                    content,
                    queueId: cmd.queueId,
                    nowMs,
                }));
            case 'claimProduction': {
                const res: ProductionClaimResult = claimProduction({
                    snapshot: authoritative, content, nowMs,
                });
                return settleAck(requestId, res);
            }
            case 'collect': {
                const res: CollectResult = collectAll({
                    snapshot: authoritative, content, nowMs,
                });
                return settleAck(requestId, res);
            }
            default:
                // 未知命令是**代码错**（不是玩家错）：明确失败，别静默当成功
                return transportFailure(requestId, `unknown command: ${String((cmd as { kind: string }).kind)}`);
        }
    }

    return {
        dispatch(cmd: FortressCommand, requestId: string): Promise<CommandAck> {
            if (offline) {
                // 离线：命令**没有送达**。不查幂等表、不落态——恢复后客户端按序重放，
                // 届时才可能命中幂等表（同一 requestId 只生效一次）。
                return Promise.resolve(transportFailure(requestId, 'offline'));
            }
            const fingerprint = commandFingerprint(cmd);
            const hit = idempotency.get(requestId);
            if (hit !== undefined) {
                // 同键不同体 = 客户端复用了一个已经用掉的幂等键：明确拒绝，绝不静默回首次结果
                if (hit.fingerprint !== fingerprint) {
                    return Promise.resolve(idempotencyConflict(requestId, hit.fingerprint, fingerprint));
                }
                // 重放：返回首次结果 + **当前**权威快照；不重复生效（04 §2 幂等约定 / R-06）
                replayHits += 1;
                return Promise.resolve({
                    requestId,
                    code: hit.code,
                    message: hit.message,
                    snapshot: cloneSnapshot(authoritative),
                    payload: hit.payload,
                    retryable: false,
                    replayed: true,
                });
            }
            const nowMs = o.now();
            const ack = execute(cmd, requestId, nowMs);
            // 传输失败不记幂等表：命令没生效过，重放时必须真的执行
            if (ack.retryable !== true) {
                idempotency.set(requestId, {
                    fingerprint,
                    code: ack.code,
                    message: ack.message,
                    payload: ack.payload,
                });
            }
            return Promise.resolve(ack);
        },

        fetchSnapshot(requestId: string): Promise<CommandAck> {
            if (offline) {
                return Promise.resolve(transportFailure(requestId, 'offline'));
            }
            // M1 的 mock 只推进队列（把到点项置"待收取"），不额外结算：
            // 结算的唯一入口是 claimProduction / claim（04 §2.5「领取不引入第二套公式」）。
            authoritative = advanceQueue({ snapshot: authoritative, nowMs: o.now() });
            return Promise.resolve({
                requestId,
                code: FORTRESS_ERROR_CODES.OK,
                message: 'ok',
                snapshot: cloneSnapshot(authoritative),
                payload: null,
                retryable: false,
                replayed: false,
            });
        },

        setOffline(next: boolean): void {
            offline = next;
        },
        isOffline(): boolean {
            return offline;
        },
        getSnapshot(): FortressSnapshot {
            return authoritative;
        },
        replaceSnapshot(next: FortressSnapshot): void {
            authoritative = cloneSnapshot(next);
        },
        idempotentHits(): number {
            return replayHits;
        },
    };
}
