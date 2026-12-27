/** E3: Authoritative trigger-point catalog. Presentation events are intentionally excluded.
 * Adding a point here does not emit it: an action/movement/round producer must explicitly dispatch it.
 * Existing V11 schema continues to accept the six built-in points only. */
export type CombatTimingPhaseV11 = 'before' | 'after' | 'finalize';
export type CombatTimingScopeV11 = 'unit' | 'action' | 'skill_step' | 'tile' | 'global';
export interface CombatTimingDefinitionV11 {
    readonly id: string;
    readonly scope: CombatTimingScopeV11;
    readonly phase: CombatTimingPhaseV11;
    readonly ordering: 'created_sequence' | 'rule_specific';
    readonly deathPolicy: 'stop' | 'terminal_only';
}

export const BUILTIN_TIMINGS_V11: readonly CombatTimingDefinitionV11[] = [
    { id: 'holder.action_end', scope: 'unit', phase: 'finalize', ordering: 'created_sequence', deathPolicy: 'stop' },
    { id: 'holder.activation_end', scope: 'unit', phase: 'finalize', ordering: 'created_sequence', deathPolicy: 'stop' },
    { id: 'round.end', scope: 'global', phase: 'finalize', ordering: 'created_sequence', deathPolicy: 'stop' },
    { id: 'unit.damaged', scope: 'unit', phase: 'after', ordering: 'created_sequence', deathPolicy: 'stop' },
    { id: 'effect.applied', scope: 'unit', phase: 'after', ordering: 'created_sequence', deathPolicy: 'stop' },
    { id: 'effect.removed', scope: 'unit', phase: 'after', ordering: 'created_sequence', deathPolicy: 'stop' },
];

export class CombatTimingRegistryV11 {
    private readonly definitions = new Map<string, CombatTimingDefinitionV11>();
    constructor(items: readonly CombatTimingDefinitionV11[] = BUILTIN_TIMINGS_V11) {
        for (const item of items) {
            if (!item.id || this.definitions.has(item.id)) throw Error('duplicate/empty combat timing: ' + item.id);
            this.definitions.set(item.id, Object.freeze({ ...item }));
        }
    }
    has(point: string): boolean { return this.definitions.has(point); }
    get(point: string): CombatTimingDefinitionV11 {
        const def = this.definitions.get(point);
        if (!def) throw Error('unknown combat timing: ' + point);
        return def;
    }
    list(): readonly CombatTimingDefinitionV11[] { return [...this.definitions.values()]; }
    /** Extensions require a producer and content-schema support before authoring them in V11 packs. */
    withTiming(definition: CombatTimingDefinitionV11): CombatTimingRegistryV11 {
        return new CombatTimingRegistryV11([...this.list(), definition]);
    }
}
