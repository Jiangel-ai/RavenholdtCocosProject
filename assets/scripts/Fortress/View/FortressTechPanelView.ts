/**
 * M2-2B · 科技面板（01 §4 / 04 §2.2 / 05 §K.2 同一套面板骨架）
 *
 * 一句话职责：把 `TechPanelModel`（投影产出的唯一视图模型）画成一块可翻页、可操作的面板。
 * **本文件不含任何业务判定**：四态、行文案（含 LOCKED 原因）、页码、研位占用全部由投影算好，
 * View 只做三件事——摆位置、写 string、把点击转成意图（R-03：View 不本地改状态）。
 *
 * 几何纪律（零新增美术、零新 JSON 键）：
 *   - 面板 w/h/slideMs/easing 复用 `hotspots.regionListPage.panel`：科技面板与区域列表/详情
 *     是**同一槽位的替换式导航**（§K.4b「替换不叠加」），复用同一份尺寸就不会出现
 *     "三块面板各说各话"的宽高。行高/顶部带/底部带/内边距同理。
 *   - 行数上限**不写死**：`model.pageSize` 由投影从 `floor(listH / rowH)` 现算（当前 = 6）。
 *   - 关闭键尺寸 = `headerH` 见方（与详情面板同一条推导：顶部带高度见方）。
 *
 * 关于"每行只有一段文字"：
 *   `TechNodeView.text` 已经是 `名称 · 阶 · 状态[ · 原因] · 消耗 · 时长 · 效果` 的整句，
 *   本面板按单行 SHRINK 渲染（字会缩，不会溢出）。两行排版（把效果拆到第二行）等美术给稿后
 *   再改——2B 的功能判据是"四态与命令通路可验"，不是字号。
 *
 * 不用 tween（shim 未声明）：滑入/滑出与 toast 淡出全部由调用方每帧 tick(dt) 推进；
 * 曲线解析与列表页**共用同一份** `resolveEasing`（同一个 JSON 键、同一条 fail-fast 纪律）。
 */
import {
    Button, Color, Graphics, Label, Layers, Node, UIOpacity, UITransform,
} from 'cc';
import type { HotspotsDocument, TechPanelModel, TechRowState, TechNodeView } from '../FortressContracts';
import { resolveEasing } from './FortressRegionListView';
import { getFortressVisibleBounds } from './FortressViewport';

const COLOR_PANEL = new Color(26, 31, 37, 255);
const COLOR_HEADER = new Color(40, 48, 58, 255);
const COLOR_TEXT = new Color(232, 226, 212, 255);
const COLOR_TEXT_DIM = new Color(150, 158, 168, 255);
const COLOR_BTN = new Color(86, 112, 98, 255);
const COLOR_BTN_DISABLED = new Color(70, 74, 78, 255);
const COLOR_TOAST_BG = new Color(18, 22, 26, 255);

/**
 * 四态行底色：**颜色只表达状态，不表达可用性**。
 * 与列表页刻意不同（那里 LOCKED 灰显 + 其余同色），因为科技面板的四态是"进度条"式的
 * 信息：已研/在研/可研/未解锁必须一眼分清，而列表页的行态本来就由排序与文案承担。
 */
const COLOR_ROW_OF_STATE: Readonly<Record<TechRowState, Color>> = {
    DONE: new Color(52, 68, 58, 255),
    RESEARCHING: new Color(74, 62, 40, 255),
    AVAILABLE: new Color(40, 50, 60, 255),
    LOCKED: new Color(48, 48, 48, 255),
};

/** 关闭键文案（顶部带右上；本期文字占位，图集接入后换 `ui_btn_close`）。 */
const CLOSE_TEXT = '返回';
/** 翻页键文案与页码分隔符（页码 `1/7` 与投影标题里的 `研位 1/2` 同一写法）。 */
const PAGE_PREV_TEXT = '‹';
const PAGE_NEXT_TEXT = '›';
const PAGE_SEP = '/';
/** 行内动作按钮文案（与投影给的 action 一一对应；`none` 时按钮整体隐藏，不做禁用假按钮）。 */
const ACTION_TEXT: Readonly<Record<TechNodeView['action'], string>> = {
    research: '研发',
    cancel: '取消',
    none: '',
};
/** toast 停留/淡出时长与列表页/详情同口径（05 §D.4 的反馈落点）。 */
const MS_PER_SEC = 1000;
const TOAST_HOLD_MS = 2000;
const TOAST_FADE_MS = 500;
const OPACITY_FULL = 255;
/** 文本行高 = 可用高 / 行数（再交给 Label 的 SHRINK 兜底，不写死字号）。 */
const TEXT_SIZE_RATIO = 1;
/**
 * `Label.HorizontalAlign.LEFT` 的取值：v11 的 cc 类型桩只声明了 CENTER（桩在"原仓库零写入"
 * 范围内不许改），故与 FortressHomeView / 详情面板同一处收窄断言取枚举成员。
 */
