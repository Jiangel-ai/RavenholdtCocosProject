/**
 * S4-C · 要塞客户端命令层（State 层）—— 乐观更新 + 对账 + 断网重放
 *
 * 接缝（S3 裁定 + S4 扩）：上层（View / Module）只经这里写快照；写命令**只经 transport**，
 * 不再直调权威层。权威层退到两处、且都是"纯函数内核"：
 *   ① 乐观预测（本地立刻可算的那份，03 §0 原则 1「View 只展示、预测用纯函数」）；
 *   ② mock server 内部的真值执行（`State/Transport/FortressMockServer`）。
 * 两处调用的是**同一批函数**，所以"预测"与"裁决"永远不会各写一套规则。
 *
 * 五条硬规则：
 *   1. **零 `cc`、零 IO、零持久化**（本期内存态）；时钟唯一来源是注入的 `now()`，零 `Date.now()`。
 *   2. **乐观先行、权威为准**：写命令立刻落预测态并返回预测结果（UI 立即有反应）；
 *      回执到达后**整体替换**为权威快照（不在乐观态上打补丁——打补丁会让"哪一半生效过"无法判定）。
 *   3. **失败即回滚 + 反馈**（05 §D.4 三分法）：`ok=false` → 状态整体回到权威快照并派发
 *      `SettlementEvent`，由 Module 弹 Toast；`ok=true` 且只是数字变了 → **静默**，不提示。
 *   4. **断网重放**：离线期命令入 pending（带 requestId），恢复后按序重放；
 *      同一 requestId 只生效一次（幂等表在 server 侧，客户端只负责"原样复用键"）。
 *   5. `advanceQueue()` 是**展示态推进**、不是命令：不入 transport、不推进 version
 *      （04 铁律 3 / R-03：倒计时归零不产生状态变更，客户端进入"待确认"展示态）。
 *
 * 已知边界（如实记录，勿当 bug 修）：多条命令在同一同步块里连发时，中间态可能被后到的
 * 首条回执短暂覆盖（最终态一定正确）。M1 的命令都是用户点击驱动的单发，不构成问题；
 * 真要做"命令流水线的中间态一致性"，得等服务端支持 version 向量，属 M3 范围。
 * ⚠ M1 修复轮补充（QA D5）：`handleAck` 已加 `snapshot.fortress.version` 单调判据，
 *   乱序回执不再让状态倒退；但"中间态短暂跳一下"仍可能存在（version 相等时的采纳），
 *   因为 M1 的权威层只给单版本号、不给版本向量。
 */

import type {
    CancelResult,
    ClaimResult,
    CollectResult,
    CommandAck,
    FortressClient,
    FortressCommand,
    FortressContent,
    FortressProjection,
    FortressSnapshot,
    FortressTransport,
    HotspotsDocument,
    ProductionClaimResult,
    ResearchResult,
    SettlementEvent,
    UpgradeResult,
} from '../FortressContracts';
import { createFortressProjection } from '../Simulation/FortressProjection';
import {
    advanceQueue as advanceQueuePure,
    cancelUpgrade,
    claimProduction as claimProductionPure,
    claimUpgrade,
    collectAll,
    researchTech,
    upgradeBuilding,
} from './FortressAuthority';
import { createFortressMockServer } from './Transport/FortressMockServer';
import { createRequestIdFactory } from './Transport/FortressTransport';

export interface FortressClientOptions {
    hotspots: HotspotsDocument;
    content: FortressContent;
    snapshot: FortressSnapshot;
    /** 时钟注入，唯一时间源；每次命令与每次取投影都重新调用（不得缓存结果）。 */
    now(): number;
    /**
     * Transport 实现。缺省 = 本地 mock server（M1 的形态）。
     * M2 接 HTTP 时由装配根传入实现，本文件的其余部分零改动。
     */
    transport?: FortressTransport;
    /** Online only: secure UUIDv4; legacy mock keeps deterministic frq-N for regressions. */
    makeRequestId?: () => string;
}

/** 待确认 / 待重放的命令（requestId 在此固定，重放时原样复用——幂等的全部要求就是这个）。 */
interface PendingCommand {
    /** 单调序号（零时钟）：判定"是否还有更晚的命令在飞"，决定何时落地权威快照。 */
    seq: number;
    requestId: string;
    cmd: FortressCommand;
}

