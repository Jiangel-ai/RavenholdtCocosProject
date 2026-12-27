import type {
    ReactionDefinitionV11,
    ReactionTriggerEventV11, ReactionWindowV11,
} from './Contracts';
import { AuthoritativeBattleV11 } from './AuthoritativeBattle';
import type { ReactionGrantV11, DamageCommitV11 } from './AuthoritativeBattle';
import { checkReactionEligibilityV11, selectEligibleReactionsV11 } from './ReactionRules';
import type { ReactionCandidateV11, ReactionWindowContextV11 } from './ReactionRules';
import { evaluateBattleConditionsV11 } from './conditions/ConditionEvaluator';
import { ReactionTriggerIndexV11 } from './reactions/ReactionTriggerIndex';
import { collectReactionCandidatesV11 } from './reactions/ReactionTriggerResolver';
import type { ReactionModeV11 } from './reactions/ReactionTriggerResolver';
export type { ReactionModeV11 } from './reactions/ReactionTriggerResolver';
import { compareReactionExecutionV11, reactionStepTargetV11 } from './reactions/ReactionExecutionPolicy';
export { compareSpatialReactionsV11 } from './reactions/ReactionExecutionPolicy';
import { executeDamageStepV11, executeSupportStepV11 } from './effects/CombatEffectExecutor';

export interface ReactionStepContextV11 {
    readonly casterUnitId: string;
    readonly targetUnitId: string;
    readonly stepScopeId: string;
    readonly castId: string;
    readonly skillId: string;
    readonly stepId: string;
    /** Only a direct unit-locked attack may be intercepted. */
    readonly canRedirectTo: (unitId: string) => boolean;
    readonly suppressAssist?: boolean;
}
export interface ReactionBeforeResultV11 {
    readonly targetUnitId: string;
    readonly interrupted: boolean;
}

interface WindowState {
    readonly window: ReactionWindowV11;
    readonly eventType: ReactionTriggerEventV11;
    readonly triggerEventId: string;
    readonly windowEventId: string;
    readonly sourceUnitId: string;
    targetUnitId: string;
    readonly origin: 'active' | 'reaction';
    readonly stepScopeId?: string;
    readonly canRedirectTo?: (unitId: string) => boolean;
    readonly originReactionId?: string;
    readonly previewSkillId?: string;
    suppressAssist?: boolean;
    redirected: boolean;
    hpLost: number;
    shieldAbsorbed: number;
}

/**
 * Automatic, deterministic reactions inside the caller's authoritative transaction.
 * There is deliberately NO shared reaction-point pool. Each grant has independent
 * per-round, per-root, per-trigger usage and cooldown; optional normal resource costs
 * are paid via the battle's existing resource transaction.
 *
 * No mutable scheduler counters: a failed transaction or detached preview rolls back
 * all usage, damage and events together with the parent action.
 */
export interface ReactionPreviewCandidateV11 {
    readonly unitId: string;
    readonly reactionId: string;
    readonly tags: readonly string[];
}
export class ReactionSchedulerV11 {
    private readonly triggerIndex: ReactionTriggerIndexV11;
    private readonly virtualPositions = new Map<string, { x: number; y: number }>();
    clearVirtualPositions(): void { this.virtualPositions.clear(); }
    private position(unitId: string): { x: number; y: number } {
        return this.virtualPositions.get(unitId) || this.battle.getUnit(unitId).position;
    }
    constructor(readonly battle: AuthoritativeBattleV11, readonly mode: ReactionModeV11 = 'all') {
        this.triggerIndex = new ReactionTriggerIndexV11(battle.pack.reactions);
    }

    /** Spell counterplay at cast commit, before charge or the first instant step. */
    onCastStarted(casterUnitId: string): boolean {
        const window = this.open('before_step', 'skill.cast.started', casterUnitId, casterUnitId, 'active');
        if (!window) return false;
        this.run(window);
        return !this.battle.getActiveCast(casterUnitId);
    }

    beforeDamageStep(context: ReactionStepContextV11): ReactionBeforeResultV11 {
        const window = this.open('before_step', 'skill.step.targeted',
            context.casterUnitId, context.targetUnitId, 'active', context.stepScopeId,
            context.canRedirectTo);
        if (window) {window.suppressAssist=context.suppressAssist;this.run(window);}
        return { targetUnitId: window?.targetUnitId ?? context.targetUnitId,
            interrupted: !this.battle.getCast(context.castId) };
    }

    /** Passive damage triggers are drained by the caller before this after-step window. */
    /** Movement engine hook; call after a committed tile entry, inside execute(). */
    onUnitEnteredTile(movingUnitId: string, tileEntryEventId?: string): void {
        const window = this.open('after_step', 'unit.enter.tile',
            movingUnitId, movingUnitId, 'active', undefined, undefined, tileEntryEventId);
        if (window) this.run(window);
    }

