/**
 * S1-0 · 要塞系统接口契约（四条线唯一字段名来源）
 *
 * 权威来源（逐字段对照，不得凭记忆改名）：
 *   - 04_服务端权威契约.md §2.1 / §2.8 / §3   → 快照 DTO、响应包络、状态码、错误码
 *   - 03_技术架构与客户端设计.md §G.1         → 内容表 schema
 *   - design/fortress/hotspots.json (v3.0)    → 区域落位、枚举、约束常量、列表页规格
 *
 * 三条硬规则：
 *   1. 本文件零 `cc` 依赖、零副作用、零实现；它是纯类型 + 常量 + 一个注册点。
 *      任何线 import 它都不会把 Cocos 依赖链拉进纯逻辑编译。
 *   2. 所有机器键以本文件为唯一来源。写死字符串（如 'HL01'、'storageAtCap'、
 *      'UPGRADABLE'）在别处出现时，必须是从这里 import 的常量或类型，
 *      不允许「复制一份字面量」。
 *   3. 字段名裁定（2026-11-08）：建筑 id 采用 01 §5 与 hotspots.json 同源的
 *      HL01/PR01/MI01/RE01/CM01 编码；03 §G.1 里的 `sawmill`/`quarry` 是
 *      schema 示例值，不是机器键——内容表、快照、落位 JSON 必须能按 id 对上。
 *
 * ⚠ `FORTRESS_ENDPOINTS.ACCELERATE` 是端点常量的唯一声明处，标注 M3+。
 *    qa 的「M1/M2 客户端零 accelerate 引用」断言必须排除本文件，
 *    检查 `assets/scripts/Fortress/**` 下其余 .ts 是否 import / 调用它。
 *    （03 §H M1 验收⑤ 的原意是「不得引用」，不是「不得声明」。）
 */

// ─────────────────────────────────────────────────────────────────────────────
// A. 快照 DTO（04 §2.1，服务端下发，字段逐字对齐）
// ─────────────────────────────────────────────────────────────────────────────

/** build_queue.status（04 §3.3 / R-09 三态 + 取消终态）。
 *  0 进行中 → 2 已完工待收取 → 1 已收取生效；3 已取消。
 *  注意 1 与 2 的数值顺序故意不连续：2 在 1 之前发生，别按数值排序理解状态机。 */
export const BUILD_QUEUE_STATUS = {
    IN_PROGRESS: 0,
    CLAIMED_EFFECTIVE: 1,
    COMPLETE_PENDING_CLAIM: 2,
    CANCELLED: 3,
} as const;
export type BuildQueueStatus =
    (typeof BUILD_QUEUE_STATUS)[keyof typeof BUILD_QUEUE_STATUS];

/** build_queue.task_type（04 §3.3）：升级与研发共表。 */
export const TASK_TYPE = { UPGRADE: 0, RESEARCH: 1 } as const;
export type TaskType = (typeof TASK_TYPE)[keyof typeof TASK_TYPE];

/** 模型 1：有记录即已解锁且 level >= 1，不存在 level=0 的建筑实例。 */
export interface BuildingInstanceDTO {
    buildingId: string;
    level: number;
}

/** 快照中单个队列项。cancelRefundRate 由服务端现算后下发（1.0 | 0.6），
 *  客户端只读、不做时间算术（R-03）。acceleratePreview 是 M3+ 预置字段。 */
export interface BuildQueueItemDTO {
    queueId: number;
    taskType: TaskType;
    queueSlot: number;
    buildingId: string | null;
    techId?: string | null;
    targetLevel: number;
    startedAt: number;
    completeAt: number;
    status: BuildQueueStatus;
    cancelRefundRate: 1.0 | 0.6;
    acceleratePreview?: AcceleratePreviewDTO;
}

/** 04 §2.4b：全部数值由服务端现算，客户端零计算、零排序、零减法。 */
export interface AcceleratePreviewDTO {
    preselectedSource: 'free' | 'item' | 'iap';
    freeLeft: number;
    options: ReadonlyArray<{
        source: 'free' | 'item' | 'iap';
        itemId?: string;
        previewRemainSeconds: number;
    }>;
}

/** 04 §2.1 快照 data.snapshot 本体。 */
export interface FortressSnapshot {
    fortress: {
        level: number;
        version: number;          // 乐观锁版本，所有写命令 +1
        lastSettledAt: number;    // epoch ms，产出结算游标（铁律 1）
    };
    /** 服务端现算的双来源仓储上限，键为 resource id（04 §2.1 v3.0）。 */
    storageCap: Record<string, number>;
    /** 本次生效的离线封顶小时数；依赖 ageDays，客户端不得自行推导。 */
    capOfflineH: number;
    queueSlots: {
        base: number;             // 恒 2
        paidExt: number;          // 0 | 1
        monthlyCard: number;      // 0 | 1
        total: number;            // service 层解析，1~2 基础 / 3 付费 / 4 月卡
    };
    resources: Record<string, number>;
    /**
     * 体力（S3.5，02 §?）：只存「当前值 + 上次回复锚点」，上限由 content.stamina 现算，
     * 不存在快照里（改卡不改上限 = 只改 content，不必回写存档）。
     * 旧快照 / 旧 fixture 无此键 → 投影按 0 点、锚点取 fortress.lastSettledAt 退化，
     * 因此本字段可选；服务端上线后必须下发。
     */
    stamina?: {
        current: number;
        /** epoch ms：上一次「按满点结算」的锚点；每满一点前移 regenSecPerPoint */
        lastRegenAt: number;
        /** 当前持有的月卡/周卡（键对应 content.stamina.cards） */
        cards?: Record<string, boolean>;
    };
    buildings: BuildingInstanceDTO[];
    buildQueue: BuildQueueItemDTO[];
    tech: {
        done: string[];
        researching: ReadonlyArray<{ techId: string; completeAt: number }>;
    };
}

/** 04 §2 通用响应包络。 */
export interface ApiEnvelope<T> {
    code: number;
    msg: string;
    data: T;
    serverTime: number;           // epoch ms，客户端据此更新 serverOffset
}

/** 04 §2.1 GET /fortress/snapshot 的 data。 */
export interface SnapshotData {
    snapshot: FortressSnapshot;
    settleDelta: Record<string, number>;
    /** 仅当 contentVersion 与请求不一致时附完整内容表。 */
    content?: FortressContent;
    contentVersion: number;
}

export type SnapshotResponse = ApiEnvelope<SnapshotData>;

// ─────────────────────────────────────────────────────────────────────────────
// B. 内容表 schema（03 §G.1，服务端与客户端共用同一规则集校验）
// ─────────────────────────────────────────────────────────────────────────────

import type { ResourceDef, StaminaDef, StaminaCostDef, StaminaCharge, StaminaReplenishKind, StaminaReplenishChannelDef, StaminaReplenishDef, StaminaReplenish, ModifierDef, ProductionCurveDef, BuildingLevelDef, BuildingDef, TechNodeDef, FortressContent } from './FortressContentContracts';
export type { ResourceDef, StaminaDef, StaminaCostDef, StaminaCharge, StaminaReplenishKind, StaminaReplenishChannelDef, StaminaReplenishDef, StaminaReplenish, ModifierDef, ProductionCurveDef, BuildingLevelDef, BuildingDef, TechNodeDef, FortressContent } from './FortressContentContracts';

// ─────────────────────────────────────────────────────────────────────────────
// C. 状态枚举与判定链（hotspots.json meta.state / 03 §E.3）
// ─────────────────────────────────────────────────────────────────────────────

/** 区域 L1（聚合态）。与 BuildingL1State 是两个独立类型，禁止共用 union / switch。 */
export type RegionL1State = 'LOCKED' | 'BUILDING' | 'UPGRADABLE' | 'MAXED' | 'NORMAL';

