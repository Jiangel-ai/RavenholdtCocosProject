/**
 * S3-B · 区域建筑选择列表页（M1a → M1 闭环，05 §K.7 / 03 §E.3 第 4 条 / S3 派工 §2.4.2）
 *
 * - 面板 / 行高 / 展开高 / 对象池 / 可见行数 / 展开上限 / slideMs 全部从 hotspots.json 读，零硬编码。
 * - rows 已由 FortressProjection.regionRows 按 REGION_ROW_SORT_ORDER 排好序，
 *   View 不再排序、不提供手动排序入口。
 * - returnTo 三值来自契约 RETURN_TO_VALUES；缺失/非法 fail-fast，禁止 `returnTo || 'fortress'` 兜底。
 * - 滑入前数据已就绪（rows 为构造参数），内部无网络/异步/resources.load。
 * - **不用 tween（shim 未声明）**：滑入/滑出、倒计时、toast 淡出全部由调用方每帧调 tick(dt)
 *   推进；easing 从 JSON 读（'linear' 恒等、'ease-out' 三次缓动，其他值 throw）。
 *
 * S3 新增（本文件本轮的全部变化）：
 *   - options 入参 { now, onUpgrade, onCancel, onClaim }：View 只发意图，不算业务、不碰快照。
 *   - setRows(rows)：就地更新行文本/状态/底栏按钮，**不重建面板、不重播滑入动画**。
 *   - 行展开（K.7.3）：点主行展开到 rowHExpanded，同屏最多 maxExpandedRows 行，点新行自动收旧行；
 *     展开区展示 summary / nextLevelPreview / costSummary（View 不拼业务数字），两个按钮见下。
 *   - 底栏 contextual 主按钮三情形：CLAIMABLE → 「全部收取」；否则 UPGRADABLE →
 *     「升级最便宜项」；否则**隐藏**（不给禁用按钮）。顺序依 §K.7.4 排序优先于
 *     §K.7.5 按钮优先级的矛盾裁定（2026-11-08，G4 留痕）。
 *   - 倒计时：BUILDING 行追加 `剩余 {n}s`（≥60s 为 `剩余 {m}m{s}s`），按秒刷新，同秒不改字符串。
 *   - toast：单行 Label，底部居中，2 秒消失（tick 计时 + UIOpacity，禁 tween），同时最多 1 条。
 *
 * 红线（S2 保留，逐条仍生效）：returnTo fail-fast / easing 只认 linear|ease-out 其余 throw /
 * rows > maxRowsPerRegion throw / rows > visibleRowsNoScroll 照渲染 + console.warn /
 * 展开后内容高 > listH throw / LOCKED 行灰显 / 不加载 spriteFrame。
 *
 * ★ R-03：View 绝不本地改状态。倒计时归零只把秒数打到 0，行态由 Module 的 advanceQueue 推进后
 *   经 setRows 回来；View 不自行把 BUILDING 改成 CLAIMABLE，也不在本地发放完成态。
 */
import {
    Button, Color, Label, Node, Sprite, UIOpacity, UITransform,
} from 'cc';
import {
    HotspotsDocument, RegionRow, ReturnTo, RETURN_TO_VALUES, REGION_ROW_SORT_ORDER,
} from '../FortressContracts';
import { getFortressVisibleBounds } from './FortressViewport';
import { child, label, sprite, button, localX } from './FortressStageDNodes';
import { requestBuildingIcon } from './FortressStageDBuildingIcons';

const COLOR_TEXT = new Color(232, 226, 212, 255);
const COLOR_TEXT_LOCKED = new Color(150, 150, 150, 255);
/** 按钮底色（视觉色，非布局几何）。可用 / 禁用靠明度区分。 */
const COLOR_BTN = new Color(86, 112, 98, 255);
const COLOR_BTN_DISABLED = new Color(70, 74, 78, 255);

