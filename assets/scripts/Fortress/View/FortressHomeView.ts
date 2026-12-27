/**
 * S1/S3 · 主城壳（M0 骨架 → S3 状态刷新，03 §E.3 1b / 05 §L.2 / §C.1a / §C.3 / §D.1 / §K.7）
 *
 * 结构红线（S3 不变，qa 按节点名断言）：
 *   - RegionHotspot 节点数 === regions.length（5），命名 region_<id>；
 *   - BuildingHotspot 节点数 === 0：不遍历 regions[].buildings 建任何建筑级热点节点；
 *   - decorations[] 保留纯色占位作贴图失败回退；美术加载成功后清除，不绑事件、不建命中区（结构性排除「盲戳空地」类 bug）。
 * 所有坐标 / 尺寸 / 阈值 / 折叠上限 / 枚举一律从 hotspots.json 或契约读，零硬编码布局数字。
 * 仅使用 tests/cc-unified-shim.d.ts 声明过的 cc API（本链会被 GameLauncher 静态拉入统一回归）。
 *
 * S3 变更（本文件本轮的全部变化，派工 §2.4.3）：
 *   1. 新增 setSnapshot(snapshot)：重建 L1 配色 / L2 指示件 / dock 忙碌比，投影随之替换，
 *      返回值 `projection` 永远是**当前那一份**（getter，不是构造时的快照）。
 *      只改节点内容，不重建 RegionHotspot 节点，结构红线因此不会因刷新而漂移。
 *   2. L1 判定输入改为 `projection.regionL1Input(regionId)`（契约 S3 新增的唯一构造者），
 *      删除 S2 里内联拼装的 RegionL1Input —— 「主城某区可升级」与「该区列表至少一行可升级」
 *      从此不可能各算一遍（契约 F2 的 regionL1Input 注释即此意图）。
 *
 * S3.5 变更（主城通用栏，05 §K.1 / §K.1b，用户裁定 2026-11-08）：
 *   3. 新增 ChromeLayer（置顶）：顶栏（头像 + 等级徽记 + 体力 + 灵魂结晶/金币/建材/木材/石料
 *      + 两个扩充位）与左侧竖排通用栏（活动/主线/支线/成就/资讯/邮件，超长自动翻页）。
 *      全部几何取自 hotspots.screenChrome，数值取自 projection.hudModel(now)：
 *      View 不拼数字、不算体力回复、不写死按钮数。
 *   4. tick(dt, nowMs)：HUD 每秒刷新一次（体力倒计时与「+1」进度），时钟仍由 Module 注入。
 *
 * S4 变更（M1 单建筑闭环的主城侧，05 §C.4 / §K.5 / §D.4）：
 *   5. dock 五入口不再是空回调：`onDockTap(entryId)` 把意图交给 Module（搜集/队列已接业务，
 *      远征/商店/更多仍只记日志）。入口显示名走 DOCK_ENTRY_TEXT（05 §K.5），不再把机器 id 印上屏。
 *   6. showToast(text)：底部居中单行、dock 之上、2 秒后逐帧淡出（UIOpacity 插值，禁 tween）。
 *      几何全部从 hotspots 现算（宽 = dock entries 跨度，高 = buttonInner.iconH），零新字面量。
 *      这是「列表页/详情页未打开时」的反馈落点——否则主城上的失败反馈无处可落（05 §D.4 硬规则二）。
 *   7. setPendingCount(n)：dock「队列」入口显示「待发 N」（离线期入队命令数），n=0 回到基准名。
 *   8. L2 指示件文案改 L2_TEXT 短字（满 / 收 / 待收）：原先直接把机器键 `storageAtCap` 上屏，
 *      "指示件是否可视"的验收会退化成"英文键是否存在"，玩家视角零信息。
 * v0.9.2：原 L2 角标仅作为状态键节点保留、默认不可见，画面由五区固定名称牌 + 绿点呈现。
 */
import {
    Button, Color, Graphics, Label, Layers, Node, UIOpacity, UITransform, sys,
} from 'cc';
import {
    FortressContent, FortressProjection, FortressSnapshot, HotspotsDocument, ChromeSlotDef, HudCell,
    L2IndicatorKey, RailItemView, Rect, RegionDef, RegionL1State, REGION_L1_RESOLVE_CHAIN,
} from '../FortressContracts';
import { createFortressProjection } from '../Simulation/FortressProjection';
import { getFortressVisibleBounds } from './FortressViewport';
import { regionDisplayName, regionNameplateRect } from './FortressRegionNameplates';

// M0 纯色占位（视觉色，非布局坐标；布局数字一律取自 hotspots.json）
const COLOR_REGION = new Color(48, 62, 74, 255);
const COLOR_LOCKED = new Color(92, 92, 92, 255); // 整区残骸替换：去饱和灰
const COLOR_DECO = new Color(70, 66, 60, 255);
const COLOR_DOCK = new Color(30, 38, 46, 255);
const COLOR_BAND = new Color(90, 104, 116, 255);
const COLOR_BAND_BUSY = new Color(122, 158, 128, 255);
const COLOR_TEXT = new Color(232, 226, 212, 255);
// ── 通用栏（S3.5，纯色占位；色值属视觉，不是布局数字）──────────────────────
const COLOR_HUD_BG = new Color(12, 15, 18, 235);
const COLOR_HUD_CHIP = new Color(34, 40, 47, 255);
const COLOR_HUD_ICON = new Color(56, 64, 74, 255);
const COLOR_HUD_SLOT_EMPTY = new Color(26, 30, 35, 255);
const COLOR_TEXT_DIM = new Color(150, 158, 168, 255);
const COLOR_RAIL_BG = new Color(12, 15, 18, 200);
const COLOR_RAIL_BTN = new Color(36, 42, 50, 255);
const COLOR_AT_CAP = new Color(255, 107, 90, 255);
const COLOR_TOAST_BG = new Color(18, 22, 26, 255);

/** 左栏翻页按钮的箭头文案；不改数值，纯字形。 */
const RAIL_PAGE_UP = '▲';
const RAIL_PAGE_DOWN = '▼';
/** 顶栏占位槽的空值字形（不是「0」——0 会被读成真实存量）。 */
const HUD_PLACEHOLDER_TEXT = '—';
/** 数字/上限之间的分隔符（05 §K.1 的 `/上限` 写法）。 */
const CAP_SEPARATOR = '/';
/** 体力槽的键：它在 resources[] 里排第一，但按 key 取而不是按下标取（下标会被数据重排骗）。 */
const STAMINA_SLOT_KEY = 'stamina';

/** 毫秒 ↔ 秒换算（toast 计时用；本文件另有 HUD_REFRESH_INTERVAL_SEC 的秒口径）。 */
const MS_PER_SEC = 1000;
/** toast 停留时长（与列表页同口径：05 §D.4 的反馈落点，2 秒足够读完一行）。 */
const TOAST_HOLD_MS = 2000;
/** toast 末段淡出时长（UIOpacity 逐帧改，禁 tween）。 */
const TOAST_FADE_MS = 500;
/** UIOpacity 满值（cc 的不透明度量纲 0..255）。 */
const OPACITY_FULL = 255;

