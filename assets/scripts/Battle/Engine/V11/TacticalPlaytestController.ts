import {collectStoryEvents,newStoryState,storyOutcome} from './StoryBattleRules';
import type {StoryRuleState,Observation,StoryAction} from './StoryBattleRules';
import {isBattlefieldUnitPresentV11} from './BattlefieldUnitPresence';
import { ActionSchedulerV11 } from './ActionScheduler';
import { AlternatingTurnControllerRH } from './AlternatingTurnController';
import type { FirstPickerPolicyRH, AlternatingTurnSaveRH } from './AlternatingTurnController';
import type { CastTargetInputV11, ScheduledActionV11, ActionCommandV11 } from './ActionScheduler';
import { AuthoritativeBattleV11 } from './AuthoritativeBattle';
import { MovementSchedulerV11 } from './MovementScheduler';
import type { ScheduledMovementV11 } from './MovementScheduler';
import { DeploymentSessionV11 } from './DeploymentSession';
import type { DeploymentSaveV11 } from './DeploymentSession';
import type { BattleContentPackV11, BattleEventV11, BattleSnapshotV11, SkillDefinitionV11, UnitRuntimeV11, TerrainInstanceV11 } from './Contracts';
import { parseBattleContentPackV11 } from './ContentValidator';
import { contentFingerprintV11 } from './SnapshotCodec';
import {reachableTilesV11} from './GridPathfinder';
import type { GridTileV11, ReachableTileV11 } from './GridPathfinder';
import { CARDINAL_DIRECTIONS_V11 } from './SkillArea';
import { potentialReactionsV11 } from './ReactionCandidatePreview';
import type { PotentialReactionV11 } from './ReactionCandidatePreview';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const same = (a: GridTileV11, b: GridTileV11): boolean => a.x === b.x && a.y === b.y;
export type TacticalPhaseV11 = 'deployment' | 'player' | 'enemy' | 'finished';
export type HeroStatusV11 = 'ready' | 'acting' | 'standby';
export type TacticalActionKindV11 = 'cast' | 'move' | 'wait' | 'continue' | 'interact';
export interface TacticalDraftV11 {
    readonly revision: number;
    readonly serial: number;
    readonly heroId: string;
    readonly kind: TacticalActionKindV11;
    readonly skillId?: string;
    readonly objectId?: string;
    readonly interactionActionId?: string;
    readonly target?: CastTargetInputV11;
    readonly destination?: GridTileV11;
    readonly movement: ScheduledMovementV11 | null;
    readonly action: ScheduledActionV11 | null;
    readonly valid: boolean;
    readonly description: string;
    readonly forecast?: {
        readonly hp: readonly { readonly unitId: string; readonly before: number; readonly after: number }[];
        readonly shields: readonly { readonly unitId: string; readonly before: number; readonly after: number }[];
        readonly resources: readonly { readonly unitId: string; readonly resourceId: string;
            readonly before: number; readonly after: number }[];
        /** DEV9 previews execute the full chain; legacy forecasts remain participant-only. */
        readonly fullReactionChain?: true;
        readonly reactionIds: readonly string[];
        /** All potentially eligible third-party and self reactions, independent of execution. */
        readonly candidates: readonly PotentialReactionV11[];
        readonly duel?: {
            /** Counts direct damage step events in the detached authoritative forecast. */
            readonly attackSegments: number;
            readonly counterSegments: number;
            readonly attacker: { readonly unitId: string; readonly hpBefore: number; readonly hpAfter: number;
                readonly shieldBefore: number; readonly shieldAfter: number;
                readonly effectsBefore: readonly string[]; readonly effectsAfter: readonly string[] };
            readonly defender: { readonly unitId: string; readonly hpBefore: number; readonly hpAfter: number;
                readonly shieldBefore: number; readonly shieldAfter: number;
                readonly effectsBefore: readonly string[]; readonly effectsAfter: readonly string[] };
        };
        readonly effects: readonly { readonly unitId: string; readonly before: readonly string[];
            readonly after: readonly string[] }[];
        readonly terrain: readonly { readonly x: number; readonly y: number;
            readonly before: TerrainInstanceV11 | null; readonly after: TerrainInstanceV11 | null }[];
    };
}
export interface TacticalSaveV11 {
    readonly version: 2 | 3;
    readonly turnMode?: 'alternating' | 'faction';
    readonly alternatingTurn?: AlternatingTurnSaveRH;
    readonly scenarioId: string;
    readonly playerTeamId: string;
    readonly baseContentHash: string;
    readonly deployment: DeploymentSaveV11;
    readonly phase: TacticalPhaseV11;
    readonly battle: BattleSnapshotV11 | null;
    readonly statuses: Readonly<Record<string, HeroStatusV11>>;
    readonly activeHeroId: string | null;
    readonly serial: number;
    readonly outcome: 'victory' | 'defeat' | 'draw' | null;
    readonly log: readonly string[];
    readonly interactedIds: readonly string[];
    readonly storyState?:StoryRuleState;
    readonly accountStoryAttempt?:number;
}

/** Stage-7 host: free choice before commitment, single locked hero until standby.
 * UI drafts never mutate battle; only explicit confirmation begins an activation.
 * The old stage-6 host and its save format are intentionally unchanged. */
export class TacticalPlaytestControllerV11 {
    readonly basePack: BattleContentPackV11;
    readonly deployment: DeploymentSessionV11;
    readonly scenarioId: string;
    readonly playerTeamId: string;
    battle: AuthoritativeBattleV11 | null = null;
    private scheduler: ActionSchedulerV11 | null = null;
    private movement: MovementSchedulerV11 | null = null;
    private phase: TacticalPhaseV11 = 'deployment';
    private statuses: Record<string, HeroStatusV11> = {};
    private activeHeroId: string | null = null;
    private serial = 0;
    private outcome: TacticalSaveV11['outcome'] = null;
    private log: string[] = [];
    private interactedIds: string[] = [];
    private readonly maxRounds = 40;
    private storyState:StoryRuleState|null=null;
    private accountStoryAttempt?:number;
    getStoryAttempt():number|undefined{return this.accountStoryAttempt;}
    assignStoryAttempt(id:number):void{if(!this.storyRules||this.accountStoryAttempt!==undefined||!Number.isSafeInteger(id)||id<1)throw Error("INVALID_STORY_ATTEMPT");this.accountStoryAttempt=id;}
    private get storyRules(){return this.deployment.scenario.storyRules;}
    private turnUnits(){return this.battle!.getUnits().filter(u=>!this.storyRules?.nonCombatantIds.includes(u.unitId));}
    peekStoryPresentation(){return this.storyRules?.events.find(e=>e.id===this.storyState?.queue[0])??null;}
    private hasPendingModal():boolean{return !!this.storyState?.queue.some(id=>this.storyRules?.events.some(e=>e.id===id&&e.mode!=='bubble'));}
    acknowledgeStoryPresentation(id:string):void{if(this.storyState?.queue[0]!==id)throw Error('STORY_QUEUE_MISMATCH');this.storyState.queue.shift();if(!this.hasPendingModal()&&!this.activeHeroId&&!this.outcome&&this.alternatingTurn)this.pumpAlternatingTurn();}
    getAccountHeroInstanceId(unitId:string):string|null{return this.deployment.scenario.deployment?.reserve.find(u=>u.instanceId===unitId)?.accountHeroInstanceId??null;}
    hasStoryRules():boolean{return !!this.storyRules;}
    getStoryFailureReason():string|null{if(this.outcome!=='defeat'||!this.storyRules||!this.battle)return null;const o=this.storyObservation(),r=this.storyRules;const defeated=r.defeat.find(c=>c.kind==='unitDefeated'&&this.getUnit(c.unitId)?.hp===0&&!this.getUnit(c.unitId)?.storyPresence);if(defeated?.kind==='unitDefeated')return this.getName(defeated.unitId)+' 已阵亡，任务失败。';if(o.round>r.maxRounds)return '超过 '+r.maxRounds+' 回合限制，任务失败。';return '未满足生存或其他战斗目标，任务失败。';}
    getStoryObjectiveSummary():{maxRounds:number;escaped:number;required:number}|null{
        if(!this.storyRules)return null;const ids=this.storyRules.victory.flatMap(c=>c.kind==='unitWithdrawn'?[c.unitId]:[]);
        return {maxRounds:this.storyRules.maxRounds,required:ids.length,escaped:ids.filter(id=>this.getUnit(id)?.storyPresence==='withdrawn').length};
    }
    private readonly turnMode: 'legacy' | 'alternating' | 'faction';
    private readonly firstPickerPolicy: FirstPickerPolicyRH;
    private alternatingTurn: AlternatingTurnControllerRH | null = null;

