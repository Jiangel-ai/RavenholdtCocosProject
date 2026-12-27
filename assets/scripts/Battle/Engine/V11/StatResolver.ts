import { DAMAGE_CHANNELS } from './Contracts';
import type {
    ActionCapabilityV11, CombatStatsV11, DamageChannelV11,
    EffectDefinitionV11, EffectInstanceV11, EffectModifierV11,
    ElementIdV11, SourceEffectDefinitionV11,
} from './Contracts';
import { resolveEffectiveElementV11 } from './EffectRules';

/** A source grant is a persistent equipment/aura contribution, not a unit Buff. */
export interface ActiveSourceGrantV11 {
    readonly instanceId: string;
    readonly definition: SourceEffectDefinitionV11;
    readonly createdSequence: number;
}
export interface StatContextV11 {
    readonly baseElement: ElementIdV11 | null;
    readonly baseStats: CombatStatsV11;
    readonly effects: readonly EffectInstanceV11[];
    readonly definitions: ReadonlyMap<string, EffectDefinitionV11>;
    readonly sources: readonly ActiveSourceGrantV11[];
    readonly passiveModifiers?: readonly EffectModifierV11[];
}
interface Contribution {
    readonly modifier: EffectModifierV11;
    readonly stacks: number;
    readonly sequence: number;
    readonly id: string;
}

const STAT_PROPERTIES = ['maxHp', 'atk', 'def', 'matk', 'mdef', 'critBp', 'moveRange', 'actionCount', 'moveCount'];
const CONTROL_KINDS = ['stun', 'silence', 'root', 'disarm', 'taunt', 'fear'];
const CAPABILITIES: readonly ActionCapabilityV11[] = [
    'move.voluntary', 'move.forced', 'attack.weapon', 'attack.unarmed',
    'skill.spell', 'skill.martial', 'item.use', 'reaction.counterattack',
    'reaction.guard', 'reaction.intercept', 'reaction.overwatch',
    'reaction.counterspell', 'action.wait',
];
const NUMERIC_PROPERTIES = new Set([
    ...STAT_PROPERTIES.map(name => 'stat.' + name),
    ...DAMAGE_CHANNELS.map(name => 'resist.' + name),
    ...CONTROL_KINDS.map(name => 'control.resist.' + name),
    'control.resist', 'damage.outgoing', 'damage.incoming', 'heal.received',
    ...DAMAGE_CHANNELS.map(name => 'damage.outgoing.' + name),
    ...DAMAGE_CHANNELS.map(name => 'damage.incoming.' + name),
]);

/** Stage-2 runtime rejects unknown modifiers instead of silently ignoring them. */
export function validateRuntimeModifiersV11(modifiers: readonly EffectModifierV11[]): void {
    for (const modifier of modifiers) {
        if (!Number.isSafeInteger(modifier.value)) throw Error('unsafe modifier value');
        if (modifier.operation === 'forbid') {
            if (!CAPABILITIES.some(cap => modifier.propertyId === 'capability.' + cap)) {
                throw Error('unsupported forbidden capability: ' + modifier.propertyId);
            }
        } else if (!NUMERIC_PROPERTIES.has(modifier.propertyId)) {
            throw Error('unsupported v11 numeric property: ' + modifier.propertyId);
        }
    }
}

function contributions(context: StatContextV11): Contribution[] {
    const result: Contribution[] = [];
    for (const [i, modifier] of (context.passiveModifiers ?? []).entries()) result.push({modifier, stacks:1, sequence:-1, id:`passive.${i}`});
    for (const effect of context.effects) {
        const definition = context.definitions.get(effect.effectId);
        if (!definition) throw Error('missing active effect definition: ' + effect.effectId);
        for (const modifier of definition.modifiers) {
            result.push({ modifier, stacks: effect.stacks, sequence: effect.createdSequence, id: effect.instanceId });
        }
    }
    for (const source of context.sources) {
        for (const modifier of source.definition.modifiers) {
            result.push({ modifier, stacks: 1, sequence: source.createdSequence, id: source.instanceId });
        }
    }
    return result;
}