/**
 * dock 五入口的显示名（05 §K.5：搜集 / 远征 / 队列 / 商店 / 更多）。
 * id 是机器键（hotspots.meta.constraints.dockHitAreas.entries[].id，qa 按它断言节点名），
 * 显示名只在这里出现一次——**不得**把中文写进 JSON 之外的第二处映射表。
 */
const DOCK_ENTRY_TEXT: Readonly<Record<string, string>> = {
    collect: '搜集',
    expedition: '远征',
    queue: '队列',
    shop: '商店',
    more: '更多',
};

/**
 * L2 指示件内部短文案（05 §C.4：仓储已满「满」/ 收益气泡 / 完工待收）。
 * v0.9.2 起隐藏这批旧标签；文字只供投影签名及回归观测，UI 使用区域名称 + 绿点。
 * 本期无图集资源，故用**一个短字**占位（不是把机器键 `storageAtCap` 直接印到玩家脸上——
 * 那会让"指示件是否可视"这种验收变成"看英文键是否存在"，玩家视角零信息）。
 * 收益气泡的数量口径（最多 3 个资源图标）属美术接入后的事：C.4 明确角标只回答"有没有"。
 */
const L2_TEXT: Readonly<Record<L2IndicatorKey, string>> = {
    storageAtCap: '满',
    buildCompleteClaimable: '收',
    idleClaimable: '待收',
};

/** dock「队列」入口的「待发 N」后缀（离线期入队命令数；0 = 不显示后缀）。 */
const PENDING_PREFIX = ' +';

/**
 * `Label.HorizontalAlign.LEFT` 的取值。
 * 直接写 `Label.HorizontalAlign.LEFT` 编译不过：v11 的 cc 类型桩（`tests/cc-unified-shim.d.ts`）
 * 只声明了 `CENTER`，而该桩在「原仓库零写入」范围内（不许改）。故用一次收窄断言取枚举成员——
 * 真机运行时拿到的就是 Cocos 的 LEFT，桩里也能编译，且不引入裸数字。
 */
const LABEL_ALIGN_LEFT = (Label.HorizontalAlign as unknown as { LEFT: number }).LEFT;

/**
 * dock 里承载「队列忙碌比」的入口 id（hotspots.meta.constraints.dockHitAreas.entries[].id）。
 * 契约未导出 dock 入口 id 常量，故此处收敛为一个具名常量，禁止在别处再写一遍字面量。
 * S4：`FortressModule` 也要按 id 分派 dock 路由（搜集/队列），故 export 给 Module 复用同一份字面量。
 */
export const DOCK_QUEUE_ENTRY_ID = 'queue';
/** dock「搜集」入口 id（05 §K.5 聚合收取）；同上，Module 按它分派聚合收取。 */
export const DOCK_COLLECT_ENTRY_ID = 'collect';

/** dockHitAreas 位于 meta.constraints 的开放索引里，按 JSON 实际形状做一次收窄。 */
interface DockAreas {
    hitY: number;
    hitH: number;
    gestureDeadZoneTopY: number;
    buttonInner: {
        visualY: number;
        padTop: number;
        iconH: number;
        gap: number;
        labelH: number;
        padBottom: number;
    };
    entries: ReadonlyArray<{ id: string; x: number; w: number }>;
}

/** 含文字的 Label 统一 SHRINK，避免反向撑开父容器（03 §E.3 2a ⑦）。 */
function makeLabel(w: number, h: number, text: string): Node {
    const n = new Node('label');
    n.layer = Layers.Enum.UI_2D;
    const ut = n.addComponent(UITransform);
    ut.setContentSize(w, h);
    const l = n.addComponent(Label);
    l.string = text;
    l.overflow = Label.Overflow.SHRINK;
    l.horizontalAlign = Label.HorizontalAlign.CENTER;
    l.verticalAlign = Label.VerticalAlign.CENTER;
    l.color = COLOR_TEXT;
    return n;
}

/** 三层容器（StateLayer / IndicatorLayer / InteractionLayer），平级空节点。 */
function makeLayer(parent: Node, name: string): Node {
    const n = new Node(name);
    n.layer = Layers.Enum.UI_2D;
    parent.addChild(n);
    return n;
}

/** 设计坐标 (x,y,w,h) 相对「命中框中心」的 Cocos 偏移（父节点已定位到命中框中心）。 */
function relFromCenter(hit: Rect, x: number, y: number, w: number, h: number): { x: number; y: number } {
    const pcx = hit.x + hit.w / 2;
    const pcy = hit.y + hit.h / 2;
    return { x: (x + w / 2) - pcx, y: pcy - (y + h / 2) };
}

/** L2 指示件放右上角内侧、依次向下排；尺寸/步长全部来自 JSON。 */
function l2Pos(hit: Rect, i: number, w: number, h: number): { x: number; y: number } {
    return relFromCenter(hit, hit.x + hit.w - w, hit.y + i * h, w, h);
}

/** 按 meta.l2FoldPriority 排序、按 meta.l2MaxVisiblePerBuilding 折叠为 +N。 */
function foldL2(
    all: ReadonlyArray<L2IndicatorKey>,
    hotspots: HotspotsDocument,
): { visible: L2IndicatorKey[]; foldedCount: number } {
    const priority = hotspots.meta.l2FoldPriority;
    const ordered = all.slice().sort((a, b) => {
        const ia = priority.indexOf(a);
        const ib = priority.indexOf(b);
        return (ia < 0 ? all.length : ia) - (ib < 0 ? all.length : ib);
    });
    const maxVisible = hotspots.meta.l2MaxVisiblePerBuilding;
    const visible = ordered.slice(0, maxVisible);
    return { visible, foldedCount: ordered.length - visible.length };
}

/** 单区视图锚点：刷新时只改这些引用指向的节点内容，不重建 RegionHotspot 节点。 */
interface RegionView {
    def: RegionDef;
    node: Node;
    label: Label;
    indicatorLayer: Node;
    bg: Graphics;
    /** 上一次画出的 LOCKED 态；null = 还没画过（首次刷新必定重画） */
    lastLocked: boolean | null;
    /**
     * 上一次画出的 L2 键集合（`key1,key2,...`）。纯时间流逝（只 tick、无新快照）时
     * 指示件也会变（`idleClaimable` 只要 `serverNow > lastSettledAt` 就亮），
     * 故"要不要重画"不能只看快照引用，要看这个签名（VIEW_OBSERVATION S5.A）。
     */
    lastL2Sig: string | null;
}

