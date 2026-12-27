import type { UnitDefinitionV11, TerminalEffectV11 } from '../Contracts';
import type { CombatEffectPortV11 } from '../../BattleAuthorityContracts';
import { executeFixedDamageV11 } from '../effects/CombatEffectExecutor';

/** E6: terminal-only phases deliberately bypass ordinary live-holder trigger checks.
 * The caller enters the parent unit.died reaction context BEFORE invoking this.
 * Nested deaths stay in the same authoritative transaction and event budget. */
export type TerminalTimingV11 = 'unit.death' | 'unit.kill';
export function terminalDefinitionsAtV11(template: UnitDefinitionV11,
    timing: TerminalTimingV11): readonly TerminalEffectV11[] {
    const trigger = timing === 'unit.death' ? 'on_death' : 'on_kill';
    return (template.terminalEffects ?? []).filter(def => def.trigger === trigger);
}

export interface TerminalResolutionV11 {
    readonly battle: CombatEffectPortV11;
    readonly deadUnitId: string;
    readonly killerUnitId: string;
    readonly deadTemplate: UnitDefinitionV11;
    readonly killerTemplate: UnitDefinitionV11;
    /** Call authority's original event() to preserve parent/causal IDs. */
    readonly emit: (ownerId: string, targetId: string, effect: TerminalEffectV11) => void;
}

export function resolveTerminalEffectsV11(ctx: TerminalResolutionV11): void {
    const { battle, deadUnitId, killerUnitId, emit } = ctx;
    if (killerUnitId === deadUnitId) return;
    // Death backlash is evaluated BEFORE on-kill healing, even if the killer dies.
    for (const effect of terminalDefinitionsAtV11(ctx.deadTemplate, 'unit.death')) {
        if (battle.getUnit(killerUnitId).hp <= 0) continue;
        emit(deadUnitId, killerUnitId, effect);
        executeFixedDamageV11({ battle, kind: 'terminal_backlash', sourceUnitId: deadUnitId,
            targetUnitId: killerUnitId, channel: 'physical', flat: effect.amount });
    }
    for (const effect of terminalDefinitionsAtV11(ctx.killerTemplate, 'unit.kill')) {
        if (battle.getUnit(killerUnitId).hp <= 0) continue;
        emit(killerUnitId, killerUnitId, effect);
        battle.heal(killerUnitId, effect.amount);
    }
}
