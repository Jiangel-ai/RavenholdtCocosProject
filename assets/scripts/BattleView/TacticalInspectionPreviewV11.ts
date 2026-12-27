import type { GridTileV11, ReachableTileV11 } from '../Battle/Engine/V11/GridPathfinder';
import type { SkillDefinitionV11, TerrainDefinitionV11, TerrainInstanceV11,
    EffectDefinitionV11 } from '../Battle/Engine/V11/Contracts';

const key = (p: GridTileV11): string => p.x + ',' + p.y;

/** A view-only attack envelope; never used to authorize a skill cast. Movement takes precedence. */
export function inspectionRangesV11(origin: GridTileV11,
    reachable: readonly ReachableTileV11[], basicAttack: SkillDefinitionV11 | undefined,
    width: number, height: number): { move: readonly GridTileV11[]; attack: readonly GridTileV11[] } {
    const move = reachable.map(r => r.destination);
    if (!basicAttack) return { move, attack: [] };
    const moving = new Set(move.map(key));
    const attacked = new Map<string, GridTileV11>();
    for (const from of [origin, ...move]) {
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
            const distance = Math.abs(x - from.x) + Math.abs(y - from.y);
            const tile = { x, y };
            if (!moving.has(key(tile)) && distance >= basicAttack.targeting.minRange &&
                distance <= basicAttack.targeting.maxRange) attacked.set(key(tile), tile);
        }
    }
    return { move, attack: [...attacked.values()] };
}

export type PathRiskV11 = 'none' | 'warning' | 'damage';
export type TerrainRiskProjectionV11 = Pick<import('../Battle/Engine/V11/Contracts').TerrainInstanceV11, 'position' | 'terrainId' | 'sourceTeamId'>;
/**
 * Only authored, live, team-applicable terrain can color a route. A DOT applied
 * on entry is red even if its HP loss happens at action end; slowing terrain is amber.
 * This is a warning overlay, not a second combat simulation.
 */
export function terrainPathRiskV11(tile: GridTileV11, teamId: string,
    terrains: readonly TerrainRiskProjectionV11[], definitions: readonly TerrainDefinitionV11[],
    effects: readonly EffectDefinitionV11[]): PathRiskV11 {
    const terrain = terrains.find(t => key(t.position) === key(tile));
    const def = terrain && definitions.find(t => t.id === terrain.terrainId);
    if (!terrain || !def) return 'none';
    if (terrain.sourceTeamId && def.affects !== 'all' &&
        (def.affects === 'enemy' ? terrain.sourceTeamId === teamId : terrain.sourceTeamId !== teamId)) return 'none';
    if (def.onEnterDamage) return 'damage';
    const effect = effects.find(e => e.id === def.onEnterEffectId);
    if (effect && (effect.tags.includes('dot') || effect.triggers.some(t =>
        t.steps.some(s => s.kind === 'damage')))) return 'damage';
    if (effect?.category === 'debuff' || def.moveRangePenalty > 0) return 'warning';
    return 'none';
}