const LABEL_ALIGN_LEFT = (Label.HorizontalAlign as unknown as { LEFT: number }).LEFT;

/** 面板入参：全部是"把点击变成意图"，不含任何业务计算。 */
export interface TechPanelViewOptions {
    /** 行内「研发」→ 研发命令（techId）。 */
    onResearch(techId: string): void;
    /** 行内「取消」→ 取消命令（queueId）。 */
    onCancel(queueId: number): void;
    /**
     * 翻页（±1）。页码属于**渲染**状态，所以由调用方持有、投影只保证"给定页码拿那一页"；
     * View 不自己存页码，避免"View 里的页码"与"模型里的页码"各说各话。
     */
    onPage(delta: number): void;
}

export interface FortressTechPanelViewHandle {
    root: Node;
    /** 每帧推进滑入/滑出与 toast 淡出；由 FortressModule.tick 驱动。 */
    tick(dt: number): void;
    /** 就地更新模型（标题 + 行 + 页码 + 按钮态）；不重播滑入动画、不重建面板。 */
    setModel(model: TechPanelModel): void;
    /** 单行 toast（同时最多 1 条）。 */
    showToast(text: string): void;
    /** 开始反向滑出（滑入中途调用也允许：从当前位置继续）。 */
    beginSlideOut(): void;
    /** 反向滑出是否已完成（完成后调用方可销毁节点树）。 */
    isSlideOutDone(): boolean;
    destroy(): void;
}

/** 纯色矩形（不加载 spriteFrame / 图集）。 */
function makeQuad(parent: Node, name: string, w: number, h: number, color: Color,
    x: number, y: number): Node {
    const n = new Node(name);
    n.layer = Layers.Enum.UI_2D;
    n.addComponent(UITransform).setContentSize(w, h);
    const g = n.addComponent(Graphics);
    g.fillColor = color;
    g.rect(-w / 2, -h / 2, w, h);
    g.fill();
    n.setPosition(x, y);
    parent.addChild(n);
    return n;
}

/** 单行 Label（含文字一律 SHRINK：Label 的反向自适应会撑开父容器，05 §D.4 硬规则一）。 */
function makeLabelNode(parent: Node, name: string, w: number, h: number, color: Color): Label {
    const n = new Node(name);
    n.layer = Layers.Enum.UI_2D;
    n.addComponent(UITransform).setContentSize(w, h);
    const l = n.addComponent(Label);
    l.overflow = Label.Overflow.SHRINK;
    l.horizontalAlign = Label.HorizontalAlign.CENTER;
    l.verticalAlign = Label.VerticalAlign.CENTER;
    l.color = color;
    parent.addChild(n);
    return l;
}

/** 按钮句柄：底色单独持有，重涂时先把旧路径清掉再画（否则多次 fill 会叠出旧尺寸的底框）。 */
interface BtnView {
    node: Node;
    bg: Graphics;
    label: Label;
    w: number;
    h: number;
}

function makeBtn(parent: Node, name: string, w: number, h: number): BtnView {
    const node = new Node(name);
    node.layer = Layers.Enum.UI_2D;
    node.addComponent(UITransform).setContentSize(w, h);
    node.addComponent(Button).transition = Button.Transition.NONE;
    const bgNode = new Node('bg');
    bgNode.layer = Layers.Enum.UI_2D;
    bgNode.addComponent(UITransform).setContentSize(w, h);
    const bg = bgNode.addComponent(Graphics);
    bg.fillColor = COLOR_BTN_DISABLED;
    bg.rect(-w / 2, -h / 2, w, h);
    bg.fill();
    node.addChild(bgNode);
    const label = makeLabelNode(node, 'label', w, h, COLOR_TEXT_DIM);
    parent.addChild(node);
    return { node, bg, label, w, h };
}

