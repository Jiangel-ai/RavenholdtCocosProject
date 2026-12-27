import { Node, UITransform, Vec3, view } from 'cc';
import type { TacticalPoint } from './TacticalGeometry';

/**
 * View._convertToUISpace (Creator 3.8.8) has already subtracted the physical
 * viewport origin and divided by view.getScaleX/Y() when an event returns
 * getUILocation().  The result is measured from the *visible content's bottom
 * left*, NOT a node/world coordinate.
 *
 * FIXED_HEIGHT and SHOW_ALL have DIFFERENT visible content sizes: SHOW_ALL
 * may letterbox, whereas FIXED_HEIGHT expands the logical view width.  The
 * previous 'root.convertToNodeSpaceAR(ui)' fed bottom-left coordinates into a
 * WORLD-space API and created a half-screen displacement.  The earlier
 * screen.windowSize-as-design-width approach also miscentred SHOW_ALL.
 *
 * Convert UI bottom-left -> visible content centre -> Canvas world -> Root
 * local. HUD ghost positions, map hit tests, map panning and bench/skill drop
 * rectangles must all use this same result.
 */
export interface TacticalUIViewportMetrics {
    readonly width: number;
    readonly height: number;
    readonly scaleX: number;
    readonly scaleY: number;
}

export function uiLocationToCenteredCanvasV123(
    point: TacticalPoint, visible: TacticalUIViewportMetrics,
): TacticalPoint | null {
    if (![point.x, point.y, visible.width, visible.height, visible.scaleX, visible.scaleY]
        .every(Number.isFinite) || visible.width <= 0 || visible.height <= 0
        || visible.scaleX <= 0 || visible.scaleY <= 0) return null;
    // EventTouch.getUILocation() has already removed the viewport's x/y offset.
    // The physical viewport width/height must be divided by the actual view
    // scales, NOT by the screen's aspect ratio or the design resolution size.
    return {
        x: point.x - visible.width / visible.scaleX / 2,
        y: point.y - visible.height / visible.scaleY / 2,
    };
}

export class TacticalCoordinateMapper {
    constructor(private readonly canvas: Node, private readonly root: Node) {}

    toLocal(event?: { getUILocation?: () => TacticalPoint }): TacticalPoint | null {
        const ui = event?.getUILocation?.();
        if (!ui) return null;
        const coords = view as typeof view & {
            getViewportRect?: () => { width: number; height: number };
            getScaleX?: () => number;
            getScaleY?: () => number;
        };
        const viewport = coords.getViewportRect?.();
        const scaleX = coords.getScaleX?.();
        const scaleY = coords.getScaleY?.();
        const design = view.getDesignResolutionSize();
        // Engine public methods above are present in Creator 3.8.8. Fallback
        // preserves a centred HUD for lightweight test runners and older shims.
        const centered = uiLocationToCenteredCanvasV123(ui, {
            width: viewport?.width ?? design.width,
            height: viewport?.height ?? design.height,
            scaleX: scaleX ?? 1,
            scaleY: scaleY ?? 1,
        });
        if (!centered) return null;
        const canvasTransform = this.canvas.getComponent(UITransform);
        const rootTransform = this.root.getComponent(UITransform);
        if (!canvasTransform || !rootTransform) return null;
        const world = canvasTransform.convertToWorldSpaceAR(new Vec3(centered.x, centered.y, 0));
        const local = rootTransform.convertToNodeSpaceAR(world);
        if (!Number.isFinite(local.x) || !Number.isFinite(local.y)) return null;
        return { x: local.x, y: local.y };
    }
}
