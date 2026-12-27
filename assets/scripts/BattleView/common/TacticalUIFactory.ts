import { Node, UITransform, Layers, Graphics, Label, Color, Button } from 'cc';
import type { TacticalPoint } from '../input/TacticalGeometry';
import { C } from './TacticalUITheme';

/** P2: explicit node/UI creation service. Preserves the legacy TOUCH_END behavior.
 * Switching all buttons to native Button belongs to a separately tested P7 change.
 */
export class TacticalUIFactory {
    constructor(private readonly getHud: () => Node,
        private readonly toLocal: (event?: { getUILocation?: () => TacticalPoint }) => TacticalPoint | null,
        private readonly blocked: () => boolean = () => false) {}
    isInputBlocked():boolean {return this.blocked();}

    node(name: string, parent: Node, w: number, h: number): Node {
        const n = new Node(name); n.parent = parent; n.layer = Layers.Enum.UI_2D;
        n.addComponent(UITransform).setContentSize(w, h); return n;
    }
    rect(parent: Node, name: string, x: number, y: number, w: number, h: number,
        fill: Color, border?: Color): Node {
        const n = this.node(name, parent, w, h); n.setPosition(x, y);
        const g = n.addComponent(Graphics); g.fillColor = fill;
        g.rect(-w / 2, -h / 2, w, h); g.fill();
        if (border) { g.strokeColor = border; g.lineWidth = 1.5; g.rect(-w / 2, -h / 2, w, h); g.stroke(); }
        return n;
    }
    label(parent: Node, name: string, value: string, x: number, y: number,
        w: number, h: number, size = 13, color = C.text): Node {
        const n = this.node(name, parent, w, h); n.setPosition(x, y);
        const label = n.addComponent(Label); label.string = value; label.fontSize = size;
        label.lineHeight = Math.round(size * 1.3); label.color = color;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.overflow = Label.Overflow.SHRINK;
        return n;
    }
    /** Native Cocos Button owns the press/release/cancel lifecycle.
     * The geometrical hit area is the existing UITransform rectangle; replacing
     * the handler must not resize or move any UI node.
     */
    private installButton(node: Node, callback: () => void, enabled: boolean): void {
        const button = node.addComponent(Button);
        button.transition = Button.Transition.NONE;
        button.interactable = enabled;
        if (enabled) node.on(Button.EventType.CLICK, () => { if (!this.blocked()) callback(); }, this);
    }
    button(name: string, caption: string, x: number, y: number, w: number,
        callback: () => void, enabled = true, fill = C.panel): Node {
        const n = this.rect(this.getHud(), name, x, y, w, 36, enabled ? fill : C.blocked, C.border);
        this.label(n, name + 'Label', caption, 0, 0, w - 8, 32, 13, enabled ? C.text : C.muted);
        this.installButton(n, callback, enabled);
        return n;
    }
    roundButton(name: string, caption: string, x: number, y: number, diameter: number,
        callback: () => void, enabled: boolean, color: Color): Node {
        const n = this.node(name, this.getHud(), diameter, diameter); n.setPosition(x, y);
        const g = n.addComponent(Graphics);
        g.fillColor = enabled ? color : C.blocked;
        g.circle(0, 0, diameter / 2 - 2); g.fill();
        g.strokeColor = enabled ? C.gold : C.border; g.lineWidth = 2;
        g.circle(0, 0, diameter / 2 - 2); g.stroke();
        this.label(n, name + 'Label', caption, 0, 0, diameter - 9, diameter - 9,
            diameter >= 90 ? 24 : 11, enabled ? C.text : C.muted);
        this.installButton(n, callback, enabled);
        return n;
    }
    panelButton(parent: Node, name: string, caption: string, x: number, y: number, w: number,
        callback: () => void, enabled = true, fill = C.panel): Node {
        const n = this.rect(parent, name, x, y, w, 34, enabled ? fill : C.blocked, C.border);
        this.label(n, name + 'Label', caption, 0, 0, w - 8, 30, 11, enabled ? C.text : C.muted);
        this.installButton(n, callback, enabled);
        return n;
    }
    pager(parent: Node, prefix: string, x: number, y: number, height: number,
        page: number, pages: number, onPage: (next: number) => void): void {
        const track = this.rect(parent, prefix + 'Track', x, y, 10, height, C.blocked, C.border);
        const thumbH = Math.max(15, height / pages);
        const thumbY = y + height / 2 - thumbH / 2 - (pages <= 1 ? 0 : page * (height - thumbH) / (pages - 1));
        const thumb = this.rect(parent, prefix + 'Thumb', x, thumbY, 9, thumbH, C.gold);
        const jump = (event: any): void => {
            const point = this.toLocal(event);
            if (!point) return;
            const parentY = (parent as Node & { position: { y: number } }).position.y;
            const ratio = Math.max(0, Math.min(1, (parentY + y + height / 2 - point.y) / height));
            if (!this.blocked()) onPage(Math.round(ratio * (pages - 1)));
        };
        track.on(Node.EventType.TOUCH_END, jump, this);
        thumb.on(Node.EventType.TOUCH_END, jump, this);
        parent.on(Node.EventType.MOUSE_WHEEL, (event: any) => {
            const delta = event?.getScrollY?.() ?? 0;
            if (delta && !this.blocked()) onPage(Math.max(0, Math.min(pages - 1, page + (delta < 0 ? 1 : -1))));
        }, this);
    }
}
