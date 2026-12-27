/**
 * S1 · 要塞只读投影（Simulation 层）
 *
 * 纯函数：零 `cc` 依赖、零 `Date.now()`、零网络、零随机；serverNow 由参数传入。
 * resolveRegionL1 是独立导出的聚合态判定，严格按 REGION_L1_RESOLVE_CHAIN 有序命中即停；
 * CLAIMABLE 只进 L2，永不进入 L1。
 *
 * S3 补齐（派工 §2.2.5）：
 *   - `regionL1Input(regionId)` 与 `regionRows` 共用同一份 `viewsOf` 派生，是「主城 L1 与列表行同源」的唯一保证；
 *   - `upgradable` 改为**现算**（解锁 && 无未完成任务（进行中/待收取） && 未满级 && 资源够 cost && 前置满足），
 *     由此 NORMAL 才真正可达（只看 level<maxLevel 会让 UPGRADABLE/MAXED 互补吃掉所有组合）；
 *   - 行补 queueId / completeAt（行↔队列项唯一锚点）与 summary / nextLevelPreview / costSummary（展开区文案）。
 *     文案里的资源名一律取 `content.resources[].name`，禁写死中文。
 */

import {
    REGION_L1_RESOLVE_CHAIN,
    REGION_ROW_SORT_ORDER,
    L2_FOLD_PRIORITY,
    TASK_TYPE,
    LIBRARY_BUILDING_ID,
    techTierLibraryLevel,
    researchSlotsAt,
} from '../FortressContracts';
import type {
    FortressSnapshot,
    FortressContent,
    HotspotsDocument,
    RegionDef,
    BuildingPlacement,
    BuildingDef,
    BuildingLevelDef,
    BuildQueueItemDTO,
    RegionL1Input,
    RegionConstructionVisual,
    RegionL1State,
    BuildingRowState,
    RegionRow,
    L2IndicatorKey,
    SlotState,
    FortressProjection,
    ChromeModel,
    ChromeSlotDef,
    HudCell,
    StaminaView,
    ProductionPreview,
    BuildingDetailModel,
    TechNodeDef,
    TechNodeView,
    TechRowState,
    TechPanelModel,
    TechWorkspaceModel,
    TechStageView,
    TechGroupView,
} from '../FortressContracts';
import { isQueueInProgress, isQueueClaimable } from '../State/FortressState';
import { chargeOf, replenishOf, availableReplenishChannels } from './FortressStamina';
import { settleProduction } from './FortressSimulation';
import type { StaminaCharge, StaminaReplenish, StaminaReplenishChannelDef } from '../FortressContracts';

/** 无产出建筑的产出摘要占位符（派工 §2.2.5 规定值）。 */
const NO_PRODUCE_SUMMARY = '—';
/** 升级消耗摘要的多项分隔符与下一级预览的分隔符（派工 §2.2.5 规定值）。 */
const COST_JOINER = ' · ';
const PREVIEW_JOINER = '、';
const PREVIEW_PREFIX = '→ ';
/** 秒/分换算与毫秒（倒计时文案与「待收取」预览共用，不散落 1000/60）。 */
const MS_PER_SEC = 1000;
const SEC_PER_MIN = 60;
/** 详情面板文案片段（文案是数据的一部分：改文案不改判定，判定的唯一来源仍是 state）。 */
const DETAIL_LABEL_STATE = '状态：';
const DETAIL_LABEL_PRODUCE = '产出：';
const DETAIL_LABEL_NEXT = '下一级：';
const DETAIL_LABEL_COST = '消耗：';
const DETAIL_LABEL_PENDING = '待收取：';
const DETAIL_LABEL_NONE = '暂无';
const DETAIL_LABEL_FULL = '（已满）';
const DETAIL_REMAIN_PREFIX = '剩余 ';
const DETAIL_REMAIN_HINT = '（收取后生效）';
const DETAIL_ACTION_UPGRADE = '升级';
const DETAIL_ACTION_CANCEL = '取消';
/** 产量文案的小数位上限：整数不带 `.0`，非整数最多 1 位（见 formatRate）。 */
const RATE_DECIMALS = 1;
const RATE_SCALE = 10 ** RATE_DECIMALS;

/**
 * 产量数值的显示格式：整数原样，非整数最多 1 位小数（`421.92 → 421.9`、`60 → 60`）。
 *
 * 为什么只收显示、不收数据：
 *   结算口径是 `Σproduces × elapsed / 3600000` 再 **floor**（FortressSimulation，冻结不许改）。
 *   若把 421.92 在内容层就存成 421.9，30 级累计产量每小时少 0.02，且 2A 的逐格对拍
 *   （门禁 `[16]`，golden 取自 02 §3.2 曲线）会立刻变红——精度只能死在文案这一步。
 *
 * 为什么必须是**单一出口**：列表展开区与详情面板都调 `summaryOf`/`previewOf`。
 *   若两处各写各的 `toFixed`，同一栋楼会出现「列表 421.9/h、详情 421.92/h」，
 *   玩家会当成两个数。新增产量文案一律走这里，不许再就地拼 `${produces[r]}/h`。
 *
 * 四舍五入到 1 位后若正好是整数（`421.96 → 422`），按整数输出而不是 `422.0`：
 *   「要么整数、要么 1 位小数」里的前半句优先，`422.0/h` 比 `422/h` 更吵且没多信息。
 *
 * 极小值（真实产量 < 0.05）会显示成 `0`——这不该靠运行时特判掩盖，而由不变量测试守住：
 *   `run-fortress-view.ts` 断言「内容表里所有非零产量格式化后都不为 0」，
 *   数值改到那个量级时测试先红，而不是上线后玩家看到 `木材 0/h`。
 */
export function formatRate(value: number): string {
    const rounded = Math.round(value * RATE_SCALE) / RATE_SCALE;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(RATE_DECIMALS);
}

/**
 * 研发时长的显示格式（科技行用）：`45s` / `30m` / `2h` / `1h30m`。
 *
 * 只做"选择单位 + 拼接"，不做任何取整策略的变形：秒级余数在 `m` 档被丢弃
 * （1800s→30m 精确、5410s→1h30m 也够用），因为面板是"要研究多久"的量级提示，
 * 不是倒计时；真倒计时由权威层的 `completeAt` 现算，两处不共用本函数。
 */
