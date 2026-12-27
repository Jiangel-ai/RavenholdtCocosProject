/**
 * S4-B · 建筑详情面板（05 §K.2 / §K.4b / 03 §E.3 第 4 条）
 *
 * 一句话职责：把 `BuildingDetailModel`（投影产出的唯一视图模型）画成一块可操作的面板。
 * **本文件不含任何业务判定**：五态按钮、文案、剩余时间、仓储数值全部由投影算好，
 * View 只做三件事——摆位置、写 string、把点击转成意图（R-03：View 不本地改状态）。
 *
 * 几何纪律（零新增键、零几何字面量）：
 *   - 面板 w/h/slideMs/easing 复用 `hotspots.regionListPage.panel`：详情与列表是**同一槽位的替换式导航**
 *     （§K.4b「替换不叠加」），复用同一份尺寸就不会出现"两套面板宽高各说各话"。
 *     ⚠ 05 §K.2 给的 880×280 底部抽屉几何 **hotspots.json 里没有对应键**（本期无
 *     `buildingDetailPage` 块），故按负责人裁定用 `ui_panel_confirm_9s` 占位 + 复用列表槽位；
 *     真要做底部抽屉，须先补 JSON 键，本文件不写 880/280/340/440 任何一个数。
 *   - 顶部带高 = `headerH`、底部带高 = `footerH`、内边距 = `padY`、缩略图边长 = `artworkAtlas.grid.display`、
 *     行高基准 = `rowH`，全部读 JSON；关闭键 64 = `headerH`（§K.2「右上 64×64」恰好等于顶部带高，
 *     即"关闭键就是顶带高度见方"）。
 *   - 遮罩颜色/透明度读 `maskColor` / `maskAlpha`（`#0B0D10` @ 45%，§K.2），代码里不写色值。
 *
 * 不用 tween（shim 未声明）：滑入/滑出与 toast 淡出全部由调用方每帧 tick(dt) 推进。
 * 曲线解析与列表页**共用同一份** `resolveEasing`（同一个 JSON 键、同一条 fail-fast 纪律）。
 */
import {
    Button, Color, Label, Node, Sprite, UIOpacity, UITransform,
} from 'cc';
import type { BuildingDetailModel, HotspotsDocument } from '../FortressContracts';
import { resolveEasing } from './FortressRegionListView';
import { getFortressVisibleBounds } from './FortressViewport';
import { child, label, sprite, button } from './FortressStageDNodes';
import { requestBuildingIcon } from './FortressStageDBuildingIcons';

const COLOR_PANEL = new Color(26, 31, 37, 255);
const COLOR_HEADER = new Color(40, 48, 58, 255);
const COLOR_THUMB = new Color(70, 82, 94, 255);
const COLOR_TEXT = new Color(232, 226, 212, 255);
const COLOR_TEXT_DIM = new Color(150, 158, 168, 255);
/** 仓储触顶时的正文色（橙红，与 05 §C.4「仓储已满 = 正在损失资源」的告警同族）。
 *  **判据不在这里**：`model.productionAtCap` 由投影按存量算好，View 只改色、不自己算
 *  （契约注释「View 不改色自己算」= 颜色可以改，条件不能在这里重算）。 */
const COLOR_TEXT_WARN = new Color(226, 138, 96, 255);
const COLOR_BTN = new Color(86, 112, 98, 255);
const COLOR_BTN_SECONDARY = new Color(60, 68, 78, 255);
const COLOR_BTN_DISABLED = new Color(70, 74, 78, 255);
const COLOR_TOAST_BG = new Color(18, 22, 26, 255);

/** 关闭键文案（05 §K.2 顶部带右上关闭键；本期文字占位，图集接入后换 `ui_btn_close`）。 */
const CLOSE_TEXT = '返回列表';
/** toast 停留/淡出时长与列表页同口径（05 §D.4 的反馈落点）。 */
const MS_PER_SEC = 1000;
const TOAST_HOLD_MS = 2000;
const TOAST_FADE_MS = 500;
const OPACITY_FULL = 255;
/** 文本行高 = 正文可用高 / 行数（再交给 Label 的 SHRINK 兜底，不写死字号）。 */
const TEXT_SIZE_RATIO = 1;
/** 十六进制色串的通道位宽（`#RRGGBB` 的解析用；不是布局数值）。 */
const HEX_BASE = 16;
const HEX_RED_SHIFT = 16;
const HEX_GREEN_SHIFT = 8;
const COLOR_CHANNEL_MASK = 0xff;

/**
 * `Label.HorizontalAlign.LEFT` 的取值（与 FortressHomeView 同一处收窄断言）。
 * v11 的 cc 类型桩（`tests/cc-unified-shim.d.ts`，在"原仓库零写入"范围内不许改）只声明了 CENTER。
 */
const LABEL_ALIGN_LEFT = (Label.HorizontalAlign as unknown as { LEFT: number }).LEFT;

/** 详情面板入参：全部是"把点击变成意图"，不含任何业务计算。 */
export interface BuildingDetailViewOptions {
    onUpgrade(buildingId: string): void;
    onCancel(queueId: number): void;
    onClaim(queueId: number): void;
    /** 「查看队列」→ 替换式去列表 queue 视图（05 §K.2 BUILDING 态主按钮，M1/M2 口径）。 */
    onQueue(buildingId: string): void;
}

