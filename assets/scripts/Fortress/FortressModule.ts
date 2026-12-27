import {readPhysicalViewportRH} from '../Layout/CocosScreenLayoutRH';
import {calculateFixedHeightLayoutRH} from '../Layout/ScreenLayoutServiceRH';
/**
 * S3-B · 要塞装配根（03 §E.1 / S3 派工 §2.4.1）
 *
 * - 模块顶层一次性注册 factory（重复注册会抛 FORTRESS_FACTORY_ALREADY_REGISTERED）。
 * - factory 并行 resources.load 两个 JsonAsset：fortress/hotspots（落位）与
 *   fortress/fortress_content（内容表）；两者都成功才进正常态，任一失败/解析不合法
 *   → 降级只读态（离线横幅），绝不抛异常阻断游戏进程。
 * - 命令层：build() 用 createFortressClient 装配（State/FortressClient.ts），
 *   snapshot = options.snapshot ?? createDefaultOfflineSnapshot(content)；
 *   **所有写操作只经 client**，View / Module 不就地改快照。
 * - 时钟单点（派工 §0.8 / §2.4.1）：本文件是全工程唯一读 `Date.now()` 的地方，
 *   `nowMs() = Date.now() + clockOffsetMs`，偏移只在 CLOCK_SCALE > 1 时按
 *   `dt * 1000 * (scale − 1)` 累积（只放大时钟，不缩短 content 里的时长）。
 * - 队列推进节流：tick 内每满 1 秒调一次 `client.advanceQueue()`，**返回值 !== 旧引用**才刷新
 *   （刷新 = 重建投影 + homeView.setSnapshot + listView.setRows）；绝不每帧重建。
 * - 刷新顺序：先 homeView.setSnapshot，再 root.addChild(listView.root) 重挂置顶，
 *   保证列表页永远压在主城之上。
 * - 调试键只在此消费：CLOCK_SCALE / DEV_STOCK（后者仅对**默认快照**生效）/ OFFLINE（断网初值）。
 * 本文件会被 GameLauncher.ts 静态 import，整条 View 链只能用 cc-unified-shim 声明过的 cc API。
 *
 * S4 变更（M1 单建筑闭环的路由层，05 §K.2 / §K.5 / §D.4）：
 *   1. dock 五入口接业务：`onDockTap` → 搜集 = 聚合收取（`client.collect()` + 汇总 Toast）、
 *      队列 = 打开列表的 queue 视图（`returnTo='queue'`，M4 队列面板未建前的承载方式）、
 *      远征/商店/更多仍只记日志（系统未开，不假装打开）。
 *   2. 建筑详情面板：列表行「查看详情」→ `openDetail`（05 §K.2）；详情以遮罩盖在列表之上，
 *      关闭即原地回列表（returnTo='region'）；详情「查看队列」→ 列表滑出后接力开该区 queue 视图。
 *   3. 失败反馈唯一通道：`client.onSettled`。**成功静默**（行态/等级/数字当场就变了），
 *      没成功 → Toast + 已回滚（05 §D.4 硬规则二：按"动作到底成没成"判，不按"玩家有没有决策"判）。
 *      聚合收取是唯一例外：一次点击跨多个事务，给它一条**汇总**。
 *      **静默码例外**（M1 修复轮 / QA D1）：2019 / 2020 属 04 §2.8 的静默处置，
 *      只刷新快照、不弹 Toast、不进错误通道（`SILENT_ERROR_CODES` 的唯一消费点）。
 *   4. 断网：`handle.setOffline` 转发到客户端命令层（离线入队 pending、恢复按序重放），
 *      `pendingCommandCount` 与 dock「待发 N」同源；`FORTRESS_DEBUG_KEYS.OFFLINE` 只设初值。
 */
import {
    JsonAsset, Label, Layers, Node, resources, UITransform, sys, view,
} from 'cc';
import * as cocosStageB from 'cc';
import { planFortressLayout } from './Visual/FortressAdaptiveLayout';
import { FortressStageBHomeController } from './Visual/FortressStageBHomeController';
import { bindFortressChromeStageC, FortressChromeStageC } from './Visual/FortressStageCChrome';
import { createFortressHomeState, FortressHomeState } from './Visual/FortressHomeState';
import { bindFortressToastStageC, FortressToastStageC } from './Visual/FortressStageCToast';
import {
    registerFortressModuleFactory, FortressModuleFactory, FortressModuleHandle,
    FortressModuleOptions, HotspotsDocument, FORTRESS_DEBUG_KEYS, FORTRESS_ERROR_CODES,
    isSilentErrorCode,
} from './FortressContracts';
import type { FortressErrorCode } from './FortressContracts';
import type {
    CollectResult, FortressClient, FortressContent, FortressSnapshot, RegionRow,
    ReturnTo, SettlementEvent,
} from './FortressContracts';
import { createFortressHomeView, DOCK_COLLECT_ENTRY_ID, DOCK_QUEUE_ENTRY_ID } from './View/FortressHomeView';
import { attachFortressArtwork, FortressArtHandle } from './View/FortressArtRuntime';
import { createFortressRegionListView } from './View/FortressRegionListView';
import { createFortressBuildingDetailView } from './View/FortressBuildingDetailView';
import { createFortressRegionListStageD } from './View/FortressRegionListStageD';
import { createFortressBuildingDetailStageD } from './View/FortressBuildingDetailStageD';
import { createFortressTechWorkspaceView } from './View/FortressTechWorkspaceView';
import { createFortressTechWorkspaceStageE } from './View/FortressTechWorkspaceStageE';
import { parseFortressContent } from './State/FortressContent';
import { createDefaultOfflineSnapshot } from './State/FortressDefaultSnapshot';
import { createFortressClient } from './State/FortressClient';
import { getOnlineFortressSession, isOnlineFortressRequired, bootstrapOnlineFortress, secureOnlineRequestId } from './Online/OnlineFortressGateway';
import { createOnlineFortressTransport } from './Online/OnlineFortressTransport';
import type { OnlineFortressBoot } from './Online/OnlineFortressGateway';

// 模块加载时仅此一次注册；函数声明提升，顶层调用安全，绝不在任何函数内重复调
registerFortressModuleFactory(createFortressModule);

/** 毫秒换算（时钟偏移与节流共用，不散落 1000）。 */
const MS_PER_SEC = 1000;
/** 队列推进节流间隔：1 秒/次（派工 §2.4.1）。 */
const QUEUE_ADVANCE_INTERVAL_MS = MS_PER_SEC;
/** CLOCK_SCALE 的生效下限：只有 > 此值才累积偏移（= 1 即真实时钟；非法/≤0 也按 1）。 */
const CLOCK_SCALE_BASE = 1;
/** 降级横幅宽：hotspots 为 null 时没有几何来源，属无数据兜底值（S2 起沿用）。
 *  S3-EXEMPT: 降级只读横幅宽度 480 为无数据兜底值，JSON 无此键（待设计给值） */
const OFFLINE_BANNER_W = 480;
/** 降级横幅高：同上。
 *  S3-EXEMPT: 降级只读横幅高度 56 为无数据兜底值，JSON 无此键（待设计给值） */
