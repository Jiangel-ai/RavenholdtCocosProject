import type { EffectTriggerV11, EffectDefinitionV11, SourceEffectDefinitionV11 } from '../Contracts';
import { CombatTimingRegistryV11 } from './CombatTimingRegistry';

type IndexedTriggers = ReadonlyMap<string, ReadonlyMap<string, readonly EffectTriggerV11[]>>;
function indexByPoint(definitions: readonly { id: string; triggers: readonly EffectTriggerV11[] }[],
    registry: CombatTimingRegistryV11): IndexedTriggers {
    const result = new Map<string, ReadonlyMap<string, readonly EffectTriggerV11[]>>();
    for (const definition of definitions) {
        if (result.has(definition.id)) throw Error('duplicate trigger definition: ' + definition.id);
        const byPoint = new Map<string, EffectTriggerV11[]>();
        for (const trigger of definition.triggers) {
            registry.get(trigger.eventType);
            const list = byPoint.get(trigger.eventType) || [];
            list.push(trigger); // never sort: preserve definition-authored order
            byPoint.set(trigger.eventType, list);
        }
        result.set(definition.id, byPoint);
    }
    return result;
}

/** E3: content-only index. It never owns live status instances, callbacks or save data.
 * Runtime holders are read from authority on every trigger dispatch. */
export class TriggerDefinitionIndexV11 {
    private readonly effects: IndexedTriggers;
    private readonly sources: IndexedTriggers;
    constructor(effects: readonly EffectDefinitionV11[], sources: readonly SourceEffectDefinitionV11[],
        readonly registry = new CombatTimingRegistryV11()) {
        this.effects = indexByPoint(effects, registry);
        this.sources = indexByPoint(sources, registry);
    }
    effect(effectId: string, point: string): readonly EffectTriggerV11[] {
        return this.effects.get(effectId)?.get(point) ?? [];
    }
    source(sourceId: string, point: string): readonly EffectTriggerV11[] {
        return this.sources.get(sourceId)?.get(point) ?? [];
    }
    hasEffect(effectId: string, point: string): boolean { return this.effect(effectId, point).length > 0; }
    hasSource(sourceId: string, point: string): boolean { return this.source(sourceId, point).length > 0; }
}