export function formatDuration(sec: number): string {
    const total = Math.max(0, Math.floor(sec));
    if (total < SEC_PER_MIN) return `${total}${TECH_UNIT_S}`;
    const minutes = Math.floor(total / SEC_PER_MIN);
    if (minutes < MIN_PER_HOUR) return `${minutes}${TECH_UNIT_M}`;
    const hours = Math.floor(minutes / MIN_PER_HOUR);
    const rest = minutes % MIN_PER_HOUR;
    return rest === 0
        ? `${hours}${TECH_UNIT_H}`
        : `${hours}${TECH_UNIT_H}${rest}${TECH_UNIT_M}`;
}
const DETAIL_ACTION_CLAIM = '收取';
const DETAIL_ACTION_QUEUE = '查看队列';
const DETAIL_ACTION_MAXED = '已满级';
const DETAIL_LOCK_PREFIX = '要塞 Lv';
const DETAIL_LOCK_SUFFIX = ' 解锁';
// ── 科技面板文案（M2-2B，01 §4 / 04 §2.2）──────────────────────────────────
//  文案是数据的一部分：改文案不改判定；判定依据只有 `snapshot.tech` + 队列 + 内容表。
/** 行内/标题的项分隔符（与列表展开区 `PREVIEW_JOINER` 刻意分开：科技行是"多项同权"的平铺）。 */
const TECH_JOINER = ' · ';
const TECH_TIER_PREFIX = 'T';
const TECH_TITLE_PREFIX = '科技 ';
const TECH_TITLE_SLOTS = '研位 ';
const TECH_TITLE_LIBRARY = '图书馆 Lv';
const TECH_SLOT_SEP = '/';
/** LOCKED 原因的三类前缀，与权威层 2011 的三条 message 一一对应（玩家看到的就是点下去会收到的）。 */
const TECH_REASON_PREREQ = '前置未研：';
const TECH_REASON_LIBRARY = '需图书馆 Lv';
const TECH_REASON_BUILDING = '需';
const TECH_REASON_JOINER = '；';
/** 时长文案单位（`30m` / `2h` / `1h30m`）。 */
const TECH_UNIT_S = 's';
const TECH_UNIT_M = 'm';
const TECH_UNIT_H = 'h';
/** 分钟的进制（与 `SEC_PER_MIN` 同值不同义，另立常量以免被当成复制错误）。 */
const MIN_PER_HOUR = 60;
/** 科技四态的中文短标签。**没有「待收取」**：研发到点自动生效（D-14），加进来就是个永远点不掉的按钮。 */
const TECH_STATE_TEXT: Readonly<Record<TechRowState, string>> = {
    DONE: '已研发',
    RESEARCHING: '研发中',
    AVAILABLE: '可研发',
    LOCKED: '未解锁',
};

/** 详情面板状态行的中文短标签（与列表行的英文字面量刻意分开：内部态是机器键，展示是玩家语言）。 */
const DETAIL_STATE_TEXT: Readonly<Record<BuildingRowState, string>> = {
    CLAIMABLE: '已完工，待收取',
    UPGRADABLE: '可升级',
    BUILDING: '升级中',
    NORMAL: '正常',
    MAXED: '已满级',
    LOCKED: '未解锁',
};

/**
 * 区域 L1 聚合态判定（05 §C.1a）。写成有序 if/return 链、命中即停，不写成无序 switch。
 * 链顺序由契约常量唯一给出，解构取值以避免复制状态字面量。
 * 判定依据只用 RegionL1Input 的 unlocked / upgrading / level / maxLevel；
 * claimable 与 fortressLevel 不参与 L1（CLAIMABLE 是 L2 指示件）。
 */
export function resolveRegionL1(input: RegionL1Input): RegionL1State {
    const { buildings } = input;
    const [LOCKED, BUILDING, UPGRADABLE, MAXED, NORMAL] = REGION_L1_RESOLVE_CHAIN;
    // 1. 区内任一未解锁 → LOCKED
    if (buildings.some((b) => !b.unlocked)) return LOCKED;
    // 2. 区内任一施工中 → BUILDING
    if (buildings.some((b) => b.upgrading)) return BUILDING;
    // 3. 区内任一已解锁且满足升级条件 → UPGRADABLE（upgradable 缺省按 level<maxLevel 兜底）
    if (buildings.some((b) => b.unlocked && (b.upgradable ?? (b.level < b.maxLevel)))) return UPGRADABLE;
    // 4. 区内全部建筑满级 → MAXED
    if (buildings.every((b) => b.level >= b.maxLevel)) return MAXED;
    // 5. 以上都不成立 → NORMAL
    return NORMAL;
}

/** 单栋建筑在投影中的派生数据，供行态、L1 输入与 L2 指示件共用（保证与主城 L1 同源）。 */
interface BuildingView {
    placement: BuildingPlacement;
    level: number;
    maxLevel: number;
    unlocked: boolean;
    upgrading: boolean;
    claimable: boolean;
    /** 现算结果（§2.2.5），rowStateOf 与 regionL1Input 都只读这一个字段，不各自再算。 */
    upgradable: boolean;
}