const OFFLINE_BANNER_H = 56;
/** 降级横幅字号 / 行高（排版度量，非布局几何）。 */
const OFFLINE_BANNER_FONT_SIZE = 26;
const OFFLINE_BANNER_LINE_H = 30;

/** 布尔调试键的两种真值写法（`localStorage` 里存的是字符串）。 */
const DEBUG_FLAG_ON = '1';
const DEBUG_FLAG_TRUE = 'true';

/**
 * 左栏「科技」入口的 key（`hotspots.screenChrome.leftRail.items[].key`）。
 *
 * 为什么进左栏而不是 dock：dock 五入口是**动作**（搜集/远征/队列/商店/更多），
 * 左栏是**系统入口**（活动/主线/支线/成就/资讯/邮件）。科技面板是系统页，放左栏语义对；
 * 而且左栏的行数/翻页由几何现算（`railVisibleOf`），加一项不会挤坏布局。
 * 这个字面量在数据（hotspots.json）与代码（本常量）两处出现，靠 S11 的
 * 「左栏每一项都能被点到」断言 + view 段「点 chrome_rail_tech 打开面板」双向锁住。
 */
const TECH_CHROME_ENTRY_KEY = 'tech';

/**
 * 命令失败文案表（派工 §2.4.1：映射表放本文件，`message` 只进 console）。
 * 业务分支一律判 `code`——文案会改，码不会（契约 F2 的 CommandFailure 注释）。
 */
const FAILURE_TEXT: Readonly<Record<number, string>> = {
    [FORTRESS_ERROR_CODES.BUILDING_NOT_UNLOCKED]: '该建筑尚未解锁',
    [FORTRESS_ERROR_CODES.PREREQ_NOT_MET]: '前置建筑等级不足',
    [FORTRESS_ERROR_CODES.INSUFFICIENT_RESOURCE]: '资源不足',
    [FORTRESS_ERROR_CODES.BUILD_QUEUE_FULL]: '建造队列已满',
    [FORTRESS_ERROR_CODES.BUILDING_MAX_LEVEL]: '已达最高等级',
    // 待收取（status=2）也算「已有未完成任务」→ 权威层同样返回 2007（S3 口径）
    [FORTRESS_ERROR_CODES.ALREADY_UPGRADING]: '该建筑已有升级任务（进行中或待收取）',
    [FORTRESS_ERROR_CODES.QUEUE_NOT_CANCELLABLE]: '当前状态不可取消',
    [FORTRESS_ERROR_CODES.QUEUE_NOT_FOUND]: '队列项已不存在',
    [FORTRESS_ERROR_CODES.NOTHING_TO_CLAIM]: '暂无可收取内容',
    // 幂等键被另一条命令占用（M1 修复轮 / QA D4）：必须让玩家看见，不能静默丢弃
    [FORTRESS_ERROR_CODES.IDEMPOTENCY_KEY_REUSED]: '操作与先前请求冲突，请重试',
    // 科技（M2-2B，04 §2.2）。2013 一码两成因（该科技在研 / 研位已满），文案取玩家视角的合并说法：
    // 两种情形的处置完全相同（等一项研完），分开说只会让玩家去找并不存在的差别。
    [FORTRESS_ERROR_CODES.TECH_NOT_FOUND]: '科技不存在，请更新客户端',
    [FORTRESS_ERROR_CODES.TECH_PREREQ_NOT_MET]: '前置条件未满足（科技 / 图书馆 / 建筑资格）',
    [FORTRESS_ERROR_CODES.TECH_ALREADY_RESEARCHED]: '该科技已研发',
    [FORTRESS_ERROR_CODES.TECH_ALREADY_RESEARCHING]: '研发位已满或该科技正在研发',
};

/** 兜底文案：未知 code 也不把英文 message 甩给玩家。 */
const FAILURE_TEXT_UNKNOWN = '操作失败，请稍后重试';

/** 读写调试键：返回有限数值，缺省/非数字返回 null（不静默当 0 用）。 */
function readDebugNumber(key: string): number | null {
    const raw = sys.localStorage.getItem(key);
    if (raw === null) return null;
    const v = Number(raw);
    return Number.isFinite(v) ? v : null;
}

/** 读布尔调试键：只有字面 '1' / 'true' 为真（其他值一律假，不静默当"有值即真"）。 */
function readDebugFlag(key: string): boolean {
    const raw = sys.localStorage.getItem(key);
    return raw === DEBUG_FLAG_ON || raw === DEBUG_FLAG_TRUE;
}

/**
 * DEV_STOCK 补货：把每种资源置为 min(N, storageCap[r])。
 * 三条红线（契约 FORTRESS_DEBUG_KEYS.DEV_STOCK 注释）：
 *   ① 只作用于**默认快照**（调用方注入的 options.snapshot 一律不动，由调用点保证）；
 *   ② 权威层与对拍零感知；③ 缺省 / 非正整数 = 不生效。
 * 返回新对象（不改入参引用之外的内容：resources 整体替换，其余字段复用）。
 */
function applyDevStock(snapshot: FortressSnapshot): FortressSnapshot {
    const n = readDebugNumber(FORTRESS_DEBUG_KEYS.DEV_STOCK);
    if (n === null || n <= 0 || Math.floor(n) !== n) return snapshot;
    const resources_: Record<string, number> = {};
    for (const key of Object.keys(snapshot.resources)) {
        const cap = snapshot.storageCap[key];
        resources_[key] = cap === undefined ? n : Math.min(n, cap);
    }
    // 展开复制 + 只替换 resources：其余字段（含嵌套引用）复用，语义仍是「只改库存」
    return { ...snapshot, resources: resources_ };
}

/** 落位 JSON 最小结构守卫：不合法返回 null（由上层转降级），不抛异常。 */
function parseHotspots(raw: unknown): HotspotsDocument | null {
    if (raw === null || typeof raw !== 'object') return null;
    const o = raw as Record<string, unknown>;
    if (o.meta === null || typeof o.meta !== 'object') return null;
    if (!Array.isArray(o.regions)) return null;
    if (!Array.isArray(o.decorations)) return null;
    if (o.regionListPage === null || typeof o.regionListPage !== 'object') return null;
    return raw as HotspotsDocument;
}

/** 降级只读态横幅（纯 Label，无 spriteFrame）。屏幕居中，尺寸见 S3-EXEMPT 常量。 */
function addOfflineBanner(parent: Node): void {
    const n = new Node('offline_banner');
    n.layer = Layers.Enum.UI_2D;
    n.addComponent(UITransform).setContentSize(OFFLINE_BANNER_W, OFFLINE_BANNER_H);
    n.setPosition(0, 0);
    const l = n.addComponent(Label);
    l.string = '要塞离线，操作不可用';
    l.fontSize = OFFLINE_BANNER_FONT_SIZE;
    l.lineHeight = OFFLINE_BANNER_LINE_H;
    l.overflow = Label.Overflow.SHRINK;
    l.horizontalAlign = Label.HorizontalAlign.CENTER;
    l.verticalAlign = Label.VerticalAlign.CENTER;
    parent.addChild(n);
}