    afterDamageStep(sourceUnitId: string, targetUnitId: string, result: DamageCommitV11,
        damageEventId: string, origin: 'active' | 'reaction', originReactionId?: string, suppressAssist=false): void {
        if(result.evaded)return;
        const events: ReactionTriggerEventV11[] = ['attack.hit'];
        if (result.shieldAbsorbed > 0) events.push('shield.absorbed');
        if (result.hpLost > 0) events.push('hp.lost');
        for (const eventType of events) {
            const window = this.open('after_step', eventType, sourceUnitId, targetUnitId,
                origin, undefined, undefined, damageEventId + ':' + eventType, originReactionId);
            if (!window) continue;
            window.suppressAssist=suppressAssist;
            window.hpLost = result.hpLost;
            window.shieldAbsorbed = result.shieldAbsorbed;
            this.run(window);
        }
    }

    afterPrimaryRH35(sourceUnitId:string,targetUnitId:string,eventId:string):void {
        const window=this.open('after_step','combat.primary.completed',sourceUnitId,targetUnitId,'active',undefined,undefined,eventId);
        if(window)this.run(window);
    }
    /** DEV3: dedicated windows; never create nested DUELs. */
    combatStageRH35(stage:'combat.preempt'|'combat.assist.before'|'combat.assist.during'|'combat.assist.after',
        sourceUnitId:string,targetUnitId:string,scope:string):void {
        if(!['ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.battle.pack.ravenholdtProfile?.id??''))return;
        if(this.battle.getUnit(sourceUnitId).hp<=0||this.battle.getUnit(targetUnitId).hp<=0)return;
        const window=this.open('after_step',stage,sourceUnitId,targetUnitId,'active',undefined,undefined,scope+':'+stage);
        if(window)this.run(window);
    }
    /** Read-only candidate scan. Does not commit, spend resources, or exclude a candidate
     * because another possible reaction would execute first. */
    inspectCandidates(window: ReactionWindowV11, eventType: ReactionTriggerEventV11,
        sourceUnitId: string, targetUnitId: string, origin: 'active' | 'reaction' = 'active',
        originReactionId?: string, hpLost = 1, previewSkillId?: string): readonly ReactionPreviewCandidateV11[] {
        const state: WindowState = {
            window, eventType, sourceUnitId, targetUnitId, origin,
            originReactionId, previewSkillId, hpLost, shieldAbsorbed: 0, redirected: false,
            triggerEventId: 'preview:' + eventType, windowEventId: 'preview:' + eventType,
            canRedirectTo: id => id !== targetUnitId &&
                this.battle.getUnit(id).teamId === this.battle.getUnit(targetUnitId).teamId,
        };
        const context: ReactionWindowContextV11 = {
            window, eventType, origin,
            rootReactionCount: this.battle.getRootReactionCount(),
            maxReactionsPerRoot: this.battle.pack.rules.reaction.maxReactionsPerRoot,
        };
        return this.collect(state).filter(c => !checkReactionEligibilityV11(c, context))
            .map(c => ({ unitId: c.ownerUnitId, reactionId: c.definition.id, tags: c.definition.tags }));
    }

    private hasListener(window: ReactionWindowV11, eventType: ReactionTriggerEventV11): boolean {
        return this.triggerIndex.hasActiveListener(this.battle, window, eventType);
    }

    private open(window: ReactionWindowV11, eventType: ReactionTriggerEventV11,
        sourceUnitId: string, targetUnitId: string, origin: 'active' | 'reaction',
        stepScopeId?: string, canRedirectTo?: (unitId: string) => boolean,
        causeEventId?: string, originReactionId?: string): WindowState | null {
        if (!this.hasListener(window, eventType)) return null;
        if (this.battle.getTriggerDepth() >= this.battle.pack.rules.reaction.maxEventDepth) return null;
        if (this.battle.getRootReactionCount() >= this.battle.pack.rules.reaction.maxReactionsPerRoot) return null;
        const triggerEventId = causeEventId ??
            this.battle.getRootActionId() + ':' + eventType + ':' + (stepScopeId ?? 'cast');
        const windowEventId = this.battle.emitReactionWindow(window, eventType, triggerEventId,
            sourceUnitId, targetUnitId, stepScopeId);
        return { window, eventType, triggerEventId, windowEventId, sourceUnitId, targetUnitId, origin,
            ...(stepScopeId ? { stepScopeId } : {}),
            ...(canRedirectTo ? { canRedirectTo } : {}),
            ...(originReactionId ? { originReactionId } : {}),
            redirected: false, hpLost: 0, shieldAbsorbed: 0 };
    }

    private run(window: WindowState): void {
        // Recollect after every commit: interception, death, dispel and resource costs
        // can invalidate candidates or make a previously unavailable candidate valid.
        while (this.battle.getRootReactionCount() < this.battle.pack.rules.reaction.maxReactionsPerRoot) {
            if(window.eventType.startsWith('combat.assist.')||window.eventType==='combat.preempt') {
                if(this.battle.getUnit(window.sourceUnitId).hp<=0||this.battle.getUnit(window.targetUnitId).hp<=0)break;
            }
            if (window.window === 'before_step' &&
                (!this.battle.getActiveCast(window.sourceUnitId) ||
                    this.battle.getUnit(window.targetUnitId).hp <= 0)) break;
            const context: ReactionWindowContextV11 = {
                window: window.window, eventType: window.eventType, origin: window.origin,
                rootReactionCount: this.battle.getRootReactionCount(),
                maxReactionsPerRoot: this.battle.pack.rules.reaction.maxReactionsPerRoot,
            };
            const candidates = [...selectEligibleReactionsV11(this.collect(window), context)].sort((a, b) =>
                compareReactionExecutionV11(a, b, window.sourceUnitId, window.targetUnitId,
                    id => this.position(id), !!this.battle.pack.ravenholdtProfile, ['ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.battle.pack.ravenholdtProfile?.id??'')));
            const chosen = candidates[0];
            if (!chosen) break;
            const grant: ReactionGrantV11 = {
                reactionId: chosen.definition.id, ownerUnitId: chosen.ownerUnitId,
                grantInstanceId: chosen.grantInstanceId, createdSequence: chosen.createdSequence,
            };
            this.battle.withReactionContext(window.windowEventId, () => {
                // Revalidate immediately before spending anything.
                const refreshed = this.collect(window).find(c =>
                    c.grantInstanceId === grant.grantInstanceId &&
                    c.ownerUnitId === grant.ownerUnitId && c.definition.id === grant.reactionId);
                if (!refreshed || checkReactionEligibilityV11(refreshed, context)) return;
                if(!this.battle.admitTriggerQuotaRH35(grant.ownerUnitId,chosen.definition.triggerQuota))return;
                this.battle.consumeReaction(grant, window.triggerEventId,
                    chosen.definition.usage.cooldownRounds ?? 0, chosen.definition.costs);
                this.executeSteps(chosen.definition, grant, window);
                this.battle.flushTriggers();
            });
        }
    }

    private collect(window: WindowState): ReactionCandidateV11[] {
        return collectReactionCandidatesV11(this.battle, this.triggerIndex, this.mode,
            window, id => this.position(id));
    }

    private executeSteps(definition: ReactionDefinitionV11, grant: ReactionGrantV11, window: WindowState): void {
        const source = { kind: 'unit' as const, contentId: definition.id,
            casterUnitId: grant.ownerUnitId, sourceInstanceId: grant.grantInstanceId };
        let lastHpLost = window.hpLost;
        for (const step of definition.steps) {
            if (this.battle.getUnit(grant.ownerUnitId).hp <= 0) break;
            // 'selected' is the threatened unit before damage, the attacker after damage;
            // an interrupt always addresses the original attacking/acting caster.
            const targetId = (window.eventType==='combat.assist.before'||window.eventType==='combat.assist.during') && step.target==='selected' ? window.sourceUnitId : reactionStepTargetV11(step, grant.ownerUnitId,
                window.sourceUnitId, window.targetUnitId, window.window, definition.trigger.reference);
            if (!this.battle.getUnit(targetId).hp && step.kind !== 'attack.redirect') continue;
            if (!evaluateBattleConditionsV11(this.battle, step.conditions ?? [], targetId, lastHpLost)) continue;
            if (step.kind === 'attack.redirect') {
                if (!window.redirected && window.canRedirectTo?.(grant.ownerUnitId)) {
                    const protectedId = window.targetUnitId;
                    const protectedPosition = this.position(protectedId);
                    this.virtualPositions.set(grant.ownerUnitId, { ...protectedPosition });
                    this.battle.emitInterception(grant.ownerUnitId, protectedId, protectedPosition);
                    window.targetUnitId = grant.ownerUnitId;
                    window.redirected = true;
                }
            } else if (step.kind === 'damage') {
                const result = executeDamageStepV11(step, { battle: this.battle,
                    casterUnitId: grant.ownerUnitId, targetUnitId: targetId,
                    skillId: definition.id, origin: 'reaction' });
                const damageEventId = result.evaded ? undefined : this.battle.latestDamageEventId();
                lastHpLost = result.hpLost;
                this.battle.flushTriggers();
                if(damageEventId)this.afterDamageStep(grant.ownerUnitId, targetId, result, damageEventId, 'reaction', definition.id, window.suppressAssist || (['ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.battle.pack.ravenholdtProfile?.id??'')&&definition.requiredCapabilities.includes('reaction.assist')));
            } else {
                executeSupportStepV11(step, { battle: this.battle, targetUnitId: targetId,
                    casterUnitId: grant.ownerUnitId, source, surface: 'reaction', stepScopeId: window.stepScopeId });
            }
            this.battle.flushTriggers();
        }
    }
}
