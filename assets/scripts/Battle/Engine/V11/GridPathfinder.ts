/** Deterministic, orthogonal, uniform-cost tactical grid search. No Cocos dependencies. */
export interface GridTileV11 { readonly x: number; readonly y: number }
export interface GridLayoutV11 {
    readonly width: number;
    readonly height: number;
    readonly blocked: readonly GridTileV11[];
}
export interface ReachableTileV11 {
    readonly destination: GridTileV11;
    readonly distance: number;
    /** The origin is excluded, and the destination is included. */
    readonly path: readonly GridTileV11[];
}

const key = (tile: GridTileV11): string => tile.x + ',' + tile.y;
/** North, east, south, west: stable shortest-path tie-break. */
const DIRECTIONS: readonly GridTileV11[] = [
    { x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 },
];

/**
 * Reachable cells under a single movement command. Hostile units block traversal; optional friendly tiles are transit-only and never valid endpoints;
 * ordinary defeated units do not; callers must explicitly include special retained remains
 * in `occupied`. Callers must exclude the mover from `occupied`.
 */
export function reachableTilesV11(layout: GridLayoutV11, origin: GridTileV11,
    occupied: readonly GridTileV11[], maxSteps: number,
    transitOnly: readonly GridTileV11[] = []): readonly ReachableTileV11[] {
    if (!Number.isSafeInteger(maxSteps) || maxSteps < 0 ||
        !Number.isSafeInteger(layout.width) || !Number.isSafeInteger(layout.height) ||
        layout.width < 1 || layout.height < 1 || layout.width * layout.height > 65536) {
        throw Error('invalid movement grid or step limit');
    }
    const inside = (tile: GridTileV11): boolean => Number.isSafeInteger(tile.x) && Number.isSafeInteger(tile.y) &&
        tile.x >= 0 && tile.y >= 0 && tile.x < layout.width && tile.y < layout.height;
    if (!inside(origin)) throw Error('movement origin outside grid');
    const forbidden = new Set([...layout.blocked, ...occupied].map(key));
    const transit = new Set(transitOnly.map(key));
    if (forbidden.has(key(origin))) throw Error('movement origin blocked');
    const paths = new Map<string, readonly GridTileV11[]>();
    const queue: GridTileV11[] = [origin];
    paths.set(key(origin), []);
    const results: ReachableTileV11[] = [];
    for (let cursor = 0; cursor < queue.length; cursor++) {
        const at = queue[cursor];
        const currentPath = paths.get(key(at))!;
        if (currentPath.length >= maxSteps) continue;
        for (const direction of DIRECTIONS) {
            const next = { x: at.x + direction.x, y: at.y + direction.y };
            const id = key(next);
            if (!inside(next) || forbidden.has(id) || paths.has(id)) continue;
            const path = [...currentPath, next];
            paths.set(id, path);
            queue.push(next);
            if (!transit.has(id)) results.push({ destination: next, distance: path.length, path });
        }
    }
    return results;
}

export function shortestMovePathV11(layout: GridLayoutV11, origin: GridTileV11,
    destination: GridTileV11, occupied: readonly GridTileV11[], maxSteps: number,
    transitOnly: readonly GridTileV11[] = []): readonly GridTileV11[] | null {
    return reachableTilesV11(layout, origin, occupied, maxSteps, transitOnly)
        .find(tile => tile.destination.x === destination.x && tile.destination.y === destination.y)?.path ?? null;
}
