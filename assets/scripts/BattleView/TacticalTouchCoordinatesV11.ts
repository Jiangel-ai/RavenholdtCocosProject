/** Coordinates returned by EventTouch.getUILocation() use the visible UI viewport's
 * bottom-left origin. They are NOT world coordinates accepted by UITransform.
 *
 * First express the pointer relative to the Canvas anchor. The caller can then
 * use Canvas.convertToWorldSpaceAR + Root.convertToNodeSpaceAR, so Canvas/root
 * translation and scaling do not break drag previews or hit testing.
 */
export interface TouchPointV11 { x: number; y: number }
export interface TouchViewportV11 { width: number; height: number }

export function uiToCanvasPointV11(
    ui: TouchPointV11,
    visible: TouchViewportV11,
    origin: TouchPointV11 = { x: 0, y: 0 },
    anchor: TouchPointV11 = { x: .5, y: .5 },
): TouchPointV11 | null {
    if (![ui.x, ui.y, visible.width, visible.height, origin.x, origin.y, anchor.x, anchor.y]
        .every(Number.isFinite) || visible.width <= 0 || visible.height <= 0) return null;
    return {
        x: ui.x - origin.x - visible.width * anchor.x,
        y: ui.y - origin.y - visible.height * anchor.y,
    };
}