export function createFortressClient(o: FortressClientOptions): FortressClient {
    const content = o.content;
    const hotspots = o.hotspots;
    const transport: FortressTransport = o.transport ?? createFortressMockServer({
        snapshot: o.snapshot,
        content,
        now: o.now,
    });
    const makeRequestId = o.makeRequestId ?? createRequestIdFactory();

    let current: FortressSnapshot = o.snapshot;
    let seqCounter = 0;
    /**
     * 最近一次**被采纳的权威**版本号（M1 修复轮 / QA D5）。
     * 刻意不用 `current.fortress.version` 当基准：乐观预测也会 `version + 1`
     * （权威层 upgrade/cancel/claim 都会推进 version），所以 `current` 可能**领先于**服务端。
     * 用它当基准会把"被拒 → 回滚到服务端真值"（version 相等甚至更小）误判成倒退，
     * 直接废掉 05 §D.4 的失败回滚。基准只能是"我上一次真的采纳过的那个版本"。
     */
    let appliedVersion = o.snapshot.fortress.version;
    const pending: PendingCommand[] = [];
    const handlers: Array<(e: SettlementEvent) => void> = [];
    let flushing = false;

    /** 权威快照 → 展示态：权威只报 status，展示态的"到点即待收取"仍由本地推进（R-03）。 */
    const adopt = (snapshot: FortressSnapshot): void => {
        current = advanceQueuePure({ snapshot, nowMs: o.now() });
    };

    const emit = (event: SettlementEvent): void => {
        for (const h of handlers.slice()) h(event);
    };

    /**
     * 回执处理（唯一出口）：
     *   retryable  → 命令没送达，留在 pending 等重放（不算失败、不弹提示）；
     *   否则       → 出队；**且没有更晚的命令在飞、且回执版本不倒退时**把状态整体替换为
     *                权威快照（= 成功对账 / 失败回滚，两者同一动作）；再按 05 §D.4 派发事件。
     * 事件**永远派发**（失败反馈不能被"还有别的命令在飞"吞掉）。
     *
     * 版本单调（M1 修复轮 / QA D5）：两个条件缺一不可。
     *   · `seq` 判定挡的是「我之后还有命令在飞」——真正的终态以最后一条回执为准；
     *   · `version` 判定挡的是「回执乱序到达」：M1 的 mock 同步执行、物理上不会乱序，
     *     但 `FortressTransport.dispatch` 的契约是 Promise（真异步），M2 接 HTTP 后
     *     两条回执逆序到达就是必现的状态倒退（客户端 version=1、服务端 version=2）。
     *     判据用 `>=` 而不是 `>`：被业务拒绝时服务端 version 未推进（相等），
     *     此时**必须**采纳权威快照——那正是"回滚到服务端真值"的唯一动作。
     *     比较基准是 `appliedVersion`（上次采纳的权威版本），**不是** `current`：
     *     `current` 含乐观态、version 已 +1，用它当基准会把回滚误判成倒退。
     */
    const handleAck = (entry: PendingCommand, ack: CommandAck): void => {
        if (ack.retryable === true) return; // 未送达：留在队列，等 flushPending
        const at = pending.findIndex((p) => p.requestId === entry.requestId);
        if (at >= 0) pending.splice(at, 1);
        const newerInFlight = pending.some((p) => p.seq > entry.seq);
        const ackVersion = ack.snapshot.fortress.version;
        const notARegression = ackVersion >= appliedVersion;
        if (!newerInFlight && notARegression) {
            adopt(ack.snapshot);
            appliedVersion = ackVersion;
        }
        const payload = ack.payload;
        emit({
            requestId: entry.requestId,
            kind: entry.cmd.kind,
            ok: payload !== null && payload.ok === true,
            code: ack.code,
            message: ack.message,
            result: payload,
            replayed: ack.replayed,
        });
    };

    /** 入队 + 乐观落态 + （联网时）立即下发。 */
    const issue = (cmd: FortressCommand, predicted: FortressSnapshot): string => {
        seqCounter += 1;
        const entry: PendingCommand = { seq: seqCounter, requestId: makeRequestId(), cmd };
        pending.push(entry);
        adopt(predicted);
        if (!transport.isOffline()) {
            void transport.dispatch(cmd, entry.requestId).then((ack) => handleAck(entry, ack));
        }
        return entry.requestId;
    };

    /** 预测失败 = 本地前置校验已知必失败：不落态、不发命令、不回滚，但**仍要反馈**（05 §D.4 第二行）。 */
    const emitPredictionFailure = (
        kind: SettlementEvent['kind'],
        failure: { code: SettlementEvent['code']; message: string },
        result: SettlementEvent['result'],
    ): void => {
        emit({
            requestId: '',
            kind,
            ok: false,
            code: failure.code,
            message: failure.message,
            result,
            replayed: false,
        });
    };

    const flushPending = (): number => {
        if (transport.isOffline() || flushing) return 0;
        const queued = pending.slice();
        if (queued.length === 0) return 0;
        flushing = true;
        try {
            for (const entry of queued) {
                void transport
                    .dispatch(entry.cmd, entry.requestId)
                    .then((ack) => handleAck(entry, ack));
            }
        } finally {
            flushing = false;
        }
        return queued.length;
    };

    return {
        getSnapshot(): FortressSnapshot {
            return current;
        },

        /** 每次重建：投影是只读派生值，缓存会让 serverNow 僵死、行态停在开局。 */
        getProjection(): FortressProjection {
            return createFortressProjection(current, content, hotspots, o.now());
        },

        upgrade(buildingId: string): UpgradeResult {
            const predicted = upgradeBuilding({
                snapshot: current, content, buildingId, nowMs: o.now(),
            });
            if (!predicted.ok) {
                emitPredictionFailure('upgrade', predicted, predicted);
                return predicted;
            }
            issue({ kind: 'upgrade', buildingId }, predicted.snapshot);
            return predicted;
        },

        research(techId: string): ResearchResult {
            const predicted = researchTech({
                snapshot: current, content, techId, nowMs: o.now(),
            });
            if (!predicted.ok) {
                emitPredictionFailure('research', predicted, predicted);
                return predicted;
            }
            issue({ kind: 'research', techId }, predicted.snapshot);
            return predicted;
        },

        cancel(queueId: number): CancelResult {
            const predicted = cancelUpgrade({
                snapshot: current, content, queueId, nowMs: o.now(),
            });
            if (!predicted.ok) {
                emitPredictionFailure('cancel', predicted, predicted);
                return predicted;
            }
            issue({ kind: 'cancel', queueId }, predicted.snapshot);
            return predicted;
        },

        claim(queueId: number): ClaimResult {
            const predicted = claimUpgrade({
                snapshot: current, content, queueId, nowMs: o.now(),
            });
            if (!predicted.ok) {
                emitPredictionFailure('claim', predicted, predicted);
                return predicted;
            }
            issue({ kind: 'claim', queueId }, predicted.snapshot);
            return predicted;
        },

        claimProduction(): ProductionClaimResult {
            const predicted = claimProductionPure({ snapshot: current, content, nowMs: o.now() });
            if (!predicted.ok) {
                emitPredictionFailure('claimProduction', predicted, predicted);
                return predicted;
            }
            issue({ kind: 'claimProduction' }, predicted.snapshot);
            return predicted;
        },

        collect(): CollectResult {
            const predicted = collectAll({ snapshot: current, content, nowMs: o.now() });
            if (!predicted.ok) {
                emitPredictionFailure('collect', predicted, predicted);
                return predicted;
            }
            issue({ kind: 'collect' }, predicted.snapshot);
            return predicted;
        },

        /**
         * 队列推进的唯一写入点（契约方法，无参）：时间取注入时钟，返回推进后的快照，
         * 并同步替换内部 `current`。无变更时权威层返回原引用，调用方可用 `!==` 判定是否需要刷新 UI。
         * **不是命令**：不发请求、不推进 version（R-03）。
         */
        advanceQueue(): FortressSnapshot {
            const next = advanceQueuePure({ snapshot: current, nowMs: o.now() });
            if (next !== current) current = next;
            return current;
        },

        setOffline(offline: boolean): void {
            transport.setOffline(offline);
            // 恢复联网 → 按序重放（幂等：同一 requestId 只生效一次）
            if (!offline) flushPending();
        },

        isOffline(): boolean {
            return transport.isOffline();
        },

        pendingCount(): number {
            return pending.length;
        },

        onSettled(handler: (event: SettlementEvent) => void): () => void {
            handlers.push(handler);
            return () => {
                const at = handlers.indexOf(handler);
                if (at >= 0) handlers.splice(at, 1);
            };
        },

        flushPending,
    };
}