/** 行状态字面量与排序常量同源（链内解构，不复制字符串字面量）。 */
const [ROW_CLAIMABLE, ROW_UPGRADABLE, ROW_BUILDING, , , ROW_LOCKED] = REGION_ROW_SORT_ORDER;

/** 秒 ↔ 毫秒换算。倒计时与 tick 计时的唯一常量，不散落 1000。 */
const MS_PER_SEC = 1000;
/** 一分钟的秒数：`剩余 {n}s` 与 `{m}m{s}s` 的分界（派工 §2.4.2）。 */
const SEC_PER_MIN = 60;
/** toast 停留时长（派工 §2.4.2：2 秒后消失）。 */
const TOAST_HOLD_MS = 2000;
/** toast 末段淡出时长（渐隐靠 UIOpacity 逐帧改，禁 tween）。 */
const TOAST_FADE_MS = 500;
/** UIOpacity 满值（cc 的不透明度量纲是 0..255）。 */
const OPACITY_FULL = 255;
/** 展开区文本项数：产出摘要 / 下一级预览 / 升级消耗摘要（K.7.3 三项，对应契约三个字段）。 */
const EXPANDED_TEXT_ITEMS = 3;
/** 行内留白等分份数（bandPad = rowGap / 此值）。 */
const ROW_PAD_DIVISOR = 4;
/** 展开区按钮宽 = panel.w / 此值（两枚并排占面板一半，另一半留给文本）。 */
const BTN_WIDTH_DIVISOR = 4;
/** 关闭（返回主城）命中区宽：05 §K.7.1 标题区关闭键为 64×40，但 hotspots.json 没有该键。
 *  S3-EXEMPT: 05 §K.7.1 标题区关闭键宽 64，JSON 无此键（待补 regionListPage.panel.backHit） */

/** 关闭命中区高：同上（05 §K.7.1 的 40）。
 *  S3-EXEMPT: 05 §K.7.1 标题区关闭键高 40，JSON 无此键（待补 regionListPage.panel.backHit） */


/** 展开区文本字号相对单行高的比例（SHRINK 兜底；40px 带里塞三行只有 ~10px，
 *  这是 K.7.3「追加 40px + 三行文本」的几何必然，不是字号选择问题——排版细节待美术给稿）。 */
const TEXT_SIZE_RATIO = 1;

/**
 * 缓动进度→位移比例映射（纯函数）。
 * 曲线定义以负责人 2026-11-08 裁定为准，对应 hotspots.json
 * regionListPage.panel.easing = 'ease-out'：三次 ease-out，p = 1 − (1−t)^3。
 * 'linear' 恒等；**其他任何值 throw（fail-fast 红线不变）**——不许静默忽略
 * 不认识的曲线，设计迁就代码与静默降级都被禁止。
 * S4：`FortressBuildingDetailView` 滑入/滑出复用**同一份**解析（同一个 JSON 键 → 同一条曲线），
 * 故导出；曲线语义只此一处，任何改动都会同时作用于列表页与详情面板。
 */
export function resolveEasing(easing: string): (t: number) => number {
    if (easing === 'linear') return (t: number) => t;
    if (easing === 'ease-out') return (t: number) => 1 - (1 - t) * (1 - t) * (1 - t);
    throw new Error(
        `FortressRegionListView: unsupported easing "${easing}" in hotspots.json ` +
        `regionListPage.panel.easing; supported: "linear", "ease-out"`,
    );
}

/** 列表页入参（S3 新增，避免位置参数继续膨胀；派工 §2.4.2）。 */
export interface RegionListViewOptions {
    /** 时钟注入（Module 单点时钟）；View 只做 completeAt − now 的减法与秒取整。 */
    now(): number;
    onUpgrade(buildingId: string): void;
    onCancel(queueId: number): void;
    onClaim(queueId: number): void;
    /**
     * 展开区「查看详情 ›」→ 建筑详情面板（05 §K.2 / §K.7.3，S4 接线）。
     * 替换式导航：View 只发意图，关列表与开面板都由 Module 决定（含 `returnTo`）。
     */
    onDetail(buildingId: string): void;
}

