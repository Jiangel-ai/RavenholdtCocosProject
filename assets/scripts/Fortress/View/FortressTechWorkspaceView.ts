/**
 * 科技工作台 v1：独立全屏容器（顶部 HUD 保留）/ 研位 / 动态科技树 / 可平移缩放 DAG / 左侧详情。
 * 业务状态只来自 FortressProjection.techWorkspace；View 不推断科技可研性。
 * 41 个 researchId 不合并，系列卡右上展示 done/total，点击后选具体阶段。
 */
import { Button, Color, Graphics, Label, Layers, Mask, Node, UITransform, UIOpacity } from 'cc';
import type {
    HotspotsDocument, TechWorkspaceModel, TechGroupView, TechStageView, TechRowState,
} from '../FortressContracts';
import { getFortressVisibleBounds } from './FortressViewport';

const BG = new Color(12, 20, 29, 246);
const SURFACE = new Color(27, 41, 55, 252);
const SURFACE_LIGHT = new Color(41, 60, 76, 250);
const GOLD = new Color(184, 142, 77, 255);
const PAPER = new Color(236, 226, 207, 255);
const MUTED = new Color(158, 176, 190, 255);
const GREEN = new Color(65, 190, 122, 255);
const RED = new Color(198, 99, 89, 255);
const CYAN = new Color(101, 180, 212, 255);
const LILAC = new Color(152, 137, 220, 255);
const TIER: Color[] = [MUTED, CYAN, GREEN, LILAC, GOLD];
const STATUS: Readonly<Record<TechRowState, Color>> = {
    DONE: GREEN, RESEARCHING: GOLD, AVAILABLE: CYAN, LOCKED: MUTED,
};
const LEFT_ALIGN = (Label.HorizontalAlign as unknown as { LEFT: number }).LEFT;
const HUD_RESERVED = 98;
const TITLE_H = 45;
const SLOTS_H = 76;
const TREES_H = 54;
const GUTTER = 12;
const DETAIL_W = 342;
const CARD_W = 176;
const CARD_H = 72;
const COL_W = 220;
const ROW_H = 112;

export interface TechWorkspaceOptions {
    onResearch(techId: string): void;
    onCancel(queueId: number): void;
}
export interface TechWorkspaceViewHandle {
    root: Node;
    tick(dt: number): void;
    setModel(model: TechWorkspaceModel): void;
    showToast(text: string): void;
    beginSlideOut(): void;
    isSlideOutDone(): boolean;
    destroy(): void;
}

