import type { ConditionV11, ElementIdV11, UnitRuntimeV11, BattleContentPackV11 } from '../Contracts';

/** Read-only, deterministic query surface. Never mutate authority or consume RNG here. */
export interface ConditionQueryV11 {
    getUnit(unitId: string): Readonly<UnitRuntimeV11>;
    getBaseElement(unitId: string): ElementIdV11 | null;
    getEffectiveElement(unitId: string): ElementIdV11 | null;
    hasEffectTag(unitId: string, tag: string): boolean;
}

export interface ConditionContextV11 {
    readonly targetUnitId: string;
    readonly hpLost: number;
    readonly stepResult?: (condition: Extract<ConditionV11,{kind:'step.result'}>, targetId:string)=>boolean;
}

export type ConditionHandlerV11<K extends ConditionV11['kind'] = ConditionV11['kind']> = (
    condition: Extract<ConditionV11, { kind: K }>,
    context: ConditionContextV11,
    query: ConditionQueryV11,
) => boolean;

type Handler = (condition: ConditionV11, context: ConditionContextV11, query: ConditionQueryV11) => boolean;

/**
 * E1: one condition language for casts, passive effects and reactions.
 * Explicit handlers fail closed on unknown conditions; no implicit truthiness fallback.
 * Future kinds are added here, not independently to three schedulers.
 */
const CONDITION_HANDLERS: Readonly<Record<ConditionV11['kind'], Handler>> = {
    'step.result': (c,ctx) => ctx.stepResult?.(c as Extract<ConditionV11,{kind:'step.result'}>,ctx.targetUnitId) ?? false,
    'damage.hp_lost': (condition, ctx) => ctx.hpLost >= (condition as Extract<ConditionV11, { kind: 'damage.hp_lost' }>).minAmount,
    'target.has_effect_tag': (condition, ctx, query) => query.hasEffectTag(ctx.targetUnitId,
        (condition as Extract<ConditionV11, { kind: 'target.has_effect_tag' }>).tag),
    'unit.element': (condition, ctx, query) => {
        const match = condition as Extract<ConditionV11, { kind: 'unit.element' }>;
        return (match.identity === 'base' ? query.getBaseElement(ctx.targetUnitId) :
            query.getEffectiveElement(ctx.targetUnitId)) === match.element;
    },
};

export function evaluateConditionsV11(conditions: readonly ConditionV11[],
    context: ConditionContextV11, query: ConditionQueryV11): boolean {
    return conditions.every(condition => {
        const handle = CONDITION_HANDLERS[condition.kind] as Handler | undefined;
        if (!handle) throw Error('unsupported condition kind: ' + (condition as { kind: string }).kind);
        return handle(condition, context, query);
    });
}

/** The shared V11 authority adapter: no duplicated target/tag/element lookup in three schedulers. */
export interface BattleConditionReaderV11 {
    readonly pack: Pick<BattleContentPackV11, 'units' | 'effects'>;
    getUnit(unitId: string): UnitRuntimeV11;
    getElement(unitId: string): ElementIdV11 | null;
}

export function evaluateBattleConditionsV11(battle: BattleConditionReaderV11,
    conditions: readonly ConditionV11[], targetUnitId: string, hpLost: number, stepResult?: ConditionContextV11['stepResult']): boolean {
    return evaluateConditionsV11(conditions, { targetUnitId, hpLost, stepResult }, {
        getUnit: id => battle.getUnit(id),
        getBaseElement: id => battle.pack.units.find(def => def.id === battle.getUnit(id).templateId)!.baseElement,
        getEffectiveElement: id => battle.getElement(id),
        hasEffectTag: (id, tag) => battle.getUnit(id).effects.some(instance =>
            battle.pack.effects.some(def => def.id === instance.effectId && def.tags.includes(tag))),
    });
}
