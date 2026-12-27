import type { AuthoritativeBattleV11 } from '../AuthoritativeBattle';
import type { ReactionCandidateV11 } from '../ReactionRules';
import { evaluateBattleConditionsV11 } from '../conditions/ConditionEvaluator';
import { ReactionTriggerIndexV11 } from './ReactionTriggerIndex';
export type ReactionModeV11 = 'all' | 'duel';
import type { ReactionWindowV11, ReactionTriggerEventV11, ReactionPolicyKindRH35, ReactionPolicyRH35 } from '../Contracts';

/** Input for one reaction window (both preview and authoritative execution). */
export interface ReactionResolutionContextV11 {
    readonly window: ReactionWindowV11;
    readonly eventType: ReactionTriggerEventV11;
    readonly sourceUnitId: string;
    readonly targetUnitId: string;
    readonly originReactionId?: string;
    readonly previewSkillId?: string;
    readonly suppressAssist?: boolean;
    readonly hpLost: number;
    readonly triggerEventId: string;
    readonly redirected: boolean;
    readonly canRedirectTo?: (unitId: string) => boolean;
}

/** Explicit development arbitration, order independent. ALLOW is not a grant. */
export function resolveReactionPoliciesRH35(policies: readonly ReactionPolicyRH35[]): boolean {
    const decisions = new Set(policies.map(p=>p.decision));
    return !decisions.has('DENY') || (decisions.has('IGNORE_DENY') && !decisions.has('CANCEL_IGNORE'));
}

/** Only the active caster and reacting candidate participate. Existing source scopes
 * are resolved by the authority before policy evaluation. */