/** 有序优先级链，自上而下命中即停（05 §C.1a）。
 *  CLAIMABLE 永远不进 L1——它是 L2 指示件 buildCompleteClaimable。 */
export const REGION_L1_RESOLVE_CHAIN: readonly RegionL1State[] = [
    'LOCKED', 'BUILDING', 'UPGRADABLE', 'MAXED', 'NORMAL',
] as const;

/** 区域 L1 判定输入。由 FortressProjection 从快照 + 内容表拼装。 */
export interface RegionL1Input {
    regionId: string;
    fortressLevel: number;
    buildings: ReadonlyArray<{
        buildingId: string;
        level: number;
        maxLevel: number;
        unlocked: boolean;
        upgrading: boolean;      // buildQueue 中 status=0 且 buildingId 命中
        claimable: boolean;      // buildQueue 中 status=2 且 buildingId 命中
        /** ★ 是否满足升级条件（资源充足 + 前置满足 + 未满级），由 Projection 从快照与内容表现算。
         *  **不能**只用 `level < maxLevel` 代替：那会让 UPGRADABLE 与 MAXED 互补，
         *  把「已解锁、无施工」的所有组合吃光，NORMAL 变成永远不可达的死枚举值
         *  （2026-11-08 S1 穷举 64 组合实测：NORMAL 命中 0 次）。
         *  M0 假快照缺资源/前置数据，缺省视为 true（可由 `level < maxLevel` 兜底）；
         *  S2 接真实快照后必须改为按 content 的 cost 与 unlockRequires 现算。 */
        upgradable?: boolean;
    }>;
}
export type RegionL1Resolver = (input: RegionL1Input) => RegionL1State;

/** 05 §C.2：区域施工角标的只读显示模型，由投影挑选最早完工任务并计算径向进度。
 *  不把队列任务的时间推导散落到 HomeView / 美术 Runtime。 */
export interface RegionConstructionVisual {
    count: number;
    remainingText: string;
    progress01: number;
    nearComplete: boolean;
}

/** 列表页行状态（建筑粒度）。CLAIMABLE 在这里是合法值，因为它参与 K.7.4 排序。 */
export type BuildingRowState =
    'CLAIMABLE' | 'UPGRADABLE' | 'BUILDING' | 'NORMAL' | 'MAXED' | 'LOCKED';

/** K.7.4 固定排序，不提供手动排序；同级按 buildingId 升序。 */
export const REGION_ROW_SORT_ORDER: readonly BuildingRowState[] = [
    'CLAIMABLE', 'UPGRADABLE', 'BUILDING', 'NORMAL', 'MAXED', 'LOCKED',
] as const;

/** 队列槽位视觉态（03 §E.3 第 2 条），纯客户端投影，不新增服务端契约。 */
export type SlotState =
    | 'IDLE' | 'BUILDING' | 'FINISHING' | 'CLAIMABLE'
    | 'SLOT_LOCKED_IAP' | 'SLOT_LOCKED_PASS' | 'PASS_EXPIRED';

/** L2 指示件（hotspots.json meta.l2Indicators，v3.0 三个 key 已统一 camelCase）。 */
export type L2IndicatorKey = 'storageAtCap' | 'idleClaimable' | 'buildCompleteClaimable';

/** 折叠优先级：漏做的代价排序，storageAtCap 永不折叠。 */
export const L2_FOLD_PRIORITY: readonly L2IndicatorKey[] = [
    'storageAtCap', 'buildCompleteClaimable', 'idleClaimable',
] as const;

/** 替换式导航的唯一返回目标。缺 returnTo 必须 fail-fast，禁止 `|| 'fortress'` 兜底。 */
export type ReturnTo = 'queue' | 'fortress' | 'region';
export const RETURN_TO_VALUES: readonly ReturnTo[] = ['queue', 'fortress', 'region'] as const;

/** L3 手势瞬时态：View 内部持有，不进 Projection。 */
export type L3InteractionState = 'selected' | 'pressed' | 'longPressPreview' | null;

// ─────────────────────────────────────────────────────────────────────────────
// D. 只读投影（03 §A.1 / §A.2 FortressProjection.ts 实现此接口）
// ─────────────────────────────────────────────────────────────────────────────

/** M1a 列表页单行。summary/nextLevelPreview/costSummary 为展开态 96px 的追加字段。 */
export interface RegionRow {
    buildingId: string;
    key: string;                 // hotspots.json regions[].buildings[].key
    name: string;
    iconIndex: number;           // 0..15，ui_icon_bld_atlas 行主序
    level: number;
    maxLevel: number;
    state: BuildingRowState;
    summary?: string;
    nextLevelPreview?: string;
    costSummary?: string;
    /**
     * 行尾 `›` 与「展开 / 查看详情」是否可用（M1 修复轮：此前只声明、无产出方也无消费方）。
     * **唯一产出方**：`FortressProjection.regionRows`（值 = 该建筑是否已解锁，即
     * detailModel 可取且行可展开）；**唯一消费方**：`FortressRegionListView`
     * （主行点击展开、`btn_detail` 都判它，不再各自判 `state !== 'LOCKED'`）。
     * 必填而非可选：让"忘了产出"变成编译错误，而不是运行时 `undefined`（那是静默假状态）。
     */
    hasDetail: boolean;
    /** S3：该行命中 buildQueue 项的 queueId（status=0 或 2 时存在），取消/收取按它定位。
     *  缺省 = 该行无队列项；View 不得自行按 buildingId 反查快照（反查是第二套真相源）。 */
    queueId?: number;
    /** S3：该队列项的绝对完工时刻（epoch ms），倒计时显示 `completeAt - now`。
     *  只由 Projection 从快照透传；**View 禁止用它做任何加减以外的算术**（R-03）。 */
    completeAt?: number;
}

