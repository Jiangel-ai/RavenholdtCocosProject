/**
 * Stage E1-E3: editor-authored technology workspace, graph cards, research slots
 * and detail drawer. The DAG layout/edges remain dynamic, while all visible
 * surfaces and controls come from Creator Prefabs. No business state is mutated.
 *
 * Source of truth: FortressProjection.techWorkspace(now) / FortressModule commands.
 * The old FortressTechWorkspaceView remains an untouched fallback.
 */
import { Button, Color, Graphics, Label, Layers, Mask, Node, Sprite, UITransform, UIOpacity, sys } from 'cc';
import * as cocos from 'cc';
import type {
    HotspotsDocument, TechGroupView, TechStageView, TechWorkspaceModel, TechRowState,
} from '../FortressContracts';
import { getFortressVisibleBounds } from './FortressViewport';
import type { TechWorkspaceOptions, TechWorkspaceViewHandle } from './FortressTechWorkspaceView';
import { FortressGraphGesture, zoomGraphAt, type GraphTouch } from './FortressGraphGesture';
import { bindFortressPressFeedback } from './FortressPressFeedback';

export interface StageETechPrefabs {
    workspace: object;
    card: object;
    detail: object;
    slot: object;
}
const GOLD = new Color(184, 142, 77, 255);
const GREEN = new Color(65, 190, 122, 255);
const CYAN = new Color(101, 180, 212, 255);
const MUTED = new Color(158, 176, 190, 255);
const RED = new Color(198, 99, 89, 255);
const PAPER = new Color(236, 226, 207, 255);
const STATUS: Readonly<Record<TechRowState, Color>> = {
    DONE: GREEN, RESEARCHING: GOLD, AVAILABLE: CYAN, LOCKED: MUTED,
};
const STATUS_TEXT: Readonly<Record<TechRowState, string>> = {
    DONE: '已完成', RESEARCHING: '研发中', AVAILABLE: '可研发', LOCKED: '未解锁',
};
const HUD_RESERVED = 98;
const TITLE_H = 45;
const SLOTS_H = 76;
const TREES_H = 54;
const DETAIL_W = 342;
const CARD_W = 176;
const CARD_H = 72;
const COL_W = 220;
const ROW_H = 112;
const MS_PER_SEC = 1000;

