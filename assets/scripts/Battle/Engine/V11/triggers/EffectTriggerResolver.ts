import type { EffectTriggerV11, ConditionV11 } from '../Contracts';
import { TriggerDefinitionIndexV11 } from './TriggerDefinitionIndex';

/** Contract of one synchronous timing dispatch, within the authoritative transaction. */
export interface TriggerDispatchV11 {
    readonly conditionsMet: (conditions: readonly ConditionV11[]) => boolean;
    readonly execute: (trigger: EffectTriggerV11) => void;
    readonly admit?: (trigger: EffectTriggerV11) => boolean;
    /** Invoked immediately after a triggered effect, preserving the existing drain boundary. */
    readonly afterExecute?: () => void;
    /** Rechecked before the next trigger; useful for status expiry, removal and death. */
    readonly stillValid?: () => boolean;
}

/** E3/E4: static lookup + live eligibility checks, no permanent status listeners.
 * The caller decides duration, chain ordering and terminal exceptions. */
export class EffectTriggerResolverV11 {
    constructor(private readonly index: TriggerDefinitionIndexV11) {}
    effect(effectId: string, timing: string, dispatch: TriggerDispatchV11): void {
        this.run(this.index.effect(effectId, timing), dispatch);
    }
    source(sourceId: string, timing: string, dispatch: TriggerDispatchV11): void {
        this.run(this.index.source(sourceId, timing), dispatch);
    }
    private run(triggers: readonly EffectTriggerV11[], dispatch: TriggerDispatchV11): void {
        for (const trigger of triggers) {
            if (dispatch.stillValid && !dispatch.stillValid()) break;
            if (!dispatch.conditionsMet(trigger.conditions)) continue;
            if (dispatch.admit && !dispatch.admit(trigger)) continue;
            dispatch.execute(trigger);
            dispatch.afterExecute?.();
        }
    }
}