/** 列表页句柄。setRows / showToast 是 S3 新增（Module 刷新与命令反馈的唯一入口）。 */
export interface FortressRegionListViewHandle {
    root: Node;
    /** 每帧推进滑入/滑出、倒计时、toast 淡出；由 FortressModule.tick 驱动，禁用 tween。 */
    tick(dt: number): void;
    /** 就地更新行文本/状态/底栏按钮；不重建面板、不重播滑入动画。 */
    setRows(rows: RegionRow[]): void;
    /** 单行 toast（新覆盖旧）；同时最多 1 条。 */
    showToast(text: string): void;
    /** 开始反向滑出（从当前位置回到 xFrom）；滑入中途调用也允许。 */
    beginSlideOut(): void;
    /** 反向滑出是否已完成（完成后调用方可销毁本节点树）。 */
    isSlideOutDone(): boolean;
    destroy(): void;
}

/** 行内几何（每个字段的来源键写在注释里；交付报告有逐条对照表）。 */
interface RowLayout {
    /** regionListPage.panel.w */
    panelW: number;
    /** regionListPage.rowH —— 收起态行高 */
    rowH: number;
    /** regionListPage.rowHExpanded —— 展开态行高 */
    rowHExpanded: number;
    /** rowHExpanded − rowH —— 展开追加带高（K.7.3「追加 40 px」） */
    bandH: number;
    /** (rowH − artworkAtlas.grid.display) / ROW_PAD_DIVISOR —— 行内留白四等分作内边距 */
    bandPad: number;
    /** artworkAtlas.grid.display —— 缩略图边长 */
    thumb: number;
    /** 展开区文本可用宽（panel.w − 两枚按钮 − 左右内边距） */
    detailW: number;
    /** 展开区按钮宽（panel.w / BTN_WIDTH_DIVISOR） */
    btnW: number;
}

interface RowNode {
    node: Node;
    /** 主行命中区（只覆盖主行高度；展开带上的按钮是它的兄弟节点，不吃它的点击） */
    hit: Node;
    thumb: Node;
    mainLabel: Label;
    bgNormal: Node;
    bgLocked: Node;
    band: Node;
    detail: Label;
    cancelBtn: Node;
    cancelLabel: Label;
    /** 取消按钮底色（可用 / 置灰两态重涂用；改 fillColor 后必须重画路径才会生效） */
    cancelBg: Sprite;
    cancelEnabled: boolean;
    statusText: Label;
    statusBadge: Sprite;
    detailBtn: Button;
    /** 当前绑定的行数据（setRows 就地替换） */
    row: RegionRow | null;
    /** 上一次渲染出的倒计时秒数；null = 该行当前无倒计时（同秒不重设字符串） */
    lastRemainSec: number | null;
}

/** 倒计时文案：`剩余 {n}s`；n >= SEC_PER_MIN 时 `剩余 {m}m{s}s`。秒数已取整且非负。 */
function formatRemain(sec: number): string {
    const s = Math.max(0, sec);
    if (s < SEC_PER_MIN) return `剩余 ${s}s`;
    const m = Math.floor(s / SEC_PER_MIN);
    return `剩余 ${m}m${s % SEC_PER_MIN}s`;
}

/**
 * 创建区域列表页。
 * returnTo 三值来自契约；缺失或不合法直接抛错（fail-fast），不做任何兜底。
 * onBack：右上「返回主城」命中区的回调；路由归 FortressModule，View 不持业务状态。
 */
