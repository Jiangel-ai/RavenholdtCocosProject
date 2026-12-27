import type {
    ActionCapabilityV11, BattleChangeV11, BattleContentPackV11, BattleEventV11,
    BattleSnapshotV11, BattleTransactionV11, CombatStatsV11, DamageRequestV11,
    EffectDefinitionV11, EffectInstanceV11, EffectSourceRefV11, ElementIdV11,
    ShieldInstanceV11, SkillStepV11, SkillDefinitionV11, SourceEffectDefinitionV11,
    UnitRuntimeV11, CastInstanceV11, ResourceCostV11, ActionStatusV11,
    ReactionUsageV11, ReactionTriggerEventV11, ReactionWindowV11, TerrainInstanceV11, ActionManagementRH35, ActionQuotaUsageRH35, TriggerQuotaRH35,
} from './Contracts';
import { displacementDirectionRH35, sameTileRH35 } from './DisplacementRH35';
import { parseBattleContentPackV11 } from './ContentValidator';
import { isBattlefieldUnitPresentV11 } from './BattlefieldUnitPresence';
import { calculateDamageV11, multiplyBpFloor } from './CombatMath';
import { isEffectiveStrengthDamageRH } from './EffectiveDamagePolicyRH';
import type { DamageBreakdownV11 } from './CombatMath';
import {
    checkActionPermissionV11, isEffectImmuneV11, matchesEffectImmunityV11,
    resolveControlDurationV11, selectCleanseV11,
} from './EffectRules';
import {
    resolveCombatStatsV11, resolveDeniedCapabilitiesV11,
    resolveElementFromContextV11, resolveNumericPropertyV11,
    validateRuntimeModifiersV11,
} from './StatResolver';
import type { ActiveSourceGrantV11, StatContextV11 } from './StatResolver';
import { contentFingerprintV11, validateBattleSnapshotV11 } from './SnapshotCodec';
import { evaluateBattleConditionsV11 } from './conditions/ConditionEvaluator';
import { executeDamageStepV11, executeSupportStepV11 } from './effects/CombatEffectExecutor';
import { TriggerDefinitionIndexV11 } from './triggers/TriggerDefinitionIndex';
import { EffectTriggerResolverV11 } from './triggers/EffectTriggerResolver';
import { advanceEffectClockV11 } from './effects/EffectDurationScheduler';
import { resolveTerminalEffectsV11 } from './terminal/TerminalEffectResolver';
import { terrainAffectsV11, executeTerrainEntryV11, executeTerrainRoundEndV11, executeTerrainHolderEndRH35,
    advanceTerrainRoundDurationV11 } from './terrain/TerrainEffectResolver';

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
function checked(value: number, name: string, min = 0): number {
    if (!Number.isSafeInteger(value) || value < min) throw Error('invalid ' + name);
    return value;
}

import type { MutableUnit, ReactionGrantV11, MutableState, SourceGrant, TriggerType, PendingTrigger, TxContext, DamageCommitV11, EffectApplyResultV11, EffectApplicationV11, ShieldApplicationV11, DamageCommitOptionsV11 } from '../BattleAuthorityContracts';
export type { ReactionGrantV11, DamageCommitV11, EffectApplyResultV11, EffectApplicationV11, ShieldApplicationV11, DamageCommitOptionsV11 } from '../BattleAuthorityContracts';

/**
 * Isolated authoritative v11 state engine. Does not alter v10 BattleState or run Cocos UI.
 * Mutations are legal only inside execute(): errors roll back state, events and RNG.
 * The stage-3 scheduler uses these commands at committed skill-step boundaries.
 */
export class AuthoritativeBattleV11 {
    readonly pack: BattleContentPackV11;
    readonly scenarioId: string;
    readonly contentHash: string;
    private readonly templates = new Map<string, BattleContentPackV11['units'][number]>();
    private readonly effects = new Map<string, EffectDefinitionV11>();
    private readonly grants: SourceGrant[] = [];
    private readonly triggerIndex: TriggerDefinitionIndexV11;
    private readonly triggerResolver: EffectTriggerResolverV11;
    private state: MutableState;
    private tx: TxContext | null = null;
    private finishingActionUnitId: string | null = null;
    private finishingActivationUnitId: string | null = null;
    private finishingRound = false;

    constructor(rawPack: unknown, scenarioId: string) {
        this.pack = parseBattleContentPackV11(rawPack);
        this.contentHash = contentFingerprintV11(this.pack);
        this.scenarioId = scenarioId;
        this.triggerIndex = new TriggerDefinitionIndexV11(this.pack.effects, this.pack.sourceEffects);
        this.triggerResolver = new EffectTriggerResolverV11(this.triggerIndex);
        for (const template of this.pack.units) this.templates.set(template.id, template);
        for (const effect of this.pack.effects) {
            validateRuntimeModifiersV11(effect.modifiers);
            this.validateTriggers(effect.triggers);
            this.effects.set(effect.id, effect);
        }
        const sourceMap = new Map<string, SourceEffectDefinitionV11>();
        for (const source of this.pack.sourceEffects) {
            validateRuntimeModifiersV11(source.modifiers);
            this.validateTriggers(source.triggers);
            sourceMap.set(source.id, source);
        }
        const scenario = this.pack.scenarios.find(item => item.id === scenarioId);
        if (!scenario) throw Error('unknown v11 scenario: ' + scenarioId);
        const occupied = new Set<string>();
        const blocked = new Set([...scenario.blocked, ...(scenario.interactables || []).filter(o => !o.attachedUnitId).map(o => o.position)]
            .map(p => p.x + ',' + p.y));
        const units: MutableUnit[] = scenario.units.map(item => {
            const key = item.position.x + ',' + item.position.y;
            const dormant=scenario.storyRules?.dormantUnitIds.includes(item.instanceId);
            if (!dormant && (blocked.has(key) || occupied.has(key))) throw Error('scenario unit on blocked or occupied tile: ' + key);
            if(!dormant)occupied.add(key);
            const template = this.templates.get(item.templateId)!;
            const equipped = item.equippedSkillIds ?? template.equippedSkillIds;
            return {
                unitId: item.instanceId, templateId: item.templateId, teamId: item.teamId,
                hp: dormant?0:item.hp ?? template.stats.maxHp, ...(dormant?{storyPresence:'dormant' as const}:{}), position: copy(item.position),
                ...(equipped ? { equippedSkillIds: copy(equipped) } : {}),
                resources: { ...copy(template.resources), ...(this.pack.ravenholdtProfile && template.strength &&
                (equipped ?? template.skillIds).includes(template.strength.enabledBySkillId)
                    ? { [template.strength.resourceId]: template.resources[template.strength.resourceId] ?? 0 } : {}) }, effects: [], shields: [],
                reactionUsage: [], actionEnds: 0, activationEnds: 0,
                actionOpportunitiesUsed: 0, movesUsed: 0, ...(['ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??'')?{movedTilesSinceAction:0}:{}), ...(['ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??'')?{actionQuotaUsage:{},extraMoveRanges:[],extraMovesGranted:0,reactivationGrantRound:0}:{}), lastActivatedRound: 0, reactivationCredits: 0, skillCooldownReadyRounds: {},
                skillUses: {}, skillCharges: {},
            };
        });
        const equipmentMap = new Map(this.pack.equipment.map(item => [item.id, item] as const));
        for (const [index, item] of scenario.equipment.entries()) {
            const definition = sourceMap.get(equipmentMap.get(item.equipmentId)!.sourceEffectId)!;
            if (definition.scope === 'area') throw Error('stage-2 requires explicit area radius; area source not supported');
            this.grants.push({
                instanceId: 'equipment:' + index + ':' + item.unitId + ':' + item.equipmentId,
                ownerUnitId: item.unitId, equipmentId: item.equipmentId,
                definition, createdSequence: -100000 + index,
            });
        }
        const terrains: TerrainInstanceV11[] = (scenario.terrainEffects || []).map((item, index) => ({
            instanceId: 'initial-terrain-' + index, terrainId: item.terrainId,
            position: copy(item.position), sourceUnitId: item.sourceUnitId || null,
            sourceTeamId: item.sourceTeamId || (item.sourceUnitId ?
                scenario.units.find(u => u.instanceId === item.sourceUnitId)!.teamId : null), createdSequence: index + 1,
            remainingRounds: this.pack.terrains!.find(t => t.id === item.terrainId)!.durationRounds,
            eligibleFromRoundTick: 1,
        }));
        this.state = {
            revision: 0, sequence: 0, rngState: scenario.seed >>> 0,
            round: 1, roundEnds: 0, units, casts: [], terrains, changes: [], events: [],
        };
    }

    private validateTriggers(triggers: readonly { readonly steps: readonly SkillStepV11[] }[]): void {
        for (const trigger of triggers) for (const step of trigger.steps) {
            if (step.target !== 'self') throw Error('stage-2 trigger requires self target: ' + step.id);
            if (step.kind === 'action.interrupt' || step.kind === 'action.reactivate')
                throw Error('active-action steps are not supported in passive triggers');
            if (step.kind === 'shield.add' && step.lifetime === 'current_step') {
                throw Error('stage-2 clock trigger cannot create current_step shield');
            }
        }
    }

    private unit(id: string): MutableUnit {
        const unit = this.state.units.find(row => row.unitId === id);
        if (!unit) throw Error('unknown unit: ' + id);
        return unit;
    }
    private alive(id: string): MutableUnit {
        const unit = this.unit(id);
        if (unit.hp <= 0) throw Error('unit dead: ' + id);
        return unit;
    }
    private transaction(): TxContext {
        if (!this.tx) throw Error('v11 mutation requires execute() transaction');
        return this.tx;
    }
    private nextSequence(): number { return ++this.state.sequence; }
    private record(kind: string, fields: Omit<BattleChangeV11, 'kind' | 'sequence' | 'changeId'>): void {
        const sequence = this.nextSequence();
        this.state.changes.push({ kind, sequence, changeId: 'change-' + sequence, ...fields });
    }
    private event(type: BattleEventV11['type'], payload: BattleEventV11['payload'],
        actorUnitId?: string, subjectUnitId?: string, castId?: string, stepId?: string): string {
        const tx = this.transaction();
        if (this.state.events.length - tx.startEvents >= this.pack.rules.reaction.maxEventsPerRoot) {
            throw Error('v11 root event limit exceeded');
        }
        const sequence = this.nextSequence();
        const eventId = 'event-' + sequence;
        this.state.events.push({
            eventId, sequence, rootActionId: tx.actionId, triggerDepth: tx.depth,
            ...(tx.parentEventId ? { parentEventId: tx.parentEventId } : {}),
            ...(actorUnitId ? { actorUnitId } : {}),
            ...(subjectUnitId ? { subjectUnitId } : {}),
            ...(castId ? { castId } : {}),
            ...(stepId ? { stepId } : {}),
            type, payload,
        } as BattleEventV11);
        return eventId;
    }
    private enqueue(type: TriggerType, holderId: string, eventId: string, hpLost = 0): void {
        const tx = this.transaction();
        tx.pending.push({ type, holderId, eventId, hpLost, depth: tx.depth + 1 });
    }

    /** All changes and triggered effects are one rollback-safe transaction. */
    execute<T>(actionId: string, work: (battle: AuthoritativeBattleV11) => T): {
        readonly result: T; readonly transaction: BattleTransactionV11;
    } {
        if (!actionId) throw Error('actionId is required');
        if (this.tx) throw Error('nested v11 transactions are forbidden');
        // Roll back only mutable battle state; do not clone the ever-growing event history.
        const before = {
            units: copy(this.state.units), casts: copy(this.state.casts), terrains: copy(this.state.terrains), revision: this.state.revision,
            sequence: this.state.sequence, rngState: this.state.rngState,
            round: this.state.round, roundEnds: this.state.roundEnds,
            activeActionUnitId: this.state.activeActionUnitId,
            activeActivationUnitId: this.state.activeActivationUnitId,
            changesLength: this.state.changes.length, eventsLength: this.state.events.length,
        };
        const tx: TxContext = {
            actionId, pending: [], startChanges: this.state.changes.length,
            startEvents: this.state.events.length, depth: 0, draining: false, strengthAwardedAOE: new Set(), rootTriggerQuota: new Map(),
        };
        this.tx = tx;
        try {
            const result = work(this);
            this.drain();
            if (this.state.units.some(unit => unit.shields.some(shield => shield.lifetime === 'current_step'))) {
                throw Error('current_step shields must be cleared before transaction commit');
            }
            this.state.revision++;
            const transaction: BattleTransactionV11 = {
                transactionId: 'tx-' + this.state.revision, actionId,
                committedChanges: copy(this.state.changes.slice(tx.startChanges)),
                emittedEvents: copy(this.state.events.slice(tx.startEvents)),
            };
            return { result, transaction };
        } catch (error) {
            this.state.units = before.units;
            this.state.casts = before.casts;
            this.state.terrains = before.terrains;
            this.state.revision = before.revision;
            this.state.sequence = before.sequence;
            this.state.rngState = before.rngState;
            this.state.round = before.round;
            this.state.roundEnds = before.roundEnds;
            this.state.activeActionUnitId = before.activeActionUnitId;
            this.state.activeActivationUnitId = before.activeActivationUnitId;
            this.state.changes.length = before.changesLength;
            this.state.events.length = before.eventsLength;
            throw error;
        } finally {
            this.tx = null;
        }
    }

