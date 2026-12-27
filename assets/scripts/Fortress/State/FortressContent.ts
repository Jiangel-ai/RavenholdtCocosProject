/**
 * S1 · 内容表类型守卫（State 层）
 *
 * 纯函数：零 `cc` 依赖、零 `Date.now()`、零网络、零随机。
 * 实现 03 §G.2 的前 4 条校验规则；校验通过后在类型守卫语义下把 unknown 断言为 FortressContent。
 * propertyId 白名单与六通道来自 03 §F.2（契约未单独导出值常量，故在此按文档落地）。
 */

import type {
    FortressContent,
    ProductionCurveDef,
    ResourceDef,
    BuildingDef,
    BuildingLevelDef,
    TechNodeDef,
    ModifierDef,
} from '../FortressContracts';
import { LIBRARY_BUILDING_ID } from '../FortressContracts';

// ── 通用类型守卫 ────────────────────────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isSafeInt(v: unknown): v is number {
    return typeof v === 'number' && Number.isSafeInteger(v);
}

function isString(v: unknown): v is string {
    return typeof v === 'string';
}

function isStringArray(v: unknown): v is string[] {
    return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

// ── 03 §F.2 属性 ID 白名单 ──────────────────────────────────────────────────

const CHANNELS: readonly string[] = [
    'physical', 'holy', 'fire', 'blood', 'abyss', 'bone',
];

/** 允许的精确 propertyId；分通道形式在下面循环展开后并入。 */
const ALLOWED_PROPERTY_IDS = new Set<string>([
    'stat.maxHp', 'stat.atk', 'stat.def', 'stat.matk', 'stat.mdef',
    'damage.outgoing', 'damage.incoming', 'heal.received',
]);
for (const ch of CHANNELS) {
    ALLOWED_PROPERTY_IDS.add(`resist.${ch}`);
    ALLOWED_PROPERTY_IDS.add(`damage.outgoing.${ch}`);
    ALLOWED_PROPERTY_IDS.add(`damage.incoming.${ch}`);
}

const ALLOWED_OPERATIONS = new Set<string>(['add_flat', 'add_percent_bp']);

/** 白名单是封闭集合，排除项（stat.moveRange/actionCount/moveCount、control.resist.*、capability.*）
 *  本就不在集合内；此处再显式拒绝一次，便于评审时对照 03 §F.2 拒绝列表。 */
function isAllowedPropertyId(pid: string): boolean {
    if (pid === 'stat.moveRange' || pid === 'stat.actionCount' || pid === 'stat.moveCount') return false;
    if (pid.startsWith('control.resist.') || pid.startsWith('capability.')) return false;
    return ALLOWED_PROPERTY_IDS.has(pid);
}

/** 规则 4：propertyId 在白名单内、operation 在枚举内、value 为非零 safe integer。 */
function isModifier(v: unknown): v is ModifierDef {
    if (!isRecord(v)) return false;
    if (!isString(v.propertyId) || !isAllowedPropertyId(v.propertyId)) return false;
    if (!isString(v.operation) || !ALLOWED_OPERATIONS.has(v.operation)) return false;
    return isSafeInt(v.value) && v.value !== 0;
}

function isModifierArray(v: unknown): boolean {
    return Array.isArray(v) && v.every(isModifier);
}

/** 规则 2：cost 的资源 id 必须存在，数量为正 safe integer（消耗永远是整数点）。 */
function isPositiveAmountRecord(v: unknown, resourceIds: Set<string>): boolean {
    if (!isRecord(v)) return false;
    for (const k of Object.keys(v)) {
        if (!resourceIds.has(k)) return false;
        const amt = v[k];
        if (!isSafeInt(amt) || amt <= 0) return false;
    }
    return true;
}

/**
 * 规则 2'：产出率是**小数**（02 §3.1 的 69.12 / 421.92 这类），故只要求「正且有限」。
 * 不能沿用 `isPositiveAmountRecord`：那会把 Lv2 的 69.12 判成非法，整张表进不来。
 * 上界仍取 safe integer 的量级，防止 JSON 里塞进 1e300 这种"看起来是数字"的脏值。
 */
function isPositiveRateRecord(v: unknown, resourceIds: Set<string>): boolean {
    if (!isRecord(v)) return false;
    for (const k of Object.keys(v)) {
        if (!resourceIds.has(k)) return false;
        const rate = v[k];
        if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return false;
        if (rate > Number.MAX_SAFE_INTEGER) return false;
    }
    return true;
}

// ── 各段结构校验 ────────────────────────────────────────────────────────────

function isResourceDef(v: unknown): v is ResourceDef {
    if (!isRecord(v)) return false;
    return isString(v.id) && isString(v.name)
        && isSafeInt(v.capBase) && isSafeInt(v.capIncPerKeepLevel)
        && typeof v.visible === 'boolean';
}

function isFortressBlock(v: unknown): boolean {
    if (!isRecord(v)) return false;
    const slots = v.buildingSlots;
    if (!Array.isArray(slots)) return false;
    for (const s of slots) {
        if (!isRecord(s) || !isSafeInt(s.keepLevel) || !isSafeInt(s.slots)) return false;
    }
    const qs = v.queueSlots;
    if (!isRecord(qs)) return false;
    if (!isSafeInt(qs.base) || !isSafeInt(qs.paidExtMax) || !isSafeInt(qs.monthlyCardBonus)) {
        return false;
    }
    // 产出率曲线（02 §3.1）：必须有，且 constantBp > 0。
    // 缺了它 → 生产建筑要么零产出、要么得在别处再写一套公式，两种都是"数字看起来对"的坑。
    const pc = v.productionCurve;
    if (!isRecord(pc)) return false;
    if (!isSafeInt(pc.constantBp) || pc.constantBp <= 0) return false;
    if (!isSafeInt(pc.linearBp) || !isSafeInt(pc.quadraticBp)) return false;
    return true;
}

function isBuildingLevelDef(v: unknown, resourceIds: Set<string>): v is BuildingLevelDef {
    if (!isRecord(v)) return false;
    if (!isSafeInt(v.level)) return false;
    if (v.buildDurationSec !== undefined
        && (!isSafeInt(v.buildDurationSec) || v.buildDurationSec <= 0)) return false;
    if (v.cost !== undefined && !isPositiveAmountRecord(v.cost, resourceIds)) return false;
    if (v.produces !== undefined && !isPositiveRateRecord(v.produces, resourceIds)) return false;
    if (v.bonus !== undefined) {
        if (!isRecord(v.bonus)) return false;
        if (v.bonus.modifiers !== undefined && !isModifierArray(v.bonus.modifiers)) return false;
    }
    return true;
}

/** 规则 2：levels 连续 1..maxLevel 无缺口；Lv1 可省 cost/duration，Lv>=2 必填。 */
function isBuildingDef(v: unknown, resourceIds: Set<string>): v is BuildingDef {
    if (!isRecord(v)) return false;
    if (!isString(v.id) || !isString(v.name)) return false;
    if (!isSafeInt(v.maxLevel) || v.maxLevel < 1) return false;

    const ur = v.unlockRequires;
    if (!isRecord(ur)) return false;
    if (ur.fortressLevel !== undefined && !isSafeInt(ur.fortressLevel)) return false;
    if (ur.buildingId !== undefined && !isString(ur.buildingId)) return false;
    if (ur.level !== undefined && !isSafeInt(ur.level)) return false;

    // 产出基线（只有 5 座生产建筑有）：资源 id 存在、速率为正有限数
    if (v.production !== undefined && !isPositiveRateRecord(v.production, resourceIds)) return false;

    const levels = v.levels;
    if (!Array.isArray(levels) || levels.length !== v.maxLevel) return false;
    for (let i = 0; i < levels.length; i++) {
        const lv = levels[i];
        if (!isBuildingLevelDef(lv, resourceIds)) return false;
        if (lv.level !== i + 1) return false;    // 连续无缺口
        const isFirstLevel = i === 0;
        if (!isFirstLevel && (lv.cost === undefined || lv.buildDurationSec === undefined)) {
            return false;                        // Lv>=2 必填
        }
    }
    return true;
}

function isTechNodeDef(v: unknown, resourceIds: Set<string>): v is TechNodeDef {
    if (!isRecord(v)) return false;
    if (!isString(v.id) || !isString(v.tree) || !isSafeInt(v.tier)) return false;
    if (v.tier < 1) return false;
    // name / effect 是 2B 面板的**唯一文案来源**（面板不拼中文，见 05 §K 的文案纪律）。
    // 允许缺失会让面板出现"无名节点"，玩家只能看到一个 id——那不是降级，是坏档。
    if (!isString(v.name) || v.name.length === 0) return false;
    if (!isString(v.effect) || v.effect.length === 0) return false;
    if (!isStringArray(v.requires)) return false;
    if (!isSafeInt(v.researchDurationSec) || v.researchDurationSec <= 0) return false;
    if (!isPositiveAmountRecord(v.cost, resourceIds)) return false;
    // requiresBuilding：01 §4.1 的"职业强化 T4/T5 需黯蚀实验室 Lv10"与 EF-09 的
    // "需炼金花园 Lv10"。形状在这里校验，引用与量值在 parseFortressContent 里（需要 buildingIds）。
    if (v.requiresBuilding !== undefined) {
        if (!isRecord(v.requiresBuilding)) return false;
        if (!isString(v.requiresBuilding.buildingId)) return false;
        if (!isSafeInt(v.requiresBuilding.level) || v.requiresBuilding.level < 1) return false;
    }
    // productionBonus 属规则 9（不在前 4 条），此处仅做形状校验，不校验引用与量值
    if (v.productionBonus !== undefined) {
        if (!Array.isArray(v.productionBonus)) return false;
        for (const p of v.productionBonus) {
            if (!isRecord(p) || !isStringArray(p.resourceIds) || !isSafeInt(p.percentBp)) return false;
        }
    }
    if (v.modifiers !== undefined && !isModifierArray(v.modifiers)) return false;
    if (v.gameplayBonus !== undefined) {
        if (!isRecord(v.gameplayBonus)) return false;
        const allowed = new Set(['relicSlots', 'relicCarryLimit', 'expeditionRewardPercentBp', 'relicSalvagePercentBp']);
        for (const [key, value] of Object.entries(v.gameplayBonus)) {
            if (!allowed.has(key) || !isSafeInt(value) || value < 0) return false;
        }
    }
    return true;
}

function isTechBlock(v: unknown, resourceIds: Set<string>): v is FortressContent['tech'] {
    if (!isRecord(v)) return false;
    const trees = v.trees;
    if (!Array.isArray(trees) || trees.length === 0) return false;
    for (const t of trees) {
        if (!isRecord(t) || !isString(t.id) || !isString(t.name)) return false;
    }
    // tierUnlock（01 §4.1「T1@Lv1 / T2@Lv4 / T3@Lv8 / T4@Lv12 / T5@Lv16」）：
    // 层级 → 图书馆等级。缺这一块就只能把映射写死在代码里，而那会让「改解锁等级」
    // 变成一次代码改动（数值表的核心作用就是让这类调整只改数据）。
    const tierUnlock = v.tierUnlock;
    if (!Array.isArray(tierUnlock) || tierUnlock.length === 0) return false;
    for (const t of tierUnlock) {
        if (!isRecord(t) || !isSafeInt(t.tier) || !isSafeInt(t.libraryLevel)) return false;
        if (t.tier < 1 || t.libraryLevel < 1) return false;
    }
    const rslots = v.researchSlotsByLibraryLevel;
    if (!Array.isArray(rslots) || rslots.length === 0) return false;
    for (const s of rslots) {
        if (!isRecord(s) || !isSafeInt(s.libraryLevel) || !isSafeInt(s.slots)) return false;
        if (s.libraryLevel < 1 || s.slots < 1) return false;
    }
    const nodes = v.nodes;
    if (!Array.isArray(nodes) || nodes.length === 0) return false;
    for (const n of nodes) {
        if (!isTechNodeDef(n, resourceIds)) return false;
    }
    return true;
}

function isCancelBlock(v: unknown): boolean {
    if (!isRecord(v)) return false;
    return isSafeInt(v.fullWindowSec)
        && isSafeInt(v.refundFullBp)
        && isSafeInt(v.refundPartialBp);
}

/**
 * 体力规则块（S3.5 新增）：回复间隔 / 基础上限必须是正整数，卡加成非负，
 * cards 非空且为字符串数组（卡种类即上限叠加份数，空数组 = 卡永远不加成）。
 * 该块缺失即整份 content 非法 —— 体力是顶栏常显数值，宁可不启动也不显示 0/0。
 */
function isStaminaBlock(v: unknown): boolean {
    if (!isRecord(v)) return false;
    if (!isSafeInt(v.regenSecPerPoint) || v.regenSecPerPoint <= 0) return false;
    if (!isSafeInt(v.capBase) || v.capBase <= 0) return false;
    if (!isSafeInt(v.capBonusPerCard) || v.capBonusPerCard < 0) return false;
    if (!isStringArray(v.cards) || v.cards.length === 0) return false;
    if (v.uses !== undefined && !isStringArray(v.uses)) return false;
    if (!isStaminaCost(v.cost)) return false;
    if (!isStaminaReplenish(v.replenish)) return false;
    return true;
}

/**
 * 体力消耗块（S3.5 追加）：单场 5 点 / 遗物 3 点 / 开战即扣 / 失败不返还。
 * 「遗物价比基础价贵」会让「有遗物反而更亏」，属数据写反，直接判非法——不是钳制也不取 min。
 */
function isStaminaCost(v: unknown): boolean {
    if (!isRecord(v)) return false;
    if (!isSafeInt(v.perBattle) || v.perBattle <= 0) return false;
    if (!isSafeInt(v.perBattleWithRelic) || v.perBattleWithRelic <= 0) return false;
    if (v.perBattleWithRelic > v.perBattle) return false;
    if (typeof v.chargeAtStart !== 'boolean') return false;
    if (typeof v.refundOnFailure !== 'boolean') return false;
    return true;
}

/**
 * 体力补充块（S3.5 追加，用户 2026-11-08）：不足时可用购买货币 / 物品补。
 * 只校验**结构**，不校验价格——金额/回复量属 M4 商城/背包数值，本期 amount 允许为 null。
 * 但 `currency` 与 `item` 两类渠道都必须存在：只留一类等于把用户裁定的另一半丢掉。
 */
function isStaminaReplenish(v: unknown): boolean {
    if (!isRecord(v)) return false;
    if (typeof v.enabled !== 'boolean') return false;
    if (!Array.isArray(v.channels) || v.channels.length === 0) return false;
    const kinds = new Set<string>();
    const keys = new Set<string>();
    for (const c of v.channels) {
        if (!isRecord(c)) return false;
        if (typeof c.key !== 'string' || c.key.length === 0) return false;
        if (typeof c.label !== 'string' || c.label.length === 0) return false;
        if (c.kind !== 'currency' && c.kind !== 'item') return false;
        if (c.amount !== null) {
            if (!isSafeInt(c.amount) || c.amount <= 0) return false;
        }
        if (keys.has(c.key)) return false;
        keys.add(c.key);
        kinds.add(c.kind);
    }
    return kinds.has('currency') && kinds.has('item');
}

/** 规则 3：依赖图成环检测（DFS 三色，用两个 Set 表示 visiting / done）。 */
function hasCycle(ids: Iterable<string>, deps: Map<string, readonly string[]>): boolean {
    const visiting = new Set<string>();
    const done = new Set<string>();
    let cycle = false;
    const visit = (id: string): void => {
        if (cycle || done.has(id)) return;
        if (visiting.has(id)) {
            cycle = true;
            return;
        }
        visiting.add(id);
        for (const d of deps.get(id) ?? []) visit(d);
        visiting.delete(id);
        done.add(id);
    };
    for (const id of ids) {
        if (cycle) break;
        visit(id);
    }
    return cycle;
}

// ── 产出率展开（02 §3.1）──────────────────────────────────────────────────

/**
 * 某栋某级的每小时产量：`rate[r] = production[r] × K(Lv) / 10000`，
 * `K(Lv) = constantBp + linearBp×(Lv−1) + quadraticBp×(Lv−1)²`。
 *
 * 两条实现纪律：
 *  ① **先整数乘、后除 10000**：`base × kbp` 是精确整数（≤ 1e7），除一次得到正确舍入的 double。
 *     若写成 `base × (kbp / 10000)` 就先丢精度，与 Python/生成器算出的位模式可能差 1 ulp。
 *  ② 返回**新对象**，不改入参：content 是只读输入（View/Authority 可能共享同一份引用）。
 */
function expandProduces(
    production: Record<string, number>,
    curve: ProductionCurveDef,
    level: number,
): Record<string, number> {
    const n = level - 1;
    const kbp = curve.constantBp + curve.linearBp * n + curve.quadraticBp * n * n;
    const out: Record<string, number> = {};
    for (const r of Object.keys(production)) {
        out[r] = production[r] * kbp / 10000;
    }
    return out;
}

// ── 入口 ────────────────────────────────────────────────────────────────────

/** 结构校验 + 03 §G.2 前 4 条规则；非法一律返回 null，不抛异常给 View。 */
export function parseFortressContent(raw: unknown): FortressContent | null {
    if (!isRecord(raw)) return null;

    // 规则 1：version 正整数
    const version = raw.version;
    if (!isSafeInt(version) || version <= 0) return null;

    const rawResources = raw.resources;
    if (!Array.isArray(rawResources)) return null;
    const resourceIds = new Set<string>();
    for (const r of rawResources) {
        if (!isResourceDef(r)) return null;
        if (resourceIds.has(r.id)) return null;   // 规则 1：resources id 唯一
        resourceIds.add(r.id);
    }

    if (!isFortressBlock(raw.fortress)) return null;

    const rawBuildings = raw.buildings;
    if (!Array.isArray(rawBuildings)) return null;
    const buildingIds = new Set<string>();
    const buildingDeps = new Map<string, readonly string[]>();
    for (const b of rawBuildings) {
        if (!isBuildingDef(b, resourceIds)) return null;
        if (buildingIds.has(b.id)) return null;   // 规则 1：buildings id 唯一
        buildingIds.add(b.id);
        const dep = b.unlockRequires.buildingId;
        buildingDeps.set(b.id, typeof dep === 'string' ? [dep] : []);
    }

    const tech = raw.tech;
    if (!isTechBlock(tech, resourceIds)) return null;
    const nodeIds = new Set<string>();
    const techDeps = new Map<string, readonly string[]>();
    for (const n of tech.nodes) {
        if (nodeIds.has(n.id)) return null;        // 规则 1：tech.nodes id 唯一
        nodeIds.add(n.id);
        techDeps.set(n.id, n.requires);
    }

    // ── 规则 13（2B 补强）：科技树 / 层级解锁 / 建筑资格 ─────────────────────
    //   编号说明：tech 的研位表与 productionBonus 在本文件里沿用历史叫法「规则 9（前半/后半）」，
    //   G.2 文档里它们分别是规则 8 与规则 9；2B 新增的这几条在文档里是规则 13。
    // 这四条以前不存在，因为 M1 只有内容表里 3 个占位节点、面板也没有。
    // 一旦 41 个节点进表，任何一条缺失都会变成"能点但永远 2011"或"面板显示无名条目"。
    const treeIds = new Set<string>();
    for (const t of tech.trees) {
        if (treeIds.has(t.id)) return null;         // 树 id 唯一
        treeIds.add(t.id);
    }
    for (let i = 1; i < tech.tierUnlock.length; i++) {
        const prev = tech.tierUnlock[i - 1];
        const cur = tech.tierUnlock[i];
        if (cur.tier <= prev.tier) return null;             // tier 严格升序
        if (cur.libraryLevel <= prev.libraryLevel) return null; // 解锁等级也严格升序
    }
    const tierLevel = new Map<number, number>();
    for (const t of tech.tierUnlock) tierLevel.set(t.tier, t.libraryLevel);
    // 图书馆等级上限：解锁等级不得超过 RE01 的 maxLevel，否则该层永远开不了
    const libraryMaxLevel = rawBuildings.find((b) => b.id === LIBRARY_BUILDING_ID)?.maxLevel;
    if (libraryMaxLevel === undefined) return null;
    for (const t of tech.tierUnlock) {
        if (t.libraryLevel > libraryMaxLevel) return null;
    }
    const buildingMaxLevel = new Map<string, number>();
    for (const b of rawBuildings) buildingMaxLevel.set(b.id, b.maxLevel);
    for (const n of tech.nodes) {
        if (!treeIds.has(n.tree)) return null;              // 主线必须存在
        if (!tierLevel.has(n.tier)) return null;            // 层级必须有解锁等级
        const rb = n.requiresBuilding;
        if (rb !== undefined) {
            const maxLv = buildingMaxLevel.get(rb.buildingId);
            if (maxLv === undefined) return null;           // 资格建筑必须存在
            if (rb.level > maxLv) return null;              // 资格等级不得超过该建筑上限
        }
    }
    // 研发槽位：图书馆等级严格升序（阈值表，取 <= 当前等级的最后一档）
    for (let i = 1; i < tech.researchSlotsByLibraryLevel.length; i++) {
        const prev = tech.researchSlotsByLibraryLevel[i - 1];
        const cur = tech.researchSlotsByLibraryLevel[i];
        if (cur.libraryLevel <= prev.libraryLevel) return null;
    }

    if (!isCancelBlock(raw.cancel)) return null;
    if (!isStaminaBlock(raw.stamina)) return null;
    if (raw.accelerate !== undefined && !isRecord(raw.accelerate)) return null;

    // 规则 1：buildings/nodes 全局唯一且不与 resources 重名
    const allIds = new Set<string>(resourceIds);
    for (const id of buildingIds) {
        if (allIds.has(id)) return null;
        allIds.add(id);
    }
    for (const id of nodeIds) {
        if (allIds.has(id)) return null;
        allIds.add(id);
    }

    // 规则 3：引用 id 必须存在（前向引用允许）
    for (const deps of buildingDeps.values()) {
        for (const d of deps) {
            if (!buildingIds.has(d)) return null;
        }
    }
    for (const deps of techDeps.values()) {
        for (const d of deps) {
            if (!nodeIds.has(d)) return null;
        }
    }
    // 规则 3：成环拒绝
    if (hasCycle(buildingIds, buildingDeps)) return null;
    if (hasCycle(nodeIds, techDeps)) return null;

    // ── 产出率展开：把 `production` 基线 + `productionCurve` 摊到每一级 ──────────
    // 内容文件里没有 `levels[].produces`（30 级 × 5 资源手抄必错），在这里一次性展开；
    // 展开后**所有下游代码（Simulation / Projection / Authority）看到的仍是同一个字段**，
    // 所以这一步是"改数据形态"，不是"改结算口径"。
    const curve = (raw.fortress as { productionCurve: ProductionCurveDef }).productionCurve;
    const buildings = rawBuildings.map((b) => {
        if (b.production === undefined) return b;
        return {
            ...b,
            levels: b.levels.map((lv: BuildingLevelDef) => ({
                ...lv,
                produces: expandProduces(b.production as Record<string, number>, curve, lv.level),
            })),
        };
    });
    return { ...(raw as object), buildings } as unknown as FortressContent;
}
