/** Pure UI projections of authoritative v11 area and terrain data.
 * The functions never simulate damage, reaction priority, or terrain rules. */
import type { SkillDefinitionV11, TerrainDefinitionV11, TerrainInstanceV11 } from
    '../Battle/Engine/V11/Contracts';
import type { BattlePreview } from '../Battle/Session/contracts/BattleSessionTypes';
import { areaTilesV11 } from '../Battle/Engine/V11/SkillArea';
import type { GridTileV11 } from '../Battle/Engine/V11/GridPathfinder';

export function areaImpactTilesV11(skill: SkillDefinitionV11 | null | undefined,
    draft: BattlePreview | null, aimedTile: GridTileV11 | null,
    aimedDirection: import('../Battle/Engine/V11/Contracts').AreaDirectionV11 | null,
    width: number, height: number): readonly GridTileV11[] {
    if (!skill?.area) return [];
    const center = draft?.target?.kind === 'tile' ? draft.target : aimedTile;
    if (!center) return [];
    const direction = draft?.target?.kind === 'tile' ? draft.target.direction : aimedDirection || undefined;
    if (skill.area.shape !== 'diamond' && !direction) return [];
    return areaTilesV11(center, skill.area, direction, width, height);
}

export interface HpDifferenceV11 {
    readonly startRatio: number;
    readonly lengthRatio: number;
    readonly afterRatio: number;
    readonly amount: number;
    readonly tone: 'damage' | 'heal';
}
/** A blood-bar segment represents the difference, not a fabricated second HP value. */
export function hpDifferenceV11(before: number, after: number, maxHp: number): HpDifferenceV11 | null {
    if (![before, after, maxHp].every(Number.isFinite) || maxHp <= 0 || before === after) return null;
    const from = Math.max(0, Math.min(1, before / maxHp));
    const to = Math.max(0, Math.min(1, after / maxHp));
    return { startRatio: Math.min(from, to), lengthRatio: Math.abs(to - from), afterRatio: to,
        amount: Math.abs(after - before), tone: after < before ? 'damage' : 'heal' };
}

export type TerrainDetailProjectionV11 = Pick<TerrainInstanceV11, 'instanceId' | 'terrainId' | 'position' | 'sourceUnitId' | 'sourceTeamId' | 'remainingRounds'>;

export interface TerrainDetailV11 {
    readonly title: string;
    readonly transition: string;
    readonly duration: string;
    readonly description: string;
    readonly preview: boolean;
}
export function terrainDetailV11(tile: GridTileV11, definitions: readonly TerrainDefinitionV11[],
    current: TerrainDetailProjectionV11 | null,
    change?: NonNullable<BattlePreview['forecast']>['terrain'][number]): TerrainDetailV11 {
    const next = change ? change.after : current;
    const definition = definitions.find(t => t.id === next?.terrainId);
    const name = (instance: TerrainDetailProjectionV11 | null): string =>
        definitions.find(t => t.id === instance?.terrainId)?.name || instance?.terrainId || '普通';
    return {
        title: (definition?.name || '普通地形') + (change ? ' · 预计变化' : ' · 当前'),
        transition: change ? name(current) + ' → ' + name(next) : '位置 (' + tile.x + ',' + tile.y + ')',
        duration: next ? '剩余 ' + next.remainingRounds + ' 回合 · 移动力 -' +
            (definition?.moveRangePenalty || 0) : '无附加地形效果',
        description: definition?.description || (change ? '地形效果已清除' : '无附加效果'),
        preview: !!change,
    };
}
