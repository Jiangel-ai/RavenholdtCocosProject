/**
 * tests/cc-runtime-stub.ts · **运行时** cc 桩（headless View 层测试专用）
 *
 * 为什么需要它：`tests/cc-unified-shim.d.ts` 是**冻结的类型桩**（属于「原仓库 224 文件零写入」红线，
 * 一个字节都不许改），它只声明 `.d.ts`，运行时并不存在 `cc` 模块。于是门禁 [13] `typecheck:view`
 * 只能证明 View 层「编得过」，无法证明它「跑得过」——真机走查因此成了唯一证据。
 * 本文件按 *同一份声明面* 提供运行时版本，让真 Contract / State / Simulation / View 能在 Node 里跑。
 *
 * 两条纪律（对应派工要求）：
 *   1. **导出面严格对齐 `cc-unified-shim.d.ts`**：不多一个导出、不少一个导出。下面按 shim 的
 *      声明顺序逐个实现（Input/input/sys/Component/_decorator/JsonAsset/resources/Color/Node/
 *      UITransform/Button/Canvas/Camera/Vec3/Widget/Graphics/Mask/SpriteFrame/Sprite/UIOpacity/
 *      EventTouch/Label/Layers/director/view/find）。
 *   2. **每个方法要么真实现、要么明确抛 `STUB_UNSUPPORTED`**：绝不静默返回 undefined。
 *      放宽成 any 空壳会让断言失去意义——那正是本文件要消灭的盲区。
 *
 * 允许的"记录而非绘制"（派工明文许可，且必须在注释里说明）：
 *   · `Graphics` 的绘制指令（rect/fill/stroke/moveTo/lineTo/circle）只**记录**到 `ops` 数组，
 *     不产生任何像素。这是记录，不是绘制——headless 里没有渲染器。
 *
 * 额外成员（additive，不扩大导出面）：Node.emit/off/getPosition/getScale/removeFromParent/
 * removeAllChildren/__listenerCount、UITransform.width/height/setAnchorPoint、Button.clickEvents、
 * Graphics.ops/clear、Label 的完整枚举、director.__setScene、view.setDesignResolutionSize、
 * input.__emit。这些是**测试探针**的抓手（断言「谁挂在哪个事件上」「点在哪个坐标」必须能读到），
 * 以及 shim 未声明但 cc 确有、且不影响产品语义的访问器。它们不改变任何产品代码路径。
 *
 * 不实现（明确抛错）：`Component.scheduleOnce`（headless 无调度器）、`Widget.updateAlignment`
 * （无布局引擎）。要塞链不调用这两个；真被调用就应当红，而不是静默通过。
 */

declare function require(id: string): any;
declare const __dirname: string;

const fs = require('fs');
const path = require('path');

/**
 * 向上找到含 `assets/resources` 的工程根。
 * 不写死层级：桩会被编译到 `tests/.build-*` 下，而 `.build-*` 的深度可能变（`.build-fortress` /
 * `.build-view-run` 的父目录深度相同，但将来加一层就会静默指错目录）。找不到就抛，不兜底。
 */
function findProjectRoot(start: string): string {
    let dir = start;
    for (let i = 0; i < 8; i++) {
        if (fs.existsSync(path.join(dir, 'assets', 'resources'))) return dir;
        const up = path.dirname(dir);
        if (up === dir) break;
        dir = up;
    }
    throw new Error('STUB: 自 ' + start + ' 向上找不到 assets/resources（无法定位工程根）');
}

const PROJECT_ROOT = findProjectRoot(__dirname);
const RESOURCES_ROOT = path.join(PROJECT_ROOT, 'assets', 'resources');

// ─────────────────────────────────────────────────────────────────────────────
// Input / input
// ─────────────────────────────────────────────────────────────────────────────

/** 输入事件名（值取 cc 的真实字符串常量：触屏是 'touch-move' 这一族，不是驼峰）。 */
export const Input: {
    EventType: {
        TOUCH_MOVE: string; TOUCH_END: string; TOUCH_CANCEL: string;
        MOUSE_MOVE: string; MOUSE_UP: string; MOUSE_LEAVE?: string;
    };
} = {
    EventType: {
        TOUCH_MOVE: 'touch-move',
        TOUCH_END: 'touch-end',
        TOUCH_CANCEL: 'touch-cancel',
        MOUSE_MOVE: 'mouse-move',
        MOUSE_UP: 'mouse-up',
        MOUSE_LEAVE: 'mouse-leave',
    },
};