export function reactionPolicyAllowedRH35(battle: AuthoritativeBattleV11,
    window: ReactionResolutionContextV11, candidateId: string, kind: ReactionPolicyKindRH35): boolean {
    if(!['ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(battle.pack.ravenholdtProfile?.id??''))return true;
    const caster=window.sourceUnitId, candidate=battle.getUnit(candidateId);
    const skillId=window.previewSkillId ?? battle.getActiveCast(caster)?.skillId;
    const matches=(p:ReactionPolicyRH35,ownerId:string):boolean=>{
        const scope=ownerId===candidateId?'SELF':battle.getUnit(ownerId).teamId===candidate.teamId?'ALLY':'ENEMY';
        return p.scope===scope && (p.kind===kind || (kind==='PREEMPT'&&p.kind==='COUNTER'));
    };
    const policies:ReactionPolicyRH35[]=[];
    for(const owner of new Set([caster,candidateId])){
        policies.push(...battle.reactionPoliciesRH35(owner).filter(p=>matches(p,owner)));
    }
    if(skillId) policies.push(...(battle.pack.skills.find(s=>s.id===skillId)?.reactionPolicies??[]).filter(p=>matches(p,caster)));
    return resolveReactionPoliciesRH35(policies);
}

/** E5: unified discovery path for previews and committed reaction windows.
 * Index is static; grant, range, permission, resources and usage are re-read on each scan.
 * No global callback registration, no mutable reaction usage stored here. */
export function collectReactionCandidatesV11(battle: AuthoritativeBattleV11,
    index: ReactionTriggerIndexV11, mode: ReactionModeV11, window: ReactionResolutionContextV11,
    position: (unitId: string) => { readonly x: number; readonly y: number }): ReactionCandidateV11[] {
    const result: ReactionCandidateV11[] = [];
    for (const unit of battle.getUnits()) {
        if (unit.hp <= 0) continue;
        const target = battle.getUnit(window.targetUnitId);
        const relationTarget = battle.getUnit(window.sourceUnitId);
        for (const grant of battle.getReactionGrants(unit.unitId)) {
            // Filter the point before resolving its rule and related units.
            if (!index.matches(grant.reactionId, window.window, window.eventType)) continue;
            const definition = index.get(grant.reactionId);
            if (!definition) continue;
            if(window.suppressAssist&&definition.requiredCapabilities.includes('reaction.assist'))continue;
            const reference = definition.trigger.reference === 'source' ? relationTarget : target;
            const relation = unit.unitId === reference.unitId ? 'self'
                : unit.teamId === reference.teamId ? 'ally' : 'enemy';
            if (mode === 'duel' && (relation !== 'self' || window.window !== 'after_step')) continue;
            if (definition.trigger.sourceReactionIds &&
                (!window.originReactionId || !definition.trigger.sourceReactionIds.includes(window.originReactionId))) continue;
            if (definition.trigger.ownerRelation !== relation) continue;
            const interruptOnly = definition.steps.every(step => step.kind === 'action.interrupt');
            const canInterrupt = !interruptOnly || definition.steps.some(step => {
                if (step.kind !== 'action.interrupt') return false;
                if (battle.canInterruptCastByUnit(window.sourceUnitId, step.interruptTags)) return true;
                const skill = window.previewSkillId ? battle.pack.skills.find(s => s.id === window.previewSkillId) : null;
                return !!skill?.interrupt.allowed &&
                    (skill.interrupt.allowedPhases as readonly string[]).includes('resolving') &&
                    (step.interruptTags.length === 0 || step.interruptTags.some(tag => skill.tags.includes(tag)));
            });
            const unitPosition = position(unit.unitId);
            const diamondGuard = ['ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(battle.pack.ravenholdtProfile?.id??'') && definition.steps.some(s=>s.kind==='attack.redirect');
            const rangeSubject = diamondGuard ? target : definition.trigger.range?.reference === 'source'
                ? relationTarget : definition.trigger.range?.reference === 'target' ? target : reference;
            const referencePosition = position(rangeSubject.unitId);
            const distance = Math.abs(unitPosition.x - referencePosition.x) +
                Math.abs(unitPosition.y - referencePosition.y);
            const inRange = !definition.trigger.range ||
                (distance >= definition.trigger.range.min && distance <= definition.trigger.range.max);
            const hasLegalDamageTarget = !definition.steps.some(step =>
                step.kind === 'damage' && step.target === 'selected') ||
                battle.getUnit(definition.trigger.reference==='source' && window.eventType.startsWith('combat.assist.') ? window.targetUnitId : window.sourceUnitId).hp > 0;
            const canRedirect = !definition.steps.some(step => step.kind === 'attack.redirect') ||
                (!window.redirected && !!window.canRedirectTo?.(unit.unitId));
            const ordinaryRH35 = window.eventType==='combat.primary.completed'||window.eventType==='combat.preempt';
            const basic=ordinaryRH35?battle.pack.skills.find(s=>s.id===battle.pack.units.find(u=>u.id===unit.templateId)?.basicAttackSkillId):undefined;
            const attackerPos=position(window.sourceUnitId);
            const counterDistance=Math.abs(unitPosition.x-attackerPos.x)+Math.abs(unitPosition.y-attackerPos.y);
            const ordinaryEligible=!ordinaryRH35 || (unit.unitId===target.unitId && !battle.usedOrdinaryCounterRH35(unit.unitId) &&
                !!basic && counterDistance>=basic.targeting.minRange && counterDistance<=basic.targeting.maxRange);
            const policyKind:ReactionPolicyKindRH35|undefined=window.eventType==='combat.preempt'?'PREEMPT':
                window.eventType==='combat.primary.completed'?'COUNTER':window.eventType.startsWith('combat.assist.')?'ASSIST':
                definition.steps.some(s=>s.kind==='attack.redirect')?'GUARD':undefined;
            const policyAllowed=!policyKind || reactionPolicyAllowedRH35(battle,window,unit.unitId,policyKind);
            const conditionsSatisfied = battle.canTriggerQuotaRH35(unit.unitId,definition.triggerQuota) && policyAllowed && ordinaryEligible && inRange && hasLegalDamageTarget && canInterrupt && canRedirect &&
                evaluateBattleConditionsV11(battle, definition.trigger.conditions, window.targetUnitId, window.hpLost);
            const usage = battle.getReactionUsage(unit.unitId, definition.id,
                grant.grantInstanceId, window.triggerEventId);
            result.push({ definition, ownerUnitId: unit.unitId,
                grantInstanceId: grant.grantInstanceId, createdSequence: grant.createdSequence,
                ownerRelation: relation, alive: true, conditionsSatisfied,
                deniedCapabilities: definition.requiredCapabilities.filter(capability =>
                    !battle.checkPermission(unit.unitId, [capability]).allowed),
                availableResources: unit.resources, usage });
        }
    }
    return result;
}