function createFortressModule(options: FortressModuleOptions): FortressModuleHandle {
    const root = new Node('FortressModuleRoot');
    root.layer = Layers.Enum.UI_2D;
    root.addComponent(UITransform);

    type HomeView = ReturnType<typeof createFortressHomeView> | FortressHomeState;
    type ListView = ReturnType<typeof createFortressRegionListView>;
    type DetailView = ReturnType<typeof createFortressBuildingDetailView>;
    type TechView = ReturnType<typeof createFortressTechWorkspaceView>;
    let homeView: HomeView | null = null;
    let artHandle: FortressArtHandle | null = null;
    // B-stage opt-in; old production view remains the no-flag fallback.
    const useStageB = readDebugFlag('ravenholdt.fortress.stageB');
    // C0: opt-in rollout. Production Boot and Stage B playtest stay unchanged.
    const useStageC = useStageB && readDebugFlag('ravenholdt.fortress.stageC');
    // D1-D3 is opt-in; C4 and B.2 remain unchanged until editor acceptance.
    const useStageD = useStageC && readDebugFlag('ravenholdt.fortress.stageD');
    // E1-E3: technology workspace only; D1-D3 remains the verified base.
    const useStageE = useStageD && readDebugFlag('ravenholdt.fortress.stageE');
    const cocosPrefab = cocosStageB as unknown as {
        Prefab: new () => object;
        instantiate(prefab: object): Node;
        screen?: { windowSize?: { width: number; height: number } };
    };
    let stageBPrefab: object | null = null;
    let stageBRoot: Node | null = null;
    let stageCChrome: FortressChromeStageC | null = null;
    let stageCToast: FortressToastStageC | null = null;
    const stageCPrefabs: Record<string, object | null> = { hud: null, rail: null, dock: null, toast: null };
    const stageDPrefabs: Record<string, object | null> = { list: null, row: null, detail: null };
    const stageEPrefabs: Record<string, object | null> = { workspace: null, card: null, detail: null, slot: null };
    const stageEReady = (): boolean => useStageE && Object.values(stageEPrefabs).every(asset => asset !== null);
    const stageDReady = (): boolean => useStageD && stageCChrome !== null
        && stageDPrefabs.list !== null && stageDPrefabs.row !== null && stageDPrefabs.detail !== null;
    let stageCHudAccum = 0;
    const refreshStageC = (): void => {
        if (stageCChrome === null || homeView === null) return;
        stageCChrome.refresh(homeView.projection.hudModel(nowMs()),
            homeView.projection.dockBusyRatio(), client?.pendingCount() ?? 0);
    };
    let lastStageBScreen = '';
    const syncStageBViewport = (): void => {
        if (!useStageB || stageBRoot === null) return;
        const size=readPhysicalViewportRH();
        const signature = `${size.width}x${size.height}`;
        if (signature === lastStageBScreen) return;
        lastStageBScreen = signature;
        const plan = planFortressLayout(size.width, size.height);
        // Stage B split responsibility:
        //   - editable fortress art + 5 region hotspots scale together;
        //   - editor-owned HUD / Dock / panels stay in the fixed-height Canvas space,
        //     so top and bottom chrome can hug the screen edges on tablet screens.
        root.setScale(1, 1, 1);
        stageBRoot.setScale(plan.scale, plan.scale, 1);
        stageBRoot.getComponent(FortressStageBHomeController)?.applyViewport(plan);
        const safe=options.safeInsets;
        const shared=calculateFixedHeightLayoutRH(size.width,size.height,safe||{});
        stageCChrome?.applyViewport(plan,shared.safeInsets);
        stageCToast?.applyViewport(plan);
        console.info(`[fortress-layout] stageB=${plan.mode} screen=${signature} artScale=${plan.scale.toFixed(4)}`);
    };
    let regionListView: ListView | null = null;
    let regionListClosing = false;
    // 详情面板（05 §K.2）：以遮罩盖在列表之上；关闭后回到 returnTo 指定的那一层
    let detailView: DetailView | null = null;
    let detailClosing = false;
    let openedDetailId: string | null = null;
    let detailReturnTo: ReturnTo = 'fortress';
    /**
     * 科技面板（M2-2B）：与列表/详情**互斥**（同一槽位的替换式导航，§K.4b 不叠加）。
     * 页码属于渲染状态，所以存在这里而不是投影里：投影是纯函数，只保证"给定页码拿那一页"。
     */
    let techView: TechView | null = null;
    let techClosing = false;
    // 数据就绪后保存，供 openRegionList / 建筑名查询用（readOnly 时不建 View）
    let hotspots: HotspotsDocument | null = null;
    let content: FortressContent | null = null;
    // readOnly 只由两个资源是否都可用决定
    let readOnly = false;
    let destroyed = false;

    // ── 命令层与时钟（时钟单点）────────────────────────────────────────────────
    let client: FortressClient | null = null;
    /** 退订 onSettled（destroy 时必须退，否则回调会打到已销毁的 View 上）。 */
    let unsubscribeSettled: (() => void) | null = null;
    let openedRegionId: string | null = null;
    /** 当前列表是不是 queue 视图（只显示有队列项的行）：刷新时必须保持同一过滤口径。 */
    let queueOnlyView = false;
    /** 「查看队列」的接力目标：列表滑出完成后要打开的区（null = 无接力）。 */
    let pendingQueueRegionId: string | null = null;
    /** advanceQueue 的节流计时（tick 内累加，满 1 秒清一次）。 */
    let advanceElapsedMs = 0;

    const rawScale = readDebugNumber(FORTRESS_DEBUG_KEYS.CLOCK_SCALE);
    // 非法（缺省/NaN）与 ≤0 一律按 1；0 < scale < 1 没有「放慢」语义需求，同样等价于 1
    const clockScale = rawScale !== null && rawScale > CLOCK_SCALE_BASE ? rawScale : CLOCK_SCALE_BASE;
    let clockOffsetMs = 0;
    /** 唯一时间源：真实墙钟 + 调试倍率累积出来的偏移。 */
    const nowMs = (): number => Date.now() + clockOffsetMs;

    // 资源 id → 中文名（产出/返还文案用；唯一来源是 content.resources[].name）
    const resourceNameById = new Map<string, string>();
    // 建筑 id → 区 id（详情「查看队列」要回到该建筑所在区；唯一来源是 hotspots.json 落位）
    const regionIdByBuilding = new Map<string, string>();

    const resourceNameOf = (resourceId: string): string => resourceNameById.get(resourceId) ?? resourceId;

    /** 资源量文本：`木材 800 · 石料 400`（只挑 > 0 的项；全 0 返回空串）。 */
    const amountTextOf = (amounts: Record<string, number>, withPlus: boolean): string => {
        const parts: string[] = [];
        for (const key of Object.keys(amounts)) {
            const v = amounts[key];
            if (!Number.isFinite(v) || v <= 0) continue;
            parts.push(`${withPlus ? '+' : ''}${resourceNameOf(key)} ${v}`);
        }
        return parts.join(' · ');
    };

    /**
     * 反馈落点：**当前最上层**的那块表面（详情 > 列表 > 主城）。
     * 只往列表页塞 toast 的话，大厅详情打开时失败原因会被面板盖住——玩家看到"点了没反应"，
     * 却看不到为什么，这正是 05 §D.4 硬规则二要防的假状态。
     */
    const toastText = (text: string): void => {
        if (detailView !== null) {
            detailView.showToast(text);
            return;
        }
        // 科技面板与列表/详情互斥，但仍要排在列表之前判断：万一将来放宽互斥，
        // 反馈也必须落在最上层，而不是被面板盖住（05 §D.4 硬规则二）。
        if (techView !== null) {
            techView.showToast(text);
            return;
        }
        if (regionListView !== null) {
            regionListView.showToast(text);
            return;
        }
        homeView?.showToast(text);
    };

    /** 命令失败的统一出口：code → 中文 toast，message 只进 console（派工 §2.4.1）。 */
    const toastFailure = (code: number, message: string): void => {
        console.warn(`[FortressModule] command failed code=${code}: ${message}`);
        toastText(FAILURE_TEXT[code] ?? FAILURE_TEXT_UNKNOWN);
    };

    /** 「待发 N」刷新（dock 队列入口）：pending 由客户端命令层记账，Module 只读不猜。 */
    const refreshPending = (): void => {
        homeView?.setPendingCount(client === null ? 0 : client.pendingCount());
        refreshStageC();
    };

    /** 区列表要显示的行：queue 视图只留"有队列项"的行（dock「队列」/ 详情「查看队列」）。 */
    const rowsOf = (regionId: string, queueOnly: boolean): RegionRow[] => {
        const projection = homeView === null ? null : homeView.projection;
        if (projection === null) return [];
        const rows = projection.regionRows(regionId);
        return queueOnly ? rows.filter((r) => r.queueId !== undefined) : rows;
    };

    /**
     * 刷新链（唯一入口）：快照引用变化才调。
     * 顺序固定——主城 setSnapshot（内部重建投影）→ 列表 setRows → 详情 setModel，
     * 每层写完都重挂一次：addChild 既有子节点会移到末尾，于是渲染顺序恒为 主城 < 列表 < 详情。
     */
    const refreshViews = (): void => {
        if (homeView === null || client === null) return;
        homeView.setSnapshot(client.getSnapshot(), nowMs());
        refreshStageC();
        artHandle?.syncHome(homeView.projection);
        if (regionListView !== null && openedRegionId !== null) {
            regionListView.setRows(rowsOf(openedRegionId, queueOnlyView));
            artHandle?.skinRegionList(regionListView.root);
            // 重挂置顶：addChild 同一父节点下的既有子节点会移到末尾（渲染最上层）
            root.addChild(regionListView.root);
        }
        if (detailView !== null && openedDetailId !== null) {
            const model = homeView.projection.detailModel(openedDetailId, nowMs());
            if (model !== null) detailView.setModel(model);
            root.addChild(detailView.root);
        }
        if (techView !== null) {
            techView.setModel(homeView.projection.techWorkspace(nowMs()));
            root.addChild(techView.root);
        }
    };

    // ── 命令回调（View 只发意图；成功静默 / 没成功反馈 / 拒绝即回滚，05 §D.4 硬规则二）──
    //    成功一律不弹 Toast：行态、等级、资源数字当场就变了，那才是成功的反馈；
    //    再弹一条"升级中"等于把同一事实说两遍，而且回执没回来前说的还不是事实。
    //    唯一例外是「聚合收取」：一次点击跨多个事务，变化散在不同位置，
    //    所以给它一条**汇总**（收了几项 / 产出多少）——这是动作确认，不是复述数字。
    function onUpgrade(buildingId: string): void {
        if (client === null) return;
        client.upgrade(buildingId);
        refreshViews();
        refreshPending();
    }

    function onCancel(queueId: number): void {
        if (client === null) return;
        client.cancel(queueId);
        refreshViews();
        refreshPending();
    }

    function onClaim(queueId: number): void {
        if (client === null) return;
        client.claim(queueId);
        refreshViews();
        refreshPending();
    }

    /**
     * 科技「研发」（M2-2B）：与升级同一条两段式——乐观态立刻落、回执回来对账。
     * 成功静默（行态当场从「可研发」变「研发中」），失败由 onSettled 统一播报
     * （2011/2012/2013 的文案见 FAILURE_TEXT）。
     */
    function onResearch(techId: string): void {
        if (client === null) return;
        client.research(techId);
        refreshViews();
        refreshPending();
    }

    /**
     * 聚合收取（dock「搜集」与列表底栏「全部收取」共用同一入口）。
     * 零结果时**不播报**（M1 修复轮 / QA D1）：collect 成功但"没收任何东西、也没有产出入账"
     * 与 2019 NOTHING_TO_CLAIM 是同一个玩家处境（04 §2.8：UX 而非错误，
     * 不提示失败、无 Toast），因此只留一条 console 日志，不弹「暂无可收取内容」。
     * 判据仍是"这个动作到底成没成"：ok=false 走错误通道（onSettledEvent），ok=true 且真有
     * 东西收进来才给汇总——汇总说的是"收到了什么"，不是"什么都没发生"。
     */
    function collectAll(): CollectResult | null {
        if (client === null) return null;
        const result = client.collect();
        refreshViews();
        refreshPending();
        if (!result.ok) return result;         // 失败已由 onSettled 走统一出口播报
        const count = result.claimed.length;
        const delta = amountTextOf(result.settleDelta, true);
        if (count === 0 && delta === '') {
            console.info('[fortress] collect: nothing to claim (04 §2.8 静默处置)');
            return result;
        }
        const head = count > 0 ? `已收取 ${count} 项` : '产出入账';
        toastText(delta === '' ? head : `${head} · ${delta}`);
        return result;
    }

    /**
     * 2019/2020 是**静默码**（04 §2.8）：不进错误通道、不弹 Toast、不计指标与告警。
     * 判定本身在契约里（`isSilentErrorCode`，可被 headless 单测直接断言）；
     * 这里只是它唯一的消费点。M1 修复轮 / QA D1：此前 `SILENT_ERROR_CODES` 全仓零消费方。
     * 这两个码几乎总意味着"另一次收取已经成功"（双击 / 双端同点 / 快照过期重试），
     * 提示失败会让玩家以为出错了；监控也会被连点淹没，真问题反被埋掉。
     */
    const isSilentFailure = (code: number): boolean =>
        isSilentErrorCode(code as FortressErrorCode);

    /**
     * 命令结算事件（唯一失败反馈通道）：成功 → 静默；没成功 → Toast + 已回滚；
     * **静默码 → 只刷新快照**（04 §2.8）。
     * 回执里带的是**权威快照**，客户端已整体替换（不在乐观态上打补丁），这里只负责刷新与播报。
     */
    function onSettledEvent(event: SettlementEvent): void {
        refreshViews();
        refreshPending();
        if (event.ok) {if(!getOnlineFortressSession()&&client)options.localSnapshotStore?.save(client.getSnapshot());return;}
        if (isSilentFailure(event.code)) return;   // 静默：快照已刷新，不播报、不入错误通道
        toastFailure(event.code, event.message);
    }

    /**
     * 主城通用栏入口（活动/主线/支线/成就/资讯/邮件）：对应系统在 M4 才排期，
     * 本期只记录意图——按钮可点、有反馈入日志，但不假装已经打开了一个不存在的页面。
     *
     * **例外**：左栏「科技」（M2-2B）已有业务，走 openTechPanel。
     */
    function onChromeTap(key: string): void {
        if ((key === 'mainQuest' || key === 'sideQuest' && !getOnlineFortressSession()) && options.onOpenMainStory) {
            options.onOpenMainStory(); return;
        }
        if (key === TECH_CHROME_ENTRY_KEY) {
            openTechPanel();
            return;
        }
        console.info('[fortress] chrome entry tapped: ' + key);
    }

    /**
     * 顶栏胶囊 → 商城「该资源购买页」（用户 2026-11-08）。
     * 页面本身随 M4 商城落地，本期只把路由键（`shop.resource` + 资源 key）交给宿主；
     * 不在这里拼 URL，也不假装已经打开了页面——与 onChromeTap 同一纪律。
     */
    function onShopTap(page: string, resourceKey: string): void {
        console.info('[fortress] shop route requested: ' + page + '#' + resourceKey);
    }

    /**
     * dock 五入口路由（05 §K.5）：**只有搜集与队列有业务**，其余三个系统在 M4 才排期，
     * 本期记日志——按钮可点、有反馈入日志，但不假装打开了一个不存在的页面。
     */
    function onDockTap(entryId: string): void {
        if(entryId==='heroes'){options.onOpenHeroRoster?.();return;}
        if(entryId==='bag'){options.onOpenInventory?.();return;}
        if (entryId === DOCK_COLLECT_ENTRY_ID) {
            collectAll();
            return;
        }
        if (entryId === DOCK_QUEUE_ENTRY_ID) {
            openQueueView();
            return;
        }
        console.info('[fortress] dock entry tapped: ' + entryId);
    }

    /** 列表页「返回主城」：开始反向滑出；销毁延迟到 tick 里插值完成后。 */
    const closeRegionList = (): void => {
        if (regionListView === null || regionListClosing) return;
        regionListClosing = true;
        regionListView.beginSlideOut();
    };

    /**
     * 打开区列表（唯一入口）。
     * - `queueOnly` = 只显示"有队列项"的行：dock「队列」与详情「查看队列」都走这条；
     * - `returnTo` 由调用方给定并传进 View（05 §K.4 替换式导航必须记住"从哪来"，
     *   非法值由 View 的 fail-fast 拦住，这里不兜底）。
     */
    const openRegionList = (regionId: string, returnTo: ReturnTo, queueOnly: boolean): void => {
        if (destroyed || readOnly || homeView === null || hotspots === null) return;
        if (regionListView !== null) return; // 已打开，忽略重复点击
        // 科技面板占着同一个面板槽位（互斥，§K.4b）：先让玩家关掉，而不是把两块叠起来
        if (techView !== null) {
            toastText('请先关闭科技面板');
            return;
        }
        const rows = rowsOf(regionId, queueOnly);
        if (rows.length === 0) {
            toastText(queueOnly ? '当前没有进行中的任务' : '该区域暂无可查看建筑');
            return;
        }
        const listOptions = { now: nowMs, onUpgrade, onCancel, onClaim, onDetail: openDetail };
        let listView: ListView;
        if (stageDReady()) {
            const panelRoot = cocosPrefab.instantiate(stageDPrefabs.list!);
            try {
                listView = createFortressRegionListStageD(regionId, hotspots, rows, returnTo,
                    listOptions, closeRegionList, panelRoot, stageDPrefabs.row!, cocosPrefab.instantiate);
            } catch (error) {
                console.warn('[FortressStageD] list prefab failed; C4 list fallback', error);
                panelRoot.destroy();
                listView = createFortressRegionListView(regionId, hotspots, rows, returnTo,
                    listOptions, closeRegionList);
            }
        } else {
            listView = createFortressRegionListView(regionId, hotspots, rows, returnTo,
                listOptions, closeRegionList);
        }
        regionListClosing = false;
        openedRegionId = regionId;
        queueOnlyView = queueOnly;
        regionListView = listView;
        root.addChild(listView.root);
        if (!stageDReady()) artHandle?.skinRegionList(listView.root);
    };

    /**
     * dock「队列」（05 §K.5）：M4 的队列面板本期未建，用**第一个含队列项的区的 queue 视图**承载。
     * 判定与列表页同源（`rowsOf(..., true)` 走投影的 regionRows + queueId），不另算一遍。
     */
    function openQueueView(): void {
        if (homeView === null || hotspots === null) return;
        if (regionListView !== null) {
            // 列表已打开：不叠第二块面板（§K.4b 替换不叠加），但也不能静默无反应
            toastText(queueOnlyView ? '队列视图已打开' : '请先关闭当前列表');
            return;
        }
        for (const region of hotspots.regions) {
            if (rowsOf(region.id, true).length > 0) {
                openRegionList(region.id, 'queue', true);
                return;
            }
        }
        toastText('当前没有进行中的任务');
    }

    /** 建筑 → 区域 id（详情「查看队列」要回到该建筑所在区）。来源是落位数据，不靠调用方传。 */
    const regionIdOf = (buildingId: string): string | null => regionIdByBuilding.get(buildingId) ?? null;

    /**
     * 详情「查看队列」：关详情 → 开该建筑所在区的 queue 视图（05 §K.2 M1/M2 单枚按钮的口径）。
     * 列表此时还挂着（详情是盖在它上面的），所以先让它滑出，tick 里插值完成后接力打开 queue 视图。
     */
    function openQueueForBuilding(buildingId: string): void {
        const regionId = regionIdOf(buildingId);
        closeDetail();
        if (regionId === null) {
            toastText('找不到该建筑所在区域');
            return;
        }
        if (regionListView === null) {
            openRegionList(regionId, 'queue', true);
            return;
        }
        if (regionListClosing) return;       // 已在滑出：等它走完，tick 里接力
        pendingQueueRegionId = regionId;
        regionListClosing = true;
        regionListView.beginSlideOut();
    }

    /**
     * 建筑详情面板（05 §K.2）：点行「查看详情」进入。
     * 详情以遮罩盖在列表之上（列表节点保留），因此关闭详情即**原地回到列表**（returnTo='region'），
     * 不重播滑入、不丢展开态——比"销毁列表再重建"少一次状态迁移。
     */
    function openDetail(buildingId: string): void {
        if (homeView === null || client === null || hotspots === null) return;
        if (detailView !== null) return;                    // 已打开：忽略重复点击
        if (techView !== null) {
            // 详情只在列表之上打开，而列表与科技面板互斥；这条分支挡住"科技开着时点列表行"
            // 这种只可能来自旧节点/测试的路径，而不是静默叠一层。
            toastText('请先关闭科技面板');
            return;
        }
        const model = homeView.projection.detailModel(buildingId, nowMs());
        if (model === null) {
            toastText('该建筑暂无详情');
            return;
        }
        // returnTo 在打开瞬间定格：从列表进 → 'region'；主城直开（M1 无此路径）→ 'fortress'
        detailReturnTo = openedRegionId !== null ? 'region' : 'fortress';
        const detailOptions = { onUpgrade, onCancel, onClaim, onQueue: openQueueForBuilding };
        let view: DetailView;
        if (stageDReady()) {
            const detailRoot = cocosPrefab.instantiate(stageDPrefabs.detail!);
            try {
                view = createFortressBuildingDetailStageD(hotspots, model, detailOptions,
                    closeDetail, detailRoot);
            } catch (error) {
                console.warn('[FortressStageD] detail prefab failed; C4 detail fallback', error);
                detailRoot.destroy();
                view = createFortressBuildingDetailView(hotspots, model, detailOptions, closeDetail);
            }
        } else {
            view = createFortressBuildingDetailView(hotspots, model, detailOptions, closeDetail);
        }
        detailClosing = false;
        openedDetailId = buildingId;
        detailView = view;
        root.addChild(view.root);
        if (!stageDReady()) artHandle?.skinBuildingDetail(view.root);
    }

    /** 关闭详情（遮罩点击 / 右上关闭键 / 「查看队列」都走这里）：滑出后由 tick 销毁。 */
    function closeDetail(): void {
        if (detailView === null || detailClosing) return;
        detailClosing = true;
        detailView.beginSlideOut();
    }

    /**
     * 科技面板（M2-2B，左栏「科技」入口）。
     *
     * 互斥而不是叠加（§K.4b「替换不叠加」）：面板占的是同一个槽位（`regionListPage.panel`），
     * 两块同时在场会要求玩家理解"哪块在上面"，而它们之间没有从属关系。
     * 已开着列表/详情时给一句提示，而不是静默什么都不发生。
     */
    function openTechPanel(): void {
        if (destroyed || readOnly || homeView === null || hotspots === null) return;
        if (techView !== null) return;                      // 已打开：忽略重复点击
        if (detailView !== null) {
            toastText('请先关闭建筑详情');
            return;
        }
        if (regionListView !== null) {
            toastText('请先关闭当前列表');
            return;
        }
        const hv = homeView;
        const model = hv.projection.techWorkspace(nowMs());
        const techOptions = { onResearch, onCancel };
        let view: TechView;
        if (stageEReady()) {
            try {
                view = createFortressTechWorkspaceStageE(hotspots, model, techOptions, closeTech, {
                    workspace: stageEPrefabs.workspace!, card: stageEPrefabs.card!,
                    detail: stageEPrefabs.detail!, slot: stageEPrefabs.slot!,
                });
            } catch (error) {
                console.warn('[FortressStageE] invalid editable technology UI; legacy tech fallback', error);
                view = createFortressTechWorkspaceView(hotspots, model, techOptions, closeTech);
            }
        } else {
            view = createFortressTechWorkspaceView(hotspots, model, techOptions, closeTech);
        }
        techClosing = false;
        techView = view;
        root.addChild(view.root);
        // 工作台自身采用矢量底板，保留主城顶部 HUD，不再套用旧的右侧九宫格面板皮肤。
    }

    /** 关闭科技面板：滑出后由 tick 销毁（与列表/详情同一条路径）。 */
    function closeTech(): void {
        if (techView === null || techClosing) return;
        techClosing = true;
        techView.beginSlideOut();
    }

    /**
     * 双资源都就绪后建主城壳（不在回调外先建空壳）。
     * 任一资源 load 失败/解析不合法，或 HomeView 断言抛错 → 降级只读态 + 离线横幅。
     * 绝不外抛异常阻断游戏进程。
     */
    const build = (hs: HotspotsDocument | null, content_: FortressContent | null, onlineBoot?: OnlineFortressBoot): void => {
        if (destroyed) return;
        if (hs !== null && content_ !== null) {
            try {
                hotspots = hs;
                content = content_;
                for (const region of hs.regions) {
                    for (const b of region.buildings) regionIdByBuilding.set(b.id, region.id);
                }
                for (const res of content_.resources) resourceNameById.set(res.id, res.name);

                // options.snapshot 优先；否则默认离线快照（DEV_STOCK 只对这一支生效）
                const usingDefault = options.snapshot === null && onlineBoot === undefined;
                const persisted=onlineBoot?null:options.localSnapshotStore?.load();
                const base = onlineBoot?.snapshot ?? options.snapshot ?? persisted ?? createDefaultOfflineSnapshot(content_);
                const snapshot = usingDefault&&!persisted ? applyDevStock(base) : base;
                if(!onlineBoot)options.localSnapshotStore?.save(snapshot);

                client = createFortressClient({
                    hotspots: hs,
                    content: content_,
                    snapshot,
                    now: nowMs,
                    ...(onlineBoot ? {
                        transport: createOnlineFortressTransport(onlineBoot),
                        makeRequestId: onlineBoot.session.uuidV4 ?? secureOnlineRequestId,
                    } : {}),
                });
                // 断网初值（调试键）：'1'/'true' = 进主城即离线；运行期用 handle.setOffline 切换
                if (readDebugFlag(FORTRESS_DEBUG_KEYS.OFFLINE)) client.setOffline(true);
                unsubscribeSettled = client.onSettled(onSettledEvent);
                // 区域热点 → 列表：主城点进来 → returnTo='fortress'（K.7.6），全量行
                // 美术底图先入根，主城的 hit/UI 层后入根；二者结构隔离。
                // Stage B reuses the existing projection, HUD, Dock and panel routes.
                // The five region input nodes and static artwork come from one editable Prefab.
                // Legacy region nodes are deactivated (never two competing tap handlers).
                const isPrefabActive = useStageB && stageBPrefab !== null;
                let artRoot: Node | null = null;
                if (isPrefabActive) {
                    stageBRoot = cocosPrefab.instantiate(stageBPrefab!);
                    root.addChild(stageBRoot);
                    const inputBinder = stageBRoot.getComponent(FortressStageBHomeController);
                    if (inputBinder === null) throw new Error('FortressHomeStageB missing controller');
                    inputBinder.bindRegionTap((id: string) => { openRegionList(id, 'fortress', false); });
                } else {
                    artRoot = new Node('FortressArtworkRoot');
                    artRoot.layer = Layers.Enum.UI_2D;
                    root.addChild(artRoot);
                    if (useStageB) console.warn('[FortressStageB] prefab load failed; legacy view fallback');
                }
                // C4 preflight: validate ALL editor-owned chrome + toast assets
                // before choosing the projection-only presenter. A malformed or
                // missing prefab falls back to the untouched Stage B.2 HomeView.
                let editorChrome: FortressChromeStageC | null = null;
                let editorToast: FortressToastStageC | null = null;
                if (isPrefabActive && useStageC && stageCPrefabs.hud && stageCPrefabs.rail
                    && stageCPrefabs.dock && stageCPrefabs.toast) {
                    let hud: Node | null = null;
                    let rail: Node | null = null;
                    let dock: Node | null = null;
                    let toast: Node | null = null;
                    try {
                        hud = cocosPrefab.instantiate(stageCPrefabs.hud);
                        rail = cocosPrefab.instantiate(stageCPrefabs.rail);
                        dock = cocosPrefab.instantiate(stageCPrefabs.dock);
                        toast = cocosPrefab.instantiate(stageCPrefabs.toast);
                        editorChrome = bindFortressChromeStageC(hud, rail, dock, hs,
                            onChromeTap, onShopTap, onDockTap);
                        editorToast = bindFortressToastStageC(toast, hs);
                    } catch (error) {
                        console.warn('[FortressStageC4] prefab validation failed; Stage B.2 chrome fallback', error);
                        editorChrome?.destroy();
                        editorToast?.destroy();
                        hud?.destroy(); rail?.destroy(); dock?.destroy(); toast?.destroy();
                        editorChrome = null;
                        editorToast = null;
                    }
                } else if (isPrefabActive && useStageC) {
                    console.warn('[FortressStageC4] chrome/toast prefab missing; Stage B.2 chrome fallback');
                }
                if (editorChrome !== null && editorToast !== null) {
                    // C4: NO legacy HUD, rail, dock, region placeholders or
                    // home toast are created on the editor-owned path.
                    stageCChrome = editorChrome;
                    stageCToast = editorToast;
                    homeView = createFortressHomeState(hs, client.getSnapshot(), content_, nowMs(),
                        (message: string) => { stageCToast?.show(message); });
                    // One runtime UI assembly root. Each child is still an
                    // independently editable Cocos Prefab asset, and this root
                    // remains unscaled while the city art adapts separately.
                    const uiRoot = new Node('FortressHomeUIRoot');
                    uiRoot.layer = Layers.Enum.UI_2D;
                    uiRoot.addComponent(UITransform);
                    root.addChild(uiRoot);
                    uiRoot.addChild(editorChrome.hud);
                    uiRoot.addChild(editorChrome.rail);
                    uiRoot.addChild(editorChrome.dock);
                    uiRoot.addChild(editorToast.root); // topmost home feedback, below modal panels
                    refreshStageC();
                } else {
                    // The frozen Stage B.2 path is retained for rollback, and
                    // for any C4 prefab load/serialization/binding failure.
                    const legacyHome = createFortressHomeView(
                        hs, client.getSnapshot(), content_, true, nowMs(),
                        (regionId: string) => { openRegionList(regionId, 'fortress', false); },
                        onChromeTap, onShopTap, onDockTap,
                    );
                    homeView = legacyHome;
                    root.addChild(legacyHome.root);
                    if (isPrefabActive) {
                        for (const child of legacyHome.root.children) {
                            // Prefab already owns these five hotspots and D01.
                            if (hs.regions.some(region => child.name === `region_${region.id}`)
                                || hs.decorations.some(deco => child.name === `deco_${deco.id}`)) {
                                child.active = false;
                            }
                        }
                    } else {
                        artHandle = attachFortressArtwork(artRoot!, legacyHome.root, hs, legacyHome.projection);
                    }
                }
                refreshPending();
                // 自适应适配（兜底保险）：GameLauncher 入口已按 05 §H.1 把设计分辨率
                // 钉到 1560x720(FIXED_HEIGHT) == fullCanvas，正常情况下 fit 恒为 1、
                // 适配交给引擎（适配高度、只裁左右）。这里只在设计分辨率被外部改掉、
                // 与 fullCanvas 不一致时按 min 比例整体缩放，防止树越出画布。
                const full = hs.meta.frames.fullCanvas;
                const size = view.getDesignResolutionSize();
                const fit = Math.min(size.width / full.w, size.height / full.h);
                if (isPrefabActive) syncStageBViewport();
                else if (Number.isFinite(fit) && fit > 0) root.setScale(fit, fit, 1);
                readOnly = false;
                return;
            } catch (_e) {
                homeView = null;
                client = null;
                unsubscribeSettled = null;
                // 落位/内容数据损坏 → 落到下方降级分支
            }
        }
        readOnly = true;
        addOfflineBanner(root);
    };

    const handle: FortressModuleHandle = {
        mount(parent: object): void {
            const p = parent as Node;
            if (root.parent === p) return;
            root.parent = null;
            p.addChild(root);
        },
        destroy(): void {
            if (destroyed) return;
            destroyed = true;
            if (unsubscribeSettled !== null) {
                unsubscribeSettled();
                unsubscribeSettled = null;
            }
            if (detailView !== null) {
                detailView.destroy();
                detailView = null;
            }
            if (techView !== null) {
                techView.destroy();
                techView = null;
            }
            if (regionListView !== null) {
                regionListView.destroy();
                regionListView = null;
            }
            if (homeView !== null) {
                homeView.destroy();
                homeView = null;
            }
            stageCChrome?.destroy();
            stageCChrome = null;
            stageCToast?.destroy();
            stageCToast = null;
            stageBRoot?.getComponent(FortressStageBHomeController)?.unbindRegionTap();
            stageBRoot = null;
            if (artHandle !== null) {
                artHandle.destroy();
                artHandle = null;
            }
            client = null;
            root.destroyAllChildren();
            root.destroy();
        },
        tick(dt: number): void {
            // v0.9：统一在 HomeView.tick 后推进美术，施工环使用已更新的唯一时钟投影。
            // 1) 时钟偏移累积：只在 scale > 1 时（scale = 1 时偏移恒 0，与真实时钟完全一致）
            if (clockScale > CLOCK_SCALE_BASE) {
                clockOffsetMs += dt * MS_PER_SEC * (clockScale - CLOCK_SCALE_BASE);
            }
            // 2) 逐帧动画（滑入/滑出、倒计时、toast）交给各自的 View；
            //    HomeView 额外要 nowMs（HUD 体力进度），仍由本文件的唯一时钟提供
            if (homeView !== null) homeView.tick(dt, nowMs());
            stageCToast?.tick(dt);
            stageCHudAccum += dt;
            if (stageCChrome !== null && stageCHudAccum >= 1) {
                stageCHudAccum %= 1;
                refreshStageC();
            }
            syncStageBViewport();
            stageBRoot?.getComponent(FortressStageBHomeController)?.tickEffects(dt);
            artHandle?.tick(dt, homeView?.projection);
            // 3) 队列推进节流：满 1 秒才跑一次；引用没变就不刷新（绝不每帧重建投影）
            if (client !== null) {
                advanceElapsedMs += dt * MS_PER_SEC;
                if (advanceElapsedMs >= QUEUE_ADVANCE_INTERVAL_MS) {
                    advanceElapsedMs -= QUEUE_ADVANCE_INTERVAL_MS;
                    if (advanceElapsedMs < 0) advanceElapsedMs = 0;
                    const before = client.getSnapshot();
                    const after = client.advanceQueue();
                    if (after !== before) {
                        if(!getOnlineFortressSession())options.localSnapshotStore?.save(after);
                        refreshViews();
                    } else if (detailView !== null && openedDetailId !== null && homeView !== null) {
                        // 倒计时文案在模型里：快照没变（纯倒计时）也要按秒重算一次。
                        // R-03：只重算**展示**，状态仍由 advanceQueue 决定。
                        const model = homeView.projection.detailModel(openedDetailId, nowMs());
                        if (model !== null) detailView.setModel(model);
                    } else if (techView !== null && homeView !== null) {
                        // 科技面板同理：到点那一刻取消按钮要自动消失（判定在投影里按 now 现算），
                        // 所以"快照没变"也要按秒重投影一次——否则玩家会点到一个必然被拒的取消。
                        techView.setModel(homeView.projection.techWorkspace(nowMs()));
                    }
                }
            }
            // 4) 反向滑出完成后销毁节点树
            if (regionListView !== null) {
                regionListView.tick(dt);
                if (regionListClosing && regionListView.isSlideOutDone()) {
                    regionListView.destroy();
                    regionListView = null;
                    regionListClosing = false;
                    openedRegionId = null;
                    queueOnlyView = false;
                    // 「查看队列」的接力：列表走完再开 queue 视图（避免两块面板同时滑动的双动效）
                    if (pendingQueueRegionId !== null) {
                        const regionId = pendingQueueRegionId;
                        pendingQueueRegionId = null;
                        openRegionList(regionId, 'queue', true);
                    }
                }
            }
            if (detailView !== null) {
                detailView.tick(dt);
                if (detailClosing && detailView.isSlideOutDone()) {
                    detailView.destroy();
                    detailView = null;
                    detailClosing = false;
                    openedDetailId = null;
                    // returnTo 是替换式导航的合同（05 §K.4）：M1 只有 'region' 一条路径，
                    // 落日志是为了验收时能确认"从哪来回哪去"而不是靠肉眼推测。
                    console.info('[fortress] detail closed, returnTo=' + detailReturnTo);
                    // 详情里可能升过级/收过取：回到列表时行态必须是最新的一份
                    refreshViews();
                }
            }
            if (techView !== null) {
                techView.tick(dt);
                if (techClosing && techView.isSlideOutDone()) {
                    techView.destroy();
                    techView = null;
                    techClosing = false;
                    // 面板里可能研过项目/取消过任务：回主城前把主城壳刷到最新
                    refreshViews();
                }
            }
        },
        get readOnly(): boolean { return readOnly; },
        get hasUnifiedDock(): boolean { return stageCChrome!==null; },
        setOffline(offline: boolean): void {
            if (client === null) {
                console.info('[fortress] setOffline ignored: client not ready');
                return;
            }
            client.setOffline(offline);
            refreshPending();
            toastText(offline ? '已断开：命令先排队，恢复后自动重放' : '已恢复联网');
        },
        get isOffline(): boolean {
            return client === null ? false : client.isOffline();
        },
        get pendingCommandCount(): number {
            return client === null ? 0 : client.pendingCount();
        },
    };

    // 派工硬要求（S2 §2.3）：并行 resources.load 两个 JsonAsset（路径不含扩展名）。
    // 计数取 loadPaths.length，自动跟随并行资源数，且避免独立数字字面量撞 qa 的禁字面量扫描。
    const loadPaths = ['fortress/hotspots', 'fortress/fortress_content'];
    const chromePaths: ReadonlyArray<{ key: string; path: string }> = [
        { key: 'hud', path: 'fortress/prefabs/FortressHUD' },
        { key: 'rail', path: 'fortress/prefabs/FortressLeftRail' },
        { key: 'dock', path: 'fortress/prefabs/FortressDockSeven' },
        { key: 'toast', path: 'fortress/prefabs/FortressToast' },
    ];
    const stageDPaths: ReadonlyArray<{ key: string; path: string }> = [
        { key: 'list', path: 'fortress/prefabs/FortressRegionList' },
        { key: 'row', path: 'fortress/prefabs/FortressRegionRow' },
        { key: 'detail', path: 'fortress/prefabs/FortressBuildingDetail' },
    ];
    const stageEPaths: ReadonlyArray<{ key: string; path: string }> = [
        { key: 'workspace', path: 'fortress/prefabs/FortressTechWorkspace' },
        { key: 'card', path: 'fortress/prefabs/FortressTechGroupCard' },
        { key: 'detail', path: 'fortress/prefabs/FortressTechDetail' },
        { key: 'slot', path: 'fortress/prefabs/FortressTechResearchSlot' },
    ];
    let pendingLoads = loadPaths.length + (useStageB ? 1 : 0)
        + (useStageC ? chromePaths.length : 0)
        + (useStageD ? stageDPaths.length : 0)
        + (useStageE ? stageEPaths.length : 0);
    let loadedHs: HotspotsDocument | null = null;
    let loadedContent: FortressContent | null = null;
    const settleLoads = (): void => {
        pendingLoads -= 1;
        if (pendingLoads > 0 || destroyed) return;
        const hs = loadedHs ?? options.hotspots;
        const rulesContent = loadedContent ?? options.content;
        const session = getOnlineFortressSession();
        if (session === null) {
            // Release can fail closed; P0/offline test mode remains opt-in via bootstrap.
            if (isOnlineFortressRequired()) build(null, null);
            else build(hs, rulesContent);
        } else if (rulesContent === null) {
            build(null, null); // Never fall back to offline test assets in online mode.
        } else {
            void bootstrapOnlineFortress(session, rulesContent).then((onlineBoot) => {
                if (!destroyed) build(hs, rulesContent, onlineBoot);
            }).catch((reason: unknown) => {
                if (!destroyed) {
                    console.warn('[FortressOnline] bootstrap blocked:', String(reason));
                    build(null, null);
                }
            });
        }
    };
    resources.load(loadPaths[0], JsonAsset, (err, asset) => {
        if (destroyed) return;
        if (!err && asset !== null) loadedHs = parseHotspots(asset.json);
        settleLoads();
    });
    resources.load(loadPaths[1], JsonAsset, (err, asset) => {
        if (destroyed) return;
        if (!err && asset !== null) loadedContent = parseFortressContent(asset.json);
        settleLoads();
    });
    if (useStageB) {
        resources.load('fortress/prefabs/FortressHomeStageB', cocosPrefab.Prefab, (err, asset) => {
            if (destroyed) return;
            if (!err && asset !== null) stageBPrefab = asset;
            settleLoads();
        });
    }
    if (useStageC) {
        for (const item of chromePaths) {
            resources.load(item.path, cocosPrefab.Prefab, (err, asset) => {
                if (destroyed) return;
                if (!err && asset !== null) stageCPrefabs[item.key] = asset;
                settleLoads();
            });
        }
    }
    if (useStageD) {
        for (const item of stageDPaths) {
            resources.load(item.path, cocosPrefab.Prefab, (err, asset) => {
                if (destroyed) return;
                if (!err && asset !== null) stageDPrefabs[item.key] = asset;
                else console.warn('[FortressStageD] missing prefab ' + item.path + '; C4 fallback');
                settleLoads();
            });
        }
    }

    if (useStageE) {
        for (const item of stageEPaths) {
            resources.load(item.path, cocosPrefab.Prefab, (err, asset) => {
                if (destroyed) return;
                if (!err && asset !== null) stageEPrefabs[item.key] = asset;
                else console.warn('[FortressStageE] missing prefab ' + item.path + '; legacy tech fallback');
                settleLoads();
            });
        }
    }

    // 退出到战斗的入口由 GameLauncher 的统一切换按钮承担（主城/战斗双向切换），
    // 本模块不再自建「返回战斗」按钮。列表页「返回主城」由 FortressRegionListView
    // 的 back 命中区回调 closeRegionList 承担（onExitToBattle 保留给 M1+ 业务路由）。

    return handle;
}
