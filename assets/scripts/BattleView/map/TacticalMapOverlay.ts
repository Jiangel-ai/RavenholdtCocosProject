import type { GridTileV11 } from '../../Battle/Engine/V11/GridPathfinder';
import type { AreaDirectionV11 } from '../../Battle/Engine/V11/Contracts';
import type { TacticalPlaytestControllerV11 } from '../../Battle/Engine/V11/TacticalPlaytestController';
import type { BattlePreview, BattleReadModel } from '../../Battle/Session/contracts/BattleSessionTypes';
import { areaImpactTilesV11 } from '../TacticalAreaPresentationV11';
import { skillRangeTilesV11 } from '../TacticalCombatPresentationV11';
import { inspectionRangesV11 } from '../TacticalInspectionPreviewV11';

/** Read-only map highlighting inputs. Pending is an immutable Session preview DTO. */
export interface TacticalMapOverlayInput {
    selectedHeroId: string | null;
    rangePreviewUnitId: string | null;
    selectedSkillId: string | null;
    tempTile: GridTileV11 | null;
    pending: BattlePreview | null;
    aimTile: GridTileV11 | null;
    aimDirection: AreaDirectionV11 | null;
}

/**
 * Combat overlay reads exclusively from BattleReadModel. The host parameter remains
 * only for deployment mode and immutable content definitions; it never authorizes actions.
 */
export function buildTacticalMapOverlay(host: TacticalPlaytestControllerV11,
    phase: ReturnType<TacticalPlaytestControllerV11['getPhase']>, state: TacticalMapOverlayInput,
    readModel?: BattleReadModel | null) {
    const scenario = host.deployment.scenario;
    const model = readModel ?? null;
    const rangeId = phase === 'player' ? (state.selectedHeroId || state.rangePreviewUnitId) : null;
    const rangeUnit = rangeId ? model?.units.find(unit => unit.unitId === rangeId) : null;
    const reachable = rangeUnit
        ? (state.selectedHeroId === rangeId && rangeUnit.canControl
            ? rangeUnit.reachableTiles : rangeUnit.inspectionReachableTiles)
        : [];
    const basicId = rangeUnit?.basicAttackSkillId ?? null;
    const basicRow = basicId ? rangeUnit?.skills.find(skill => skill.skillId === basicId) : null;
    const basicDefinition = basicId ? host.basePack.skills.find(skill => skill.id === basicId) : undefined;
    const basic = basicDefinition && basicRow ? {
        ...basicDefinition, targeting: { ...basicDefinition.targeting, maxRange: basicRow.targeting.maxRange },
    } : basicDefinition;
    const ranges = rangeUnit ? inspectionRangesV11(rangeUnit.position, reachable, basic,
        model?.map.width ?? scenario.width, model?.map.height ?? scenario.height) : { move: [], attack: [] };
    const reach = new Set(ranges.move.map(tile => tile.x + ',' + tile.y));
    const attackRange = new Set(ranges.attack.map(tile => tile.x + ',' + tile.y));
    const planned = state.tempTile && state.selectedHeroId
        ? reachable.find(row => row.destination.x === state.tempTile!.x && row.destination.y === state.tempTile!.y)?.path || []
        : [];
    const path = new Set(planned.map(tile => tile.x + ',' + tile.y));
    const selectedUnit = state.selectedHeroId ? model?.units.find(unit => unit.unitId === state.selectedHeroId) : null;
    const selectedRow = phase === 'player' && selectedUnit && state.selectedSkillId
        ? selectedUnit.skills.find(skill => skill.skillId === state.selectedSkillId) : null;
    const selectedDefinition = selectedRow ? host.basePack.skills.find(skill => skill.id === selectedRow.skillId) : null;
    const selectedSkill = selectedDefinition && selectedRow ? {
        ...selectedDefinition, targeting: { ...selectedDefinition.targeting, maxRange: selectedRow.targeting.maxRange },
    } : null;
    const skillOrigin = state.tempTile || selectedUnit?.position || null;
    const impactTiles = new Set(areaImpactTilesV11(selectedSkill, state.pending, state.aimTile,
        state.aimDirection, model?.map.width ?? scenario.width, model?.map.height ?? scenario.height)
        .map(tile => tile.x + ',' + tile.y));
    const liveTerrains = model?.terrains ?? [];
    const predictedTerrains = state.pending?.valid ? state.pending.forecast?.terrain || [] : [];
    const skillArea = new Set(selectedSkill && skillOrigin
        ? skillRangeTilesV11(skillOrigin, selectedSkill, model?.map.width ?? scenario.width,
            model?.map.height ?? scenario.height).map(tile => tile.x + ',' + tile.y)
        : []);
    return { rangeId, reachable, reach, attackRange, planned, path, selectedSkill,
        skillOrigin, impactTiles, liveTerrains, predictedTerrains, skillArea };
}