function child(parent: Node, name: string): Node {
    const found = parent.children.find(c => c.name === name);
    if (!found) throw new Error(`[StageE] missing editor node ${parent.name}/${name}`);
    return found;
}
function label(parent: Node, name: string): Label {
    const n = child(parent, name).getComponent(Label);
    if (!n) throw new Error(`[StageE] missing Label ${parent.name}/${name}`);
    return n;
}
function sprite(parent: Node, name: string): Sprite {
    const n = child(parent, name).getComponent(Sprite);
    if (!n) throw new Error(`[StageE] missing Sprite ${parent.name}/${name}`);
    return n;
}
function button(parent: Node, name: string): Node {
    const n = child(parent, name);
    if (!n.getComponent(Button)) throw new Error(`[StageE] missing Button ${parent.name}/${name}`);
    bindFortressPressFeedback(n);
    return n;
}
function size(node: Node, w: number, h: number): void {
    const transform = node.getComponent(UITransform);
    if (!transform) throw new Error(`[StageE] missing UITransform ${node.name}`);
    transform.setContentSize(w, h);
}
function instantiate(asset: object): Node {
    return (cocos as unknown as { instantiate(prefab: object): Node }).instantiate(asset);
}
function timeText(seconds: number | null): string {
    if (seconds === null) return '—';
    const s = Math.max(0, Math.ceil(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return [h, m, sec].map(v => String(v).padStart(2, '0')).join(':');
}
/** DAG layout uses the original Stage B tech algorithm, not an independent ordering. */
function graphLayout(groups: TechGroupView[], width: number, height: number): {
    coords: Map<string, { x: number; y: number }>; worldW: number; worldH: number;
} {
    const byId = new Map(groups.map(g => [g.id, g]));
    const depth = new Map<string, number>();
    const resolving = new Set<string>();
    const column = (g: TechGroupView): number => {
        const cached = depth.get(g.id);
        if (cached !== undefined) return cached;
        if (resolving.has(g.id)) return g.tier - 1;
        resolving.add(g.id);
        let col = g.tier - 1;
        for (const id of g.requiresGroups) {
            const dep = byId.get(id);
            if (dep) col = Math.max(col, column(dep) + 1);
        }
        resolving.delete(g.id);
        depth.set(g.id, col);
        return col;
    };
    groups.forEach(column);
    const buckets = new Map<number, TechGroupView[]>();
    for (const g of groups) {
        const col = depth.get(g.id)!;
        if (!buckets.has(col)) buckets.set(col, []);
        buckets.get(col)!.push(g);
    }
    const maxCol = Math.max(0, ...buckets.keys());
    const maxRows = Math.max(1, ...[...buckets.values()].map(items => items.length));
    const worldW = Math.max(width, (maxCol + 1) * COL_W + 54);
    const worldH = Math.max(height, maxRows * ROW_H + 40);
    const coords = new Map<string, { x: number; y: number }>();
    for (const [col, items] of buckets) {
        items.sort((a, b) => a.tier - b.tier || a.id.localeCompare(b.id));
        items.forEach((g, i) => coords.set(g.id, {
            x: -worldW / 2 + COL_W / 2 + 27 + col * COL_W,
            y: worldH / 2 - ROW_H / 2 - 18 - i * ROW_H,
        }));
    }
    return { coords, worldW, worldH };
}

/** Fail before opening the modal if a nested editor prefab is incomplete.
 * Without this preflight, the user could enter the graph but crash only when
 * selecting a card or a detail, with no opportunity for Module's C4 fallback.
 */
function validateStageEChildren(prefabs: StageETechPrefabs): void {
    const card = instantiate(prefabs.card);
    try {
        button(card, 'CardBackground');
        label(card, 'GroupName'); label(card, 'GroupState');
        label(child(card, 'ProgressBadge'), 'ProgressText');
        sprite(card, 'StatusStrip');
        if (!child(card, 'ResearchGlow').getComponent(UIOpacity)) throw new Error('[StageE] card glow missing opacity');
    } finally { card.destroy(); }
    const slot = instantiate(prefabs.slot);
    try {
        button(slot, 'SlotBackground');
        label(slot, 'SlotName'); label(slot, 'SlotRemaining');
        if (!child(slot, 'ResearchGlow').getComponent(UIOpacity)) throw new Error('[StageE] slot glow missing opacity');
    } finally { slot.destroy(); }
    const detail = instantiate(prefabs.detail);
    try {
        button(detail, 'DetailClose'); button(detail, 'ActionButton');
        label(detail, 'DetailTitle'); label(detail, 'TierState');
        label(detail, 'Effect'); label(detail, 'Cost'); label(detail, 'Duration');
        label(detail, 'RequirementsHeader'); label(detail, 'ActionStatus');
        label(button(detail, 'ActionButton'), 'ActionButtonText');
        const tabs = child(detail, 'StageTabs');
        for (let i = 0; i < 6; i++) label(button(tabs, `StageTab_${i}`), `StageTab_${i}Text`);
        for (let i = 0; i < 4; i++) label(button(detail, `Prereq_${i}`), `Prereq_${i}Text`);
    } finally { detail.destroy(); }
}

export function createFortressTechWorkspaceStageE(
    hotspots: HotspotsDocument, initialModel: TechWorkspaceModel,
    options: TechWorkspaceOptions, onClose: () => void, prefabs: StageETechPrefabs,
): TechWorkspaceViewHandle {
    validateStageEChildren(prefabs);
    const stageF = sys.localStorage.getItem('ravenholdt.fortress.stageF') === '1';
    const gesture = new FortressGraphGesture();
    const root = instantiate(prefabs.workspace);
    try {
        root.name = 'TechWorkspace';
        root.layer = Layers.Enum.UI_2D;
        const backdrop = child(root, 'Backdrop');
        const title = label(root, 'Title');
        const close = button(root, 'Close');
        const slotsRoot = child(root, 'SlotsRoot');
        const treesRoot = child(root, 'TreesRoot');
        const viewport = child(root, 'GraphViewport');
        if (!viewport.getComponent(Mask)) throw new Error('[StageE] GraphViewport missing Mask');
        const graphBg = child(viewport, 'GraphBackground');
        const graphHint = child(viewport, 'GraphHint');
        const graphLegend = child(viewport, 'GraphLegend');
        const zoomIn = button(root, 'ZoomIn');
        const zoomOut = button(root, 'ZoomOut');
        const reset = button(root, 'Reset');
        const toast = child(root, 'Toast');
        const toastText = label(toast, 'ToastText');
        const toastOpacity = toast.getComponent(UIOpacity);
        if (!toastOpacity) throw new Error('[StageE] Toast missing UIOpacity');
        const rootOpacity = root.getComponent(UIOpacity) ?? root.addComponent(UIOpacity);
        const tabs = [0, 1, 2].map(i => button(treesRoot, `TreeTab_${i}`));
        const full = hotspots.meta.frames.fullCanvas;
        const fullCenterX = full.x + full.w / 2;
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
        let graphCanvas: Node | null = null;
        let detail: Node | null = null;
        let detailRemaining: Label | null = null;
        let drawerEnter = 1;
        let drawerX = 0;
        let drawerY = 0;
        let drawerW = 0;
        let toastTime = 0;
        let pulseTime = 0;
        let pulseAccumulator = 0;
        let lastGlowAlpha = -1;
        let closing = false;
        let closeTime = 0;
        let closed = false;
        let didDrag = false;
        let lastPoint: { x: number; y: number } | null = null;
        const slots = new Map<number, { remaining: Label; glow: Node; node: Node }>();
        const cardGlows: Node[] = [];

        const selected = (): TechStageView | undefined => model.stages.find(s => s.id === selectedStageId);
        const selectedGroup = (): TechGroupView | undefined => model.groups.find(g => g.stageIds.indexOf(selectedStageId ?? '') >= 0);
        const updatePan = (): void => {
            if (!graphCanvas) return;
            const spareX = Math.max(0, (worldW * zoom - viewportW) / 2);
            const spareY = Math.max(0, (worldH * zoom - viewportH) / 2);
            panX = Math.max(-spareX, Math.min(spareX, panX));
            panY = Math.max(-spareY, Math.min(spareY, panY));
            graphCanvas.setPosition(panX, panY);
            graphCanvas.setScale(zoom, zoom, 1);
        };
        const selectTree = (id: string | null): void => {
            selectedTreeId = id; selectedStageId = null;
            zoom = 1; panX = 0; panY = 0; gesture.reset(); render();
        };
        const selectStage = (id: string, focus = false): void => {
            const stage = model.stages.find(s => s.id === id);
            if (!stage) return;
            if (stage.treeId !== selectedTreeId) {
                selectedTreeId = stage.treeId; zoom = 1; panX = 0; panY = 0;
            }
            selectedStageId = id;
            render();
            if (focus) {
                const group = selectedGroup();
                if (group) {
                    const g = graphLayout(model.groups.filter(x => x.treeId === selectedTreeId), viewportW, viewportH);
                    const point = g.coords.get(group.id);
                    if (point) { panX = -point.x * zoom; panY = -point.y * zoom; updatePan(); }
                }
            }
        };
        const showToast = (message: string): void => {
            toast.active = true;
            toastText.string = message;
            toastOpacity.opacity = 255;
            toastTime = 0;
        };
        const drawDetail = (w: number, h: number, x: number, y: number): void => {
            const stage = selected();
            if (!stage) return;
            const n = instantiate(prefabs.detail);
            try {
                // Validate all critical editor bindings before attaching.
                const titleLabel = label(n, 'DetailTitle');
                const closeBtn = button(n, 'DetailClose');
                const tier = label(n, 'TierState');
                const effect = label(n, 'Effect');
                const cost = label(n, 'Cost');
                const duration = label(n, 'Duration');
                const reqHeader = label(n, 'RequirementsHeader');
                const actionBtn = button(n, 'ActionButton');
                const actionText = label(actionBtn, 'ActionButtonText');
                const actionStatus = label(n, 'ActionStatus');
                const stageTabs = child(n, 'StageTabs');
                const stageButtons = Array.from({ length: 6 }, (_, i) => button(stageTabs, `StageTab_${i}`));
                const prereqs = Array.from({ length: 4 }, (_, i) => button(n, `Prereq_${i}`));
                size(n, w, h);
                size(child(n, 'DrawerBackground'), w, h);
                titleLabel.string = stage.name;
                closeBtn.on(Node.EventType.TOUCH_END, () => { selectedStageId = null; render(); });
                tier.string = `T${stage.tier} · ${STATUS_TEXT[stage.state]}`;
                tier.color = STATUS[stage.state];
                effect.string = stage.effect;
                cost.string = `花费  ${stage.costText}`;
                duration.string = `时长  ${stage.durationText}${stage.remainingSec === null ? '' : ` · 剩余 ${timeText(stage.remainingSec)}`}`;
                detailRemaining = duration;
                const group = selectedGroup();
                const stages = group?.stageIds ?? [stage.id];
                stageButtons.forEach((b, i) => {
                    const id = stages[i];
                    b.active = !!id;
                    if (!id) return;
                    const sub = model.stages.find(s => s.id === id);
                    label(b, `StageTab_${i}Text`).string = `${i + 1}${sub?.state === 'DONE' ? '✓' : ''}`;
                    (b.getComponent(Sprite) as unknown as { color: Color }).color = id === stage.id ? GOLD : MUTED;
                    b.on(Node.EventType.TOUCH_END, () => selectStage(id));
                });
                const requirements: Array<{ text: string; stageId?: string }> = stage.missing.map(dep => ({
                    text: `› ${dep.name}（${STATUS_TEXT[dep.state]}）`, stageId: dep.id,
                }));
                if (stage.requiredLibraryLevel > model.libraryLevel)
                    requirements.push({ text: `需图书馆 Lv${stage.requiredLibraryLevel}（当前 Lv${model.libraryLevel}）` });
                if (stage.missingBuilding) requirements.push({ text: `需 ${stage.missingBuilding}` });
                reqHeader.string = requirements.length ? '尚未满足的条件' : '前置条件已满足';
                reqHeader.color = requirements.length ? GOLD : GREEN;
                prereqs.forEach((b, i) => {
                    const r = requirements[i];
                    b.active = !!r;
                    if (!r) return;
                    label(b, `Prereq_${i}Text`).string = r.text;
                    b.getComponent(Button)!.interactable = !!r.stageId;
                    if (r.stageId) b.on(Node.EventType.TOUCH_END, () => selectStage(r.stageId!, true));
                });
                const isResearch = stage.action === 'research';
                const isCancel = stage.action === 'cancel' && stage.queueId !== null;
                actionBtn.active = isResearch || isCancel;
                actionStatus.node.active = !actionBtn.active;
                if (isResearch) {
                    actionText.string = '开始研发';
                    (actionBtn.getComponent(Sprite) as unknown as { color: Color }).color = GREEN;
                    actionBtn.on(Node.EventType.TOUCH_END, () => options.onResearch(stage.id));
                } else if (isCancel) {
                    actionText.string = '取消研发';
                    (actionBtn.getComponent(Sprite) as unknown as { color: Color }).color = RED;
                    const queueId = stage.queueId!;
                    actionBtn.on(Node.EventType.TOUCH_END, () => options.onCancel(queueId));
                } else {
                    actionStatus.string = stage.state === 'DONE' ? '研究完成 · 效果已生效'
                        : stage.state === 'RESEARCHING' ? '研究中 · 完成后自动生效' : '满足条件后可以研发';
                }
                n.name = 'TechDetailDrawer';
                n.setPosition(x - w, y);
                root.addChild(n);
                detail = n; drawerX = x; drawerY = y; drawerW = w; drawerEnter = 0;
            } catch (error) { n.destroy(); throw error; }
        };
        const render = (): void => {
            if (stageF) gesture.reset();
            slotsRoot.destroyAllChildren();
            slots.clear(); cardGlows.length = 0;
            if (graphCanvas) { graphCanvas.destroy(); graphCanvas = null; }
            if (detail) { detail.destroy(); detail = null; }
            detailRemaining = null;
            title.string = model.title;
            const top = full.h / 2 - HUD_RESERVED;
            const topY = top - TITLE_H / 2;
            size(backdrop, width, full.h - HUD_RESERVED);
            size(child(root, 'Title'), Math.max(140, width - 240), TITLE_H);
            title.node.setPosition(-width / 2 + 24 + Math.max(140, width - 240) / 2, topY);
            close.setPosition(width / 2 - 78, topY);
            slotsRoot.setPosition(0, top - TITLE_H - 4 - (SLOTS_H - 12) / 2);
            const slotW = Math.min(300, (width - 90) / Math.max(1, model.slots.length));
            model.slots.forEach((slot, idx) => {
                const n = instantiate(prefabs.slot);
                try {
                    const bg = sprite(n, 'SlotBackground');
                    const name = label(n, 'SlotName');
                    const remaining = label(n, 'SlotRemaining');
                    const glow = child(n, 'ResearchGlow');
                    if (!glow.getComponent(UIOpacity)) throw new Error('[StageE] slot ResearchGlow missing UIOpacity');
                    size(n, slotW, SLOTS_H - 12);
                    size(child(n, 'SlotBackground'), slotW, SLOTS_H - 12);
                    n.name = `TechSlot_${slot.index}`;
                    n.setPosition(-width / 2 + 26 + slotW / 2 + idx * (slotW + 12), 0);
                    (bg as unknown as { color: Color }).color = slot.unlocked ? GOLD : MUTED;
                    name.string = !slot.unlocked ? `🔒 研发槽 ${slot.index} · 图书馆 Lv${slot.unlockLibraryLevel} 解锁`
                        : slot.techId === null ? `＋ 研发槽 ${slot.index} · 空闲（点击选择）`
                            : `◆ 研发槽 ${slot.index} · ${slot.techName}`;
                    remaining.string = !slot.unlocked ? `当前图书馆 Lv${model.libraryLevel}`
                        : slot.techId === null ? '可启动研发' : timeText(slot.remainingSec);
                    remaining.color = slot.unlocked ? GREEN : MUTED;
                    glow.active = slot.unlocked && slot.techId !== null;
                    button(n, 'SlotBackground').on(Node.EventType.TOUCH_END, () => {
                        if (!slot.unlocked) { showToast(`研发槽 ${slot.index} 需图书馆 Lv${slot.unlockLibraryLevel}`); return; }
                        if (slot.techId === null) selectTree(null);
                        else selectStage(slot.techId, true);
                    });
                    slotsRoot.addChild(n);
                    slots.set(slot.index, { remaining, glow, node: n });
                } catch (error) { n.destroy(); throw error; }
            });
            treesRoot.setPosition(0, top - TITLE_H - 4 - SLOTS_H - TREES_H / 2);
            const tabW = Math.min(250, (width - 32 - 8 * Math.max(0, model.trees.length - 1)) / Math.max(1, model.trees.length));
            if (model.trees.length > tabs.length) throw new Error('[StageE] insufficient editable TreeTab nodes');
            tabs.forEach((tab, idx) => {
                const tree = model.trees[idx];
                tab.active = !!tree;
                if (!tree) return;
                size(tab, tabW, 43);
                tab.setPosition(-width / 2 + 16 + tabW / 2 + idx * (tabW + 8), 0);
                label(tab, `TreeTab_${idx}Text`).string = `${tree.name}  ${tree.doneCount}/${tree.totalCount}`
                    + (model.libraryLevel < tree.requiredLibraryLevel ? ' 🔒' : '');
                (tab.getComponent(Sprite) as unknown as { color: Color }).color = selectedTreeId === tree.id ? GOLD : MUTED;
                // Event handlers on stable prefab buttons: clear previous callbacks before rebind.
                (tab as unknown as { off(event: string): void }).off(Node.EventType.TOUCH_END);
                tab.on(Node.EventType.TOUCH_END, () => selectTree(tree.id));
            });
            const treeY = top - TITLE_H - 4 - SLOTS_H - TREES_H / 2;
            const graphTop = treeY - TREES_H / 2 - 7;
            const graphBottom = -full.h / 2 + 12;
            viewportH = Math.max(180, graphTop - graphBottom);
            const stage = selected();
            const hasDetail = !!stage;
            const detailW = hasDetail ? Math.min(DETAIL_W, width * .42) : 0;
            viewportW = width - 24 - detailW;
            const viewportX = detailW / 2;
            const viewportY = (graphTop + graphBottom) / 2;
            size(viewport, viewportW, viewportH);
            size(graphBg, viewportW, viewportH);
            viewport.setPosition(viewportX, viewportY);
            graphHint.active = selectedTreeId === null;
            graphLegend.active = selectedTreeId === null;
            if (hasDetail) drawDetail(detailW - 8, viewportH, -width / 2 + detailW / 2 + 10, viewportY);
            if (selectedTreeId !== null) {
                const groups = model.groups.filter(g => g.treeId === selectedTreeId);
                const graph = graphLayout(groups, viewportW, viewportH);
                worldW = graph.worldW; worldH = graph.worldH;
                const canvas = new Node('TechGraphCanvas');
                canvas.layer = Layers.Enum.UI_2D;
                canvas.addComponent(UITransform).setContentSize(worldW, worldH);
                viewport.addChild(canvas);
                graphCanvas = canvas;
                const edges = new Node('TechGraphEdges');
                edges.layer = Layers.Enum.UI_2D;
                edges.addComponent(UITransform).setContentSize(worldW, worldH);
                canvas.addChild(edges);
                const g = edges.addComponent(Graphics);
                g.strokeColor = new Color(110, 134, 153, 225);
                g.lineWidth = 2;
                for (const group of groups) {
                    const to = graph.coords.get(group.id);
                    if (!to) continue;
                    for (const req of group.requiresGroups) {
                        const from = graph.coords.get(req);
                        if (!from) continue;
                        const middle = from.x + (to.x - from.x) / 2;
                        g.moveTo(from.x + CARD_W / 2, from.y);
                        g.lineTo(middle, from.y);
                        g.lineTo(middle, to.y);
                        g.lineTo(to.x - CARD_W / 2, to.y);
                        if (!stageF) g.stroke();
                    }
                }
                // One Graphics stroke submits the complete same-colored DAG path.
                if (stageF) g.stroke();
                for (const group of groups) {
                    const point = graph.coords.get(group.id)!;
                    const card = instantiate(prefabs.card);
                    try {
                        const hit = button(card, 'CardBackground');
                        label(card, 'GroupName').string = group.name;
                        label(card, 'GroupState').string = `T${group.tier} · ${STATUS_TEXT[group.state]}`;
                        label(card, 'GroupState').color = STATUS[group.state];
                        label(child(card, 'ProgressBadge'), 'ProgressText').string = `${group.doneCount}/${group.totalCount}`;
                        (sprite(card, 'StatusStrip') as unknown as { color: Color }).color = selectedGroup()?.id === group.id ? GOLD : STATUS[group.state];
                        const glow = child(card, 'ResearchGlow');
                        if (!glow.getComponent(UIOpacity)) throw new Error('[StageE] card ResearchGlow missing UIOpacity');
                        glow.active = group.state === 'RESEARCHING';
                        if (glow.active) cardGlows.push(glow);
                        card.name = `TechGroup_${group.id}`;
                        card.setPosition(point.x, point.y);
                        hit.on(Node.EventType.TOUCH_END, () => {
                            if (didDrag) return;
                            const next = group.stageIds.find(id => model.stages.find(s => s.id === id)?.state !== 'DONE');
                            selectStage(next ?? group.stageIds[group.stageIds.length - 1]);
                        });
                        canvas.addChild(card);
                    } catch (error) { card.destroy(); throw error; }
                }
                if (panX === 0 && panY === 0 && zoom === 1) {
                    panX = Math.max(0, (worldW - viewportW) / 2);
                    panY = -Math.max(0, (worldH - viewportH) / 2);
                }
                updatePan();
            }
            const toolsY = viewportY - viewportH / 2 + 22;
            const toolbar = [zoomIn, zoomOut, reset];
            toolbar.forEach((n, i) => { n.active = selectedTreeId !== null; n.setPosition(width / 2 - [108, 66, 19][i], toolsY); });
            size(toast, Math.min(550, width - 50), 46);
            toast.setPosition(0, -full.h / 2 + 44);
        };
        const resize = (): boolean => {
            const bounds = getFortressVisibleBounds(full);
            root.setPosition((bounds.left + bounds.right) / 2 - fullCenterX, 0);
            if (Math.abs(bounds.width - width) < .01) return false;
            width = bounds.width;
            size(root, width, full.h);
            return true;
        };
        close.on(Node.EventType.TOUCH_END, onClose);
        const applyZoom = (value: number, anchor = { x: 0, y: 0 }): void => {
            const next = zoomGraphAt({ panX, panY, zoom }, value, anchor);
            zoom = next.zoom; panX = next.panX; panY = next.panY; updatePan();
        };
        zoomIn.on(Node.EventType.TOUCH_END, () => {
            if (stageF) applyZoom(zoom + .1);
            else { zoom = Math.min(1.5, zoom + .1); updatePan(); }
        });
        zoomOut.on(Node.EventType.TOUCH_END, () => {
            if (stageF) applyZoom(zoom - .1);
            else { zoom = Math.max(.65, zoom - .1); updatePan(); }
        });
        reset.on(Node.EventType.TOUCH_END, () => { zoom = 1; panX = 0; panY = 0; gesture.reset(); render(); });
        const pointOf = (event: any): { x: number; y: number } | null =>
            typeof event?.getUILocation === 'function' ? event.getUILocation() : null;
        // Creator 3.8.8 Touch.getUILocation() has ALREADY divided by
        // view.getScaleX/Y (see TacticalCoordinateMapper in this project).
        // Multiplying by full.h / physicalHeight a second time would make
        // tablet pinch/drag artificially slow. Only subtract the visible
        // FIXED_HEIGHT UI viewport's centre and the graph viewport offset.
        const pointToGraph = (p: { x: number; y: number }): { x: number; y: number } => {
            const engineView = cocos.view as typeof cocos.view & {
                getViewportRect?: () => { width: number; height: number };
                getScaleX?: () => number;
                getScaleY?: () => number;
            };
            const viewportRect = engineView.getViewportRect?.();
            const sx = engineView.getScaleX?.();
            const sy = engineView.getScaleY?.();
            const visibleW = viewportRect && sx && sx > 0 ? viewportRect.width / sx : width;
            const visibleH = viewportRect && sy && sy > 0 ? viewportRect.height / sy : full.h;
            const pos = (viewport as Node & { getPosition(): { x: number; y: number } }).getPosition();
            return { x: p.x - visibleW / 2 - pos.x, y: p.y - visibleH / 2 - pos.y };
        };
        const activeTouches = (event: any): GraphTouch[] => {
            const raw = typeof event?.getAllTouches === 'function' ? event.getAllTouches()
                : typeof event?.getTouches === 'function' ? event.getTouches() : null;
            if (Array.isArray(raw)) return raw.filter(t => typeof t?.getUILocation === 'function')
                .map((t, index) => ({ id: typeof t.getID === 'function' ? t.getID() : index,
                    ...pointToGraph(t.getUILocation()) }));
            const point = pointOf(event);
            return point ? [{ id: 0, ...pointToGraph(point) }] : [];
        };
        viewport.on(Node.EventType.TOUCH_START, (e: any) => {
            if (stageF) { gesture.start(activeTouches(e)); didDrag = gesture.suppressTap; }
            else { lastPoint = pointOf(e); didDrag = false; }
        });
        viewport.on(Node.EventType.TOUCH_MOVE, (e: any) => {
            if (stageF) {
                const next = gesture.move(activeTouches(e), { panX, panY, zoom });
                panX = next.panX; panY = next.panY; zoom = next.zoom;
                didDrag = gesture.suppressTap;
                updatePan();
                return;
            }
            const p = pointOf(e);
            if (!p || !lastPoint) return;
            const dx = p.x - lastPoint.x, dy = p.y - lastPoint.y;
            if (Math.abs(dx) + Math.abs(dy) > 2) didDrag = true;
            panX += dx; panY += dy; lastPoint = p; updatePan();
        });
        const endGesture = (e: any): void => {
            if (stageF) { gesture.end(activeTouches(e)); didDrag = gesture.suppressTap; }
            else lastPoint = null;
        };
        viewport.on(Node.EventType.TOUCH_END, endGesture);
        viewport.on(Node.EventType.TOUCH_CANCEL, () => {
            if (stageF) { gesture.end([]); didDrag = gesture.suppressTap; }
            else lastPoint = null;
        });
        viewport.on(Node.EventType.MOUSE_WHEEL, (event: any) => {
            const wheel = typeof event?.getScrollY === 'function' ? event.getScrollY() : 0;
            if (wheel !== 0) {
                if (stageF) {
                    const point = pointOf(event);
                    applyZoom(zoom + (wheel > 0 ? .1 : -.1), point ? pointToGraph(point) : { x: 0, y: 0 });
                } else { zoom = Math.max(.65, Math.min(1.5, zoom + (wheel > 0 ? .1 : -.1))); updatePan(); }
            }
        });
        resize();
        render();
        const structureOf = (m: TechWorkspaceModel): string => m.stages.map(s => `${s.id}:${s.state}:${s.action}`).join('|')
            + m.slots.map(s => `${s.index}:${s.unlocked}:${s.techId}`).join('|')
            + m.trees.map(t => `${t.id}:${t.doneCount}`).join('|');
        return {
            root,
            tick(dt: number): void {
                if (resize()) render();
                if (detail && drawerEnter < 1) {
                    drawerEnter = Math.min(1, drawerEnter + dt / .22);
                    const ease = 1 - Math.pow(1 - drawerEnter, 3);
                    detail.setPosition(drawerX - drawerW * (1 - ease), drawerY);
                }
                // Stage F caps opacity writes at 20 Hz. At 60/120 FPS this
                // avoids redundant component mutations while preserving the
                // existing slow, gold breathing effect and authority state.
                pulseTime += dt;
                pulseAccumulator += dt;
                if (!stageF || pulseAccumulator >= .05) {
                    if (stageF) pulseAccumulator %= .05;
                    const alpha = Math.round(140 + 100 * (.5 + .5 * Math.sin(pulseTime * 5)));
                    if (alpha !== lastGlowAlpha) {
                        lastGlowAlpha = alpha;
                        for (const glow of cardGlows) glow.getComponent(UIOpacity)!.opacity = alpha;
                        for (const slot of slots.values()) if (slot.glow.active) slot.glow.getComponent(UIOpacity)!.opacity = alpha;
                    }
                }
                if (toast.active) {
                    toastTime += dt;
                    if (toastTime >= 2) toast.active = false;
                    else if (toastTime > 1.5) toastOpacity.opacity = Math.round((2 - toastTime) * 510);
                }
                if (closing) {
                    closeTime += dt;
                    rootOpacity.opacity = Math.max(0, Math.round(255 * (1 - closeTime / .16)));
                    if (closeTime >= .16) closed = true;
                }
            },
            setModel(next: TechWorkspaceModel): void {
                const before = structureOf(model);
                model = next;
                if (before !== structureOf(model)) { render(); return; }
                for (const slot of model.slots) {
                    const target = slots.get(slot.index);
                    if (target && slot.techId !== null) {
                        const text = timeText(slot.remainingSec);
                        if (target.remaining.string !== text) target.remaining.string = text;
                    }
                }
                const stage = selected();
                if (stage && detailRemaining) {
                    const text = `时长  ${stage.durationText}`
                        + (stage.remainingSec === null ? '' : ` · 剩余 ${timeText(stage.remainingSec)}`);
                    if (detailRemaining.string !== text) detailRemaining.string = text;
                }
            },
            showToast,
            beginSlideOut(): void { closing = true; closeTime = 0; },
            isSlideOutDone(): boolean { return closed; },
            destroy(): void { root.destroyAllChildren(); root.destroy(); },
        };
    } catch (error) {
        root.destroyAllChildren();
        root.destroy();
        throw error;
    }
}