    constructor(raw: unknown, scenarioId: string, playerTeamId = 'blue', saved?: TacticalSaveV11,
        options: { readonly turnMode?: 'legacy' | 'alternating' | 'faction'; readonly firstPickerPolicy?: FirstPickerPolicyRH } = {}) {
        this.basePack = parseBattleContentPackV11(raw);
        const profile = this.basePack.ravenholdtProfile;
        const authored = this.basePack.scenarios.find(s => s.id === scenarioId)?.turnMode;
        const requiredMode = authored ?? profile?.turnMode;
        const requiredPicker = authored ? 'scenario_config' : profile?.firstPickerPolicy;
        if (requiredMode && options.turnMode && options.turnMode !== requiredMode)
            throw Error('Ravenholdt rules profile or scenario cannot use conflicting turns');
        if (requiredPicker && options.firstPickerPolicy && options.firstPickerPolicy !== requiredPicker)
            throw Error('Ravenholdt first-picker policy must match content profile or scenario');
        this.turnMode = saved?.turnMode || options.turnMode || requiredMode || 'legacy';
        this.firstPickerPolicy = saved?.alternatingTurn?.policy || options.firstPickerPolicy ||
            requiredPicker || 'fixed_player';
        if ((requiredMode && this.turnMode !== requiredMode) || (requiredPicker && this.firstPickerPolicy !== requiredPicker))
            throw Error('Ravenholdt turn configuration differs from content profile or scenario');
        this.scenarioId = scenarioId; this.playerTeamId = playerTeamId;
        this.deployment = new DeploymentSessionV11(this.basePack, scenarioId, playerTeamId, saved?.deployment);
        if(this.storyRules)this.storyState=newStoryState();
        if (saved) this.restoreSave(saved);
    }
    getPhase(): TacticalPhaseV11 { return this.phase; }
    getTurnMode(): 'legacy' | 'alternating' | 'faction' { return this.turnMode; }
    getExpectedPickerTeamId(): string | null {
        return this.turnMode !== 'legacy' ? this.alternatingTurn?.getExpectedTeamId() || null
            : (this.phase === 'player' ? this.playerTeamId : null);
    }
    getOutcome(): TacticalSaveV11['outcome'] { return this.outcome; }
    getActiveHeroId(): string | null { return this.activeHeroId; }
    getStatus(unitId: string): HeroStatusV11 | undefined { return this.statuses[unitId]; }
    getLog(): readonly string[] { return [...this.log]; }
    getInteractables(): readonly { readonly id: string; readonly name: string; readonly attachedUnitId?: string; readonly position: GridTileV11;
        readonly completed: boolean; readonly actions: readonly { readonly id: string; readonly name: string;
            readonly description: string; readonly range: number; readonly once: boolean; readonly completed: boolean }[] }[] {
        return (this.deployment.scenario.interactables || []).map(o => ({ ...clone(o),
            position: o.attachedUnitId ? clone(this.getUnit(o.attachedUnitId)?.position || o.position) : clone(o.position),
            actions: o.actions.map(a => ({ ...clone(a), completed: a.once &&
                this.interactedIds.includes(o.id + ':' + a.id) })),
            completed: o.actions.every(a => a.once && this.interactedIds.includes(o.id + ':' + a.id)) }));
    }
    private interaction(objectId?: string, actionId?: string): NonNullable<
        NonNullable<BattleContentPackV11['scenarios'][number]['interactables']>[number]['actions']>[number] | null {
        return this.deployment.scenario.interactables?.find(o => o.id === objectId)
            ?.actions.find(a => a.id === actionId) || null;
    }
    findInteractionPosition(unitId: string, objectId: string, actionId: string,
        preferred?: GridTileV11): GridTileV11 | null {
        const actor = this.getUnit(unitId), object = this.getInteractables().find(o => o.id === objectId);
        const action = this.interaction(objectId, actionId);
        const attached = this.deployment.scenario.interactables?.find(o => o.id === objectId)?.attachedUnitId;
        if (!actor || !object || !action || !this.canControl(unitId) ||
            (attached && (!this.getUnit(attached) || this.getUnit(attached)!.hp <= 0))) return null;
        const inRange = (tile: GridTileV11): boolean => {
            const d = Math.abs(tile.x - object.position.x) + Math.abs(tile.y - object.position.y);
            return d >= 1 && d <= action.range;
        };
        if (preferred && (same(preferred, actor.position) || this.getReachableTiles(unitId)
            .some(t => same(t.destination, preferred))) && inRange(preferred)) return clone(preferred);
        if (inRange(actor.position)) return clone(actor.position);
        const choices = this.getReachableTiles(unitId).filter(t => inRange(t.destination)).sort((a, b) =>
            a.distance - b.distance || a.destination.y - b.destination.y || a.destination.x - b.destination.x);
        return choices.length ? clone(choices[0].destination) : null;
    }

