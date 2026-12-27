import type { DamageCommitOptionsV11, DamageCommitV11 } from '../../BattleAuthorityContracts';
import type { CombatEffectPortV11 } from '../../BattleAuthorityContracts';
import type { EffectSourceRefV11, SkillStepV11 } from '../Contracts';
import { multiplyBpFloor } from '../CombatMath';

/** A single deterministic effect primitive shared by active casts, reactions and passives.
 * Scheduling, targeting, interruption and reaction windows remain with their callers.
 * MUST be called inside the authoritative transaction. */
export interface DamageStepContextV11 {
    readonly battle: CombatEffectPortV11;
    readonly targetUnitId: string;
    readonly casterUnitId: string;
    readonly origin: NonNullable<DamageCommitOptionsV11['origin']>;
    readonly skillId?: string;
    readonly sourceEffectInstanceId?: string;
    readonly stackMultiplier?: number;
    readonly suppressElementRelation?: boolean;
}

export interface SupportStepContextV11 {
    readonly battle: CombatEffectPortV11;
    readonly targetUnitId: string;
    readonly casterUnitId: string;
    readonly source: EffectSourceRefV11;
    readonly surface: 'active' | 'reaction' | 'passive';
    readonly stackMultiplier?: number;
    readonly stepScopeId?: string;
    readonly reactivationReason?: string;
}

function scale(value: number, multiplier: number): number {
    if (!Number.isSafeInteger(multiplier) || multiplier < 1) throw Error('invalid trigger stack multiplier');
    const result = value * multiplier;
    if (!Number.isSafeInteger(result)) throw Error('stack-scaled trigger overflow');
    return result;
}

export function executeDamageStepV11(step: Extract<SkillStepV11, { kind: 'damage' }>,
    ctx: DamageStepContextV11): DamageCommitV11 {
    const multiplier = ctx.stackMultiplier ?? 1;
    const base = ctx.suppressElementRelation ?
        { ...step.damage, flags: { ...step.damage.flags, applyElementRelation: false } } : step.damage;
    const damage = multiplier === 1 ? base : { ...base, scaling: {
        ...base.scaling, flat: scale(base.scaling.flat, multiplier),
        coefficientBp: scale(base.scaling.coefficientBp, multiplier),
    } };
    return ctx.battle.damage({ ...damage, sourceUnitId: ctx.casterUnitId,
        targetUnitId: ctx.targetUnitId,
        ...(ctx.skillId !== undefined ? { skillId: ctx.skillId } : {}), stepId: step.id },
    { origin: ctx.origin, ...(ctx.sourceEffectInstanceId !== undefined ?
        { sourceEffectInstanceId: ctx.sourceEffectInstanceId } : {}) });
}

/** Handles common non-damage steps. Returns false for special/terrain/redirect steps.
 * Reaction and cast schedulers preserve their own ordering and event boundaries. */
