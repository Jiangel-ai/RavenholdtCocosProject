/**
 * Stage F opt-in, lightweight press feedback for existing editor-authored
 * Buttons. Does not replace Cocos Button, alter click routing or allocate
 * tweens. Scales the hit surface only while pressed and restores on cancel.
 */
import { Node, sys } from 'cc';

const KEY = 'ravenholdt.fortress.stageF';
const PRESS_SCALE = 0.96;
const bound = new WeakSet<Node>();

export function bindFortressPressFeedback(node: Node): void {
    if (sys.localStorage.getItem(KEY) !== '1' || bound.has(node)) return;
    bound.add(node);
    let original: { x: number; y: number; z: number } | null = null;
    node.on(Node.EventType.TOUCH_START, () => {
        if (original || !node.active) return;
        const scale = (node as Node & { getScale(): { x: number; y: number; z: number } }).getScale();
        original = { x: scale.x, y: scale.y, z: scale.z };
        node.setScale(scale.x * PRESS_SCALE, scale.y * PRESS_SCALE, scale.z);
    });
    const restore = (): void => {
        if (!original) return;
        node.setScale(original.x, original.y, original.z);
        original = null;
    };
    node.on(Node.EventType.TOUCH_END, restore);
    node.on(Node.EventType.TOUCH_CANCEL, restore);
}
