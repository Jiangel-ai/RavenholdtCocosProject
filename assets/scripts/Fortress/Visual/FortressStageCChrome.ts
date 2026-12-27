/**
 * Stage C1/C2/C3: editor-authored chrome prefabs, data-only runtime binding.
 *
 * No UI geometry is created by this module: all Sprite, Label, Button and
 * UITransform components already exist in the three editable .prefab assets.
 * The adapter only binds actions, updates text/visibility and places each
 * prefab's ROOT inside the Stage B.2 responsive viewport. Child coordinates
 * and styles remain under the control of Cocos Creator's Inspector.
 *
 * C4 will remove the hidden legacy chrome creation from FortressHomeView.
 */
import { Button, Color, Label, Node } from 'cc';
import type { ChromeModel, HotspotsDocument, HudCell, RailItemView } from '../FortressContracts';
import type { FortressAdaptivePlan } from './FortressAdaptiveLayout';
import { bindFortressPressFeedback } from '../View/FortressPressFeedback';
import {FORTRESS_DOCK_ORDER_RH,planSevenDockRH} from './FortressSevenDockLayout';

const STAMINA_KEY = 'stamina';
const QUEUE_KEY = 'queue';
const CAP_SEPARATOR = '/';
const EMPTY_VALUE = '—';
const PENDING_PREFIX = ' +';
const COLOR_NORMAL = new Color(232, 226, 212, 255);
const COLOR_MUTED = new Color(150, 158, 168, 255);
const COLOR_CAP = new Color(255, 107, 90, 255);

function requireChild(parent: Node, name: string): Node {
    const child = parent.children.find(node => node.name === name);
    if (!child) throw new Error(`[StageC] ${parent.name} missing editable node ${name}`);
    return child;
}
function requireLabel(parent: Node, name: string): Label {
    const label = requireChild(parent, name).getComponent(Label);
    if (!label) throw new Error(`[StageC] ${parent.name}/${name} missing Label`);
    return label;
}
function requireButton(node: Node): Button {
    const button = node.getComponent(Button);
    if (!button) throw new Error(`[StageC] ${node.name} missing Button`);
    bindFortressPressFeedback(node);
    return button;
}

export interface FortressChromeStageC {
    readonly hud: Node;
    readonly rail: Node;
    readonly dock: Node;
    applyViewport(plan: FortressAdaptivePlan, safeInsets?:{left:number;right:number;top:number;bottom:number}): void;
    refresh(model: ChromeModel, queueBusyRatio: number, pendingCount: number): void;
    destroy(): void;
}

/**
 * Called only when all three prefab loads have succeeded. Fail fast on
 * missing nodes rather than silently showing blank resource values.
 */
