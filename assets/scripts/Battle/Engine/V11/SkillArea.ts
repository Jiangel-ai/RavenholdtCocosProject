import type { AreaDirectionV11, SkillAreaV11 } from './Contracts';
import type { GridTileV11 } from './GridPathfinder';

const DELTAS: Readonly<Record<AreaDirectionV11, GridTileV11>> = {
    north: { x: 0, y: -1 }, east: { x: 1, y: 0 },
    south: { x: 0, y: 1 }, west: { x: -1, y: 0 },
};
export const CARDINAL_DIRECTIONS_V11: readonly AreaDirectionV11[] = ['north', 'east', 'south', 'west'];

/** Shared pure geometry for authority and presentation. Stable y/x order, no Cocos dependency. */
export function areaTilesV11(center: GridTileV11, area: SkillAreaV11,
    direction: AreaDirectionV11 | undefined, width: number, height: number): readonly GridTileV11[] {
    if (!Number.isSafeInteger(center.x) || !Number.isSafeInteger(center.y) ||
        !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
        width * height > 65536 || center.x < 0 || center.y < 0 || center.x >= width || center.y >= height) {
        throw Error('invalid area center/grid');
    }
    const cells: GridTileV11[] = [];
    if (area.shape === 'diamond') {
        if (!Number.isSafeInteger(area.radius) || area.radius < 0 || area.radius > 8) throw Error('invalid area radius');
        for (let dy = -area.radius; dy <= area.radius; dy++) for (let dx = -area.radius; dx <= area.radius; dx++) {
            if (Math.abs(dx) + Math.abs(dy) <= area.radius) cells.push({ x: center.x + dx, y: center.y + dy });
        }
    } else {
        if (!direction || !DELTAS[direction]) throw Error('direction required for directional area');
        if (!Number.isSafeInteger(area.length) || area.length < 1 || area.length > 8) throw Error('invalid area length');
        const delta = DELTAS[direction], side = { x: -delta.y, y: delta.x };
        for (let step = 0; step < area.length; step++) {
            const spread = area.shape === 'cone' ? step : 0;
            for (let lateral = -spread; lateral <= spread; lateral++) cells.push({
                x: center.x + delta.x * step + side.x * lateral,
                y: center.y + delta.y * step + side.y * lateral,
            });
        }
    }
    return cells.filter(tile => tile.x >= 0 && tile.y >= 0 && tile.x < width && tile.y < height)
        .sort((a, b) => a.y - b.y || a.x - b.x);
}