/** 按钮重涂：文案 + 可用态（禁用只改观感，节点始终在，但调用方会把 `none` 的按钮隐藏）。 */
function paintBtn(b: BtnView, text: string, enabled: boolean, color: Color): void {
    b.label.string = text;
    b.label.color = enabled ? COLOR_TEXT : COLOR_TEXT_DIM;
    // 重涂纪律与详情面板同一份（`paintBtn`）：改 fillColor 后必须重画路径才生效；
    // cc 的 Graphics 没有 reset 语义可依赖（v11 桩未声明 clear），故按同尺寸重画，
    // 叠出的旧路径与新路径完全重合 —— 视觉等价，代价只是几条三角形。
    b.bg.fillColor = enabled ? color : COLOR_BTN_DISABLED;
    b.bg.rect(-b.w / 2, -b.h / 2, b.w, b.h);
    b.bg.fill();
    const btn = b.node.getComponent(Button);
    if (btn !== null) btn.interactable = enabled;
}

/** 取节点的 Graphics（缺失即数据装配错误，fail-fast 而不是静默 `null!`）。 */
function graphicsOf(node: Node): Graphics {
    const g = node.getComponent(Graphics);
    if (g === null) {
        throw new Error(`FortressTechPanelView: 节点 ${node.name} 缺少 Graphics`);
    }
    return g;
}

/** 每行的节点组（对象池：按 model.pageSize 建一次，翻页只换数据，不重建节点）。 */
interface RowNode {
    node: Node;
    bg: Graphics;
    bgNode: Node;
    text: Label;
    action: BtnView;
    /** 当前绑定的行数据（setModel 就地替换；按钮回调读它拿 id/queueId）。 */
    row: TechNodeView | null;
}

/**
 * 创建科技面板。`model` 由投影 `techPanel(page, now)` 产出；页码变化由调用方重新投影
 * 后再 `setModel`，本文件不自行加减页码。
 */
