import type {
    ActionExecutionResultV11, ActionStatusV11, BattleContentPackV11, BattleTransactionV11,
    CastInstanceV11, ResourceCostV11, SkillDefinitionV11, SkillStepV11,
    UnitRuntimeV11,
} from './Contracts';
import { AuthoritativeBattleV11 } from './AuthoritativeBattle';
import type { DamageCommitV11 } from './AuthoritativeBattle';
import { evaluateBattleConditionsV11 } from './conditions/ConditionEvaluator';
import { executeDamageStepV11, executeSupportStepV11 } from './effects/CombatEffectExecutor';
import { ReactionSchedulerV11 } from './ReactionScheduler';
import type { ReactionModeV11 } from './ReactionScheduler';
import { selectTargetsRH35, revalidateTargetRH35 } from './TargetQueryRH35';
import { areaTilesV11, CARDINAL_DIRECTIONS_V11 } from './SkillArea';

/** Active actions are submitted explicitly. Reactions do not use this scheduler. */
export type ActionCommandV11 =
    | { readonly kind: 'cast'; readonly actionId: string; readonly unitId: string;
        readonly skillId: string; readonly target?: CastTargetInputV11 }
    | { readonly kind: 'continue' | 'wait' | 'auto_skip'; readonly actionId: string; readonly unitId: string };
export type CastTargetInputV11 =
    | { readonly kind: 'unit'; readonly unitId: string }
    | { readonly kind: 'tile'; readonly x: number; readonly y: number; readonly direction?: import('./Contracts').AreaDirectionV11 };
export interface ScheduledActionV11 {
    readonly result: ActionExecutionResultV11;
    /** A rejected command has no committed transaction and consumes no action. */
    readonly transaction: BattleTransactionV11 | null;
}
type LockedTarget = CastInstanceV11['lockedTarget'];
type CastEndStatus = 'completed' | 'interrupted' | 'fizzled' | 'terminated';
interface AdvanceResult {
    readonly status: Exclude<ActionStatusV11, 'rejected' | 'error'>;
    readonly reasonCode?: string;
}

/**
 * Stage-3 orchestration only: the battle core owns all state, resources and RNG.
 * One action opportunity is one rollback-safe transaction. Skill steps are
 * settled sequentially with a passive-trigger drain at every safe boundary.
 */
export class ActionSchedulerV11 {
    private readonly skills = new Map<string, SkillDefinitionV11>();
    readonly reactions: ReactionSchedulerV11;
    constructor(readonly battle: AuthoritativeBattleV11, reactionMode: ReactionModeV11 = 'all') {
        this.reactions = new ReactionSchedulerV11(battle, reactionMode);
        for (const skill of battle.pack.skills) this.skills.set(skill.id, skill);
    }

    beginActivation(unitId: string, transactionId: string): BattleTransactionV11 {
        return this.battle.execute(transactionId, core => {
            core.beginActivation(unitId);
            core.markActivatedThisRound(unitId);
        }).transaction;
    }
    finishActivation(unitId: string, transactionId: string): BattleTransactionV11 {
        return this.battle.execute(transactionId, core => core.finishActivation(unitId)).transaction;
    }
    finishRound(transactionId: string): BattleTransactionV11 {
        return this.battle.execute(transactionId, core => core.finishRound()).transaction;
    }
    cancelCast(unitId: string, transactionId: string): BattleTransactionV11 | null {
        if (!this.battle.getActiveCast(unitId)) return null;
        return this.battle.execute(transactionId, core => {
            const cast = core.getActiveCast(unitId);
            if (!cast) throw Error('cast vanished before cancellation');
            core.endCast(cast.castId, 'cancelled', 'voluntary_cancel');
        }).transaction;
    }

    /** Full-resolution preview on a detached battle clone, not an approximate formula. */
    preview(command: ActionCommandV11): ScheduledActionV11 {
        const detached = AuthoritativeBattleV11.restore(this.battle.pack, this.battle.snapshot());
        return new ActionSchedulerV11(detached).perform(command);
    }

