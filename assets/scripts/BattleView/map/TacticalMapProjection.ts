import type { GridTileV11 } from '../../Battle/Engine/V11/GridPathfinder';
import type { TacticalPoint } from '../input/TacticalGeometry';

/** One projection for rendering and inverse hit testing (pan applies only to view). */
export interface TacticalMapProjection {
    readonly cx: number;
    readonly cy: number;
    readonly cell: number;
    readonly width: number;
    readonly height: number;
}
export function tacticalGridCenter(tile: GridTileV11, projection: TacticalMapProjection): TacticalPoint {
    return {
        x: projection.cx + (tile.x - (projection.width - 1) / 2) * projection.cell,
        y: projection.cy + ((projection.height - 1) / 2 - tile.y) * projection.cell,
    };
}
export function tacticalGridAt(point: TacticalPoint, projection: TacticalMapProjection,
    pan: TacticalPoint): GridTileV11 | null {
    const { cx, cy, cell, width, height } = projection;
    if (cell <= 0 || width <= 0 || height <= 0) return null;
    const x = Math.floor((point.x - pan.x - (cx - width * cell / 2)) / cell);
    const y = Math.floor(((cy + height * cell / 2) - (point.y - pan.y)) / cell);
    return x >= 0 && y >= 0 && x < width && y < height ? { x, y } : null;
}