export interface FortressBuildingDetailViewHandle {
    root: Node;
    /** 每帧推进滑入/滑出与 toast 淡出；由 FortressModule.tick 驱动。 */
    tick(dt: number): void;
    /** 就地更新模型（文案 + 按钮态）；不重播滑入动画、不重建面板。 */
    setModel(model: BuildingDetailModel): void;
    /** 单行 toast（同时最多 1 条；反馈必须落在**最上层**的那块表面上，否则会被面板盖住）。 */
    showToast(text: string): void;
    /** 开始反向滑出（滑入中途调用也允许：从当前位置继续）。 */
    beginSlideOut(): void;
    /** 反向滑出是否已完成（完成后调用方可销毁节点树）。 */
    isSlideOutDone(): boolean;
    destroy(): void;
}

interface BtnView {
    node: Node;
    bg: Sprite;
    label: Label;
    w: number;
    h: number;
}

/** 按钮态重涂（宽高随"单枚/双枚"切换，故尺寸一并传入）。 */
function paintBtn(b: BtnView, text: string, enabled: boolean, color: Color): void {
    b.label.string = text;
    b.label.color = enabled ? COLOR_TEXT : COLOR_TEXT_DIM;
    (b.bg as unknown as { color: Color }).color = enabled ? color : COLOR_BTN_DISABLED;
    const btn = b.node.getComponent(Button);
    if (btn !== null) btn.interactable = enabled;
}

/**
 * 创建建筑详情面板。
 * `model` 由投影 `detailModel(buildingId, now)` 产出；未知建筑 → 调用方不建面板（本函数要求模型非空）。
 */