    perform(command: ActionCommandV11): ScheduledActionV11 {
        const failure = this.validateCommand(command);
        if (failure) return this.rejected(command.actionId, failure);
        const previousCastId = command.kind === 'continue' ? this.battle.getActiveCast(command.unitId)?.castId : undefined;
        const { result: advance, transaction } = this.battle.execute(command.actionId, core => {
            core.beginAction(command.unitId);
            let outcome: AdvanceResult;
            if (command.kind === 'auto_skip') {
                core.emitCastEvent('action.skipped', { actionId: command.actionId, reasonCode: 'control_incapacitated' }, command.unitId);
                outcome = { status: 'skipped', reasonCode: 'control_incapacitated' };
            } else if (command.kind === 'wait') {
                outcome = { status: 'completed' };
            } else if (command.kind === 'cast') {
                outcome = this.startCast(core, command);
            } else {
                outcome = this.continueCast(core, command.unitId, command.actionId);
            }
            core.flushTriggers();
            core.finishAction(command.unitId, outcome.status);
            core.flushTriggers();
            // A DOT at action end may kill a caster with a still-pending cast.
            if (outcome.status === 'pending' && core.getUnit(command.unitId).hp === 0) {
                outcome = { status: 'terminated', reasonCode: 'caster_dead' };
            }
            return outcome;
        });
        const castEvent = transaction.emittedEvents.find(event => event.type === 'skill.cast.started');
        const active = this.battle.getActiveCast(command.unitId);
        const castId = active?.castId ?? previousCastId ?? (castEvent?.type === 'skill.cast.started' ? castEvent.payload.castId : undefined);
        return {
            result: {
                actionId: command.actionId, ...(castId ? { castId } : {}),
                status: advance.status,
                ...(advance.reasonCode ? { reasonCode: advance.reasonCode } : {}),
                committedChangeIds: transaction.committedChanges.map(change => change.changeId),
                stateRevision: this.battle.snapshot().revision,
            },
            transaction,
        };
    }

    private rejected(actionId: string, reasonCode: string): ScheduledActionV11 {
        return { result: { actionId, status: 'rejected', reasonCode,
            committedChangeIds: [], stateRevision: this.battle.snapshot().revision }, transaction: null };
    }

    private validateCommand(command: ActionCommandV11): string | null {
        if (!command.actionId || !command.unitId) return 'invalid_action_identity';
        if (!['cast', 'continue', 'wait', 'auto_skip'].includes(command.kind)) return 'invalid_action_kind';
        if (this.battle.hasFinishedActionId(command.actionId)) return 'duplicate_action_id';
        const unit = this.battle.getUnits().find(u => u.unitId === command.unitId);
        if (!unit) return 'unknown_unit';
        if (unit.hp <= 0) return 'unit_dead';
        if (this.battle.getActiveActivationUnitId() !== command.unitId) return 'not_active_unit';
        if (this.battle.getActionOpportunitiesLeft(command.unitId) <= 0) return 'no_action_opportunities';
        const active = this.battle.getActiveCast(command.unitId);
        if(unit.extraAttackPending&&command.kind!=='wait'&&command.kind!=='auto_skip'&&(command.kind!=='cast'||command.skillId!==this.template(unit).basicAttackSkillId))return 'extra_attack_only';
        if (command.kind === 'continue') {
            return active ? null : 'no_active_cast';
        }
        if (command.kind === 'auto_skip') {
            return !this.battle.checkPermission(command.unitId, ['action.wait']).allowed
                ? null : 'not_incapacitated';
        }
        if (command.kind === 'wait') {
            if (active) return 'cast_active';
            return this.battle.checkPermission(command.unitId, ['action.wait']).allowed
                ? null : 'action_forbidden';
        }
        if (active) return 'cast_active';
        if (!('skillId' in command)) return 'invalid_action_kind';
        const skill = this.skills.get(command.skillId);
        if (!skill) return 'unknown_skill';
        const template = this.template(unit);
        if (!template.skillIds.includes(skill.id)) return 'skill_not_owned';
        if (skill.passive) return 'passive_cannot_cast';
        if (skill.id !== template.basicAttackSkillId && unit.equippedSkillIds &&
            !unit.equippedSkillIds.includes(skill.id)) return 'skill_not_equipped';
        if (!this.battle.checkPermission(command.unitId, skill.requiredCapabilities).allowed) return 'action_forbidden';
        if (this.battle.getRound() < this.battle.getSkillReadyRound(command.unitId, skill.id)) return 'skill_cooldown';
        const availability = this.battle.getSkillAvailability(command.unitId, skill.id);
        if (availability.maxUses !== null && availability.used >= availability.maxUses) return 'skill_uses_exhausted';
        if (availability.charges !== null && availability.charges <= 0) return 'skill_charges_empty';
        if ((skill.targeting.lock === 'resolve_area' || skill.steps.some(step => step.target === 'area')) &&
            !skill.area) return 'area_geometry_not_defined';
        if (skill.steps.some(step => step.kind === 'shield.add' && step.lifetime === 'current_step')) {
            return 'step_shield_requires_reaction_window';
        }
        const locked = this.lockTarget(command.unitId, skill, command.target);
        if (!locked) return 'invalid_target';
        const firstPulse = skill.timeline.mode === 'channel' && skill.timeline.firstPulseOnStart;
        const costs = firstPulse ? [...skill.initialCosts, ...skill.upkeepCosts] : skill.initialCosts;
        if (!this.battle.canPayCosts(command.unitId, costs)) return 'insufficient_resources';
        return null;
    }

