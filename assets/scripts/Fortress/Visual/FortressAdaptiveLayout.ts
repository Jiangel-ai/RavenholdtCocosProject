import {calculateFixedHeightLayoutRH} from '../../Layout/ScreenLayoutServiceRH';
/**
 * Phase B two-mode fortress layout, in 1560x720 design coordinates.
 * Deliberately pure: no Cocos dependency, so four target screens can be
 * checked without the Creator GUI or framebuffer.
 *
 * All coordinates (including the five hotspots) are transformed by ONE scale.
 * No independent hotspot repositioning is allowed.
 */
export const FORTRESS_DESIGN_WIDTH = 1560;
export const FORTRESS_DESIGN_HEIGHT = 720;
export const FORTRESS_MOBILE_CORE_WIDTH = 1280;
export const FORTRESS_BREAK_ASPECT = FORTRESS_MOBILE_CORE_WIDTH / FORTRESS_DESIGN_HEIGHT;

export type FortressScreenMode = 'wide-phone' | 'tablet';
export interface FortressAdaptivePlan {
    mode: FortressScreenMode;
    aspect: number;
    /** Cocos local scale under a 1560x720 FIXED_HEIGHT viewport. */
    scale: number;
    /** Real screen area in design units, before the local scale is applied. */
    viewportWidth: number;
    viewportHeight: number;
    /** Visible portion of the original unscaled design, centered at (780,360). */
    visibleSourceLeft: number;
    visibleSourceRight: number;
    visibleSourceTop: number;
    visibleSourceBottom: number;
    /** Letter-free vertical room in design units on each side of the art, in tablet mode. */
    verticalMargin: number;
}

/**
 * Wide-phone (>=16:9): keep 720 logical height; clip non-essential sides.
 * Tablet (<16:9): width-fit the whole 1560x720 main city, leaving true Canvas
 * room above/below rather than SHOW_ALL black letterboxing.
 */
export function planFortressLayout(physicalWidth: number, physicalHeight: number): FortressAdaptivePlan {
    if (!Number.isFinite(physicalWidth) || !Number.isFinite(physicalHeight)
        || physicalWidth <= 0 || physicalHeight <= 0) {
        throw new Error('Fortress screen dimensions must be positive finite numbers');
    }
    const shared=calculateFixedHeightLayoutRH(physicalWidth,physicalHeight,{},
        {designWidth:FORTRESS_DESIGN_WIDTH,designHeight:FORTRESS_DESIGN_HEIGHT,
            coreWidth:FORTRESS_MOBILE_CORE_WIDTH});
    const {aspect}=shared;
    const viewportWidth=shared.visibleWidth,viewportHeight=shared.visibleHeight;
    const mode:FortressScreenMode=shared.mode==='wide'?'wide-phone':'tablet';
    const scale=shared.worldScale;
    const visibleWidth = viewportWidth / scale;
    const visibleHeight = viewportHeight / scale;
    return {
        mode, aspect, scale, viewportWidth, viewportHeight,
        visibleSourceLeft: (FORTRESS_DESIGN_WIDTH - visibleWidth) / 2,
        visibleSourceRight: (FORTRESS_DESIGN_WIDTH + visibleWidth) / 2,
        visibleSourceTop: (FORTRESS_DESIGN_HEIGHT - visibleHeight) / 2,
        visibleSourceBottom: (FORTRESS_DESIGN_HEIGHT + visibleHeight) / 2,
        verticalMargin: Math.max(0, (FORTRESS_DESIGN_HEIGHT - scale * FORTRESS_DESIGN_HEIGHT) / 2),
    };
}

/** Geometry maps exactly the same way for art and for hit boxes. */
export function sourceRectToScreen(
    rect: { x: number; y: number; w: number; h: number },
    plan: FortressAdaptivePlan,
): { left: number; top: number; right: number; bottom: number } {
    const dx = FORTRESS_DESIGN_WIDTH / 2;
    const dy = FORTRESS_DESIGN_HEIGHT / 2;
    return {
        left: (rect.x - dx) * plan.scale + plan.viewportWidth / 2,
        right: (rect.x + rect.w - dx) * plan.scale + plan.viewportWidth / 2,
        top: (rect.y - dy) * plan.scale + plan.viewportHeight / 2,
        bottom: (rect.y + rect.h - dy) * plan.scale + plan.viewportHeight / 2,
    };
}
