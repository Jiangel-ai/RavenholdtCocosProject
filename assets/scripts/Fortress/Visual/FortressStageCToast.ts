/** Stage C4 editor-authored home toast, shown only when no modal panel is open. */
import { Label, Node, UIOpacity, UITransform } from 'cc';
import type { HotspotsDocument } from '../FortressContracts';
import type { FortressAdaptivePlan } from './FortressAdaptiveLayout';

const HOLD_MS = 2000;
const FADE_MS = 500;
const FULL_OPACITY = 255;

export interface FortressToastStageC {
    readonly root: Node;
    applyViewport(plan: FortressAdaptivePlan): void;
    show(text: string): void;
    tick(dt: number): void;
    destroy(): void;
}

function child(parent: Node, name: string): Node {
    const node = parent.children.find(n => n.name === name);
    if (!node) throw new Error(`[StageC4] ${parent.name} missing editable ${name}`);
    return node;
}

export function bindFortressToastStageC(root: Node, hotspots: HotspotsDocument): FortressToastStageC {
    const label = child(root, 'Message').getComponent(Label);
    const opacity = root.getComponent(UIOpacity);
    const transform = root.getComponent(UITransform);
    const background = child(root, 'Backdrop').getComponent(UITransform);
    if (!label || !opacity || !transform || !background) {
        throw new Error('[StageC4] toast prefab must contain Message Label, Backdrop UITransform and root UIOpacity/UITransform');
    }
    const dock = hotspots.meta.constraints.dockHitAreas as {
        hitY: number; hitH: number;
        buttonInner: { visualY: number; padTop: number; iconH: number; gap: number; labelH: number };
        entries: ReadonlyArray<{ x: number; w: number }>;
    };
    if (!dock.entries.length) throw new Error('[StageC4] dock entries required for toast positioning');
    const dockWidth = Math.max(...dock.entries.map(e => e.x + e.w))
        - Math.min(...dock.entries.map(e => e.x));
    let elapsed = 0;
    let destroyed = false;
    root.active = false;
    return {
        root,
        applyViewport(plan): void {
            if (destroyed) return;
            const horizontalInset = 16;
            const dockScale = Math.min(1, Math.max(0.1,
                (plan.viewportWidth - horizontalInset * 2) / dockWidth));
            const textBottom = dock.buttonInner.visualY + dock.buttonInner.padTop
                + dock.buttonInner.iconH + dock.buttonInner.gap + dock.buttonInner.labelH;
            const dockBottom = Math.max(dock.hitY + dock.hitH, textBottom);
            const bottomInset = 12;
            // Exactly above the top edge of the dock's interactive region.
            const dockTop = -plan.viewportHeight / 2 + bottomInset
                + (dockBottom - dock.hitY) * dockScale;
            root.setScale(dockScale, dockScale, 1);
            root.setPosition(0, dockTop + transform.contentSize.height * dockScale / 2);
        },
        show(message): void {
            if (destroyed) return;
            label.string = message;
            elapsed = 0;
            opacity.opacity = FULL_OPACITY;
            root.active = true;
        },
        tick(dt): void {
            if (destroyed || !root.active) return;
            elapsed += dt * 1000;
            if (elapsed >= HOLD_MS) {
                root.active = false;
                elapsed = 0;
                return;
            }
            const fadeStart = HOLD_MS - FADE_MS;
            if (elapsed > fadeStart) {
                opacity.opacity = FULL_OPACITY * (1 - (elapsed - fadeStart) / FADE_MS);
            }
        },
        destroy(): void { destroyed = true; },
    };
}