/** 实现 FortressProjection 接口；所有数值阈值从契约常量与 hotspots.meta 读取，零硬编码。 */
export function createFortressProjection(
    snapshot: FortressSnapshot,
    content: FortressContent,
    hotspots: HotspotsDocument,
    serverNow: number,
): FortressProjection {
    const defById = new Map<string, BuildingDef>();
    for (const def of content.buildings) defById.set(def.id, def);

    // 模型 1：有建筑实例即已解锁；缺实例即未解锁
    const levelById = new Map<string, number>();
    for (const inst of snapshot.buildings) levelById.set(inst.buildingId, inst.level);

    const regionById = new Map<string, RegionDef>();
    for (const region of hotspots.regions) regionById.set(region.id, region);

    const upgradingIds = new Set<string>();
    const claimableIds = new Set<string>();
    for (const q of snapshot.buildQueue) {
        const id = q.buildingId;
        if (id === null) continue;
        if (isQueueInProgress(q)) upgradingIds.add(id);
        else if (isQueueClaimable(q)) claimableIds.add(id);
    }

    // 行态字面量与排序常量同源；指示件 key 与折叠优先级常量同源
    const [R_CLAIMABLE, R_UPGRADABLE, R_BUILDING, R_NORMAL, R_MAXED, R_LOCKED] = REGION_ROW_SORT_ORDER;
    const [K_STORAGE, K_BUILD_CLAIM, K_IDLE] = L2_FOLD_PRIORITY;
    const rowOrderIndex = new Map<BuildingRowState, number>();
    REGION_ROW_SORT_ORDER.forEach((s, i) => rowOrderIndex.set(s, i));
    // 折叠上限唯一来源：禁止在客户端代码里写死该数值
    const l2Max = hotspots.meta.l2MaxVisiblePerBuilding;

    // 资源显示名的唯一来源：content.resources[].name。缺项退化用 id，绝不写死中文。
    const resourceNameById = new Map<string, string>();
    for (const res of content.resources) resourceNameById.set(res.id, res.name);
    const nameOf = (resourceId: string): string => resourceNameById.get(resourceId) ?? resourceId;

    // 当前持有的卡（体力上限加成）：快照缺失 → 空对象（无卡），不做「假设持卡」的乐观默认。
    const staminaCards: Record<string, boolean> = snapshot.stamina?.cards ?? {};

    // 行 ↔ 队列项：同一建筑只取一项，status=0（进行中）优先于 status=2（待收取）。
    const queueByBuilding = new Map<string, BuildQueueItemDTO>();
    for (const q of snapshot.buildQueue) {
        if (q.buildingId === null) continue;
        if (!isQueueInProgress(q) && !isQueueClaimable(q)) continue;
        const prev = queueByBuilding.get(q.buildingId);
        if (prev === undefined || (isQueueClaimable(prev) && isQueueInProgress(q))) {
            queueByBuilding.set(q.buildingId, q);
        }
    }

    /** 升级消耗是否够（§2.2.5）。
     *  目标等级 0-based 落在 levels[level]；缺等级定义属内容表问题 → 投影侧按不可升级降级（权威层会 throw）。
     *  cost 缺失按 `{}`（免费）处理，与权威层同一口径（2026-11-08 裁定：能退化成"免费"的不抛）。 */
    function canAffordUpgrade(def: BuildingDef | undefined, currentLevel: number): boolean {
        const lv = def?.levels[currentLevel];
        if (lv === undefined) return false;
        const cost = lv.cost ?? {};
        for (const r of Object.keys(cost)) {
            if ((snapshot.resources[r] ?? 0) < cost[r]) return false;
        }
        return true;
    }

    /** 前置建筑条件（§2.2.5）：只给 buildingId 不给 level = 实例存在即可。 */
    function prereqMet(def: BuildingDef | undefined): boolean {
        const reqId = def?.unlockRequires.buildingId;
        if (!reqId) return true;
        const reqLevel = def?.unlockRequires.level ?? 1;
        return (levelById.get(reqId) ?? 0) >= reqLevel;
    }

    /** summary：当前等级 produces 逐项 `资源名 值/h`（值走 formatRate：整数或 1 位小数）；无产出 → '—'。 */
    function summaryOf(curDef: BuildingLevelDef | undefined): string {
        const produces = curDef?.produces;
        if (!produces) return NO_PRODUCE_SUMMARY;
        const ids = Object.keys(produces);
        if (ids.length === 0) return NO_PRODUCE_SUMMARY;
        return ids.map((r) => `${nameOf(r)} ${formatRate(produces[r])}/h`).join(PREVIEW_JOINER);
    }

    /** nextLevelPreview：`→ ` + 目标等级有变化的资源 `资源名 新值/h（+差值）`；满级 / 无变化 → ''。
     *  新值与差值用**同一个** formatRate，否则会出现「421.9/h（+421.92）」这种自相矛盾的括号。 */
    function previewOf(curDef: BuildingLevelDef | undefined, nextDef: BuildingLevelDef | undefined): string {
        if (!nextDef) return '';
        const before = curDef?.produces ?? {};
        const after = nextDef.produces ?? {};
        const ids = Object.keys(after);
        for (const r of Object.keys(before)) {
            if (ids.indexOf(r) < 0) ids.push(r);
        }
        const parts: string[] = [];
        for (const r of ids) {
            const from = before[r] ?? 0;
            const to = after[r] ?? 0;
            if (to === from) continue;
            const diff = to - from;
            parts.push(`${nameOf(r)} ${formatRate(to)}/h（${diff > 0 ? '+' : ''}${formatRate(diff)}）`);
        }
        return parts.length > 0 ? PREVIEW_PREFIX + parts.join(PREVIEW_JOINER) : '';
    }

    /** costSummary：目标等级 cost 逐项 `资源名 值`，` · ` 连接；满级 → ''。 */
    function costOf(nextDef: BuildingLevelDef | undefined): string {
        const cost = nextDef?.cost;
        if (!cost) return '';
        return Object.keys(cost).map((r) => `${nameOf(r)} ${cost[r]}`).join(COST_JOINER);
    }

    function viewsOf(regionId: string): BuildingView[] {
        const region = regionById.get(regionId);
        if (!region) return [];
        const out: BuildingView[] = [];
        for (const p of region.buildings) {
            const unlocked = levelById.has(p.id);
            const level = levelById.get(p.id) ?? 0;
            const def = defById.get(p.id);
            const maxLevel = def?.maxLevel ?? level;
            const upgrading = upgradingIds.has(p.id);
            const claimable = claimableIds.has(p.id);
            // §2.2.5 现算（2026-11-08 裁定补 claimable）：解锁 && 无未完成任务（进行中 / 待收取）
            // && 未满级 && 资源够 cost && 前置满足。
            // claimable 必须排除：待收取时等级尚未生效（R-09），再开一单会产生同 targetLevel 的
            // 两个队列项，收取后等级可能双写（R-06）；权威层 upgrade 的第 3 条也拦此情形（2007）。
            const upgradable = unlocked
                && !upgrading
                && !claimable
                && level < maxLevel
                && canAffordUpgrade(def, level)
                && prereqMet(def);
            out.push({
                placement: p,
                level,
                maxLevel,
                unlocked,
                upgrading,
                claimable,
                upgradable,
            });
        }
        return out;
    }

    function rowStateOf(v: BuildingView): BuildingRowState {
        if (!v.unlocked) return R_LOCKED;
        if (v.claimable) return R_CLAIMABLE;
        if (v.upgrading) return R_BUILDING;
        // 与 L1 的 upgradable 同源：资源/前置不满足时落 NORMAL，而不是把 UPGRADABLE 与 MAXED 吃满
        if (v.upgradable) return R_UPGRADABLE;
        if (v.level >= v.maxLevel) return R_MAXED;
        return R_NORMAL;
    }

    /** L1 判定输入的唯一构造者：与 regionRows 共用 viewsOf，禁止在 View 里另拼一份。 */
    function regionL1Input(regionId: string): RegionL1Input {
        return {
            regionId,
            fortressLevel: snapshot.fortress.level,
            buildings: viewsOf(regionId).map((v) => ({
                buildingId: v.placement.id,
                level: v.level,
                maxLevel: v.maxLevel,
                unlocked: v.unlocked,
                upgrading: v.upgrading,
                claimable: v.claimable,
                upgradable: v.upgradable,
            })),
        };
    }

    /** 施工视觉只读数据：队列归属与 serverNow 来自同一权威快照/投影。 */
    function regionConstructionVisual(regionId: string): RegionConstructionVisual | null {
        const ids = new Set(viewsOf(regionId).map(v => v.placement.id));
        const tasks = snapshot.buildQueue.filter(q => q.buildingId !== null
            && ids.has(q.buildingId) && isQueueInProgress(q));
        if (tasks.length === 0) return null;
        // 一个区域多项在建：最早完成的项目决定唯一一个进度环；相同时按 queueId 决定。
        tasks.sort((a, b) => a.completeAt - b.completeAt || a.queueId - b.queueId);
        const task = tasks[0];
        const durationMs = Math.max(1, task.completeAt - task.startedAt);
        const remainingMs = Math.max(0, task.completeAt - serverNow);
        const seconds = Math.ceil(remainingMs / 1000);
        let remainingText: string;
        if (seconds < 60) remainingText = '<1m';
        else if (seconds < 3600) remainingText = `${Math.ceil(seconds / 60)}m`;
        else {
            const hours = Math.floor(seconds / 3600);
            const minutes = Math.ceil((seconds % 3600) / 60);
            remainingText = minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
        }
        return {
            count: tasks.length,
            remainingText,
            progress01: Math.max(0, Math.min(1, (serverNow - task.startedAt) / durationMs)),
            nearComplete: remainingMs > 0 && remainingMs < 60000,
        };
    }

    function regionRows(regionId: string): RegionRow[] {
        const rows: RegionRow[] = viewsOf(regionId).map((v) => {
            const def = defById.get(v.placement.id);
            // levels 为 0-based 且与 level 对齐：当前等级在 levels[level-1]，目标等级在 levels[level]
            const curDef = def?.levels[v.level - 1];
            const nextDef = v.unlocked ? def?.levels[v.level] : undefined;
            const q = queueByBuilding.get(v.placement.id);
            const row: RegionRow = {
                buildingId: v.placement.id,
                key: v.placement.key,
                name: v.placement.name,
                iconIndex: v.placement.iconIndex,
                level: v.level,
                maxLevel: v.maxLevel,
                state: rowStateOf(v),
                // 行尾 `›` / 可展开 / 可开详情：**唯一产出方就是这里**（M1 修复轮 / QA D3）。
                // 值 = 已解锁：未解锁行按 05 §K.7.3 不可展开、不给「查看详情」（View 判这个字段，
                // 不再各自判 `state !== 'LOCKED'`——那是把投影的判定在 View 里又说了一遍）。
                hasDetail: v.unlocked,
                summary: summaryOf(curDef),
                nextLevelPreview: previewOf(curDef, nextDef),
                costSummary: costOf(nextDef),
            };
            // 无队列项时省略该两字段（hasOwnProperty 语义即「该行能否取消/收取」）
            if (q !== undefined) {
                row.queueId = q.queueId;
                row.completeAt = q.completeAt;
            }
            return row;
        });
        rows.sort((a, b) => {
            const d = (rowOrderIndex.get(a.state) ?? 0) - (rowOrderIndex.get(b.state) ?? 0);
            if (d !== 0) return d;
            // 同级按 buildingId 升序
            if (a.buildingId < b.buildingId) return -1;
            if (a.buildingId > b.buildingId) return 1;
            return 0;
        });
        return rows;
    }

    /**
     * 「仓储已满」的**唯一判据**（M1 修复轮 / QA D2）。
     * 存量判据：某资源快照存量 `>=` 该资源仓储上限（上限取服务端现算的 `snapshot.storageCap`）。
     * 为什么不用"本次结算溢出 `capped > 0`"：见契约 `BuildingDetailModel.productionAtCap` 注释
     * （溢出演算依赖结算窗口 elapsed 与 capOfflineH 时间钳制，刚领完就恒 0，会把满仓判成没满）。
     *
     * 三个消费方共用本函数，因此不可能出现第二套判据：
     *   ① `l2Indicators` 的 `storageAtCap` 角标；
     *   ② `detailModel` 的资源行 `x/cap（已满）`；
     *   ③ `detailModel` 的 `productionAtCap`（DetailView 据此改色）。
     * 缺 `storageCap[r]` 视为"无上限"→ 永不触顶（金币这类无上限资源本来就不该亮角标）；
     * 负库存不可能出现（权威层只加不减到负），故不额外钳 `> 0`。
     */
    function atStorageCap(r: string): boolean {
        const cap = snapshot.storageCap[r];
        if (cap === undefined) return false;
        return (snapshot.resources[r] ?? 0) >= cap;
    }

    /** 某建筑**当前等级实际产出的资源**里是否有触顶的（角标与详情行情的共同输入）。 */
    function producesAtCap(def: BuildingDef | undefined, level: number): boolean {
        const produces = def?.levels[level - 1]?.produces;
        if (produces === undefined) return false;
        return Object.keys(produces).some(atStorageCap);
    }

    function l2Indicators(regionId: string): L2IndicatorKey[] {
        const views = viewsOf(regionId);
        // 判定顺序与 L2_FOLD_PRIORITY 一致：storageAtCap 永不折叠，排在首位。
        // 口径按 hotspots.meta.l2Indicators 的 trigger 原文：「该区**任一产出型建筑**触顶」——
        // 因此按区聚合（旧实现扫的是全快照 resources，会让没产出建筑的区也亮角标，
        // 于是"角标亮但进详情找不到任何解释"，正是 05 §D.4 要防的假状态）。
        const hasStorageAtCap = views.some(
            (v) => v.unlocked && producesAtCap(defById.get(v.placement.id), v.level),
        );
        const hasBuildComplete = views.some((v) => v.claimable);
        const hasIdle = serverNow > snapshot.fortress.lastSettledAt;

        const keys: L2IndicatorKey[] = [];
        if (hasStorageAtCap) keys.push(K_STORAGE);
        if (hasBuildComplete) keys.push(K_BUILD_CLAIM);
        if (hasIdle) keys.push(K_IDLE);
        return keys;
    }

    function l2VisibleCount(regionId: string): number {
        return Math.min(l2Indicators(regionId).length, l2Max);
    }

    function dockBusyRatio(): number {
        const active = snapshot.buildQueue.filter(isQueueInProgress).length;
        const total = snapshot.queueSlots.total;
        return total > 0 ? active / total : 0;
    }

    /** SlotState 契约仅导出类型 union、无值常量数组，故这里直接返回该枚举的字面量。 */
    function slotState(slot: number): SlotState {
        const qs = snapshot.queueSlots;
        const task = snapshot.buildQueue.find(
            (q) => q.queueSlot === slot && (isQueueInProgress(q) || isQueueClaimable(q)),
        );
        if (task) {
            if (isQueueClaimable(task)) return 'CLAIMABLE';
            if (task.completeAt <= serverNow) return 'FINISHING';
            return 'BUILDING';
        }
        // 超出总槽位的付费扩展位 / 月卡位，槽号由 queueSlots 推导，不写死
        if (slot > qs.total) {
            if (slot === qs.base + 1 && qs.paidExt === 0) return 'SLOT_LOCKED_IAP';
            if (slot === qs.base + qs.paidExt + 1 && qs.monthlyCard === 0) return 'SLOT_LOCKED_PASS';
        }
        return 'IDLE';
    }

    /** M1/M2 恒 false；M3 接入 04 §2.4b 后由调用方切换实现。 */
    function hasAccelerate(): boolean {
        return false;
    }

    // ── 主城通用栏（S3.5 / 05 §K.1 + §K.1b）────────────────────────────────────

    /** 秒→毫秒的唯一换算；体力回复按毫秒推进（JSON 存秒，计算用毫秒）。 */
    const MS_PER_SEC = 1000;
    /** 占位槽在 model 里 value/cap 恒为 null，View 据此画「—」；不参与任何数量计算。 */
    const PLACEHOLDER_NONE = null;

    /**
     * 体力现算（纯函数，now 由调用方注入）：
     *   · 上限 = capBase + capBonusPerCard × 持有卡种数（卡种来自 content.stamina.cards，
     *     快照只报「有没有这张卡」，不报上限 —— 改数值只改 content）；
     *   · 满体力时把锚点前移到 now：不留溢出池（否则满仓挂机一晚，花掉后瞬间回满）；
     *   · 未满时按「整点结算」推进：gained = floor(elapsed / step)，锚点 += gained × step，
     *     余数留给下一次，保证不会因为反复取整而少算；
     *   · 快照无 stamina（旧档 / 旧 fixture）→ 0 点、锚点取 lastSettledAt 退化，不抛错。
     */
    function staminaView(now: number): StaminaView {
        const rule = content.stamina;
        let bonusCards = 0;
        for (const card of rule.cards) {
            if (staminaCards[card] === true) bonusCards += 1;
        }
        const cap = rule.capBase + rule.capBonusPerCard * bonusCards;
        const raw = snapshot.stamina;
        if (raw === undefined) {
            return { current: 0, cap, nextPointInSec: 0 };
        }
        const stepMs = rule.regenSecPerPoint * MS_PER_SEC;
        let current = Math.max(0, Math.min(cap, raw.current));
        let anchor = raw.lastRegenAt;
        if (current >= cap) {
            return { current: cap, cap, nextPointInSec: 0 };
        }
        const gained = Math.floor((now - anchor) / stepMs);
        if (gained > 0) {
            current = Math.min(cap, current + gained);
            anchor += gained * stepMs;
        }
        const nextPointInSec = current >= cap
            ? 0
            : Math.max(0, Math.ceil((anchor + stepMs - now) / MS_PER_SEC));
        return { current, cap, nextPointInSec };
    }

    /** 顶栏一格：value 缺失 / 占位槽 → null（View 画「—」，不能画 0 冒充真实存量）。 */
    function hudCellOf(slot: ChromeSlotDef, placeholder: boolean): HudCell {
        // 资源名以 content.resources[].name 为准（投影头注的同一纪律）；体力不是 ResourceDef，
        // 只有它和占位槽回落到 screenChrome 的 label。
        const label = resourceNameById.has(slot.key) ? nameOf(slot.key) : slot.label;
        // 占位槽没有对应商城页（赛季币/购买货币系统未开）：route 给 null，View 不做点击反馈，
        // 免得玩家点了「—」跳进一个空页。其余胶囊共用 topBar.shopRoute.page，按 key 定位条目。
        const shopPage = placeholder ? null : (hotspots.screenChrome.topBar.shopRoute?.page ?? null);
        const iconGlyph = slot.iconGlyph;
        if (placeholder) {
            return {
                key: slot.key, label, iconGlyph, shopPage,
                value: PLACEHOLDER_NONE, cap: PLACEHOLDER_NONE, placeholder: true, atCap: false,
            };
        }
        const raw = snapshot.resources[slot.key];
        const value = typeof raw === 'number' ? raw : PLACEHOLDER_NONE;
        const capRaw = snapshot.storageCap[slot.key];
        const cap = slot.showCap && typeof capRaw === 'number' ? capRaw : PLACEHOLDER_NONE;
        const atCap = value !== null && cap !== null && value >= cap;
        return { key: slot.key, label, iconGlyph, shopPage, value, cap, placeholder: false, atCap };
    }

    /**
     * 左栏可见数：可用高度扣掉翻页行（pagerH + gap）后能放几个「按钮 + 间距」。
     * 不写死 6 —— 改 JSON 高度或加按钮，翻页规则自动跟着变（用户要求「过多则翻页」）。
     */
    function railVisibleOf(): number {
        const rail = hotspots.screenChrome.leftRail;
        const pitch = rail.buttonH + rail.gap;
        const usable = rail.h - (rail.pagerH + rail.gap);
        const fit = Math.floor(usable / pitch);
        return Math.max(1, fit);
    }

    /**
     * 主城通用栏视图模型（S3.5）。View 只消费返回值：
     * 数值取快照 / 内容表，几何取 hotspots.screenChrome，两者都不在 View 里重算。
     * badge 本期恒 0（活动/邮件未接业务），保留字段是为了 M4 接红点时不用改契约。
     */
    function hudModel(now: number): ChromeModel {
        const chrome = hotspots.screenChrome;
        const cells = chrome.topBar.resources.map((s) => hudCellOf(s, false));
        const reserved = chrome.topBar.reserved.map((s) => hudCellOf(s, s.placeholder === true));
        const rail = chrome.leftRail.items.map((it) => ({ key: it.key, label: it.label, badge: 0 }));
        const railVisible = railVisibleOf();
        return {
            level: snapshot.fortress.level,
            stamina: staminaView(now),
            cells,
            reserved,
            rail,
            railVisible,
            railPageCount: Math.max(1, Math.ceil(rail.length / railVisible)),
        };
    }

    /**
     * 一次出征的体力账单（S3.5 追加）：远征扫荡 = 战斗数 × 单场；遗物减费只改单场价。
     * 公式在 FortressStamina.chargeOf（唯一位置），这里只做「投影 → 内容表」的接线，
     * M4 的远征/扫荡入口直接调它，不另写一份乘法。
     */
    function staminaCharge(battleCount: number, hasRelic: boolean): StaminaCharge {
        return chargeOf(content.stamina.cost, battleCount, hasRelic);
    }

    /**
     * 体力不足时补一次（S3.5 追加，用户 2026-11-08）：用一条渠道把差额补掉。
     * 规则全在 FortressStamina.replenishOf（只补差额 / 不越上限 / 不自动重试），
     * 这里只把 `view` 原样传下去——上限与当前值只有 hudModel 给出的那份算数。
     */
    function staminaReplenish(shortfall: number, amount: number, view: StaminaView): StaminaReplenish {
        return replenishOf(shortfall, amount, view);
    }

    /** 已定价的补充渠道；本期 amount 全为 null → 空数组（不编价格，见 content 的 note）。 */
    function staminaReplenishChannels(): StaminaReplenishChannelDef[] {
        return availableReplenishChannels(content.stamina.replenish);
    }

    // ── S4：产出闭环 / 要塞等级 / 详情面板（M1 单建筑闭环的可见面）──────────────

    /** 待收取产出预览（04 §2.5 / §4.1 同一公式）：只算不写，客户端不入账。 */
    function pendingProduction(now: number): ProductionPreview {
        const settle = settleProduction(
            snapshot, content, now, snapshot.capOfflineH * MS_PER_SEC * SEC_PER_MIN * SEC_PER_MIN,
        );
        return { delta: settle.delta, capped: settle.capped };
    }

    /** 要塞等级 = 快照字段（写入点只有黑鸦大厅的收取事务，01 §1.1 / 04 §2.4a）。 */
    function fortressLevel(): number {
        return snapshot.fortress.level;
    }

    /** 建筑位曲线：取 keepLevel ≤ 当前等级的最大档（内容表严格升序，见 G.2 规则 7）；缺曲线 → 0。 */
    function buildingSlots(): number {
        let slots = 0;
        for (const row of content.fortress.buildingSlots) {
            if (row.keepLevel <= snapshot.fortress.level) slots = row.slots;
        }
        return slots;
    }

    /** status=2 的队列项（dock「搜集」与列表「全部收取」共用的唯一判定）。 */
    function claimableQueueIds(): number[] {
        return snapshot.buildQueue
            .filter((q) => isQueueClaimable(q))
            .map((q) => q.queueId)
            .sort((a, b) => a - b);
    }

    /** firstUnlockLevel 的唯一来源是 hotspots.json 的落位数据（禁止写死等级）。 */
    const firstUnlockById = new Map<string, number>();
    for (const region of hotspots.regions) {
        for (const b of region.buildings) firstUnlockById.set(b.id, b.firstUnlockLevel);
    }

    /** 按建筑 id 找它的派生视图（详情面板从建筑 id 进入，不再依赖"从哪个区点进来"）。 */
    function viewOf(buildingId: string): BuildingView | null {
        for (const region of hotspots.regions) {
            const found = viewsOf(region.id).filter((v) => v.placement.id === buildingId);
            if (found.length > 0) return found[0];
        }
        return null;
    }

    /** 「待收取：木材 +360、石料 +50」（只列 > 0 的项；全 0 → 暂无）。 */
    function pendingTextOf(delta: Record<string, number>): string {
        const parts: string[] = [];
        for (const r of Object.keys(delta)) {
            if (delta[r] > 0) parts.push(`${nameOf(r)} +${delta[r]}`);
        }
        return parts.length > 0 ? parts.join(PREVIEW_JOINER) : DETAIL_LABEL_NONE;
    }

    /** 倒计时文案（详情面板用；View 不做算术，剩余秒数在这里算好）。 */
    function remainTextOf(completeAt: number, now: number): string {
        const sec = Math.max(0, Math.ceil((completeAt - now) / MS_PER_SEC));
        if (sec < SEC_PER_MIN) return `${DETAIL_REMAIN_PREFIX}${sec}s`;
        const m = Math.floor(sec / SEC_PER_MIN);
        return `${DETAIL_REMAIN_PREFIX}${m}m${sec % SEC_PER_MIN}s`;
    }

    /**
     * 详情面板模型（05 §K.2）。**文案与按钮态全部在这里定**，View 只渲染：
     * M1/M2 没有队列面板（M4 才建），所以 BUILDING 态的主按钮是「查看队列」跳列表 queue 视图，
     * 次按钮直接给「取消」——否则详情面板里就没有取消入口，F3 的"详情→取消"路径会断。
     */
    function detailModel(buildingId: string, now: number): BuildingDetailModel | null {
        const v = viewOf(buildingId);
        if (v === null) return null;
        const def = defById.get(buildingId);
        const curDef = def?.levels[v.level - 1];
        const nextDef = v.unlocked ? def?.levels[v.level] : undefined;
        const state = rowStateOf(v);
        const q = queueByBuilding.get(buildingId);
        const unlockAt = firstUnlockById.get(buildingId);

        const lines: string[] = [];
        let stateText = DETAIL_STATE_TEXT[state];
        if (state === 'BUILDING' && q !== undefined) {
            stateText += remainTextOf(q.completeAt, now);
        }
        if (state === 'CLAIMABLE') stateText += DETAIL_REMAIN_HINT;
        lines.push(DETAIL_LABEL_STATE + stateText);
        lines.push(DETAIL_LABEL_PRODUCE + summaryOf(curDef));
        const preview = previewOf(curDef, nextDef);
        if (preview !== '') lines.push(DETAIL_LABEL_NEXT + preview);
        const cost = costOf(nextDef);
        if (cost !== '') lines.push(DETAIL_LABEL_COST + cost);
        const pending = pendingProduction(now);
        lines.push(DETAIL_LABEL_PENDING + pendingTextOf(pending.delta));
        // 仓储：逐资源一行（键集合来自快照 storageCap，即服务端现算的双来源上限）。
        // 「已满」与角标**同一个判据函数**（atStorageCap）——这是"角标亮 ⇔ 详情有解释"的结构保证。
        for (const res of content.resources) {
            const cap = snapshot.storageCap[res.id];
            if (cap === undefined) continue;
            const value = snapshot.resources[res.id] ?? 0;
            const full = atStorageCap(res.id) ? DETAIL_LABEL_FULL : '';
            lines.push(`${res.name} ${value}/${cap}${full}`);
        }

        // 按钮：主按钮随五态（05 §K.2）；次按钮只在"可取消"时出现（M1/M2 的取消入口）
        let actionLabel = DETAIL_ACTION_UPGRADE;
        let action: BuildingDetailModel['action'] = 'upgrade';
        let actionEnabled = v.unlocked && v.upgradable;
        let lockHint = '';
        if (state === 'LOCKED') {
            actionLabel = `${DETAIL_LOCK_PREFIX}${unlockAt ?? def?.unlockRequires.fortressLevel ?? 0}${DETAIL_LOCK_SUFFIX}`;
            action = 'none';
            actionEnabled = false;
            lockHint = actionLabel;
        } else if (state === 'MAXED') {
            actionLabel = DETAIL_ACTION_MAXED;
            action = 'none';
            actionEnabled = false;
        } else if (state === 'CLAIMABLE') {
            actionLabel = DETAIL_ACTION_CLAIM;
            action = 'claim';
            actionEnabled = q !== undefined;
        } else if (state === 'BUILDING') {
            actionLabel = DETAIL_ACTION_QUEUE;
            action = 'queue';
            actionEnabled = true;
        }
        const canCancel = state === 'BUILDING'
            && q !== undefined
            && now < q.completeAt;
        // 产出是否已因仓储触顶而停止：与角标、资源行同一个判据（见 atStorageCap 注释）。
        // 不再用 `pending.capped` —— 那是"本次结算窗口溢出了多少"，与"库存是否已满"是两件事。
        const atCap = producesAtCap(def, v.level);

        const model: BuildingDetailModel = {
            buildingId,
            name: v.placement.name,
            level: v.level,
            maxLevel: v.maxLevel,
            state,
            lines,
            actionLabel,
            action,
            actionEnabled,
            secondaryLabel: DETAIL_ACTION_CANCEL,
            secondaryAction: canCancel ? 'cancel' : 'none',
            secondaryEnabled: canCancel,
            lockHint,
            productionAtCap: atCap,
        };
        if (q !== undefined) {
            model.queueId = q.queueId;
            model.completeAt = q.completeAt;
        }
        return model;
    }

    // ── 科技面板（M2-2B，01 §4 / 04 §2.2）────────────────────────────────────

    /** 节点名/树名/建筑名一律取内容表，面板里不出现任何写死的中文科技名。 */
    const techById = new Map<string, TechNodeDef>();
    for (const node of content.tech.nodes) techById.set(node.id, node);
    const treeNameById = new Map<string, string>();
    const treeOrderIndex = new Map<string, number>();
    content.tech.trees.forEach((t, i) => {
        treeNameById.set(t.id, t.name);
        treeOrderIndex.set(t.id, i);
    });
    const buildingNameById = new Map<string, string>();
    for (const def of content.buildings) buildingNameById.set(def.id, def.name);

    const doneSet = new Set<string>(snapshot.tech.done);

    /** 在研项按 techId 索引（取消按钮要 `queueId`，而 `tech.researching` 只有 techId）。 */
    const researchQueueByTech = new Map<string, BuildQueueItemDTO>();
    for (const q of snapshot.buildQueue) {
        if (q.taskType !== TASK_TYPE.RESEARCH) continue;
        if (q.techId === undefined || q.techId === null) continue;
        if (!isQueueInProgress(q)) continue;
        researchQueueByTech.set(q.techId, q);
    }

    /** 图书馆等级 = RE01 实例等级（没有实例即 Lv0；层级门槛会先把它拦在 2011）。 */
    const libraryLevel = levelById.get(LIBRARY_BUILDING_ID) ?? 0;

    /**
     * LOCKED 的原因：**点名缺哪一条**，且顺序与权威层 `researchTech` 的校验顺序一致
     * （前置 → 图书馆 → 建筑资格）。这样"面板上写的"和"点下去会收到的 2011 message"
     * 是同一句话的两个出口——玩家不会看到面板说需图书馆、回执却说前置没研。
     *
     * 多条同时缺时全列出来（`；` 连接），而不是只报第一条：
     * 只报第一条会让玩家修完一条再撞下一条，来回两次才知道有第二道门。
     */
    function techLockReason(node: TechNodeDef): string {
        const parts: string[] = [];
        const missing = node.requires.filter((r) => !doneSet.has(r));
        if (missing.length > 0) {
            // 前置显示**名字**（内容表 name），id 只作兜底：面板上出现 `ef_01` 是给开发看的，不是给玩家看的。
            parts.push(TECH_REASON_PREREQ + missing.map((r) => techById.get(r)?.name ?? r).join(PREVIEW_JOINER));
        }
        const needLibraryLevel = techTierLibraryLevel(content, node.tier);
        if (libraryLevel < needLibraryLevel) {
            parts.push(`${TECH_REASON_LIBRARY}${needLibraryLevel}（T${node.tier}）`);
        }
        const rb = node.requiresBuilding;
        if (rb !== undefined) {
            const have = levelById.get(rb.buildingId) ?? 0;
            if (have < rb.level) {
                parts.push(`${TECH_REASON_BUILDING}${buildingNameById.get(rb.buildingId) ?? rb.buildingId} Lv${rb.level}`);
            }
        }
        return parts.join(TECH_REASON_JOINER);
    }

    /**
     * 单节点 → 四态。判定顺序即语义优先级：
     *   ① 已研（永久生效，与是否有队列项无关）；
     *   ② 在研（`tech.researching` 是队列的投影，两者任一命中即认为在研，避免短暂不一致时面板闪一下"可研发"）；
     *   ③ 三道门（前置/层级/建筑）缺一 → LOCKED；
     *   ④ 否则 AVAILABLE。
     *
     * **瞬态原因不进 LOCKED**：研位满（2013）与资源不足（2003）都不是"结构性不可研"，
     * 研位一分钟后就空、资源刷几趟就有。把它们折进 LOCKED 会让面板每次刷新都改文案，
     * 而且四态里没有第五个位置放"缺资源"。这类原因由权威层回执说明（R4/R7 用例覆盖）。
     */
    function techRowState(node: TechNodeDef, reason: string): TechRowState {
        if (doneSet.has(node.id)) return 'DONE';
        if (researchQueueByTech.has(node.id) || snapshot.tech.researching.some((r) => r.techId === node.id)) {
            return 'RESEARCHING';
        }
        if (reason !== '') return 'LOCKED';
        return 'AVAILABLE';
    }

    /** 整行文案：`名称 · T阶 · 状态[ · 原因] · 消耗 · 时长 · 效果`。View 不拼任何一项。 */
    function techTextOf(node: TechNodeDef, state: TechRowState, reason: string): string {
        const parts: string[] = [node.name, `${TECH_TIER_PREFIX}${node.tier}`, TECH_STATE_TEXT[state]];
        if (state === 'LOCKED' && reason !== '') parts.push(reason);
        const cost = Object.keys(node.cost).map((r) => `${nameOf(r)} ${node.cost[r]}`).join(COST_JOINER);
        if (cost !== '') parts.push(cost);
        parts.push(formatDuration(node.researchDurationSec));
        parts.push(node.effect);
        return parts.join(TECH_JOINER);
    }

    /**
     * 面板页大小：由列表页几何现算（`floor(listH / rowH)` = 6），不写死。
     * 科技行与建筑行共用同一套面板九宫格（本面板禁新美术，只换行内容），所以页大小也必须
     * 跟着那份几何走——否则改 JSON 行高后，建筑列表变 5 行、科技面板还是 6 行，最后一行的
     * 按钮会掉到面板外面去。
     */
    function techPageSize(): number {
        const page = hotspots.regionListPage;
        const fit = Math.floor(page.listH / page.rowH);
        return Math.max(1, fit);
    }

    /**
     * 科技面板模型（05 §K.2 同一套面板骨架）：三棵树共 41 节点，按 树 → 层级 → id 排序后分页。
     *
     * 排序**不用**四态优先（与建筑列表刻意不同）：科技树是"骨架 + 进度"的阅读结构，
     * 把已研的挑到顶部会让同一棵树的 T1/T2/T3 互相错位，玩家就看不出前置链了。
     * 树内按 tier 升序正好把"能不能研"按从易到难铺开。
     *
     * `page` 越界钳到最后一页（契约明文）：翻页状态属于渲染，投影只保证纯函数。
     * 节点数为 0 时仍返回 1 页空列表，避免 View 出现 pageCount=0 的除零分支。
     */
    function techPanel(page: number, now: number): TechPanelModel {
        const rows: TechNodeView[] = [];
        for (const node of content.tech.nodes) {
            const reason = doneSet.has(node.id) ? '' : techLockReason(node);
            const state = techRowState(node, reason);
            const q = researchQueueByTech.get(node.id);
            let action: TechNodeView['action'] = 'none';
            let queueId: number | null = null;
            if (state === 'AVAILABLE') {
                action = 'research';
            } else if (state === 'RESEARCHING' && q !== undefined) {
                // 已到点（等下一帧 advanceQueue 落 done）时不给取消：那时取消必然被权威层拒
                // （只允许 status=0 且未到点），面板给了按钮就是骗一次点击。
                queueId = q.queueId;
                action = now < q.completeAt ? 'cancel' : 'none';
            }
            rows.push({
                id: node.id,
                name: node.name,
                treeId: node.tree,
                treeName: treeNameById.get(node.tree) ?? node.tree,
                tier: node.tier,
                effect: node.effect,
                state,
                text: techTextOf(node, state, reason),
                action,
                queueId,
                reason: state === 'LOCKED' ? reason : '',
            });
        }
        rows.sort((a, b) => {
            const ta = treeOrderIndex.get(a.treeId) ?? Number.MAX_SAFE_INTEGER;
            const tb = treeOrderIndex.get(b.treeId) ?? Number.MAX_SAFE_INTEGER;
            if (ta !== tb) return ta - tb;
            if (a.tier !== b.tier) return a.tier - b.tier;
            return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
        });

        const pageSize = techPageSize();
        const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
        const clamped = Math.min(Math.max(0, Math.floor(page)), pageCount - 1);
        const start = clamped * pageSize;
        const slots = researchSlotsAt(content, libraryLevel);
        const busySlots = snapshot.buildQueue.filter(
            (q) => q.taskType === TASK_TYPE.RESEARCH && isQueueInProgress(q),
        ).length;
        return {
            title: `${TECH_TITLE_PREFIX}${doneSet.size}/${content.tech.nodes.length}`
                + `${TECH_JOINER}${TECH_TITLE_SLOTS}${busySlots}${TECH_SLOT_SEP}${slots}`
                + `${TECH_JOINER}${TECH_TITLE_LIBRARY}${libraryLevel}`,
            rows: rows.slice(start, start + pageSize),
            page: clamped,
            pageCount,
            pageSize,
            doneCount: doneSet.size,
            totalCount: content.tech.nodes.length,
            busySlots,
            researchSlots: slots,
        };
    }

    /** 无分页、无业务推断泄漏至 View 的新工作台投影。 */
    function techWorkspace(now: number): TechWorkspaceModel {
        const stages: TechStageView[] = content.tech.nodes.map((node) => {
            const reason = doneSet.has(node.id) ? '' : techLockReason(node);
            const state = techRowState(node, reason);
            const q = researchQueueByTech.get(node.id);
            const requiredLibraryLevel = techTierLibraryLevel(content, node.tier);
            const rb = node.requiresBuilding;
            const haveBuilding = rb === undefined ? 0 : (levelById.get(rb.buildingId) ?? 0);
            const missingBuilding = rb !== undefined && haveBuilding < rb.level
                ? `${buildingNameById.get(rb.buildingId) ?? rb.buildingId} Lv${rb.level}（当前 Lv${haveBuilding}）`
                : null;
            const missing = node.requires.filter((r) => !doneSet.has(r)).map((r) => {
                const dep = techById.get(r);
                const depQueue = researchQueueByTech.get(r);
                return {
                    id: r, name: dep?.name ?? r,
                    state: depQueue !== undefined ? 'RESEARCHING' as const : 'LOCKED' as const,
                };
            });
            let action: TechStageView['action'] = 'none';
            let queueId: number | null = null;
            if (state === 'AVAILABLE') action = 'research';
            if (state === 'RESEARCHING' && q !== undefined) {
                queueId = q.queueId;
                if (now < q.completeAt) action = 'cancel';
            }
            const costText = Object.keys(node.cost)
                .map((resource) => `${nameOf(resource)} ×${node.cost[resource]}`).join(' · ');
            const remainingSec = q === undefined ? null : Math.max(0, Math.ceil((q.completeAt - now) / 1000));
            return {
                id: node.id, name: node.name, treeId: node.tree,
                treeName: treeNameById.get(node.tree) ?? node.tree,
                tier: node.tier, effect: node.effect, state,
                text: techTextOf(node, state, reason), reason: state === 'LOCKED' ? reason : '',
                action, queueId, requires: [...node.requires], missing,
                requiredLibraryLevel, missingBuilding, costText,
                durationText: formatDuration(node.researchDurationSec), remainingSec,
            };
        });
        /** 仅同树 + 名称尾部的罗马数字（I~V）合并；节点与 requires 永远不合并。 */
        const seriesName = (name: string): string => name.replace(/\s+[IVX]+$/, '');
        const groups = new Map<string, TechGroupView>();
        const groupIdByStage = new Map<string, string>();
        for (const stage of stages) {
            const key = `${stage.treeId}:${seriesName(stage.name)}`;
            let group = groups.get(key);
            if (group === undefined) {
                group = {
                    id: key, treeId: stage.treeId, name: seriesName(stage.name),
                    stageIds: [], doneCount: 0, totalCount: 0,
                    tier: stage.tier, state: 'LOCKED', requiresGroups: [],
                };
                groups.set(key, group);
            }
            group.stageIds.push(stage.id);
            group.totalCount++;
            group.tier = Math.min(group.tier, stage.tier);
            if (stage.state === 'DONE') group.doneCount++;
            groupIdByStage.set(stage.id, key);
        }
        for (const group of groups.values()) {
            group.stageIds.sort((a, b) => {
                const aa = techById.get(a)!;
                const bb = techById.get(b)!;
                return aa.tier - bb.tier || a.localeCompare(b);
            });
            const groupStages = group.stageIds.map((id) => stages.find((s) => s.id === id)!);
            const current = groupStages.find((s) => s.state !== 'DONE') ?? groupStages[groupStages.length - 1];
            group.state = group.doneCount === group.totalCount ? 'DONE'
                : groupStages.some((s) => s.state === 'RESEARCHING') ? 'RESEARCHING' : current.state;
            const deps = new Set<string>();
            for (const stage of groupStages) {
                for (const req of stage.requires) {
                    const other = groupIdByStage.get(req);
                    if (other !== undefined && other !== group.id) deps.add(other);
                }
            }
            group.requiresGroups = [...deps];
        }
        const trees = content.tech.trees.map((tree) => {
            const owned = stages.filter((stage) => stage.treeId === tree.id);
            return {
                id: tree.id, name: tree.name, doneCount: owned.filter((s) => s.state === 'DONE').length,
                totalCount: owned.length,
                requiredLibraryLevel: Math.min(...owned.map((s) => s.requiredLibraryLevel)),
            };
        });
        const slots: TechWorkspaceModel['slots'] = [];
        const slotRules = content.tech.researchSlotsByLibraryLevel;
        const maxSlots = Math.max(...slotRules.map((rule) => rule.slots));
        const currentSlots = researchSlotsAt(content, libraryLevel);
        for (let index = 1; index <= maxSlots; index++) {
            const q = snapshot.buildQueue.find((item) => item.taskType === TASK_TYPE.RESEARCH
                && isQueueInProgress(item) && item.queueSlot === index);
            slots.push({
                index, unlocked: index <= currentSlots,
                unlockLibraryLevel: slotRules.find((rule) => rule.slots >= index)?.libraryLevel ?? 1,
                techId: q?.techId ?? null,
                techName: q?.techId === undefined || q.techId === null ? null
                    : techById.get(q.techId)?.name ?? q.techId,
                remainingSec: q === undefined ? null : Math.max(0, Math.ceil((q.completeAt - now) / 1000)),
            });
        }
        return {
            title: `科技 ${doneSet.size}/${stages.length} · 研位 ${slots.filter((s) => s.techId !== null).length}/${currentSlots}`
                + ` · 图书馆 Lv${libraryLevel}`,
            libraryLevel, doneCount: doneSet.size, totalCount: stages.length,
            trees, groups: [...groups.values()], stages, slots,
        };
    }

    return {
        resolveRegionL1,
        regionL1Input,
        regionConstructionVisual,
        regionRows,
        l2Indicators,
        l2VisibleCount,
        dockBusyRatio,
        slotState,
        hasAccelerate,
        hudModel,
        staminaCharge,
        staminaReplenish,
        staminaReplenishChannels,
        pendingProduction,
        detailModel,
        techPanel,
        techWorkspace,
        fortressLevel,
        buildingSlots,
        claimableQueueIds,
    };
}