export function bindFortressChromeStageC(
    hud: Node,
    rail: Node,
    dock: Node,
    hotspots: HotspotsDocument,
    onChromeTap: (key: string) => void,
    onShopTap: (page: string, resourceKey: string) => void,
    onDockTap: (entryId: string) => void,
): FortressChromeStageC {
    const chrome = hotspots.screenChrome;
    if (!chrome) throw new Error('[StageC] hotspots.screenChrome missing');
    const top = chrome.topBar;
    const level = requireLabel(requireChild(hud, 'LevelBadge'), 'LevelValue');
    const chipBindings = new Map<string, {
        value: Label; glyph: Label; button: Button; node: Node;
    }>();
    const chipRoutes = new Map<string, string | null>();
    for (const slot of top.resources.concat(top.reserved)) {
        const node = requireChild(hud, 'Chip_' + slot.key);
        const icon = requireChild(node, 'Icon_' + slot.key);
        const value = requireLabel(node, 'Value_' + slot.key);
        const glyph = requireLabel(icon, 'Glyph_' + slot.key);
        const button = requireButton(node);
        chipBindings.set(slot.key, { value, glyph, button, node });
        chipRoutes.set(slot.key, slot.placeholder ? null : top.shopRoute.page);
        button.interactable = !slot.placeholder;
        node.on(Node.EventType.TOUCH_END, () => {
            const page = chipRoutes.get(slot.key);
            if (page) onShopTap(page, slot.key);
        });
    }
    requireButton(requireChild(hud, 'Backdrop')); // block touches through the gaps
    requireButton(requireChild(rail, 'Backdrop'));

    const slots = chrome.leftRail.items.map((_, index) => {
        const node = requireChild(rail, 'Slot_' + index);
        const text = requireLabel(node, 'Text_' + index);
        requireButton(node);
        return { node, text, key: '' };
    });
    if (slots.length === 0) throw new Error('[StageC] rail requires at least one editable slot');
    let railPage = 0;
    let railModel: RailItemView[] = [];
    const up = requireChild(rail, 'PageUp');
    const down = requireChild(rail, 'PageDown');
    requireButton(up); requireButton(down);
    const renderRail = (): void => {
        // When paging is required, reserve the bottom slot's area for arrows.
        const capacity = railModel.length > slots.length ? Math.max(1, slots.length - 1) : slots.length;
        const pages = Math.max(1, Math.ceil(railModel.length / capacity));
        railPage = Math.max(0, Math.min(railPage, pages - 1));
        slots.forEach((slot, index) => {
            const item = index < capacity ? railModel[railPage * capacity + index] : undefined;
            slot.node.active = !!item;
            slot.key = item?.key ?? '';
            if (item) slot.text.string = item.label + (item.badge > 0 ? ` ${item.badge}` : '');
        });
        up.active = pages > 1;
        down.active = pages > 1;
        requireButton(up).interactable = railPage > 0;
        requireButton(down).interactable = railPage < pages - 1;
    };
    slots.forEach(slot => slot.node.on(Node.EventType.TOUCH_END, () => {
        if (slot.key) onChromeTap(slot.key);
    }));
    up.on(Node.EventType.TOUCH_END, () => {
        if (railPage > 0) { railPage--; renderRail(); }
    });
    down.on(Node.EventType.TOUCH_END, () => {
        const capacity = railModel.length > slots.length ? Math.max(1, slots.length - 1) : slots.length;
        if (railPage + 1 < Math.ceil(railModel.length / capacity)) { railPage++; renderRail(); }
    });

    const dockEntries = hotspots.meta.constraints.dockHitAreas as {
        hitY: number; hitH: number; visualY: number;
        buttonInner: { padTop: number; iconH: number; gap: number; labelH: number };
        entries: ReadonlyArray<{ id: string; x: number; w: number }>;
    };
    const dockLabels = new Map<string, Label>();
    for (const entry of dockEntries.entries) {
        const node = requireChild(dock, 'Button_' + entry.id);
        requireButton(node);
        dockLabels.set(entry.id, requireLabel(node, 'Text_' + entry.id));
        node.on(Node.EventType.TOUCH_END, () => onDockTap(entry.id));
    }
    // Two feature entries are part of the SAME editable dock prefab; never overlay Canvas buttons.
    for(const feature of ['heroes','bag'] as const){
        const node=requireChild(dock,'Button_'+feature);
        requireButton(node);
        requireLabel(node,'Text_'+feature);
        node.on(Node.EventType.TOUCH_END,()=>onDockTap(feature));
    }
    const busy = requireChild(requireChild(requireChild(dock, 'Button_' + QUEUE_KEY),
        'Icon_' + QUEUE_KEY), 'BusyBar');
    const queueText = dockLabels.get(QUEUE_KEY);
    if (!queueText) throw new Error('[StageC] dock queue label missing');
    const baseQueueText = queueText.string;
    let destroyed = false;

    return {
        hud, rail, dock,
        applyViewport(plan,safeInsets={left:0,right:0,top:0,bottom:0}): void {
            if (destroyed) return;
            const safeLeft=Math.max(0,safeInsets.left),safeRight=Math.max(0,safeInsets.right);
            const safeTop=Math.max(0,safeInsets.top),safeBottom=Math.max(0,safeInsets.bottom);
            const usableWidth=plan.viewportWidth-safeLeft-safeRight;
            const safeCenter=(safeLeft-safeRight)/2;
            const halfHeight = plan.viewportHeight / 2;
            const topInset = 4+safeTop;
            const topInsetX = 12;
            const topScale = Math.min(1, Math.max(0.1,
                (usableWidth - topInsetX * 2) / top.w));
            hud.setScale(topScale, topScale, 1);
            // Root's origin is the top-bar center. It is centered horizontally;
            // all child offsets (including the avatar) are Inspector-editable.
            hud.setPosition(safeCenter, halfHeight - topInset - top.h * topScale / 2);

            const railInset = 10;
            const railWidth = chrome.leftRail.w;
            rail.setScale(1, 1, 1);
            rail.setPosition(-plan.viewportWidth / 2 + safeLeft + railInset + railWidth / 2,
                halfHeight - safeTop - chrome.leftRail.y - chrome.leftRail.h / 2);

            const dockPlan=planSevenDockRH(usableWidth);
            // All seven touch rectangles are laid out in one dock-local coordinate
            // system. Original five buttons retain their serialized visual children.
            for(const id of FORTRESS_DOCK_ORDER_RH){
                const node=requireChild(dock,'Button_'+id);
                node.setPosition(dockPlan.positions[id],0);
            }
            const dockScale=dockPlan.scale;
            const bi = dockEntries.buttonInner;
            const parentCenterY = dockEntries.hitY + dockEntries.hitH / 2;
            const textBandBottomY = dockEntries.visualY + bi.padTop + bi.iconH + bi.gap + bi.labelH;
            const lowestY = Math.max(dockEntries.hitY + dockEntries.hitH, textBandBottomY);
            const bottomInset = 12;
            dock.setScale(dockScale, dockScale, 1);
            dock.setPosition(safeCenter, -halfHeight + safeBottom + bottomInset + (lowestY - parentCenterY) * dockScale);
        },
        refresh(model, queueBusyRatio, pendingCount): void {
            if (destroyed) return;
            level.string = String(model.level);
            const cells: HudCell[] = model.cells.concat(model.reserved);
            for (const cell of cells) {
                const binding = chipBindings.get(cell.key);
                if (!binding) throw new Error('[StageC] missing prefab chip ' + cell.key);
                binding.glyph.string = cell.iconGlyph;
                const placeholder = cell.placeholder || cell.value === null;
                binding.value.string = cell.key === STAMINA_KEY
                    ? `${model.stamina.current}${CAP_SEPARATOR}${model.stamina.cap}`
                    : placeholder ? EMPTY_VALUE
                    : cell.cap === null ? String(cell.value)
                    : `${cell.value}${CAP_SEPARATOR}${cell.cap}`;
                binding.value.color = placeholder ? COLOR_MUTED : cell.atCap ? COLOR_CAP : COLOR_NORMAL;
                binding.glyph.color = placeholder ? COLOR_MUTED : COLOR_NORMAL;
                binding.button.interactable = cell.shopPage !== null && !cell.placeholder;
                chipRoutes.set(cell.key, cell.shopPage);
            }
            railModel = model.rail;
            renderRail();
            const ratio = Math.max(0, Math.min(1, queueBusyRatio));
            busy.active = ratio > 0;
            busy.setScale(ratio, 1, 1);
            // Scale from left edge; child width comes from the prefab itself.
            const queueEntry = dockEntries.entries.find(e => e.id === QUEUE_KEY);
            if (queueEntry) busy.setPosition(-queueEntry.w * (1 - ratio) / 2, 0);
            queueText.string = baseQueueText + (pendingCount > 0 ? PENDING_PREFIX + pendingCount : '');
        },
        destroy(): void { destroyed = true; },
    };
}