/** View 与列表页的唯一数据入口。View 不判定业务、不修改快照。 */
export interface FortressProjection {
    resolveRegionL1(input: RegionL1Input): RegionL1State;
    /**
     * L1 判定输入的**唯一构造者**（S3 新增）：与 regionRows 共用同一份 viewsOf 派生，
     * 因此「主城某区可升级」与「该区列表至少一行可升级」不可能各算一遍。
     * View 不得再自己拼 RegionL1Input（S2 之前 HomeView 内联拼装，是两套判定的隐患）。
     */
    regionL1Input(regionId: string): RegionL1Input;
    /** 施工倒计时的唯一产出方：当前区没有施工任务时返回 null。 */
    regionConstructionVisual(regionId: string): RegionConstructionVisual | null;
    /** 已按 REGION_ROW_SORT_ORDER 排好序、同级按 buildingId 升序。 */
    regionRows(regionId: string): RegionRow[];
    l2Indicators(regionId: string): L2IndicatorKey[];
    /** > meta.l2MaxVisiblePerBuilding 时折叠为 +N；上限值必须读 json，禁止硬编码 2。 */
    l2VisibleCount(regionId: string): number;
    dockBusyRatio(): number;     // 活跃任务数 / queueSlots.total
    slotState(slot: number): SlotState;
    /** M1/M2 恒 false；M3 接入 04 §2.4b 后 true。 */
    hasAccelerate(): boolean;
    /**
     * 主城通用栏（顶栏 + 左栏）的唯一视图模型构造者（S3.5 新增，05 §K.1/§K.1b）。
     * `now` 由调用方注入（Module 的 nowMs()）：体力回复进度按它现算，
     * 投影自身不读时钟、不写快照 —— 与「真投影是唯一投影」同一口径。
     * View 只消费本方法的返回值，不得自己拿 resources 拼数字或自己算体力回复。
     */
    hudModel(now: number): ChromeModel;
    /**
     * 待收取产出预览（04 §2.5 / §4.1 同一公式，now 由调用方注入）。
     * 伐木场产出闭环的**可见面**：产出先累积在 `lastSettledAt` 游标里，这里只算不写；
     * UI 拿它显示「待收取 木材 +N」与「N 小时已存满」，不做任何本地乘法。
     */
    pendingProduction(now: number): ProductionPreview;
    /**
     * 详情面板模型（05 §K.2）：点行 → 面板。文案与按钮态全部在这里定，
     * View 只渲染 `lines` 与两枚按钮（View 不拼数字、不判状态机）。
     * 未知建筑 id 返回 null（调用方据此不打开面板，fail-fast）。
     */
    detailModel(buildingId: string, now: number): BuildingDetailModel | null;
    /**
     * 科技面板模型（M2-2B，01 §4）：三棵树 41 个节点的四态 + 分页。
     * `page` 由 View 传入（0-based），越界会被钳到最后一页——翻页状态属于**渲染**，
     * 不属于投影；投影只保证"给定页码拿到那一页"是纯函数。
     */
    techPanel(page: number, now: number): TechPanelModel;
    /** 科技工作台专用：树、研究槽、系列与逐级详情，完整数据一次投影。 */
    techWorkspace(now: number): TechWorkspaceModel;
    /**
     * 当前生效的要塞等级（= 快照字段 `fortress.level`）。
     * **单一真相**：该字段由黑鸦大厅的收取事务写回（01 §1.1 / 04 §2.4a），
     * 投影不再二次推导——两处推导必然分叉，而分叉时没人能判定谁对。
     */
    fortressLevel(): number;
    /** 当前要塞等级开放的建筑位数量（内容表 `fortress.buildingSlots` 曲线，取 ≤ level 的最大档）。 */
    buildingSlots(): number;
    /**
     * 当前可收取的队列项（status=2）—— dock「搜集」与列表底栏「全部收取」共用同一份判定。
     */
    claimableQueueIds(): number[];
    /**
     * 一次出征要扣多少体力（S3.5 追加）：手工远征 = 1 场，扫荡 = 所选远征的战斗数；
     * 遗物减费只改单场价。算法唯一位置是 Simulation/FortressStamina.ts。
     */
    staminaCharge(battleCount: number, hasRelic: boolean): StaminaCharge;
    /**
     * 体力不足时补一次（S3.5 追加，用户 2026-11-08）：用一条渠道把差额补掉。
     * `view` 传当前的 `hudModel(now).stamina`（只有它知道上限与当前值），
     * 因此「最多补到上限」不需要调用方自己减一遍。算法唯一位置：FortressStamina.replenishOf。
     */
    staminaReplenish(shortfall: number, amount: number, view: StaminaView): StaminaReplenish;
    /**
     * 当前可用的补充渠道（已定价的那些）。本期 content 里 amount 全为 null →
     * 返回空数组：弹窗只显示「购买货币 / 物品」两张不可点的说明卡，
     * 绝不显示一个编造的价格（M4 商城/背包定价后自动出现）。
     */
    staminaReplenishChannels(): StaminaReplenishChannelDef[];
}

// ─────────────────────────────────────────────────────────────────────────────
// D2. 主城通用栏模型（S3.5，05 §K.1 顶栏 / §K.1b 左栏）
// ─────────────────────────────────────────────────────────────────────────────

/** 顶栏一个资源胶囊的渲染数据。value=null → 占位槽（未开放货币），View 画「—」。 */
export interface HudCell {
    /** 资源 id 或占位槽 id（seasonCoin / premiumCurrency …） */
    key: string;
    /** 中文名，一律取自 content.resources[].name 或 hotspots.screenChrome 的 label */
    label: string;
    /** 胶囊最左侧的小图标字形（无美术资源时的占位；来自 screenChrome 的 iconGlyph） */
    iconGlyph: string;
    /**
     * 点击胶囊要打开的商城页路由键；null = 没有对应页面（占位槽 / 无图标资源）。
     * 本期只有路由键，页面随 M4 商城落地（Module.onShopTap 只记日志）。
     */
    shopPage: string | null;
    value: number | null;
    /** 仓储上限；无上限（金币）与占位槽为 null */
    cap: number | null;
    /** true = 扩充位占位（灰显 + 「—」），不是「还没到账」 */
    placeholder: boolean;
    /** true = 当前达到上限（满仓三重编码的触发位） */
    atCap: boolean;
}

/** 体力视图：current/cap 用于 `当前/上限`，nextPointInSec 用于 N 秒后 +1 的进度提示。 */
export interface StaminaView {
    current: number;
    cap: number;
    /** 距离下一点回复的秒数；已满时 0 */
    nextPointInSec: number;
}

/** 左侧竖排按钮的渲染数据；badge > 0 画角标（红点/数字，文案由外部业务给）。 */
export interface RailItemView {
    key: string;
    label: string;
    badge: number;
}

