/** Pure, deterministic tactical viewport layout. Coordinates are Canvas-local (origin at centre).
 * No battle state or Cocos dependency: can be tested at phone/tablet resolutions. */
export interface TacticalInsetsV11 { left: number; right: number; top: number; bottom: number }
export interface TacticalRectV11 { x: number; y: number; w: number; h: number }
export interface TacticalLayoutV11 {
    readonly left: number; readonly right: number; readonly top: number; readonly bottom: number;
    readonly headerY: number; readonly footerY: number; readonly compact: boolean; readonly portrait: boolean;
    readonly panel: TacticalRectV11;
    readonly map: { readonly cx: number; readonly cy: number; readonly cell: number;
        readonly width: number; readonly height: number };
    readonly rosterY: number; readonly slotY: number; readonly libraryY: number;
    readonly detailTop: number; readonly deployDetailBottom: number; readonly combatDetailBottom: number;
    readonly skillBarY: number;
}
const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));
export const ZERO_TACTICAL_INSETS_V11: TacticalInsetsV11 = { left: 0, right: 0, top: 0, bottom: 0 };

export function calculateTacticalLayoutV11(width: number, height: number,
    gridWidth: number, gridHeight: number, rawInsets: TacticalInsetsV11 = ZERO_TACTICAL_INSETS_V11): TacticalLayoutV11 {
    if (![width, height, gridWidth, gridHeight].every(Number.isFinite) || width <= 0 || height <= 0 ||
        gridWidth <= 0 || gridHeight <= 0) throw Error('invalid_tactical_viewport');
    const insets = {
        left: clamp(rawInsets.left || 0, 0, width * .2), right: clamp(rawInsets.right || 0, 0, width * .2),
        top: clamp(rawInsets.top || 0, 0, height * .2), bottom: clamp(rawInsets.bottom || 0, 0, height * .2),
    };
    const left = -width / 2 + insets.left, right = width / 2 - insets.right;
    const top = height / 2 - insets.top, bottom = -height / 2 + insets.bottom;
    const usableWidth = right - left, usableHeight = top - bottom;
    const compact = usableHeight < 560;
    const panelW = clamp(usableWidth * .405, 228, 440);
    const panelX = right - panelW / 2 - 10;
    const mapLeft = left + 10, mapRight = right - panelW - 26;
    const mapTop = top - 68, mapBottom = bottom + (compact ? 140 : 160);
    const cell = clamp(Math.floor(Math.min((mapRight - mapLeft - 10) / gridWidth,
        (mapTop - mapBottom - 8) / gridHeight)), 20, 76);
    const panelTop = top - 68, panelBottom = bottom + 74;
    const slotY = bottom + (compact ? 190 : 308);
    const libraryY = bottom + (compact ? 112 : 198);
    return {
        left, right, top, bottom, headerY: top - 29, footerY: bottom + 25,
        compact, portrait: usableHeight > usableWidth,
        panel: { x: panelX, y: (panelTop + panelBottom) / 2,
            w: panelW, h: Math.max(100, panelTop - panelBottom) },
        map: { cx: (mapLeft + mapRight) / 2, cy: (mapTop + mapBottom) / 2,
            cell, width: gridWidth, height: gridHeight },
        rosterY: bottom + 122, slotY, libraryY, detailTop: panelTop - 12,
        deployDetailBottom: slotY + 49, combatDetailBottom: bottom + 275,
        skillBarY: bottom + 135,
    };
}

export interface DeploymentLayoutV11 {
    readonly left: number; readonly right: number; readonly top: number; readonly bottom: number;
    readonly portrait: boolean; readonly compact: boolean;
    readonly topBar: TacticalRectV11;
    readonly bottomBar: TacticalRectV11;
    /** Left candidate column. */
    readonly roster: TacticalRectV11;
    /** Right hero detail / skill / equipment column. */
    readonly config: TacticalRectV11;
    readonly map: { readonly cx: number; readonly cy: number; readonly cell: number;
        readonly width: number; readonly height: number };
}

/** Three-column deployment layout: left roster, centre map, right config. */
export function calculateDeploymentLayoutV11(width: number, height: number,
    columns: number, rows: number, rawInsets: TacticalInsetsV11 = ZERO_TACTICAL_INSETS_V11): DeploymentLayoutV11 {
    if (![width, height, columns, rows].every(Number.isFinite) || width <= 0 || height <= 0 ||
        columns <= 0 || rows <= 0) throw Error('invalid_deployment_viewport');
    const insets = {
        left: clamp(rawInsets.left || 0, 0, width * .2), right: clamp(rawInsets.right || 0, 0, width * .2),
        top: clamp(rawInsets.top || 0, 0, height * .2), bottom: clamp(rawInsets.bottom || 0, 0, height * .2),
    };
    const left = -width / 2 + insets.left, right = width / 2 - insets.right;
    const top = height / 2 - insets.top, bottom = -height / 2 + insets.bottom;
    const topH = 56, bottomH = 64;
    const compact = (right - left) < 1120 || (top - bottom) < 640;
    const rosterW = clamp(width * .18, 168, 236);
    const configW = clamp(width * .245, 224, 344);
    const rosterTop = top - topH - 6, rosterBottom = bottom + bottomH + 6;
    const rosterH = Math.max(120, rosterTop - rosterBottom);
    const mapLeft = compact ? left + 16 : left + rosterW + 18;
    const mapRight = compact ? right - 16 : right - configW - 18;
    const mapTop = rosterTop - 30, mapBottom = rosterBottom + 30;
    const cell = clamp(Math.floor(Math.min((mapRight - mapLeft) / columns,
        (mapTop - mapBottom) / rows)), 18, 96);
    return {
        left, right, top, bottom, compact, portrait: (top - bottom) > (right - left),
        topBar: { x: (left + right) / 2, y: top - topH / 2, w: right - left, h: topH },
        bottomBar: { x: (left + right) / 2, y: bottom + bottomH / 2, w: right - left, h: bottomH },
        roster: { x: left + rosterW / 2 + 6, y: (rosterTop + rosterBottom) / 2,
            w: rosterW - 10, h: rosterH },
        config: { x: right - configW / 2 - 6, y: (rosterTop + rosterBottom) / 2,
            w: configW - 10, h: rosterH },
        map: { cx: (mapLeft + mapRight) / 2, cy: (mapTop + mapBottom) / 2, cell, width: columns, height: rows },
    };
}

/** Character-aware wrapping: Chinese occupies ~1em, Latin ~0.55em. No truncation or silent omission. */export function wrapTacticalTextV11(text: string, widthPx: number, fontSize = 11): string[] {
    const max = Math.max(fontSize, widthPx);
    const result: string[] = [];
    for (const paragraph of text.split('\n')) {
        let line = '', used = 0;
        for (const ch of Array.from(paragraph)) {
            const charWidth = /[\u0000-\u007f]/.test(ch) ? fontSize * .57 : fontSize;
            if (line && used + charWidth > max) { result.push(line); line = ''; used = 0; }
            line += ch; used += charWidth;
        }
        result.push(line);
    }
    return result;
}

export function tacticalDetailWindowV11(lines: readonly string[], offset: number,
    top: number, bottom: number, lineHeight = 21): { lines: readonly string[]; offset: number; count: number; hasPrevious: boolean; hasNext: boolean } {
    const count = Math.max(1, Math.floor((top - bottom - 28) / lineHeight));
    const start = clamp(offset, 0, Math.max(0, lines.length - count));
    return { lines: lines.slice(start, start + count), offset: start, count,
        hasPrevious: start > 0, hasNext: start + count < lines.length };
}