/** 全局输入监听表（`input.on/off` 真实存下来，`__emit` 供测试触发）。 */
const globalInputHandlers: Array<{ event: string; handler: (event: any) => void; target: unknown }> = [];

export const input: {
    on(event: string, handler: (event: any) => void, target?: unknown): void;
    off(event: string, handler: (event: any) => void, target?: unknown): void;
    /** 测试探针：触发全局输入事件（cc 的 `input` 没有公开 emit，这是桩的 additive 成员）。 */
    __emit(event: string, payload: unknown): number;
} = {
    on(event: string, handler: (event: any) => void, target?: unknown): void {
        globalInputHandlers.push({ event, handler, target });
    },
    off(event: string, handler: (event: any) => void, target?: unknown): void {
        for (let i = globalInputHandlers.length - 1; i >= 0; i--) {
            const h = globalInputHandlers[i];
            if (h.event === event && h.handler === handler && (target === undefined || h.target === target)) {
                globalInputHandlers.splice(i, 1);
            }
        }
    },
    __emit(event: string, payload: unknown): number {
        let hit = 0;
        for (const h of globalInputHandlers.slice()) {
            if (h.event !== event) continue;
            h.handler.call(h.target ?? null, payload);
            hit += 1;
        }
        return hit;
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// sys（localStorage）
// ─────────────────────────────────────────────────────────────────────────────

/** 内存版 localStorage：真实现（读写/覆盖/删除都有语义），只是不落盘。
 *  要塞的调试键（DEV_STOCK / CLOCK_SCALE / OFFLINE）走这里，测试可自行 setItem 注入。 */
const storageMap = new Map<string, string>();

export const sys: {
    localStorage: {
        getItem(key: string): string | null;
        setItem(key: string, value: string): void;
        removeItem(key: string): void;
        clear(): void;
    };
} = {
    localStorage: {
        getItem(key: string): string | null {
            const v = storageMap.get(key);
            return v === undefined ? null : v;
        },
        setItem(key: string, value: string): void {
            storageMap.set(key, String(value));
        },
        removeItem(key: string): void {
            storageMap.delete(key);
        },
        clear(): void {
            storageMap.clear();
        },
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// Vec3 / Color（值类型）
// ─────────────────────────────────────────────────────────────────────────────

export class Vec3 {
    x: number;
    y: number;
    z: number;
    constructor(x?: number, y?: number, z?: number) {
        this.x = x ?? 0;
        this.y = y ?? 0;
        this.z = z ?? 0;
    }
    /** additive：测试里按值比较坐标时不必手写三个字段。 */
    clone(): Vec3 { return new Vec3(this.x, this.y, this.z); }
    /** additive：同上（asssert 用）。 */
    equals(other: Vec3): boolean {
        return this.x === other.x && this.y === other.y && this.z === other.z;
    }
}

/** RGBA（cc 量纲：各通道 0..255）。默认值与 cc 一致：白 255,255,255,255。 */
export class Color {
    r: number;
    g: number;
    b: number;
    a: number;
    constructor(r?: number, g?: number, b?: number, a?: number) {
        this.r = r ?? 255;
        this.g = g ?? 255;
        this.b = b ?? 255;
        this.a = a ?? 255;
    }
    /** additive：测试断言里比较两个色值的可读写法（不参与产品逻辑）。 */
    equals(other: Color): boolean {
        return this.r === other.r && this.g === other.g && this.b === other.b && this.a === other.a;
    }
    toString(): string { return `rgba(${this.r},${this.g},${this.b},${this.a})`; }
}

// ─────────────────────────────────────────────────────────────────────────────
// Component 基类 + Node
// ─────────────────────────────────────────────────────────────────────────────

/** 组件基类：`node` 由 `Node.addComponent` 绑定（产品代码大量依赖 `comp.node`）。 */
export class Component {
    /** addComponent 时绑定；与 cc 同语义，不允许手动指派。 */
    node: Node = null as unknown as Node;

    /**
     * 明确不支撑：headless 没有 Scheduler。
     * 不静默吞掉——真被调用时必须红，否则"延迟回调没跑"会变成看不见的假绿。
     */
    scheduleOnce(_callback: () => void, _delay: number): void {
        throw new Error('STUB_UNSUPPORTED: Component.scheduleOnce（headless 无调度器；要塞链未使用）');
    }
}

interface ListenerEntry {
    type: string;
    handler: (...args: any[]) => void;
    target: unknown;
}

/**
 * 节点：child/parent 关系、位置/缩放、事件监听、组件表都是真实现。
 * `addChild` 对「已在同一父节点下的既有子节点」会移到末尾——这是渲染顺序语义，
 * FortressModule 的 `refreshViews` 正是靠它把列表/详情重挂到最上层（断言依赖此行为）。
 */
export class Node {
    /** 事件名（值取 cc 真实字符串常量）。 */
    static EventType: {
        TOUCH_END: string; TOUCH_START: string; TOUCH_MOVE: string; TOUCH_CANCEL: string;
        MOUSE_ENTER: string; MOUSE_LEAVE: string; MOUSE_WHEEL: string;
    } = {
        TOUCH_END: 'touch-end',
        TOUCH_START: 'touch-start',
        TOUCH_MOVE: 'touch-move',
        TOUCH_CANCEL: 'touch-cancel',
        MOUSE_ENTER: 'mouse-enter',
        MOUSE_LEAVE: 'mouse-leave',
        MOUSE_WHEEL: 'mouse-wheel',
    };

    name: string;
    /** 可写属性：FortressModule.mount 会先 `root.parent = null` 再挂（产品代码依赖可写）。 */
    parent: Node | null = null;
    layer = 0;
    active = true;
    children: Node[] = [];

    private readonly comps: Component[] = [];
    private readonly listeners: ListenerEntry[] = [];
    private readonly pos = new Vec3(0, 0, 0);
    private readonly scl = new Vec3(1, 1, 1);
    private alive = true;

    constructor(name?: string) {
        this.name = name ?? 'New Node';
    }

    /** cc 的 `isValid`：destroy 之后为 false（期间被异步回调摸到也能判定）。 */
    get isValid(): boolean {
        return this.alive;
    }

    addChild(child: Node): void {
        if (child === this) throw new Error('STUB: Node.addChild 不能把自己加到自己下面');
        // 已在同一父节点 → 移到末尾（渲染最上层）；这与 cc 的 addChild 语义一致
        const at = this.children.indexOf(child);
        if (at >= 0) this.children.splice(at, 1);
        if (child.parent !== null && child.parent !== this) child.removeFromParent();
        child.parent = this;
        this.children.push(child);
    }

    removeFromParent(): void {
        const p = this.parent;
        if (p === null) return;
        const at = p.children.indexOf(this);
        if (at >= 0) p.children.splice(at, 1);
        this.parent = null;
    }

    /** 只摘不销毁（cc 同语义）；要销毁子节点用 destroyAllChildren。 */
    removeAllChildren(): void {
        for (const c of this.children.slice()) c.parent = null;
        this.children.length = 0;
    }

    /** 逐个真销毁（含 detach + 递归），语义同 cc 的 destroyAllChildren。 */
    destroyAllChildren(): void {
        for (const c of this.children.slice()) c.destroy();
        this.children.length = 0;
    }

    /** 立即销毁（cc 是帧末销毁，headless 无帧，故同步）；连同子树与监听表一起清掉。 */
    destroy(): void {
        if (!this.alive) return;
        for (const c of this.children.slice()) c.destroy();
        this.children.length = 0;
        this.removeFromParent();
        this.listeners.length = 0;
        this.comps.length = 0;
        this.alive = false;
        this.active = false;
    }

    /** 位置：缺省参数表示"该分量不变"（产品代码一律传 x,y 两个，与 shim 签名一致）。 */
    setPosition(x?: number, y?: number, z?: number): void {
        if (x !== undefined) this.pos.x = x;
        if (y !== undefined) this.pos.y = y;
        if (z !== undefined) this.pos.z = z;
    }

    /** additive：返回**副本**（cc 返回内部引用；副本可防断言代码误改状态）。 */
    getPosition(): Vec3 {
        return this.pos.clone();
    }

    setScale(x: number, y: number, z?: number): void {
        this.scl.x = x;
        this.scl.y = y;
        if (z !== undefined) this.scl.z = z;
    }

    /** additive：断言 dock 忙碌条 `scale.x === ratio` 用。 */
    getScale(): Vec3 {
        return this.scl.clone();
    }

    addComponent<T>(ctor: new (...args: any[]) => T): T {
        const comp = new ctor();
        const asComponent = comp as unknown as Component;
        // 绑定 node：cc 由引擎在 addComponent 内部做，桩必须同样做，否则 Label.node 会是 undefined
        asComponent.node = this;
        this.comps.push(asComponent);
        if (asComponent instanceof UITransform) {
            // cc 的 UITransform 会读节点自身的 size；这里不回填（产品代码总是显式 setContentSize）
        }
        return comp;
    }

    getComponent<T>(ctor: new (...args: any[]) => T): T | null {
        for (const c of this.comps) {
            if ((c as unknown as object) instanceof (ctor as unknown as Function)) {
                return c as unknown as T;
            }
        }
        return null;
    }

    on(event: string, handler: (event?: any) => void, target?: unknown): void {
        // cc 对 (type, handler, target) 三元组去重：重复注册不会触发两次
        for (const h of this.listeners) {
            if (h.type === event && h.handler === handler && h.target === target) return;
        }
        this.listeners.push({ type: event, handler: handler as (...args: any[]) => void, target });
    }

    /** additive（shim 未声明，cc 确有）：显式解绑。 */
    off(event: string, handler?: (event?: any) => void, target?: unknown): void {
        for (let i = this.listeners.length - 1; i >= 0; i--) {
            const h = this.listeners[i];
            if (h.type !== event) continue;
            if (handler !== undefined && h.handler !== handler) continue;
            if (target !== undefined && h.target !== target) continue;
            this.listeners.splice(i, 1);
        }
    }

    /** additive：派发事件（cc 的 `Node.emit`）。返回是否有监听者被调用。 */
    emit(event: string, ...args: any[]): boolean {
        const hits = this.listeners.filter((h) => h.type === event);
        for (const h of hits) h.handler.apply(h.target ?? this, args);
        return hits.length > 0;
    }

    /** 测试探针：某事件上挂了几个监听（断言「装饰物不绑事件」靠它，避免用"点了没反应"间接证明）。 */
    __listenerCount(event?: string): number {
        if (event === undefined) return this.listeners.length;
        return this.listeners.filter((h) => h.type === event).length;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// UITransform
// ─────────────────────────────────────────────────────────────────────────────

/** 节点世界坐标（只沿父链累加平移）。命中/坐标换算断言用。 */
function worldPositionOf(node: Node): Vec3 {
    let n: Node | null = node;
    const out = new Vec3(0, 0, 0);
    while (n !== null) {
        const s = n.getScale();
        if (s.x !== 1 || s.y !== 1) {
            // 静默近似 = 给出错误答案；宁可明确不支撑
            throw new Error(
                'STUB_UNSUPPORTED: convertToNodeSpaceAR/convertToWorldSpaceAR 不支持父链含缩放（' +
                n.name + ' scale=' + s.x + ',' + s.y + '）；要塞链全程 scale=1',
            );
        }
        const p = n.getPosition();
        out.x += p.x; out.y += p.y; out.z += p.z;
        n = n.parent;
    }
    return out;
}

export class UITransform extends Component {
    contentSize: { width: number; height: number } = { width: 0, height: 0 };
    /** shim 声明的字段名就是 anchorX/anchorY（cc 的真实字段名）。 */
    anchorX = 0.5;
    anchorY = 0.5;

    setContentSize(width: number, height: number): void {
        this.contentSize = { width, height };
    }

    /** additive：`ut.width` / `ut.height` 读写（cc 同样提供）。 */
    get width(): number { return this.contentSize.width; }
    set width(v: number) { this.contentSize.width = v; }
    get height(): number { return this.contentSize.height; }
    set height(v: number) { this.contentSize.height = v; }

    /** additive：cc 的锚点设置接口（anchorX/anchorY 已按 shim 暴露，这里给成对写法）。 */
    setAnchorPoint(x: number, y: number): void {
        this.anchorX = x;
        this.anchorY = y;
    }

    /** 世界 → 节点本地（AR = 以锚点为原点）。真实现：平移差；父链含缩放则抛见上。 */
    convertToNodeSpaceAR(v: Vec3): Vec3 {
        const w = worldPositionOf(this.node);
        return new Vec3(v.x - w.x, v.y - w.y, v.z - w.z);
    }

    /** 节点本地 → 世界。真实现，同上限制。 */
    convertToWorldSpaceAR(v: Vec3): Vec3 {
        const w = worldPositionOf(this.node);
        return new Vec3(v.x + w.x, v.y + w.y, v.z + w.z);
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Button / Label / Graphics / UIOpacity / Mask / Sprite / SpriteFrame / Widget
// ─────────────────────────────────────────────────────────────────────────────

export class Button extends Component {
    static EventType: { CLICK: string } = { CLICK: 'click' };
    /** 0=NONE / 1=COLOR / 2=SPRITE / 3=SCALE（cc 值）。产品代码只用 NONE。 */
    static Transition: { NONE: number } = { NONE: 0 };

    transition = 0;
    interactable = true;
    /** shim 未声明、任务要求：Button 上的点击事件表（真机由编辑器序列化填入）。 */
    clickEvents: Array<{ target?: unknown; component?: string; handler?: string; customEventData?: string }> = [];
}

export class Label extends Component {
    /** 值与 cc 一致（LEFT=0 / CENTER=1 / RIGHT=2）。产品代码从枚举取，不写字面量。 */
    static HorizontalAlign: { LEFT: number; CENTER: number; RIGHT: number } = { LEFT: 0, CENTER: 1, RIGHT: 2 };
    static VerticalAlign: { TOP: number; CENTER: number; BOTTOM: number } = { TOP: 0, CENTER: 1, BOTTOM: 2 };
    /** 与 cc 一致（NONE=0 / CLAMP=1 / SHRINK=2 / RESIZE_HEIGHT=3）。 */
    static Overflow: { NONE: number; CLAMP: number; SHRINK: number; RESIZE_HEIGHT: number } =
        { NONE: 0, CLAMP: 1, SHRINK: 2, RESIZE_HEIGHT: 3 };

    string = '';
    fontSize = 20;
    lineHeight = 22;
    color: Color = new Color(255, 255, 255, 255);
    horizontalAlign = 1;
    verticalAlign = 1;
    overflow = 0;
}

/** 与 shim 的 `namespace Label { type HorizontalAlign = number }` 对齐（类型位置同样可用）。 */
export namespace Label {
    export type HorizontalAlign = number;
}

interface GraphicsOp {
    op: string;
    args: number[];
    /** fill/stroke 时的颜色快照（断言"LOCKED=灰"这类视觉编码用）。 */
    fillColor?: Color;
    strokeColor?: Color;
}

/**
 * Graphics：**记录而非绘制**（派工明文许可）。
 * headless 没有渲染器，所以记录绘制指令到 `ops`，供断言读取；
 * 任何"画出来了"的结论都必须来自 `ops` + 颜色，而不是来自"代码跑了没抛错"。
 */
export class Graphics extends Component {
    fillColor: Color = new Color(255, 255, 255, 255);
    strokeColor: Color = new Color(0, 0, 0, 255);
    lineWidth = 1;
    /** 绘制指令记录（只读用法；测试断言用）。 */
    readonly ops: GraphicsOp[] = [];

    rect(x: number, y: number, w: number, h: number): void {
        this.ops.push({ op: 'rect', args: [x, y, w, h] });
    }
    fill(): void {
        this.ops.push({ op: 'fill', args: [], fillColor: this.fillColor });
    }
    stroke(): void {
        this.ops.push({ op: 'stroke', args: [], strokeColor: this.strokeColor });
    }
    moveTo(x: number, y: number): void {
        this.ops.push({ op: 'moveTo', args: [x, y] });
    }
    lineTo(x: number, y: number): void {
        this.ops.push({ op: 'lineTo', args: [x, y] });
    }
    circle(x: number, y: number, r: number): void {
        this.ops.push({ op: 'circle', args: [x, y, r] });
    }
    /** additive：cc 的 clear()。清空指令记录（不退颜色）。 */
    clear(): void {
        this.ops.length = 0;
    }
}

export class UIOpacity extends Component {
    /** cc 量纲 0..255。 */
    opacity = 255;
}

export class Mask extends Component {
    static Type: { RECT: number } = { RECT: 0 };
    type = 0;
}

export class SpriteFrame {
    originalSize: { width: number; height: number } = { width: 0, height: 0 };
    constructor(width?: number, height?: number) {
        if (width !== undefined || height !== undefined) {
            this.originalSize = { width: width ?? 0, height: height ?? 0 };
        }
    }
}

export class Sprite extends Component {
    static SizeMode: { CUSTOM: number } = { CUSTOM: 0 };
    sizeMode = 0;
    spriteFrame: SpriteFrame | null = null;
}

export class Widget extends Component {
    isAlignTop = false;
    isAlignBottom = false;
    isAlignLeft = false;
    isAlignRight = false;
    top = 0;
    bottom = 0;
    left = 0;
    right = 0;

    /** 明确不支撑：headless 没有布局引擎，无法真的重排。
     *  静默"调用成功"会让"对齐生效了"变成假事实，故抛。 */
    updateAlignment(): void {
        throw new Error('STUB_UNSUPPORTED: Widget.updateAlignment（headless 无布局引擎；要塞链未使用）');
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// EventTouch
// ─────────────────────────────────────────────────────────────────────────────

/** 触点（cc 的 Touch 对象最小面；`getUILocation` 是 UI 坐标，View 判定命中都用它）。 */
interface StubTouch {
    getUILocation(): { x: number; y: number };
    getLocation(): { x: number; y: number };
    getID(): number;
}

function makeTouch(x: number, y: number, id: number): StubTouch {
    return {
        getUILocation(): { x: number; y: number } { return { x, y }; },
        getLocation(): { x: number; y: number } { return { x, y }; },
        getID(): number { return id; },
    };
}

/**
 * 触摸事件：真实现（带触点表与坐标取值）。
 * ⚠ 事实说明：M1 的要塞 View 链**不消费触摸坐标**（区域/行/dock 都是节点级命中，靠 Button + TOUCH_END），
 * 所以本桩的坐标值不会被产品逻辑读取；它存在的意义是让事件对象形状与 cc 一致，
 * 使"事件到达了但坐标换算错了"这类真机问题将来能在同一套桩上测。
 */
export class EventTouch {
    private readonly touches: StubTouch[];
    /** 事件是否已被消费（cc 的 propagation 语义；要塞链不读）。 */
    propagationStopped = false;

    constructor(touches?: StubTouch[]) {
        this.touches = touches !== undefined && touches.length > 0 ? touches : [makeTouch(0, 0, 0)];
    }

    getAllTouches(): StubTouch[] {
        return this.touches;
    }

    /** additive（cc 确有）：首触点 UI 坐标。 */
    getUILocation(): { x: number; y: number } {
        return this.touches[0].getUILocation();
    }

    /** additive（cc 确有）：首触点 id。 */
    getID(): number {
        return this.touches[0].getID();
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// JsonAsset / resources
// ─────────────────────────────────────────────────────────────────────────────

export class JsonAsset {
    json: unknown;
    /** additive：headless 直接构造（真机由 resources.load 反序列化后填入）。 */
    constructor(json?: unknown) {
        this.json = json === undefined ? null : json;
    }
}

/**
 * `resources.load`：真实现——从 `assets/resources/<path>.json` 读文件并回调。
 * 只支持 JsonAsset（本链唯一的用法：`fortress/hotspots`、`fortress/fortress_content`）；
 * 其他类型明确抛"不支撑"，不假装加载成功（那会让降级分支永远测不到）。
 * 回调是同步的（cc 是异步；Module 的 settleLoads 对两种时序都成立，同步反而让测试无需等）。
 */
export const resources: {
    load<T>(path: string, ctor: new (...args: any[]) => T, callback: (err: Error | null, asset: T | null) => void): void;
} = {
    load<T>(p: string, ctor: new (...args: any[]) => T,
        callback: (err: Error | null, asset: T | null) => void): void {
        const file = path.join(RESOURCES_ROOT, p + '.json');
        let raw: string;
        try {
            raw = fs.readFileSync(file, 'utf8');
        } catch (_e) {
            callback(new Error('STUB resources.load: 读不到 ' + file), null);
            return;
        }
        let json: unknown;
        try {
            json = JSON.parse(raw);
        } catch (e) {
            callback(new Error('STUB resources.load: ' + file + ' 不是合法 JSON: ' + String(e)), null);
            return;
        }
        if (ctor === (JsonAsset as unknown)) {
            callback(null, new JsonAsset(json) as unknown as T);
            return;
        }
        callback(new Error('STUB_UNSUPPORTED: resources.load 只支持 JsonAsset（请求类型 ' +
            (ctor as unknown as { name?: string }).name + '）'), null);
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// _decorator
// ─────────────────────────────────────────────────────────────────────────────

export const _decorator: {
    ccclass(name: string): ClassDecorator;
    property(options?: { tooltip: string }): PropertyDecorator;
} = {
    /** 类注册：headless 无组件注册表，identity 即可（不改变类身份）。
     *  这里返回原类而不是空壳——否则 instanceof 判定会失效。 */
    ccclass(_name: string): ClassDecorator {
        return <TFunction extends Function>(target: TFunction): TFunction => target;
    },
    /** 属性序列化元数据：headless 无编辑器，无处可存 → 显式 no-op（不是"漏实现"）。 */
    property(_options?: { tooltip: string }): PropertyDecorator {
        return (_target: object, _key: string | symbol): void => { /* 无编辑器侧效果 */ };
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// Canvas / Camera / Layers（纯数据；headless 无渲染）
// ─────────────────────────────────────────────────────────────────────────────

/** Canvas 在 shim 里是空类；headless 下它唯一的作用是"能被 addComponent"。 */
export class Canvas extends Component {}

export class Camera extends Component {
    /** 与 cc 一致：SOLID_COLOR = 7（ClearFlag 位组合）。 */
    static ClearFlag: { SOLID_COLOR: number } = { SOLID_COLOR: 7 };
    static ProjectionType: { ORTHO: number } = { ORTHO: 0 };

    clearFlags = 7;
    clearColor: Color = new Color(0, 0, 0, 255);
    projection = 0;
    orthoHeight = 360;
    visibility = 0;
    priority = 0;
}

export const Layers: {
    Enum: { UI_2D: number };
    BitMask: { UI_2D: number };
} = {
    Enum: { UI_2D: 1 << 25 },
    BitMask: { UI_2D: 1 << 25 },
};

// ─────────────────────────────────────────────────────────────────────────────
// director / view / find
// ─────────────────────────────────────────────────────────────────────────────

let sceneNode: Node | null = null;

export const director: {
    getScene(): Node | null;
    /** additive 测试探针：设置"当前场景"（headless 无引擎启动流程）。 */
    __setScene(node: Node | null): void;
} = {
    getScene(): Node | null {
        if (sceneNode === null) sceneNode = new Node('Scene');
        return sceneNode;
    },
    __setScene(node: Node | null): void {
        sceneNode = node;
    },
};

/** 设计分辨率：默认取工程钉定值（GameLauncher 的 FIXED_HEIGHT 1560×720 == hotspots.fullCanvas）。
 *  这是**桩的初值**，不是产品逻辑里的第二份真相——测试可随时 setDesignResolutionSize 改。 */
let designWidth = 1560;
let designHeight = 720;

/** Engine test viewport: mutate screen.windowSize to simulate window resizing. */
export const screen = { windowSize: { width: 1560, height: 720 } };

export const view: {
    getDesignResolutionSize(): { width: number; height: number };
    /** additive（cc 确有）：改设计分辨率。 */
    setDesignResolutionSize(width: number, height: number): void;
} = {
    getDesignResolutionSize(): { width: number; height: number } {
        return { width: designWidth, height: designHeight };
    },
    setDesignResolutionSize(width: number, height: number): void {
        designWidth = width;
        designHeight = height;
    },
};

/** 按路径查找节点（相对当前场景，`/` 分隔；找不到返回 null，与 cc 一致）。 */
export function find(nodePath: string): Node | null {
    const scene = director.getScene();
    if (scene === null) return null;
    const parts = nodePath.split('/').filter((s) => s !== '');
    if (parts.length === 0) return scene;
    let cur: Node | null = scene;
    // cc 的 find 以场景根为起点：首段是场景下的一级子节点名
    for (const part of parts) {
        if (cur === null) return null;
        let next: Node | null = null;
        for (const c of cur.children) {
            if (c.name === part) { next = c; break; }
        }
        cur = next;
    }
    return cur;
}
