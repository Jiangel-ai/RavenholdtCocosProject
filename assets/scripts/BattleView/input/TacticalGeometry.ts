/** All hit regions use centered coordinates in one Canvas-local space. */
export interface TacticalRect { x: number; y: number; w: number; h: number }
export interface TacticalPoint { x: number; y: number }
export function containsTacticalPoint(point: TacticalPoint, rect: TacticalRect): boolean {
    return Math.abs(point.x - rect.x) <= rect.w / 2 && Math.abs(point.y - rect.y) <= rect.h / 2;
}
