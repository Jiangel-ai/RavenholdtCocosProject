import type { TerrainDefinitionV11, TerrainInstanceV11 } from '../Contracts';
import type { CombatEffectPortV11 } from '../../BattleAuthorityContracts';
import { executeFixedDamageV11 } from '../effects/CombatEffectExecutor';

/** E6: explicit terrain timing policy. These are internal execution windows,
 * NOT user-authored EffectTriggerV11 names (the schema retains its six points). */
export type TerrainTimingV11 = 'terrain.tile_enter' | 'terrain.round_end' | 'terrain.round_duration';

export function terrainAffectsV11(def: TerrainDefinitionV11, terrain: TerrainInstanceV11,
    teamId: string): boolean {
    return def.affects === 'all' || terrain.sourceTeamId === null ||
        (def.affects === 'enemy' ? terrain.sourceTeamId !== teamId : terrain.sourceTeamId === teamId);
}

/** Only source-defined status attachment, retaining original source identity. */
export function executeTerrainUnitEffectV11(battle: CombatEffectPortV11,
    terrain: TerrainInstanceV11, def: TerrainDefinitionV11, unitId: string,
    timing: 'onEnterEffectId' | 'onRoundEndEffectId' | 'onActionEndEffectId' | 'onActivationEndEffectId'): void {
    const unit = battle.getUnit(unitId);
    const effectId = def[timing];
    if (!effectId || unit.hp <= 0 || !terrainAffectsV11(def, terrain, unit.teamId)) return;
    battle.applyEffect({ targetUnitId: unitId, effectId,
        source: { kind: 'terrain', contentId: terrain.terrainId,
            ...(terrain.sourceUnitId ? { casterUnitId: terrain.sourceUnitId } : {}),
            sourceInstanceId: terrain.instanceId } });
}

/** Called AFTER unit.enter.tile event; status first, fixed damage second. */
export function executeTerrainEntryV11(battle: CombatEffectPortV11,
    terrain: TerrainInstanceV11, def: TerrainDefinitionV11, unitId: string): void {
    executeTerrainUnitEffectV11(battle, terrain, def, unitId, 'onEnterEffectId');
    const unit = battle.getUnit(unitId);
    if (def.onEnterDamage && unit.hp > 0 && terrainAffectsV11(def, terrain, unit.teamId)) {
        executeFixedDamageV11({ battle, kind: 'terrain_entry',
            sourceUnitId: terrain.sourceUnitId || unitId, targetUnitId: unitId,
            channel: def.onEnterDamage.channel, flat: def.onEnterDamage.flat,
            stepId: 'terrain.enter.' + terrain.terrainId });
    }
}

/** Snapshot terrain order, but query live units for EACH tile: earlier effects can kill. */
export function executeTerrainRoundEndV11(battle: CombatEffectPortV11,
    terrains: readonly TerrainInstanceV11[], definitions: readonly TerrainDefinitionV11[]): void {
    for (const terrain of [...terrains].sort((a, b) =>
        a.position.y - b.position.y || a.position.x - b.position.x)) {
        const occupant = battle.getUnits().find(unit => unit.hp > 0 &&
            unit.position.x === terrain.position.x && unit.position.y === terrain.position.y);
        if (occupant) {
            const def = definitions.find(item => item.id === terrain.terrainId)!;
            executeTerrainUnitEffectV11(battle, terrain, def, occupant.unitId, 'onRoundEndEffectId');
        }
    }
}

export interface TerrainDurationHooksV11 {
    readonly onDurationChanged: (terrain: TerrainInstanceV11, remaining: number) => void;
    readonly onExpired: (terrain: TerrainInstanceV11) => void;
}
/** Iterate the original flatMap order; preserve expire/duration event sequence. */
export function advanceTerrainRoundDurationV11(terrains: readonly TerrainInstanceV11[],
    roundEnds: number, hooks: TerrainDurationHooksV11): TerrainInstanceV11[] {
    return terrains.flatMap(terrain => {
        if (roundEnds < terrain.eligibleFromRoundTick) return [terrain];
        const remaining = terrain.remainingRounds - 1;
        if (remaining > 0) {
            hooks.onDurationChanged(terrain, remaining);
            return [{ ...terrain, remainingRounds: remaining }];
        }
        hooks.onExpired(terrain);
        return [];
    });
}

/** RH35 G08: only run after the existing holder clock, including expiry and source effects. */
export function executeTerrainHolderEndRH35(battle: CombatEffectPortV11, unitId:string,
    clock:'action'|'activation'):void {
    const unit=battle.getUnit(unitId);
    if(unit.hp<=0)return;
    const terrain=battle.getTerrains().find(t=>t.position.x===unit.position.x&&t.position.y===unit.position.y);
    if(!terrain)return;
    const def=battle.pack.terrains?.find(t=>t.id===terrain.terrainId);
    if(!def||!terrainAffectsV11(def,terrain,unit.teamId))return;
    executeTerrainUnitEffectV11(battle,terrain,def,unitId,clock==='action'?'onActionEndEffectId':'onActivationEndEffectId');
    battle.flushTriggers();
    const damage=clock==='action'?def.onActionEndDamage:def.onActivationEndDamage;
    if(damage&&battle.getUnit(unitId).hp>0)executeFixedDamageV11({battle,kind:'terrain_entry',
        sourceUnitId:terrain.sourceUnitId??unitId,targetUnitId:unitId,channel:damage.channel,flat:damage.flat,
        stepId:'terrain.'+clock+'_end.'+terrain.terrainId});
    battle.flushTriggers();
}
