/**
 * S1 · 要塞确定性时间推进（Simulation 层）
 *
 * 纯函数：零 `cc` 依赖、零 `Date.now()`、零网络、零随机；时间一律由参数传入。
 * computeSettle 是 golden 单向对齐的唯一公式实现（S1 派工说明 §2.1.1，三方共用）。
 * settleProduction 只负责从快照 + 内容表组装 SettleInput，绝不另写一套公式。
 * 钳制顺序（04 §4.1）不可换：① 时间钳制在先 ② 容量钳制在后。
 */

import { BUILD_QUEUE_STATUS } from '../FortressContracts';
import type {
    FortressSnapshot,
    FortressContent,
    BuildingDef,
    BuildQueueItemDTO,
} from '../FortressContracts';

/** computeSettle 的唯一输入，全部为纯值，不含 Date / cc / 网络。 */
export interface SettleInput {
    lastSettledAt: number;                  // epoch ms
    serverNow: number;                      // epoch ms
    capOfflineMs: number;                   // 离线封顶毫秒数，由调用方算好传入
    produces: Record<string, number>;       // 资源 id -> 每小时产量
    cap: Record<string, number>;            // 资源 id -> 仓储上限
    percentBp: Record<string, number>;      // 资源 id -> 命中乘区之和（bp）
}

export interface SettleResult {
    delta: Record<string, number>;
    capped: Record<string, number>;
    nextLastSettledAt: number;
}

/**
 * 唯一公式（禁止改写）：
 *   elapsed = min(max(serverNow - lastSettledAt, 0), max(capOfflineMs, 0))   // 时间钳制在先
 *   raw     = produces[r] * elapsed / 3600000 * (10000 + percentBp[r]) / 10000
 *   delta   = min(floor(raw), floor(cap[r]))                                  // 容量钳制在后
 *   capped  = max(floor(raw) - delta, 0)
 * 遍历键集合 = Object.keys(produces)；floor 而非 round；cap[r] 缺省视为 0。
 */
export function computeSettle(input: SettleInput): SettleResult {
    const { lastSettledAt, serverNow, capOfflineMs, produces, cap, percentBp } = input;
    // ① 时间钳制在先：先夹住 elapsed，再乘产量
    const elapsed = Math.min(
        Math.max(serverNow - lastSettledAt, 0),
        Math.max(capOfflineMs, 0),
    );
    const delta: Record<string, number> = {};
    const capped: Record<string, number> = {};
    for (const r of Object.keys(produces)) {
        const raw = (produces[r] ?? 0) * elapsed / 3600000
            * (10000 + (percentBp[r] ?? 0)) / 10000;
        const floored = Math.floor(raw);
        // ② 容量钳制在后：cap 缺省视为 0（未声明的资源不产出）
        const d = Math.min(floored, Math.floor(cap[r] ?? 0));
        delta[r] = d;
        capped[r] = Math.max(floored - d, 0);
    }
    return { delta, capped, nextLastSettledAt: serverNow };
}

/**
 * 由快照 + 内容表组装 computeSettle 的输入，公式本身不在这里重写。
 * - produces：Σ 各建筑当前等级 levels[level-1].produces（收取前按旧等级，04 §2.4a，不取 targetLevel）。
 * - percentBp：Σ 已研发科技节点命中该资源的 productionBonus（03 §G.1 加法叠加）。
 * - cap：快照服务端现算的 storageCap（客户端不自行推导）。
 * - capOfflineMs：由调用方按服务端下发的 capOfflineH 换算传入，客户端不推导 ageDays。
 */
export function settleProduction(
    snapshot: FortressSnapshot,
    content: FortressContent,
    serverNow: number,
    capOfflineMs: number,
): SettleResult {
    const defById = new Map<string, BuildingDef>();
    for (const def of content.buildings) defById.set(def.id, def);

    const produces: Record<string, number> = {};
    for (const inst of snapshot.buildings) {
        const def = defById.get(inst.buildingId);
        if (!def) continue;
        const lv = def.levels[inst.level - 1];
        if (!lv || !lv.produces) continue;
        for (const r of Object.keys(lv.produces)) {
            produces[r] = (produces[r] ?? 0) + lv.produces[r];
        }
    }

    const percentBp: Record<string, number> = {};
    const done = new Set(snapshot.tech.done);
    for (const node of content.tech.nodes) {
        if (!done.has(node.id) || !node.productionBonus) continue;
        for (const bonus of node.productionBonus) {
            for (const r of bonus.resourceIds) {
                percentBp[r] = (percentBp[r] ?? 0) + bonus.percentBp;
            }
        }
    }

    return computeSettle({
        lastSettledAt: snapshot.fortress.lastSettledAt,
        serverNow,
        capOfflineMs,
        produces,
        cap: snapshot.storageCap,
        percentBp,
    });
}

/** 队列完成判定：只认 status=进行中 && completeAt<=serverNow，不写建筑等级（04 铁律 3 / R-09）。 */
export function isQueueComplete(item: BuildQueueItemDTO, serverNow: number): boolean {
    return item.status === BUILD_QUEUE_STATUS.IN_PROGRESS && item.completeAt <= serverNow;
}

/**
 * 2C 遗物统御增量：只读取已经完成的科技，不把正在研发算进去。
 * 供远征编队 / 结算 / 遗物分解系统以后接入的单一可测数值口径。
 * 奖励加成为加算 bp（+3600 = +36%），分解乘区基底 10000bp。
 */
export function resolveRelicTechBonuses(content: FortressContent, snapshot: FortressSnapshot): {
    teamRelicSlots: number;
    extraRelicCarryLimit: number;
    expeditionRewardBonusBp: number;
    relicSalvageMultiplierBp: number;
} {
    const done = new Set(snapshot.tech.done);
    let teamRelicSlots = 0;
    let extraRelicCarryLimit = 0;
    let expeditionRewardBonusBp = 0;
    let salvageBp = 0;
    for (const node of content.tech.nodes) {
        if (!done.has(node.id) || node.tree !== 'relic' || node.gameplayBonus === undefined) continue;
        teamRelicSlots += node.gameplayBonus.relicSlots ?? 0;
        extraRelicCarryLimit += node.gameplayBonus.relicCarryLimit ?? 0;
        expeditionRewardBonusBp += node.gameplayBonus.expeditionRewardPercentBp ?? 0;
        salvageBp += node.gameplayBonus.relicSalvagePercentBp ?? 0;
    }
    return {
        teamRelicSlots, extraRelicCarryLimit, expeditionRewardBonusBp,
        relicSalvageMultiplierBp: 10000 + salvageBp,
    };
}