    getName(unitId: string): string {
        const deployed = this.deployment.list().find(h => h.instanceId === unitId);
        const templateId = deployed?.templateId || this.battle?.getUnits().find(u => u.unitId === unitId)?.templateId ||
            this.deployment.scenario.units.find(u => u.instanceId === unitId)?.templateId;
        const normalized = templateId?.split('__loadout__')[0];
        const level=this.storyRules?.unitLevels?.[unitId];
        const name=(this.basePack.units.find(u => u.id === normalized)?.name || unitId)+(level?' Lv.'+level:'');
        return this.storyRules?.fixedUnitIds.includes(unitId)&&this.deployment.scenario.units.some(u=>u.instanceId===unitId&&u.teamId===this.playerTeamId)&&!this.storyRules.nonCombatantIds.includes(unitId)?name+'（剧情）':name;
    }
    getUnit(unitId: string): UnitRuntimeV11 | undefined { return this.battle?.getUnits().find(u => u.unitId === unitId); }
    getSkills(unitId: string): readonly SkillDefinitionV11[] {
        if (!this.battle) return [];
        const unit = this.getUnit(unitId);
        const template = this.battle.pack.units.find(t => t.id === unit?.templateId);
        return this.battle.pack.skills.filter(skill => template?.skillIds.includes(skill.id) && (!unit?.extraAttackPending||skill.id===template.basicAttackSkillId) &&
            (!this.battle?.pack.ravenholdtProfile || template.skillSlotCapacity === undefined ||
                (skill.id === template.basicAttackSkillId ||
                 (unit?.equippedSkillIds ?? template.equippedSkillIds ?? []).includes(skill.id)) && !skill.passive)).map(skill=>({...skill,targeting:{...skill.targeting,maxRange:this.battle!.effectiveSkillRange(unitId,skill)}}));
    }
    getBasicAttackId(unitId: string): string | null {
        const unit = this.getUnit(unitId);
        const template = this.battle?.pack.units.find(t => t.id === unit?.templateId);
        return template?.basicAttackSkillId && template.skillIds.includes(template.basicAttackSkillId)
            ? template.basicAttackSkillId : null;
    }
    getStatuses(): Readonly<Record<string, HeroStatusV11>> { return { ...this.statuses }; }
    private isFreshActivation(unitId: string): boolean {
        const unit = this.getUnit(unitId);
        return !!unit && this.statuses[unitId] === 'ready' && !this.activeHeroId && !!this.battle &&
            (unit.lastActivatedRound !== this.battle.getRound() || (unit.reactivationCredits ?? 0) > 0);
    }
    getRemainingActions(unitId: string): number {
        if (!this.battle) return 0;
        return this.isFreshActivation(unitId) ? this.battle.getStats(unitId).actionCount
            : this.battle.getActionOpportunitiesLeft(unitId);
    }
    getRemainingMoves(unitId: string): number {
        if (!this.battle) return 0;
        return this.isFreshActivation(unitId) ? this.battle.getStats(unitId).moveCount
            : this.battle.getMovementCommandsLeft(unitId);
    }
    /** Unrestricted view-only movement envelope for enemies and standby heroes. */
    getInspectionReachableTiles(unitId: string): readonly ReachableTileV11[] {
        const unit = this.getUnit(unitId);
        return unit && unit.hp > 0 && this.movement ? this.movement.reachable(unitId) : [];
    }
    getReachableTiles(unitId: string): readonly ReachableTileV11[] {
        if (!this.canControl(unitId) || !this.movement || this.battle!.getActiveCast(unitId) ||
            this.getRemainingMoves(unitId) <= 0 || !this.battle!.checkPermission(unitId, ['move.voluntary']).allowed) return [];
        return this.movement.reachable(unitId);
    }
    canControl(unitId: string): boolean {
        const unit = this.getUnit(unitId);
        return this.phase === 'player' && !this.hasPendingModal() && !this.storyRules?.nonCombatantIds.includes(unitId) && !!unit && unit.hp > 0 && unit.teamId === this.playerTeamId &&
            this.statuses[unitId] !== 'standby' && (!this.activeHeroId || this.activeHeroId === unitId) &&
            (this.turnMode === 'legacy' || !!this.alternatingTurn?.canChoose(unitId, this.turnUnits()));
    }
    startBattle(): void {
        if (this.phase !== 'deployment') throw Error('battle_already_started');
        this.battle = new AuthoritativeBattleV11(this.deployment.buildBattlePack(), this.scenarioId);
        this.scheduler = new ActionSchedulerV11(this.battle);
        this.movement = new MovementSchedulerV11(this.battle);
        this.statuses = {};
        if (this.turnMode !== 'legacy') {
            const opponents = [...new Set(this.battle.getUnits().filter(u => u.teamId !== this.playerTeamId).map(u => u.teamId))];
            if (opponents.length !== 1) throw Error('alternating mode currently requires exactly two teams');
            for (const unit of this.battle.getUnits()) this.statuses[unit.unitId] = unit.hp > 0&&!this.storyRules?.nonCombatantIds.includes(unit.unitId) ? 'ready' : 'standby';
            this.alternatingTurn = new AlternatingTurnControllerRH(this.playerTeamId, opponents[0], this.firstPickerPolicy,
                this.battle.getRound(), undefined, this.deployment.scenario.firstPicker, this.turnMode === 'faction');
            this.phase = 'player'; this.push(this.turnMode === 'faction' ? '战斗开始：阵营回合制' : '战斗开始：双方交替选择英雄');
            this.updateOutcome();
            this.pumpAlternatingTurn();
        } else {
            for (const unit of this.battle.getUnits()) if (unit.teamId === this.playerTeamId) this.statuses[unit.unitId] = unit.hp>0&&!this.storyRules?.nonCombatantIds.includes(unit.unitId)?'ready':'standby';
            this.phase = 'player'; this.push('战斗开始：自由选择一名英雄');this.updateOutcome();
        }
    }
    private id(type: string, offset: number): string { return 'v11.tactical.' + type + '.' + (this.serial + offset); }
    private consume(type: string): string { this.serial++; return this.id(type, 0); }
    private ensureBattle(): AuthoritativeBattleV11 {
        if (!this.battle || !this.scheduler || !this.movement) throw Error('battle_not_started');
        return this.battle;
    }
    /** Deterministic nearest legal firing position, respecting a manually chosen temporary tile.
     * Tie-break: fewest steps, then y, then x. No movement is committed here. */
    findAttackPosition(unitId: string, skillId: string, targetId: string,
        preferred?: GridTileV11): GridTileV11 | null {
        const battle = this.ensureBattle(), actor = this.getUnit(unitId), target = this.getUnit(targetId);
        const skill = battle.pack.skills.find(s => s.id === skillId);
        if (!actor || !target || target.hp <= 0 || !skill || !this.getSkills(unitId).some(s => s.id === skillId)) return null;
        const team = actor.teamId === target.teamId;
        if (skill.targeting.mode !== 'unit' ||
            (skill.targeting.team === 'enemy' && team) || (skill.targeting.team === 'ally' && (!team || actor.unitId === targetId)) ||
            (skill.targeting.team === 'friendly' && !team) ||
            (skill.targeting.team === 'self' && actor.unitId !== targetId)) return null;
        const inRange = (tile: GridTileV11): boolean => {
            const d = Math.abs(tile.x - target.position.x) + Math.abs(tile.y - target.position.y);
            return d >= skill.targeting.minRange && d <= battle.effectiveSkillRange(unitId,skill);
        };
        if (preferred && (same(preferred, actor.position) || this.getReachableTiles(unitId).some(t => same(t.destination, preferred))) &&
            inRange(preferred)) return clone(preferred);
        if (inRange(actor.position)) return clone(actor.position);
        const candidates = this.getReachableTiles(unitId).filter(t => inRange(t.destination)).sort((a, b) =>
            a.distance - b.distance || a.destination.y - b.destination.y || a.destination.x - b.destination.x);
        return candidates.length ? clone(candidates[0].destination) : null;
    }
    /** Preview is detached and includes activation + tile-entry reactions + skill resolution. */
    plan(unitId: string, kind: TacticalActionKindV11, options: {
        readonly destination?: GridTileV11; readonly skillId?: string; readonly target?: CastTargetInputV11;
        readonly autoApproach?: boolean; readonly objectId?: string; readonly interactionActionId?: string;
    } = {}): TacticalDraftV11 {
        const battle = this.ensureBattle();
        const revision = battle.snapshot().revision;
        const reject = (message: string): TacticalDraftV11 => ({ revision, serial: this.serial, heroId: unitId,
            kind, ...clone(options), movement: null, action: null, valid: false, description: message });
        if (!this.canControl(unitId)) return reject('英雄不可操作或其他英雄正在行动');
        if (kind === 'cast' && (!options.skillId || !this.getSkills(unitId).some(s => s.id === options.skillId))) {
            return reject('未装备该技能');
        }
        let destination = options.destination;
        if (kind === 'cast' && options.autoApproach && options.target?.kind === 'unit') {
            const best = this.findAttackPosition(unitId, options.skillId!, options.target.unitId, destination);
            if (!best) return reject('射程内无合法攻击位置');
            destination = best;
        }
        if (kind === 'interact') {
            const action = this.interaction(options.objectId, options.interactionActionId);
            if (!action) return reject('未知交互操作');
            const attached = this.deployment.scenario.interactables?.find(o => o.id === options.objectId)?.attachedUnitId;
            if (attached && (!this.getUnit(attached) || this.getUnit(attached)!.hp <= 0)) return reject('交互单位已失效');
            if (action.once && this.interactedIds.includes(options.objectId + ':' + options.interactionActionId))
                return reject('交互已完成');
            if (options.autoApproach) {
                const best = this.findInteractionPosition(unitId, options.objectId!, options.interactionActionId!, destination);
                if (!best) return reject('交互距离不可达');
                destination = best;
            }
            if (!destination) destination = clone(battle.getUnit(unitId).position);
            const object = this.getInteractables().find(o => o.id === options.objectId)!;
            const d = Math.abs(destination.x - object.position.x) + Math.abs(destination.y - object.position.y);
            if (d < 1 || d > action.range) return reject('交互距离不合法');
        }
        if (kind === 'move' && !destination) return reject('缺少移动目的地');
        const detached = AuthoritativeBattleV11.restore(battle.pack, battle.snapshot());
        // A unit-locked duel predicts only the two participants and intrinsic counterplay.
        // Other eligible reactions are shown separately, without predicting their outcome.
        const isDuel = kind === 'cast' && options.target?.kind === 'unit';
        const fullReactionChain = battle.pack.ravenholdtProfile?.id === 'ravenholdt-v35-dev9';
        const actions = new ActionSchedulerV11(detached, isDuel && !fullReactionChain ? 'duel' : 'all');
        const moves = new MovementSchedulerV11(detached);

        let offset = 1;
        try {
            if (!this.activeHeroId) actions.beginActivation(unitId, this.id('activation', offset++));
            let movement: ScheduledMovementV11 | null = null;
            if (destination && !same(destination, detached.getUnit(unitId).position)) {
                movement = moves.perform({ kind: 'move', actionId: this.id('move', offset++), unitId, destination });
                if (movement.result.status === 'rejected') return reject('移动不可执行：' + movement.result.reasonCode);
            }
            const beforeAction = detached.snapshot();
            let action: ScheduledActionV11 | null = null;
            if (kind !== 'move' && (!movement || movement.result.status === 'completed') && detached.getUnit(unitId).hp > 0) {
                const command: ActionCommandV11 = kind === 'cast' ? { kind: 'cast', actionId: this.id('action', offset++),
                    unitId, skillId: options.skillId!, ...(options.target ? { target: options.target } : {}) }
                    : { kind: kind === 'interact' ? 'wait' : kind, actionId: this.id('action', offset++), unitId };
                action = actions.perform(command);
                if (action.result.status === 'rejected') return reject('行动不可执行：' + action.result.reasonCode);
            }
            const damage = [...(movement?.transaction?.emittedEvents || []), ...(action?.transaction?.emittedEvents || [])]
                .filter(e => e.type === 'damage.applied')
                .reduce((n, e) => n + (e.type === 'damage.applied' ? e.payload.hpLost : 0), 0);
            const reactions = [...(movement?.transaction?.emittedEvents || []), ...(action?.transaction?.emittedEvents || [])]
                .filter(e => e.type === 'reaction.executed').length;
            const oldUnits = battle.getUnits(), newUnits = detached.getUnits();
            const shieldTotal = (u: UnitRuntimeV11): number => u.shields.reduce((n, shield) => n + shield.amount, 0);
            const hp = newUnits.flatMap(after => {
                const before = oldUnits.find(u => u.unitId === after.unitId)!;
                return before.hp === after.hp ? [] : [{ unitId: after.unitId, before: before.hp, after: after.hp }];
            });
            const shields = newUnits.flatMap(after => {
                const before = oldUnits.find(u => u.unitId === after.unitId)!;
                return shieldTotal(before) === shieldTotal(after) ? [] : [{ unitId: after.unitId,
                    before: shieldTotal(before), after: shieldTotal(after) }];
            });
            const resources = newUnits.flatMap(after => {
                const before = oldUnits.find(u => u.unitId === after.unitId)!;
                return Object.keys(after.resources).filter(id => before.resources[id] !== after.resources[id])
                    .map(id => ({ unitId: after.unitId, resourceId: id,
                        before: before.resources[id] || 0, after: after.resources[id] || 0 }));
            });
            const reactionIds = [...(movement?.transaction?.emittedEvents || []),
                ...(action?.transaction?.emittedEvents || [])]
                .filter(e => e.type === 'reaction.executed')
                .map(e => e.type === 'reaction.executed' ? e.payload.reactionId : '');
            const oldTerrain = battle.getTerrains(), newTerrain = detached.getTerrains();
            const tileKeys = new Set([...oldTerrain, ...newTerrain].map(t => t.position.x + ',' + t.position.y));
            const terrain = [...tileKeys].sort((a, b) => {
                const [ax, ay] = a.split(',').map(Number), [bx, by] = b.split(',').map(Number);
                return ay - by || ax - bx;
            }).flatMap(key => {
                const before = oldTerrain.find(t => t.position.x + ',' + t.position.y === key) || null;
                const after = newTerrain.find(t => t.position.x + ',' + t.position.y === key) || null;
                if (JSON.stringify(before) === JSON.stringify(after)) return [];
                const [x, y] = key.split(',').map(Number);
                return [{ x, y, before, after }];
            });
            const effects = newUnits.flatMap(after => {
                const before = oldUnits.find(u => u.unitId === after.unitId)!;
                const serialize = (u: UnitRuntimeV11): readonly string[] => u.effects
                    .map(e => e.effectId + '×' + e.stacks + ':' + e.remainingDuration + (fullReactionChain && e.charges!==undefined ? ':次数'+e.charges : '')).sort();
                const a = serialize(before), b = serialize(after);
                return JSON.stringify(a) === JSON.stringify(b) ? [] : [{ unitId: after.unitId, before: a, after: b }];
            });
            const targetId = options.target?.kind === 'unit' ? options.target.unitId : null;
            const targetHpChange = targetId ? hp.find(row => row.unitId === targetId) : undefined;
            const targetShieldChange = targetId ? shields.find(row => row.unitId === targetId) : undefined;
            const candidates = isDuel && targetId && !fullReactionChain ? potentialReactionsV11(
                AuthoritativeBattleV11.restore(battle.pack, beforeAction), unitId, targetId,
                targetHpChange ? Math.max(0, targetHpChange.before - targetHpChange.after) : 0,
                options.skillId, targetShieldChange ? Math.max(0,
                    targetShieldChange.before - targetShieldChange.after) : 0, !!movement) : [];
            const duel = isDuel ? (() => {
                const attackerId = unitId;
                const defenderId = (options.target as { kind: 'unit'; unitId: string }).unitId;
                const participant = (id: string) => {
                    const before = oldUnits.find(u => u.unitId === id)!;
                    const after = newUnits.find(u => u.unitId === id)!;
                    return { unitId: id, hpBefore: before.hp, hpAfter: after.hp,
                        shieldBefore: shieldTotal(before), shieldAfter: shieldTotal(after),
                        effectsBefore: before.effects.map(e => e.effectId),
                        effectsAfter: after.effects.map(e => e.effectId) };
                };
                const hits = action?.transaction?.emittedEvents.filter(e => e.type === 'damage.applied') || [];
                const attackSegments = hits.filter(e => e.type === 'damage.applied' &&
                    e.payload.sourceUnitId === attackerId && e.payload.targetUnitId === defenderId &&
                    (e.payload.origin === 'active' || !e.payload.origin)).length;
                const counterSegments = hits.filter(e => e.type === 'damage.applied' &&
                    e.payload.sourceUnitId === defenderId && e.payload.targetUnitId === attackerId &&
                    e.payload.origin === 'reaction').length;
                return { attacker: participant(attackerId), defender: participant(defenderId),
                    attackSegments, counterSegments };
            })() : undefined;
            const forecast = { hp, shields, resources, reactionIds, candidates, terrain, effects,
                ...(fullReactionChain ? { fullReactionChain: true as const } : {}),
                ...(duel ? { duel } : {}) };
            const interact = kind === 'interact' ? this.interaction(options.objectId, options.interactionActionId) : null;
            const description = (movement ? '移动 ' + movement.traversed.length + ' 格；' : '') +
                (action ? '行动 ' + action.result.status : kind === 'move' ? '等待确认移动' : '移动中断，行动取消') +
                '；HP伤害 ' + damage + '；反应 ' + reactions +
                (terrain.length ? '；地形变化 ' + terrain.length + ' 格' : '') +
                (hp.length ? '；HP ' + hp.map(row => this.getName(row.unitId) + ' ' + row.before + '→' + row.after).join('、') : '') +
                (shields.length ? '；护盾 ' + shields.map(row => this.getName(row.unitId) + ' ' + row.before + '→' + row.after).join('、') : '') +
                (resources.length ? '；消耗 ' + resources.map(row => this.getName(row.unitId) + ' ' + row.resourceId +
                    ' ' + row.before + '→' + row.after).join('、') : '') +
                (interact ? '；交互结果：' + interact.description : '');
            return { revision, serial: this.serial, heroId: unitId, kind, skillId: options.skillId,
                objectId: options.objectId, interactionActionId: options.interactionActionId,
                target: options.target ? clone(options.target) : undefined,
                destination: destination ? clone(destination) : undefined, movement, action, valid: true, description, forecast };
        } catch (error) { return reject('预测失败：' + String(error)); }
    }
    commit(draft: TacticalDraftV11): boolean {
        const battle = this.ensureBattle();
        if (!draft.valid || !this.canControl(draft.heroId) || draft.revision !== battle.snapshot().revision ||
            draft.serial !== this.serial) return false;
        // Revalidate the exact draft against the latest authoritative state.
        const fresh = this.plan(draft.heroId, draft.kind, { destination: draft.destination,
            skillId: draft.skillId, target: draft.target, objectId: draft.objectId,
            interactionActionId: draft.interactionActionId });
        if (!fresh.valid || JSON.stringify(fresh.movement) !== JSON.stringify(draft.movement) ||
            JSON.stringify(fresh.action) !== JSON.stringify(draft.action)) return false;
        if (!this.activeHeroId) {
            this.record(this.scheduler!.beginActivation(draft.heroId, this.consume('activation')).emittedEvents);
            this.activeHeroId = draft.heroId;
            this.statuses[draft.heroId] = 'acting';
        }
        let stopped = false;
        if (draft.destination && !same(draft.destination, battle.getUnit(draft.heroId).position)) {
            const move = this.movement!.perform({ kind: 'move', actionId: this.consume('move'),
                unitId: draft.heroId, destination: draft.destination });
            if (move.result.status === 'rejected') throw Error('validated movement rejected unexpectedly');
            this.record(move.transaction?.emittedEvents || []);
            stopped = move.result.status !== 'completed';
        }
        if (draft.kind !== 'move' && !stopped && battle.getUnit(draft.heroId).hp > 0) {
            const command: ActionCommandV11 = draft.kind === 'cast'
                ? { kind: 'cast', actionId: this.consume('action'), unitId: draft.heroId,
                    skillId: draft.skillId!, ...(draft.target ? { target: draft.target } : {}) }
                : { kind: draft.kind === 'interact' ? 'wait' : draft.kind,
                    actionId: this.consume('action'), unitId: draft.heroId };
            const result = this.scheduler!.perform(command);
            if (result.result.status === 'rejected') this.push('移动已提交，后续行动取消：' + result.result.reasonCode);
            this.record(result.transaction?.emittedEvents || []);
            if (draft.kind === 'interact' && result.result.status === 'completed') {
                const key = draft.objectId + ':' + draft.interactionActionId;
                if (!this.interactedIds.includes(key)) this.interactedIds.push(key);
                const action = this.interaction(draft.objectId, draft.interactionActionId)!;
                this.push('交互：' + action.name + ' · ' + action.description);
            }
        }
        this.updateOutcome();
        if (this.outcome || battle.getUnit(draft.heroId).hp <= 0 ||
            (this.getRemainingActions(draft.heroId) === 0 && this.getRemainingMoves(draft.heroId) === 0)) {
            this.standbyActive();
        }
        return true;
    }
    /** Finishes the locked hero. Ready heroes may choose to stand by without any action. */
    endHero(unitId: string): boolean {
        if (!this.canControl(unitId)) return false;
        if (!this.activeHeroId) {
            this.record(this.scheduler!.beginActivation(unitId, this.consume('activation')).emittedEvents);
            this.activeHeroId = unitId; this.statuses[unitId] = 'acting';
        }
        this.standbyActive();
        return true;
    }
    private standbyActive(): void {
        if (!this.activeHeroId) return;
        const id = this.activeHeroId;
        this.record(this.scheduler!.finishActivation(id, this.consume('activation_end')).emittedEvents);
        this.statuses[id] = 'standby'; this.activeHeroId = null;
        const escape=this.storyRules?.escapeOnEnd?.[id], u=this.battle!.getUnit(id);
        if(escape&&u.hp>0&&this.storyRules!.regions[escape].some(p=>same(p,u.position))){
            this.battle!.execute(this.consume('story_withdraw'),core=>core.storyWithdraw(id));this.push('剧情撤离：'+this.getName(id));
        }
        this.updateOutcome();
        if (this.alternatingTurn) {
            this.alternatingTurn.completeActor(id, this.turnUnits());
            if (!this.outcome) this.pumpAlternatingTurn();
        } else if (!this.outcome && (this.turnUnits().filter(u => u.teamId === this.playerTeamId && u.hp > 0)
            .every(u => this.statuses[u.unitId] === 'standby'))) this.runEnemyPhase();
    }
    /** Explicit trusted event bridge: grants a new activation credit AND wakes standby.
     * Merely changing the UI label never permits reactivation. */
    reactivateFromEvent(unitId: string, reasonCode: string): void {
        const battle = this.ensureBattle(), unit = battle.getUnit(unitId);
        if (this.phase !== 'player' || unit.teamId !== this.playerTeamId || unit.hp <= 0 ||
            this.statuses[unitId] !== 'standby') throw Error('cannot_reactivate');
        const tx = battle.execute(this.consume('reactivation'), core => core.grantReactivation(unitId, reasonCode));
        this.record(tx.transaction.emittedEvents);
        this.statuses[unitId] = 'ready';
        if(!['ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(battle.pack.ravenholdtProfile?.id??'')||this.alternatingTurn?.isCompleted(unitId))
            this.alternatingTurn?.restoreReady(unitId, battle.getUnits());
    }
    /** Enemy AI: tile skills are considered only if the detached authoritative preview
     * has a positive tactical impact. Stable y/x/direction ties; no heuristic damage formula. */
    private chooseEnemyTileCast(unitId: string, skill: SkillDefinitionV11): ActionCommandV11 | null {
        const battle = this.ensureBattle(), scenario = battle.getScenario();
        if (scenario.width * scenario.height > 256) return null;
        const actor = battle.getUnit(unitId);
        const directions = !skill.area||skill.area.shape === 'diamond' ? [undefined] : CARDINAL_DIRECTIONS_V11;
        let best: ActionCommandV11 | null = null, bestScore = 0;
        const units = battle.getUnits();
        for (let y = 0; y < scenario.height; y++) for (let x = 0; x < scenario.width; x++) {
            const distance = Math.abs(actor.position.x - x) + Math.abs(actor.position.y - y);
            if (distance < skill.targeting.minRange || distance > battle.effectiveSkillRange(unitId,skill)) continue;
            for (const direction of directions) {
                const candidate: ActionCommandV11 = { kind: 'cast', actionId: this.id('enemy_action', 1),
                    unitId, skillId: skill.id, target: { kind: 'tile', x, y,
                        ...(direction ? { direction } : {}) } };
                let preview: ReturnType<ActionSchedulerV11['preview']>;
                try { preview = this.scheduler!.preview(candidate); }
                catch { continue; } // Invalid candidate cannot abort the entire enemy phase.
                if (preview.result.status === 'rejected' || !preview.transaction) continue;
                let score = 0;
                for (const event of preview.transaction.emittedEvents) {
                    if (event.type === 'damage.applied') {
                        const victim = units.find(u => u.unitId === event.payload.targetUnitId);
                        if (victim) score += (victim.teamId !== actor.teamId ? 10 : -10) * event.payload.hpLost;
                    } else if (event.type === 'terrain.changed' && event.payload.afterTerrainId) {
                        const terrain = battle.pack.terrains?.find(t => t.id === event.payload.afterTerrainId);
                        const occupant = units.find(u => u.hp > 0 && u.position.x === event.payload.x &&
                            u.position.y === event.payload.y);
                        if (terrain && occupant && terrain.moveRangePenalty > 0) {
                            const hostile = occupant.teamId !== actor.teamId;
                            const affected = terrain.affects === 'all' || (terrain.affects === 'enemy' && hostile) ||
                                (terrain.affects === 'ally' && !hostile);
                            if (affected) score += hostile ? 5 : -5;
                        }
                    }
                }
                if (score > bestScore) { bestScore = score; best = candidate; }
            }
        }
        return best;
    }
    /** Exactly one enemy actor gets one activation in alternating mode. */
    private performEnemyActivation(enemyId: string): void {
        const battle = this.ensureBattle();
        const enemy = battle.getUnit(enemyId);
        const policy=this.storyRules?.enemyAI?.[enemyId];
        const origin=this.deployment.scenario.units.find(u=>u.instanceId===enemyId)?.position??enemy.position;
        const dist=(a:GridTileV11,b:GridTileV11)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
        const eligible=()=>{
            const at=battle.getUnit(enemyId).position;
            const foes=battle.getUnits().filter(u=>u.teamId!==enemy.teamId&&u.hp>0&&!u.storyPresence&&!this.storyRules?.nonCombatantIds.includes(u.unitId));
            const filtered=policy?.kind==='guard'||policy?.kind==='area'?foes.filter(u=>dist(u.position,origin)<=policy.alertRange|| (policy.kind==='guard'&&dist(u.position,at)<=policy.alertRange&&dist(u.position,origin)<=policy.alertRange+policy.chaseRange)):foes;
            return filtered.sort((a,b)=>dist(a.position,at)-dist(b.position,at)||a.unitId.localeCompare(b.unitId));
        };

            if (this.outcome) return;
            if (battle.getUnit(enemy.unitId).hp <= 0) return;
            this.record(this.scheduler!.beginActivation(enemy.unitId, this.consume('enemy_activation')).emittedEvents);
            for (let guard = 0; guard < 32 && !this.outcome && battle.getUnit(enemy.unitId).hp > 0 &&
                battle.getActionOpportunitiesLeft(enemy.unitId) > 0; guard++) {
                const cast = battle.getActiveCast(enemy.unitId);
                let command: ActionCommandV11 | null = cast ? { kind: 'continue',
                    actionId: this.id('enemy_action', 1), unitId: enemy.unitId } : null;
                if (!command) for (const skill of this.getSkills(enemy.unitId)) {
                    if (skill.targeting.mode === 'tile') {
                        if(policy)continue; // explicit policies currently support unit/self skills only
                        command = this.chooseEnemyTileCast(enemy.unitId, skill);
                        if (command) break;
                        continue;
                    }
                    const targets = skill.targeting.mode === 'self' ? [undefined]
                        : skill.targeting.mode === 'unit' ? (policy ? (skill.targeting.team==='enemy'?eligible().slice(0,policy.kind==='pursuit'?1:undefined):battle.getUnits().filter(u=>u.hp>0&&u.teamId===enemy.teamId)) : battle.getUnits().filter(u => u.hp > 0).sort((a, b) => a.unitId.localeCompare(b.unitId)))
                            .map(u => ({ kind: 'unit' as const, unitId: u.unitId })) : [];
                    for (const target of targets) {
                        const candidate: ActionCommandV11 = { kind: 'cast', actionId: this.id('enemy_action', 1),
                            unitId: enemy.unitId, skillId: skill.id, ...(target ? { target } : {}) };
                        if (this.scheduler!.preview(candidate).result.status !== 'rejected') { command = candidate; break; }
                    }
                    if (command) break;
                }
                if (!command && policy?.kind!=='fixed' && battle.getMovementCommandsLeft(enemy.unitId) > 0 &&
                    battle.checkPermission(enemy.unitId, ['move.voluntary']).allowed) {
                    const foes = policy?eligible():battle.getUnits().filter(u => u.teamId !== enemy.teamId && u.hp > 0);
                    const current = battle.getUnit(enemy.unitId);
                    let distance=(p:GridTileV11)=>Math.min(...foes.map(u=>dist(u.position,p)));
                    let allowed=(p:GridTileV11)=>true;
                    if(policy){
                        const returning=!foes.length&&(policy.kind==='guard'||policy.kind==='area');
                        const goals=returning?[origin]:foes.slice(0,1).map(u=>u.position);
                        const scenario=battle.getScenario();
                        const blockers=(scenario.interactables||[]).filter(o=>!o.attachedUnitId).map(o=>o.position);
                        const distances=new Map<string,number>();const key=(p:GridTileV11)=>p.x+','+p.y;
                        for(const goal of goals){distances.set(key(goal),0);for(const t of reachableTilesV11(scenario,goal,blockers,scenario.width*scenario.height)){const k=key(t.destination);distances.set(k,Math.min(distances.get(k)??Infinity,t.distance));}}
                        distance=p=>distances.get(key(p))??Infinity;
                        if(policy.kind==='guard'||policy.kind==='area'){const range=policy.chaseRange;allowed=p=>dist(p,origin)<=range;}
                    }
                    const options = this.movement!.reachable(enemy.unitId).filter(t => allowed(t.destination)&&t.path.every(allowed)&&
                        distance(t.destination) < distance(current.position)).sort((a, b) =>
                        distance(a.destination) - distance(b.destination) || a.distance - b.distance ||
                        a.destination.y - b.destination.y || a.destination.x - b.destination.x);
                    if (options.length) {
                        const move = this.movement!.perform({ kind: 'move', actionId: this.consume('enemy_move'),
                            unitId: enemy.unitId, destination: options[0].destination });
                        this.record(move.transaction?.emittedEvents || []);
                        if (move.result.status !== 'rejected') { this.updateOutcome(); continue; }
                    }
                }
                if (!command) command = { kind: battle.checkPermission(enemy.unitId, ['action.wait']).allowed
                    ? 'wait' : 'auto_skip', actionId: this.id('enemy_action', 1), unitId: enemy.unitId };
                this.consume('enemy_action');
                const action = this.scheduler!.perform(command);
                this.record(action.transaction?.emittedEvents || []);
                if (action.result.status === 'rejected') break;
                this.updateOutcome();
            }
            this.record(this.scheduler!.finishActivation(enemy.unitId, this.consume('enemy_activation_end')).emittedEvents);
            this.updateOutcome();
            }
    /** M1: resolve only the next entitled side; no hidden enemy-wide phase. */
    private pumpAlternatingTurn(): void {
        const turn = this.alternatingTurn;
        if (!turn || !this.battle || this.outcome) return;
        const battle = this.battle;
        for (let guard = 0; guard < 128 && !this.outcome; guard++) {
            if(this.hasPendingModal()){this.phase='player';return;}
            if(['ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(battle.pack.ravenholdtProfile?.id??'')){
                for(const u of [...battle.getUnits()].sort((a,b)=>a.unitId.localeCompare(b.unitId))){
                    if(u.hp>0&&u.lastActivatedRound===battle.getRound()&&(u.reactivationCredits??0)>0&&turn.isCompleted(u.unitId)){
                        turn.restoreReady(u.unitId,this.turnUnits());this.statuses[u.unitId]='ready';
                    }
                }
            }
            const expected = turn.skipEmptySide(this.turnUnits());
            if (expected === null) {
                this.record(this.scheduler!.finishRound(this.consume('round_end')).emittedEvents);
                this.updateOutcome();
                for (const unit of battle.getUnits()) this.statuses[unit.unitId] = unit.hp > 0&&!this.storyRules?.nonCombatantIds.includes(unit.unitId) ? 'ready' : 'standby';
                // Advance even on terminal story outcomes so the picker save matches the battle round.
                turn.beginNextRound(battle.getRound(), this.turnUnits());
                if (this.outcome) return;
                this.push(this.turnMode === 'faction' ? '新回合：按阵营行动' : '新回合：双方交替行动');
                continue;
            }
            if (expected === this.playerTeamId) { this.phase = 'player'; return; }
            this.phase = 'enemy';
            const enemyId = turn.readyUnits(expected, this.turnUnits())[0];
            if (!enemyId) throw Error('alternating enemy picker empty unexpectedly');
            this.performEnemyActivation(enemyId);
            this.statuses[enemyId] = 'standby';
            turn.completeActor(enemyId, this.turnUnits());
            this.updateOutcome();
            if (this.outcome) return;
        }
        if (!this.outcome) throw Error('alternating turn safety limit exceeded');
    }
    private runEnemyPhase(): void {
        const battle = this.ensureBattle(); this.phase = 'enemy';
        const enemies = battle.getUnits().filter(u => u.teamId !== this.playerTeamId && u.hp > 0)
            .sort((a, b) => a.unitId.localeCompare(b.unitId));
        for (const enemy of enemies) {
            if (this.outcome) break;
            this.performEnemyActivation(enemy.unitId);
        }
        if (!this.outcome) {
            this.record(this.scheduler!.finishRound(this.consume('round_end')).emittedEvents);
            this.updateOutcome();
        }
        if (!this.outcome) {
            this.statuses = {};
            for (const unit of battle.getUnits()) if (unit.teamId === this.playerTeamId)
                this.statuses[unit.unitId] = unit.hp > 0&&!this.storyRules?.nonCombatantIds.includes(unit.unitId) ? 'ready' : 'standby';
            this.phase = 'player'; this.push('新回合：自由选择英雄');
        }
    }
    private updateOutcome(): void {
        const units = this.battle?.getUnits() || [];
        if (!units.length) return;
        if(this.storyRules&&this.storyState){this.processStoryRules();return;}
        const player = units.some(u => u.teamId === this.playerTeamId && u.hp > 0);
        const enemy = units.some(u => u.teamId !== this.playerTeamId && u.hp > 0);
        this.outcome = !player && !enemy ? 'draw' : !player ? 'defeat' : !enemy ? 'victory'
            : this.battle!.getRound() > this.maxRounds ? 'draw' : null;
        if (this.outcome) this.phase = 'finished';
    }
    private storyObservation():Observation {
        const b=this.battle!,snap=b.snapshot();return {round:snap.round,roundEnds:snap.roundEnds,units:snap.units,events:snap.events,
            interactions:this.interactedIds,playerTeamId:this.playerTeamId,maxHp:id=>b.getStats(id).maxHp};
    }
    private processStoryRules(depth=0):void {
        if(depth>=128)throw Error('STORY_EVENT_CHAIN_LIMIT');
        const r=this.storyRules!,s=this.storyState!,b=this.battle!;
        if(this.outcome)return;
        const o=this.storyObservation();
        for(const e of collectStoryEvents(r,s,o)){
            const token=e.id+':'+s.counts[e.id];
            for(const a of e.actions||[])s.pending.push({action:a,round:o.round,token});
            if(e.presentationId)s.deferred.push({eventId:e.id,token});
        }
        s.pending=s.pending.filter(({action:a,round,token})=>{
            if(a.kind==='withdraw'){
                const u=b.getUnit(a.unitId);if(u.hp<=0)return false;if(b.getActiveActivationUnitId()===a.unitId)return true;
                b.execute(this.consume('story_withdraw'),core=>core.storyWithdraw(a.unitId));this.statuses[a.unitId]='standby';this.push('剧情撤离：'+this.getName(a.unitId));return false;
            }
            const u=b.getUnit(a.unitId);if(u.storyPresence!=='dormant')return false;
            const origin=r.spawnPoints[a.spawnId],scenario=this.deployment.scenario;
            const free=(p:{x:number;y:number})=>!scenario.blocked.some(q=>same(p,q))&&!scenario.interactables?.some(q=>!q.attachedUnitId&&same(p,q.position))&&!b.getUnits().some(v=>isBattlefieldUnitPresentV11(b.pack,b.scenarioId,v)&&same(p,v.position));
            let pos=free(origin)?origin:null;
            if(!pos&&a.policy==='nearest'){
                const candidates=[];for(let y=0;y<scenario.height;y++)for(let x=0;x<scenario.width;x++){
                    const distance=Math.abs(x-origin.x)+Math.abs(y-origin.y);if(distance<=(a.radius??2)&&free({x,y}))candidates.push({x,y,distance});}
                candidates.sort((a,b)=>a.distance-b.distance||a.y-b.y||a.x-b.x);pos=candidates.length?{x:candidates[0].x,y:candidates[0].y}:null;
            }
            if(pos){b.execute(this.consume('story_spawn'),core=>core.storySpawn(a.unitId,pos!));this.statuses[a.unitId]='ready';this.push('剧情增援：'+this.getName(a.unitId));return false;}
            if(a.policy==='wait'&&o.round-round<a.maxWaitRounds)return true;
            this.push('剧情增援取消：'+a.unitId);s.deferred=s.deferred.filter(d=>d.token!==token);return false;
        });
        s.deferred=s.deferred.filter(d=>{if(s.pending.some(p=>p.token===d.token))return true;s.queue.push(d.eventId);return false;});
        if(b.snapshot().events.some(e=>e.sequence>s.cursor)){this.processStoryRules(depth+1);return;}
        this.outcome=storyOutcome(r,s,this.storyObservation());if(this.outcome){this.phase='finished';for(const e of collectStoryEvents(r,s,{...this.storyObservation(),outcome:this.outcome}))if(e.presentationId)s.queue.push(e.id);}
    }
    private push(line: string): void { this.log.push(line); if (this.log.length > 100) this.log.shift(); }
    private record(events: readonly BattleEventV11[]): void {
        for (const event of events) {
            if (event.type === 'unit.reactivation.granted' && this.statuses[event.payload.unitId] === 'standby') {
                if(this.battle && ['ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(this.battle.pack.ravenholdtProfile?.id??'')){
                    const u=this.battle.getUnit(event.payload.unitId);
                    if(u.hp>0&&(u.reactivationCredits??0)>0){
                        if(this.alternatingTurn?.isCompleted(u.unitId))this.alternatingTurn.restoreReady(u.unitId,this.turnUnits());
                        this.statuses[u.unitId]='ready';
                    }
                }else this.statuses[event.payload.unitId] = 'ready';
            }
            if (event.type === 'damage.applied') this.push(
                (this.basePack.ravenholdtProfile && event.payload.origin === 'dot'
                    ? '持续伤害' : this.getName(event.payload.sourceUnitId)) + ' → ' +
                this.getName(event.payload.targetUnitId) + ' HP-' + event.payload.hpLost);
            else if (event.type === 'reaction.executed') this.push('反应：' + event.payload.reactionId);
            else if(event.type==='unit.displaced') this.push(this.getName(event.payload.unitId)+' 位移至 '+event.payload.to.x+','+event.payload.to.y);
            else if (event.type === 'unit.enter.tile') this.push(this.getName(event.payload.unitId) + ' 移动至 ' +
                event.payload.to.x + ',' + event.payload.to.y);
            else if (event.type === 'unit.died') this.push(this.getName(event.payload.targetUnitId) + ' 战败');
            else if (event.type === 'unit.reactivation.granted') this.push('重新行动：' + this.getName(event.payload.unitId));
        }
    }
    save(): TacticalSaveV11 {
        return clone({ version: this.turnMode !== 'legacy' ? 3 : 2,
            ...(this.turnMode !== 'legacy' ? { turnMode: this.turnMode } : {}),
            ...(this.alternatingTurn ? { alternatingTurn: this.alternatingTurn.save() } : {}),
            scenarioId: this.scenarioId, playerTeamId: this.playerTeamId,
            baseContentHash: contentFingerprintV11(this.basePack), deployment: this.deployment.save(),
            phase: this.phase, battle: this.battle?.snapshot() || null, statuses: this.statuses,
            activeHeroId: this.activeHeroId, serial: this.serial, outcome: this.outcome,
            log: this.log, interactedIds: this.interactedIds, ...(this.accountStoryAttempt!==undefined?{accountStoryAttempt:this.accountStoryAttempt}:{}), ...(this.storyState?{storyState:this.storyState}:{}) });
    }
    static restore(raw: unknown, saved: TacticalSaveV11): TacticalPlaytestControllerV11 {
        return new TacticalPlaytestControllerV11(raw, saved.scenarioId, saved.playerTeamId, saved);
    }
    private restoreSave(saved: TacticalSaveV11): void {
        if ((saved.version !== 2 && saved.version !== 3) ||
            (saved.version === 3) !== (this.turnMode !== 'legacy') || saved.scenarioId !== this.scenarioId || saved.playerTeamId !== this.playerTeamId ||
            saved.baseContentHash !== contentFingerprintV11(this.basePack) ||
            !['deployment', 'player', 'enemy', 'finished'].includes(saved.phase) ||
            !Number.isSafeInteger(saved.serial) || saved.serial < 0 ||
            !Array.isArray(saved.log) || saved.log.some(s => typeof s !== 'string') ||
            !Array.isArray(saved.interactedIds) || new Set(saved.interactedIds).size !== saved.interactedIds.length ||
            saved.interactedIds.some(key => typeof key !== 'string' || !this.deployment.scenario.interactables?.some(o =>
                o.actions.some(a => o.id + ':' + a.id === key)))) throw Error('invalid tactical save');
        if(saved.accountStoryAttempt!==undefined)this.assignStoryAttempt(saved.accountStoryAttempt);
        this.interactedIds = [...saved.interactedIds];
        if(this.storyRules){
            const r=this.storyRules,s=saved.storyState;
            if(!s||!Number.isSafeInteger(s.cursor)||s.cursor<0||s.cursor>(saved.battle?.sequence??0)||!s.counts||!Array.isArray(s.queue)||!Array.isArray(s.pending)||!Array.isArray(s.latched)||!Array.isArray(s.reached)||!Array.isArray(s.deferred)||
              Object.entries(s.counts).some(([id,n])=>!r.events.some(e=>e.id===id&&Number.isSafeInteger(n)&&n>=0&&n<=(e.maxTriggers??1)))||
              s.queue.some(id=>!r.events.some(e=>e.id===id&&e.presentationId))||s.latched.some(id=>!r.events.some(e=>e.id===id))||
              s.pending.some(p=>!Number.isSafeInteger(p.round)||p.round<1||p.round>(saved.battle?.round??0)||!r.events.some(e=>e.actions?.some(a=>JSON.stringify(a)===JSON.stringify(p.action))))||
              s.deferred.some(d=>!r.events.some(e=>e.id===d.eventId&&e.presentationId)||typeof d.token!=='string')||s.reached.some(i=>!/^\d+$/.test(i)||Number(i)>=r.victory.length+r.defeat.length))throw Error('invalid story save');
            this.storyState=clone(s);
        }else if(saved.storyState)throw Error('unexpected story save');
        if (saved.phase === 'deployment') {
            if (saved.battle || saved.activeHeroId || Object.keys(saved.statuses).length) throw Error('invalid deployment save phase');
            this.phase = 'deployment'; this.serial = saved.serial; this.log = [...saved.log]; return;
        }
        if (!saved.battle || saved.phase === 'enemy') throw Error('cannot restore incomplete enemy phase');
        const runtime = this.deployment.buildBattlePack();
        this.battle = AuthoritativeBattleV11.restore(runtime, saved.battle);
        this.scheduler = new ActionSchedulerV11(this.battle);
        this.movement = new MovementSchedulerV11(this.battle);
        const allies = this.turnMode !== 'legacy' ? this.battle.getUnits()
            : this.battle.getUnits().filter(u => u.teamId === this.playerTeamId);
        if (Object.keys(saved.statuses).length !== allies.length || allies.some(u =>
            !['ready', 'acting', 'standby'].includes(saved.statuses[u.unitId]))) throw Error('invalid hero statuses');
        const acting = allies.filter(u => saved.statuses[u.unitId] === 'acting');
        if (acting.length > 1 || (acting[0]?.unitId || null) !== saved.activeHeroId ||
            (this.battle.getActiveActivationUnitId() || null) !== saved.activeHeroId) throw Error('tactical activation/save mismatch');
        if (saved.phase === 'finished' !== !!saved.outcome) throw Error('invalid outcome phase');
        this.phase = saved.phase; this.statuses = { ...saved.statuses };
        this.activeHeroId = saved.activeHeroId; this.serial = saved.serial;
        this.outcome = saved.outcome; this.log = [...saved.log].slice(-100);
        if (this.turnMode !== 'legacy') {
            const enemies = [...new Set(this.battle.getUnits().filter(u => u.teamId !== this.playerTeamId).map(u => u.teamId))];
            if (enemies.length !== 1 || !saved.alternatingTurn) throw Error('missing alternating turn save');
            this.alternatingTurn = new AlternatingTurnControllerRH(this.playerTeamId, enemies[0],
                this.firstPickerPolicy, this.battle.getRound(), saved.alternatingTurn,
                this.deployment.scenario.firstPicker, this.turnMode === 'faction');
            if (saved.phase !== 'finished' && this.alternatingTurn.getExpectedTeamId() !== this.playerTeamId&&!this.hasPendingModal()) {
                throw Error('cannot restore mid enemy alternating action');
            }
            const completed = new Set(saved.alternatingTurn.completedUnitIds);
            if (this.battle.getUnits().some(u =>
                (this.statuses[u.unitId] === 'standby' && u.hp > 0 && !this.storyRules?.nonCombatantIds.includes(u.unitId) && !completed.has(u.unitId)) ||
                (this.statuses[u.unitId] === 'ready' && completed.has(u.unitId)))) {
                throw Error('alternating statuses disagree with completed turns');
            }
        }
    }
}