export function createFortressBuildingDetailStageD(
    hotspots: HotspotsDocument,
    model: BuildingDetailModel,
    options: BuildingDetailViewOptions,
    onBack: () => void,
    root: Node,
): FortressBuildingDetailViewHandle {
    const page = hotspots.regionListPage;
    const panel = page.panel;
    const pad = page.padY;
    const thumb = hotspots.artworkAtlas.grid.display;
    const easingToProgress = resolveEasing(panel.easing);

    // 设计坐标(左上原点) → Cocos 中心原点；cx/cy 由 fullCanvas 推导
    const full = hotspots.meta.frames.fullCanvas;
    const cx = full.x + full.w / 2;
    const cy = full.y + full.h / 2;
    const toX = (x: number, w: number): number => x + w / 2 - cx;
    const toY = (y: number, h: number): number => cy - (y + h / 2);

    // D2: all geometry, Sprite colors and Label styles are Inspector-editable.
    root.name = `BuildingDetail_${model.buildingId}`;
    const maskNode = child(root, 'detail_mask'); button(maskNode);
    // The mask's editor color already encodes maskAlpha; keep it a single source.
    maskNode.on(Node.EventType.TOUCH_END, () => { onBack(); });
    const maskSprite = sprite(maskNode);
    const maskColor = /^#([0-9a-fA-F]{6})$/.exec(page.maskColor);
    if (!maskColor) throw new Error('[StageD] invalid maskColor ' + page.maskColor);
    const v = Number.parseInt(maskColor[1], 16);
    (maskSprite as unknown as { color: Color }).color = new Color((v >> 16) & 255, (v >> 8) & 255, v & 255,
        Math.round(page.maskAlpha * OPACITY_FULL));
    const panelY = (full.h - panel.h) / 2;
    const panelNode = child(root, 'detail_panel');
    const panelBg = child(panelNode, 'panel_bg'); button(panelBg);
    const detailThumb = sprite(child(panelNode, 'detail_thumb'));
    const iconIndex = hotspots.regions.flatMap(region => region.buildings)
        .find(building => building.id === model.buildingId)?.iconIndex;
    if (iconIndex !== undefined) requestBuildingIcon(iconIndex, frame => {
        if (!frame || !root.isValid) return;
        detailThumb.spriteFrame = frame;
        (detailThumb as unknown as { color: Color }).color = new Color(255, 255, 255, 255);
    });
    const detailStatus = sprite(child(panelNode, 'DetailStatusBadge'));
    const detailStatusText = label(child(panelNode, 'DetailStatusBadge'), 'DetailStatusText');
    const storageWarning = child(panelNode, 'StorageWarning');
    const statusColors: Record<string, { text: string; color: Color }> = {
        CLAIMABLE: { text: '可收取', color: new Color(80, 132, 99, 255) },
        UPGRADABLE: { text: '可升级', color: new Color(84, 113, 143, 255) },
        BUILDING: { text: '施工中', color: new Color(144, 102, 64, 255) },
        NORMAL: { text: '未满足', color: new Color(70, 82, 94, 255) },
        MAXED: { text: '已满级', color: new Color(77, 86, 94, 255) },
        LOCKED: { text: '未解锁', color: new Color(60, 64, 70, 255) },
    };
    const title = label(panelNode, 'detail_title');
    const closeNode = child(panelNode, 'detail_close'); button(closeNode);
    closeNode.on(Node.EventType.TOUCH_END, () => { onBack(); });
    const body = label(panelNode, 'detail_body');
    const bodyH = body.node.getComponent(UITransform)!.contentSize.height;
    const fullW = panel.w - pad * 2;
    const halfW = (panel.w - pad * 3) / 2;
    const btnH = page.footerH - pad;
    const btnY = -panel.h / 2 + page.footerH / 2;
    const bindBtn = (name: string, width: number): BtnView => {
        const node = child(panelNode, name); button(node);
        return { node, bg: sprite(node), label: label(node, 'Label_' + name), w: width, h: btnH };
    };
    const primary = bindBtn('detail_primary', fullW);
    const secondary = bindBtn('detail_secondary', halfW);
    primary.node.on(Node.EventType.TOUCH_END, () => { if (model.actionEnabled) fire(model.action); });
    secondary.node.on(Node.EventType.TOUCH_END, () => { if (model.secondaryEnabled) fire(model.secondaryAction); });
    const toastNode = child(root, 'detail_toast');
    const toastOpacity = toastNode.getComponent(UIOpacity);
    if (!toastOpacity) throw new Error('[StageD] detail toast UIOpacity missing');
    const toastLabel = label(toastNode, 'ToastText');
    toastNode.setPosition(0, toY(panelY - thumb, thumb));
    let toastMs = 0;

    /** 模型 → 界面（唯一渲染出口）。次按钮可用性变化时才切换按钮宽度，避免逐秒重排。 */
    let secondaryShown: boolean | null = null;
    const render = (m: BuildingDetailModel): void => {
        title.string = `${m.name}  Lv ${m.level}/${m.maxLevel}`;
        body.string = m.lines.join('\n');
        // 正文色 = 仓储触顶告警（模型给的判定，View 只着色；M1 修复轮 / QA D2 的消费方）
        body.color = m.productionAtCap ? COLOR_TEXT_WARN : COLOR_TEXT;
        storageWarning.active = m.productionAtCap;
        const badge = statusColors[m.state];
        if (!badge) throw new Error('[StageD] unknown detail state ' + m.state);
        detailStatusText.string = badge.text;
        (detailStatus as unknown as { color: Color }).color = badge.color;
        // 行高按行数等分正文区：字号不写死，交给 SHRINK 兜底（换语言/长资源名都不会溢出）
        const lineH = bodyH / Math.max(1, m.lines.length);
        body.lineHeight = lineH;
        body.fontSize = Math.floor(lineH * TEXT_SIZE_RATIO);

        // 先定"单枚 / 双枚"布局，再重涂——反过来的话底框图会按旧宽度画（差一帧的错尺寸）
        const showSecondary = m.secondaryEnabled && m.secondaryAction !== 'none';
        if (showSecondary !== secondaryShown) {
            secondaryShown = showSecondary;
            secondary.node.active = showSecondary;
            primary.w = showSecondary ? halfW : fullW;
            const put = primary.node.getComponent(UITransform);
            if (put !== null) put.setContentSize(primary.w, btnH);
            primary.node.setPosition(showSecondary ? panel.w / 2 - pad - halfW / 2 : 0, btnY);
        }
        paintBtn(primary, m.actionLabel, m.actionEnabled,
            m.action === 'queue' ? COLOR_BTN_SECONDARY : COLOR_BTN);
        if (showSecondary) {
            paintBtn(secondary, m.secondaryLabel, m.secondaryEnabled, COLOR_BTN_SECONDARY);
        }
    };

    /** 按钮动作 → Module 意图（只有一个分派点；`none` 不派发）。 */
    function fire(action: BuildingDetailModel['action']): void {
        if (action === 'upgrade') {
            options.onUpgrade(model.buildingId);
        } else if (action === 'cancel') {
            if (model.queueId !== undefined) options.onCancel(model.queueId);
        } else if (action === 'claim') {
            if (model.queueId !== undefined) options.onClaim(model.queueId);
        } else if (action === 'queue') {
            options.onQueue(model.buildingId);
        }
    }

    render(model);

    // ── 滑入/滑出（逐帧插值，禁 tween；曲线与列表页同源）──────────────────────────
    const slideMs = panel.slideMs;
    let phase: 'IN' | 'IDLE' | 'OUT' | 'DONE' = 'IN';
    let tMs = 0;
    let curX = panel.xFrom;
    let outFromX = panel.xFrom;
    const applyX = (): void => {
        panelNode.setPosition(toX(curX + getFortressVisibleBounds(full).rightOffset, panel.w),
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
                // 滑出期间遮罩一起淡掉：面板走远、遮罩还黑着 = 玩家以为卡在过场
                if (phase === 'OUT' || phase === 'DONE') {
                    (maskSprite as unknown as { color: Color }).color = new Color((v >> 16) & 255, (v >> 8) & 255, v & 255,
                        Math.round(page.maskAlpha * OPACITY_FULL * (1 - p)));
                }
            }
            applyX(); // 停驻期也可跟随运行时窗口宽度变化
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
        setModel(next: BuildingDetailModel): void {
            model = next;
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
