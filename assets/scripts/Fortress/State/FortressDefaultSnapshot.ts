/**
 * S2-A · 离线默认快照构造器（State 层）
 *
 * 纯函数：零 `cc` 依赖、零网络、零文件 IO（content 由调用方传入）。
 * 时间来源：`nowMs` 由调用方注入（缺省才取 `Date.now()`）——S3.5 起 lastSettledAt 与
 * stamina.lastRegenAt 共用一个构造时刻，qa 双语言对拍注入固定毫秒值后两版全字段 diff=0；
 * 离线假快照无乐观锁语义（version 恒 0）。
 *
 * 口径来源（负责人裁定，2026-11-08，S2_派工与契约说明.md §2.2）：
 *   1. fortress.level = 9：使 MI04（解锁 8）已解锁、RE02（解锁 10）锁定，
 *      一份快照天然覆盖「已解锁 / 未解锁」两态。
 *   2. buildings[] 按 content 逐栋生成；未达解锁等级的建筑（RE02）不进 buildings[]——
 *      即派工说明所说「level = 0, unlocked = false」的落地形态：模型 1 下
 *      「有实例即已解锁且 level >= 1，不存在 level = 0 的建筑实例」
 *      （FortressContracts.ts BuildingInstanceDTO 头注 / 04 §2.3 不变量 +
 *      DDL `CHECK (level >= 1)`），且 FortressProjection.viewsOf 对缺失实例
 *      恰好派生 level = 0 + unlocked = false → LOCKED 行。若把 level=0 实例
 *      放进 buildings[]，投影会判定为已解锁且 UPGRADABLE，破坏锁定行语义。
 *   3. maxLevel 不进快照：BuildingInstanceDTO 无该字段，投影从
 *      content.buildings[].maxLevel 读取（04 §2.1 buildings 仅 {buildingId, level}）。
 *   4. storageCap / capOfflineH 按公式从 content 推导，不写死结果值；
 *      content 未携带的公式输入一律按 0 退化（「退化单来源」口径，
 *      客户端 TS 与服务端 Python 双端必须按同一规则实现，见各段注释）。
 */

import type {
    FortressContent,
    FortressSnapshot,
    BuildingInstanceDTO,
} from '../FortressContracts';

/** 派工 §2.2 裁定的离线快照要塞等级（口径常量：MI04 解锁 8 ≤ 9 < RE02 解锁 10）。 */
const OFFLINE_FORTRESS_LEVEL = 9;

/** 02 §3.4 离线封顶 5 段曲线的段 1 静态值（账号 0~<1 天）：Cap_seg = 6h。
 *  ageDays 不是 content 的输入字段，离线假快照按派工「段 1」取该静态值。 */
const OFFLINE_CAP_SEG1_HOURS = 6;

/** 仓储上限公式（04 §2.1 / 02 §4）的取整粒度：round5 只作用于最终值、只取一次
 *  （02 §4.3：中途各自取整会造成双端各差 5 点的漂移）。 */
const CAP_ROUND_STEP = 5;

function round5(v: number): number {
    return Math.round(v / CAP_ROUND_STEP) * CAP_ROUND_STEP;
}

// ─────────────────────────────────────────────────────────────────────────────
// 以下机器键/常量来源见各处注释；契约未导出 id 常量，故不在此引用建筑 id。
// （storageCap 推导锚经负责人裁定为 fortress.level，无需按 id 查建筑实例。）
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 构造离线默认快照（无存档时主城与列表页的数据源）。
 * 服务端 Python 版（server/src/fortress/default_snapshot.py，S2-C）必须与本函数
 * 逐字段同口径，qa 按 run-fortress-content-validate.ts 做双语言对拍。
 */