    getUnit(unitId: string): UnitRuntimeV11 { return copy(this.unit(unitId)); }
    getUnits(): readonly UnitRuntimeV11[] { return copy(this.state.units); }
    getTerrains(): readonly TerrainInstanceV11[] { return copy(this.state.terrains); }
    private terrainAffects(terrain: TerrainInstanceV11, unit: MutableUnit): boolean {
        const def = (this.pack.terrains || []).find(t => t.id === terrain.terrainId)!;
        return terrainAffectsV11(def, terrain, unit.teamId);
    }
    /** Terrain changes only at committed authority boundaries; no UI preview writes here. */
    applyTerrain(terrainId: string, position: { readonly x: number; readonly y: number }, sourceUnitId: string): void {
        this.transaction();
        const def = (this.pack.terrains || []).find(t => t.id === terrainId);
        const scenario = this.getScenario();
        if (!def || !Number.isSafeInteger(position.x) || !Number.isSafeInteger(position.y) ||
            position.x < 0 || position.y < 0 || position.x >= scenario.width || position.y >= scenario.height ||
            scenario.blocked.some(t => t.x === position.x && t.y === position.y)) throw Error('invalid terrain application');
        const caster = this.alive(sourceUnitId);
        const existing = this.state.terrains.find(t => t.position.x === position.x && t.position.y === position.y);
        if (existing && existing.terrainId === terrainId && def.reapply !== 'replace') {
            const remaining = def.reapply === 'refresh' ? def.durationRounds :
                Math.max(existing.remainingRounds, def.durationRounds);
            const next: TerrainInstanceV11 = { ...existing, remainingRounds: remaining,
                eligibleFromRoundTick: this.state.roundEnds + 2 };
            this.state.terrains = this.state.terrains.map(t => t.instanceId === existing.instanceId ? next : t);
            this.record('terrain.duration.changed', { before: existing.remainingRounds, after: remaining,
                reasonCode: terrainId });
            this.event('terrain.changed', { x: position.x, y: position.y, beforeTerrainId: terrainId,
                afterTerrainId: terrainId, reasonCode: 'refreshed' }, sourceUnitId);
            return;
        }
        const sequence = this.nextSequence();
        const next: TerrainInstanceV11 = { instanceId: 'terrain-' + sequence, terrainId,
            position: copy(position), sourceUnitId, sourceTeamId: caster.teamId, createdSequence: sequence,
            remainingRounds: def.durationRounds, eligibleFromRoundTick: this.state.roundEnds + 2 };
        this.state.terrains = [...this.state.terrains.filter(t => t !== existing), next]
            .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
        this.record('terrain.applied', { before: existing?.terrainId ?? null, after: terrainId });
        this.event('terrain.changed', { x: position.x, y: position.y,
            beforeTerrainId: existing?.terrainId ?? null, afterTerrainId: terrainId,
            reasonCode: existing ? 'replaced' : 'applied' }, sourceUnitId);
    }
    clearTerrain(position: { readonly x: number; readonly y: number }): void {
        this.transaction();
        const existing = this.state.terrains.find(t => t.position.x === position.x && t.position.y === position.y);
        if (!existing) return;
        this.state.terrains = this.state.terrains.filter(t => t.instanceId !== existing.instanceId);
        this.record('terrain.cleared', { before: existing.terrainId, after: null });
        this.event('terrain.changed', { x: position.x, y: position.y,
            beforeTerrainId: existing.terrainId, afterTerrainId: null, reasonCode: 'cleared' });
    }
    getScenario(): BattleContentPackV11['scenarios'][number] {
        return this.pack.scenarios.find(s => s.id === this.scenarioId)!;
    }
    getRound(): number { return this.state.round; }
    hasFinishedActionId(actionId: string): boolean {
        return this.state.events.some(event =>
            (event.type === 'action.finished' || event.type === 'unit.movement.finished') &&
            event.payload.actionId === actionId);
    }
    /** Scheduler-owned once-per-round activation guard; legacy direct core calls stay unchanged. */
    markActivatedThisRound(unitId: string): void {
        this.transaction();
        const unit = this.alive(unitId);
        if (this.state.activeActivationUnitId !== unitId) throw Error('activation must be active before marking round');
        if (unit.lastActivatedRound === this.state.round) {
            if (!(unit.reactivationCredits && unit.reactivationCredits > 0)) throw Error('unit already activated this round');
            unit.reactivationCredits--;
            this.record('activation.reactivation.consumed', { unitId, after: unit.reactivationCredits });
        }
        unit.lastActivatedRound = this.state.round;
        this.record('activation.round.marked', { unitId, after: this.state.round });
    }
    /** Trusted skill/event extension point. Must be called inside an authoritative transaction.
     * A UI cannot change standby status merely by selecting a unit. */
    grantReactivation(unitId: string, reasonCode: string, credits = 1): void {
        this.transaction(); this.alive(unitId);
        if (!reasonCode || !Number.isSafeInteger(credits) || credits < 1 || credits > 8) {
            throw Error('invalid reactivation grant');
        }
        const unit = this.unit(unitId);
        const before = unit.reactivationCredits ?? 0;
        if(['ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??'')){
            if(credits!==1||unit.lastActivatedRound!==this.state.round||unit.reactivationGrantRound===this.state.round||before!==0)throw Error('DEV567 reactivation unavailable');
            unit.reactivationGrantRound=this.state.round;
        }
        if (before + credits > 8) throw Error('reactivation credit limit');
        unit.reactivationCredits = before + credits;
        this.record('activation.reactivation.granted', { unitId, before, after: unit.reactivationCredits });
        this.event('unit.reactivation.granted', { unitId, credits, reasonCode }, unitId, unitId);
    }
    /** DEV567 operations are authored only in instant active single/self skill steps. */
    manageAction(casterId: string, targetId: string, op: ActionManagementRH35): boolean {
        this.transaction();
        if(!['ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??'')||this.state.activeActionUnitId!==casterId||this.state.activeActivationUnitId!==casterId)throw Error('action management requires DEV567 active action');
        const actor=this.unit(casterId), target=this.unit(targetId);
        if(actor.hp<=0||target.hp<=0)return false;
        // Public trusted entry point still requires matching static authoring and quota definition.
        const cast=this.getActiveCast(casterId);
        const authored=this.pack.skills.find(s=>s.id===cast?.skillId)?.steps.some(s=>s.kind==='action.manage'&&s===op);
        // Structural comparison is needed because packs and casts may be cloned.
        const matching=authored||this.pack.skills.find(s=>s.id===cast?.skillId)?.steps.some(s=>s.kind==='action.manage'&&JSON.stringify(s)===JSON.stringify(op));
        if(!matching)throw Error('action management step not authored by active cast');
        const q=op.quota, stamp=q.scope==='ACTION'?actor.actionEnds+1:q.scope==='ROUND'?this.state.round:1;
        const ledger=actor.actionQuotaUsage!;
        const old=ledger[q.group];const used=old?.stamp===stamp?old.used:0;
        if(used>=q.maxUses)return false;
        if(op.operation==='REACTIVATE') {
            if(target.teamId!==actor.teamId||target.lastActivatedRound!==this.state.round||target.reactivationGrantRound===this.state.round||target.reactivationCredits>0)return false;
            this.grantReactivation(targetId,'skill:'+cast!.skillId,1);
        } else if(op.operation==='EXTRA_ATTACK') {
            const basic=this.pack.skills.find(s=>s.id===this.templates.get(target.templateId)!.basicAttackSkillId);
            if(targetId!==casterId||target.extraAttackPending||!basic||!this.checkPermission(targetId,basic.requiredCapabilities).allowed)return false;
            target.extraAttackPending=true;
            this.record('action.extra.attack.granted',{unitId:targetId,after:1,reasonCode:q.group});
        } else if(op.operation==='EXTRA_MOVE') {
            if(targetId!==casterId||target.extraMovesGranted!>=2||!this.checkPermission(targetId,['move.voluntary']).allowed)return false;
            target.extraMoveRanges!.push(op.range);target.extraMovesGranted!++;
            this.record('movement.extra.granted',{unitId:targetId,after:op.range,reasonCode:q.group});
        } else {
            const template=this.templates.get(target.templateId)!;
            const skill=this.pack.skills.find(s=>s.id===(op.skillId==='$CURRENT'?cast!.skillId:op.skillId));
            if(!skill||skill.passive||skill.cooldownMutable!==true||!template.skillIds.includes(skill.id)||(skill.id!==template.basicAttackSkillId&&!(target.equippedSkillIds??template.skillIds).includes(skill.id)))return false;
            const before=this.getSkillReadyRound(targetId,skill.id);
            const now=this.state.round;
            let after=before;
            if(op.operation==='RESET_COOLDOWN')after=Math.min(before,now);
            else if(op.operation==='REDUCE_COOLDOWN')after=before>now?Math.max(now,before-op.rounds):before;
            else after=Math.max(before,Math.min(now+99,Math.max(now,before)+op.rounds));
            if(after===before)return false;
            target.skillCooldownReadyRounds[skill.id]=checked(after,'managed cooldown',1);
            this.record('skill.cooldown.changed',{unitId:targetId,before,after,reasonCode:skill.id});
        }
        ledger[q.group]={scope:q.scope,stamp,used:used+1};
        this.record('action.quota.used',{unitId:casterId,before:used,after:used+1,reasonCode:q.group});
        return true;
    }
    getActiveActivationUnitId(): string | undefined { return this.state.activeActivationUnitId; }
    getActionOpportunitiesLeft(unitId: string): number {
        const unit = this.unit(unitId);
        return Math.max(0, this.getStats(unitId).actionCount - unit.actionOpportunitiesUsed)+(unit.extraAttackPending?1:0);
    }
    getMovementCommandsLeft(unitId: string): number {
        const unit = this.unit(unitId);
        if(unit.extraAttackPending)return 0;
        return Math.max(0, this.getStats(unitId).moveCount - unit.movesUsed)+(unit.extraMoveRanges?.length??0);
    }
    /** Normal commands first; granted movement is capped by current voluntary move range. */
    getMovementCommandRange(unitId:string):number {
        const unit=this.unit(unitId), stats=this.getStats(unitId);
        if(unit.movesUsed<stats.moveCount||!unit.extraMoveRanges?.length)return stats.moveRange;
        return Math.min(stats.moveRange,unit.extraMoveRanges[0]);
    }
    /** Consume a movement command without opening an active action or ticking DOT. */
    beginMovement(unitId: string): void {
        this.transaction();
        const unit = this.alive(unitId);
        if (this.state.activeActivationUnitId !== unitId || this.state.activeActionUnitId) {
            throw Error('movement requires current idle activation');
        }
        if (unit.activeCastId) throw Error('cannot move during active cast');
        if (!this.checkPermission(unitId, ['move.voluntary']).allowed) throw Error('voluntary movement forbidden');
        if (this.getMovementCommandsLeft(unitId) <= 0) throw Error('no movement commands remaining');
        if(unit.movesUsed>=this.getStats(unitId).moveCount&&unit.extraMoveRanges?.length){
            const range=unit.extraMoveRanges.shift()!;
            this.record('movement.extra.consumed',{unitId,before:range,after:0});
            return;
        }
        unit.movesUsed++;
        this.record('movement.command.used', { unitId, before: unit.movesUsed - 1, after: unit.movesUsed });
    }
    /** One atomic tile entry, followed by the movement reaction window in the same transaction. */
    enterTile(unitId: string, to: { readonly x: number; readonly y: number },
        allowFriendlyTransit = false): string {
        this.transaction();
        const unit = this.alive(unitId);
        if (this.state.activeActivationUnitId !== unitId || this.state.activeActionUnitId) {
            throw Error('tile entry outside movement activation');
        }
        const scenario = this.getScenario();
        if (!Number.isSafeInteger(to.x) || !Number.isSafeInteger(to.y) ||
            to.x < 0 || to.y < 0 || to.x >= scenario.width || to.y >= scenario.height ||
            Math.abs(unit.position.x - to.x) + Math.abs(unit.position.y - to.y) !== 1 ||
            scenario.blocked.some(tile => tile.x === to.x && tile.y === to.y) ||
            (scenario.interactables || []).some(o => !o.attachedUnitId && o.position.x === to.x && o.position.y === to.y) ||
            this.state.units.some(other => other.unitId !== unitId &&
                isBattlefieldUnitPresentV11(this.pack, this.scenarioId, other) &&
                other.position.x === to.x && other.position.y === to.y &&
                !(allowFriendlyTransit && other.hp > 0 && other.teamId === unit.teamId))) {
            throw Error('invalid movement tile entry');
        }
        const from = copy(unit.position);
        unit.position = { x: to.x, y: to.y };
        if(['ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??'')) unit.movedTilesSinceAction=checked((unit.movedTilesSinceAction??0)+1,'moved tiles');
        this.record('unit.position.changed', { unitId, before: from.x + ',' + from.y,
            after: to.x + ',' + to.y });
        const entry = this.event('unit.enter.tile', { unitId, from, to: copy(unit.position) }, unitId, unitId);
        const terrain = this.state.terrains.find(t => t.position.x === to.x && t.position.y === to.y);
        if (terrain) {
            const def = (this.pack.terrains || []).find(t => t.id === terrain.terrainId)!;
            executeTerrainEntryV11(this, terrain, def, unitId);
        }
        return entry;
    }
    /** DEV82: commit forced displacement inside the active skill transaction. No move commands,
     * voluntary movement events, action clocks, collision damage or DOT distance are awarded. */
    displaceRH35(casterId:string,targetId:string,castId:string,step:Extract<SkillStepV11,{kind:'movement.displace'}>, report?:(reason:string,steps:number)=>void):boolean {
        this.transaction();
        const cast=this.getCast(castId);
        if(!['ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??'')||!cast||cast.casterUnitId!==casterId||this.state.activeActionUnitId!==casterId||!this.pack.skills.find(s=>s.id===cast.skillId)?.steps.some(s=>s.kind==='movement.displace'&&JSON.stringify(s)===JSON.stringify(step)))throw Error('DEV82 displacement requires authored active cast');
        const source=this.unit(casterId),target=this.unit(targetId), scenario=this.getScenario();
        const present=(u:MutableUnit)=>u.hp>0&&isBattlefieldUnitPresentV11(this.pack,this.scenarioId,u);
        const permitted=(u:MutableUnit)=>present(u)&&this.checkPermission(u.unitId,['move.forced']).allowed;
        const tileReason=(to:{x:number;y:number},except:readonly string[]):string|null=>{
            if(!Number.isSafeInteger(to.x)||!Number.isSafeInteger(to.y)||to.x<0||to.y<0||to.x>=scenario.width||to.y>=scenario.height)return 'map_boundary';
            if(scenario.blocked.some(t=>sameTileRH35(t,to)))return 'blocked_tile';
            if((scenario.interactables??[]).some(o=>!o.attachedUnitId&&sameTileRH35(o.position,to)))return 'interactable';
            if(this.state.units.some(u=>!except.includes(u.unitId)&&isBattlefieldUnitPresentV11(this.pack,this.scenarioId,u)&&sameTileRH35(u.position,to)))return 'occupied';
            return null;
        };
        let stepsTaken=0;
        const finish=(reasonCode:string):boolean=>{
            this.event('unit.displacement.resolved',{unitId:targetId,operation:step.operation,stepsTaken,reasonCode},casterId,targetId,castId,step.id);
            report?.(reasonCode,stepsTaken);
            return stepsTaken>0;
        };
        const commit=(u:MutableUnit,to:{x:number;y:number})=>{
            const from=copy(u.position);u.position=copy(to);
            this.record('unit.position.changed',{unitId:u.unitId,before:from.x+','+from.y,after:to.x+','+to.y,reasonCode:'forced_'+step.operation.toLowerCase()});
            this.event('unit.displaced',{unitId:u.unitId,operation:step.operation,from,to:copy(to)},casterId,u.unitId,castId,step.id);
        };
        const terrainEntry=(u:MutableUnit,to:{x:number;y:number})=>{
            if(step.terrainEntry==='trigger'&&present(u)&&sameTileRH35(u.position,to)){
                const terrain=this.state.terrains.find(t=>sameTileRH35(t.position,to));
                if(terrain)executeTerrainEntryV11(this,terrain,this.pack.terrains!.find(t=>t.id===terrain.terrainId)!,u.unitId);
            }
            this.flushTriggers();
        };
        if(!present(source)||!present(target))return finish('unit_unavailable');
        if(!permitted(target))return finish('forced_movement_forbidden');
        if(step.operation==='TELEPORT'){
            if(targetId!==casterId||cast.lockedTarget.kind!=='tile')throw Error('invalid teleport binding');
            const to={x:cast.lockedTarget.x!,y:cast.lockedTarget.y!};
            if(sameTileRH35(target.position,to))return finish('same_tile');
            const skill=this.pack.skills.find(s=>s.id===cast.skillId)!;
            const d=Math.abs(source.position.x-to.x)+Math.abs(source.position.y-to.y);
            if(d<skill.targeting.minRange||d>this.effectiveSkillRange(casterId,skill))return finish('out_of_range');
            const reason=tileReason(to,[targetId]);if(reason)return finish(reason);
            commit(target,to);stepsTaken=1;terrainEntry(target,to);return finish('completed');
        }
        if(targetId===casterId)return finish('same_unit');
        if(step.operation==='SWAP'){
            if(!permitted(source))return finish('forced_movement_forbidden');
            const a=copy(source.position),b=copy(target.position),except=[casterId,targetId];
            const reason=tileReason(a,except)||tileReason(b,except);if(reason)return finish(reason);
            // Atomic swap: both final positions committed before any terrain/death processing.
            commit(source,b);commit(target,a);stepsTaken=1;
            terrainEntry(source,b);terrainEntry(target,a);return finish('completed');
        }
        if(step.operation!=='PUSH'&&step.operation!=='PULL')throw Error('invalid displacement operation');
        const direction=displacementDirectionRH35(source.position,target.position,step);
        if(!direction)return finish('direction_unavailable');
        const effectiveDistance=Math.max(0,step.distance+(source.teamId!==target.teamId?this.passiveParameter(casterId,'enemyDisplacement'):0));
        for(let i=0;i<effectiveDistance;i++){
            if(!present(source)||!present(target)||!this.getCast(castId))return finish('interrupted');
            if(!permitted(target))return finish('forced_movement_forbidden');
            const to={x:target.position.x+direction.x,y:target.position.y+direction.y};
            // A pull cannot pass the source's original line or move farther away.
            if(step.operation==='PULL'&&Math.abs(to.x-source.position.x)+Math.abs(to.y-source.position.y)>=Math.abs(target.position.x-source.position.x)+Math.abs(target.position.y-source.position.y))return finish('pull_limit');
            const reason=tileReason(to,[targetId]);if(reason)return finish(reason);
            commit(target,to);stepsTaken++;terrainEntry(target,to);
            if(!present(source)||!present(target)||!this.getCast(castId))return finish('interrupted');
        }
        return finish('completed');
    }
    /** Read-only straight ray; selection order is geometric, not unit list order. */
    querySkillPath(casterId:string, castId:string, step:Extract<SkillStepV11,{kind:'target.path'}>) {
        const cast=this.getCast(castId)!;const source=this.unit(casterId);const origin=copy(source.position);
        const dx=Math.sign(cast.lockedTarget.x!-origin.x),dy=Math.sign(cast.lockedTarget.y!-origin.y);
        const scenario=this.getScenario();const targets:string[]=[];const transit:{x:number;y:number}[]=[];
        if(!this.checkPermission(casterId,['move.forced']).allowed)return {targets,tiles:transit,origin};
        const blocked=(p:{x:number;y:number})=>p.x<0||p.y<0||p.x>=scenario.width||p.y>=scenario.height||scenario.blocked.some(t=>sameTileRH35(t,p))||(scenario.interactables??[]).some(t=>!t.attachedUnitId&&sameTileRH35(t.position,p));
        const occupant=(p:{x:number;y:number})=>this.state.units.find(u=>u.unitId!==casterId&&isBattlefieldUnitPresentV11(this.pack,this.scenarioId,u)&&sameTileRH35(u.position,p));
        const distance=Math.max(0,Math.min(64,step.distance+this.passiveParameter(casterId,'selfDisplacement')));
        let lastTarget=0,previous=origin;
        for(let i=1;i<=distance+1;i++){
            const p={x:origin.x+i*dx,y:origin.y+i*dy};
            if(blocked(p)||(dx&&dy&&(blocked({x:previous.x+dx,y:previous.y})||blocked({x:previous.x,y:previous.y+dy}))))break;
            const u=occupant(p);
            if(i>distance){if(step.collect==='ALL'&&lastTarget===distance&&!u)transit.push(p);break;}
            if(u){if(u.hp>0&&u.teamId!==source.teamId){targets.push(u.unitId);lastTarget=i;}if(step.collect==='FIRST')break;}
            else transit.push(p);
            previous=p;
        }
        if(step.collect==='ALL'&&lastTarget){const desired=lastTarget+1;const bounded=transit.filter(p=>Math.max(Math.abs(p.x-origin.x),Math.abs(p.y-origin.y))<=desired);return {targets,tiles:bounded,origin};}
        return {targets,tiles:transit,origin};
    }
    moveSkillPath(casterId:string,castId:string,step:Extract<SkillStepV11,{kind:'movement.path'}>,tiles:readonly {x:number;y:number}[],origin:{x:number;y:number}):boolean {
        this.transaction();const cast=this.getCast(castId);const u=this.unit(casterId);
        if(!cast||cast.casterUnitId!==casterId||this.state.activeActionUnitId!==casterId||!this.pack.skills.find(s=>s.id===cast.skillId)?.steps.some(s=>JSON.stringify(s)===JSON.stringify(step)))throw Error('unauthored path movement');
        if(!sameTileRH35(u.position,origin)||!this.checkPermission(casterId,['move.forced']).allowed)return false;
        const scenario=this.getScenario();let moved=false;
        for(const to of tiles){
            if(!this.getCast(castId)||u.hp<=0||!this.checkPermission(casterId,['move.forced']).allowed)break;
            if(scenario.blocked.some(t=>sameTileRH35(t,to))||(scenario.interactables??[]).some(t=>!t.attachedUnitId&&sameTileRH35(t.position,to))||this.state.units.some(t=>t.unitId!==casterId&&isBattlefieldUnitPresentV11(this.pack,this.scenarioId,t)&&sameTileRH35(t.position,to)))break;
            const from=copy(u.position);u.position=copy(to);moved=true;
            this.record('unit.position.changed',{unitId:casterId,before:from.x+','+from.y,after:to.x+','+to.y,reasonCode:'skill_path'});
            this.event('unit.displaced',{unitId:casterId,operation:'PATH',from,to:copy(to)},casterId,casterId,castId,step.id);
            if(step.terrainEntry==='trigger'){const terrain=this.state.terrains.find(t=>sameTileRH35(t.position,to));if(terrain)executeTerrainEntryV11(this,terrain,this.pack.terrains!.find(t=>t.id===terrain.terrainId)!,casterId);}
            this.flushTriggers();if(!sameTileRH35(u.position,to))break;
        }
        return moved;
    }
    /** Recover the last unoccupied tile if a reaction interrupts a friendly pass-through.
     * Not a voluntary move and does not emit a second tile-enter trigger. */
    restoreTransitPosition(unitId: string, safeTile: { readonly x: number; readonly y: number }): void {
        this.transaction();
        const unit = this.unit(unitId);
        const before = unit.position.x + ',' + unit.position.y;
        if (this.state.units.some(other => other.unitId !== unitId &&
            isBattlefieldUnitPresentV11(this.pack, this.scenarioId, other) &&
            other.position.x === safeTile.x && other.position.y === safeTile.y)) {
            throw Error('transit recovery tile occupied');
        }
        unit.position = copy(safeTile);
        this.record('unit.position.changed', { unitId, before,
            after: safeTile.x + ',' + safeTile.y, reasonCode: 'friendly_transit_recovery' });
    }
    finishMovement(unitId: string, status: 'completed' | 'interrupted' | 'terminated', stepsTaken: number): void {
        this.transaction();
        this.event('unit.movement.finished', { actionId: this.getRootActionId(), unitId,
            stepsTaken, status }, unitId, unitId);
    }
    getSkillReadyRound(unitId: string, skillId: string): number {
        return this.unit(unitId).skillCooldownReadyRounds[skillId] ?? 1;
    }
    getCast(castId: string): CastInstanceV11 | undefined {
        const cast = this.state.casts.find(row => row.castId === castId);
        return cast ? copy(cast) : undefined;
    }
    getActiveCast(unitId: string): CastInstanceV11 | undefined {
        const id = this.unit(unitId).activeCastId;
        return id ? this.getCast(id) : undefined;
    }
    /** Only equipped passives produce passive hooks; the basic attack uses no slot. */
    equippedPassives(unitId: string): readonly NonNullable<SkillDefinitionV11['passive']>[] {
        const unit = this.unit(unitId);
        const template = this.templates.get(unit.templateId)!;
        return (unit.equippedSkillIds ?? template.skillIds)
            .map(id => this.pack.skills.find(skill => skill.id === id)?.passive)
            .filter((value): value is NonNullable<SkillDefinitionV11['passive']> => !!value);
    }
    passiveParameter(unitId:string, parameter:'enemyDisplacement'|'selfDisplacement'|'enemyDebuffRounds'):number {
        return this.equippedPassives(unitId).flatMap(p=>p.modifiers??[]).filter(m=>m.parameter===parameter).reduce((n,m)=>n+m.value,0);
    }
    effectiveSkillRange(unitId:string,skill:SkillDefinitionV11):number {
        const base=skill.targeting.maxRangeSource==='moveRange'?this.getStats(unitId).moveRange:skill.targeting.maxRange;
        return Math.max(0,base+(skill.steps.some(s=>s.kind==='movement.displace'&&s.operation==='TELEPORT')?this.passiveParameter(unitId,'selfDisplacement'):0));
    }
    /** Live grants only: template, effect instance, or equipment/aura source. */
    getReactionGrants(unitId: string): readonly ReactionGrantV11[] {
        const unit = this.unit(unitId);
        if (unit.hp <= 0) return [];
        const template = this.templates.get(unit.templateId)!;
        const grants: ReactionGrantV11[] = template.reactionIds.map(reactionId => ({
            reactionId, ownerUnitId: unitId,
            grantInstanceId: 'unit:' + unitId + ':' + reactionId, createdSequence: 0,
        }));
        for (const instance of unit.effects) {
            for (const rawId of this.effects.get(instance.effectId)!.grantReactionIds ?? []) {
                let reactionId = rawId;
                for (const passive of this.equippedPassives(unitId)) {
                    if (passive.upgradeReaction?.fromReactionId === reactionId &&
                        (!passive.upgradeReaction.requiresEquippedSkillId || (unit.equippedSkillIds ?? template.skillIds).includes(passive.upgradeReaction.requiresEquippedSkillId)))
                        reactionId = passive.upgradeReaction.toReactionId;
                }
                grants.push({ reactionId, ownerUnitId: unitId,
                    grantInstanceId: 'effect:' + instance.instanceId + ':' + reactionId,
                    createdSequence: instance.createdSequence });
            }
        }
        for (const source of this.sourcesFor(unit)) {
            for (const reactionId of source.definition.grantReactionIds) {
                grants.push({ reactionId, ownerUnitId: unitId,
                    grantInstanceId: source.instanceId + '->' + unitId + ':' + reactionId,
                    createdSequence: source.createdSequence });
            }
        }
        return grants;
    }
    /** DEV83: admitted trigger quota, independent of per-grant hard usage. ROOT_ACTION is transaction-local. */
    canTriggerQuotaRH35(unitId:string,q?:TriggerQuotaRH35,instanceId?:string):boolean {
        if(!q)return true;
        if(!['ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??''))throw Error('trigger quota requires DEV83');
        if(this.unit(unitId).hp<=0)return false;
        if(q.scope==='INSTANCE'){const instance=this.unit(unitId).effects.find(e=>e.instanceId===instanceId);return !!instance&&(instance.instanceTriggerUsage?.[q.group]??0)<q.maxUses;}
        if(q.scope==='ROOT_ACTION')return (this.transaction().rootTriggerQuota.get(JSON.stringify([unitId,q.group]))??0)<q.maxUses;
        const stamp=q.scope==='ROUND'?this.state.round:1, row=this.unit(unitId).actionQuotaUsage![q.group];
        return (row?.stamp===stamp?row.used:0)<q.maxUses;
    }
    admitTriggerQuotaRH35(unitId:string,q?:TriggerQuotaRH35,instanceId?:string):boolean {
        this.transaction();
        if(!q)return true;
        if(!this.canTriggerQuotaRH35(unitId,q,instanceId))return false;
        let used:number;
        if(q.scope==='INSTANCE'){
            const unit=this.unit(unitId),i=unit.effects.findIndex(e=>e.instanceId===instanceId),effect=unit.effects[i];
            used=effect.instanceTriggerUsage?.[q.group]??0;unit.effects[i]={...effect,instanceTriggerUsage:{...effect.instanceTriggerUsage,[q.group]:used+1}};
        }else if(q.scope==='ROOT_ACTION'){
            const key=JSON.stringify([unitId,q.group]), ledger=this.transaction().rootTriggerQuota;
            used=ledger.get(key)??0;ledger.set(key,used+1);
        }else{
            const stamp=q.scope==='ROUND'?this.state.round:1, ledger=this.unit(unitId).actionQuotaUsage!;
            const row=ledger[q.group];used=row?.stamp===stamp?row.used:0;
            ledger[q.group]={scope:q.scope,stamp,used:used+1};
        }
        this.record('trigger.quota.used',{unitId,before:used,after:used+1,reasonCode:q.group,...(q.scope==='INSTANCE'?{effectInstanceId:instanceId}:{})});
        return true;
    }
    /** Only validated synchronous effects may use SUCCESS. Reserve before executing, release on no-op. */
    runTriggerQuotaRH35(unitId:string,q:TriggerQuotaRH35|undefined,execute:()=>boolean,instanceId?:string):boolean {
        if(!this.admitTriggerQuotaRH35(unitId,q,instanceId))return false;
        const changed=execute();
        if(q?.consumption!=='SUCCESS'||changed)return true;
        let used:number;
        if(q.scope==='INSTANCE'){
            const unit=this.unit(unitId),i=unit.effects.findIndex(e=>e.instanceId===instanceId);if(i<0)return true;
            const effect=unit.effects[i],ledger={...effect.instanceTriggerUsage};used=ledger[q.group];
            if(used===1)delete ledger[q.group];else ledger[q.group]=used-1;
            unit.effects[i]={...effect,instanceTriggerUsage:Object.keys(ledger).length?ledger:undefined};
        }else if(q.scope==='ROOT_ACTION'){
            const ledger=this.transaction().rootTriggerQuota,key=JSON.stringify([unitId,q.group]);used=ledger.get(key)!;
            if(used===1)ledger.delete(key);else ledger.set(key,used-1);
        }else{
            const ledger=this.unit(unitId).actionQuotaUsage!,row=ledger[q.group];used=row.used;
            if(used===1)delete ledger[q.group];else ledger[q.group]={...row,used:used-1};
        }
        this.record('trigger.quota.refunded',{unitId,before:used,after:used-1,reasonCode:q.group,...(q.scope==='INSTANCE'?{effectInstanceId:instanceId}:{})});
        return true;
    }
    getRootActionId(): string { return this.transaction().actionId; }
    getRootReactionCount(): number {
        const tx = this.transaction();
        return this.state.events.slice(tx.startEvents).filter(e => e.type === 'reaction.executed').length;
    }
    getTriggerDepth(): number { return this.transaction().depth; }
    /** Derived counters reset when round/root/event changes; no global reaction points exist. */
    getReactionUsage(unitId: string, reactionId: string, grantInstanceId: string,
        triggerEventId: string): ReactionUsageV11 {
        const stored = this.unit(unitId).reactionUsage.find(u =>
            u.reactionId === reactionId && u.grantInstanceId === grantInstanceId);
        const rootActionId = this.getRootActionId();
        return {
            ownerUnitId: unitId, reactionId, grantInstanceId,
            usedThisRound: stored?.lastUsedRound === this.state.round ? stored.usedThisRound : 0,
            usedInRootAction: stored?.rootActionId === rootActionId ? stored.usedInRootAction : 0,
            usedForTriggerEvent: stored?.triggerEventId === triggerEventId ? stored.usedForTriggerEvent : 0,
            cooldownRemainingRounds: Math.max(0, (stored?.cooldownReadyRound ?? 1) - this.state.round),
            ...(stored?.cooldownReadyRound !== undefined ? { cooldownReadyRound: stored.cooldownReadyRound } : {}),
            lastUsedRound: this.state.round, rootActionId, triggerEventId,
        };
    }
    /** Commit the per-grant usage and costs atomically with the reaction steps. */
    consumeReaction(grant: ReactionGrantV11, triggerEventId: string,
        cooldownRounds: number, costs: readonly ResourceCostV11[]): void {
        this.transaction();
        checked(cooldownRounds, 'reaction cooldown');
        if (!this.getReactionGrants(grant.ownerUnitId).some(g =>
            g.grantInstanceId === grant.grantInstanceId && g.reactionId === grant.reactionId)) {
            throw Error('reaction grant no longer active');
        }
        this.payCosts(grant.ownerUnitId, costs);
        const unit = this.unit(grant.ownerUnitId);
        const usage = this.getReactionUsage(grant.ownerUnitId, grant.reactionId,
            grant.grantInstanceId, triggerEventId);
        const next: ReactionUsageV11 = {
            ...usage, usedThisRound: usage.usedThisRound + 1,
            usedInRootAction: usage.usedInRootAction + 1,
            usedForTriggerEvent: usage.usedForTriggerEvent + 1,
            cooldownReadyRound: this.state.round + (cooldownRounds === 0 ? 0 : cooldownRounds + 1),
            cooldownRemainingRounds: cooldownRounds === 0 ? 0 : cooldownRounds + 1,
        };
        unit.reactionUsage = [...unit.reactionUsage.filter(u =>
            u.reactionId !== grant.reactionId || u.grantInstanceId !== grant.grantInstanceId), next];
        this.record('reaction.usage.changed', { unitId: grant.ownerUnitId,
            before: usage.usedThisRound, after: next.usedThisRound, reasonCode: grant.reactionId });
        this.event('reaction.executed', { reactionId: grant.reactionId,
            ownerUnitId: grant.ownerUnitId, grantInstanceId: grant.grantInstanceId,
            triggerEventId }, grant.ownerUnitId, grant.ownerUnitId);
    }
    emitReactionWindow(window: ReactionWindowV11, eventType: ReactionTriggerEventV11,
        triggerEventId: string, sourceUnitId: string, targetUnitId: string,
        stepScopeId?: string): string {
        return this.event('reaction.window.opened', { window, eventType, triggerEventId,
            sourceUnitId, targetUnitId, ...(stepScopeId ? { stepScopeId } : {}) },
            sourceUnitId, targetUnitId);
    }
    /** An interception uses a temporary attack location; it never stacks two
     * authoritative units on one tile or changes deployment/pathfinding state. */
    emitInterception(guardUnitId: string, protectedUnitId: string,
        virtualPosition: { x: number; y: number }): void {
        this.event('reaction.intercepted', { guardUnitId, protectedUnitId,
            virtualPosition: { ...virtualPosition } }, guardUnitId, protectedUnitId);
    }
    emitPrimaryCompletedRH35(castId:string, sourceUnitId:string,targetUnitId:string,segments:number): string {
        return this.event('combat.primary.completed',{castId,sourceUnitId,targetUnitId,segments},sourceUnitId,targetUnitId);
    }
    usedOrdinaryCounterRH35(unitId:string): boolean {
        return this.unit(unitId).reactionUsage.some(u=>u.lastUsedRound===this.state.round && u.usedThisRound>0 &&
            this.pack.reactions.some(r=>r.id===u.reactionId&&(r.trigger.eventType==='combat.primary.completed'||r.trigger.eventType==='combat.preempt')));
    }
    latestDamageEventId(): string {
        this.transaction();
        for (let i = this.state.events.length - 1; i >= 0; i--) {
            if (this.state.events[i].type === 'damage.applied') return this.state.events[i].eventId;
        }
        throw Error('damage event missing');
    }
    withReactionContext<T>(parentEventId: string, work: () => T): T {
        const tx = this.transaction();
        if (tx.depth >= this.pack.rules.reaction.maxEventDepth) throw Error('reaction depth exceeded');
        const previousDepth = tx.depth;
        const previousParent = tx.parentEventId;
        tx.depth++;
        tx.parentEventId = parentEventId;
        try { return work(); } finally {
            tx.depth = previousDepth;
            tx.parentEventId = previousParent;
        }
    }
    /** Formal RH only: the meter is absent when its consuming skill is not equipped. */
    private strengthMeter(unitId: string): { resourceId: 'strength'; capacity: 3 } | null {
        if (!this.pack.ravenholdtProfile) return null;
        const unit=this.unit(unitId), def=this.templates.get(unit.templateId)!;
        return def.strength && (unit.equippedSkillIds ?? def.skillIds).includes(def.strength.enabledBySkillId)
            ? {resourceId:def.strength.resourceId,capacity:def.strength.capacity} : null;
    }
    private awardStrength(unitId: string, request: DamageRequestV11,
        commit: Pick<DamageCommitV11, 'hpLost' | 'shieldAbsorbed'>, isAttacker: boolean,
        origin: NonNullable<DamageCommitOptionsV11['origin']>): void {
        if (!isEffectiveStrengthDamageRH(commit)) return;
        const meter=this.strengthMeter(unitId);
        if (!meter) return;
        // DOT is a debuff tick with no attacker attribution. Direct passive and
        // reaction damage CAN award strength once HP actually falls.
        if (isAttacker && origin !== 'active' && origin !== 'reaction' && origin !== 'passive') return;
        const tx=this.transaction();
        const skill=request.skillId ? this.pack.skills.find(s=>s.id===request.skillId) : undefined;
        // Strength spenders empty the bar on release and never refund themselves.
        if (isAttacker && skill?.initialCosts.some(cost=>cost.resourceId==='strength' && cost.amount>0)) return;
        const area=!!skill?.area || !!skill?.steps.some(s=>s.kind==='damage' && (s.target==='area'||(s.target==='query'&&s.targetQuery?.limit!==1)));
        if (isAttacker && area) {
            const cast=this.getActiveCast(unitId);
            if (cast) {
                if (cast.strengthAwardedAoe) return;
                this.updateCast(cast.castId, {strengthAwardedAoe:true});
            } else {
                const key=unitId+':'+tx.actionId+':'+request.skillId;
                if (tx.strengthAwardedAOE.has(key)) return;
                tx.strengthAwardedAOE.add(key);
            }
        }
        const unit=this.unit(unitId), before=unit.resources[meter.resourceId] ?? 0;
        const after=Math.min(meter.capacity, before+1);
        if (after===before) return;
        unit.resources[meter.resourceId]=after;
        this.record('resource.changed', {unitId,before,after,reasonCode:'strength.hp_loss'});
        this.event('strength.gained', {unitId, amount:after-before, before,after,
            cause:isAttacker?'dealt_hp_loss':'received_hp_loss', sourceUnitId:request.sourceUnitId,
            targetUnitId:request.targetUnitId,skillId:request.skillId,stepId:request.stepId},
            unitId,unitId);
    }
    private consumeCountedProtection(target: MutableUnit, request: DamageRequestV11, kind: 'evasion'|'hit_shield'): boolean {
        if ((!['ravenholdt-v35-dev1','ravenholdt-v35-dev2','ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??''))) return false;
        const damageClass=request.damageClass;
        if (!damageClass || (kind==='evasion' && damageClass!=='attack')) return false;
        for (const instance of [...target.effects].sort((a,b)=>a.createdSequence-b.createdSequence||a.instanceId.localeCompare(b.instanceId))) {
            const config=this.effects.get(instance.effectId)?.countedProtection;
            if (!config || config.kind!==kind || !config.eligibleDamageClasses.includes(damageClass)) continue;
            const before=instance.charges;
            if (!Number.isSafeInteger(before) || before!<1 || before!>config.charges) throw Error('invalid RH35 protection charges');
            const after=before!-1;
            const index=target.effects.findIndex(e=>e.instanceId===instance.instanceId);
            target.effects[index]={...instance,charges:after};
            this.record('effect.charges.changed',{unitId:target.unitId,effectInstanceId:instance.instanceId,before,after,reasonCode:kind});
            this.event(kind==='evasion'?'attack.evaded':'shield.hit_consumed',{sourceUnitId:request.sourceUnitId,targetUnitId:target.unitId,
                stepId:request.stepId,effectInstanceId:instance.instanceId,chargesBefore:before!,chargesAfter:after},request.sourceUnitId,target.unitId,undefined,request.stepId);
            if(after===0)this.removeEffect(instance.instanceId,kind+'_depleted');
            return true;
        }
        return false;
    }
    private consumeDamageImmunity(target: MutableUnit, request: DamageRequestV11): boolean {
        const instances=[...target.effects].sort((a,b)=>a.createdSequence-b.createdSequence ||
            a.instanceId.localeCompare(b.instanceId));
        for (const instance of instances) {
            const config=this.effects.get(instance.effectId)?.damageImmunity;
            if (!config) continue;
            const before=config.hitCharges === null ? null : instance.charges;
            if (before === undefined || (before !== null && before<=0))
                throw Error('invalid RH damage immunity runtime charges');
            const after=before === null ? null : before-1;
            this.event('damage.prevented', { sourceUnitId:request.sourceUnitId,
                targetUnitId:target.unitId,reasonCode:'special_damage_immunity',
                effectInstanceId:instance.instanceId, chargesBefore:before,chargesAfter:after },
                request.sourceUnitId,target.unitId,undefined,request.stepId);
            if (after !== null) {
                const index=target.effects.findIndex(e=>e.instanceId===instance.instanceId);
                target.effects[index]={...instance,charges:after};
                this.record('effect.charges.changed', {unitId:target.unitId,
                    effectInstanceId:instance.instanceId,before,after,reasonCode:'landed_hit'});
                if (after === 0) this.removeEffect(instance.instanceId,'damage_immunity_depleted');
            }
            return true;
        }
        return false;
    }
    /** Side-effect-free resource preflight; costs may contain repeated resource IDs. */
    canPayCosts(unitId: string, costs: readonly ResourceCostV11[]): boolean {
        const balances = this.unit(unitId).resources;
        const totals: Record<string, number> = {};
        for (const cost of costs) {
            checked(cost.amount, 'resource cost');
            if (!cost.resourceId) throw Error('resourceId required');
            totals[cost.resourceId] = checked((totals[cost.resourceId] ?? 0) + cost.amount, 'combined cost');
        }
        return Object.keys(totals).every(id => (balances[id] ?? 0) >= totals[id]);
    }
    payCosts(unitId: string, costs: readonly ResourceCostV11[]): void {
        this.transaction();
        if (!this.canPayCosts(unitId, costs)) throw Error('insufficient resources');
        const totals: Record<string, number> = {};
        for (const cost of costs) totals[cost.resourceId] = (totals[cost.resourceId] ?? 0) + cost.amount;
        const unit = this.unit(unitId);
        for (const id of Object.keys(totals).sort()) {
            if (totals[id] === 0) continue;
            const before = unit.resources[id];
            unit.resources[id] = before - totals[id];
            this.record('resource.changed', { unitId, before, after: unit.resources[id], reasonCode: id });
        }
    }
    getSkillAvailability(unitId: string, skillId: string): {
        readonly used: number; readonly maxUses: number | null;
        readonly charges: number | null; readonly maxCharges: number | null;
        readonly nextRechargeRound: number | null; readonly readyRound: number;
    } {
        const unit = this.unit(unitId);
        const skill = this.pack.skills.find(s => s.id === skillId);
        if (!skill) throw Error('unknown skill');
        const charge = skill.charges && unit.skillCharges?.[skillId];
        return {
            used: unit.skillUses?.[skillId] ?? 0, maxUses: skill.maxUsesPerBattle ?? null,
            charges: skill.charges ? charge?.remaining ?? skill.charges.capacity : null,
            maxCharges: skill.charges?.capacity ?? null,
            nextRechargeRound: charge?.nextRechargeRound ?? null,
            readyRound: this.getSkillReadyRound(unitId, skillId),
        };
    }
    /** Atomic use counter/charge consumption at cast commitment, not preview. */
    consumeSkillAvailability(unitId: string, skillId: string): void {
        this.transaction();
        const unit = this.alive(unitId);
        const skill = this.pack.skills.find(s => s.id === skillId);
        if (!skill) throw Error('unknown skill');
        const before = this.getSkillAvailability(unitId, skillId);
        if ((before.maxUses !== null && before.used >= before.maxUses) ||
            (before.charges !== null && before.charges <= 0)) throw Error('skill unavailable');
        unit.skillUses ??= {};
        unit.skillCharges ??= {};
        unit.skillUses[skillId] = before.used + 1;
        if (skill.charges) {
            const remaining = before.charges! - 1;
            unit.skillCharges[skillId] = { remaining,
                nextRechargeRound: (before.nextRechargeRound !== null && before.nextRechargeRound > this.state.round) ?
                    before.nextRechargeRound : this.state.round + skill.charges.rechargeRounds };
        }
        this.record('skill.usage.changed', { unitId, before: before.used,
            after: before.used + 1, reasonCode: skillId });
    }
    setSkillCooldown(unitId: string, skillId: string, cooldownRounds: number): void {
        this.transaction();
        checked(cooldownRounds, 'skill cooldown');
        if (cooldownRounds === 0) return;
        const unit = this.alive(unitId);
        const before = unit.skillCooldownReadyRounds[skillId] ?? 1;
        const readyRound = checked(this.state.round + cooldownRounds + 1, 'skill ready round');
        unit.skillCooldownReadyRounds[skillId] = readyRound;
        this.record('skill.cooldown.changed', { unitId, before, after: readyRound, reasonCode: skillId });
    }
    createCast(data: Omit<CastInstanceV11, 'castId' | 'createdSequence'>): CastInstanceV11 {
        this.transaction();
        const unit = this.alive(data.casterUnitId);
        if (unit.activeCastId) throw Error('unit already has an active cast');
        const seq = this.nextSequence();
        const cast: CastInstanceV11 = copy({ ...data, castId: 'cast-' + seq, createdSequence: seq });
        this.state.casts.push(cast);
        unit.activeCastId = cast.castId;
        this.record('cast.created', { unitId: unit.unitId, after: cast.castId });
        this.event('skill.cast.started', { castId: cast.castId, skillId: cast.skillId },
            unit.unitId, unit.unitId, cast.castId);
        return copy(cast);
    }
    updateCast(castId: string, patch: Partial<Pick<CastInstanceV11,
        'status' | 'remainingChargeOpportunities' | 'completedPulses' | 'nextStepIndex' |
        'committedStepIds' | 'strengthAwardedAoe'>>): void {
        this.transaction();
        const index = this.state.casts.findIndex(c => c.castId === castId);
        if (index < 0) throw Error('unknown active cast: ' + castId);
        for (const key of ['remainingChargeOpportunities', 'completedPulses', 'nextStepIndex'] as const) {
            if (patch[key] !== undefined) checked(patch[key], 'cast ' + key);
        }
        this.state.casts[index] = { ...this.state.casts[index], ...copy(patch) };
        this.record('cast.progressed', { unitId: this.state.casts[index].casterUnitId, reasonCode: castId });
    }
    /** Remove a terminal cast; no previously committed step is rolled back. */
    endCast(castId: string, status: 'completed' | 'interrupted' | 'fizzled' | 'terminated' | 'cancelled',
        reasonCode?: string): void {
        this.transaction();
        const index = this.state.casts.findIndex(c => c.castId === castId);
        if (index < 0) throw Error('unknown active cast: ' + castId);
        const cast = this.state.casts[index];
        this.state.casts.splice(index, 1);
        const owner = this.unit(cast.casterUnitId);
        if (owner.activeCastId === castId) owner.activeCastId = undefined;
        this.record('cast.ended', { unitId: cast.casterUnitId, before: castId, after: status,
            ...(reasonCode ? { reasonCode } : {}) });
        const type = status === 'interrupted' ? 'skill.cast.interrupted' : 'skill.cast.' + status;
        this.event(type as BattleEventV11['type'], status === 'interrupted'
            ? { castId, reasonCode: reasonCode ?? 'explicit_interrupt' }
            : { castId, skillId: cast.skillId, ...(reasonCode ? { reasonCode } : {}) },
            cast.casterUnitId, cast.casterUnitId, castId);
    }
    canInterruptCastByUnit(unitId: string, interruptTags: readonly string[] = []): boolean {
        const cast = this.getActiveCast(unitId);
        if (!cast) return false;
        const skill = this.pack.skills.find(row => row.id === cast.skillId)!;
        if (!skill.interrupt.allowed || !(skill.interrupt.allowedPhases as readonly string[]).includes(cast.status)) return false;
        if (interruptTags.length > 0 && !interruptTags.some(tag => skill.tags.includes(tag))) return false;
        return true;
    }
    interruptCastByUnit(unitId: string, interruptTags: readonly string[] = []): boolean {
        this.transaction();
        if (!this.canInterruptCastByUnit(unitId, interruptTags)) return false;
        this.endCast(this.getActiveCast(unitId)!.castId, 'interrupted', 'explicit_interrupt');
        return true;
    }
    emitCastEvent(type: 'skill.cast.charge.progressed' | 'skill.cast.pulse' | 'skill.cast.released' |
        'skill.step.resolved' | 'action.skipped', payload: BattleEventV11['payload'],
        unitId: string, castId?: string, stepId?: string): void {
        this.transaction();
        this.event(type, payload, unitId, unitId, castId, stepId);
    }
    /** Drain triggered passives at a step boundary, before the next step begins. */
    flushTriggers(): void { this.transaction(); this.drain(); }
    private sourcesFor(unit: MutableUnit): SourceGrant[] {
        return this.grants.filter(grant => {
            const owner = this.unit(grant.ownerUnitId);
            if (owner.hp <= 0) return false;
            const scope = grant.definition.scope;
            return scope === 'battlefield' || (scope === 'team' && owner.teamId === unit.teamId)
                || (scope === 'holder' && owner.unitId === unit.unitId);
        });
    }
    private context(unitId: string): StatContextV11 {
        const unit = this.unit(unitId);
        return {
            baseElement: this.templates.get(unit.templateId)!.baseElement,
            baseStats: this.templates.get(unit.templateId)!.stats,
            effects: unit.effects, definitions: this.effects, sources: this.sourcesFor(unit),
            passiveModifiers: this.equippedPassives(unitId).flatMap(p=>p.statModifiers??[]),
        };
    }
    getStats(unitId: string): CombatStatsV11 {
        const rawStats = resolveCombatStatsV11(this.context(unitId));
        // Rust Weapon subtracts ONLY the modeled weapon component, never bare ATK.
        const template = this.templates.get(this.unit(unitId).templateId)!;
        const weaponBonus = template.weaponAttackBonus ?? 0;
        const penalty = this.unit(unitId).effects.reduce((sum, instance) =>
            sum + (this.effects.get(instance.effectId)?.weaponAttackPenalty ?? 0), 0);
        const correctedAtk = Math.max(0, rawStats.atk - Math.min(weaponBonus, penalty));
        // Four-stat Ravenholdt profile: status modifiers to ATK affect both attack categories.
        const stats = this.pack.ravenholdtProfile ? { ...rawStats, atk: correctedAtk, matk: correctedAtk } : rawStats;
        const unit = this.unit(unitId);
        const terrain = this.state.terrains.find(t => t.position.x === unit.position.x && t.position.y === unit.position.y);
        if (!terrain || !this.terrainAffects(terrain, unit)) return stats;
        const terrainPenalty = (this.pack.terrains || []).find(t => t.id === terrain.terrainId)!.moveRangePenalty;
        return { ...stats, moveRange: Math.max(0, stats.moveRange - terrainPenalty) };
    }
    getElement(unitId: string): ElementIdV11 | null { return resolveElementFromContextV11(this.context(unitId)); }
    /** Read-only active status and equipment/source policies, using existing source scopes. */
    reactionPoliciesRH35(unitId: string): readonly import('./Contracts').ReactionPolicyRH35[] {
        const ctx=this.context(unitId);
        return [...ctx.effects.flatMap(i=>ctx.definitions.get(i.effectId)?.reactionPolicies??[]),
            ...ctx.sources.flatMap(s=>s.definition.reactionPolicies??[])];
    }
    checkPermission(unitId: string, required: readonly ActionCapabilityV11[]): ReturnType<typeof checkActionPermissionV11> {
        if (this.unit(unitId).hp <= 0) return { allowed: false, blockedBy: [...required] };
        if(this.unit(unitId).extraAttackPending&&required.includes('move.voluntary'))return {allowed:false,blockedBy:['move.voluntary']};
        return checkActionPermissionV11(required, resolveDeniedCapabilitiesV11(this.context(unitId)));
    }
    private numeric(unitId: string, propertyId: string, base: number): number {
        return resolveNumericPropertyV11(this.context(unitId), propertyId, base);
    }
    private afterModifiers(unitId: string, previousElement: ElementIdV11 | null, cause?: string): void {
        const unit = this.unit(unitId);
        const maxHp = this.getStats(unitId).maxHp;
        if (unit.hp > maxHp) {
            const before = unit.hp;
            unit.hp = maxHp;
            this.record('hp.changed', { unitId, before, after: unit.hp, reasonCode: 'max_hp_clamped' });
        }
        const currentElement = this.getElement(unitId);
        if (currentElement !== previousElement) {
            this.record('unit.element.changed', { unitId, before: previousElement, after: currentElement });
            this.event('unit.element.changed', {
                unitId, previousElement, currentElement,
                ...(cause ? { causeEffectInstanceId: cause } : {}),
            }, undefined, unitId);
        }
    }
    private immunities(unitId: string): NonNullable<EffectDefinitionV11['immunities']> {
        const unit = this.unit(unitId);
        return [
            ...unit.effects.flatMap(e => this.effects.get(e.effectId)?.immunities ?? []),
            ...this.sourcesFor(unit).flatMap(g => g.definition.immunities ?? []),
        ];
    }
    private eligibleTick(unitId: string, clock: EffectDefinitionV11['duration']['clock']): number {
        const unit = this.unit(unitId);
        if (clock === 'holder_action_end') return unit.actionEnds +
            (this.finishingActionUnitId === unitId ? 1 : this.state.activeActionUnitId === unitId ? 2 : 1);
        if (clock === 'holder_activation_end') return unit.activationEnds +
            (this.finishingActivationUnitId === unitId ? 1 : this.state.activeActivationUnitId === unitId ? 2 : 1);
        if (clock === 'round_end') return this.state.roundEnds + (this.finishingRound ? 1 : 2);
        // Applied during the current round: skip its end; applied during round-end: start next end.
        return Number.MAX_SAFE_INTEGER;
    }
    private durationFor(def: EffectDefinitionV11, unitId: string, override?: number): number | null {
        if (def.duration.clock === 'permanent') {
            if (override !== undefined) throw Error('permanent effect cannot override duration');
            return null;
        }
        const base = checked(override ?? def.duration.value!, 'effect duration', 1);
        if (!def.control) return base;
        return resolveControlDurationV11(
            base, this.numeric(unitId, 'control.resist', 0),
            this.numeric(unitId, def.control.resistancePropertyId, 0),
            this.pack.rules.control.maxResistanceBp,
        ).duration;
    }
    private refreshed(oldDuration: number | null, incoming: number | null, mode: EffectDefinitionV11['stacking']['refresh']): number | null {
        if (mode === 'none') return oldDuration;
        if (oldDuration === null || incoming === null) return null;
        return mode === 'reset' ? incoming : Math.max(oldDuration, incoming);
    }

    private projectDotTimers(instance: EffectInstanceV11, timers: NonNullable<EffectInstanceV11['dotLayerTimers']>): EffectInstanceV11 {
        if(!timers.length||timers.length!==instance.stacks)throw Error('DOT layer timer count mismatch');
        const clock=this.effects.get(instance.effectId)!.duration.clock;
        const first=Math.min(...timers.map(t=>t.eligibleTick));
        return {...instance,dotLayerTimers:timers,remainingDuration:Math.max(...timers.map(t=>t.remaining)),eligibleFromClockTick:first,
            ...(clock==='holder_action_end'?{eligibleFromActionSequence:first}:clock==='holder_activation_end'?{eligibleFromActivationTick:first}:{eligibleFromRoundTick:first})};
    }
    private updateTimedDot(unit: MutableUnit, old: EffectInstanceV11, layers: readonly {value:number;remaining:number;eligibleTick:number}[], reason:string): void {
        if(!layers.length){this.removeEffect(old.instanceId,reason);return;}
        const idx=unit.effects.findIndex(e=>e.instanceId===old.instanceId);
        if(idx<0)throw Error('timed DOT vanished');
        const prev=this.getElement(unit.unitId);
        const next=this.projectDotTimers({...old,stacks:layers.length,dotAttackSnapshots:layers.map(l=>l.value)},layers.map(l=>({remaining:l.remaining,eligibleTick:l.eligibleTick})));
        unit.effects[idx]=next;
        this.record('effect.dot_layers.changed',{unitId:unit.unitId,effectInstanceId:old.instanceId,
            before:JSON.stringify({values:old.dotAttackSnapshots,timers:old.dotLayerTimers}),after:JSON.stringify({values:next.dotAttackSnapshots,timers:next.dotLayerTimers}),reasonCode:reason});
        if(old.stacks!==next.stacks)this.record('effect.stacks.changed',{unitId:unit.unitId,effectInstanceId:old.instanceId,before:old.stacks,after:next.stacks});
        if(old.remainingDuration!==next.remainingDuration){
            this.record('effect.duration.changed',{unitId:unit.unitId,effectInstanceId:old.instanceId,before:old.remainingDuration,after:next.remainingDuration});
            this.event('effect.duration.changed',{targetUnitId:unit.unitId,instanceId:old.instanceId,remainingDuration:next.remainingDuration!},undefined,unit.unitId);
        }
        this.afterModifiers(unit.unitId,prev,old.instanceId);
    }
    applyEffect(request: EffectApplicationV11): EffectApplyResultV11 {
        this.transaction();
        const { targetUnitId, effectId, source } = request;
        const unit = this.alive(targetUnitId);
        const definition = this.effects.get(effectId);
        if (!definition) throw Error('unknown effect: ' + effectId);
        if (!source.contentId || !source.kind) throw Error('effect source is required');
        if (isEffectImmuneV11(definition, this.immunities(targetUnitId))) {
            this.event('effect.application.blocked', { targetUnitId, effectId, reasonCode: 'effect_immune' }, source.casterUnitId, targetUnitId);
            return 'immune';
        }
        if (request.durationOverride !== undefined && definition.duration.clock === 'permanent')
            throw Error('cannot override permanent effect duration');
        const baseDuration=request.durationOverride??definition.duration.value;
        const caster=source.casterUnitId?this.state.units.find(u=>u.unitId===source.casterUnitId):undefined;
        const bonus=source.kind==='skill'&&caster&&caster.teamId!==unit.teamId&&definition.category==='debuff'&&definition.duration.clock==='round_end'?this.passiveParameter(caster.unitId,'enemyDebuffRounds'):0;
        const enhanced=bonus&&baseDuration!==null&&baseDuration!==undefined?Math.min(definition.statusManipulation?.maxDuration??Number.MAX_SAFE_INTEGER,baseDuration+bonus):request.durationOverride;
        const duration = this.durationFor(definition, targetUnitId, enhanced);
        if(definition.statusManipulation&&(duration===null||duration>definition.statusManipulation.maxDuration))throw Error('status duration exceeds declared cap');
        if (request.strength !== undefined) checked(request.strength, 'effect strength', -Number.MAX_SAFE_INTEGER);
        if (request.hitChargesOverride !== undefined) {
            checked(request.hitChargesOverride, 'immunity hit charges', 1);
            if (!definition.damageImmunity || definition.damageImmunity.hitCharges === null ||
                request.hitChargesOverride > definition.damageImmunity.hitCharges)
                throw Error('invalid RH immunity hit charges override');
        }
        // DOT is a debuff, not an ongoing attack attributed to its applier.
        // Keep only authored effect identity, never a caster or caster-derived cast instance.
        const casterlessDot = !!this.pack.ravenholdtProfile && definition.category === 'debuff' &&
            definition.tags.includes('dot') && definition.triggers.some(trigger =>
                trigger.steps.some(step => step.kind === 'damage'));
        const effectSource: EffectSourceRefV11 = casterlessDot
            ? { kind: source.kind, contentId: source.contentId } : source;
        const snapConfig=definition.dotSnapshot;
        const captured=snapConfig ? (()=>{
            if(!['ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??'')||!source.casterUnitId)throw Error('DOT snapshot requires explicit applying unit');
            const value=this.getStats(source.casterUnitId).atk;checked(value,'DOT snapshot attack');return value;
        })():undefined;
        const previousElementBeforeApply = this.getElement(targetUnitId);
        const stacking = definition.stacking;
        if (stacking.scope === 'per_caster' && !source.casterUnitId) throw Error('per_caster requires casterUnitId');
        if (stacking.scope === 'per_source' && !source.sourceInstanceId) throw Error('per_source requires sourceInstanceId');
        if (stacking.mode === 'replace_stronger') checked(request.strength!, 'replace_stronger strength', -Number.MAX_SAFE_INTEGER);
        const matching = unit.effects.filter(effect => {
            if (effect.effectId !== effectId) return false;
            if (stacking.scope === 'global') return true;
            if (stacking.scope === 'per_caster') return effect.source.casterUnitId === source.casterUnitId;
            return effect.source.sourceInstanceId === source.sourceInstanceId;
        }).sort((a, b) => a.createdSequence - b.createdSequence || a.instanceId.localeCompare(b.instanceId));
        const existing = stacking.mode === 'independent' ? undefined : matching[0];
        // M2-3 applies to formal RH *damage immunity*, not generic V11 stacking.
        // Independent instances each keep their own duration, charges and clocks.
        // Non-stacking immunity refreshes BOTH fields with the latest grant only
        // when at least one of them improves. A smaller other field is accepted.
        if (existing && this.pack.ravenholdtProfile && definition.damageImmunity) {
            const latestCharges = request.hitChargesOverride ?? definition.damageImmunity.hitCharges;
            const oldCharges = definition.damageImmunity.hitCharges === null ? null : existing.charges!;
            const score = (v: number | null): number => v === null ? Infinity : v;
            if (score(duration) <= score(existing.remainingDuration) && score(latestCharges) <= score(oldCharges))
                return 'ignored';
            const index = unit.effects.findIndex(e => e.instanceId === existing.instanceId);
            if (index < 0) throw Error('immunity refresh target vanished');
            unit.effects[index] = {
                ...existing, remainingDuration: duration,
                ...(latestCharges === null ? {charges: undefined} : {charges: latestCharges}),
                eligibleFromActionSequence: this.eligibleTick(targetUnitId, 'holder_action_end'),
                eligibleFromClockTick: this.eligibleTick(targetUnitId, definition.duration.clock),
                eligibleFromActivationTick: this.eligibleTick(targetUnitId, 'holder_activation_end'),
                eligibleFromRoundTick: this.eligibleTick(targetUnitId, 'round_end'),
            };
            if (duration !== existing.remainingDuration) {
                this.record('effect.duration.changed', { unitId: targetUnitId, effectInstanceId: existing.instanceId,
                    before: existing.remainingDuration, after: duration });
                if (duration !== null) this.event('effect.duration.changed', {
                    targetUnitId, instanceId: existing.instanceId, remainingDuration: duration }, source.casterUnitId, targetUnitId);
            }
            if (oldCharges !== latestCharges) this.record('effect.charges.changed', {
                unitId: targetUnitId, effectInstanceId: existing.instanceId,
                before: oldCharges, after: latestCharges, reasonCode: 'immunity_reapply_latest',
            });
            this.record('effect.refreshed', { unitId: targetUnitId, effectInstanceId: existing.instanceId,
                reasonCode: 'immunity_reapply_latest' });
            return 'refreshed';
        }
        if (existing) {
            if (stacking.mode === 'replace_stronger') {
                if (request.strength! <= (existing.strengthSnapshot ?? -Infinity)) return 'ignored';
                this.removeEffect(existing.instanceId, 'replaced', true);
            } else {
                const index = unit.effects.findIndex(e => e.instanceId === existing.instanceId);
                const stacks = stacking.mode === 'add_stacks' ? Math.min(stacking.maxStacks, existing.stacks + 1) : existing.stacks;
                const remainingDuration = this.refreshed(existing.remainingDuration, duration, stacking.refresh);
                const nextEligibility = {
                    eligibleFromActionSequence: this.eligibleTick(targetUnitId, 'holder_action_end'),
                    eligibleFromClockTick: this.eligibleTick(targetUnitId, definition.duration.clock),
                    eligibleFromActivationTick: this.eligibleTick(targetUnitId, 'holder_activation_end'),
                    eligibleFromRoundTick: this.eligibleTick(targetUnitId, 'round_end'),
                };
                const shouldRefresh = stacking.refresh !== 'none';
                const eligibilityChanged = shouldRefresh && (
                    nextEligibility.eligibleFromActionSequence !== existing.eligibleFromActionSequence ||
                    nextEligibility.eligibleFromClockTick !== existing.eligibleFromClockTick ||
                    nextEligibility.eligibleFromActivationTick !== existing.eligibleFromActivationTick ||
                    nextEligibility.eligibleFromRoundTick !== existing.eligibleFromRoundTick);
                let snapshots=existing.dotAttackSnapshots;
                let timers=existing.dotLayerTimers;
                if(snapConfig&&captured!==undefined) {
                    if(!snapshots)throw Error('missing DOT snapshot');
                    if(snapConfig.policy==='PER_LAYER') {
                        const newTimer={remaining:duration!,eligibleTick:nextEligibility.eligibleFromClockTick};
                        if(stacks>existing.stacks){snapshots=[...snapshots,captured];if(timers)timers=[...timers,newTimer];}
                        else if(snapConfig.atCap==='replace_oldest'){snapshots=[...snapshots.slice(1),captured];if(timers)timers=[...timers.slice(1),newTimer];}
                    } else if(snapConfig.policy==='REPLACE_LATEST'&&(stacks>existing.stacks||shouldRefresh||snapConfig.atCap==='replace_oldest'))snapshots=[captured];
                }
                if (stacks === existing.stacks && remainingDuration === existing.remainingDuration &&
                    !eligibilityChanged && !shouldRefresh && snapshots===existing.dotAttackSnapshots) return 'ignored';
                const previousElement = this.getElement(targetUnitId);
                const updated:EffectInstanceV11 = {
                    ...existing, stacks, remainingDuration,
                    ...(snapshots?{dotAttackSnapshots:snapshots}:{}),
                    ...(shouldRefresh ? nextEligibility : {}),
                };
                unit.effects[index] = timers?this.projectDotTimers(updated,timers):updated;
                if(timers&&timers!==existing.dotLayerTimers)this.record('effect.dot_layers.changed',{unitId:targetUnitId,effectInstanceId:existing.instanceId,before:JSON.stringify({values:existing.dotAttackSnapshots,timers:existing.dotLayerTimers}),after:JSON.stringify({values:snapshots,timers}),reasonCode:'reapply'});
                if (stacks !== existing.stacks) {
                    this.record('effect.stacks.changed', { unitId: targetUnitId, effectInstanceId: existing.instanceId,
                        before: existing.stacks, after: stacks });
                }
                if (unit.effects[index].remainingDuration !== existing.remainingDuration) {
                    this.record('effect.duration.changed', { unitId: targetUnitId, effectInstanceId: existing.instanceId,
                        before: existing.remainingDuration, after: unit.effects[index].remainingDuration });
                }
                if (stacks === existing.stacks && unit.effects[index].remainingDuration === existing.remainingDuration) {
                    this.record('effect.refreshed', { unitId: targetUnitId, effectInstanceId: existing.instanceId });
                }
                this.afterModifiers(targetUnitId, previousElement, existing.instanceId);
                return stacks !== existing.stacks ? 'stacked' : 'refreshed';
            }
        }
        const previousElement = previousElementBeforeApply;
        const sequence = this.nextSequence();
        const instance: EffectInstanceV11 = {
            instanceId: 'effect-' + sequence, effectId, holderUnitId: targetUnitId,
            source: copy(snapConfig?{kind:'unit' as const,contentId:effectId}:effectSource), createdSequence: sequence, stacks: 1,
            ...(captured!==undefined?{dotAttackSnapshots:[captured]}:{}),
            ...(snapConfig?.dynamic?.layerDuration==='independent'?{dotLayerTimers:[{remaining:duration!,eligibleTick:this.eligibleTick(targetUnitId,definition.duration.clock)}]}:{}),
            ...(definition.damageImmunity?.hitCharges !== undefined && definition.damageImmunity.hitCharges !== null
                ? { charges: request.hitChargesOverride ?? definition.damageImmunity.hitCharges } : {}),
            ...(definition.countedProtection ? { charges: definition.countedProtection.charges } : {}),
            ...(request.strength !== undefined ? { strengthSnapshot: request.strength } : {}),
            remainingDuration: duration,
            eligibleFromActionSequence: this.eligibleTick(targetUnitId, 'holder_action_end'),
            eligibleFromClockTick: this.eligibleTick(targetUnitId, definition.duration.clock),
            eligibleFromActivationTick: this.eligibleTick(targetUnitId, 'holder_activation_end'),
            eligibleFromRoundTick: this.eligibleTick(targetUnitId, 'round_end'),
            runtimeDataVersion: 1, runtimeData: {},
        };
        unit.effects.push(instance);
        this.record('effect.added', { unitId: targetUnitId, effectInstanceId: instance.instanceId });
        const eventId = this.event('effect.applied', { targetUnitId, effectId, instanceId: instance.instanceId }, effectSource.casterUnitId, targetUnitId);
        this.enqueue('effect.applied', targetUnitId, eventId);
        for (const immunity of definition.immunities ?? []) {
            if (immunity.onGain !== 'cleanse_existing') continue;
            for (const candidate of [...unit.effects]) {
                if (candidate.instanceId === instance.instanceId) continue;
                const targetDefinition = this.effects.get(candidate.effectId)!;
                if (matchesEffectImmunityV11(targetDefinition, immunity)) this.removeEffect(candidate.instanceId, 'immunity_gain', true);
            }
        }
        this.afterModifiers(targetUnitId, previousElement, instance.instanceId);
        return existing ? 'replaced' : 'added';
    }

    removeEffect(instanceId: string, reason = 'scripted', deferDerived = false): boolean {
        this.transaction();
        for (const unit of this.state.units) {
            const index = unit.effects.findIndex(effect => effect.instanceId === instanceId);
            if (index < 0) continue;
            const previousElement = this.getElement(unit.unitId);
            const [removed] = unit.effects.splice(index, 1);
            this.record('effect.removed', { unitId: unit.unitId, effectInstanceId: instanceId, reasonCode: reason });
            const eventId = this.event('effect.removed', {
                targetUnitId: unit.unitId, effectId: removed.effectId, instanceId, reasonCode: reason,
            }, removed.source.casterUnitId, unit.unitId);
            this.enqueue('effect.removed', unit.unitId, eventId);
            if (!deferDerived) this.afterModifiers(unit.unitId, previousElement, instanceId);
            return true;
        }
        return false;
    }

    cleanse(targetUnitId: string, options: {
        readonly category?: 'buff' | 'debuff' | 'neutral' | 'any';
        readonly tagsAny?: readonly string[];
        readonly maxCount: number;
    }): string[] {
        this.transaction();
        const unit = this.alive(targetUnitId);
        const selected = selectCleanseV11(unit.effects, this.effects, {
            category: options.category ?? 'debuff', tagsAny: options.tagsAny ?? [], maxCount: options.maxCount,
            fifo: (['ravenholdt-v35-dev1','ravenholdt-v35-dev2','ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??'')),
        });
        for (const effect of selected) this.removeEffect(effect.instanceId, 'cleansed');
        return selected.map(e => e.instanceId);
    }

    /** DEV56 only. Select eligible instances once, recheck each; normal conflicts are no-ops. */
    manageStatus(casterId: string, selectedId: string, options: import('./Contracts').StatusManagementRH35): string[] {
        this.transaction();
        if(!['ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??''))throw Error('status management requires DEV56');
        const from=this.alive(options.operation==='TRANSFER'?casterId:selectedId);
        const to=this.alive(options.operation==='STEAL'?casterId:selectedId);
        const op=options.operation;
        if(!['REVERSE','STEAL','TRANSFER','REDUCE_STACKS','EXTEND_DURATION','REDUCE_DURATION'].includes(op)||options.maxCount<1||options.maxCount>99||!['buff','debuff','neutral','any'].includes(options.category))throw Error('invalid status management');
        if(op==='STEAL'&&options.category!=='buff')throw Error('steal requires buff');
        if(['REVERSE','STEAL','TRANSFER'].includes(op)&&options.onConflict!=='skip')throw Error('explicit conflict policy required');
        if(op==='REDUCE_STACKS'&&!['oldest','newest'].includes(options.layerOrder??''))throw Error('explicit layer order required');
        if(options.amount!==undefined&&options.amount>999)throw Error('status amount exceeds limit');
        const chosen=selectCleanseV11(from.effects.filter(e=>{
            const d=this.effects.get(e.effectId)!;
            return d.statusManipulation?.operations.includes(op) && (op!=='REVERSE'||!!options.reverseMap?.[e.effectId]);
        }),this.effects,{category:options.category,tagsAny:options.tagsAny,maxCount:options.maxCount,fifo:true});
        const changed:string[]=[];
        for(const row of chosen){
            if(from.hp<=0||to.hp<=0)break;
            const current=from.effects.find(e=>e.instanceId===row.instanceId);
            if(!current)continue;
            const def=this.effects.get(current.effectId)!;
            const policy=def.statusManipulation!;
            if(op==='REDUCE_STACKS'||op==='EXTEND_DURATION'||op==='REDUCE_DURATION') {
                const amount=checked(options.amount!,'status amount',1);
                const oldElement=this.getElement(from.unitId);
                const index=from.effects.indexOf(current);
                if(current.dotLayerTimers){
                    const layers=current.dotLayerTimers.map((t,i)=>({...t,value:current.dotAttackSnapshots![i]}));
                    let next:typeof layers;
                    if(op==='REDUCE_STACKS')next=options.layerOrder==='oldest'?layers.slice(amount):layers.slice(0,Math.max(0,layers.length-amount));
                    else next=layers.map(l=>({...l,remaining:op==='EXTEND_DURATION'?Math.min(policy.maxDuration,l.remaining+amount):Math.max(0,l.remaining-amount)})).filter(l=>l.remaining>0);
                    if(next.length===layers.length&&next.every((l,i)=>l.remaining===layers[i].remaining))continue;
                    this.updateTimedDot(from,current,next,'status_'+op.toLowerCase());changed.push(current.instanceId);continue;
                }
                if(op==='REDUCE_STACKS'){
                    const n=Math.max(0,current.stacks-amount);
                    if(n===0)this.removeEffect(current.instanceId,'stacks_depleted');
                    else {
                        const values=current.dotAttackSnapshots;
                        const snapshots=values&&def.dotSnapshot?.policy==='PER_LAYER'?(options.layerOrder==='oldest'?values.slice(-n):values.slice(0,n)):values;
                        from.effects[index]={...current,stacks:n,...(snapshots?{dotAttackSnapshots:snapshots}:{})};
                        this.record('effect.stacks.changed',{unitId:from.unitId,effectInstanceId:current.instanceId,before:current.stacks,after:n});
                        this.afterModifiers(from.unitId,oldElement,current.instanceId);
                    }
                } else {
                    if(current.remainingDuration===null)continue;
                    const n=op==='EXTEND_DURATION'?Math.min(policy.maxDuration,current.remainingDuration+amount):Math.max(0,current.remainingDuration-amount);
                    if(n===current.remainingDuration)continue;
                    if(n===0)this.removeEffect(current.instanceId,'duration_depleted');
                    else {
                        from.effects[index]={...current,remainingDuration:n};
                        this.record('effect.duration.changed',{unitId:from.unitId,effectInstanceId:current.instanceId,before:current.remainingDuration,after:n});
                        this.event('effect.duration.changed',{targetUnitId:from.unitId,instanceId:current.instanceId,remainingDuration:n},undefined,from.unitId);
                    }
                }
            } else {
                if(op!=='REVERSE'&&from.unitId===to.unitId)continue;
                const destId=op==='REVERSE'?options.reverseMap![current.effectId]:current.effectId;
                const dest=this.effects.get(destId);
                if(!dest||!dest.statusManipulation?.operations.includes(op)||isEffectImmuneV11(dest,this.immunities(to.unitId)))continue;
                if(op==='REVERSE'&&(dest.category===def.category||dest.category==='neutral'||def.category==='neutral'||dest.dotSnapshot||def.dotSnapshot))continue;
                if(current.stacks>dest.stacking.maxStacks||current.remainingDuration===null||current.remainingDuration>dest.statusManipulation.maxDuration||dest.duration.clock!==def.duration.clock)continue;
                if(to.effects.some(e=>e.instanceId!==current.instanceId&&e.effectId===destId)&&dest.stacking.mode!=='independent')continue;
                const before=this.getElement(to.unitId);
                this.removeEffect(current.instanceId,'status_'+op.toLowerCase(),from.unitId===to.unitId);
                const sequence=this.nextSequence();
                const inst:EffectInstanceV11={...current,instanceId:'effect-'+sequence,effectId:destId,holderUnitId:to.unitId,createdSequence:sequence,
                    source:op==='REVERSE'?{kind:'unit',contentId:destId}:copy(current.source),
                    eligibleFromActionSequence:this.eligibleTick(to.unitId,'holder_action_end'),
                    eligibleFromClockTick:this.eligibleTick(to.unitId,dest.duration.clock),
                    eligibleFromActivationTick:this.eligibleTick(to.unitId,'holder_activation_end'),
                    eligibleFromRoundTick:this.eligibleTick(to.unitId,'round_end')};
                to.effects.push(inst.dotLayerTimers?this.projectDotTimers(inst,inst.dotLayerTimers.map(t=>({...t,eligibleTick:this.eligibleTick(to.unitId,dest.duration.clock)}))):inst);
                this.record('effect.added',{unitId:to.unitId,effectInstanceId:inst.instanceId,reasonCode:'status_'+op.toLowerCase()});
                const eventId=this.event('effect.applied',{targetUnitId:to.unitId,effectId:destId,instanceId:inst.instanceId},undefined,to.unitId);
                this.enqueue('effect.applied',to.unitId,eventId);
                this.afterModifiers(to.unitId,before,inst.instanceId);
            }
            changed.push(current.instanceId);
        }
        return changed;
    }

    private shieldChange(unit: MutableUnit, instance: ShieldInstanceV11, before: number, after: number): void {
        this.record('shield.changed', { unitId: unit.unitId, shieldInstanceId: instance.instanceId, before, after });
        this.event('shield.changed', { targetUnitId: unit.unitId, shieldInstanceId: instance.instanceId, before, after },
            instance.source.casterUnitId, unit.unitId);
    }
    addShield(request: ShieldApplicationV11): string {
        this.transaction();
        const unit = this.alive(request.targetUnitId);
        checked(request.amount, 'shield amount', 1);
        if (!request.source.contentId) throw Error('shield source required');
        if (request.lifetime === 'current_step') {
            if (!request.stepScopeId || request.duration) throw Error('current_step shield requires scope, no duration');
        } else if (!request.duration) throw Error('duration shield requires clock and duration');
        const clock = request.duration?.clock;
        if (clock && !['holder_action_end', 'round_end'].includes(clock)) throw Error('unsupported shield clock');
        if (request.duration) checked(request.duration.value, 'shield duration', 1);
        const sequence = this.nextSequence();
        const instance: ShieldInstanceV11 = {
            instanceId: 'shield-' + sequence, holderUnitId: unit.unitId,
            source: copy(request.source), createdSequence: sequence,
            amount: request.amount, lifetime: request.lifetime,
            ...(request.stepScopeId ? { stepScopeId: request.stepScopeId } : {}),
            ...(clock ? { clock } : {}),
            remainingDuration: request.duration?.value ?? null,
            eligibleFromClockTick: clock ? this.eligibleTick(unit.unitId, clock) : Number.MAX_SAFE_INTEGER,
        };
        unit.shields.push(instance);
        this.shieldChange(unit, instance, 0, request.amount);
        return instance.instanceId;
    }
    clearStepShields(stepScopeId: string): void {
        this.transaction();
        if (!stepScopeId) throw Error('stepScopeId required');
        for (const unit of this.state.units) {
            for (const shield of [...unit.shields]) {
                if (shield.lifetime === 'current_step' && shield.stepScopeId === stepScopeId) {
                    unit.shields = unit.shields.filter(row => row.instanceId !== shield.instanceId);
                    this.shieldChange(unit, shield, shield.amount, 0);
                }
            }
        }
    }

    damage(request: DamageRequestV11, options: DamageCommitOptionsV11 = {}): DamageCommitV11 {

        // DEV123 versioned pack metadata is included in the canonical content fingerprint.
        const studioModes=(this.pack as BattleContentPackV11 & {studioAttackKindModes?:Readonly<Record<string,string>>}).studioAttackKindModes;
        const studioMode=request.skillId && (studioModes?.[request.skillId] ?? (this.pack.ravenholdtProfile?.id==='ravenholdt-v35-dev9' && this.pack.skills.some(s=>s.id===request.skillId) ? 'CASTER_ATTACK_KIND' : undefined));
        if ((options.origin===undefined || options.origin==='active') && studioMode && studioMode!=='EXISTING_EXPLICIT' && request.attackKind!=='fixed' && ['attack','direct'].includes(request.damageClass??'')) {
            const template=this.templates.get(this.unit(request.sourceUnitId).templateId)!;
            const basic=this.pack.skills.find(s=>s.id===template.basicAttackSkillId);
            const kinds=new Set(basic?.steps.filter(s=>s.kind==='damage').map(s=>s.damage.attackKind));
            const kind=studioMode==='CASTER_ATTACK_KIND' ? [...kinds][0] : studioMode;
            if ((studioMode==='CASTER_ATTACK_KIND' && kinds.size!==1) || (kind!=='physical'&&kind!=='magic')) throw Error('DEV123 ambiguous attack kind');
            request={...request,attackKind:kind,defense:{...request.defense,stat:kind==='physical'?'def':'mdef'}};
        }
        this.transaction();
        this.unit(request.sourceUnitId); // A dead caster can still own an attributed DOT.
        const target = this.alive(request.targetUnitId);
        const attackerStats = this.getStats(request.sourceUnitId);
        const targetStats = this.getStats(request.targetUnitId);
        const critical = request.flags.canCrit
            ? options.critical ?? (this.randomInt(10000) < attackerStats.critBp)
            : false;
        // RH DOT has no owner: the victim's outgoing-damage buffs must NOT
        // amplify or reduce a flat tick merely because it is the numeric holder.
        const outgoing = this.pack.ravenholdtProfile && options.origin === 'dot' ? 10000 :
            Math.max(0, this.numeric(request.sourceUnitId, 'damage.outgoing', 10000)
            + this.numeric(request.sourceUnitId, 'damage.outgoing.' + request.channel, 0));
        const incoming = Math.max(0, this.numeric(request.targetUnitId, 'damage.incoming', 10000)
            + this.numeric(request.targetUnitId, 'damage.incoming.' + request.channel, 0));
        // Every RH basic attack carries the actor's effective element, including
        // physical attacks. An element override is reflected in the committed hit.
        const template=this.templates.get(this.unit(request.sourceUnitId).templateId)!;
        const basic=this.pack.ravenholdtProfile && (template.basicAttackSkillId === request.skillId ||
            ((['ravenholdt-v35-dev1','ravenholdt-v35-dev2','ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile.id??''))&&this.pack.reactions.some(r=>r.id===request.skillId&&(r.trigger.eventType==='combat.primary.completed'||r.trigger.eventType==='combat.preempt'))));
        const dynamicElement=request.attackElementMode==='CASTER_EFFECTIVE';
        if(dynamicElement && (this.pack.ravenholdtProfile?.id!=='ravenholdt-v35-dev9' || options.origin!=='active' || request.attackKind==='fixed'))throw Error('DEV9 invalid dynamic element request');
        const appliedRequest: DamageRequestV11 = (basic || dynamicElement) ? {...request,
            attackElement:this.getElement(request.sourceUnitId),
            flags:{...request.flags,applyElementRelation:true}} : request;
        const rh35=(['ravenholdt-v35-dev1','ravenholdt-v35-dev2','ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??''));
        if(rh35 && (request.flags.canCrit || critical))throw Error('RH35 critical damage forbidden');
        if(rh35 && request.flags.ignoreShield)throw Error('RH35 dev1 shield bypass not yet defined');
        if(rh35 && !['attack','direct','dot','terrain'].includes(request.damageClass??''))throw Error('RH35 damage class required');
        if(rh35 && request.damageClass==='dot' && options.origin!=='dot')throw Error('RH35 DOT must use DOT origin');
        if(rh35 && request.damageClass==='terrain' && options.origin!=='environment')throw Error('RH35 terrain must use environment origin');
        if(rh35 && options.origin==='dot' && request.damageClass!=='dot')throw Error('RH35 DOT class mismatch');
        if(rh35 && options.origin==='environment' && request.damageClass!=='terrain')throw Error('RH35 terrain class mismatch');
        const breakdown = calculateDamageV11(appliedRequest, {
            attacker: attackerStats, defender: targetStats,
            targetEffectiveElement: this.getElement(request.targetUnitId),
            critical, outgoingMultiplierBp: outgoing, incomingMultiplierBp: incoming,
        }, this.pack.rules.damage);
        if (rh35 && this.consumeCountedProtection(target,request,'evasion'))
            return {breakdown,critical:false,shieldAbsorbed:0,hpLost:0,targetHp:target.hp,evaded:true};
        if (this.pack.ravenholdtProfile) {
            this.event('hit.validated' ,{sourceUnitId:request.sourceUnitId,
                targetUnitId:target.unitId,skillId:request.skillId,stepId:request.stepId,
                attackKind:appliedRequest.attackKind!,attackElement:breakdown.attackElement ?? null},
                request.sourceUnitId,target.unitId,undefined,request.stepId);
            if (this.consumeDamageImmunity(target,request)) {
                this.event('damage.applied',{sourceUnitId:request.sourceUnitId,
                    targetUnitId:target.unitId,channel:request.channel,beforeShield:0,
                    shieldAbsorbed:0,hpLost:0,critical:false,origin:options.origin??'active',
                    preventedBy:'special_damage_immunity'},request.sourceUnitId,target.unitId);
                return {breakdown,critical:false,shieldAbsorbed:0,hpLost:0,targetHp:target.hp,
                    preventedBy:'special_damage_immunity'};
            }
        }
        let remaining = breakdown.finalBeforeShield;
        let shieldAbsorbed = 0;
        if (!request.flags.ignoreShield) {
            if (rh35 && remaining>0 && this.consumeCountedProtection(target,request,'hit_shield')) {
                shieldAbsorbed=remaining; remaining=0;
            }
            const shields = [...target.shields].sort((a, b) => a.createdSequence - b.createdSequence || a.instanceId.localeCompare(b.instanceId));
            for (const shield of shields) {
                if (remaining <= 0) break;
                const absorbed = Math.min(remaining, shield.amount);
                if (absorbed === 0) continue;
                const after = shield.amount - absorbed;
                target.shields = target.shields.filter(row => row.instanceId !== shield.instanceId);
                if (after > 0) target.shields.push({ ...shield, amount: after });
                this.shieldChange(target, shield, shield.amount, after);
                remaining -= absorbed;
                shieldAbsorbed += absorbed;
            }
        }
        const before = target.hp;
        const willDie = remaining >= before;
        const auraRecipients = willDie && this.grants.some(g => g.ownerUnitId === target.unitId &&
            (g.definition.scope === 'team' || g.definition.scope === 'battlefield'))
            ? this.state.units.filter(u => u.hp > 0 && u.unitId !== target.unitId)
                .map(u => ({ unitId: u.unitId, previousElement: this.getElement(u.unitId) }))
            : [];
        target.hp = Math.max(0, target.hp - remaining);
        const hpLost = before - target.hp;
        if (hpLost > 0) this.record('hp.changed', { unitId: target.unitId, before, after: target.hp,
            ...(options.sourceEffectInstanceId ? { sourceEffectInstanceId: options.sourceEffectInstanceId } : {}) });
        const eventId = this.event('damage.applied', {
            sourceUnitId: request.sourceUnitId, targetUnitId: target.unitId, channel: request.channel,
            beforeShield: breakdown.finalBeforeShield, shieldAbsorbed, hpLost, critical, origin: options.origin ?? 'active',
        }, request.sourceUnitId, target.unitId);
        if (hpLost > 0) {
            // Resource changes share the exact committed transaction and survive save/replay.
            this.awardStrength(request.sourceUnitId,request,{hpLost,shieldAbsorbed},true,options.origin??'active');
            // A casterless RH DOT uses the holder's ID as an engine-only numeric
            // source. Its victim can still gain strength for taking actual HP loss.
            if (request.targetUnitId !== request.sourceUnitId ||
                (this.pack.ravenholdtProfile && options.origin === 'dot') ||
                (rh35 && options.origin === 'environment'))
                this.awardStrength(request.targetUnitId,request,{hpLost,shieldAbsorbed},false,options.origin??'active');
            this.enqueue('unit.damaged', target.unitId, eventId, hpLost);
        }
        if (target.hp === 0 && before > 0) {
            this.kill(target.unitId, request.sourceUnitId);
            for (const recipient of auraRecipients) {
                this.afterModifiers(recipient.unitId, recipient.previousElement);
            }
        }
        return { breakdown, critical, shieldAbsorbed, hpLost, targetHp: target.hp };
    }
    private randomInt(exclusiveMax: number): number {
        checked(exclusiveMax, 'random bound', 1);
        this.state.rngState = (Math.imul(this.state.rngState, 1664525) + 1013904223) >>> 0;
        return Math.floor((this.state.rngState / 4294967296) * exclusiveMax);
    }
    heal(targetUnitId: string, amount: number): number {
        this.transaction();
        const unit = this.alive(targetUnitId);
        checked(amount, 'heal amount');
        const multiplier = Math.max(0, this.numeric(targetUnitId, 'heal.received', 10000));
        const effective = multiplyBpFloor(amount, multiplier);
        const before = unit.hp;
        const total = before + effective;
        if (!Number.isSafeInteger(total)) throw Error('healing overflow');
        unit.hp = Math.min(this.getStats(targetUnitId).maxHp, total);
        const healed = unit.hp - before;
        if (healed > 0) {
            this.record('hp.changed', { unitId: targetUnitId, before, after: unit.hp });
            this.event('healing.applied', { targetUnitId, healed }, undefined, targetUnitId);
        }
        return healed;
    }
    /** Only called by the trusted scenario interpreter inside execute(). */
    storySpawn(unitId:string, position:{x:number;y:number}):void {
        this.transaction();const u=this.unit(unitId),scenario=this.pack.scenarios.find(s=>s.id===this.scenarioId)!;
        if(u.storyPresence!=='dormant'||!scenario.storyRules?.dormantUnitIds.includes(unitId)||
           !Number.isInteger(position.x)||!Number.isInteger(position.y)||position.x<0||position.y<0||position.x>=scenario.width||position.y>=scenario.height||
           scenario.blocked.some(p=>p.x===position.x&&p.y===position.y)||scenario.interactables?.some(o=>!o.attachedUnitId&&o.position.x===position.x&&o.position.y===position.y)||
           this.state.units.some(v=>isBattlefieldUnitPresentV11(this.pack,this.scenarioId,v)&&v.position.x===position.x&&v.position.y===position.y))throw Error('STORY_SPAWN_INVALID');
        delete u.storyPresence;u.position=copy(position);u.hp=Math.min(scenario.units.find(v=>v.instanceId===unitId)?.hp??this.getStats(unitId).maxHp,this.getStats(unitId).maxHp);
        this.record('story.spawn',{unitId,before:0,after:u.hp});
    }
    storyWithdraw(unitId:string):void {
        this.transaction();const u=this.unit(unitId),scenario=this.pack.scenarios.find(s=>s.id===this.scenarioId)!;
        if(!scenario.storyRules?.fixedUnitIds.includes(unitId)||u.hp<=0||this.state.activeActivationUnitId===unitId)throw Error('STORY_WITHDRAW_INVALID');
        const before=u.hp;u.hp=0;u.storyPresence='withdrawn';
        if(u.activeCastId)this.endCast(u.activeCastId,'terminated','story_withdrawn');
        for(const e of [...u.effects])this.removeEffect(e.instanceId,'story_withdrawn');
        for(const shield of [...u.shields]){u.shields=u.shields.filter(s=>s.instanceId!==shield.instanceId);this.shieldChange(u,shield,shield.amount,0);}
        this.record('story.withdraw',{unitId,before,after:0});
    }
    private kill(unitId: string, sourceUnitId?: string): void {
        const unit = this.unit(unitId);
        if (unit.activeCastId) this.endCast(unit.activeCastId, 'terminated', 'caster_dead');
        for (const effect of [...unit.effects]) this.removeEffect(effect.instanceId, 'death');
        for (const shield of [...unit.shields]) {
            unit.shields = unit.shields.filter(s => s.instanceId !== shield.instanceId);
            this.shieldChange(unit, shield, shield.amount, 0);
        }
        this.record('unit.died', { unitId, reasonCode: 'hp_zero' });
        const deathEventId = this.event('unit.died', { targetUnitId: unitId,
            ...(sourceUnitId ? { sourceUnitId } : {}) }, sourceUnitId, unitId);
        // Terminal triggers belong to the death transaction, not the cancelled cast.
        // They remain eligible when the attacker/guard has died; nested deaths use the
        // existing reaction-depth and event-count limits to prevent infinite loops.
        this.withReactionContext(deathEventId, () => {
            const killer = sourceUnitId && this.state.units.find(u => u.unitId === sourceUnitId);
            if (!killer || killer.unitId === unitId) return;
            resolveTerminalEffectsV11({ battle: this, deadUnitId: unitId, killerUnitId: killer.unitId,
                deadTemplate: this.templates.get(unit.templateId)!,
                killerTemplate: this.templates.get(killer.templateId)!,
                emit: (ownerId, targetId, effect) => this.event('terminal.effect.triggered', {
                    ownerUnitId: ownerId, targetUnitId: targetId,
                    effectId: effect.id, trigger: effect.trigger,
                }, ownerId, targetId),
            });
        });
    }

    private runTriggerSteps(steps: readonly SkillStepV11[], holderId: string, source: EffectSourceRefV11,
        triggerType: TriggerType, allowTickElementRelation = false, stackMultiplier = 1,
        effectIsDot = false, dotInstance?:EffectInstanceV11): void {
        checked(stackMultiplier, 'trigger stack multiplier', 1);
        for (const step of steps) {
            if (this.unit(holderId).hp <= 0) return;
            if (step.target !== 'self') throw Error('stage-2 trigger requires self target');
            const clockTick = ['holder.action_end', 'holder.activation_end', 'round.end'].includes(triggerType);
            // A clock DOT is resolved against the debuff holder. It does not
            // retain, look up or grant kill credit to its original caster.
            const isDotTick = clockTick && (!this.pack.ravenholdtProfile || effectIsDot);
            const casterId = this.pack.ravenholdtProfile && effectIsDot
                ? holderId : source.casterUnitId ?? holderId;
            if (step.kind === 'damage') {
                const config=dotInstance && this.effects.get(dotInstance.effectId)?.dotSnapshot;
                if(config) {
                    if(!isDotTick||!dotInstance?.dotAttackSnapshots)throw Error('invalid DOT snapshot tick');
                    const values=dotInstance.dotAttackSnapshots;
                    const dynamic=config.dynamic;
                    if(!dynamic){
                        const sum=config.policy==='PER_LAYER'?values.reduce((a,b)=>a+BigInt(b),0n):BigInt(values[0])*BigInt(dotInstance.stacks);
                        const flat=checked(Number(sum*BigInt(config.coefficientBp)/10000n),'DOT snapshot damage');
                        if(flat>0)executeDamageStepV11({...step,damage:{...step.damage,scaling:{...step.damage.scaling,flat}}}, {battle:this,casterUnitId:holderId,targetUnitId:holderId,origin:'dot',sourceEffectInstanceId:dotInstance.instanceId,suppressElementRelation:true});
                        continue;
                    }
                    const holder=this.unit(holderId);
                    const tick=triggerType==='holder.action_end'?holder.actionEnds:triggerType==='holder.activation_end'?holder.activationEnds:this.state.roundEnds;
                    const layers=dotInstance.dotLayerTimers?values.filter((_,i)=>dotInstance.dotLayerTimers![i].eligibleTick<=tick):config.policy==='PER_LAYER'?values:Array(dotInstance.stacks).fill(values[0]) as number[];
                    const effectiveBp=BigInt(config.coefficientBp)-BigInt(dynamic?.movePenaltyBp??0)*BigInt(this.unit(holderId).movedTilesSinceAction??0);
                    const hpTerm=BigInt(this.getStats(holderId).maxHp)*BigInt(dynamic?.holderMaxHpBp??0);
                    const terms=layers.map(v=>BigInt(v)*(effectiveBp>0n?effectiveBp:0n)+hpTerm);
                    const packets=dynamic?.tickMode==='per_layer'?terms:[terms.reduce((a,b)=>a+b,0n)];
                    for(const numerator of packets){
                        if(this.unit(holderId).hp<=0||!this.unit(holderId).effects.some(e=>e.instanceId===dotInstance.instanceId))break;
                        const flat=checked(Number(numerator/10000n),'DOT snapshot damage');
                        if(flat===0)continue;
                        executeDamageStepV11({...step,damage:{...step.damage,scaling:{...step.damage.scaling,flat}}}, {battle:this,casterUnitId:holderId,targetUnitId:holderId,origin:'dot',sourceEffectInstanceId:dotInstance.instanceId,suppressElementRelation:true});
                        if(dynamic?.tickMode==='per_layer')this.drain();
                    }
                    continue;
                }
                executeDamageStepV11(step, { battle: this, casterUnitId: casterId,
                    targetUnitId: holderId, sourceEffectInstanceId: source.sourceInstanceId,
                    origin: isDotTick ? 'dot' : 'passive', stackMultiplier,
                    suppressElementRelation: clockTick && !allowTickElementRelation });
            } else if (!executeSupportStepV11(step, { battle: this, targetUnitId: holderId,
                casterUnitId: casterId, source, surface: 'passive', stackMultiplier })) {
                throw Error('stage-3 explicit interrupt not yet supported');
            }
        }
    }
    /** Non-clock passives: snapshot the holder list, but recheck each active instance.
     * All definition lookups are static; no dynamic JS event subscriptions exist. */
    private runHolderTriggers(type: TriggerType, holderId: string, hpLost: number): void {
        if (this.unit(holderId).hp <= 0) return;
        const unit = this.unit(holderId);
        const effects = [...unit.effects].sort((a, b) => a.createdSequence - b.createdSequence || a.instanceId.localeCompare(b.instanceId));
        for (const effect of effects) {
            if (this.unit(holderId).hp <= 0) break;
            if (!unit.effects.some(row => row.instanceId === effect.instanceId)) continue;
            this.triggerResolver.effect(effect.effectId, type, {
                ...(['ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??'')?{stillValid:()=>unit.hp>0&&unit.effects.some(e=>e.instanceId===effect.instanceId)}:{}),
                conditionsMet: conditions => evaluateBattleConditionsV11(this, conditions, holderId, hpLost),
                admit: trigger => this.canTriggerQuotaRH35(holderId,trigger.triggerQuota,effect.instanceId),
                execute: trigger => { const before=this.unit(holderId).hp; this.runTriggerQuotaRH35(holderId,trigger.triggerQuota,()=>{this.runTriggerSteps(trigger.steps, holderId, effect.source, type,
                    trigger.applyElementRelationOnTick, trigger.stackScaling === 'linear' ? effect.stacks : 1,
                    this.effects.get(effect.effectId)?.category === 'debuff' &&
                        !!this.effects.get(effect.effectId)?.tags.includes('dot'), effect);return this.unit(holderId).hp>before;},effect.instanceId); },
            });
        }
        for (const grant of this.sourcesFor(unit)) {
            if (unit.hp <= 0) break;
            this.triggerResolver.source(grant.definition.id, type, {
                ...(['ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??'')?{stillValid:()=>unit.hp>0&&this.sourcesFor(unit).some(g=>g.instanceId===grant.instanceId)}:{}),
                conditionsMet: conditions => evaluateBattleConditionsV11(this, conditions, holderId, hpLost),
                admit: trigger => this.canTriggerQuotaRH35(holderId,trigger.triggerQuota),
                execute: trigger => {const before=this.unit(holderId).hp;this.runTriggerQuotaRH35(holderId,trigger.triggerQuota,()=>{this.runTriggerSteps(trigger.steps, holderId, {
                    kind: 'equipment', contentId: grant.equipmentId,
                    casterUnitId: grant.ownerUnitId, sourceInstanceId: grant.instanceId,
                }, type, trigger.applyElementRelationOnTick);return this.unit(holderId).hp>before;});},
            });
        }
    }
    private drain(): void {
        const tx = this.transaction();
        if (tx.draining) return;
        tx.draining = true;
        try {
            while (tx.pending.length > 0) {
                const item = tx.pending.shift()!;
                if (item.depth > this.pack.rules.reaction.maxEventDepth) throw Error('v11 event depth limit exceeded');
                const priorDepth = tx.depth, priorParent = tx.parentEventId;
                tx.depth = item.depth;
                tx.parentEventId = item.eventId;
                try { this.runHolderTriggers(item.type, item.holderId, item.hpLost); }
                finally { tx.depth = priorDepth; tx.parentEventId = priorParent; }
            }
        } finally { tx.draining = false; }
    }

    /** The active-action scheduler calls beginAction/finishAction around each opportunity. */
    beginActivation(unitId: string): void {
        this.transaction(); this.alive(unitId);
        if (this.state.activeActivationUnitId || this.state.activeActionUnitId) throw Error('activation or action already active');
        this.state.activeActivationUnitId = unitId;
        this.unit(unitId).actionOpportunitiesUsed = 0;
        delete this.unit(unitId).extraAttackPending;
        this.unit(unitId).movesUsed = 0;
        if(['ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??'')){this.unit(unitId).extraMoveRanges=[];this.unit(unitId).extraMovesGranted=0;}
        if(['ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??'')) this.unit(unitId).movedTilesSinceAction=0;
    }
    beginAction(unitId: string): void {
        this.transaction(); this.alive(unitId);
        if (this.state.activeActionUnitId) throw Error('action already active');
        if (this.state.activeActivationUnitId && this.state.activeActivationUnitId !== unitId) {
            throw Error('another unit activation active');
        }
        if (this.state.activeActivationUnitId === unitId) {
            const unit = this.unit(unitId);
            if(unit.extraAttackPending){delete unit.extraAttackPending;this.record('action.extra.attack.consumed',{unitId,before:1,after:0});}
            else {
            if (unit.actionOpportunitiesUsed >= this.getStats(unitId).actionCount) {
                throw Error('no action opportunities remaining');
            }
            unit.actionOpportunitiesUsed++;
            this.record('action.opportunity.used', { unitId,
                before: unit.actionOpportunitiesUsed - 1, after: unit.actionOpportunitiesUsed });
            }
        }
        this.state.activeActionUnitId = unitId;
    }
    finishAction(unitId: string, status: Exclude<ActionStatusV11, 'rejected' | 'error'> = 'completed'): void {
        this.transaction();
        if (this.state.activeActionUnitId !== unitId) throw Error('no active action for unit: ' + unitId);
        const unit = this.unit(unitId);
        unit.actionEnds++;
        this.finishingActionUnitId = unitId;
        try {
            if (unit.hp > 0) this.tick(unitId, 'holder_action_end', unit.actionEnds, 'holder.action_end');
            if((['ravenholdt-v35-dev1','ravenholdt-v35-dev2','ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??''))&&unit.hp>0)executeTerrainHolderEndRH35(this,unitId,'action');
        } finally { this.finishingActionUnitId = null; }
        if(['ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??'')) unit.movedTilesSinceAction=0;
        this.state.activeActionUnitId = undefined;
        const finalStatus = status === 'pending' && unit.hp <= 0 ? 'terminated' : status;
        this.event('action.finished', { actionId: this.transaction().actionId, status: finalStatus }, unitId, unitId);
    }
    finishActivation(unitId: string): void {
        this.transaction();
        if (this.state.activeActionUnitId) throw Error('cannot finish activation during action');
        if (this.state.activeActivationUnitId !== unitId) throw Error('no active activation for unit');
        const unit = this.unit(unitId);
        delete unit.extraAttackPending;
        unit.activationEnds++;
        this.finishingActivationUnitId = unitId;
        try {
            if (unit.hp > 0) this.tick(unitId, 'holder_activation_end', unit.activationEnds, 'holder.activation_end');
            if((['ravenholdt-v35-dev1','ravenholdt-v35-dev2','ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??''))&&unit.hp>0)executeTerrainHolderEndRH35(this,unitId,'activation');
        } finally { this.finishingActivationUnitId = null; }
        if(['ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??'')){unit.extraMoveRanges=[];unit.extraMovesGranted=0;}
        this.state.activeActivationUnitId = undefined;
    }
    finishRound(): void {
        this.transaction();
        if (this.state.activeActionUnitId || this.state.activeActivationUnitId) throw Error('cannot finish round during active unit');
        this.state.roundEnds++;
        this.finishingRound = true;
        try {
            // Terrain runs before status clocks. Each terrain checks the live occupant.
            executeTerrainRoundEndV11(this, this.state.terrains, this.pack.terrains || []);
            for (const unit of [...this.state.units].sort((a, b) => a.unitId.localeCompare(b.unitId))) {
                if (unit.hp > 0) this.tick(unit.unitId, 'round_end', this.state.roundEnds, 'round.end');
            }
        } finally { this.finishingRound = false; }
        this.state.terrains = advanceTerrainRoundDurationV11(this.state.terrains,
            this.state.roundEnds, {
                onDurationChanged: (terrain, remaining) => this.record('terrain.duration.changed', {
                    before: terrain.remainingRounds, after: remaining, reasonCode: terrain.terrainId }),
                onExpired: terrain => {
                    this.record('terrain.expired', { before: terrain.terrainId, after: null });
                    this.event('terrain.changed', { x: terrain.position.x, y: terrain.position.y,
                        beforeTerrainId: terrain.terrainId, afterTerrainId: null, reasonCode: 'expired' });
                },
            });
        this.state.round++;
        for (const unit of this.state.units) {
            if(['ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??'')){
                if(unit.reactivationCredits>0)this.record('activation.reactivation.expired',{unitId:unit.unitId,before:unit.reactivationCredits,after:0});
                unit.reactivationCredits=0;
            }
            for (const skillId of Object.keys(unit.skillCharges || {}).sort()) {
                const skill = this.pack.skills.find(s => s.id === skillId);
                if (!skill?.charges) continue;
                const charge = unit.skillCharges[skillId];
                if (charge.remaining < skill.charges.capacity && this.state.round >= charge.nextRechargeRound) {
                    const remaining = charge.remaining + 1;
                    unit.skillCharges[skillId] = { remaining,
                        nextRechargeRound: remaining === skill.charges.capacity ? 0 :
                            this.state.round + skill.charges.rechargeRounds };
                    this.record('skill.charge.changed', { unitId: unit.unitId, before: charge.remaining,
                        after: remaining, reasonCode: skillId });
                }
            }
            unit.reactionUsage = unit.reactionUsage.map(usage => ({
                ...usage, usedThisRound: 0, usedInRootAction: 0, usedForTriggerEvent: 0,
                rootActionId: undefined, triggerEventId: undefined,
                cooldownRemainingRounds: Math.max(0, (usage.cooldownReadyRound ?? 1) - this.state.round),
            }));
        }
    }
    /** E4: the clock scheduler owns ordering; mutation and event emission remain authoritative. */
    private tick(unitId: string, clock: 'holder_action_end' | 'holder_activation_end' | 'round_end',
        clockTick: number, triggerType: TriggerType): void {
        const unit = this.unit(unitId);
        advanceEffectClockV11(clock, clockTick, {
            isAlive: () => unit.hp > 0,
            listEffects: () => unit.effects,
            findEffect: instanceId => unit.effects.find(e => e.instanceId === instanceId),
            definition: effectId => this.effects.get(effectId)!,
            hasTrigger: effectId => this.triggerIndex.hasEffect(effectId, triggerType),
            triggerEffect: effect => this.triggerResolver.effect(effect.effectId, triggerType, {
                conditionsMet: conditions => evaluateBattleConditionsV11(this, conditions, unitId, 0),
                admit: trigger => this.canTriggerQuotaRH35(unitId,trigger.triggerQuota,effect.instanceId),
                execute: trigger => { const before=this.unit(unitId).hp; this.runTriggerQuotaRH35(unitId,trigger.triggerQuota,()=>{this.runTriggerSteps(trigger.steps, unitId, effect.source, triggerType,
                    trigger.applyElementRelationOnTick, trigger.stackScaling === 'linear' ? effect.stacks : 1,
                    this.effects.get(effect.effectId)?.category === 'debuff' &&
                        !!this.effects.get(effect.effectId)?.tags.includes('dot'), effect);return this.unit(unitId).hp>before;},effect.instanceId); },
                afterExecute: () => this.drain(),
                stillValid: () => unit.hp > 0 && unit.effects.some(e => e.instanceId === effect.instanceId),
            }),
            decrementEffect: effect => {
                if(effect.dotLayerTimers){
                    const next=effect.dotLayerTimers.map((t,i)=>({...t,value:effect.dotAttackSnapshots![i],remaining:t.remaining-(t.eligibleTick<=clockTick?1:0)})).filter(t=>t.remaining>0);
                    this.updateTimedDot(unit,effect,next,'expired');return;
                }
                const after = effect.remainingDuration! - 1;
                const index = unit.effects.findIndex(e => e.instanceId === effect.instanceId);
                unit.effects[index] = { ...effect, remainingDuration: after };
                this.record('effect.duration.changed', { unitId, effectInstanceId: effect.instanceId,
                    before: effect.remainingDuration, after });
                this.event('effect.duration.changed', {
                    targetUnitId: unitId, instanceId: effect.instanceId, remainingDuration: after,
                }, undefined, unitId);
                if (after === 0) this.removeEffect(effect.instanceId, 'expired');
            },
            listShields: () => unit.shields,
            findShield: instanceId => unit.shields.find(e => e.instanceId === instanceId),
            decrementShield: shield => {
                const after = shield.remainingDuration! - 1;
                unit.shields = unit.shields.filter(e => e.instanceId !== shield.instanceId);
                if (after > 0) unit.shields.push({ ...shield, remainingDuration: after });
                if (after === 0) this.shieldChange(unit, shield, shield.amount, 0);
                else this.record('shield.duration.changed', { unitId, shieldInstanceId: shield.instanceId,
                    before: shield.remainingDuration, after });
            },
            triggerSources: () => {
                for (const grant of this.sourcesFor(unit)) {
                    this.triggerResolver.source(grant.definition.id, triggerType, {
                ...(['ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.pack.ravenholdtProfile?.id??'')?{stillValid:()=>unit.hp>0&&this.sourcesFor(unit).some(g=>g.instanceId===grant.instanceId)}:{}),
                        conditionsMet: conditions => evaluateBattleConditionsV11(this, conditions, unitId, 0),
                admit: trigger => this.canTriggerQuotaRH35(unitId,trigger.triggerQuota),
                        execute: trigger => {const before=this.unit(unitId).hp;this.runTriggerQuotaRH35(unitId,trigger.triggerQuota,()=>{this.runTriggerSteps(trigger.steps, unitId, {
                            kind: 'equipment', contentId: grant.equipmentId,
                            casterUnitId: grant.ownerUnitId, sourceInstanceId: grant.instanceId,
                        }, triggerType, trigger.applyElementRelationOnTick);return this.unit(unitId).hp>before;});},
                        afterExecute: () => this.drain(),
                    });
                }
            },
            drain: () => this.drain(),
        });
    }

    snapshot(): BattleSnapshotV11 {
        if (this.tx || this.state.activeActionUnitId) throw Error('save only at committed action boundary');
        if (this.state.casts.some(cast => cast.status !== 'charging' && cast.status !== 'channeling')) {
            throw Error('cannot save during a resolving cast');
        }
        return copy({
            schemaVersion: 11, ruleset: 'unified-effects-v2', contentVersion: this.pack.contentVersion,
            contentHash: this.contentHash, scenarioId: this.scenarioId,
            ...(this.state.activeActivationUnitId ? { activeActivationUnitId: this.state.activeActivationUnitId } : {}),
            revision: this.state.revision, sequence: this.state.sequence,
            rngState: this.state.rngState, round: this.state.round, roundEnds: this.state.roundEnds,
            units: this.state.units, casts: this.state.casts, terrainEffects: this.state.terrains, changes: this.state.changes, events: this.state.events,
        } satisfies BattleSnapshotV11);
    }
    static restore(rawPack: unknown, snapshot: BattleSnapshotV11): AuthoritativeBattleV11 {
        const battle = new AuthoritativeBattleV11(rawPack, snapshot.scenarioId);
        validateBattleSnapshotV11(snapshot, battle.pack, battle.scenarioId);
        battle.state = {
            revision: snapshot.revision, sequence: snapshot.sequence, rngState: snapshot.rngState,
            round: snapshot.round, roundEnds: snapshot.roundEnds,
            ...(snapshot.activeActivationUnitId ? { activeActivationUnitId: snapshot.activeActivationUnitId } : {}),
            units: copy(snapshot.units).map(unit => ({ ...unit, movesUsed: unit.movesUsed ?? 0,
                skillUses: unit.skillUses ?? {}, skillCharges: unit.skillCharges ?? {} })) as MutableUnit[],
            terrains: [...copy(snapshot.terrainEffects ?? [])],
            casts: copy(snapshot.casts) as CastInstanceV11[],
            changes: [...copy(snapshot.changes)], events: [...copy(snapshot.events)],
        };
        for (const unit of battle.state.units) {
            if (unit.hp > battle.getStats(unit.unitId).maxHp) throw Error('snapshot HP exceeds effective maximum');
            if (unit.hp === 0 && (unit.effects.length > 0 || unit.shields.length > 0)) {
                throw Error('dead snapshot unit retains effects or shields');
            }
        }
        return battle;
    }
}