    private template(unit: UnitRuntimeV11): BattleContentPackV11['units'][number] {
        return this.battle.pack.units.find(row => row.id === unit.templateId)!;
    }
    private withinRange(caster: UnitRuntimeV11, target: { readonly x: number; readonly y: number },
        skill: SkillDefinitionV11): boolean {
        const distance = Math.abs(caster.position.x - target.x) + Math.abs(caster.position.y - target.y);
        return distance >= skill.targeting.minRange && distance <= this.battle.effectiveSkillRange(caster.unitId,skill);
    }
    private matchesTeam(caster: UnitRuntimeV11, target: UnitRuntimeV11, skill: SkillDefinitionV11): boolean {
        switch (skill.targeting.team) {
            case 'self': return caster.unitId === target.unitId;
            case 'ally': return caster.teamId === target.teamId && caster.unitId !== target.unitId;
            case 'friendly': return caster.teamId === target.teamId;
            case 'enemy': return caster.teamId !== target.teamId;
            case 'any': return true;
        }
    }
    private lockTarget(casterId: string, skill: SkillDefinitionV11,
        input?: CastTargetInputV11): LockedTarget | null {
        const caster = this.battle.getUnit(casterId);
        if (skill.targeting.mode === 'self') {
            if (input && (input.kind !== 'unit' || input.unitId !== casterId)) return null;
            return { kind: 'self' };
        }
        if (skill.targeting.mode === 'unit') {
            if (!input || input.kind !== 'unit') return null;
            const target = this.battle.getUnits().find(row => row.unitId === input.unitId);
            if (!target || target.hp <= 0 || !this.withinRange(caster, target.position, skill) ||
                !this.matchesTeam(caster, target, skill)) return null;
            return skill.targeting.lock === 'lock_tile'
                ? { kind: 'tile', x: target.position.x, y: target.position.y }
                : { kind: 'unit', id: target.unitId };
        }
        if (!input || input.kind !== 'tile') return null;
        const { width, height } = this.battle.getScenario();
        if (!Number.isSafeInteger(input.x) || !Number.isSafeInteger(input.y) ||
            input.x < 0 || input.y < 0 || input.x >= width || input.y >= height ||
            !this.withinRange(caster, input, skill)) return null;
        const path=skill.steps.find((s):s is Extract<SkillStepV11,{kind:'target.path'}>=>s.kind==='target.path');
        if(path){const dx=input.x-caster.position.x,dy=input.y-caster.position.y;if(!dx&&!dy||dx&&dy&&(path.directions==='CARDINAL_4'||Math.abs(dx)!==Math.abs(dy)))return null;}
        if(skill.steps.some(s=>s.conditions?.some(c=>c.kind==='step.result'&&c.test==='completed'&&skill.steps.some(p=>p.id===c.stepId&&p.kind==='movement.displace'&&p.operation==='TELEPORT')))&&(this.battle.getScenario().blocked.some(t=>t.x===input.x&&t.y===input.y)||this.battle.getUnits().some(u=>u.hp>0&&u.position.x===input.x&&u.position.y===input.y)||this.battle.getScenario().interactables?.some(t=>!t.attachedUnitId&&t.position.x===input.x&&t.position.y===input.y)))return null;
        if (skill.area && skill.area.shape !== 'diamond' &&
            (!input.direction || !CARDINAL_DIRECTIONS_V11.includes(input.direction))) return null;
        if (input.direction && !CARDINAL_DIRECTIONS_V11.includes(input.direction)) return null;
        return { kind: 'tile', x: input.x, y: input.y,
            ...(input.direction ? { direction: input.direction } : {}) };
    }
    private resolveTarget(core: AuthoritativeBattleV11, cast: CastInstanceV11,
        skill: SkillDefinitionV11): string | null {
        const caster = core.getUnit(cast.casterUnitId);
        if (caster.hp <= 0) return null;
        const locked = cast.lockedTarget;
        if (locked.kind === 'self') return caster.unitId;
        let target: UnitRuntimeV11 | undefined;
        if (locked.kind === 'unit') {
            target = core.getUnits().find(row => row.unitId === locked.id);
        } else {
            if (!this.withinRange(caster, { x: locked.x!, y: locked.y! }, skill)) return null;
            target = core.getUnits().find(row => row.hp > 0 && row.position.x === locked.x && row.position.y === locked.y);
            // An empty locked tile remains valid until a selected-target step needs a unit.
            if (!target && skill.targeting.mode === 'tile') return null;
        }
        return target && target.hp > 0 && this.withinRange(caster, target.position, skill) &&
            this.matchesTeam(caster, target, skill) ? target.unitId : null;
    }
    private startCast(core: AuthoritativeBattleV11, command: Extract<ActionCommandV11, { kind: 'cast' }>): AdvanceResult {
        const skill = this.skills.get(command.skillId)!;
        const lockedTarget = this.lockTarget(command.unitId, skill, command.target)!;
        core.payCosts(command.unitId, skill.initialCosts);
        core.consumeSkillAvailability(command.unitId, skill.id);
        core.setSkillCooldown(command.unitId, skill.id, skill.cooldownRounds);
        const timeline = skill.timeline;
        const charging = timeline.mode === 'charge' || timeline.mode === 'charge_then_channel';
        const cast = core.createCast({
            skillId: skill.id, casterUnitId: command.unitId,
            status: charging ? 'charging' : timeline.mode === 'instant' ? 'resolving' : 'channeling',
            startedActionId: command.actionId,
            remainingChargeOpportunities: charging ? timeline.chargeOpportunities - 1 : 0,
            completedPulses: 0, nextStepIndex: 0, lockedTarget,
            committedStepIds: [], paidInitialCosts: skill.initialCosts, runtimeDataVersion: 1,
        });
        if (this.reactions.onCastStarted(command.unitId)) {
            return { status: 'interrupted', reasonCode: 'explicit_interrupt' };
        }
        if (charging) {
            core.emitCastEvent('skill.cast.charge.progressed', {
                castId: cast.castId, skillId: skill.id, progress: 1,
            }, command.unitId, cast.castId);
            return { status: 'pending' };
        }
        if (timeline.mode === 'instant') return this.release(core, cast.castId, skill, false);
        if (timeline.mode === 'channel' && timeline.firstPulseOnStart) return this.pulse(core, cast.castId, skill);
        return { status: 'pending' };
    }
    private continueCast(core: AuthoritativeBattleV11, unitId: string, actionId: string): AdvanceResult {
        const cast = core.getActiveCast(unitId)!;
        const skill = this.skills.get(cast.skillId)!;
        if (!core.checkPermission(unitId, skill.requiredCapabilities).allowed) {
            core.emitCastEvent('action.skipped', {
                actionId, reasonCode: 'cast_blocked_by_control',
            }, unitId, cast.castId);
            return { status: 'skipped', reasonCode: 'cast_blocked_by_control' };
        }
        if (cast.status === 'charging') {
            const remaining = cast.remainingChargeOpportunities - 1;
            core.updateCast(cast.castId, { remainingChargeOpportunities: remaining });
            const timeline = skill.timeline;
            const total = timeline.mode === 'charge' || timeline.mode === 'charge_then_channel'
                ? timeline.chargeOpportunities : 0;
            core.emitCastEvent('skill.cast.charge.progressed', {
                castId: cast.castId, skillId: skill.id, progress: total - remaining,
            }, unitId, cast.castId);
            if (remaining > 0) return { status: 'pending' };
            return this.release(core, cast.castId, skill, true);
        }
        if (cast.status === 'channeling') return this.pulse(core, cast.castId, skill);
        throw Error('cannot continue cast in phase ' + cast.status);
    }
    private release(core: AuthoritativeBattleV11, castId: string, skill: SkillDefinitionV11,
        fromCharge: boolean): AdvanceResult {
        const cast = core.getCast(castId)!;
        core.updateCast(castId, { status: 'resolving' });
        core.emitCastEvent('skill.cast.released', { castId, skillId: skill.id }, cast.casterUnitId, castId);
        const status = this.executeSteps(core, castId, skill, 'on_release', 0);
        if (status) return status;
        if (skill.timeline.mode !== 'charge_then_channel') {
            core.endCast(castId, 'completed');
            return { status: 'completed' };
        }
        core.updateCast(castId, { status: 'channeling' });
        return fromCharge && skill.timeline.firstPulseOnRelease
            ? this.pulse(core, castId, skill) : { status: 'pending' };
    }
    private pulse(core: AuthoritativeBattleV11, castId: string, skill: SkillDefinitionV11): AdvanceResult {
        const cast = core.getCast(castId)!;
        if (!core.canPayCosts(cast.casterUnitId, skill.upkeepCosts)) {
            core.endCast(castId, 'terminated', 'upkeep_exhausted');
            return { status: 'terminated', reasonCode: 'upkeep_exhausted' };
        }
        core.payCosts(cast.casterUnitId, skill.upkeepCosts);
        const nextPulse = cast.completedPulses + 1;
        core.updateCast(castId, { status: 'resolving', completedPulses: nextPulse });
        core.emitCastEvent('skill.cast.pulse', {
            castId, skillId: skill.id, progress: nextPulse,
        }, cast.casterUnitId, castId);
        const status = this.executeSteps(core, castId, skill, 'on_channel_pulse', nextPulse);
        if (status) return status;
        const timeline = skill.timeline;
        if (timeline.mode !== 'channel' && timeline.mode !== 'charge_then_channel') throw Error('non-channel pulse');
        if (nextPulse >= timeline.pulses) {
            core.endCast(castId, 'completed');
            return { status: 'completed' };
        }
        core.updateCast(castId, { status: 'channeling' });
        return { status: 'pending' };
    }
    private executeSteps(core: AuthoritativeBattleV11, castId: string, skill: SkillDefinitionV11,
        timing: SkillStepV11['timing'], pulseIndex: number): AdvanceResult | null {
        let previousHpLost = 0;
        const rh35=(['ravenholdt-v35-dev1','ravenholdt-v35-dev2','ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(core.pack.ravenholdtProfile?.id??''));
        const dev3=['ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(core.pack.ravenholdtProfile?.id??'');
        let primaryTarget:string|undefined, primarySegments=0, duelOpened=false;
        const planned=skill.attackPlan==='PHASED_V1';
        let primaryClosed=false, phase:SkillStepV11['combatPhase'];
        let lastDamage:DamageCommitV11|undefined;
        const finishPrimary=():AdvanceResult|null=>{
            if(primaryClosed)return null;
            primaryClosed=true;
            if(primaryTarget&&primarySegments>0&&core.getCast(castId)&&core.getUnit(ownerId).hp>0&&core.getUnit(primaryTarget).hp>0) {
                const eventId=core.emitPrimaryCompletedRH35(castId,ownerId,primaryTarget,primarySegments);
                this.reactions.afterPrimaryRH35(ownerId,primaryTarget,eventId);
                core.flushTriggers();
                if(dev3)this.reactions.combatStageRH35('combat.assist.after',ownerId,primaryTarget,castId);
                core.flushTriggers();
            }
            if(core.getUnit(ownerId).hp<=0) {
                if(core.getCast(castId))core.endCast(castId,'terminated','caster_dead');
                return {status:'terminated',reasonCode:'caster_dead'};
            }
            return core.getCast(castId)?null:{status:'interrupted'};
        };
        // Locked once for the ENTIRE cast: multi-hit attacks never select another guard.
        let interceptorId: string | null = null;
        const ownerId = core.getCast(castId)!.casterUnitId;
        const paths=new Map<string,ReturnType<AuthoritativeBattleV11['querySkillPath']>>();
        const results=new Map<string,{reasons:Map<string,string>;kills:number}>();
        const resultTest=(c:Extract<import('./Contracts').ConditionV11,{kind:'step.result'}>,id:string)=>{const r=results.get(c.stepId);if(!r)return false;if(c.test==='killed')return r.kills>0;const reason=r.reasons.get(id)??(c.test==='completed'&&skill.steps.some(s=>s.id===c.stepId&&s.kind==='movement.displace'&&s.operation==='TELEPORT')?r.reasons.get(ownerId):undefined);return c.test==='completed'?reason==='completed':['map_boundary','blocked_tile','occupied','interactable'].includes(reason??'');};
        try {
            for (const step of skill.steps.filter(row => row.timing === timing)) {
                if(planned && step.combatPhase!==phase) {
                    phase=step.combatPhase;lastDamage=undefined;previousHpLost=0;
                    if(phase==='FOLLOWUP'||phase==='AFTER') {
                        const stopped=finishPrimary();if(stopped)return stopped;
                    }
                }
                const cast = core.getCast(castId);
                if (!cast) return { status: core.getUnit(ownerId).hp === 0 ? 'terminated' : 'interrupted' };
                if (core.getUnit(ownerId).hp <= 0) {
                    core.endCast(castId, 'terminated', 'caster_dead');
                    return { status: 'terminated', reasonCode: 'caster_dead' };
                }
                if (interceptorId && core.getUnit(interceptorId).hp <= 0) {
                    core.endCast(castId, 'terminated', 'guard_killed');
                    return { status: 'terminated', reasonCode: 'guard_killed' };
                }
                const selected: string | null = (planned?primaryTarget:undefined) ?? interceptorId ?? this.resolveTarget(core, cast, skill);
                const key = step.id + (timing === 'on_channel_pulse' ? '@pulse:' + pulseIndex : '');
                const center = cast.lockedTarget.kind === 'tile' ?
                    { x: cast.lockedTarget.x!, y: cast.lockedTarget.y! } : null;
                const tiles = step.target === 'area' && center && skill.area ?
                    areaTilesV11(center, skill.area, cast.lockedTarget.direction,
                        core.getScenario().width, core.getScenario().height) : [];
                if (step.target === 'area' && (!center || !skill.area)) throw Error('area geometry missing');
                // Terrain steps target cells, not occupants. Empty areas are valid casts.
                if (step.kind === 'terrain.apply' || step.kind === 'terrain.clear') {
                    if (evaluateBattleConditionsV11(core, step.conditions || [], ownerId, previousHpLost)) {
                        for (const tile of tiles) {
                            if (step.kind === 'terrain.apply') {
                                if (!core.getScenario().blocked.some(b => b.x === tile.x && b.y === tile.y))
                                    core.applyTerrain(step.terrainId, tile, ownerId);
                            } else core.clearTerrain(tile);
                        }
                        core.flushTriggers();
                        core.emitCastEvent('skill.step.resolved', { castId, skillId: skill.id,
                            stepId: key, status: 'executed' }, ownerId, castId, key);
                    } else core.emitCastEvent('skill.step.resolved', { castId, skillId: skill.id,
                        stepId: key, status: 'condition_skipped' }, ownerId, castId, key);
                    const current = core.getCast(castId);
                    if (!current) return { status: core.getUnit(ownerId).hp === 0 ? 'terminated' : 'interrupted' };
                    core.updateCast(castId, { committedStepIds: [...current.committedStepIds, key] });
                    continue;
                }
                const stepResult={reasons:new Map<string,string>(),kills:0};results.set(step.id,stepResult);
                if(step.kind==='target.path'||step.kind==='movement.path'){
                    let executed=false;
                    if(evaluateBattleConditionsV11(core,step.conditions??[],ownerId,previousHpLost,resultTest)){
                        if(step.kind==='target.path'){paths.set(step.id,core.querySkillPath(ownerId,castId,step));executed=true;}
                        else {const p=paths.get(step.pathRef);if(p)executed=core.moveSkillPath(ownerId,castId,step,p.tiles,p.origin);}
                    }
                    core.emitCastEvent('skill.step.resolved',{castId,skillId:skill.id,stepId:key,status:executed?'executed':'condition_skipped'},ownerId,castId,key);
                    const current=core.getCast(castId);if(!current)return {status:core.getUnit(ownerId).hp===0?'terminated':'interrupted'};
                    core.updateCast(castId,{committedStepIds:[...current.committedStepIds,key]});continue;
                }
                const queryBinding={casterId:ownerId,selectedUnitId:selected,selectedTile:center};
                const querySelection=step.target==='query'&&step.targetQuery?selectTargetsRH35(core,step.targetQuery,queryBinding):null;
                const queryEligible=(id:string)=>!querySelection||revalidateTargetRH35(core,step.targetQuery!,queryBinding,querySelection,id);
                let targets: string[];
                if(step.targetRef)targets=[...(paths.get(step.targetRef)?.targets??[])];
                else if(querySelection) targets=[...querySelection.unitIds];
                else if (step.target === 'self') targets = [ownerId];
                else if (step.target === 'area') {
                    const tileKeys = new Set(tiles.map(tile => tile.x + ',' + tile.y));
                    targets = core.getUnits().filter(u => u.hp > 0 && tileKeys.has(u.position.x + ',' + u.position.y))
                        .filter(u => this.matchesTeam(core.getUnit(ownerId), u, skill))
                        .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x ||
                            a.unitId.localeCompare(b.unitId)).map(u => u.unitId);
                } else if (selected) targets = [selected];
                else if(step.kind==='movement.displace')targets=[];
                else {
                    core.endCast(castId, 'fizzled', 'target_missing');
                    return { status: 'fizzled', reasonCode: 'target_missing' };
                }
                let executed = false;
                let hpLostThisStep = 0;
                if(planned&&step.kind==='damage')lastDamage=undefined;
                for (let targetId of targets) {
                    if (core.getUnit(targetId).hp <= 0 || !queryEligible(targetId)) continue;
                    if(planned && phase==='FOLLOWUP' && (!primaryTarget||core.getUnit(primaryTarget).hp<=0||!core.checkPermission(ownerId,skill.requiredCapabilities).allowed))continue;
                    if(planned && step.hitGate==='LANDED' && (!lastDamage||lastDamage.evaded||lastDamage.preventedBy))continue;
                    if(planned && step.hitGate==='HP_LOST' && (!lastDamage||lastDamage.hpLost<=0))continue;
                    if (!evaluateBattleConditionsV11(core, step.conditions || [], targetId, previousHpLost,resultTest)) continue;
                    if(step.kind!=='movement.displace'&&(!querySelection||step.kind!=='damage'))executed = true;
                    const source = { kind: 'skill' as const, contentId: skill.id,
                        casterUnitId: ownerId, sourceInstanceId: castId };
                    if (step.kind === 'damage') {
                        const scope = castId + ':' + key + ':' + targetId;
                        const before = (planned && primaryTarget) ? this.reactions.beforeDamageStep({
                            casterUnitId:ownerId,targetUnitId:primaryTarget,stepScopeId:scope,castId,skillId:skill.id,stepId:key,canRedirectTo:()=>false,suppressAssist:phase==='FOLLOWUP',
                        }) : interceptorId ? { targetUnitId: interceptorId, interrupted: false } : this.reactions.beforeDamageStep({
                            casterUnitId: ownerId, targetUnitId: targetId, stepScopeId: scope,
                            castId, skillId: skill.id, stepId: key,
                            canRedirectTo: unitId => {
                                if ((dev3&&skill.combatRelation!=='DUEL') || step.targetRef || step.target !== 'selected' || skill.targeting.mode !== 'unit' ||
                                    skill.targeting.lock !== 'lock_unit') return false;
                                const replacement = core.getUnit(unitId), original = core.getUnit(targetId);
                                return replacement.hp > 0 && replacement.unitId !== original.unitId &&
                                    replacement.teamId === original.teamId &&
                                    this.matchesTeam(core.getUnit(ownerId), replacement, skill);
                            },
                        });
                        if (before.interrupted) {
                            core.clearStepShields(scope);
                            return { status: 'interrupted', reasonCode: 'explicit_interrupt' };
                        }
                        targetId = before.targetUnitId;
                        if (!interceptorId && targetId !== selected && step.target === 'selected' && !step.targetRef)
                            interceptorId = targetId;
                        if (core.getUnit(targetId).hp <= 0 || !queryEligible(targetId)) { core.clearStepShields(scope); continue; }
                        if(dev3 && skill.combatRelation==='DUEL' && !duelOpened) {
                            duelOpened=true;primaryTarget=targetId;
                            this.reactions.combatStageRH35('combat.assist.before',ownerId,targetId,castId);
                            core.flushTriggers();
                            this.reactions.combatStageRH35('combat.preempt',ownerId,targetId,castId);
                            core.flushTriggers();
                            if(core.getUnit(ownerId).hp<=0||!core.getCast(castId)) {
                                core.clearStepShields(scope);
                                if(core.getCast(castId))core.endCast(castId,'terminated','caster_dead');
                                return {status:core.getUnit(ownerId).hp<=0?'terminated':'interrupted'};
                            }
                            this.reactions.combatStageRH35('combat.assist.during',ownerId,targetId,castId);
                            core.flushTriggers();
                            if(core.getUnit(ownerId).hp<=0||!core.getCast(castId)) {
                                core.clearStepShields(scope);
                                if(core.getCast(castId))core.endCast(castId,'terminated','caster_dead');
                                return {status:core.getUnit(ownerId).hp<=0?'terminated':'interrupted'};
                            }
                            if(core.getUnit(targetId).hp<=0){core.clearStepShields(scope);continue;}
                            if(!core.checkPermission(ownerId,skill.requiredCapabilities).allowed){core.clearStepShields(scope);core.endCast(castId,'interrupted','explicit_interrupt');return {status:'interrupted',reasonCode:'explicit_interrupt'};}
                        }
                        if (!evaluateBattleConditionsV11(core, step.conditions || [], targetId, previousHpLost,resultTest)) {
                            core.clearStepShields(scope); continue;
                        }
                        executed = true;
                        const result = executeDamageStepV11(step, { battle: core,
                            casterUnitId: ownerId, targetUnitId: targetId, skillId: skill.id, origin: 'active' });
                        hpLostThisStep += result.hpLost;
                        if(result.hpLost>0&&result.targetHp===0)stepResult.kills++;
                        if(planned)lastDamage=result;
                        if(rh35 && skill.combatRelation==='DUEL' && (!planned||phase==='PRIMARY')) {
                            if(primaryTarget && primaryTarget!==targetId)throw Error('RH35 duel target changed');
                            primaryTarget=targetId;primarySegments++;
                        }
                        const damageEventId = result.evaded ? undefined : core.latestDamageEventId();
                        core.flushTriggers();
                        if(damageEventId)this.reactions.afterDamageStep(ownerId, targetId, result, damageEventId, 'active',undefined,planned&&phase==='FOLLOWUP');
                        core.clearStepShields(scope);
                        // Reflected damage and counters are settled inside the same transaction.
                        // A dead attacker cannot finish this step, another hit, or a follow-up effect.
                        if (core.getUnit(ownerId).hp <= 0) {
                            if (core.getCast(castId)) core.endCast(castId, 'terminated', 'caster_dead');
                            return { status: 'terminated', reasonCode: 'caster_dead' };
                        }
                        if (interceptorId && core.getUnit(interceptorId).hp <= 0) {
                            core.endCast(castId, 'terminated', 'guard_killed');
                            return { status: 'terminated', reasonCode: 'guard_killed' };
                        }
                        // Equipped passive skills can react to a resolved hit, including a shield-only hit.
                        // Special-immunity prevention blocks subsequent status application.
                        if (!result.evaded && !result.preventedBy && (!rh35||core.getUnit(targetId).hp>0) && skill.id !== core.pack.units.find(u => u.id === core.getUnit(ownerId).templateId)?.basicAttackSkillId)
                            for (const passive of core.equippedPassives(ownerId)) {
                            if (passive.onHitApplyEffectId) core.runTriggerQuotaRH35(ownerId,passive.triggerQuota,()=>{const result=core.applyEffect({ targetUnitId: targetId,
                                effectId: passive.onHitApplyEffectId!,
                                source: { kind: 'skill', contentId: skill.id,
                                    casterUnitId: ownerId, sourceInstanceId: castId } });return result!=='immune'&&result!=='ignored';});
                        }
                    } else if(step.kind==='movement.displace'){
                        if(core.displaceRH35(ownerId,targetId,castId,step,(reason)=>stepResult.reasons.set(targetId,reason)))executed=true;
                    } else if (step.kind === 'attack.redirect') {
                        throw Error('attack.redirect is reaction-only');
                    } else {
                        if (!executeSupportStepV11(step, { battle: core, targetUnitId: targetId,
                            casterUnitId: ownerId, source, surface: 'active',
                            reactivationReason: 'skill:' + skill.id })) {
                            throw Error('unsupported active step: ' + step.kind);
                        }
                        // Each healed ally is processed independently; even a full-HP unit
                        // targeted by a heal counts as treated (development decision).
                        if (step.kind === 'heal') for (const passive of core.equippedPassives(ownerId)) {
                            if (passive.onHealCleanse) core.runTriggerQuotaRH35(ownerId,passive.triggerQuota,()=>core.cleanse(targetId, {
                                category: 'debuff', tagsAny: passive.onHealCleanse!.tagsAny,
                                maxCount: passive.onHealCleanse!.maxCount }).length>0);
                        }
                    }
                    core.flushTriggers();
                    if (!core.getCast(castId)) break;
                }
                previousHpLost = hpLostThisStep;
                core.emitCastEvent('skill.step.resolved', { castId, skillId: skill.id,
                    stepId: key, status: executed ? 'executed' : 'condition_skipped' }, ownerId, castId, key);
                const latest = core.getCast(castId);
                if (!latest) return { status: core.getUnit(ownerId).hp === 0 ? 'terminated' : 'interrupted' };
                core.updateCast(castId, { committedStepIds: [...latest.committedStepIds, key] });
            }
            if(planned)return finishPrimary();
            if(rh35 && skill.combatRelation==='DUEL' && primaryTarget &&
                primarySegments===skill.steps.filter(s=>s.kind==='damage'&&s.timing===timing).length &&
                core.getUnit(ownerId).hp>0 && core.getUnit(primaryTarget).hp>0 && core.getCast(castId)) {
                const eventId=core.emitPrimaryCompletedRH35(castId,ownerId,primaryTarget,primarySegments);
                this.reactions.afterPrimaryRH35(ownerId,primaryTarget,eventId);
                core.flushTriggers();
                if(dev3)this.reactions.combatStageRH35('combat.assist.after',ownerId,primaryTarget,castId);
                core.flushTriggers();
                if(core.getUnit(ownerId).hp<=0) {if(core.getCast(castId))core.endCast(castId,'terminated','caster_dead');return {status:'terminated',reasonCode:'caster_dead'};}
                if(!core.getCast(castId))return {status:'interrupted'};
            }
            return null;
        } finally { this.reactions.clearVirtualPositions(); }
    }
}