export function createDefaultOfflineSnapshot(
    content: FortressContent,
    nowMs?: number,
): FortressSnapshot {
    // ── 1. buildings：逐栋按 unlockRequires.fortressLevel 生成 ──────────────
    //    fortressLevel 缺省 = 无门槛 = 任意要塞等级（含 0）即满足；
    //    ≤ 9 → level 1（Lv1 = 解锁即建成，不占队列，04 §2.3）；
    //    > 9 → 不建实例（level = 0 / unlocked = false 的语义形态，见文件头注 2）。
    const buildings: BuildingInstanceDTO[] = [];
    for (const def of content.buildings) {
        const unlockAt = def.unlockRequires.fortressLevel ?? 0;
        if (unlockAt > OFFLINE_FORTRESS_LEVEL) continue;
        buildings.push({ buildingId: def.id, level: 1 });
    }

    // ── 2. storageCap：Cap_r = round5( [Base_r + Inc_r × (HL − 1)]
    //        + [C_r × W²] × (1 + k_cap) )（04 §2.1 双来源公式 / 02 §4）。
    //    推导锚（负责人裁定，2026-11-08）：HL = fortress.level（本快照即
    //    OFFLINE_FORTRESS_LEVEL = 9，Inc × 8）——不用快照内 HL01 实例等级。
    //    原话理由：假快照中「HL01.level == fortress.level」载体不变量本就不成立
    //    （离线假快照的简化所致），M2 接真存档后自然一致；离线快照的推导锚
    //    统一用 fortress.level。本快照结果：wood 11400 / stone 7000 /
    //    material 4400 / soul 2200 / gold 18000（与 server 版逐值一致，qa 对拍为准）。
    //    「退化单来源」口径——content 未携带的公式输入一律取 0（双端同规则）：
    //      · C_r（粮仓每级仓储增量，01 §1.3.6 / 02 §4.2：木材 500 / 石料 367 /
    //        建材 300 / 灵魂 200）不在 fortress_content.json 中，且 S2 冻结三源
    //        禁止改数据 → 粮仓项取 0，公式退化为单来源（04 §2.1「未解锁粮仓时
    //        该级取 0 退化」的同形退化）；
    //      · k_cap（深窖 I/II/III + 遗物「粮囤」乘区）依赖 tech.done 与遗物系统，
    //        本快照 tech.done = [] 且 content 无深窖节点、无遗物字段 → k_cap = 0。
    //    Base_r / Inc_r 来自 content.resources，锚来自 OFFLINE_FORTRESS_LEVEL，零魔法数。
    const storageCap: Record<string, number> = {};
    for (const res of content.resources) {
        const hallTerm = res.capBase + res.capIncPerKeepLevel * (OFFLINE_FORTRESS_LEVEL - 1);
        const granaryTerm = 0; // C_r 不在 content（见上），粮仓项退化取 0
        const kCap = 0;        // tech.done 为空且 content 无深窖/遗物字段（见上）
        storageCap[res.id] = round5(hallTerm + granaryTerm * (1 + kCap));
    }

    // ── 3. capOfflineH：Cap_offline(ageDays, W) = Cap_seg(ageDays) + 12min × W
    //        + techOfflineCap（04 §4.1 / 02 §3.4，分钟）。
    //    「退化单来源」口径（同段 2）：
    //      · Cap_seg：ageDays 不是 content 输入，离线假快照按段 1 静态值取
    //        OFFLINE_CAP_SEG1_HOURS（02 §3.4：0~<1 天 = 6h）；
    //      · 12min × W：粮仓每级离线封顶增量（01 §1.3.6 D-20 ②）不携带于 content → 0；
    //      · techOfflineCap：content.tech.nodes 无离线封顶科技且 tech.done = [] → 0。
    const granaryOfflineTermH = 0; // 12min/级 不在 content（见上），退化取 0
    const techOfflineCapH = 0;     // content 无离线封顶科技且 tech.done 为空
    const capOfflineH = OFFLINE_CAP_SEG1_HOURS + granaryOfflineTermH + techOfflineCapH;

    // ── 4. resources：新档零存量。离线快照 lastSettledAt = 构造时刻、无历史结算，
    //    content 也没有「初始资源」字段，任何非零初始量都无推导来源 → 全 0。
    const resources: Record<string, number> = {};
    for (const res of content.resources) resources[res.id] = 0;

    // ── 5. queueSlots：base 从 content 读；付费扩展 / 月卡是 service 层权益解析
    //    结果（04 §2.1 / §3.9），离线默认快照无任何权益 → 0，total 随之推导。
    const base = content.fortress.queueSlots.base;
    const paidExt = 0;
    const monthlyCard = 0;
    /** 构造时刻只取一次：lastSettledAt 与 stamina.lastRegenAt 必须同锚（否则首屏体力进度会差一拍）。
     *  nowMs 可注入（qa 双语言对拍用固定毫秒，两版全字段 diff=0）；不传才走真实时钟。 */
    const snapshotNow = nowMs ?? Date.now();

    return {
        fortress: {
            level: OFFLINE_FORTRESS_LEVEL,
            version: 0, // 离线假快照无乐观锁语义（派工 §2.2）
            lastSettledAt: snapshotNow,
        },
        storageCap,
        capOfflineH,
        queueSlots: { base, paidExt, monthlyCard, total: base + paidExt + monthlyCard },
        resources,
        // ── 6. stamina：新档体力取「普通用户上限」（content.stamina.capBase）。
        //    与 resources 全 0 不同：体力是节奏资源不是存量，新账号起步满体力是行业默认；
        //    这里不写 150，只读 capBase —— 改数值只改 content。
        //    cards 为空 = 未持卡，因此上限不加成；lastRegenAt 取构造时刻（满体力不累积，见投影）。
        stamina: { current: content.stamina.capBase, lastRegenAt: snapshotNow, cards: {} },
        buildings,
        buildQueue: [],
        tech: { done: [], researching: [] },
    };
}
