import type {
    ActionCapabilityV11, EffectCategoryV11, EffectDefinitionV11,
    EffectImmunityRuleV11, ElementIdV11,
} from './Contracts';

export interface ElementOverrideInstanceV11 {
    readonly instanceId: string;
    readonly element: ElementIdV11;
    readonly priority: number;
    readonly createdSequence: number;
}

/** Overrides are resolved, never written back to the immutable base element. */
export function resolveEffectiveElementV11(
    baseElement: ElementIdV11 | null,
    overrides: readonly ElementOverrideInstanceV11[],
): ElementIdV11 | null {
    if (overrides.length === 0) return baseElement;
    const sorted = [...overrides].sort((a, b) =>
        b.priority - a.priority ||
        b.createdSequence - a.createdSequence ||
        (a.instanceId < b.instanceId ? -1 : a.instanceId > b.instanceId ? 1 : 0),
    );
    return sorted[0].element;
}

/** A control application never rolls a random resistance chance. */
export function resolveControlDurationV11(
    baseDuration: number,
    generalResistanceBp: number,
    specificResistanceBp: number,
    maxResistanceBp: number,
): { readonly duration: number; readonly effectiveResistanceBp: number } {
    if (!Number.isSafeInteger(baseDuration) || baseDuration <= 0) throw Error('invalid control duration');
    for (const value of [generalResistanceBp, specificResistanceBp, maxResistanceBp]) {
        if (!Number.isSafeInteger(value)) throw Error('invalid control resistance');
    }
    if (maxResistanceBp < 0 || maxResistanceBp > 10000) throw Error('invalid resistance cap');
    const effectiveResistanceBp = Math.max(0, Math.min(maxResistanceBp, generalResistanceBp + specificResistanceBp));
    const numerator = baseDuration * (10000 - effectiveResistanceBp);
    if (!Number.isSafeInteger(numerator)) throw Error('control duration overflow');
    return { duration: Math.max(1, Math.ceil(numerator / 10000)), effectiveResistanceBp };
}

export function matchesEffectImmunityV11(
    effect: Pick<EffectDefinitionV11, 'id' | 'tags'>,
    rule: EffectImmunityRuleV11,
): boolean {
    const { effectIds, tagsAny, tagsAll } = rule.match;
    if (!effectIds?.length && !tagsAny?.length && !tagsAll?.length) return false;
    if (effectIds && !effectIds.includes(effect.id)) return false;
    if (tagsAny && !tagsAny.some(tag => effect.tags.includes(tag))) return false;
    if (tagsAll && !tagsAll.every(tag => effect.tags.includes(tag))) return false;
    return true;
}

export function isEffectImmuneV11(
    effect: Pick<EffectDefinitionV11, 'id' | 'tags'>,
    immunities: readonly EffectImmunityRuleV11[],
): boolean {
    return immunities.some(rule => matchesEffectImmunityV11(effect, rule));
}

export function checkActionPermissionV11(
    required: readonly ActionCapabilityV11[],
    denied: readonly ActionCapabilityV11[],
): { readonly allowed: boolean; readonly blockedBy: readonly ActionCapabilityV11[] } {
    const denySet = new Set(denied);
    const blockedBy = [...new Set(required.filter(capability => denySet.has(capability)))];
    return { allowed: blockedBy.length === 0, blockedBy };
}

export interface CleanseCandidateV11 {
    readonly instanceId: string;
    readonly effectId: string;
    readonly createdSequence: number;
}

/** Deterministic cleanse; one selected instance removes all of its merged stacks. */
export function selectCleanseV11(
    candidates: readonly CleanseCandidateV11[],
    definitions: ReadonlyMap<string, EffectDefinitionV11>,
    options: { readonly category: EffectCategoryV11 | 'any'; readonly tagsAny: readonly string[]; readonly maxCount: number; readonly fifo?: boolean },
): readonly CleanseCandidateV11[] {
    if (!Number.isSafeInteger(options.maxCount) || options.maxCount < 0) throw Error('invalid cleanse count');
    return candidates.filter(candidate => {
        const definition = definitions.get(candidate.effectId);
        if (!definition || !definition.dispel.dispellable) return false;
        if (options.category !== 'any' && definition.category !== options.category) return false;
        if (options.tagsAny.length > 0 && !options.tagsAny.some(tag => definition.dispel.tags.includes(tag))) return false;
        return true;
    }).sort((a, b) => {
        const aPriority = definitions.get(a.effectId)!.cleansePriority;
        const bPriority = definitions.get(b.effectId)!.cleansePriority;
        return (options.fifo ? 0 : bPriority - aPriority) || a.createdSequence - b.createdSequence || (a.instanceId < b.instanceId ? -1 : a.instanceId > b.instanceId ? 1 : 0);
    }).slice(0, options.maxCount);
}