export function createFortressTechPanelView(
    hotspots: HotspotsDocument,
    model: TechPanelModel,
    options: TechPanelViewOptions,
    onBack: () => void,
): FortressTechPanelViewHandle {
    const page = hotspots.regionListPage;
    const panel = page.panel;
    const pad = page.padY;
    const easingToProgress = resolveEasing(panel.easing);

    // 设计坐标(左上原点) → Cocos 中心原点；cx/cy 由 fullCanvas 推导（与列表/详情同一算式）
    const full = hotspots.meta.frames.fullCanvas;
    const cx = full.x + full.w / 2;
    const cy = full.y + full.h / 2;
    const toX = (x: number, w: number): number => x + w / 2 - cx;
    const toY = (y: number, h: number): number => cy - (y + h / 2);

    const root = new Node('TechPanel');
    root.layer = Layers.Enum.UI_2D;
    root.addComponent(UITransform).setContentSize(panel.w, panel.h);
    // 底板：吞掉面板区域的点击，避免点到面板空白处穿透到下层区域热点（与详情同一纪律）
    const panelBg = makeQuad(root, 'tech_panel_bg', panel.w, panel.h, COLOR_PANEL, 0, 0);
    panelBg.addComponent(Button).transition = Button.Transition.NONE;
    panelBg.on(Node.EventType.TOUCH_END, () => { /* 命中归面板，无动作 */ });

    // ── 顶部带：标题（`科技 3/41 · 研位 1/2 · 图书馆 Lv10`）+ 右上关闭键 ────────────
    const headerH = page.headerH;
    makeQuad(root, 'tech_header', panel.w, headerH, COLOR_HEADER, 0, panel.h / 2 - headerH / 2);
    const closeSide = headerH;
    const titleW = panel.w - pad * 2 - closeSide - pad;
    const title = makeLabelNode(root, 'tech_title', titleW, headerH, COLOR_TEXT);
    title.node.setPosition(-panel.w / 2 + pad + titleW / 2, panel.h / 2 - headerH / 2);
    title.horizontalAlign = LABEL_ALIGN_LEFT;
    const closeNode = new Node('tech_close');
    closeNode.layer = Layers.Enum.UI_2D;
    closeNode.addComponent(UITransform).setContentSize(closeSide, closeSide);
    closeNode.setPosition(panel.w / 2 - closeSide / 2, panel.h / 2 - closeSide / 2);
    closeNode.addComponent(Button).transition = Button.Transition.NONE;
    makeQuad(closeNode, 'bg', closeSide, closeSide, COLOR_HEADER, 0, 0);
    const closeLabel = makeLabelNode(closeNode, 'label', closeSide, closeSide, COLOR_TEXT);
    closeLabel.string = CLOSE_TEXT;
    closeNode.on(Node.EventType.TOUCH_END, () => { onBack(); });
    root.addChild(closeNode);

    // ── 行区几何：行高/顶部带/内边距全部读 JSON；行数上限 = 模型给的 pageSize ──────────
    const rowH = page.rowH;
    const listTop = panel.h / 2 - headerH - pad;
    // 行内留白 = 行高 − 图标显示边长（与列表页同一条推导），动作按钮高 = 行高 − 留白/2
    const rowGap = rowH - hotspots.artworkAtlas.grid.display;
    const btnH = rowH - rowGap / 2;
    /** 动作按钮宽：行高的 2 倍（≈112），够放两个汉字且不挤压文案。 */
    const btnW = rowH * 2;
    const textW = panel.w - pad * 2 - btnW - pad;

    const pool: RowNode[] = [];
    for (let i = 0; i < model.pageSize; i++) {
        const node = new Node('tech_row');
        node.layer = Layers.Enum.UI_2D;
        node.addComponent(UITransform).setContentSize(panel.w - pad * 2, rowH);
        const rowBgNode = makeQuad(node, 'bg', panel.w - pad * 2, rowH, COLOR_ROW_OF_STATE.LOCKED, 0, 0);
        const rowBg = graphicsOf(rowBgNode);
        const text = makeLabelNode(node, 'tech_text', textW, rowH, COLOR_TEXT);
        text.horizontalAlign = LABEL_ALIGN_LEFT;
        text.node.setPosition(-(panel.w - pad * 2) / 2 + textW / 2, 0);
        const action = makeBtn(node, 'tech_action', btnW, btnH);
        action.node.setPosition((panel.w - pad * 2) / 2 - btnW / 2, 0);
        // 行位置在 setModel 里逐行累计（不在这里算，避免"池序 ≠ 数据序"时错位）
        node.active = false;
        root.addChild(node);
        pool.push({ node, bg: rowBg, bgNode: rowBgNode, text, action, row: null });
    }

    // ── 底栏：翻页（‹ 页码 ›）。页码属于渲染状态，点击只发 ±1 意图 ────────────────────
    const footerH = page.footerH;
    const footerW = panel.w - pad * 2;
    const pagerBtnW = btnW;
    const pagerNode = new Node('tech_pager');
    pagerNode.layer = Layers.Enum.UI_2D;
    pagerNode.addComponent(UITransform).setContentSize(footerW, footerH - pad);
    pagerNode.setPosition(0, -panel.h / 2 + footerH / 2);
    root.addChild(pagerNode);
    const prevBtn = makeBtn(pagerNode, 'tech_prev', pagerBtnW, footerH - pad);
    prevBtn.label.string = PAGE_PREV_TEXT;
    prevBtn.node.setPosition(-footerW / 2 + pagerBtnW / 2, 0);
    const nextBtn = makeBtn(pagerNode, 'tech_next', pagerBtnW, footerH - pad);
    nextBtn.label.string = PAGE_NEXT_TEXT;
    nextBtn.node.setPosition(footerW / 2 - pagerBtnW / 2, 0);
    const pageLabel = makeLabelNode(pagerNode, 'tech_page', footerW - pagerBtnW * 2, footerH - pad,
        COLOR_TEXT);
    prevBtn.node.on(Node.EventType.TOUCH_END, () => { options.onPage(-1); });
    nextBtn.node.on(Node.EventType.TOUCH_END, () => { options.onPage(1); });

    // ── toast：面板之上（面板已盖住主城，toast 落在底栏上方）───────────────────────
    const toastW = footerW;
    const toastH = hotspots.artworkAtlas.grid.display;
    const toastNode = new Node('tech_toast');
    toastNode.layer = Layers.Enum.UI_2D;
    toastNode.addComponent(UITransform).setContentSize(toastW, toastH);
    toastNode.setPosition(0, -panel.h / 2 + footerH + toastH / 2);
    const toastOpacity = toastNode.addComponent(UIOpacity);
    toastOpacity.opacity = OPACITY_FULL;
    makeQuad(toastNode, 'bg', toastW, toastH, COLOR_TOAST_BG, 0, 0);
    const toastLabel = makeLabelNode(toastNode, 'label', toastW, toastH, COLOR_TEXT);
    toastNode.active = false;
    root.addChild(toastNode);
    let toastMs = 0;

    /** 模型 → 界面（唯一渲染出口）。 */
    const render = (m: TechPanelModel): void => {
        title.string = m.title;
        pageLabel.string = `${m.page + 1}${PAGE_SEP}${m.pageCount}`;
        // 翻页键在边界置灰（不是隐藏：隐藏会让底栏"少一截"，玩家以为界面坏了）
        paintBtn(prevBtn, PAGE_PREV_TEXT, m.page > 0, COLOR_BTN);
        paintBtn(nextBtn, PAGE_NEXT_TEXT, m.page < m.pageCount - 1, COLOR_BTN);

        for (let i = 0; i < pool.length; i++) {
            const rn = pool[i];
            const row = m.rows[i];
            if (row === undefined) {
                rn.node.active = false;
                rn.row = null;
                continue;
            }
            rn.row = row;
            rn.node.active = true;
            rn.node.setPosition(0, listTop - i * rowH - rowH / 2);
            rn.bg.fillColor = COLOR_ROW_OF_STATE[row.state];
            rn.bg.rect(-(panel.w - pad * 2) / 2, -rowH / 2, panel.w - pad * 2, rowH);
            rn.bg.fill();
            rn.text.string = row.text;
            rn.text.color = row.state === 'LOCKED' ? COLOR_TEXT_DIM : COLOR_TEXT;
            const shown = row.action !== 'none';
            rn.action.node.active = shown;
            if (shown) paintBtn(rn.action, ACTION_TEXT[row.action], true, COLOR_BTN);
        }
    };

    // 行内按钮：读"当前绑定的 row"而不是闭包里的 model（翻页后 model 已换，闭包会过期）
    for (const rn of pool) {
        rn.action.node.on(Node.EventType.TOUCH_END, () => {
            const row = rn.row;
            if (row === null) return;
            if (row.action === 'research') {
                options.onResearch(row.id);
            } else if (row.action === 'cancel' && row.queueId !== null) {
                options.onCancel(row.queueId);
            }
        });
    }

    render(model);

    // ── 滑入/滑出（逐帧插值，禁 tween；曲线与列表页同源）──────────────────────────
    const slideMs = panel.slideMs;
    const panelY = (full.h - panel.h) / 2;   // 垂直居中，由 fullCanvas 现算
    let phase: 'IN' | 'IDLE' | 'OUT' | 'DONE' = 'IN';
    let tMs = 0;
    let curX = panel.xFrom;
    let outFromX = panel.xFrom;
    const applyX = (): void => {
        root.setPosition(toX(curX + getFortressVisibleBounds(full).rightOffset, panel.w),
            toY(panelY, panel.h));
    };
    applyX();

    return {
        root,
        tick(dt: number): void {
            if (phase === 'IN' || phase === 'OUT') {
                tMs += dt * MS_PER_SEC;
                const t = slideMs <= 0 ? 1 : Math.min(tMs / slideMs, 1);
                const p = easingToProgress(t);
                curX = phase === 'IN'
                    ? panel.xFrom + (panel.xTo - panel.xFrom) * p
                    : outFromX + (panel.xFrom - outFromX) * p;
                if (t >= 1) phase = phase === 'IN' ? 'IDLE' : 'DONE';
            }
            applyX(); // 改分辨率后不需要重建科技面板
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
        },
        setModel(next: TechPanelModel): void {
            render(next);
        },
        showToast(text: string): void {
            toastLabel.string = text;
            toastMs = 0;
            toastOpacity.opacity = OPACITY_FULL;
            toastNode.active = true;
        },
        beginSlideOut(): void {
            if (phase === 'OUT' || phase === 'DONE') return;
            outFromX = curX;
            tMs = 0;
            phase = 'OUT';
        },
        isSlideOutDone(): boolean {
            return phase === 'DONE';
        },
        destroy(): void {
            root.destroyAllChildren();
            root.destroy();
        },
    };
}
