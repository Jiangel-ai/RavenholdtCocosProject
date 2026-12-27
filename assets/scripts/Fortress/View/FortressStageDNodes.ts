/** Stage D prefab validation: no silent fallback to a partially bound UI tree. */
import { Button, Label, Node, Sprite } from 'cc';
import { bindFortressPressFeedback } from './FortressPressFeedback';

export function child(parent: Node, name: string): Node {
    const n = parent.children.find(n => n.name === name);
    if (!n) throw new Error(`[StageD] ${parent.name} missing editable child ${name}`);
    return n;
}
export function label(parent: Node, name: string): Label {
    const n = child(parent, name);
    const l = n.getComponent(Label);
    if (!l) throw new Error(`[StageD] ${parent.name}/${name} missing Label`);
    return l;
}
export function sprite(node: Node): Sprite {
    const s = node.getComponent(Sprite);
    if (!s) throw new Error(`[StageD] ${node.name} missing Sprite`);
    return s;
}
export function button(node: Node): Button {
    const b = node.getComponent(Button);
    if (!b) throw new Error(`[StageD] ${node.name} missing Button`);
    bindFortressPressFeedback(node);
    return b;
}
/** Reads the prefab-authored X coordinate. Runtime changes only the Y during expansion. */
export function localX(node: Node): number {
    return (node as unknown as { getPosition: () => { x: number } }).getPosition().x;
}