/**
 * 创建主城壳（S2 → S3 刷新）。
 * `interactive` 由 FortressModule 传入：只有落位数据可用时才调用本函数并传 true。
 * **HomeView 不得自己从 `snapshot === null` 推只读** —— 降级只读态的判定只有一处：
 * FortressModule 的 `resources.load` 结果（它失败时根本不建 HomeView，只画横幅）。
 *
 * 返回对象带 `projection`（getter，恒为当前 snapshot 那份）：列表页打开（Module.openRegionList）
 * 要用同一个投影实例调 regionRows，保证主城 L1 与列表页行态同源，不允许 Module 再造第二个投影。
 */
export function createFortressHomeView(
    hotspots: HotspotsDocument,
    snapshot: FortressSnapshot,
    content: FortressContent,
    interactive: boolean,
    nowMs: number,
    onRegionTap?: (regionId: string) => void,
    onChromeTap?: (key: string) => void,
    onShopTap?: (page: string, resourceKey: string) => void,
    onDockTap?: (entryId: string) => void,
): {
    root: Node;
    /** 每帧调用；nowMs 由 Module 的 nowMs() 注入（不传 = HUD 体力进度会停在上一秒） */
    tick(dt: number, nowMs: number): void;
    destroy(): void;
    /** 每次 setSnapshot 后整体替换；getter 保证调用方拿到的永远是最新投影 */
    readonly projection: FortressProjection;
    /** 快照变化后重建 L1 配色 / L2 指示件 / dock 忙碌比（派工 §2.4.3）；nowMs 必传（时钟注入裁定） */
    setSnapshot(next: FortressSnapshot, nowMs: number): void;
    /** 单行 toast（底部居中，dock 之上，逐帧淡出）；列表页/详情页未打开时的反馈落点。 */
    showToast(text: string): void;
    /** dock「队列」入口的「待发 N」：离线期入队命令数（0 = 不显示后缀）。 */
    setPendingCount(count: number): void;
} {
    const root = new Node('FortressHomeRoot');
    root.layer = Layers.Enum.UI_2D;
    root.addComponent(UITransform);

    const readOnly = !interactive;
    // Stage B keeps chrome unscaled while the editable fortress art scales separately.
    // This lets top HUD hug the top edge and dock hug the bottom edge on tablets.
    const stageBFlag = sys.localStorage.getItem('ravenholdt.fortress.stageB');
    const stageBActive = stageBFlag === '1' || stageBFlag === 'true';
    const baseChromePos = new Map<Node, { x: number; y: number }>();

    // 设计坐标(左上原点) → Cocos 中心原点；cx/cy 由 fullCanvas 推导，不写死画布半宽/半高
    const full = hotspots.meta.frames.fullCanvas;
    const cx = full.x + full.w / 2;
    const cy = full.y + full.h / 2;
    const toX = (x: number, w: number): number => x + w / 2 - cx;
    const toY = (y: number, h: number): number => cy - (y + h / 2);

    // 命中框硬约束：全部区域 maxY <= hitMustStopAboveDockY（越界 fail-fast，不静默钳制）
    const stopY = hotspots.meta.constraints.hitMustStopAboveDockY;
    for (const r of hotspots.regions) {
        const maxY = r.hit.y + r.hit.h;
        if (maxY > stopY) {
            throw new Error(
                `FortressHomeView: region ${r.id} hit maxY ${maxY} > hitMustStopAboveDockY ${stopY}`,
            );
        }
    }

    /**
     * 真投影是唯一投影（§0.8 红线）。时钟由 Module 注入（S3 裁定 2026-11-08，G4 留痕）：
     * HomeView 不得自读 `Date.now()`，全工程唯一时钟源是 FortressModule 的 `nowMs()`。
     * 投影的 `serverNow` 不能冻结在构造时刻——L2 指示件（idleClaimable）与
     * slotState(FINISHING) 都按它派生，冻结会让指示件僵在开局（S3 派工 §2.3
     * 「getProjection 每次重新构造」的同一口径）。setSnapshot 的 nowMs 同为必传、
     * 不留可选参数（可选 = 下一个人不传 = 静默回到真实时钟）。
     */
    let projection = createFortressProjection(snapshot, content, hotspots, nowMs);
    /**
     * 最近一次**权威快照**（本文件只读它）。tick 里每秒要拿它重算投影：
     * 投影是「快照 + 当前时刻」的纯派生值，时刻变了投影就该变（VIEW_OBSERVATION S5.A）。
     */
    let currentSnapshot = snapshot;
    /** HUD 用的当前时刻：构造/刷新/每帧三处都从注入时钟取，本文件不读 Date.now()。 */
    let currentNowMs = nowMs;
    /** HUD 刷新节流（秒）：体力倒计时按秒变，没必要每帧重排 Label。 */
    const HUD_REFRESH_INTERVAL_SEC = 1;
    let hudAccumSec = HUD_REFRESH_INTERVAL_SEC; // 首帧直接到期，避免等 1 秒才画数字

    const LOCKED = REGION_L1_RESOLVE_CHAIN[0] as RegionL1State; // 链首 = LOCKED

    // ── dock 五入口：从 meta.constraints.dockHitAreas.entries 建 ─────────────────
    const dock = hotspots.meta.constraints.dockHitAreas as DockAreas;
    const bi = dock.buttonInner;
    // 按钮内部纵向分区全部按 buttonInner 现算，不写死派生的图标带/文字带坐标
    const iconBandTopY = bi.visualY + bi.padTop;
    const iconBandBottomY = iconBandTopY + bi.iconH;
    const textBandTopY = iconBandBottomY + bi.gap;
    const textBandBottomY = textBandTopY + bi.labelH;
    const dockMaxY = dock.hitY + dock.hitH;
    if (dockMaxY > dock.gestureDeadZoneTopY) {
        throw new Error(
            `FortressHomeView: dock hit maxY ${dockMaxY} > gestureDeadZoneTopY ${dock.gestureDeadZoneTopY}`,
        );
    }
    const parentCenterY = dock.hitY + dock.hitH / 2;
    const iconCenterY = (iconBandTopY + iconBandBottomY) / 2;
    const textCenterY = (textBandTopY + textBandBottomY) / 2;

    /** 队列入口的忙碌比指示条（宽度按 dockBusyRatio 缩放，不是每帧重画 Graphics）。 */
    let queueBusyBar: Node | null = null;
    let queueEntryW = 0;
    /** 队列入口的文字 Label：待发命令数要改写它（dock 文字是唯一能挂"待发 N"且在视线里的位置）。 */
    let queueDockLabel: Label | null = null;
    /** 队列入口的基准显示名：`setPendingCount(0)` 时回到它（不在两处各写一遍中文）。 */
    const queueDockBaseText = DOCK_ENTRY_TEXT[DOCK_QUEUE_ENTRY_ID] ?? DOCK_QUEUE_ENTRY_ID;
    /** dock 整条的横向跨度：toast 与它同宽同轴（几何从 entries 现算，不写死 1560 之类的整幅宽）。 */
    let dockSpanLeft = Number.POSITIVE_INFINITY;
    let dockSpanRight = Number.NEGATIVE_INFINITY;
    // The responsive Stage B dock is positioned from its visual bottom edge,
    // not from the old fixed offset (which clipped the text on tablets).
    const dockBottomOffset = 0;
    const dockNodes: Node[] = [];
    const topBarNodes: Node[] = [];

    for (const entry of dock.entries) {
        dockSpanLeft = Math.min(dockSpanLeft, entry.x);
        dockSpanRight = Math.max(dockSpanRight, entry.x + entry.w);
        const n = new Node(`dock_${entry.id}`);
        n.layer = Layers.Enum.UI_2D;
        const ut = n.addComponent(UITransform);
        ut.setContentSize(entry.w, dock.hitH);
        n.setPosition(toX(entry.x, entry.w), toY(dock.hitY + dockBottomOffset, dock.hitH));
        dockNodes.push(n); baseChromePos.set(n, { x: toX(entry.x, entry.w), y: toY(dock.hitY + dockBottomOffset, dock.hitH) });
        const btn = n.addComponent(Button);
        btn.transition = Button.Transition.NONE;
        btn.interactable = !readOnly;
        // dock 五入口 → 业务路由归 FortressModule（搜集/队列已接，其余 M4）；View 只发意图
        n.on(Node.EventType.TOUCH_END, () => { onDockTap?.(entry.id); });
        const g = n.addComponent(Graphics);
        g.fillColor = COLOR_DOCK;
        g.rect(-entry.w / 2, -dock.hitH / 2, entry.w, dock.hitH);
        g.fill();
        // 图标带（高度/偏移由 buttonInner 现算）
        const icon = new Node('icon_band');
        icon.layer = Layers.Enum.UI_2D;
        const iut = icon.addComponent(UITransform);
        iut.setContentSize(entry.w, bi.iconH);
        icon.setPosition(0, parentCenterY - iconCenterY);
        const ig = icon.addComponent(Graphics);
        ig.fillColor = COLOR_BAND;
        ig.rect(-entry.w / 2, -bi.iconH / 2, entry.w, bi.iconH);
        ig.fill();
        n.addChild(icon);
        // 文字带（高度/偏移由 buttonInner 现算），入口显示名来自 DOCK_ENTRY_TEXT
        const text = makeLabel(entry.w, bi.labelH, DOCK_ENTRY_TEXT[entry.id] ?? entry.id);
        text.setPosition(0, parentCenterY - textCenterY);
        n.addChild(text);
        if (entry.id === DOCK_QUEUE_ENTRY_ID) {
            queueDockLabel = text.getComponent(Label);
        }
        // 队列入口追加忙碌比指示条：几何与图标带同源，宽度靠 scale 表达比例
        if (entry.id === DOCK_QUEUE_ENTRY_ID) {
            const bar = new Node('busy_bar');
            bar.layer = Layers.Enum.UI_2D;
            bar.addComponent(UITransform).setContentSize(entry.w, bi.iconH);
            const bgr = bar.addComponent(Graphics);
            bgr.fillColor = COLOR_BAND_BUSY;
            bgr.rect(-entry.w / 2, -bi.iconH / 2, entry.w, bi.iconH);
            bgr.fill();
            bar.active = false; // 无活跃任务时整条不画
            icon.addChild(bar);
            queueBusyBar = bar;
            queueEntryW = entry.w;
        }
        root.addChild(n);
    }

    // ── 区域节点（5 个，结构红线：不建任何建筑级热点）──────────────────────────
    const regionViews: RegionView[] = [];
    for (const region of hotspots.regions) {
        // RegionHotspot 节点：命中区取 hit（非 frame），零硬编码坐标
        const node = new Node(`region_${region.id}`);
        node.layer = Layers.Enum.UI_2D;
        const ut = node.addComponent(UITransform);
        ut.setContentSize(region.hit.w, region.hit.h);
        node.setPosition(toX(region.hit.x, region.hit.w), toY(region.hit.y, region.hit.h));
        const btn = node.addComponent(Button);
        btn.transition = Button.Transition.NONE;
        btn.interactable = !readOnly;
        // 区域热点 TOUCH_END → onRegionTap(region.id)，路由归 FortressModule
        node.on(Node.EventType.TOUCH_END, () => { onRegionTap?.(region.id); });

        // 整区视觉：一个纯色块。LOCKED 用灰 = 残骸替换（不叠加群像，本期无美术图）
        const bg = node.addComponent(Graphics);
        bg.fillColor = COLOR_REGION;
        bg.rect(-region.hit.w / 2, -region.hit.h / 2, region.hit.w, region.hit.h);
        bg.fill();

        const stateLayer = makeLayer(node, 'StateLayer');
        const indicatorLayer = makeLayer(node, 'IndicatorLayer');
        makeLayer(node, 'InteractionLayer');

        // 五区固定名称牌文字；锁定信息由 L1 的锁角标负责，不覆盖区域名称。
        // 与 ArtRuntime 背框复用同一个落位表，不再展示原位置的大字「生产区」「军事区」。
        const plate = regionNameplateRect(region);
        const l1LabelNode = makeLabel(plate[2] - 32, plate[3], regionDisplayName(region));
        l1LabelNode.name = 'RegionNameText';
        const lp = relFromCenter(region.hit, plate[0] - 6, plate[1], plate[2] - 32, plate[3]);
        l1LabelNode.setPosition(lp.x, lp.y);
        stateLayer.addChild(l1LabelNode);
        const l1Label = l1LabelNode.getComponent(Label);
        if (l1Label === null) {
            throw new Error('FortressHomeView: L1 label component missing');
        }
        l1Label.fontSize = 21;
        l1Label.lineHeight = 27;

        regionViews.push({
            def: region,
            node,
            label: l1Label,
            indicatorLayer,
            bg,
            lastLocked: null,
            lastL2Sig: null,
        });
        root.addChild(node);
    }

    /** L2 键集合签名（顺序敏感：折叠优先级就在顺序里）。用于判断"这次要不要重画"。 */
    const l2SigOf = (regionId: string): string => projection.l2Indicators(regionId).join(',');

    /** L2 指示件重建：最多 l2MaxVisiblePerBuilding 个，第 3 个起折叠 +N（上限/优先级均从 JSON 读）。 */
    const renderIndicators = (rv: RegionView): void => {
        rv.indicatorLayer.destroyAllChildren();
        rv.lastL2Sig = l2SigOf(rv.def.id);
        const folded = foldL2(projection.l2Indicators(rv.def.id), hotspots);
        const maxVisible = hotspots.meta.l2MaxVisiblePerBuilding;
        const l2W = hotspots.meta.constraints.minHitSide;
        const l2H = rv.def.label.h;
        folded.visible.forEach((key, i) => {
            // 文案取 L2_TEXT（05 §C.4 的短字），机器键本身不上屏
            const lab = makeLabel(l2W, l2H, L2_TEXT[key]);
            lab.name = `indicator_${key}`; // 供 ArtRuntime 按 key 上皮肤；不改变 L2 可见数与排序
            lab.active = false; // L2 为内部状态节点：画面统一由固定名称牌右侧绿点表达
            const p = l2Pos(rv.def.hit, i, l2W, l2H);
            lab.setPosition(p.x, p.y);
            rv.indicatorLayer.addChild(lab);
        });
        if (folded.foldedCount > 0) {
            const lab = makeLabel(l2W, l2H, `+${folded.foldedCount}`);
            lab.name = 'indicator_fold';
            lab.active = false;
            const p = l2Pos(rv.def.hit, maxVisible, l2W, l2H);
            lab.setPosition(p.x, p.y);
            rv.indicatorLayer.addChild(lab);
        }
    };

    /** dock 忙碌比：按比例缩放指示条（0 → 整条隐藏，不用 0 缩放冒充「有内容」）。 */
    const renderDockBusy = (): void => {
        if (queueBusyBar === null) return;
        const ratio = Math.max(0, Math.min(1, projection.dockBusyRatio()));
        if (ratio <= 0) {
            queueBusyBar.active = false;
            return;
        }
        queueBusyBar.active = true;
        queueBusyBar.setScale(ratio, 1, 1);
        // 左对齐：缩放绕中心发生，故把中心按比例右移半宽
        queueBusyBar.setPosition(-queueEntryW / 2 + (queueEntryW * ratio) / 2, 0);
    };

    // ── 主城通用栏（S3.5，05 §K.1 顶栏 + §K.1b 左栏）────────────────────────────
    //    置顶：本层最后加入 root，因此顶栏/左栏天然盖在区域热点之上（命中归 chrome）。
    const chrome = hotspots.screenChrome;
    if (chrome === undefined) {
        // v3.0 落位数据没有通用栏几何：宁可整屏不建，也不许用代码里的数字兜底
        throw new Error('FortressHomeView: hotspots.screenChrome 缺失（需 v3.1 落位数据）');
    }
    const chromeLayer = makeLayer(root, 'ChromeLayer');

    /** 胶囊/按钮底板：一个纯色矩形（本链无 spriteFrame，九宫格留到美术接入）。 */
    const drawRect = (parent: Node, name: string, x: number, y: number, w: number, h: number,
        color: Color): Node => {
        const n = new Node(name);
        n.layer = Layers.Enum.UI_2D;
        n.addComponent(UITransform).setContentSize(w, h);
        n.setPosition(toX(x, w), toY(y, h));
        const g = n.addComponent(Graphics);
        g.fillColor = color;
        g.rect(-w / 2, -h / 2, w, h);
        g.fill();
        parent.addChild(n);
        return n;
    };

    /**
     * 底色板吞点击：这一块视觉上是 UI，按钮之间的缝隙不能漏给底下的区域热点。
     * 不挂业务动作（真正的按钮是胶囊与左栏条目），但必须占住命中，否则会出现
     * 「手指落在顶栏/左栏的空白处却弹出了区域面板」——那是最典型的误触投诉形态。
     */
    const blockTouches = (node: Node): void => {
        const btn = node.addComponent(Button);
        btn.transition = Button.Transition.NONE;
        btn.interactable = !readOnly;
        node.on(Node.EventType.TOUCH_END, () => { /* 命中归 chrome，无动作 */ });
    };

    // 顶栏底板。整条也吞点击：胶囊之间的 gap 在视觉上仍属顶栏，
    // 漏给下面的区域热点会出现「点了顶栏却弹区域面板」（R01/R04/R05 上沿就在顶栏下面）。
    const barBg = drawRect(chromeLayer, 'chrome_topbar_bg', chrome.topBar.x, chrome.topBar.y,
        chrome.topBar.w, chrome.topBar.h, COLOR_HUD_BG);
    topBarNodes.push(barBg); baseChromePos.set(barBg, { x: toX(chrome.topBar.x, chrome.topBar.w), y: toY(chrome.topBar.y, chrome.topBar.h) });
    blockTouches(barBg);

    // 头像 + 等级徽记（徽记叠在头像右下角，偏移/尺寸全部来自 screenChrome）
    const av = chrome.topBar.avatar;
    const avatarNode = drawRect(chromeLayer, 'chrome_avatar', av.x, av.y, av.w, av.h, COLOR_HUD_CHIP);
    topBarNodes.push(avatarNode); baseChromePos.set(avatarNode, { x: toX(av.x, av.w), y: toY(av.y, av.h) });
    const badge = chrome.topBar.levelBadge;
    const badgeX = av.x + av.w + badge.dx - badge.w;
    const badgeY = av.y + av.h + badge.dy - badge.h;
    const badgeNode = drawRect(chromeLayer, 'chrome_level_badge', badgeX, badgeY,
        badge.w, badge.h, COLOR_HUD_BG);
    topBarNodes.push(badgeNode); baseChromePos.set(badgeNode, { x: toX(badgeX, badge.w), y: toY(badgeY, badge.h) });
    const levelLabelNode = makeLabel(badge.w, badge.h, '');
    badgeNode.addChild(levelLabelNode);
    const levelLabel = levelLabelNode.getComponent(Label);
    if (levelLabel === null) {
        throw new Error('FortressHomeView: level badge label component missing');
    }
    // 头像里先用首字占位（无立绘资源）
    const avatarLabelNode = makeLabel(av.w, av.h, '鸦');
    avatarNode.addChild(avatarLabelNode);

    /** 顶栏胶囊：底 + 左侧小图标 + 数值；刷新只改 string / 颜色，不重建节点。 */
    interface ChipView {
        key: string;
        label: Label;
        iconLabel: Label;
        bg: Graphics;
        w: number;
        h: number;
        /** 点击要打开的商城页；null = 占位槽（命中区保留但不路由到商城） */
        shopPage: string | null;
    }
    const chips: ChipView[] = [];
    /** 相对父节点中心的子矩形（胶囊内部件用，避免再算一遍 toX/toY）。 */
    const drawChildRect = (parent: Node, name: string, cxOffset: number, w: number, h: number,
        color: Color): Node => {
        const n = new Node(name);
        n.layer = Layers.Enum.UI_2D;
        n.addComponent(UITransform).setContentSize(w, h);
        n.setPosition(cxOffset, 0);
        const g = n.addComponent(Graphics);
        g.fillColor = color;
        g.rect(-w / 2, -h / 2, w, h);
        g.fill();
        parent.addChild(n);
        return n;
    };
    /**
     * 胶囊 x 由 chipX 累加 w+gap 现算：JSON 只存宽度，不存逐个 x
     * （否则加一个资源就要手改后面所有坐标，是典型的双份真相）。
     * 每格**自己就是一个命中区**（Button + TOUCH_END）：图标或数值任一处点击都走同一路由，
     * 用户要的是「点这一格 = 去这个资源的购买页」，不是「只有图标可点」。
     */
    let chipCursorX = chrome.topBar.chipX;
    const iconBox = chrome.topBar.iconBox;
    const buildChip = (slot: ChromeSlotDef): ChipView => {
        const x = chipCursorX;
        const w = slot.w;
        const h = chrome.topBar.chipH;
        const node = drawRect(chromeLayer, `chrome_chip_${slot.key}`, x, chrome.topBar.chipY,
            w, h, COLOR_HUD_CHIP);
        chipCursorX += w + chrome.topBar.gap;
        // 左侧小图标：方形底板 + 占位字形（本链无 spriteFrame，字形取自数据 iconGlyph）
        const iconX = x + iconBox.padLeft;
        const iconNode = drawChildRect(node, `chrome_chip_icon_${slot.key}`,
            iconX + iconBox.size / 2 - (x + w / 2), iconBox.size, iconBox.size, COLOR_HUD_ICON);
        const glyphNode = makeLabel(iconBox.size, iconBox.size, slot.iconGlyph);
        const glyphLabel = glyphNode.getComponent(Label);
        if (glyphLabel === null) {
            throw new Error('FortressHomeView: chip icon label component missing');
        }
        glyphLabel.fontSize = iconBox.glyphSize;
        glyphLabel.color = COLOR_TEXT_DIM;
        iconNode.addChild(glyphNode);
        // 数值区：接在图标右侧并**左对齐**（居中会把数字与图标推开，读起来不像一栏）
        const textX = iconX + iconBox.size + iconBox.gap;
        const textW = x + w - iconBox.padRight - textX;
        const textNode = makeLabel(textW, h, '');
        textNode.setPosition(textX + textW / 2 - (x + w / 2), 0);
        node.addChild(textNode);
        const l = textNode.getComponent(Label);
        if (l === null) {
            throw new Error('FortressHomeView: chip label component missing');
        }
        l.horizontalAlign = LABEL_ALIGN_LEFT;
        const g = node.getComponent(Graphics);
        if (g === null) {
            throw new Error('FortressHomeView: chip graphics missing');
        }
        const chip: ChipView = { key: slot.key, label: l, iconLabel: glyphLabel, bg: g, w, h,
            shopPage: slot.placeholder === true ? null : chrome.topBar.shopRoute.page };
        const btn = node.addComponent(Button);
        btn.transition = Button.Transition.NONE;
        btn.interactable = !readOnly;
        node.on(Node.EventType.TOUCH_END, () => {
            // 占位槽不接商城（系统未开），点它不该跳进空页
            if (chip.shopPage === null) return;
            onShopTap?.(chip.shopPage, slot.key);
        });
        /**
         * M1 验证补盲修复（headless 断言 S2.9 暴露）：此前本函数只 return、调用方也只取
         * `staminaChip` 一个引用，`chips` 数组**从未被填充**——于是 refreshHud 里
         * `chips.find(c => c.key === cell.key)` 恒为 undefined，除体力外**所有资源胶囊的
         * 数字永远是空串**（顶栏只剩图标）。这是纯遗漏（字段声明、写入点、读取点都在），
         * 补的是"把建好的胶囊登记进刷新表"，不改任何取数/格式口径。
         */
        chips.push(chip);
        topBarNodes.push(node); baseChromePos.set(node, { x: toX(x, w), y: toY(chrome.topBar.chipY, h) });
        return chip;
    };
    // 体力是顶栏首格（不是 resources 的一员，故先建），随后是资源胶囊、最后两个扩充位
    const staminaSlot = chrome.topBar.resources.find((s) => s.key === STAMINA_SLOT_KEY);
    if (staminaSlot === undefined) {
        throw new Error('FortressHomeView: screenChrome.topBar.resources 缺 ' + STAMINA_SLOT_KEY + ' 槽');
    }
    const staminaChip = buildChip(staminaSlot);
    for (const slot of chrome.topBar.resources) {
        if (slot.key !== STAMINA_SLOT_KEY) buildChip(slot);
    }
    for (const slot of chrome.topBar.reserved) buildChip(slot);

    // 左栏底板（整条也当触摸阻挡：按钮之间的缝隙不漏给下面的区域热点）
    const rail = chrome.leftRail;
    const railBackground = drawRect(chromeLayer, 'chrome_rail_bg', rail.x, rail.y, rail.w, rail.h, COLOR_RAIL_BG);
    blockTouches(railBackground);

    /** 左栏按钮（含翻页行）；翻页时只重建这一层，不动区域节点。 */
    const railLayer = new Node('chrome_rail_items');
    railLayer.layer = Layers.Enum.UI_2D;
    railLayer.addChild(new Node('rail_placeholder')); // 保持非空，destroyAllChildren 语义一致
    chromeLayer.addChild(railLayer);
    let railPage = 0;
    let lastRailLeft = Number.NaN;
    const alignRailToVisibleLeft = (): void => {
        const left = getFortressVisibleBounds(full).left;
        if (left === lastRailLeft) return;
        lastRailLeft = left;
        // Tablet: use the ACTUAL visible left edge, not the 1560-wide art edge.
        const railInset = stageBActive ? 10 : 0;
        railBackground.setPosition(toX(left + railInset, rail.w), toY(rail.y, rail.h));
        railLayer.setPosition(left + railInset - rail.x, 0);
    };
    alignRailToVisibleLeft();

    // Stage B uses three independent coordinate systems: city art, HUD chrome,
    // and overlay panels. Only the city is scaled by the adaptive art plan.
    // Chrome is fitted to the ACTUAL FIXED_HEIGHT viewport, preserving a safe
    // inset and scaling the entire top-bar content uniformly when necessary.
    let homeToastNode: Node | null = null;
    let lastChromeEdgeSignature = '';
    const alignChromeToScreenEdges = (): void => {
        if (!stageBActive) return;
        const visible = getFortressVisibleBounds(full);
        const screenSig = `${visible.left}:${visible.width}`;
        if (screenSig === lastChromeEdgeSignature) return;
        lastChromeEdgeSignature = screenSig;
        const screenCenterX = (visible.left + visible.right) / 2 - cx;

        // Top HUD: its original 1196-wide layout cannot fit in the 960-1036
        // logical-pixel tablet viewport without a uniform scale.
        const topInsetX = 12;
        const topScale = Math.min(1, Math.max(0.1,
            (visible.width - topInsetX - topInsetX) / chrome.topBar.w));
        const topCenterX = toX(chrome.topBar.x, chrome.topBar.w);
        const topAnchorY = cy - (chrome.topBar.y - full.y);
        const topInsetY = 4;
        for (const node of topBarNodes) {
            const base = baseChromePos.get(node);
            if (!base) continue;
            node.setScale(topScale, topScale, 1);
            node.setPosition(screenCenterX + (base.x - topCenterX) * topScale,
                topAnchorY - topInsetY + (base.y - topAnchorY) * topScale);
        }

        // Dock: fit its full width, keep its lowest visible text band inside
        // the screen (the old +24 offset put the text 2px beyond the edge).
        const dockSpanW = dockSpanRight - dockSpanLeft;
        const dockInsetX = 16;
        const dockScale = Math.min(1, Math.max(0.1,
            (visible.width - dockInsetX - dockInsetX) / dockSpanW));
        const dockCenterX = toX(dockSpanLeft, dockSpanW);
        const dockBottomInset = 12;
        const maxDockBottomY = Math.max(dock.hitY + dock.hitH, textBandBottomY);
        const dockCenterY = cy - (full.h - dockBottomInset
            - (maxDockBottomY - parentCenterY) * dockScale);
        for (const node of dockNodes) {
            const base = baseChromePos.get(node);
            if (!base) continue;
            node.setScale(dockScale, dockScale, 1);
            node.setPosition(screenCenterX + (base.x - dockCenterX) * dockScale, dockCenterY);
        }
        if (homeToastNode !== null) {
            const dockTopY = full.h - dockBottomInset
                - (maxDockBottomY - dock.hitY) * dockScale;
            const toastCenterY = dockTopY - bi.iconH * dockScale / 2;
            homeToastNode.setScale(dockScale, dockScale, 1);
            homeToastNode.setPosition(screenCenterX, cy - toastCenterY);
        }
    };
    alignChromeToScreenEdges();

    /** 翻页行：只有当 railPageCount > 1 时才出现（用户要求「过多则加上下翻页」）。 */
    const renderRail = (): void => {
        railLayer.destroyAllChildren();
        const model = projection.hudModel(currentNowMs);
        const pageCount = model.railPageCount;
        railPage = Math.max(0, Math.min(railPage, pageCount - 1));
        const start = railPage * model.railVisible;
        const pageItems: RailItemView[] = model.rail.slice(start, start + model.railVisible);
        pageItems.forEach((item, i) => {
            const y = rail.y + i * (rail.buttonH + rail.gap);
            const node = drawRect(railLayer, `chrome_rail_${item.key}`, rail.x, y,
                rail.w, rail.buttonH, COLOR_RAIL_BTN);
            const textNode = makeLabel(rail.w, rail.buttonH, item.label);
            node.addChild(textNode);
            const btn = node.addComponent(Button);
            btn.transition = Button.Transition.NONE;
            btn.interactable = !readOnly;
            node.on(Node.EventType.TOUCH_END, () => { onChromeTap?.(item.key); });
            // badge 本期恒 0（活动/邮件未接业务），红点画法留到 M4
        });
        if (pageCount <= 1) return;
        // 翻页行贴左栏底部：上翻 / 下翻各占一半宽
        const pagerY = rail.y + rail.h - rail.pagerH;
        const half = rail.w / 2;
        const makePager = (name: string, x: number, text: string, delta: number, enabled: boolean): void => {
            const node = drawRect(railLayer, name, x, pagerY, half, rail.pagerH,
                enabled ? COLOR_RAIL_BTN : COLOR_HUD_SLOT_EMPTY);
            const lab = makeLabel(half, rail.pagerH, text);
            if (!enabled) {
                const l = lab.getComponent(Label);
                if (l !== null) l.color = COLOR_TEXT_DIM;
            }
            node.addChild(lab);
            const btn = node.addComponent(Button);
            btn.transition = Button.Transition.NONE;
            btn.interactable = !readOnly && enabled;
            node.on(Node.EventType.TOUCH_END, () => {
                railPage += delta;
                renderRail();
            });
        };
        makePager('chrome_rail_page_up', rail.x, RAIL_PAGE_UP, -1, railPage > 0);
        makePager('chrome_rail_page_down', rail.x + half, RAIL_PAGE_DOWN, 1, railPage < pageCount - 1);
    };

    /** 顶栏文本刷新：体力按 now 现算，资源直接取 model（数字与上限都不在这里拼公式）。 */
    const refreshHud = (): void => {
        const model = projection.hudModel(currentNowMs);
        levelLabel.string = String(model.level);
        staminaChip.label.string = `${model.stamina.current}${CAP_SEPARATOR}${model.stamina.cap}`;
        const cells: HudCell[] = model.cells.concat(model.reserved);
        for (const cell of cells) {
            /**
             * M1 验证补盲修复（headless 断言 S2.8 暴露）：体力格的值来自 `model.stamina`
             * （第 662 行已写好 `当前/上限`），但它同时也出现在 `model.cells` 里
             * （`screenChrome.topBar.resources[0]` 就是 stamina，门禁 [5] 锁着这条顺序）。
             * 而体力不是 `snapshot.resources` 的一员 → `hudValue` 恒 null → 通用分支把它当
             * **占位槽**刷成「—」，正好把上一行写好的体力值覆盖掉（玩家看不到体力）。
             * 修法：体力格由专用分支独占，通用循环跳过它（不改 cells 口径，也不动 [5] 的断言）。
             */
            if (cell.key === STAMINA_SLOT_KEY) continue;
            const chip = chips.find((c) => c.key === cell.key);
            if (chip === undefined) {
                // 不静默跳过（QA R3-03-a）：本轮两个缺陷的形态都是「登记缺失 → 无声空串」，
                // 静默 continue 会让同型问题再次以"顶栏数字不显示"的方式出现在真机上。
                console.warn('[fortress] 顶栏胶囊未登记，已跳过刷新: ' + cell.key);
                continue;
            }
            if (cell.placeholder || cell.value === null) {
                chip.label.string = HUD_PLACEHOLDER_TEXT;
                chip.label.color = COLOR_TEXT_DIM;
                chip.iconLabel.color = COLOR_TEXT_DIM;
                chip.bg.fillColor = COLOR_HUD_SLOT_EMPTY;
                chip.bg.rect(-chip.w / 2, -chip.h / 2, chip.w, chip.h);
                chip.bg.fill();
                continue;
            }
            chip.label.string = cell.cap === null
                ? `${cell.value}`
                : `${cell.value}${CAP_SEPARATOR}${cell.cap}`;
            chip.label.color = cell.atCap ? COLOR_AT_CAP : COLOR_TEXT;
        }
    };

    /** 全量刷新：L1 配色 / L1 文案 / L2 指示件 / dock 忙碌比。只改内容，不动节点结构。 */
    const refresh = (): void => {
        for (const rv of regionViews) {
            // L1 输入与列表行态同源（契约 regionL1Input 是唯一构造者）
            const l1 = projection.resolveRegionL1(projection.regionL1Input(rv.def.id));
            const isLocked = l1 === LOCKED;
            if (rv.lastLocked !== isLocked) {
                rv.bg.fillColor = isLocked ? COLOR_LOCKED : COLOR_REGION;
                rv.bg.rect(-rv.def.hit.w / 2, -rv.def.hit.h / 2, rv.def.hit.w, rv.def.hit.h);
                rv.bg.fill();
                rv.label.string = regionDisplayName(rv.def);
                rv.lastLocked = isLocked;
            }
            renderIndicators(rv);
        }
        renderDockBusy();
        refreshHud();
        renderRail();
    };

    refresh(); // 首帧按构造快照画一次

    // decorations[]：构建纯色回退占位；ArtRuntime 贴图加载成功后清除，不绑事件、不建命中区
    for (const deco of hotspots.decorations) {
        const n = new Node(`deco_${deco.id}`);
        n.layer = Layers.Enum.UI_2D;
        const ut = n.addComponent(UITransform);
        ut.setContentSize(deco.visual.w, deco.visual.h);
        n.setPosition(toX(deco.visual.x, deco.visual.w), toY(deco.visual.y, deco.visual.h));
        const g = n.addComponent(Graphics);
        g.fillColor = COLOR_DECO;
        g.rect(-deco.visual.w / 2, -deco.visual.h / 2, deco.visual.w, deco.visual.h);
        g.fill();
        // 刻意不 addComponent(Button)、不 node.on：结构性排除「盲戳空地」类 bug
        root.addChild(n);
    }

    // ── toast（dock 之上、底部居中，逐帧淡出；列表页/详情页未打开时的反馈落点）──────
    // 几何全部从 JSON 现算：宽 = dock 五入口的横向跨度，高 = buttonInner.iconH
    // （文字带 labelH 塞不下一行可读文字，图标带是本链唯一"够一行"的现成高度）。
    if (!Number.isFinite(dockSpanLeft) || !Number.isFinite(dockSpanRight)) {
        throw new Error('FortressHomeView: dockHitAreas.entries 为空，无法推导 toast 几何');
    }
    const toastW = dockSpanRight - dockSpanLeft;
    const toastH = bi.iconH;
    const toastNode = new Node('home_toast');
    homeToastNode = toastNode;
    toastNode.layer = Layers.Enum.UI_2D;
    toastNode.addComponent(UITransform).setContentSize(toastW, toastH);
    // 贴 dock 上沿：设计坐标里 dock.hitY 是命中区上沿，整条 toast 落在它上面
    toastNode.setPosition(toX(dockSpanLeft, toastW), toY(dock.hitY - toastH, toastH));
    const toastOpacity = toastNode.addComponent(UIOpacity);
    toastOpacity.opacity = OPACITY_FULL;
    const toastBgNode = new Node('bg');
    toastBgNode.layer = Layers.Enum.UI_2D;
    toastBgNode.addComponent(UITransform).setContentSize(toastW, toastH);
    const toastBg = toastBgNode.addComponent(Graphics);
    toastBg.fillColor = COLOR_TOAST_BG;
    toastBg.rect(-toastW / 2, -toastH / 2, toastW, toastH);
    toastBg.fill();
    toastNode.addChild(toastBgNode);
    const toastLabelNode = makeLabel(toastW, toastH, '');
    toastNode.addChild(toastLabelNode);
    const toastLabel = toastLabelNode.getComponent(Label);
    if (toastLabel === null) {
        throw new Error('FortressHomeView: toast label component missing');
    }
    toastNode.active = false;     // 无消息时整条不画（不用空串占位冒充一条消息）
    // 最后加入 root = 渲染最上层（区域热点/装饰物之后建，故不会被它们盖住）
    root.addChild(toastNode);
    // The toast is created after the chrome nodes; give it the same dock fit.
    lastChromeEdgeSignature = '';
    alignChromeToScreenEdges();
    let toastMs = 0;

    /** 单行 toast：新覆盖旧（同时最多 1 条），计时归零重播。 */
    const showToast = (text: string): void => {
        toastLabel.string = text;
        toastMs = 0;
        toastOpacity.opacity = OPACITY_FULL;
        toastNode.active = true;
    };

    /** toast 逐帧推进：停留 → 末段淡出 → 隐藏（UIOpacity 插值，禁 tween）。 */
    const advanceToast = (dt: number): void => {
        if (!toastNode.active) return;
        toastMs += dt * MS_PER_SEC;
        if (toastMs >= TOAST_HOLD_MS) {
            toastNode.active = false;
            toastMs = 0;
            return;
        }
        const fadeStart = TOAST_HOLD_MS - TOAST_FADE_MS;
        if (toastMs > fadeStart) {
            toastOpacity.opacity = OPACITY_FULL * (1 - (toastMs - fadeStart) / TOAST_FADE_MS);
        }
    };

    /**
     * dock「队列」入口的「待发 N」（离线期入队命令数）。
     * 0 → 回到基准显示名（不是显示「+0」：0 是个假事实，玩家会以为有东西没发出去）。
     */
    const setPendingCount = (count: number): void => {
        if (queueDockLabel === null) return;
        const n = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
        queueDockLabel.string = n > 0 ? `${queueDockBaseText}${PENDING_PREFIX}${n}` : queueDockBaseText;
    };

    return {
        root,
        tick(dt: number, nowMsNow: number): void {
            // 逐帧只推进 HUD 计时与 toast；区域/L2 由 setSnapshot 驱动（R-03：View 不本地改状态）
            currentNowMs = nowMsNow;
            alignRailToVisibleLeft();
            alignChromeToScreenEdges();
            // toast 必须在 HUD 节流早退**之前**推进：否则淡出会卡在 1 Hz，肉眼就是硬切
            advanceToast(dt);
            hudAccumSec += dt;
            if (hudAccumSec < HUD_REFRESH_INTERVAL_SEC) return;
            hudAccumSec = 0;
            // S5.A（M2 前置 2）：**纯时间流逝**也要重算投影。
            // 之前只在 setSnapshot 里构造投影，`serverNow` 就冻在"上一次收到快照"的时刻——
            // 于是「离线一小时回来、还没收到任何回执」的窗口里，`idleClaimable`
            // （serverNow > lastSettledAt）永远为假，「待收」不会自己亮，玩家以为没产出。
            // 重算很便宜（纯函数派生），重画才是贵的：所以按签名比对，只有真变了才重建节点。
            projection = createFortressProjection(currentSnapshot, content, hotspots, currentNowMs);
            refreshHud();
            for (const rv of regionViews) {
                if (rv.lastL2Sig !== l2SigOf(rv.def.id)) renderIndicators(rv);
            }
        },
        destroy(): void {
            root.destroyAllChildren();
            root.destroy();
        },
        get projection(): FortressProjection {
            return projection;
        },
        setSnapshot(next: FortressSnapshot, nextNowMs: number): void {
            // 投影整体替换（时钟取刷新时刻，不能沿用上次的），随后重建全部派生视觉
            currentNowMs = nextNowMs;
            hudAccumSec = HUD_REFRESH_INTERVAL_SEC;
            currentSnapshot = next;
            projection = createFortressProjection(next, content, hotspots, nextNowMs);
            refresh();
        },
        showToast,
        setPendingCount,
    };
}
