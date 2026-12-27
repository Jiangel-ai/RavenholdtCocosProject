/**
 * Stage F: deterministic pan/pinch math for the editor-owned technology graph.
 * Input coordinates must already be converted from screen pixels to the
 * FIXED_HEIGHT design space and made relative to GraphViewport's center.
 * No Cocos dependency: real-device event adaptation is isolated in Stage E.
 */
export interface GraphPoint { x: number; y: number; }
export interface GraphTouch extends GraphPoint { id: number; }
export interface GraphCamera { panX: number; panY: number; zoom: number; }

export const GRAPH_MIN_ZOOM = 0.65;
export const GRAPH_MAX_ZOOM = 1.5;
const DRAG_THRESHOLD = 6;
const EPSILON = 0.00001;

export function clampGraphZoom(value: number): number {
    return Math.min(GRAPH_MAX_ZOOM, Math.max(GRAPH_MIN_ZOOM, value));
}

/** Keep the graph point under `anchor` fixed while changing zoom. */
export function zoomGraphAt(camera: GraphCamera, nextZoom: number, anchor: GraphPoint): GraphCamera {
    const zoom = clampGraphZoom(nextZoom);
    if (!Number.isFinite(zoom) || !Number.isFinite(camera.zoom) || camera.zoom <= 0) return camera;
    const ratio = zoom / camera.zoom;
    return {
        zoom,
        panX: anchor.x - (anchor.x - camera.panX) * ratio,
        panY: anchor.y - (anchor.y - camera.panY) * ratio,
    };
}

function distance(a: GraphPoint, b: GraphPoint): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
}
function middle(a: GraphPoint, b: GraphPoint): GraphPoint {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * Multi-touch is always a gesture (never a card click). A finger-count change
 * rebases without jumping. Drag suppression remains until a NEW gesture begins.
 */
export class FortressGraphGesture {
    private previous = new Map<number, GraphPoint>();
    private startPoint: GraphPoint | null = null;
    private suppressed = false;
    private multiTouch = false;

    get suppressTap(): boolean { return this.suppressed; }

    start(touches: ReadonlyArray<GraphTouch>): void {
        if (this.previous.size === 0) {
            this.suppressed = false;
            this.startPoint = touches.length === 1 ? { x: touches[0].x, y: touches[0].y } : null;
        }
        if (touches.length >= 2) {
            this.multiTouch = true;
            this.suppressed = true;
        }
        this.previous = new Map(touches.map(t => [t.id, { x: t.x, y: t.y }]));
    }

    move(touches: ReadonlyArray<GraphTouch>, camera: GraphCamera): GraphCamera {
        if (touches.length === 0) return camera;
        if (touches.length >= 2) {
            this.multiTouch = true;
            this.suppressed = true;
            const [a, b] = touches;
            const oldA = this.previous.get(a.id);
            const oldB = this.previous.get(b.id);
            this.previous = new Map(touches.map(t => [t.id, { x: t.x, y: t.y }]));
            if (!oldA || !oldB) return camera; // new second finger: rebase first
            const from = middle(oldA, oldB);
            const to = middle(a, b);
            const prevDistance = distance(oldA, oldB);
            const nextDistance = distance(a, b);
            const nextZoom = prevDistance > EPSILON
                ? clampGraphZoom(camera.zoom * nextDistance / prevDistance) : camera.zoom;
            const ratio = nextZoom / camera.zoom;
            return {
                zoom: nextZoom,
                panX: to.x - (from.x - camera.panX) * ratio,
                panY: to.y - (from.y - camera.panY) * ratio,
            };
        }
        const touch = touches[0];
        const old = this.previous.get(touch.id);
        this.previous = new Map([[touch.id, { x: touch.x, y: touch.y }]]);
        if (!old || this.multiTouch) return camera; // no 2→1 jump
        if (this.startPoint && distance(touch, this.startPoint) >= DRAG_THRESHOLD) this.suppressed = true;
        return { ...camera, panX: camera.panX + touch.x - old.x, panY: camera.panY + touch.y - old.y };
    }

    end(touches: ReadonlyArray<GraphTouch>): void {
        this.previous = new Map(touches.map(t => [t.id, { x: t.x, y: t.y }]));
        if (touches.length <= 1) {
            // A remaining finger may continue panning without a position jump.
            this.startPoint = null;
            this.multiTouch = false;
        }
    }

    reset(): void {
        this.previous.clear();
        this.startPoint = null;
        this.multiTouch = false;
        this.suppressed = false;
    }
}