export interface ChromeModel {
    /** 要塞等级（头像右下角徽记数字） */
    level: number;
    stamina: StaminaView;
    /** 顶栏主资源胶囊（不含体力，顺序即屏幕从左到右的顺序，来自 hotspots） */
    cells: HudCell[];
    /** 扩充位占位胶囊（赛季币 / 购买货币 …），数量 ≥ 2 */
    reserved: HudCell[];
    rail: RailItemView[];
    /** 当前页可见按钮数（由左栏高度与按钮几何推导，不是写死的 6） */
    railVisible: number;
    /** 总页数；1 = 不需要翻页按钮 */
    railPageCount: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// E. 落位数据（hotspots.json v3.0 顶层键，客户端从 resources 加载而非硬编码）
// ─────────────────────────────────────────────────────────────────────────────

export interface Rect { x: number; y: number; w: number; h: number; }

export interface BuildingPlacement {
    id: string;
    key: string;
    name: string;
    roofShape: string;
    z: number;
    iconIndex: number;
    firstUnlockLevel: number;
    firstUnlockLevelSource?: string;
}

/** 区域热点。frame 是视觉框，hit 是命中框；两者在 R02/R03 故意不相等。 */
export interface RegionDef {
    id: string;                  // R01..R05
    key: string;                 // core/prod/mil/res/cmd
    name: string;
    enumPrefix: string;
    frame: Rect;
    hit: Rect;
    label: Rect & { text: string };
    groundY: number;
    z: number;
    sprite: string;
    spriteSize: { w: number; h: number };
    ruinVariant: string | null;
    ruinVariantNote?: string;
    firstUnlockLevel: number;
    buildings: BuildingPlacement[];
}

/** 装饰物白名单：禁止出现 hit / l1States / subVariant。 */
export interface DecorationDef {
    id: string;
    key: string;
    name: string;
    zone: string;
    visual: Rect;
    groundY: number;
    z: number;
    roofShape: string;
    anchor: [number, number];
    sprite: string;
    interactive: false;
    note?: string;
    overlapsRegion?: string;
}

export interface ReservedSlotDef {
    id: string;
    use: string;
    x: number; y: number; w: number; h: number;
    enabled: boolean;
    caveat?: string;
}

export interface RegionListPageDef {
    panel: { w: number; h: number; xFrom: number; xTo: number; slideMs: number; easing: string };
    headerH: number;
    footerH: number;
    listH: number;
    padY: number;
    rowH: number;
    rowHExpanded: number;
    maxExpandedRows: number;
    maxRowsPerRegion: number;
    visibleRowsNoScroll: number;
    maskAlpha: number;
    maskColor: string;
    sortOrder: readonly BuildingRowState[];
    returnToEnum: readonly ReturnTo[];
    thumbSource: string;
    dcBudget: number;
    poolSize: number;
    [key: string]: unknown;
}

/** 顶栏资源胶囊数据形状（hotspots.screenChrome.topBar.resources[] / reserved[]）。 */
export interface ChromeSlotDef {
    /** 资源 id（content.resources[].id）或占位槽 id */
    key: string;
    label: string;
    w: number;
    /** true = 显示 `当前/上限` 分母（有仓储上限的资源）；金币无上限为 false */
    showCap: boolean;
    /** true = 扩充位占位槽（当前无数据源，画「—」） */
    placeholder?: boolean;
    /** 胶囊最左侧小图标的字形（无美术资源前的占位字，1~2 字） */
    iconGlyph: string;
}

/** 左上竖排按钮（hotspots.screenChrome.leftRail.items[]）。 */
export interface ChromeRailItemDef {
    key: string;
    label: string;
}

/**
 * 主城通用栏几何（S3.5 新增，05 §K.1 顶栏 / §K.1b 左栏）。
 * 与 regionListPage 同级：任何屏幕 chrome 的坐标 / 尺寸 / 间距只从本块读，
 * View 里不得出现这些数值的字面量（qa 按 §0.5 同一纪律扫）。
 */
export interface ScreenChromeDef {
    topBar: {
        x: number; y: number; w: number; h: number;
        avatar: Rect;
        /** 等级徽记：相对头像右下角的偏移（dx/dy 为负 = 向内叠） */
        levelBadge: { dx: number; dy: number; w: number; h: number };
        chipX: number;
        chipY: number;
        chipH: number;
        gap: number;
        /**
         * 胶囊内部：小图标盒 + 数值文本的内边距（S3.5 追加，用户 2026-11-08「最左侧是小图标，
         * 后边跟数值」）。图标 32×32 居中于 56 高的胶囊；数值区左对齐接在图标右侧。
         */
        iconBox: {
            size: number;
            padLeft: number;
            /** 图标与数值之间的间距 */
            gap: number;
            /** 数值区右侧内边距（不让数字贴到胶囊右壁） */
            padRight: number;
            /** 图标占位字形的字号 */
            glyphSize: number;
        };
        /**
         * 点击胶囊（图标或数值任一处）→ 该资源的商城购买页。
         * 本期只有路由键：Module.onShopTap 收到 (page, key) 后只记日志，页面随 M4 商城实现。
         */
        shopRoute: {
            page: string;
            note?: string;
        };
        resources: ChromeSlotDef[];
        /** 扩充位：至少两个（赛季币 / 购买货币），本期只占位、不接数据 */
        reserved: ChromeSlotDef[];
    };
    leftRail: {
        x: number; y: number; w: number; h: number;
        buttonH: number;
        gap: number;
        /** 翻页按钮行高；items 超出可见高度时才出现 */
        pagerH: number;
        items: ChromeRailItemDef[];
    };
}

/** 机器可读唯一数据源。meta 保留为开放式索引，具体常量由 qa 按 key 读取。 */
export interface HotspotsDocument {
    meta: {
        docVersion: string;
        frames: {
            fullCanvas: Rect;
            mustKeepFrame: Rect;
            safeContent: Rect;
        };
        constraints: {
            minHitSide: number;
            minGapRecommended: number;
            maxCenterOffset: number;
            maxEdgeOverhang: number;
            minVisualCoverage: number;
            maxActiveHotspots: number;
            hardMaxHotspots: number;
            hitMustStopAboveDockY: number;
            [key: string]: unknown;
        };
        state: {
            l1Enum: readonly RegionL1State[];
            lockedSubVariant: readonly string[];
            l1ResolveChain: readonly string[];
            [key: string]: unknown;
        };
        l2Indicators: ReadonlyArray<{ key: L2IndicatorKey; trigger: string; anchor: string }>;
        l2FoldPriority: readonly L2IndicatorKey[];
        l2MaxVisiblePerBuilding: number;
        [key: string]: unknown;
    };
    regions: RegionDef[];
    reservedSlots: ReservedSlotDef[];
    decorations: DecorationDef[];
    regionListPage: RegionListPageDef;
    /** 主城通用栏（S3.5）：顶栏 + 左栏几何。**必填**——缺此键 HomeView 直接 fail-fast，
     *  不做「代码里写死兜底坐标」的静默降级（那正是零硬编码纪律要禁的形态）。 */
    screenChrome: ScreenChromeDef;
    artworkAtlas: {
        name: string;
        size: { w: number; h: number };
        grid: { rows: number; cols: number; cell: number; iconRender: number; display: number };
        count: number;
    };
    /** 旧键，v3.0 必须真的不存在（qa 断言 data.hotspots === undefined）。 */
    hotspots?: never;
}

// ─────────────────────────────────────────────────────────────────────────────
// F. 端点与错误码（04 §2 / §2.8）
// ─────────────────────────────────────────────────────────────────────────────

export const FORTRESS_ENDPOINTS = {
    SNAPSHOT: 'GET /fortress/snapshot',
    UPGRADE: 'POST /fortress/upgrade',
    UPGRADE_CANCEL: 'POST /fortress/upgrade/cancel',
    UPGRADE_CLAIM: 'POST /fortress/upgrade/claim',
    PRODUCTION_CLAIM: 'POST /fortress/production/claim',
    TECH_RESEARCH: 'POST /fortress/tech/research',
    BATTLE_SETTLE: 'POST /battle/settle',
    BATTLE_ENTRY: 'POST /battle/entry',
    /** M3+ 客户端禁止引用；服务端 M1 预置。qa grep 断言排除本文件。 */
    ACCELERATE: 'POST /fortress/queue/accelerate',
} as const;

export const FORTRESS_ERROR_CODES = {
    OK: 0,
    AUTH_REQUIRED: 1001,
    CONTENT_VERSION_MISMATCH: 1002,
    SESSION_EXPIRED: 1003,
    BUILDING_NOT_UNLOCKED: 2001,
    PREREQ_NOT_MET: 2002,
    INSUFFICIENT_RESOURCE: 2003,
    BUILD_QUEUE_FULL: 2004,
    BUILDING_MAX_LEVEL: 2005,
    ALREADY_UPGRADING: 2007,
    QUEUE_NOT_CANCELLABLE: 2008,
    QUEUE_NOT_FOUND: 2009,
    TECH_NOT_FOUND: 2010,
    TECH_PREREQ_NOT_MET: 2011,
    TECH_ALREADY_RESEARCHED: 2012,
    TECH_ALREADY_RESEARCHING: 2013,
    BATTLE_TICKET_INVALID: 2014,
    BATTLE_TICKET_EXPIRED: 2015,
    BATTLE_TICKET_REPLAYED: 2016,
    REWARD_OUT_OF_BOUNDS: 2017,
    BATTLE_ENTRY_NONCE_INVALID: 2018,
    NOTHING_TO_CLAIM: 2019,
    NO_ACCELERATE_QUOTA: 2020,
    ACCELERATE_ITEM_INVALID: 2021,
    PRICE_CHANGED: 2022,
    /**
     * 幂等键被复用但**命令体不同**（M1 修复轮 / QA D4，04 §2.8 已登记）。
     * 语义：同一 requestId 只对应一条命令。同 id + 同体 = 重放（返回首次结果，code=0）；
     * 同 id + 不同体 = **明确拒绝**，绝不静默返回首次结果（那会让第二条命令无声消失，
     * 是 M2 接 HTTP 后最难查的一类 bug：客户端以为成功、服务端什么都没做）。
     * 客户端处置同一般业务错误：刷新快照 + 提示；命令出队丢弃（**不可重试**——
     * 重试只会再次撞上同一个键）。真 HTTP 侧由 `idempotency_log.cmd_fingerprint` 列兜住。
     */
    IDEMPOTENCY_KEY_REUSED: 2023,
    CONFLICT_VERSION: 3001,
    RATE_LIMITED: 3002,
    INTERNAL: 5000,
} as const;
export type FortressErrorCode =
    (typeof FORTRESS_ERROR_CODES)[keyof typeof FORTRESS_ERROR_CODES];

/** 2019/2020 走静默处置，不进错误通道、不计入指标与告警（04 §2.8）。
 *
 *  **唯一消费方**：`FortressModule.onSettledEvent` 的 `isSilentFailure(code)` 早退——
 *  这两个码只静默刷新快照（刷新在所有分支之前，本来就已经发生），既不弹 Toast、
 *  也不进 `toastFailure`（那是错误通道：console.warn + 文案映射，未来接指标也挂在那里）。
 *  其余失败码维持 05 §D.4「没成功 → 反馈」。
 *  M1 修复轮（QA D1）：此前本常量无消费方，连点「收取」会弹「暂无可收取内容」。 */
export const SILENT_ERROR_CODES: readonly FortressErrorCode[] = [
    FORTRESS_ERROR_CODES.NOTHING_TO_CLAIM,
    FORTRESS_ERROR_CODES.NO_ACCELERATE_QUOTA,
] as const;

/**
 * 该错误码是否走静默处置（04 §2.8）。
 *
 * 放在契约里的理由：这是**规则**（哪个码静默），不是某个 View 的实现细节；
 * 放这里才能被 headless 单测直接断言（View/Module 需要 cc 运行时，跑不起来）。
 * `FortressModule.onSettledEvent` 是唯一调用方：返回 true 就只刷新快照，
 * 不弹 Toast、不进 `toastFailure`（错误通道：console.warn + 文案映射 + 未来指标）。
 */
export function isSilentErrorCode(code: FortressErrorCode): boolean {
    return SILENT_ERROR_CODES.indexOf(code) >= 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// F2. 命令层（S3 · M1 升级闭环）
//     TS 权威（State/FortressAuthority.ts）与 Python 权威（server/src/fortress/authority.py）
//     逐字段同口径；对拍以「同一 fixture 脚本 → 终态快照 diff=0」为唯一判据。
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 命令失败的唯一形状。code 取 FORTRESS_ERROR_CODES 的值，禁止自定义错误码。
 * message 只用于日志与占位文案，**业务分支一律判 code**（文案会改，码不会）。
 */
export interface CommandFailure {
    ok: false;
    code: FortressErrorCode;
    message: string;
}

/** 升级成功：返回**新快照**（旧快照不被修改）。调用方整体替换引用，不就地改字段。 */
export interface UpgradeSuccess {
    ok: true;
    snapshot: FortressSnapshot;
    queueItem: BuildQueueItemDTO;
}

/** 取消成功：refundBp 是本次实际生效的返还分位（10000 | 6000），refund 为按资源逐项返还量。 */
export interface CancelSuccess {
    ok: true;
    snapshot: FortressSnapshot;
    queueId: number;
    refundBp: number;
    refund: Record<string, number>;
}

/** 收取成功：claim 内嵌前置结算（04 §2.4a），settleDelta 按**收取前旧等级**计算。 */
export interface ClaimSuccess {
    ok: true;
    snapshot: FortressSnapshot;
    queueId: number;
    buildingId: string;
    fromLevel: number;
    toLevel: number;
    settleDelta: Record<string, number>;
    settleCapped: Record<string, number>;
}

export type UpgradeResult = UpgradeSuccess | CommandFailure;
export type CancelResult = CancelSuccess | CommandFailure;
export type ClaimResult = ClaimSuccess | CommandFailure;

/**
 * 科技研发成功（04 §2.2 `POST /fortress/tech/research`）。
 *
 * **没有「收取」这一步**：升级是 0→2→1（待收取后手动生效），研发是 0→1（到点自动生效，
 * 01 §12 D-14 / 04 §3.3 R-09）。所以研发成功体里**不带** `settleDelta`，也不该有
 * `claimResearch`——多写一个"研发收取"接口，就等于把 D-14 的裁定反过来了。
 */
export interface ResearchSuccess {
    ok: true;
    snapshot: FortressSnapshot;
    queueItem: BuildQueueItemDTO;
    /** 到点时刻（= queueItem.completeAt 的副本）。面板倒计时直接用，不再做时钟算术。 */
    completeAt: number;
}

export type ResearchResult = ResearchSuccess | CommandFailure;

/**
 * 产出领取（04 §2.5 `POST /fortress/production/claim`）。
 * 与快照内嵌结算**完全同一函数**（settleProduction → computeSettle），不引入第二套公式：
 * 计算 `serverNow − lastSettledAt` 的产出、按仓储容量封顶、推进 lastSettledAt。
 * 这也是「伐木场产出闭环」的唯一入账口：产出先累积在游标里，领取时一次性结算。
 */
export interface ProductionClaimSuccess {
    ok: true;
    snapshot: FortressSnapshot;
    settleDelta: Record<string, number>;
    settleCapped: Record<string, number>;
}
export type ProductionClaimResult = ProductionClaimSuccess | CommandFailure;

/** 聚合收取（05 §K.5 / 04 §2.4a）：先收全部 status=2 的升级任务，再结算一次产出。 */
export interface CollectSuccess {
    ok: true;
    snapshot: FortressSnapshot;
    /** 逐项收取结果（按 queueId 升序；UI 用它拼「收取完成」汇总文案） */
    claimed: ReadonlyArray<{
        queueId: number;
        buildingId: string;
        fromLevel: number;
        toLevel: number;
    }>;
    settleDelta: Record<string, number>;
    settleCapped: Record<string, number>;
}
export type CollectResult = CollectSuccess | CommandFailure;

/**
 * 要塞等级载体（01 §1.1 表 1-1 / §5 约束条款）：**黑鸦大厅的等级就是要塞等级**。
 * 为什么是常量而不是从内容表里找「keep 类」：`fortress_content.json` 没有 keep 标记字段，
 * 加字段要改内容版本号 + 双副本 sha（数据只读，红线），而表 1-1 已把 HL01 钉死为唯一载体。
 * 写入点只有一处：`claimUpgrade` 收取黑鸦大厅时 `fortress.level = 新等级`（04 §2.4a 事务内）。
 */
export const KEEP_BUILDING_ID = 'HL01';

/**
 * 图书馆（01 §1.1 表 1-1 / §4.1）：**科技层级与研发槽位的唯一裁决者**。
 * T1@Lv1 / T2@Lv4 / T3@Lv8 / T4@Lv12 / T5@Lv16；Lv1~9 一槽、Lv10 起两槽。
 * 与 `KEEP_BUILDING_ID` 同理：内容表没有「library 类」标记，表 1-1 已钉死 RE01。
 * 消费点两处：研发校验（层级门槛）与面板（未解锁层级的原因文案）。
 */
export const LIBRARY_BUILDING_ID = 'RE01';

/** 产出预览（投影侧的只读派生值；形状与 Simulation 的 SettleResult 前半段一致，
 *  但不 import 它，保持本文件零依赖）。 */
export interface ProductionPreview {
    delta: Record<string, number>;
    capped: Record<string, number>;
}

/** 详情面板的按钮动作。View 只做转发，判定全部在投影里（05 §K.2 五态按钮表）。 */
export type BuildingDetailAction = 'upgrade' | 'cancel' | 'claim' | 'queue' | 'none';

/**
 * 建筑详情面板视图模型（05 §K.2）。
 * `lines` 是**已排好序的整行文本**——数字与资源名都在投影里拼好，View 不拼数字、
 * 不做时间算术（R-03），也不判「能不能升级」（那是投影的活）。
 */
export interface BuildingDetailModel {
    buildingId: string;
    name: string;
    level: number;
    maxLevel: number;
    state: BuildingRowState;
    /** 信息行（产出 / 下一级 / 消耗 / 待收取 / 仓储），View 逐行渲染，不解析内容 */
    lines: readonly string[];
    /** 该建筑队列项锚点（取消/收取按它定位；无队列项时缺省） */
    queueId?: number;
    completeAt?: number;
    /** 主按钮（随五态变化，05 §K.2） */
    actionLabel: string;
    action: BuildingDetailAction;
    actionEnabled: boolean;
    /** 次按钮（M1/M2 无队列面板可跳，故详情内直接给「取消」；满级/无任务 → none） */
    secondaryLabel: string;
    secondaryAction: BuildingDetailAction;
    secondaryEnabled: boolean;
    /** LOCKED 的解锁提示（`要塞 Lv N 解锁`）；非锁定为空串 */
    lockHint: string;
    /** 待收取产出是否因**仓储触顶**而停止（O2 指示件的同源判定，View 不改色自己算）。
     *
     *  M1 修复轮（QA D2）：判据**唯一**——快照存量 `resources[r] >= storageCap[r]`，
     *  且只看"该建筑当前等级实际产出的资源"（不是全快照任取一种资源）。
     *  与 `l2Indicators()` 的 `storageAtCap`、详情资源行的 `（已满）` 共用同一个投影内私有函数
     *  `atStorageCapOf`，因此"角标亮 ⇔ 详情有解释"是结构保证，不是两处约定。
     *
     *  ⚠ 为什么**不能**用"本次结算溢出 `capped > 0`"当判据（旧实现的第二套判据）：
     *    ① `capped` 依赖本次结算窗口的 elapsed——刚领完（elapsed=0）capped 恒 0，
     *       满仓状态会被判成"没满"，角标随之熄灭；而"仓储满"是库存事实，与结算窗口无关。
     *    ② 时间钳制在前（capOfflineH）时 capped 也可能为 0（raw 还没到 cap），
     *       于是"库存已触顶但本次没溢出"这种最常见的情形反而被判为未满。
     *    ③ 详情资源行本来就是存量判据（`x/cap（已满）`），留着溢出判据 = 仍然两套。
     */
    productionAtCap: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// D3. 科技面板模型（M2-2B，01 §4 / 04 §2.2）
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 一行科技的四态。**没有 CLAIMABLE**：研发到点自动生效（01 §12 D-14 / 04 §3.3 R-09），
 * 所以不存在"待收取"这一态。加进来会造出一个永远点不掉的按钮。
 */
export type TechRowState = 'DONE' | 'RESEARCHING' | 'AVAILABLE' | 'LOCKED';

/** 科技面板的一行。文案在投影里拼好，View 只渲染——View 不判状态机、不拼数字。 */
export interface TechNodeView {
    id: string;
    name: string;
    treeId: string;
    treeName: string;
    tier: number;
    /** 01 §4.2 效果列原文（2C 会把它变成 modifiers，2B 只展示） */
    effect: string;
    state: TechRowState;
    /** 整行文案（名称 · 层级 · 状态 · 消耗/时长 · 效果） */
    text: string;
    /** 可点时发什么命令：AVAILABLE → research；RESEARCHING → cancel；其余 none */
    action: 'research' | 'cancel' | 'none';
    /** RESEARCHING 时的队列项锚点（取消用） */
    queueId: number | null;
    /** LOCKED 的原因，**点名缺哪一条**（前置科技 id / 图书馆等级 / 建筑资格）；非 LOCKED 为 '' */
    reason: string;
}

export interface TechPanelModel {
    /** 标题：`科技 3/41 · 研位 1/2 · 图书馆 Lv10` */
    title: string;
    /** 当前页的行（已按 树 → 层级 → id 排序后切片） */
    rows: TechNodeView[];
    page: number;
    pageCount: number;
    pageSize: number;
    doneCount: number;
    totalCount: number;
    /** 研位占用 / 总数（面板页脚提示，与 title 同源） */
    busySlots: number;
    researchSlots: number;
}

/** 科技工作台（v1）：41 个业务节点独立，只有展示节点允许按系列合并。 */
export interface TechPrerequisiteView {
    id: string;
    name: string;
    state: TechRowState;
}
export interface TechStageView extends TechNodeView {
    requires: string[];
    missing: TechPrerequisiteView[];
    /** 技术图书馆门槛（与服务器 techTierLibraryLevel 相同）。 */
    requiredLibraryLevel: number;
    missingBuilding: string | null;
    costText: string;
    durationText: string;
    /** 已开研任务剩余秒数；非研究中为 null，终点取权威 completeAt。 */
    remainingSec: number | null;
}
export interface TechGroupView {
    id: string;
    treeId: string;
    name: string;
    stageIds: string[];
    doneCount: number;
    totalCount: number;
    tier: number;
    state: TechRowState;
    /** 不同系列之间的边。系列内部等级仍由 stage.requires 表达。 */
    requiresGroups: string[];
}
export interface TechTreeView {
    id: string;
    name: string;
    doneCount: number;
    totalCount: number;
    requiredLibraryLevel: number;
}
export interface TechResearchSlotView {
    index: number;
    unlocked: boolean;
    unlockLibraryLevel: number;
    techId: string | null;
    techName: string | null;
    remainingSec: number | null;
}
export interface TechWorkspaceModel {
    title: string;
    libraryLevel: number;
    doneCount: number;
    totalCount: number;
    trees: TechTreeView[];
    groups: TechGroupView[];
    stages: TechStageView[];
    slots: TechResearchSlotView[];
}

// ─────────────────────────────────────────────────────────────────────────────
// F3. Transport 接缝（命令种类 / 回执 / 结算事件）
//     分层：View → Client → Transport(mock server) → 本地权威纯函数（State/FortressAuthority）
//     与 03 §A.1 的 FortressNetClient 同构：M2 换远程实现时，Client 以上零改动。
// ─────────────────────────────────────────────────────────────────────────────

/** 客户端可发的写命令（读命令只有 fetchSnapshot，不在这里）。 */
export type FortressCommandKind = 'upgrade' | 'research' | 'cancel' | 'claim' | 'collect' | 'claimProduction';

export interface FortressCommand {
    kind: FortressCommandKind;
    /** upgrade 必填 */
    buildingId?: string;
    /** research 必填（与 buildingId 互斥：研发不针对建筑） */
    techId?: string;
    /** cancel / claim 必填 */
    queueId?: number;
}

/**
 * 一条命令的服务端回执（04 §2 响应包络的本地形态）。
 * `requestId` 是幂等键：同一 id **且同一命令体**重复 dispatch 返回**首次结果**且不重复生效
 * （04 §2 幂等约定）。幂等表的键是 `(requestId, 命令体指纹)` 二元组（M1 修复轮 / QA D4）：
 * 同 id 换了命令体 → `2023 IDEMPOTENCY_KEY_REUSED` 明确拒绝，不静默复用首次结果。
 */
export interface CommandAck {
    requestId: string;
    /** 业务裁决码；`payload` 为失败形状时与 `payload.code` 相同 */
    code: FortressErrorCode;
    message: string;
    /** 执行后的**权威快照**（失败时也是服务端真值 → 客户端据此回滚，不猜） */
    snapshot: FortressSnapshot;
    /** 业务载荷：成功 = 对应命令的 Success；失败 = CommandFailure；传输失败 = null */
    payload:
        | UpgradeResult
        | ResearchResult
        | CancelResult
        | ClaimResult
        | ProductionClaimResult
        | CollectResult
        | null;
    /** 传输层失败（离线 / 中断）：命令**保留在队列**稍后重放，不算业务拒绝（04 §2.8 5000 同族） */
    retryable: boolean;
    /** true = 命中幂等表，本次未重复生效（返回首次结果 + 当前权威快照） */
    replayed: boolean;
}

/** 命令层唯一写入口。请求编号由调用方生成（幂等键），实现方以它为幂等表主键。 */
export interface FortressTransport {
    dispatch(cmd: FortressCommand, requestId: string): Promise<CommandAck>;
    /** 拉取权威快照（进主城 / 重连）。M1 的 mock 只推进队列，不额外结算。 */
    fetchSnapshot(requestId: string): Promise<CommandAck>;
    setOffline(offline: boolean): void;
    isOffline(): boolean;
}

/**
 * 命令结算事件（05 §D.4 反馈三分法的落点）：
 *   成功且只是数字变了 → 静默采用新快照（ok=true，UI 不提示）；
 *   没成功 → 反馈（ok=false，UI Toast + 已回滚）；
 *   价格/状态变了 → 拒绝（同 ok=false，并附最新快照）。
 * 「已回滚」是事实：客户端把状态整体替换成 ack.snapshot，而不是在乐观态上打补丁。
 */
export interface SettlementEvent {
    requestId: string;
    kind: FortressCommandKind;
    ok: boolean;
    code: FortressErrorCode;
    message: string;
    /** 成功时的权威载荷（类型随 kind）；失败为 null */
    result:
        | UpgradeResult
        | ResearchResult
        | CancelResult
        | ClaimResult
        | ProductionClaimResult
        | CollectResult
        | null;
    /** true = 离线期入队、联网后重放回来的回执（UI 可据此不重复播报） */
    replayed: boolean;
}

/**
 * 校验顺序（两侧必须逐条同序，qa 用「一次构造多个违规」的 fixture 断言先命中的是哪条）。
 * 顺序即优先级：先判「这栋楼能不能碰」，再判「队列有没有位置」，最后才判资源够不够——
 * 把资源放前面会让「未解锁」被报成「资源不足」，玩家会去刷资源而不是找解锁条件。
 */
export const UPGRADE_VALIDATION_ORDER: readonly FortressErrorCode[] = [
    FORTRESS_ERROR_CODES.BUILDING_NOT_UNLOCKED,     // 未知 id / 无实例（模型 1：有实例即已解锁）
    FORTRESS_ERROR_CODES.BUILDING_MAX_LEVEL,
    /** 要塞等级门槛（01 §1「通用前置条款」）：任何建筑升到 Lv N 需要塞等级 ≥ N。
     *  排在满级之后：满级建筑先给 2005（'已满级'），否则会被 2002 误报成'等级不够'。
     *  **HL01 免责**：它就是等级载体，套用此条会自锁（Lv1→Lv2 时 fortress.level 还是 1）。 */
    FORTRESS_ERROR_CODES.PREREQ_NOT_MET,
    /** 该建筑已有**未完成**任务：`status=0`（进行中）**或** `status=2`（完工待收取）。
     *  status=2 也必须拦——待收取意味着等级尚未生效（R-09），此时再开一单会生成
     *  两个相同 targetLevel 的队列项，收取后等级可能双写（R-06）。
     *  2026-11-08 裁定：按"该建筑已有未完成任务"统一拦在 2007。 */
    FORTRESS_ERROR_CODES.ALREADY_UPGRADING,
    FORTRESS_ERROR_CODES.BUILD_QUEUE_FULL,
    FORTRESS_ERROR_CODES.INSUFFICIENT_RESOURCE,
] as const;

/** 取消校验顺序：找不到队列项 → 不可取消（已收取 / 已完成待收取 / 已取消）。 */
export const CANCEL_VALIDATION_ORDER: readonly FortressErrorCode[] = [
    FORTRESS_ERROR_CODES.QUEUE_NOT_FOUND,
    FORTRESS_ERROR_CODES.QUEUE_NOT_CANCELLABLE,
] as const;

/**
 * 研发校验顺序（04 §2.2 原文：「校验前置科技已研发、未研发过 → 研发槽位判定 → 扣资源」）。
 *
 * 与升级的差别只有一处但很重要：**没有 2004**。研发槽位由图书馆等级独立裁决
 * （01 §4.1：Lv1~9 一槽、Lv10 起两槽），研位满了是 `2013`，不是"建造队列已满"。
 * 两池独立意味着「升级队列 2/2 占满」**不影响**开始研发——这是 2B 的一条显式断言
 * （`run-fortress-simulation.ts` 的 R4 段），也是 `M2_开工计划 §3` 原文
 * 「升着建筑时研发被 2004 拒」与 04 冲突时的取舍依据（以 04 为准，见 G4 §11）。
 *
 * 2013 一个码承载两种成因（该科技已在研发中 / 研位已满），因为玩家处置完全相同：
 * 等一项研完。message 里区分，业务分支只判 code。
 */
export const RESEARCH_VALIDATION_ORDER: readonly FortressErrorCode[] = [
    FORTRESS_ERROR_CODES.TECH_NOT_FOUND,          // 2010 内容表里没有这个 techId
    FORTRESS_ERROR_CODES.TECH_PREREQ_NOT_MET,     // 2011 前置科技 / 图书馆层级 / 建筑资格
    FORTRESS_ERROR_CODES.TECH_ALREADY_RESEARCHED, // 2012 已研（tech.done 里有）
    FORTRESS_ERROR_CODES.TECH_ALREADY_RESEARCHING,// 2013 该科技在研发中 或 研位已满
    FORTRESS_ERROR_CODES.INSUFFICIENT_RESOURCE,   // 2003
] as const;

/**
 * 某层级需要的图书馆等级（01 §4.1：T1@Lv1 / T2@Lv4 / T3@Lv8 / T4@Lv12 / T5@Lv16）。
 *
 * 放在契约里而不是各层各写一份：权威层用它判 2011，投影用它决定面板显示"可研发"还是
 * "需图书馆 LvN"。两处若各写一遍，改一张表要改两个地方，而漏改的表现是
 * **面板说可点、点下去 2011** —— 这类"按钮骗人"的 bug 在真机上极难归因。
 * 层级缺失 → 抛（内容校验规则 13 已保证每个节点 tier 都在表里，走到这里说明数据坏了）。
 */
export function techTierLibraryLevel(content: FortressContent, tier: number): number {
    for (const t of content.tech.tierUnlock) {
        if (t.tier === tier) return t.libraryLevel;
    }
    throw new Error(`FORTRESS_CONTENT_INVALID: tierUnlock 缺少 T${tier} 的解锁等级`);
}

/**
 * 当前图书馆等级下的研位数（01 §4.1：Lv1~9 一槽、Lv10 起两槽）。
 * 阈值表语义 = 取 `libraryLevel <= 当前等级` 的**最后一档**；未落成（Lv0）时仍返回 1，
 * 因为"没图书馆"会在层级门槛（T1 需 Lv1）先被 2011 拦住，不会走到研位判断。
 */
export function researchSlotsAt(content: FortressContent, libraryLevel: number): number {
    let slots = 1;
    for (const s of content.tech.researchSlotsByLibraryLevel) {
        if (s.libraryLevel <= libraryLevel) slots = s.slots;
        else break;
    }
    return slots;
}

/** 收取校验顺序：找不到队列项 → 无可收取（进行中未到点 / 已收取过）。 */
export const CLAIM_VALIDATION_ORDER: readonly FortressErrorCode[] = [
    FORTRESS_ERROR_CODES.QUEUE_NOT_FOUND,
    FORTRESS_ERROR_CODES.NOTHING_TO_CLAIM,
] as const;

/**
 * 客户端命令层（M1）。**所有写操作只经这里**——View 不碰快照、不算数值、不做时间算术。
 *
 * 写命令是**两段式**（03 §A.1 的乐观展示 + 对账）：
 *   ① 立即返回**本地预测结果**（乐观态已落，供 UI 即时渲染）；预测失败 = 本地前置校验已知必失败，不落态、不发请求。
 *   ② 服务端裁决经 `onSettled` 回来：ok=true 静默采用权威快照；ok=false 已整体回滚到权威快照并反馈。
 * 这样 View/Module 的调用点保持同步形状（不改成 async 传染整条 UI 链），而"最终以服务端为准"
 * 由 ② 保证。两段用的是**同一套权威纯函数**（State/FortressAuthority，Python 镜像同口径）。
 */
export interface FortressClient {
    /** 当前展示快照（含未确认的乐观命令；每次命令/回执后整体替换，引用比较即可判定变更）。 */
    getSnapshot(): FortressSnapshot;
    /** 与 getSnapshot() 同源的只读投影；nowMs 取客户端时钟，仅用于状态派生，不写回快照。 */
    getProjection(): FortressProjection;
    /** POST /fortress/upgrade 的乐观入口。 */
    upgrade(buildingId: string): UpgradeResult;
    /**
     * POST /fortress/tech/research 的乐观入口。
     * 与 upgrade 同构（本地预测 → 乐观落态 → 回执对账），差别只在成功后**没有收取**：
     * 到点由 advanceQueue 直接写 tech.done（01 §12 D-14）。
     */
    research(techId: string): ResearchResult;
    /** POST /fortress/upgrade/cancel 的乐观入口。 */
    cancel(queueId: number): CancelResult;
    /** POST /fortress/upgrade/claim 的乐观入口。 */
    claim(queueId: number): ClaimResult;
    /** POST /fortress/production/claim 的乐观入口（产出结算，伐木场闭环的入账口）。 */
    claimProduction(): ProductionClaimResult;
    /** 聚合收取：全部待收取升级任务 + 一次产出结算（dock「搜集」与列表「全部收取」共用）。 */
    collect(): CollectResult;
    /**
     * 推进队列状态（status 0 → 2：到点即"完工待收取"，**不写等级、不入资源**，04 铁律 3 / R-09）。
     * 这是**展示态推进**，不是命令：不入 transport、不产生请求、不推进 version
     * （R-03：倒计时归零不产生任何状态变更，只触发一次刷新；此处即那一刻的展示态）。
     * 无任何项命中时**必须返回原引用**——调用方靠 `snapshot !== 旧引用` 判定要不要刷新 UI。
     */
    advanceQueue(): FortressSnapshot;
    /** 断网开关（转发给 transport）：离线期命令入队 pending，恢复后按序重放。 */
    setOffline(offline: boolean): void;
    isOffline(): boolean;
    /** 待确认 / 待重放命令数（离线期只增不减；联网重放后归零）。UI 用它显示「待发 N」。 */
    pendingCount(): number;
    /** 订阅命令结算事件（失败反馈与收取汇总的唯一通道）。返回退订函数。 */
    onSettled(handler: (event: SettlementEvent) => void): () => void;
    /** 恢复联网后按序重放 pending；返回本次重放的条数（幂等：同 requestId 只生效一次）。 */
    flushPending(): number;
}

/**
 * 调试键（仅 Module 消费，产品逻辑不得读取）。
 * CLOCK_SCALE：时间流逝倍率（真实 1 秒 = 若干游戏秒）。升级时长在 content 里是 600s 级别，
 * 真机验收不可能真等；倍率只放大**时钟**，不缩短时长、不改任何数值口径，
 * 因此仍走与真实时钟完全相同的代码路径。缺省/非法值一律按 1 处理（不静默变成 0 或 NaN）。
 */
export const FORTRESS_DEBUG_KEYS = {
    CLOCK_SCALE: 'ravenholdt.fortress.devclock',
    /** 验收补货：设为正整数 N 时，对**默认离线快照**把每种资源置为 min(N, storageCap[r])。
     *  仅用于真机验收（S2 默认快照 resources 全 0，按设计口径没有任何建筑可升级）。
     *  三项红线：① 只作用于默认快照，注入的 options.snapshot 一律不动；
     *  ② 权威层与对拍零感知（对拍直接注入带资源的快照）；③ 缺省 = 不生效。 */
    DEV_STOCK: 'ravenholdt.fortress.devstock',
    /** 断网初值：'1' / 'true' = 进主城即离线（写命令入队 pending，不落权威态）。
     *  运行期随时可用 FortressModuleHandle.setOffline 切换——验收要在同一会话里
     *  「离线升级 → 恢复 → 重放只生效一次」来回走，只靠启动键做不到。 */
    OFFLINE: 'ravenholdt.fortress.offline',
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// G. 装配注册点（断开 GameLauncher 与 View 链的静态依赖）
// ─────────────────────────────────────────────────────────────────────────────

/** FortressModule 的最小句柄。GameLauncher 只认这个形状，不 import 任何 View 实现。 */
export interface FortressModuleHandle {
    /**
     * 把要塞 UI 节点树挂载到调用方提供的父节点（通常是 UI Canvas）下。
     * 参数声明为 object 是刻意的：本契约保持零 cc 依赖，只有 FortressModule
     * 实现知道它是 cc.Node。装配根节点树必须经此挂载才会被渲染——
     * M0 白屏事故（2026-11-08）的根因就是树建好了但从未挂进场景。
     * 重复调用先摘再挂（挂回同一父节点时同时移到最上层兄弟位之后的插入序）。
     */
    mount(parent: object): void;
    /** 销毁整棵要塞 UI 节点树；切回战斗前必须调用。 */
    destroy(): void;
    /** 每帧驱动倒计时刷新；M0 空壳可空实现。 */
    tick(dt: number): void;
    /** 是否处于降级只读态（快照拉取失败）。 */
    readonly readOnly: boolean;
    /** True when the seven-entry editor-owned dock is active. */
    readonly hasUnifiedDock?: boolean;
    /**
     * 断网开关（验收与调试用）：离线期所有写命令入队 pending，恢复后按序重放。
     * 与 `FORTRESS_DEBUG_KEYS.OFFLINE` 同一语义——调试键在 build 时设置初值，
     * 本方法提供运行期切换（真机验收「断网升级→恢复→重放只生效一次」要能在同一会话里来回切）。
     */
    setOffline(offline: boolean): void;
    /**
     * 当前是否处于断网态（运行期真值，转发客户端的 `transport.isOffline()`）。
     * **产出方** FortressModule；**消费方** GameLauncher 的临时调试按钮（按钮文案
     * 「在线 / 离线」必须显示真值，不能靠按钮自己记一个影子开关——影子开关与模块
     * 启动时读的 `FORTRESS_DEBUG_KEYS.OFFLINE` 一旦分叉，文案就会撒谎）。
     * 只读、不推进任何状态，可以随时轮询。
     */
    readonly isOffline: boolean;
    /** 待确认 / 待重放命令数（UI 的「待发 N」与验收脚本读它）。 */
    readonly pendingCommandCount: number;
}

export interface FortressModuleOptions {
    /** 降级只读时仍要能画出主城壳，因此允许 null。 */
    snapshot: FortressSnapshot | null;
    localSnapshotStore?:{load:()=>FortressSnapshot|null;save:(snapshot:FortressSnapshot)=>void};
    hotspots: HotspotsDocument | null;
    content: FortressContent | null;
    onExitToBattle: () => void;
    /** Main-story menu navigation, never the battle test dock. */
    onOpenMainStory?: () => void;
    /** Host owns account state and opens the hero/bag screen. */
    onOpenHeroRoster?: () => void;
    onOpenInventory?: () => void;
    /** Device-safe insets supplied in physical pixels by the host. */
    safeInsets?:{left:number;right:number;top:number;bottom:number};
}

export type FortressModuleFactory = (options: FortressModuleOptions) => FortressModuleHandle;

let registeredFactory: FortressModuleFactory | null = null;

/** 由 FortressModule.ts 在模块加载时调用一次。重复注册直接拒绝——
 *  静默覆盖会让「同一份代码在两处各注册一遍」变成难查的视图错乱。 */
export function registerFortressModuleFactory(factory: FortressModuleFactory): void {
    if (registeredFactory !== null) {
        throw new Error('FORTRESS_FACTORY_ALREADY_REGISTERED');
    }
    registeredFactory = factory;
}

/** GameLauncher.startFortress() 取工厂；未注册则抛错，由调用方转入降级只读态。 */
export function getFortressModuleFactory(): FortressModuleFactory {
    if (registeredFactory === null) {
        throw new Error('FORTRESS_FACTORY_NOT_REGISTERED');
    }
    return registeredFactory;
}

/** 仅用于测试重置；产品代码不得调用。 */
export function __resetFortressModuleFactoryForTest(): void {
    registeredFactory = null;
}
