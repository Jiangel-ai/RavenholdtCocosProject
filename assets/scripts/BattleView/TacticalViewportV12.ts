/** UI-space viewport from the actual render-window aspect ratio, independent of
 * Creator's sometimes stale view.getVisibleSize() and 1560-wide Canvas contentSize.
 * A Fit-Height 720 design is used; only cosmetic layout uses these dimensions. */
export interface TacticalViewportV12 { width: number; height: number; compact: boolean; left: number; right: number; top: number; bottom: number }
export function calculateTacticalViewportV12(canvasWidth: number, canvasHeight: number,
    windowWidth: number, windowHeight: number): TacticalViewportV12 {
    if (![canvasWidth, canvasHeight, windowWidth, windowHeight].every(v => Number.isFinite(v) && v > 0))
        throw new Error('invalid_tactical_window');
    const h = canvasHeight;
    const w = h * windowWidth / windowHeight;
    const usable = Math.max(1, w - 32);
    return { width: w, height: h, compact: usable < 1120 || h < 640,
        left: -w / 2, right: w / 2, top: h / 2, bottom: -h / 2 };
}
export const clampTacticalZoomV12 = (zoom: number): number =>
    Math.round(Math.max(.65, Math.min(1.8, Number.isFinite(zoom) ? zoom : 1)) * 100) / 100;
export function responsiveCommandGridV12(x: number, y: number, width: number, height: number, count: number):
    { x: number; y: number; w: number; h: number }[] {
    if (width <= 0 || height <= 0 || count <= 0) return [];
    const gap = 7, cols = width >= 670 ? Math.min(5, count) : width >= 450 ? 4 : width >= 300 ? 3 : 2;
    const rows = Math.ceil(count / cols), cellW = (width - gap * (cols - 1)) / cols;
    const cellH = Math.min(44, (height - gap * (rows - 1)) / rows);
    const usedH = cellH * rows + gap * (rows - 1);
    return Array.from({ length: count }, (_, i) => ({
        x: x - width / 2 + cellW / 2 + (i % cols) * (cellW + gap),
        y: y + usedH / 2 - cellH / 2 - Math.floor(i / cols) * (cellH + gap),
        w: cellW, h: cellH,
    }));
}

/** Fixed six-slot dock; reserve an independent right-hand action column on compact screens. */
export function battleCommandDockV12(x: number, y: number, w: number, h: number) {
    const wide = w >= 780;
    const gap = 6, controlW = Math.min(w * .32, wide ? 270 : 112);
    const skillW = w - controlW - gap * 2;
    const cols = wide ? 6 : 3, rows = 6 / cols;
    const size = Math.min(86, (skillW - gap * (cols - 1)) / cols);
    const left = x - w / 2 + (skillW - (size * cols + gap * (cols - 1))) / 2;
    const skills = Array.from({length: 6}, (_,i) => ({x: left + size / 2 + i % cols * (size + gap),
        y: y + (rows-1)*21 - Math.floor(i/cols)*42, w:size, h:wide?Math.min(72, h):36}));
    const controls = Array.from({length:3}, (_,i) => ({x: wide ? x+w/2-controlW+(i+.5)*controlW/3 : x+w/2-controlW/2,
        y: wide ? y : y+38-i*38, w:wide ? controlW/3-5 : controlW-4, h:36}));
    return {skills, controls};
}