export function createFortressRegionListStageD(
    regionId: string,
    hotspots: HotspotsDocument,
    rows: RegionRow[],
    returnTo: ReturnTo,
    options: RegionListViewOptions,
    onBack: () => void,
    panelRoot: Node,
    rowPrefab: object,
    instantiate: (prefab: object) => Node,
): FortressRegionListViewHandle {
    // returnTo fail-fast：三值来自契约 RETURN_TO_VALUES，禁止 `returnTo || 'fortress'` 兜底
    if ((RETURN_TO_VALUES as readonly string[]).indexOf(returnTo as string) === -1) {
        throw new Error(
            `FortressRegionListView: invalid returnTo "${String(returnTo)}"; ` +
            `expected one of ${RETURN_TO_VALUES.join(',')}`,
        );
    }

    const page = hotspots.regionListPage;
    const panel = page.panel;

    // easing 曲线从 JSON 读（未支持的值 fail-fast，见 resolveEasing 注释）
    const easingToProgress = resolveEasing(panel.easing);

    // 展开 maxExpandedRows 行后内容高必须 <= listH，不满足抛错（均从 JSON 读）
    const visible = page.visibleRowsNoScroll;
    const expandedRows = page.maxExpandedRows;
    const contentH = expandedRows > 0
        ? page.rowHExpanded + page.rowH * (visible - expandedRows)
        : page.rowH * visible;
    if (contentH > page.listH) {
        throw new Error(
            `FortressRegionListView: expanded contentH ${contentH} > listH ${page.listH}`,
        );
    }

    // ── 行内几何：每个数都能指回一个 JSON 键（交付报告有逐条对照表）─────────────
    const thumb = hotspots.artworkAtlas.grid.display;              // artworkAtlas.grid.display
    const rowGap = page.rowH - thumb;                              // rowH − grid.display = 行内竖向留白
    const bandH = page.rowHExpanded - page.rowH;                   // rowHExpanded − rowH = 展开追加带
    const bandPad = rowGap / ROW_PAD_DIVISOR;                      // 留白四等分作内边距
    const btnW = panel.w / BTN_WIDTH_DIVISOR;                       // panel.w 四等分
    const detailW = panel.w - btnW - btnW - bandPad - bandPad;      // 面板宽减两枚按钮与左右内边距
    const layout: RowLayout = {
        panelW: panel.w,
        rowH: page.rowH,
        rowHExpanded: page.rowHExpanded,
        bandH,
        bandPad,
        thumb,
        detailW,
        btnW,
    };
    // 展开区单行高：追加带去掉上下内边距后按 EXPANDED_TEXT_ITEMS 等分
    const detailLineH = (bandH - bandPad - bandPad) / EXPANDED_TEXT_ITEMS;

    // D1: the complete panel (background/header/footer/toast) comes from the editable prefab.
    const root = panelRoot;
    root.name = `RegionListView_${regionId}`;
    const rowsRoot = child(root, 'Rows');
    const header = label(root, 'HeaderTitle');
    header.string = hotspots.regions.find(r => r.id === regionId)?.name ?? regionId;

    // 设计坐标 → Cocos 中心原点；cx/cy 由 fullCanvas 推导
    const full = hotspots.meta.frames.fullCanvas;
    const cx = full.x + full.w / 2;
    const cy = full.y + full.h / 2;
    const toX = (x: number, w: number): number => x + w / 2 - cx;
    const toY = (y: number, h: number): number => cy - (y + h / 2);
    const panelY = (full.h - panel.h) / 2; // 垂直居中，从 JSON 算

    // ── 滑入/滑出逐帧插值状态机（不用 tween，shim 未声明）─────────────────────
    // IN: xFrom → xTo（打开）；IDLE: 停在 xTo；OUT: 当前位置 → xFrom（返回主城）；DONE: 可销毁。
    const slideMs = panel.slideMs;
    let phase: 'IN' | 'IDLE' | 'OUT' | 'DONE' = 'IN';
    let tMs = 0;
    let curX = panel.xFrom;
    let outFromX = panel.xFrom;
    const applyX = (): void => {
        const visible = getFortressVisibleBounds(full);
        root.setPosition(toX(curX + visible.rightOffset, panel.w), toY(panelY, panel.h));
    };
    applyX(); // 起始位在 xFrom（滑入起点），逐帧推进

    // firstUnlockLevel 唯一来源：hotspots.json regions[].buildings[]（禁止写死等级）
    const firstUnlockById = new Map<string, number>();
    for (const region of hotspots.regions) {
        for (const b of region.buildings) firstUnlockById.set(b.id, b.firstUnlockLevel);
    }

    // ── 展开状态：按 buildingId 记（行序随状态重排，按索引记会跟着错行）──────────
    const expandedIds: string[] = [];

    // 前向声明（池内回调要用）：实现见下方同名 function 声明
    let relayout: () => void = () => { /* 由下方实现覆盖 */ };

    function toggleExpand(buildingId: string): void {
        const at = expandedIds.indexOf(buildingId);
        if (at >= 0) {
            expandedIds.splice(at, 1);
            relayout();
            return;
        }
        if (page.maxExpandedRows <= 0) return;
        while (expandedIds.length >= page.maxExpandedRows) expandedIds.shift();
        expandedIds.push(buildingId);
        relayout();
    }

    // ── 对象池按 poolSize 建，不按 rows.length 建（切区不重建节点）────────────
    const poolSize = page.poolSize;
    const pool: RowNode[] = [];

    /** Move only the expanded band's Y; keep all editor-authored X coordinates. */
    const positionRow = (rn: RowNode, centerY: number, expanded: boolean): void => {
        const h = expanded ? layout.rowHExpanded : layout.rowH;
        rn.node.getComponent(UITransform)?.setContentSize(layout.panelW, h);
        rn.node.setPosition(0, centerY);
        const dy = (h - layout.rowH) / 2;
        for (const n of [rn.hit, rn.bgNormal, rn.bgLocked, rn.thumb, rn.mainLabel.node,
            child(rn.node, 'StatusBadge')]) n.setPosition(localX(n), dy);
        rn.band.setPosition(localX(rn.band), -h / 2 + layout.bandH / 2);
        rn.band.active = expanded;
    };
    const applyRowTint = (rn: RowNode, locked: boolean): void => {
        rn.bgNormal.active = !locked;
        rn.bgLocked.active = locked;
        rn.mainLabel.color = locked ? COLOR_TEXT_LOCKED : COLOR_TEXT;
        rn.hit.getComponent(Button)!.interactable = rn.row?.hasDetail ?? false;
        rn.detailBtn.interactable = rn.row?.hasDetail ?? false;
    };
    const applyCancelState = (rn: RowNode): void => {
        const row = rn.row;
        const canCancel = row !== null && row.state === ROW_BUILDING
            && row.queueId !== undefined && row.completeAt !== undefined
            && options.now() < row.completeAt;
        if (canCancel === rn.cancelEnabled) return;
        rn.cancelEnabled = canCancel;
        (rn.cancelBg as unknown as { color: Color }).color = canCancel ? COLOR_BTN : COLOR_BTN_DISABLED;
        rn.cancelBtn.getComponent(Button)!.interactable = canCancel;
        rn.cancelLabel.color = canCancel ? COLOR_TEXT : COLOR_TEXT_LOCKED;
    };
    const STATUS: Record<string, { text: string; color: Color }> = {
        CLAIMABLE: { text: '可收取', color: new Color(80, 132, 99, 255) },
        UPGRADABLE: { text: '可升级', color: new Color(84, 113, 143, 255) },
        BUILDING: { text: '施工中', color: new Color(144, 102, 64, 255) },
        NORMAL: { text: '未满足', color: new Color(70, 82, 94, 255) },
        MAXED: { text: '已满级', color: new Color(77, 86, 94, 255) },
        LOCKED: { text: '未解锁', color: new Color(60, 64, 70, 255) },
    };

    for (let i = 0; i < poolSize; i++) {
        const node = instantiate(rowPrefab);
        node.name = `row_${i}`;
        const hit = child(node, 'row_hit'); button(hit);
        const bgNormal = child(node, 'bg'); sprite(bgNormal);
        const bgLocked = child(node, 'bg_locked'); sprite(bgLocked);
        const thumbNode = child(node, 'thumb'); sprite(thumbNode);
        const mainLabel = label(node, 'row_label');
        const band = child(node, 'expand_band');
        const detail = label(band, 'expand_text');
        const detailBtnNode = child(band, 'btn_detail');
        const cancelBtnNode = child(band, 'btn_cancel');
        const rn: RowNode = {
            node, hit, thumb: thumbNode, mainLabel, bgNormal, bgLocked, band, detail,
            cancelBtn: cancelBtnNode, cancelLabel: label(cancelBtnNode, 'Label_btn_cancel'),
            cancelBg: sprite(cancelBtnNode), cancelEnabled: true,
            statusBadge: sprite(child(node, 'StatusBadge')),
            statusText: label(child(node, 'StatusBadge'), 'StatusText'),
            detailBtn: button(detailBtnNode), row: null, lastRemainSec: null,
        };
        hit.on(Node.EventType.TOUCH_END, () => {
            const row = rn.row;
            if (row === null || !row.hasDetail) return;
            toggleExpand(row.buildingId);
        });
        cancelBtnNode.on(Node.EventType.TOUCH_END, () => {
            const row = rn.row;
            if (row === null || row.queueId === undefined || !rn.cancelEnabled) return;
            if (row.state !== ROW_BUILDING) return;
            if (row.completeAt !== undefined && options.now() >= row.completeAt) return;
            options.onCancel(row.queueId);
        });
        detailBtnNode.on(Node.EventType.TOUCH_END, () => {
            const row = rn.row;
            if (row !== null && row.hasDetail) options.onDetail(row.buildingId);
        });
        node.active = false;
        rowsRoot.addChild(node);
        pool.push(rn);
    }

    // ── 右上「返回主城」命中区 ────────────────────────────────────────────────
    // 尺寸取 05 §K.7.1 的 64×40（JSON 无 backHit 键，见文件头 BACK_HIT_W/H 的 S3-EXEMPT 标记）；
    // 位置贴面板右上角内贴——位置是推导，尺寸是规格值，两者不互相冒充。
    const backNode = child(root, 'back_to_fortress'); button(backNode);
    backNode.on(Node.EventType.TOUCH_END, () => { onBack(); });
    const footerNode = child(root, 'footer_action'); button(footerNode);
    const footerLabel = label(footerNode, 'Label_footer_action');
    let footerAction: () => void = () => {};
    footerNode.on(Node.EventType.TOUCH_END, () => { footerAction(); });
    const toastNode = child(root, 'toast');
    const toastOpacity = toastNode.getComponent(UIOpacity);
    if (!toastOpacity) throw new Error('[StageD] list toast UIOpacity missing');
    const toastLabel = label(toastNode, 'ToastText');
    let toastMs = 0;

    const showToast = (text: string): void => {
        // 同时最多 1 条：新覆盖旧（同一条 Label 重设文字 + 重置计时）
        toastLabel.string = text;
        toastMs = 0;
        toastOpacity.opacity = OPACITY_FULL;
        toastNode.active = true;
    };

    // ── 行数据渲染 ─────────────────────────────────────────────────────────────
    let currentRows: RegionRow[] = [];

    /** 行文本（不含倒计时）：建筑名 + Lv + 状态短标签；LOCKED 追加解锁等级。 */
    const baseTextOf = (row: RegionRow): string => {
        let text = `${row.name}  Lv${row.level}/${row.maxLevel}  ${row.state}`;
        if (row.state === ROW_LOCKED) {
            const n = firstUnlockById.get(row.buildingId);
            if (n !== undefined) text += `（要塞 Lv${n} 解锁）`;
        }
        return text;
    };

    /** 展开区三行：产出摘要 / 下一级预览 / 升级消耗摘要（数值全部来自 RegionRow）。 */
    const expandTextOf = (row: RegionRow): string => {
        const lines: string[] = [];
        if (row.summary !== undefined && row.summary !== '') lines.push(`产出：${row.summary}`);
        if (row.nextLevelPreview !== undefined && row.nextLevelPreview !== '') {
            lines.push(`下一级：${row.nextLevelPreview}`);
        }
        if (row.costSummary !== undefined && row.costSummary !== '') {
            lines.push(`消耗：${row.costSummary}`);
        }
        return lines.length > 0 ? lines.join('\n') : '—';
    };

    /** 倒计时秒数：仅 BUILDING 且带 completeAt 的行有值；向上取整（剩 0.2s 显示 1s）。 */
    const remainSecOf = (row: RegionRow): number | null => {
        if (row.state !== ROW_BUILDING || row.completeAt === undefined) return null;
        return Math.ceil((row.completeAt - options.now()) / MS_PER_SEC);
    };

    /** 重设行文本：同秒不重设字符串（派工 §2.4.2 的按秒刷新要求）。 */
    const refreshRowText = (rn: RowNode, force: boolean): void => {
        const row = rn.row;
        if (row === null) return;
        const sec = remainSecOf(row);
        if (!force && sec === rn.lastRemainSec) return;
        rn.lastRemainSec = sec;
        rn.mainLabel.string = sec === null
            ? baseTextOf(row)
            : `${baseTextOf(row)}  ${formatRemain(sec)}`;
        // 到点后「取消」自动置灰（不本地改状态，R-03）
        applyCancelState(rn);
    };

    /** 重排可见行：逐行累计高度（展开行用 rowHExpanded），不改变行序。 */
    relayout = (): void => {
        const listTop = panel.h / 2 - page.headerH - page.padY;
        let cursor = 0;
        for (let i = 0; i < currentRows.length && i < poolSize; i++) {
            const rn = pool[i];
            const expanded = rn.row !== null && expandedIds.indexOf(rn.row.buildingId) >= 0;
            const h = expanded ? layout.rowHExpanded : layout.rowH;
            positionRow(rn, listTop - cursor - h / 2, expanded);
            cursor += h;
        }
    };

    /** 底栏三情形：CLAIMABLE → 全部收取；否则 UPGRADABLE → 升级最便宜项；否则隐藏。 */
    // 依 §K.7.4 排序优先于 §K.7.5 按钮优先级的矛盾裁定，2026-11-08，G4 留痕：
    // 混合区若 UPGRADABLE 优先，玩家点底栏永远「去升级」，待收取收益永久积压。
    const updateFooter = (): void => {
        const claimable = currentRows.filter(
            (r) => r.state === ROW_CLAIMABLE && r.queueId !== undefined,
        );
        if (claimable.length > 0) {
            footerNode.active = true;
            footerLabel.string = '全部收取';
            // 先抓 queueId 再逐个派发：Module 每次成功都会同步刷新并重排本表
            const ids = claimable.map((r) => r.queueId as number);
            footerAction = () => { for (const id of ids) options.onClaim(id); };
            return;
        }
        const upgradable = currentRows.find((r) => r.state === ROW_UPGRADABLE);
        if (upgradable !== undefined) {
            footerNode.active = true;
            footerLabel.string = '升级最便宜项';
            const buildingId = upgradable.buildingId;
            footerAction = () => { options.onUpgrade(buildingId); };
            return;
        }
        // 全 NORMAL / MAXED / 只有 BUILDING：底栏留白，不给禁用按钮
        footerNode.active = false;
        footerAction = () => { /* 已隐藏 */ };
    };

    const setRows = (next: RegionRow[]): void => {
        // 数据契约护栏：单区行数超 maxRowsPerRegion 是落位/内容表数据违规，fail-fast
        if (next.length > page.maxRowsPerRegion) {
            throw new Error(
                `FortressRegionListView: region ${regionId} rows ${next.length} ` +
                `> maxRowsPerRegion ${page.maxRowsPerRegion}`,
            );
        }
        // 超出可见行数：照渲染（面板外）+ 告警，不做静默截断（滚动是 S4 的事）
        if (next.length > page.visibleRowsNoScroll) {
            console.warn(
                `FortressRegionListView: region ${regionId} rows ${next.length} ` +
                `> visibleRowsNoScroll ${page.visibleRowsNoScroll}; ` +
                `overflow rows rendered outside list area (scroll is S4 scope)`,
            );
        }
        currentRows = next;

        // 展开状态跟行走：该建筑已不在本表里就丢弃（K.7.3：展开状态不持久化）
        for (let i = expandedIds.length - 1; i >= 0; i--) {
            if (!next.some((r) => r.buildingId === expandedIds[i])) expandedIds.splice(i, 1);
        }

        const shown = Math.min(next.length, poolSize);
        for (let i = 0; i < shown; i++) {
            const row = next[i];
            const rn = pool[i];
            rn.row = row;
            // v0.7：给复用的缩略图框一个当前建筑键，供美术适配层从 16 枚图标中选图。
            // 不新增任何主城 BuildingHotspot，也不改变行池结构或行事件。
            rn.thumb.name = `thumb_${row.buildingId}`;
            requestBuildingIcon(row.iconIndex, frame => {
                if (!frame || !rn.node.isValid || rn.row?.buildingId !== row.buildingId) return;
                const image = sprite(rn.thumb);
                image.spriteFrame = frame;
                (image as unknown as { color: Color }).color = new Color(255, 255, 255, 255);
            });
            rn.detail.string = expandTextOf(row);
            const status = STATUS[row.state];
            if (!status) throw new Error('[StageD] unknown row state ' + row.state);
            rn.statusText.string = status.text;
            (rn.statusBadge as unknown as { color: Color }).color = status.color;
            applyRowTint(rn, row.state === ROW_LOCKED);
            rn.lastRemainSec = null;   // 行数据换了，倒计时缓存必须失效
            refreshRowText(rn, true);
            rn.node.active = true;
        }
        // 未用池节点常驻空闲（active=false），不销毁、不新建
        for (let i = shown; i < poolSize; i++) {
            pool[i].node.active = false;
            pool[i].row = null;
            pool[i].thumb.name = 'thumb';
        }

        relayout();
        updateFooter();
    };

    // 构造即渲染一次（首帧数据已就绪，滑入不留白屏）
    setRows(rows);

    return {
        root,
        tick(dt: number): void {
            // 1) 滑入/滑出插值
            if (phase === 'IN' || phase === 'OUT') {
                tMs += dt * MS_PER_SEC;
                const t = slideMs <= 0 ? 1 : Math.min(tMs / slideMs, 1);
                const p = easingToProgress(t); // 进度→位移比例（曲线从 JSON 读）
                if (phase === 'IN') {
                    curX = panel.xFrom + (panel.xTo - panel.xFrom) * p;
                } else {
                    curX = outFromX + (panel.xFrom - outFromX) * p;
                }
                if (t >= 1) phase = phase === 'IN' ? 'IDLE' : 'DONE';
            }
            // 即使动画停在 IDLE，窗口尺寸变化时仍按新的右侧可见边界对齐。
            applyX();

            // 2) 倒计时按秒刷新（同秒不重设字符串；到点也不改状态，等 Module 的 advanceQueue）
            for (let i = 0; i < currentRows.length && i < poolSize; i++) {
                refreshRowText(pool[i], false);
            }

            // 3) toast：tick 计时 + 透明度，禁 tween；同时最多 1 条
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
        setRows,
        showToast,
        beginSlideOut(): void {
            if (phase === 'OUT' || phase === 'DONE') return;
            outFromX = curX; // 滑入中途被打断时从当前位置继续滑出，不跳帧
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
