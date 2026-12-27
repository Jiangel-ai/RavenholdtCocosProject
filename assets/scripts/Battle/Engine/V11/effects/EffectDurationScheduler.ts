import type { EffectInstanceV11, EffectDefinitionV11, ShieldInstanceV11 } from '../Contracts';

export type EffectClockV11 = 'holder_action_end' | 'holder_activation_end' | 'round_end';

/** E4: callback adapter avoids exposing authoritative mutable unit arrays to this scheduler. */
export interface DurationClockHooksV11 {
    readonly isAlive: () => boolean;
    readonly listEffects: () => readonly EffectInstanceV11[];
    readonly findEffect: (instanceId: string) => EffectInstanceV11 | undefined;
    readonly definition: (effectId: string) => EffectDefinitionV11;
    readonly hasTrigger: (effectId: string) => boolean;
    readonly triggerEffect: (effect: EffectInstanceV11) => void;
    readonly decrementEffect: (effect: EffectInstanceV11) => void;
    readonly listShields: () => readonly ShieldInstanceV11[];
    readonly findShield: (instanceId: string) => ShieldInstanceV11 | undefined;
    readonly decrementShield: (shield: ShieldInstanceV11) => void;
    readonly triggerSources: () => void;
    readonly drain: () => void;
}

/**
 * E4: exact V11 ordering contract:
 * eligible effect snapshot sorted by createdSequence/instanceId;
 * trigger each effect, settle its children, decrement it, settle expiry events;
 * then shields, then equipment/source triggers, then final drain.
 * Never change this to "all triggers first, all expiry afterwards".
 */
export function advanceEffectClockV11(clock: EffectClockV11, tick: number, hooks: DurationClockHooksV11): void {
    const eligible = (instance: EffectInstanceV11): boolean => clock === 'holder_action_end' ?
        instance.eligibleFromActionSequence <= tick : clock === 'holder_activation_end' ?
            instance.eligibleFromActivationTick <= tick : instance.eligibleFromRoundTick <= tick;
    const effects = hooks.listEffects().filter(effect => {
        const definition = hooks.definition(effect.effectId);
        return eligible(effect) && (definition.duration.clock === clock || hooks.hasTrigger(effect.effectId));
    }).sort((a, b) => a.createdSequence - b.createdSequence || a.instanceId.localeCompare(b.instanceId));
    for (const effect of effects) {
        if (!hooks.isAlive()) break;
        const current = hooks.findEffect(effect.instanceId);
        if (!current) continue;
        const definition = hooks.definition(current.effectId);
        hooks.triggerEffect(current);
        if (!hooks.isAlive()) break;
        const latest = hooks.findEffect(effect.instanceId);
        if (latest && definition.duration.clock === clock && latest.eligibleFromClockTick <= tick &&
            latest.remainingDuration !== null) hooks.decrementEffect(latest);
        hooks.drain(); // expiry/removed passives settle before next status
    }
    const shields = hooks.listShields().filter(shield =>
        shield.clock === clock && shield.eligibleFromClockTick <= tick)
        .sort((a, b) => a.createdSequence - b.createdSequence || a.instanceId.localeCompare(b.instanceId));
    for (const shield of shields) {
        if (!hooks.isAlive()) break;
        const current = hooks.findShield(shield.instanceId);
        if (current && current.remainingDuration !== null) hooks.decrementShield(current);
    }
    if (hooks.isAlive()) hooks.triggerSources();
    hooks.drain();
}