/** Overrides win by newest creation sequence; otherwise percentages apply to base, then flats. */
export function resolveNumericPropertyV11(context: StatContextV11, propertyId: string, base: number): number {
    if (!NUMERIC_PROPERTIES.has(propertyId)) throw Error('unsupported numeric property: ' + propertyId);
    if (!Number.isSafeInteger(base)) throw Error('invalid property base');
    const entries = contributions(context).filter(row => row.modifier.propertyId === propertyId);
    const overrides = entries.filter(row => row.modifier.operation === 'override')
        .sort((a, b) => b.sequence - a.sequence || a.id.localeCompare(b.id));
    if (overrides.length > 0) return overrides[0].modifier.value;
    let flat = 0;
    let percentBp = 0;
    for (const row of entries) {
        const delta = row.modifier.value * row.stacks;
        if (!Number.isSafeInteger(delta)) throw Error('modifier stacks overflow');
        if (row.modifier.operation === 'add_flat') flat += delta;
        else if (row.modifier.operation === 'add_percent_bp') percentBp += delta;
    }
    if (!Number.isSafeInteger(flat) || !Number.isSafeInteger(percentBp)) throw Error('modifier sum overflow');
    const product = base * Math.max(0, 10000 + percentBp);
    if (!Number.isSafeInteger(product)) throw Error('modifier product overflow');
    const value = Math.floor(product / 10000) + flat;
    if (!Number.isSafeInteger(value)) throw Error('modifier result overflow');
    return value;
}

export function resolveCombatStatsV11(context: StatContextV11): CombatStatsV11 {
    const stat = (key: keyof Omit<CombatStatsV11, 'resistances'>): number => {
        const raw = resolveNumericPropertyV11(context, 'stat.' + key, context.baseStats[key]);
        return key === 'maxHp' ? Math.max(1, raw) : key === 'critBp'
            ? Math.max(0, Math.min(10000, raw)) : Math.max(0, raw);
    };
    const resistances = {} as Record<DamageChannelV11, number>;
    for (const channel of DAMAGE_CHANNELS) {
        resistances[channel] = resolveNumericPropertyV11(
            context, 'resist.' + channel, context.baseStats.resistances[channel],
        );
    }
    return {
        maxHp: stat('maxHp'), atk: stat('atk'), def: stat('def'),
        matk: stat('matk'), mdef: stat('mdef'), critBp: stat('critBp'),
        moveRange: stat('moveRange'), actionCount: stat('actionCount'),
        moveCount: stat('moveCount'), resistances,
    };
}

export function resolveElementFromContextV11(context: StatContextV11): ElementIdV11 | null {
    const overrides = context.effects.flatMap(effect => {
        const override = context.definitions.get(effect.effectId)?.elementOverride;
        return override ? [{ instanceId: effect.instanceId, createdSequence: effect.createdSequence,
            element: override.element, priority: override.priority }] : [];
    });
    for (const source of context.sources) {
        const override = source.definition.elementOverride;
        if (override) overrides.push({ instanceId: source.instanceId, createdSequence: source.createdSequence,
            element: override.element, priority: override.priority });
    }
    return resolveEffectiveElementV11(context.baseElement, overrides);
}

export function resolveDeniedCapabilitiesV11(context: StatContextV11): ActionCapabilityV11[] {
    const denied = new Set<ActionCapabilityV11>();
    for (const effect of context.effects) {
        const control = context.definitions.get(effect.effectId)?.control;
        for (const restriction of control?.restrictions ?? []) {
            for (const capability of restriction.deny) denied.add(capability);
        }
    }
    for (const row of contributions(context)) {
        if (row.modifier.operation === 'forbid' && row.modifier.value > 0) {
            denied.add(row.modifier.propertyId.slice('capability.'.length) as ActionCapabilityV11);
        }
    }
    return [...denied].sort();
}