function uiNode(parent: Node, name: string, width: number, height: number, x: number, y: number): Node {
    const node = new Node(name);
    node.layer = Layers.Enum.UI_2D;
    node.addComponent(UITransform).setContentSize(width, height);
    node.setPosition(x, y);
    parent.addChild(node);
    return node;
}
function rectangle(parent: Node, name: string, width: number, height: number,
    x: number, y: number, color: Color, border?: Color): Node {
    const node = uiNode(parent, name, width, height, x, y);
    const graphics = node.addComponent(Graphics);
    graphics.fillColor = color;
    graphics.rect(-width / 2, -height / 2, width, height);
    graphics.fill();
    if (border !== undefined) {
        graphics.strokeColor = border;
        graphics.lineWidth = 2;
        graphics.rect(-width / 2 + 1, -height / 2 + 1, width - 2, height - 2);
        graphics.stroke();
    }
    return node;
}
function label(parent: Node, name: string, value: string, width: number, height: number,
    x: number, y: number, fontSize = 18, color = PAPER, left = false): Label {
    const node = uiNode(parent, name, width, height, x, y);
    const text = node.addComponent(Label);
    text.string = value;
    text.fontSize = fontSize;
    text.lineHeight = fontSize + 5;
    text.overflow = Label.Overflow.SHRINK;
    text.horizontalAlign = left ? LEFT_ALIGN : Label.HorizontalAlign.CENTER;
    text.verticalAlign = Label.VerticalAlign.CENTER;
    text.color = color;
    return text;
}
function button(parent: Node, name: string, text: string, width: number, height: number,
    x: number, y: number, action: () => void, bg = SURFACE_LIGHT, fg = PAPER): Node {
    const node = rectangle(parent, name, width, height, x, y, bg, GOLD);
    node.addComponent(Button).transition = Button.Transition.NONE;
    label(node, 'label', text, width - 12, height - 4, 0, 0, 18, fg);
    node.on(Node.EventType.TOUCH_END, () => action());
    return node;
}
function timer(seconds: number | null): string {
    if (seconds === null) return '—';
    const s = Math.max(0, Math.ceil(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return [h, m, sec].map((v) => String(v).padStart(2, '0')).join(':');
}

/**
 * DAG 排版：以每个系列的最早 tier 为最低列，跨系列的前置边提升列号。
 * 同 tier 有前置时会自动错列，连接不要求所有节点各占一列。
 */
function graphLayout(groups: TechGroupView[], width: number, height: number): {
    coords: Map<string, { x: number; y: number }>;
    worldW: number; worldH: number;
} {
    const byId = new Map(groups.map((g) => [g.id, g]));
    const depth = new Map<string, number>();
    const resolving = new Set<string>();
    const column = (group: TechGroupView): number => {
        const previous = depth.get(group.id);
        if (previous !== undefined) return previous;
        if (resolving.has(group.id)) return group.tier - 1; // 内容表自身已经做 DAG 环检测
        resolving.add(group.id);
        let col = group.tier - 1;
        for (const depId of group.requiresGroups) {
            const dep = byId.get(depId);
            if (dep !== undefined) col = Math.max(col, column(dep) + 1);
        }
        resolving.delete(group.id);
        depth.set(group.id, col);
        return col;
    };
    for (const g of groups) column(g);
    const buckets = new Map<number, TechGroupView[]>();
    for (const group of groups) {
        const key = depth.get(group.id)!;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key)!.push(group);
    }
    const maxCol = Math.max(0, ...buckets.keys());
    const maxRows = Math.max(1, ...[...buckets.values()].map((items) => items.length));
    const worldW = Math.max(width, (maxCol + 1) * COL_W + 54);
    const worldH = Math.max(height, maxRows * ROW_H + 40);
    const coords = new Map<string, { x: number; y: number }>();
    for (const [col, items] of buckets) {
        items.sort((a, b) => a.tier - b.tier || a.id.localeCompare(b.id));
        items.forEach((g, i) => {
            coords.set(g.id, {
                x: -worldW / 2 + COL_W / 2 + 27 + col * COL_W,
                y: worldH / 2 - ROW_H / 2 - 18 - i * ROW_H,
            });
        });
    }
    return { coords, worldW, worldH };
}

export function createFortressTechWorkspaceView(hotspots: HotspotsDocument,
    initialModel: TechWorkspaceModel, options: TechWorkspaceOptions,
    onClose: () => void): TechWorkspaceViewHandle {
    const full = hotspots.meta.frames.fullCanvas;
    const cx = full.x + full.w / 2;
    const root = new Node('TechWorkspace');
    root.layer = Layers.Enum.UI_2D;
    const transform = root.addComponent(UITransform);
    let model = initialModel;
    let selectedTreeId: string | null = null;
    let selectedStageId: string | null = null;
    let width = 0;
    let viewportW = 0;
    let viewportH = 0;
    let worldW = 0;
    let worldH = 0;
    let panX = 0;
    let panY = 0;
    let zoom = 1;
    let graphNode: Node | null = null;
    let graphContent: Node | null = null;
    let drawerNode: Node | null = null;
    let drawerTargetX = 0;
    let drawerTargetY = 0;
    let drawerWidth = 0;
    let drawerEnter = 1;
    let slotLabels: Array<{ id: number; label: Label }> = [];
    let remainingLabel: Label | null = null;
    let toastNode: Node | null = null;
    let toastLabel: Label | null = null;
    let toastOpacity: UIOpacity | null = null;
    let toastTime = 0;
    let closing = false;
    let closed = false;
    let closeTime = 0;
    const opacity = root.addComponent(UIOpacity);
    opacity.opacity = 255;

    const groupForStage = (stageId: string): TechGroupView | undefined =>
        model.groups.find((g) => g.stageIds.indexOf(stageId) >= 0);
    const selected = (): TechStageView | undefined => model.stages.find((s) => s.id === selectedStageId);
    const selectedGroup = (): TechGroupView | undefined => selectedStageId === null
        ? undefined : groupForStage(selectedStageId);

    const updatePan = (): void => {
        if (graphContent === null) return;
        const spareX = Math.max(0, (worldW * zoom - viewportW) / 2);
        const spareY = Math.max(0, (worldH * zoom - viewportH) / 2);
        panX = Math.max(-spareX, Math.min(spareX, panX));
        panY = Math.max(-spareY, Math.min(spareY, panY));
        // 初次定位时从 DAG 左上看起；相机平移保持宽高变化后可重算。
        graphContent.setPosition(panX, panY);
        graphContent.setScale(zoom, zoom);
    };

    const selectTree = (treeId: string | null): void => {
        selectedTreeId = treeId;
        selectedStageId = null;
        zoom = 1;
        panX = 0;
        panY = 0;
        build();
    };
    const selectStage = (id: string, focus = false): void => {
        const stage = model.stages.find((s) => s.id === id);
        if (stage === undefined) return;
        if (selectedTreeId !== stage.treeId) {
            selectedTreeId = stage.treeId;
            panX = 0;
            panY = 0;
            zoom = 1;
        }
        selectedStageId = id;
        build();
        if (focus) focusGroup(id);
    };
    const focusGroup = (id: string): void => {
        const group = groupForStage(id);
        if (group === undefined || graphNode === null) return;
        const sameTree = model.groups.filter((g) => g.treeId === selectedTreeId);
        const layout = graphLayout(sameTree, viewportW, viewportH);
        const point = layout.coords.get(group.id);
        if (point === undefined) return;
        panX = -point.x * zoom;
        panY = -point.y * zoom;
        updatePan();
    };

    const build = (): void => {
        root.destroyAllChildren();
        slotLabels = [];
        remainingLabel = null;
        graphNode = null;
        graphContent = null;
        drawerNode = null;
        toastNode = null;
        const workspaceH = full.h - HUD_RESERVED;
        const workspaceTop = full.h / 2 - HUD_RESERVED;
        const bg = rectangle(root, 'tech_workspace_bg', width, workspaceH, 0,
            -HUD_RESERVED / 2, BG, GOLD);
        bg.addComponent(Button).transition = Button.Transition.NONE;
        bg.on(Node.EventType.TOUCH_END, () => {}); // 吞掉主城热点点击
        const topY = workspaceTop - TITLE_H / 2;
        label(root, 'tech_title', model.title, Math.max(140, width - 240), TITLE_H,
            -width / 2 + 24 + Math.max(140, width - 240) / 2, topY, 24, PAPER, true);
        button(root, 'tech_close', '返回主城 ×', 122, 36, width / 2 - 78,
            topY, onClose);

        // 研位：永远按配置中槽位表的最大值展示；未开启时用锁，空位点击跳树选择。
        const slotTop = workspaceTop - TITLE_H - 4;
        const slotW = Math.min(300, (width - 90) / Math.max(1, model.slots.length));
        model.slots.forEach((slot, idx) => {
            const x = -width / 2 + 26 + slotW / 2 + idx * (slotW + 12);
            const y = slotTop - (SLOTS_H - 12) / 2;
            const idle = slot.unlocked && slot.techId === null;
            const text = !slot.unlocked ? `🔒 研发槽 ${slot.index} · 图书馆 Lv${slot.unlockLibraryLevel} 解锁`
                : idle ? `＋ 研发槽 ${slot.index} · 空闲（点击选择）`
                    : `◆ 研发槽 ${slot.index} · ${slot.techName}`;
            rectangle(root, `tech_slot_${slot.index}_bg`, slotW, SLOTS_H - 12,
                x, y, slot.unlocked ? SURFACE_LIGHT : SURFACE, slot.unlocked ? GOLD : MUTED);
            const click = uiNode(root, `tech_slot_${slot.index}`, slotW, SLOTS_H - 12, x, y);
            click.addComponent(Button).transition = Button.Transition.NONE;
            label(click, 'name', text, slotW - 16, 35, 0, 12, 16);
            const bottom = label(click, 'remain', slot.unlocked
                ? (slot.techId === null ? '可启动研发' : timer(slot.remainingSec))
                : `当前图书馆 Lv${model.libraryLevel}`, slotW - 16, 24, 0, -17, 15, slot.unlocked ? GREEN : MUTED);
            slotLabels.push({ id: slot.index, label: bottom });
            click.on(Node.EventType.TOUCH_END, () => {
                if (!slot.unlocked) { showToast(`研发槽 ${slot.index} 需图书馆 Lv${slot.unlockLibraryLevel}`); return; }
                if (slot.techId === null) selectTree(null);
                else selectStage(slot.techId, true);
            });
        });

        const treeY = slotTop - SLOTS_H - TREES_H / 2;
        const cardWidth = Math.min(250, (width - 32 - 8 * Math.max(0, model.trees.length - 1)) / Math.max(1, model.trees.length));
        model.trees.forEach((tree, idx) => {
            const x = -width / 2 + 16 + cardWidth / 2 + idx * (cardWidth + 8);
            const locked = model.libraryLevel < tree.requiredLibraryLevel;
            const active = selectedTreeId === tree.id;
            button(root, `tech_tree_${tree.id}`,
                `${tree.name}  ${tree.doneCount}/${tree.totalCount}${locked ? '  🔒' : ''}`,
                cardWidth, 43, x, treeY,
                () => selectTree(tree.id), active ? new Color(62, 75, 79, 255) : SURFACE,
                locked ? MUTED : PAPER);
        });

        const graphTop = treeY - TREES_H / 2 - 7;
        const graphBottom = -full.h / 2 + 12;
        viewportH = Math.max(180, graphTop - graphBottom);
        const hasDetail = selectedStageId !== null;
        const drawerW = hasDetail ? Math.min(DETAIL_W, width * .42) : 0;
        viewportW = width - 24 - drawerW;
        const viewportX = drawerW / 2;
        const viewportY = (graphTop + graphBottom) / 2;

        // 详情在图的左侧占独立宽度，1280 下不覆盖关系图也不会伸出实际可见边界。
        if (hasDetail) renderDetail(-width / 2 + drawerW / 2 + 10, viewportY,
            drawerW - 8, viewportH);
        const viewport = uiNode(root, 'tech_graph_viewport', viewportW, viewportH, viewportX, viewportY);
        viewport.addComponent(Mask).type = Mask.Type.RECT;
        rectangle(viewport, 'tech_graph_bg', viewportW, viewportH, 0, 0, SURFACE);
        graphNode = viewport;

        if (selectedTreeId === null) {
            label(viewport, 'tech_tree_hint', '选择上方科技树，查看完整研究关系图',
                viewportW - 50, 60, 0, 36, 24);
            label(viewport, 'tech_tree_help', '浅色：可研发    金色：研发中    绿色：已完成    灰色：未解锁',
                viewportW - 50, 40, 0, -18, 17, MUTED);
        } else {
            const groups = model.groups.filter((g) => g.treeId === selectedTreeId);
            const graph = graphLayout(groups, viewportW, viewportH);
            worldW = graph.worldW;
            worldH = graph.worldH;
            const canvas = uiNode(viewport, 'tech_graph_canvas', worldW, worldH, 0, 0);
            graphContent = canvas;
            const connectors = uiNode(canvas, 'tech_graph_edges', worldW, worldH, 0, 0);
            const graphics = connectors.addComponent(Graphics);
            graphics.strokeColor = new Color(110, 134, 153, 225);
            graphics.lineWidth = 2;
            for (const group of groups) {
                const to = graph.coords.get(group.id);
                if (to === undefined) continue;
                for (const required of group.requiresGroups) {
                    const from = graph.coords.get(required);
                    if (from === undefined) continue;
                    graphics.moveTo(from.x + CARD_W / 2, from.y);
                    graphics.lineTo(from.x + (to.x - from.x) / 2, from.y);
                    graphics.lineTo(from.x + (to.x - from.x) / 2, to.y);
                    graphics.lineTo(to.x - CARD_W / 2, to.y);
                    graphics.stroke();
                }
            }
            for (const group of groups) {
                const point = graph.coords.get(group.id)!;
                const card = rectangle(canvas, `tech_group_${group.id}`, CARD_W, CARD_H,
                    point.x, point.y, SURFACE_LIGHT,
                    selectedGroup()?.id === group.id ? GOLD : STATUS[group.state]);
                card.addComponent(Button).transition = Button.Transition.NONE;
                label(card, 'tech_group_name', group.name, CARD_W - 14, 29, 0, 12, 20, PAPER);
                label(card, 'tech_group_level', `T${group.tier} · ${group.state === 'DONE' ? '已完成' :
                    group.state === 'RESEARCHING' ? '研发中' : group.state === 'AVAILABLE' ? '可研发' : '未解锁'}`,
                    CARD_W - 66, 22, -25, -18, 14, STATUS[group.state]);
                rectangle(card, 'tech_group_badge_bg', 48, 24, CARD_W / 2 - 27,
                    CARD_H / 2 - 15, SURFACE, TIER[Math.min(group.tier, 5) - 1]);
                label(card, 'tech_group_badge', `${group.doneCount}/${group.totalCount}`,
                    44, 21, CARD_W / 2 - 27, CARD_H / 2 - 15, 14, PAPER);
                card.on(Node.EventType.TOUCH_END, () => {
                    if (didDrag) return;
                    const next = group.stageIds.find((id) =>
                        model.stages.find((stage) => stage.id === id)?.state !== 'DONE');
                    selectStage(next ?? group.stageIds[group.stageIds.length - 1]);
                });
            }
            // 左上角开始浏览，不需要玩家一进树就把第一列从屏幕外拖进来。
            if (panX === 0 && panY === 0 && zoom === 1) {
                panX = Math.max(0, (worldW - viewportW) / 2);
                panY = -Math.max(0, (worldH - viewportH) / 2);
            }
            updatePan();
        }

        let lastPoint: { x: number; y: number } | null = null;
        let didDrag = false;
        const pointOf = (event: any): { x: number; y: number } | null => {
            if (event === undefined || typeof event.getUILocation !== 'function') return null;
            return event.getUILocation();
        };
        viewport.on(Node.EventType.TOUCH_START, (event: any) => {
            lastPoint = pointOf(event);
            didDrag = false;
        });
        viewport.on(Node.EventType.TOUCH_MOVE, (event: any) => {
            const point = pointOf(event);
            if (point === null || lastPoint === null) return;
            const deltaX = point.x - lastPoint.x;
            const deltaY = point.y - lastPoint.y;
            if (Math.abs(deltaX) + Math.abs(deltaY) > 2) didDrag = true;
            panX += deltaX;
            panY += deltaY;
            lastPoint = point;
            updatePan();
        });
        viewport.on(Node.EventType.TOUCH_END, () => { lastPoint = null; });
        viewport.on(Node.EventType.TOUCH_CANCEL, () => { lastPoint = null; });
        viewport.on(Node.EventType.MOUSE_WHEEL, (event: any) => {
            const wheel = typeof event?.getScrollY === 'function' ? event.getScrollY() : 0;
            if (wheel !== 0) { zoom = Math.max(.65, Math.min(1.5, zoom + (wheel > 0 ? .1 : -.1))); updatePan(); }
        });
        if (selectedTreeId !== null) {
            const toolbarY = viewportY - viewportH / 2 + 22;
            button(root, 'tech_zoom_in', '＋', 36, 34, width / 2 - 108, toolbarY,
                () => { zoom = Math.min(1.5, zoom + .1); updatePan(); });
            button(root, 'tech_zoom_out', '－', 36, 34, width / 2 - 66, toolbarY,
                () => { zoom = Math.max(.65, zoom - .1); updatePan(); });
            button(root, 'tech_graph_reset', '复位', 56, 34, width / 2 - 19, toolbarY,
                () => { zoom = 1; panX = 0; panY = 0; build(); });
        }

        toastNode = rectangle(root, 'tech_toast', Math.min(550, width - 50), 46,
            0, -full.h / 2 + 44, new Color(35, 43, 48, 255), GOLD);
        toastOpacity = toastNode.addComponent(UIOpacity);
        toastOpacity.opacity = 255;
        toastLabel = label(toastNode, 'tech_toast_text', '', Math.min(530, width - 70), 38,
            0, 0, 19, PAPER);
        toastNode.active = false;
    };

    function renderDetail(x: number, y: number, w: number, h: number): void {
        const stage = selected();
        if (stage === undefined) return;
        const drawer = rectangle(root, 'tech_detail_drawer', w, h, x, y, SURFACE, GOLD);
        drawerNode = drawer;
        drawerTargetX = x;
        drawerTargetY = y;
        drawerWidth = w;
        drawerEnter = 0;
        drawer.setPosition(x - w, y);
        const top = h / 2 - 24;
        label(drawer, 'tech_detail_title', stage.name, w - 104, 42,
            -w / 2 + 22 + (w - 104) / 2, top, 24, PAPER, true);
        button(drawer, 'tech_detail_back', '关闭 ‹', 80, 32, w / 2 - 47, top,
            () => { selectedStageId = null; build(); });
        const group = selectedGroup();
        if (group !== undefined && group.stageIds.length > 1) {
            const sw = Math.min(55, (w - 32) / group.stageIds.length - 5);
            group.stageIds.forEach((id, index) => {
                const sub = model.stages.find((s) => s.id === id)!;
                button(drawer, `tech_stage_${id}`, `${index + 1}${sub.state === 'DONE' ? '✓' : ''}`,
                    sw, 28, -w / 2 + 24 + sw / 2 + index * (sw + 5), top - 40,
                    () => selectStage(id), id === stage.id ? new Color(75, 90, 92, 255) : SURFACE_LIGHT,
                    sub.state === 'DONE' ? GREEN : PAPER);
            });
        }
        // 720p 图区高约 424：最多两条前置 + 图书馆 + 建筑资格也必须给底部动作留出空间。
        const start = top - (group !== undefined && group.stageIds.length > 1 ? 72 : 52);
        const line = (id: string, value: string, offset: number, color = PAPER): void => {
            label(drawer, id, value, w - 32, 29, 0, start - offset, 18, color, true);
        };
        line('tech_detail_tier', `T${stage.tier}   ${stage.state === 'DONE' ? '已完成' :
            stage.state === 'RESEARCHING' ? '研发中' : stage.state === 'AVAILABLE' ? '可研发' : '未解锁'}`, 0,
            STATUS[stage.state]);
        line('tech_detail_effect_header', '研究效果', 24, GOLD);
        line('tech_detail_effect', stage.effect, 48);
        line('tech_detail_cost', `花费  ${stage.costText}`, 78);
        line('tech_detail_duration', `时长  ${stage.durationText}${stage.remainingSec === null ? '' : ` · 剩余 ${timer(stage.remainingSec)}`}`,
            105, MUTED);
        remainingLabel = drawer.children.find((child) => child.name === 'tech_detail_duration')?.getComponent(Label) ?? null;
        const unmet: string[] = [];
        if (stage.requiredLibraryLevel > model.libraryLevel) {
            unmet.push(`需图书馆 Lv${stage.requiredLibraryLevel}（当前 Lv${model.libraryLevel}）`);
        }
        if (stage.missingBuilding !== null) unmet.push(`需 ${stage.missingBuilding}`);
        line('tech_detail_missing_header', stage.missing.length || unmet.length ? '尚未满足的条件' : '前置条件已满足',
            132, stage.missing.length || unmet.length ? GOLD : GREEN);
        let cursor = start - 161;
        // 仅展示直接 requires（不是递归依赖链），允许点缺失科技沿链导航。
        stage.missing.forEach((dep) => {
            button(drawer, `tech_prereq_${dep.id}`, `› ${dep.name}${dep.state === 'RESEARCHING' ? '（研发中）' : '（未完成）'}`,
                w - 30, 30, 0, cursor, () => selectStage(dep.id, true), SURFACE_LIGHT, RED);
            cursor -= 30;
        });
        unmet.forEach((message, idx) => {
            label(drawer, `tech_requirement_${idx}`, message, w - 28, 28, 0, cursor, 17, RED, true);
            cursor -= 29;
        });
        const actionY = -h / 2 + 29;
        if (stage.action === 'research') {
            button(drawer, 'tech_research', '开始研发', w - 36, 43, 0, actionY,
                () => options.onResearch(stage.id), new Color(59, 94, 78, 255), GREEN);
        } else if (stage.action === 'cancel' && stage.queueId !== null) {
            button(drawer, 'tech_cancel', '取消研发', w - 36, 43, 0, actionY,
                () => options.onCancel(stage.queueId!), new Color(88, 65, 55, 255), PAPER);
        } else {
            label(drawer, 'tech_action_status', stage.state === 'DONE' ? '研究完成 · 效果已生效'
                : stage.state === 'RESEARCHING' ? '研究中 · 完成后自动生效' : '满足条件后可以研发',
                w - 36, 38, 0, actionY, 17, MUTED);
        }
    }

    const showToast = (message: string): void => {
        if (toastNode === null || toastLabel === null || toastOpacity === null) return;
        toastNode.active = true;
        toastLabel.string = message;
        toastOpacity.opacity = 255;
        toastTime = 0;
    };

    const resize = (): boolean => {
        const bounds = getFortressVisibleBounds(full);
        const nextWidth = bounds.width;
        root.setPosition((bounds.left + bounds.right) / 2 - cx, 0);
        if (nextWidth === width) return false;
        width = nextWidth;
        transform.setContentSize(width, full.h);
        return true;
    };
    resize();
    build();

    return {
        root,
        tick(dt: number): void {
            if (resize()) build();
            if (drawerNode !== null && drawerEnter < 1) {
                drawerEnter = Math.min(1, drawerEnter + dt / .22);
                const ease = 1 - Math.pow(1 - drawerEnter, 3);
                drawerNode.setPosition(drawerTargetX - drawerWidth * (1 - ease), drawerTargetY);
            }
            if (closing) {
                closeTime += dt;
                opacity.opacity = Math.max(0, Math.round(255 * (1 - closeTime / .16)));
                if (closeTime >= .16) closed = true;
            }
            if (toastNode !== null && toastNode.active) {
                toastTime += dt;
                if (toastTime >= 2) { toastNode.active = false; return; }
                if (toastTime > 1.5 && toastOpacity !== null)
                    toastOpacity.opacity = Math.round((2 - toastTime) * 510);
            }
        },
        setModel(next: TechWorkspaceModel): void {
            const oldStructure = model.stages.map((s) => `${s.id}:${s.state}`).join('|')
                + model.slots.map((s) => `${s.unlocked}:${s.techId}`).join('|');
            model = next;
            const newStructure = model.stages.map((s) => `${s.id}:${s.state}`).join('|')
                + model.slots.map((s) => `${s.unlocked}:${s.techId}`).join('|');
            if (oldStructure !== newStructure) { build(); return; }
            slotLabels.forEach(({ id, label: target }) => {
                const slot = model.slots.find((s) => s.index === id);
                if (slot?.techId !== null && slot?.techId !== undefined) target.string = timer(slot.remainingSec);
            });
            const stage = selected();
            if (remainingLabel !== null && stage !== undefined && stage.remainingSec !== null) {
                remainingLabel.string = `时长  ${stage.durationText} · 剩余 ${timer(stage.remainingSec)}`;
            }
        },
        showToast,
        beginSlideOut(): void { closing = true; closeTime = 0; },
        isSlideOutDone(): boolean { return closed; },
        destroy(): void { root.destroyAllChildren(); root.destroy(); },
    };
}