export function executeSupportStepV11(step: SkillStepV11, ctx: SupportStepContextV11): boolean {
    const core = ctx.battle;
    const multiplier = ctx.stackMultiplier ?? 1;
    const amount = (value: number): number => scale(value, multiplier);
    if (step.kind === 'heal') {
        const stats = core.getStats(ctx.casterUnitId);
        const healing = amount(step.flat) + (step.stat === null ? 0 :
            multiplyBpFloor(stats[step.stat], amount(step.coefficientBp)));
        // Passive clock healing historically validates after both terms have been added.
        if (ctx.surface === 'passive' && (!Number.isSafeInteger(healing) || healing < 0))
            throw Error('invalid trigger healing');
        core.heal(ctx.targetUnitId, healing);
        return true;
    }
    if (step.kind === 'effect.apply') {
        core.applyEffect({ targetUnitId: ctx.targetUnitId, effectId: step.effectId, source: ctx.source,
            ...(step.strength !== undefined ? { strength: step.strength } : {}),
            ...(step.durationOverride !== undefined ? { durationOverride: step.durationOverride } : {}),
            ...(step.hitChargesOverride !== undefined ? { hitChargesOverride: step.hitChargesOverride } : {}) });
        return true;
    }
    if(step.kind==='action.manage'){
        if(ctx.surface!=='active')throw Error('DEV567 action management active only');
        core.manageAction(ctx.casterUnitId,ctx.targetUnitId,step);return true;
    }
    if (step.kind === 'effect.manage') {
        if(ctx.surface!=='active')throw Error('DEV56 status management active only');
        core.manageStatus(ctx.casterUnitId,ctx.targetUnitId,step);
        return true;
    }
    if (step.kind === 'effect.cleanse') {
        core.cleanse(ctx.targetUnitId, { category: (['ravenholdt-v35-dev1','ravenholdt-v35-dev2','ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(core.pack.ravenholdtProfile?.id??'')) ? step.category??'debuff' : 'debuff', tagsAny: step.tagsAny, maxCount: step.maxCount });
        return true;
    }
    if (step.kind === 'shield.add') {
        if (ctx.surface === 'passive' && (step.lifetime !== 'effect_duration' || !step.duration))
            throw Error('unsupported clock shield');
        if (ctx.surface === 'active' && step.lifetime === 'current_step')
            throw Error('current_step shield requires reaction window');
        core.addShield({ targetUnitId: ctx.targetUnitId, source: ctx.source,
            amount: amount(step.amount), lifetime: step.lifetime,
            ...(step.lifetime === 'current_step' ? { stepScopeId: ctx.stepScopeId } :
                { duration: step.duration }) });
        return true;
    }
    if (step.kind === 'action.interrupt') {
        if (ctx.surface === 'passive') throw Error('stage-3 explicit interrupt not yet supported');
        core.interruptCastByUnit(ctx.targetUnitId, step.interruptTags);
        return true;
    }
    if (step.kind === 'action.reactivate') {
        if (ctx.surface !== 'active') throw Error('reactivation is only allowed for active skill steps');
        core.grantReactivation(ctx.targetUnitId, ctx.reactivationReason ?? 'skill:' + ctx.source.contentId, step.credits);
        return true;
    }
    return false;
}

/** E6: fixed-point authoritative damage shared by terrain entry and terminal backlash.
 * Preserves V11 event payloads exactly: terminal damage has passive origin and NO
 * stepId, while tile-entry damage has the historical terrain stepId and default
 * active origin. Neither opens an attack.hit reaction window by itself. */
export interface FixedDamageContextV11 {
    readonly battle: CombatEffectPortV11;
    readonly sourceUnitId: string;
    readonly targetUnitId: string;
    readonly flat: number;
    readonly channel: import('../Contracts').DamageChannelV11;
    readonly kind: 'terminal_backlash' | 'terrain_entry';
    readonly stepId?: string;
}
export function executeFixedDamageV11(ctx: FixedDamageContextV11): DamageCommitV11 {
    const terminal = ctx.kind === 'terminal_backlash';
    return ctx.battle.damage({
        sourceUnitId: ctx.sourceUnitId, targetUnitId: ctx.targetUnitId, channel: ctx.channel,
        ...((['ravenholdt-v35-dev1','ravenholdt-v35-dev2','ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(ctx.battle.pack.ravenholdtProfile?.id??'')) ? {attackKind:'fixed' as const,attackElement:null,damageClass:terminal?'direct' as const:'terrain' as const}:{}),
        scaling: { flat: ctx.flat, stat: null, coefficientBp: 0 },
        defense: { stat: null, coefficientBp: 0 },
        flags: { canCrit: false, applyElementRelation: false, ignoreDefense: true,
            ignoreResistance: terminal, ignoreShield: false },
        ...(ctx.stepId === undefined ? {} : { stepId: ctx.stepId }),
    }, terminal ? { origin: 'passive' } : (['ravenholdt-v35-dev1','ravenholdt-v35-dev2','ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(ctx.battle.pack.ravenholdtProfile?.id??''))?{origin:'environment'}:{});
}
