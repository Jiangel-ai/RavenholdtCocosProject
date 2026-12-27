import type { UnitRuntimeV11, EffectInstanceV11, ShieldInstanceV11, ActionQuotaUsageRH35, CastInstanceV11, TerrainInstanceV11, BattleChangeV11, BattleEventV11, EffectSourceRefV11, BattleContentPackV11, CombatStatsV11, DamageRequestV11, ActionManagementRH35, StatusManagementRH35 } from './V11/Contracts';
import type { ActiveSourceGrantV11 } from './V11/StatResolver';
import type { DamageBreakdownV11 } from './V11/CombatMath';

export interface MutableUnit extends Omit<UnitRuntimeV11, 'effects' | 'shields' | 'resources' | 'reactionUsage' | 'activeCastId' | 'skillCooldownReadyRounds' | 'lastActivatedRound' | 'reactivationCredits' | 'position'> {
    storyPresence?: 'dormant'|'withdrawn';
    position: { x: number; y: number };
    hp: number;
    effects: EffectInstanceV11[];
    shields: ShieldInstanceV11[];
    resources: Record<string, number>;
    reactionUsage: UnitRuntimeV11['reactionUsage'];
    activeCastId?: string;
    skillCooldownReadyRounds: Record<string, number>;
    skillUses: Record<string, number>;
    skillCharges: Record<string, { remaining: number; nextRechargeRound: number }>;
    actionOpportunitiesUsed: number;
    movesUsed: number;
    movedTilesSinceAction?: number;
    actionQuotaUsage?: Record<string, ActionQuotaUsageRH35>;
    extraMoveRanges?: number[];
    extraAttackPending?: true;
    extraMovesGranted?: number;
    reactivationGrantRound?: number;
    lastActivatedRound: number;
    reactivationCredits: number;
    actionEnds: number;
    activationEnds: number;
}
export interface ReactionGrantV11 {
    readonly reactionId: string;
    readonly ownerUnitId: string;
    readonly grantInstanceId: string;
    readonly createdSequence: number;
}
export interface MutableState {
    revision: number;
    sequence: number;
    rngState: number;
    round: number;
    roundEnds: number;
    activeActionUnitId?: string;
    activeActivationUnitId?: string;
    units: MutableUnit[];
    casts: CastInstanceV11[];
    terrains: TerrainInstanceV11[];
    changes: BattleChangeV11[];
    events: BattleEventV11[];
}
export interface SourceGrant extends ActiveSourceGrantV11 {
    readonly ownerUnitId: string;
    readonly equipmentId: string;
}
export type TriggerType = 'holder.action_end' | 'holder.activation_end' | 'round.end'
    | 'unit.damaged' | 'effect.applied' | 'effect.removed';
export interface PendingTrigger {
    readonly eventId: string;
    readonly type: TriggerType;
    readonly holderId: string;
    readonly hpLost: number;
    readonly depth: number;
}
export interface TxContext {
    readonly actionId: string;
    readonly pending: PendingTrigger[];
    readonly startChanges: number;
    readonly startEvents: number;
    depth: number;
    parentEventId?: string;
    draining: boolean;
    strengthAwardedAOE: Set<string>;
    rootTriggerQuota: Map<string, number>;
}
export interface DamageCommitV11 {
    readonly breakdown: DamageBreakdownV11;
    readonly critical: boolean;
    readonly shieldAbsorbed: number;
    readonly hpLost: number;
    readonly targetHp: number;
    /** A landed hit can be completely prevented before even contacting shields. */
    readonly preventedBy?: 'special_damage_immunity';
    readonly evaded?: true;
}
export type EffectApplyResultV11 = 'added' | 'stacked' | 'refreshed' | 'replaced' | 'ignored' | 'immune';
export interface EffectApplicationV11 {
    readonly targetUnitId: string;
    readonly effectId: string;
    readonly source: EffectSourceRefV11;
    readonly durationOverride?: number;
    /** M2-3: finite immunity grant count; must be <= authored max and >= 1. */
    readonly hitChargesOverride?: number;
    /** Required for replace_stronger; no implicit "strength" inference. */
    readonly strength?: number;
}
export interface ShieldApplicationV11 {
    readonly targetUnitId: string;
    readonly amount: number;
    readonly source: EffectSourceRefV11;
    readonly lifetime: 'current_step' | 'effect_duration';
    readonly stepScopeId?: string;
    readonly duration?: { readonly clock: 'holder_action_end' | 'round_end'; readonly value: number };
}
export interface DamageCommitOptionsV11 {
    /** Test/debug override; production calls use the deterministic seeded RNG. */
    readonly critical?: boolean;
    readonly sourceEffectInstanceId?: string;
    readonly origin?: 'active' | 'reaction' | 'passive' | 'dot' | 'environment';
}


/** Effects can mutate only through authority methods, within a transaction. */
export interface CombatEffectPortV11 {
 readonly pack: BattleContentPackV11;
 getUnit(unitId:string): UnitRuntimeV11;
 getUnits(): readonly UnitRuntimeV11[];
 getTerrains(): readonly TerrainInstanceV11[];
 getStats(unitId:string): CombatStatsV11;
 passiveParameter?(unitId:string,parameter:"enemyDisplacement"|"selfDisplacement"|"enemyDebuffRounds"):number;
 damage(request:DamageRequestV11,options?:DamageCommitOptionsV11):DamageCommitV11;
 heal(targetUnitId:string,amount:number):number;
 applyEffect(request:EffectApplicationV11):EffectApplyResultV11;
 manageAction(casterId:string,targetId:string,op:ActionManagementRH35):boolean;
 manageStatus(casterId:string,selectedId:string,options:StatusManagementRH35):string[];
 cleanse(targetUnitId:string,options:{readonly category?:'buff'|'debuff'|'neutral'|'any';readonly tagsAny?:readonly string[];readonly maxCount:number}):string[];
 addShield(request:ShieldApplicationV11):string;
 interruptCastByUnit(unitId:string,interruptTags?:readonly string[]):boolean;
 grantReactivation(unitId:string,reasonCode:string,credits?:number):void;
 flushTriggers():void;
}
