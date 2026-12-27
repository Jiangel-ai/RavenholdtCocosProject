/**
 * v11 authored protocol and future runtime snapshot shapes.
 * No Cocos dependency and no implicit conversion from the v10 protocol.
 */
export const DAMAGE_CHANNELS = ['physical', 'holy', 'fire', 'blood', 'abyss', 'bone'] as const;
export const ELEMENT_IDS = ['holy', 'fire', 'blood', 'abyss', 'bone'] as const;
export type DamageChannelV11 = typeof DAMAGE_CHANNELS[number];
export type ElementIdV11 = typeof ELEMENT_IDS[number];
export type AttackStatV11 = 'atk' | 'matk';
export type DefenseStatV11 = 'def' | 'mdef';
export type EffectCategoryV11 = 'buff' | 'debuff' | 'neutral';

export interface CombatStatsV11 {
    readonly maxHp: number;
    readonly atk: number;
    readonly def: number;
    readonly matk: number;
    readonly mdef: number;
    readonly critBp: number;
    readonly resistances: Readonly<Record<DamageChannelV11, number>>;
    readonly moveRange: number;
    readonly actionCount: number;
    readonly moveCount: number;
}

export interface CombatRulesV11 {
    readonly damage: {
        readonly advantageBp: number;
        readonly disadvantageBp: number;
        readonly critMultiplierBp: number;
        readonly resistanceMinBp: number;
        readonly resistanceMaxBp: number;
        readonly rounding: 'floor_each_stage' | 'floor_final';
        /** Opt-in M1 rule; absence preserves the original V11 calculation and replay. */
        readonly damageSequence?: 'legacy_defense_first' | 'ravenholdt_element_first' | 'ravenholdt_v35_defense_before_skill';
        /** Formal Ravenholdt requires 1; legacy content may omit this field. */
        readonly minDamage?: 0 | 1;
    };
    readonly control: { readonly maxResistanceBp: number };
    readonly reaction: {
        readonly maxEventDepth: number;
        readonly maxEventsPerRoot: number;
        readonly maxReactionsPerRoot: number;
    };
}

export type DamageClassRH35 = 'attack' | 'direct' | 'dot' | 'terrain';
export interface DamageSpecificationV11 {
    /** Required by the opt-in RH35 development profile. */
    readonly damageClass?: DamageClassRH35;
    readonly channel: DamageChannelV11;
    /** Orthogonal to element: physical attacks can carry fire, for example. M1 opt-in. */
    readonly attackKind?: 'physical' | 'magic' | 'fixed';
    /** Effective attack element, independent of damage kind and legacy channel. */
    readonly attackElement?: ElementIdV11 | null;
    /** DEV9 opt-in active damage: use caster effective element, including null. */
    readonly attackElementMode?: 'CASTER_EFFECTIVE';
    readonly scaling: {
        readonly flat: number;
        readonly stat: AttackStatV11 | null;
        readonly coefficientBp: number;
    };
    readonly defense: {
        readonly stat: DefenseStatV11 | null;
        readonly coefficientBp: number;
    };
    readonly flags: {
        readonly canCrit: boolean;
        readonly applyElementRelation: boolean;
        readonly ignoreDefense: boolean;
        readonly ignoreResistance: boolean;
        readonly ignoreShield: boolean;
    };
    readonly tags?: readonly string[];
}

export interface DamageRequestV11 extends DamageSpecificationV11 {
    readonly sourceUnitId: string;
    readonly targetUnitId: string;
    readonly skillId?: string;
    readonly stepId?: string;
}

export type ActionCapabilityV11 =
    | 'move.voluntary' | 'move.forced'
    | 'attack.weapon' | 'attack.unarmed'
    | 'skill.spell' | 'skill.martial' | 'item.use'
    | 'reaction.counterattack' | 'reaction.guard' | 'reaction.intercept'
    | 'reaction.overwatch' | 'reaction.counterspell' | 'reaction.assist' | 'reaction.reflect' | 'action.wait';

export type ConditionV11 =
    | { readonly kind: 'unit.element'; readonly identity: 'base' | 'effective'; readonly element: ElementIdV11 }
    | { readonly kind: 'target.has_effect_tag'; readonly tag: string }
    | { readonly kind: 'damage.hp_lost'; readonly minAmount: number }
    | { readonly kind: 'step.result'; readonly stepId: string; readonly test: 'collision'|'completed'|'killed' };

export interface EffectImmunityRuleV11 {
    readonly kind: 'effect.immunity';
    /** Provided selectors are AND-ed; entries inside each list are OR-ed except tagsAll. */
    readonly match: {
        readonly effectIds?: readonly string[];
        readonly tagsAny?: readonly string[];
        readonly tagsAll?: readonly string[];
    };
    readonly onGain: 'block_new' | 'cleanse_existing';
}

export interface EffectModifierV11 {
    readonly propertyId: string;
    readonly operation: 'add_flat' | 'add_percent_bp' | 'override' | 'forbid';
    readonly value: number;
}

export interface EffectTriggerV11 {
    readonly triggerQuota?: TriggerQuotaRH35;
    readonly eventType:
        | 'holder.action_end' | 'holder.activation_end' | 'round.end'
        | 'unit.damaged' | 'effect.applied' | 'effect.removed';
    readonly conditions: readonly ConditionV11[];
    /** DOT/HOT clock triggers do not repeat elemental advantage unless explicitly enabled. */
    readonly applyElementRelationOnTick?: boolean;
    /** Default none; linear scales damage/healing/shield magnitude by merged stack count. */
    readonly stackScaling?: 'none' | 'linear';
    /** Trigger steps use on_release to mean immediately on this event. */
    readonly steps: readonly SkillStepV11[];
}

/** DEV4 candidate-only rules. They never grant a reaction or bypass hard permissions. */
export type ReactionPolicyKindRH35 = 'COUNTER' | 'PREEMPT' | 'GUARD' | 'ASSIST';
export interface ReactionPolicyRH35 {
    readonly kind: ReactionPolicyKindRH35;
    readonly scope: 'SELF' | 'ENEMY' | 'ALLY';
    readonly decision: 'ALLOW' | 'DENY' | 'IGNORE_DENY' | 'CANCEL_IGNORE';
}
export interface EffectDefinitionV11 {
    readonly reactionPolicies?: readonly ReactionPolicyRH35[];
    readonly kind: 'unit_effect';
    readonly id: string;
    readonly category: EffectCategoryV11;
    readonly tags: readonly string[];
    readonly dispel: {
        readonly dispellable: boolean;
        readonly tags: readonly string[];
    };
    readonly cleansePriority: number;
    readonly stacking: {
        readonly mode: 'unique_refresh' | 'add_stacks' | 'independent' | 'replace_stronger';
        readonly scope: 'global' | 'per_caster' | 'per_source';
        readonly maxStacks: number;
        readonly refresh: 'reset' | 'keep_longer' | 'none';
    };
    readonly duration: {
        readonly clock: 'holder_action_end' | 'holder_activation_end' | 'round_end' | 'permanent';
        readonly value: number | null;
        readonly startPolicy: 'next_eligible';
    };
    readonly modifiers: readonly EffectModifierV11[];
    readonly triggers: readonly EffectTriggerV11[];
    readonly elementOverride?: { readonly element: ElementIdV11; readonly priority: number };
    readonly control?: {
        readonly kind: 'stun' | 'silence' | 'root' | 'disarm' | 'taunt' | 'fear';
        readonly resistancePropertyId: string;
        readonly restrictions: readonly {
            readonly kind: 'action.restrict';
            readonly deny: readonly ActionCapabilityV11[];
            readonly reasonCode: string;
        }[];
    };
    readonly immunities?: readonly EffectImmunityRuleV11[];
    /** RH: blocks a *landed* damaging hit before shield/HP. Finite charges consume 1 per hit. */
    readonly damageImmunity?: { readonly hitCharges: number | null };
    /** RH35 development only: explicit independent instances; no implicit refresh policy. */
    readonly countedProtection?: { readonly kind: 'evasion' | 'hit_shield'; readonly charges: number;
        readonly eligibleDamageClasses: readonly DamageClassRH35[]; readonly mergePolicy: 'independent' };
    /** RH: subtract only from equipment-sourced attack bonus, never from naked ATK. */
    readonly weaponAttackPenalty?: number;
    /** DEV3 explicit source-free attack snapshot DOT, aggregate once per tick. */
    readonly dotSnapshot?: { readonly policy: 'KEEP_FIRST'|'REPLACE_LATEST'|'PER_LAYER'; readonly coefficientBp: number; readonly atCap: 'keep_existing'|'replace_oldest';
        /** DEV56: bounded formula; current holder max HP and voluntary tile entries since previous action. */
        readonly dynamic?: { readonly holderMaxHpBp: number; readonly movePenaltyBp: number; readonly tickMode: 'aggregate'|'per_layer'; readonly layerDuration?: 'independent' } };
    /** DEV56 explicit opt-in; only finite globally scoped simple statuses. */
    readonly statusManipulation?: { readonly operations: readonly StatusOperationRH35[]; readonly maxDuration: number };

    /** Reactions granted by a live effect instance have independent counters. */
    readonly grantReactionIds?: readonly string[];
}

/** Cardinal directions use the same coordinate system as the tactical grid (y grows down). */
export type AreaDirectionV11 = 'north' | 'east' | 'south' | 'west';
export type SkillAreaV11 =
    | { readonly shape: 'diamond'; readonly radius: number }
    | { readonly shape: 'line' | 'cone'; readonly length: number };
export interface TerrainDefinitionV11 {
    readonly id: string;
    readonly name: string;
    readonly description: string;
    readonly durationRounds: number;
    /** Only one terrain effect per tile; same-id reapplication uses this policy. */
    readonly reapply: 'refresh' | 'keep_longer' | 'replace';
    /** Affects the source team's enemies, allies, or everyone (including source). */
    readonly affects: 'enemy' | 'ally' | 'all';
    readonly moveRangePenalty: number;
    /** Optional ordinary v11 unit effects; no UI-only control/damage simulation. */
    readonly onEnterEffectId?: string;
    /** Optional immediate tile-entry damage, resolved through the normal damage pipeline. */
    readonly onEnterDamage?: { readonly channel: DamageChannelV11; readonly flat: number };
    readonly onRoundEndEffectId?: string;
    readonly onActionEndEffectId?: string;
    readonly onActivationEndEffectId?: string;
    readonly onActionEndDamage?: { readonly channel: DamageChannelV11; readonly flat: number };
    readonly onActivationEndDamage?: { readonly channel: DamageChannelV11; readonly flat: number };
}
export interface TerrainInstanceV11 {
    readonly instanceId: string;
    readonly terrainId: string;
    readonly position: { readonly x: number; readonly y: number };
    readonly sourceUnitId: string | null;
    readonly sourceTeamId: string | null;
    readonly createdSequence: number;
    readonly remainingRounds: number;
    readonly eligibleFromRoundTick: number;
}
export type StepTargetV11 = 'self' | 'selected' | 'area' | 'query';
/** DEV81: step-local read-only battlefield selector. No random or implicit defaults. */
export interface TargetQueryRH35 {
    readonly distanceMetric?: 'MANHATTAN' | 'CHEBYSHEV';
    readonly anchor: 'CASTER' | 'SELECTED_UNIT' | 'SELECTED_TILE';
    readonly team: 'self' | 'ally' | 'friendly' | 'enemy' | 'any';
    readonly range: {readonly min: number; readonly max: number} | null;
    readonly hpRatioBp?: {readonly min: number; readonly max: number};
    readonly effectsAll?: readonly string[];
    readonly effectsNone?: readonly string[];
    readonly tagsAll?: readonly string[];
    readonly tagsNone?: readonly string[];
    readonly categoriesAll?: readonly EffectCategoryV11[];
    readonly sort: readonly {readonly key: 'distance'|'hp'|'hpRatio'|'maxHp'|'atk'|'def'|'mdef'; readonly direction: 'asc'|'desc'}[];
    readonly limit: number | null;
}

export type StepTimingV11 = 'on_release' | 'on_channel_pulse';
export type CombatPhaseRH35 = 'BEFORE' | 'PRIMARY' | 'FOLLOWUP' | 'AFTER';
export type HitGateRH35 = 'ALWAYS' | 'LANDED' | 'HP_LOST';
export interface StepBaseV11 {
    /** DEV2 phased active DUEL only. */
    readonly combatPhase?: CombatPhaseRH35;
    readonly hitGate?: HitGateRH35;
    readonly id: string;
    readonly timing: StepTimingV11;
    readonly target: StepTargetV11;
    readonly targetQuery?: TargetQueryRH35;
    readonly targetRef?: string;
    readonly conditions?: readonly ConditionV11[];
}
export type StatusOperationRH35 = 'REVERSE'|'STEAL'|'TRANSFER'|'REDUCE_STACKS'|'EXTEND_DURATION'|'REDUCE_DURATION';
export interface StatusManagementRH35 {
    readonly operation: StatusOperationRH35;
    readonly category: EffectCategoryV11 | 'any';
    readonly tagsAny: readonly string[];
    readonly maxCount: number;
    readonly reverseMap?: Readonly<Record<string,string>>;
    readonly amount?: number;
    readonly layerOrder?: 'oldest'|'newest';
    readonly onConflict?: 'skip';
}
/** DEV567 explicitly scoped shared successful-operation counter, per acting unit. */
export interface TriggerQuotaRH35 { readonly group: string; readonly scope: 'ROOT_ACTION'|'ROUND'|'BATTLE'|'INSTANCE'; readonly maxUses: number; readonly consumption?: 'ADMISSION'|'SUCCESS' }
export interface ActionQuotaRH35 { readonly group: string; readonly scope: 'ACTION'|'ROUND'|'BATTLE'; readonly maxUses: number }
export type ActionManagementRH35 = { readonly quota: ActionQuotaRH35 } & (
    | { readonly operation: 'REDUCE_COOLDOWN'|'INCREASE_COOLDOWN'; readonly skillId: string; readonly rounds: number }
    | { readonly operation: 'RESET_COOLDOWN'; readonly skillId: string }
    | { readonly operation: 'REACTIVATE' }
    | { readonly operation: 'EXTRA_MOVE'; readonly range: number }
    | { readonly operation: 'EXTRA_ATTACK' }
);
export interface ActionQuotaUsageRH35 { readonly scope: ActionQuotaRH35['scope']; readonly stamp: number; readonly used: number }
/** DEV82: explicit movement policy, no collision damage or voluntary movement cost. */
export type DisplacementRH35 = { readonly terrainEntry: 'trigger'|'ignore' } & (
    | { readonly operation: 'PUSH'|'PULL'; readonly distance: number; readonly directionPolicy: 'axis_only'|'dominant_axis_x_tie' }
    | { readonly operation: 'SWAP'|'TELEPORT' }
);
export type DisplacementOperationRH35 = DisplacementRH35['operation'];
export type SkillStepV11 = StepBaseV11 & (
    | ({ readonly kind: 'movement.displace' } & DisplacementRH35)
    | { readonly kind: 'target.path'; readonly distance: number; readonly directions: 'CARDINAL_4'|'OCTAGONAL_8'; readonly collect: 'FIRST'|'ALL' }
    | { readonly kind: 'movement.path'; readonly pathRef: string; readonly terrainEntry: 'trigger'|'ignore' }
    | ({ readonly kind: 'action.manage' } & ActionManagementRH35)
    | ({ readonly kind: 'effect.manage' } & StatusManagementRH35)
    | { readonly kind: 'damage'; readonly damage: DamageSpecificationV11 }
    | { readonly kind: 'heal'; readonly flat: number; readonly stat: AttackStatV11 | null; readonly coefficientBp: number }
    | { readonly kind: 'effect.apply'; readonly effectId: string; readonly strength?: number;
        /** M2-3: per-cast status duration / finite immunity charges, validated against definition. */
        readonly durationOverride?: number; readonly hitChargesOverride?: number }
    | { readonly kind: 'effect.cleanse'; readonly tagsAny: readonly string[]; readonly maxCount: number; readonly category?: EffectCategoryV11 | 'any' }
    | { readonly kind: 'shield.add'; readonly amount: number; readonly lifetime: 'current_step' | 'effect_duration';
        readonly duration?: { readonly clock: 'holder_action_end' | 'round_end'; readonly value: number } }
    | { readonly kind: 'action.interrupt'; readonly interruptTags: readonly string[] }
    /** Skill-only: award another activation, including waking a standby ally. */
    | { readonly kind: 'action.reactivate'; readonly credits: number }
    /** Reaction-only: redirect a direct single-target damage step to the reacting owner. */
    | { readonly kind: 'terrain.apply'; readonly terrainId: string }
    | { readonly kind: 'terrain.clear' }
    | { readonly kind: 'attack.redirect' }
);

export type CastTimelineV11 =
    | { readonly mode: 'instant' }
    | { readonly mode: 'charge'; readonly chargeOpportunities: number }
    | { readonly mode: 'channel'; readonly pulses: number; readonly firstPulseOnStart: boolean }
    | { readonly mode: 'charge_then_channel'; readonly chargeOpportunities: number; readonly pulses: number; readonly firstPulseOnRelease: boolean };

export interface ResourceCostV11 { readonly resourceId: string; readonly amount: number }
export interface TargetPolicyV11 {
    readonly mode: 'self' | 'unit' | 'tile';
    readonly team: 'self' | 'ally' | 'friendly' | 'enemy' | 'any';
    readonly minRange: number;
    readonly maxRange: number;
    readonly maxRangeSource?: 'moveRange';
    readonly lock: 'lock_unit' | 'lock_tile' | 'resolve_area';
}
export interface InterruptPolicyV11 {
    readonly allowed: boolean;
    readonly allowedPhases: readonly ('charging' | 'channeling' | 'resolving')[];
}
export interface SkillDefinitionV11 {
    readonly reactionPolicies?: readonly ReactionPolicyRH35[];
    readonly attackPlan?: 'PHASED_V1';
    readonly combatRelation?: 'DUEL' | 'NON_DUEL';
    readonly kind: 'skill';
    readonly id: string;
    readonly cooldownMutable?: boolean;
    readonly tags: readonly string[];
    readonly requiredCapabilities: readonly ActionCapabilityV11[];
    readonly targeting: TargetPolicyV11;
    /** Optional explicit tile AOE; line/cone require a cardinal aim direction. */
    readonly area?: SkillAreaV11;
    readonly timeline: CastTimelineV11;
    readonly interrupt: InterruptPolicyV11;
    readonly initialCosts: readonly ResourceCostV11[];
    readonly upkeepCosts: readonly ResourceCostV11[];
    readonly cooldownRounds: number;
    /** Optional battle-wide use limit, independent of per-round cooldown. */
    readonly maxUsesPerBattle?: number;
    /** Optional charge bar: each committed cast consumes one charge. */
    readonly charges?: { readonly capacity: number; readonly rechargeRounds: number };
    readonly cooldownStart: 'on_commit';
    /** RH: a passive occupies a slot and cannot be cast. */
    readonly passive?: {
        readonly statModifiers?: readonly EffectModifierV11[];
        readonly modifiers?: readonly { readonly parameter: 'enemyDisplacement' | 'selfDisplacement' | 'enemyDebuffRounds'; readonly value: number }[];
        readonly triggerQuota?: TriggerQuotaRH35;
        readonly onHealCleanse?: { readonly maxCount: number; readonly tagsAny: readonly string[] };
        readonly onHitApplyEffectId?: string;
        readonly upgradeReaction?: { readonly fromReactionId: string; readonly toReactionId: string; readonly requiresEquippedSkillId?: string };
    };
    readonly steps: readonly SkillStepV11[];
}

export type ReactionWindowV11 = 'before_step' | 'after_step';
export type ReactionTriggerEventV11 =
    | 'skill.step.targeted' | 'skill.cast.started' | 'attack.hit'
    | 'hp.lost' | 'shield.absorbed' | 'unit.enter.tile' | 'combat.primary.completed'
    | 'combat.preempt' | 'combat.assist.before' | 'combat.assist.during' | 'combat.assist.after';
export interface ReactionDefinitionV11 {
    readonly triggerQuota?: TriggerQuotaRH35;
    readonly kind: 'reaction';
    readonly id: string;
    readonly tags: readonly string[];
    readonly trigger: {
        readonly window: ReactionWindowV11;
        readonly eventType: ReactionTriggerEventV11;
        readonly ownerRelation: 'self' | 'ally' | 'enemy';
        /** Reference for relation/range: the damaged target by default, or the damage source. */
        readonly reference?: 'source' | 'target';
        /** Limit follow-up reactions to a specific triggering reaction (prevents infinite assists). */
        readonly sourceReactionIds?: readonly string[];
        readonly conditions: readonly ConditionV11[];
        /** Optional Manhattan distance from reacting unit to event subject; absent means global. */
        readonly range?: { readonly min: number; readonly max: number;
            /** RH counterattack range is tested against the attacker's cell. */
            readonly reference?: 'source' | 'target' };
    };
    readonly priority: number;
    readonly requiredCapabilities: readonly ActionCapabilityV11[];
    readonly usage: {
        readonly maxPerRound?: number;
        readonly maxPerRootAction?: number;
        readonly maxPerTriggerEvent?: number;
        readonly cooldownRounds?: number;
        readonly allowReactionChain: boolean;
    };
    readonly costs: readonly ResourceCostV11[];
    readonly steps: readonly SkillStepV11[];
}

export interface SourceEffectDefinitionV11 {
    readonly reactionPolicies?: readonly ReactionPolicyRH35[];
    readonly kind: 'source_effect';
    readonly id: string;
    readonly scope: 'holder' | 'team' | 'area' | 'battlefield';
    readonly modifiers: readonly EffectModifierV11[];
    readonly grantReactionIds: readonly string[];
    readonly triggers: readonly EffectTriggerV11[];
    readonly elementOverride?: { readonly element: ElementIdV11; readonly priority: number };
    readonly immunities?: readonly EffectImmunityRuleV11[];
}
export interface EquipmentDefinitionV11 { readonly id: string; readonly sourceEffectId: string }
/** Terminal effects run even when the ordinary attack sequence is interrupted by death.
 * Currently supports fixed death backlash and fixed kill healing. */
export interface TerminalEffectV11 {
    readonly id: string;
    readonly trigger: 'on_death' | 'on_kill';
    readonly kind: 'damage' | 'heal';
    readonly amount: number;
}
export interface UnitDefinitionV11 {
    readonly id: string;
    readonly name?: string;
    readonly baseElement: ElementIdV11 | null;
    readonly stats: CombatStatsV11;
    readonly resources: Readonly<Record<string, number>>;
    readonly skillIds: readonly string[];
    /** RH: configured loadout. Basic attack is always available without using a slot. */
    readonly equippedSkillIds?: readonly string[];
    readonly skillSlotCapacity?: 2 | 3;
    /** Portion of final base ATK that came from the weapon; required for Rust Weapon. */
    readonly weaponAttackBonus?: number;
    readonly reactionIds: readonly string[];
    /** Explicit basic attack; never inferred from skill array order. */
    readonly basicAttackSkillId?: string;
    /** RH: strength meter exists only while the named strength spender is in active skillIds. */
    readonly strength?: { readonly resourceId: 'strength'; readonly capacity: 3; readonly enabledBySkillId: string };
    /** Data-driven roster filters, not combat modifiers. */
    readonly professionId?: string;
    readonly genderId?: string;
    readonly tags?: readonly string[];
    readonly terminalEffects?: readonly TerminalEffectV11[];
    /** Explicit special-unit exception. Default false: a defeated unit leaves the map. */
    readonly remainOnDefeat?: boolean;
}
/** Scenario-authored first-selection right: a level chooses its opening side per round. */
export interface ScenarioFirstPickerRH {
    /** One of the two teams deployed in this scenario. Used unless overridden. */
    readonly defaultTeamId: string;
    /** Optional alternating default: even rounds start with the other team. */
    readonly alternateByRound?: boolean;
    /** Optional exact per-round override (1-based string round number -> teamId). */
    readonly roundOverrides?: Readonly<Record<string, string>>;
}
export interface ScenarioDefinitionV11 {
    /** Explicit authored scenario override. Missing preserves the content profile. */
    readonly turnMode?: 'faction' | 'alternating';
    readonly storyRules?: import('../StoryBattleContracts').StoryBattleRules;
    readonly id: string;
    readonly seed: number;
    readonly width: number;
    readonly height: number;
    readonly blocked: readonly { readonly x: number; readonly y: number }[];
    /** Required by Ravenholdt profile; legacy V11 scenarios need not include it. */
    readonly firstPicker?: ScenarioFirstPickerRH;
    readonly units: readonly {
        readonly instanceId: string;
        readonly templateId: string;
        readonly teamId: string;
        readonly position: { readonly x: number; readonly y: number };
        readonly hp?: number;
        /** RH: authorized per-instance battle loadout. Snapshot freezes this choice. */
        readonly equippedSkillIds?: readonly string[];
        /** Per-instance override for scripted bosses/objectives. Default inherits template. */
        readonly remainOnDefeat?: boolean;
    }[];
    readonly equipment: readonly { readonly unitId: string; readonly equipmentId: string }[];
    /** Optional stage-7 preparation metadata; ignored by legacy battle engines. */
    /** Stage-7 scene-object interaction bridge; rewards/inventory remain outside this milestone. */
    readonly interactables?: readonly {
        readonly id: string;
        readonly name: string;
        /** Optional unit-bound interaction; follows the living unit on the grid. */
        readonly attachedUnitId?: string;
        readonly position: { readonly x: number; readonly y: number };
        readonly actions: readonly {
            readonly id: string;
            readonly name: string;
            readonly range: number;
            readonly description: string;
            readonly once: boolean;
        }[];
    }[];
    /** Initial terrain is authoritative and participates in save/restore. */
    readonly terrainEffects?: readonly { readonly terrainId: string; readonly position: { readonly x: number; readonly y: number }; readonly sourceTeamId?: string; readonly sourceUnitId?: string }[];
    readonly deployment?: {
        readonly teamId: string;
        readonly allowedTiles: readonly { readonly x: number; readonly y: number }[];
        readonly maxUnits: number;
        readonly skillSlots: number;
        readonly reserve: readonly { readonly instanceId: string; readonly templateId: string; readonly accountHeroInstanceId?:string }[];
    };
}
export interface TagGroupRegistrationV11 {
    readonly id: string;
    readonly name: string;
    readonly source: 'professionId' | 'genderId' | 'baseElement' | 'tags';
    readonly values: readonly { readonly id: string; readonly name: string; readonly order?: number }[];
}
export interface BattleContentPackV11 {
    /** DEV83P: materialize owned (not equipped) profession skills at content validation. */
    readonly professionSkillGrants?: Readonly<Record<string, readonly string[]>>;
    /** Explicit M1-only flag. It is not a release-ready ruleset until M0 decisions close. */
    readonly ravenholdtProfile?: {
        readonly id: 'ravenholdt-m1-provisional' | 'ravenholdt-v35-dev1' | 'ravenholdt-v35-dev2' | 'ravenholdt-v35-dev3' | 'ravenholdt-v35-dev4' | 'ravenholdt-v35-dev56' | 'ravenholdt-v35-dev567' | 'ravenholdt-v35-dev81' | 'ravenholdt-v35-dev82' | 'ravenholdt-v35-dev83' | 'ravenholdt-v35-dev83p' | 'ravenholdt-v35-dev9';
        readonly approval: 'development_only';
        readonly turnMode: 'alternating';
        readonly firstPickerPolicy: 'scenario_config';
        /** Only committed positive HP loss counts; shield-only absorption does not. */
        readonly strengthEffectiveDamage: 'hp_loss_only';
    };
    readonly schemaVersion: 11;
    readonly ruleset: 'unified-effects-v2';
    readonly projectId: string;
    readonly contentVersion: string;
    readonly rules: CombatRulesV11;
    readonly units: readonly UnitDefinitionV11[];
    readonly tagGroups?: readonly TagGroupRegistrationV11[];
    readonly skills: readonly SkillDefinitionV11[];
    readonly effects: readonly EffectDefinitionV11[];
    readonly terrains?: readonly TerrainDefinitionV11[];
    readonly reactions: readonly ReactionDefinitionV11[];
    readonly sourceEffects: readonly SourceEffectDefinitionV11[];
    readonly equipment: readonly EquipmentDefinitionV11[];
    readonly scenarios: readonly ScenarioDefinitionV11[];
}

/** Snapshots are future v11 runtime contracts, not the v10 EngineSnapshot. */
export interface EffectSourceRefV11 {
    readonly kind: 'skill' | 'equipment' | 'relic' | 'item' | 'environment' | 'terrain' | 'unit' | 'system';
    readonly contentId: string;
    readonly casterUnitId?: string;
    readonly sourceInstanceId?: string;
}
export interface EffectInstanceV11 {
    /** DEV83P lifetime ledger, belongs only to this status instance. */
    readonly instanceTriggerUsage?: Readonly<Record<string, number>>;
    readonly instanceId: string;
    readonly effectId: string;
    readonly holderUnitId: string;
    readonly source: EffectSourceRefV11;
    readonly createdSequence: number;
    readonly stacks: number;
    readonly charges?: number;
    readonly strengthSnapshot?: number;
    readonly dotAttackSnapshots?: readonly number[];
    readonly dotLayerTimers?: readonly { readonly remaining: number; readonly eligibleTick: number }[];
    readonly remainingDuration: number | null;
    /** First eligible holder-action tick; retained for protocol diagnostics. */
    readonly eligibleFromActionSequence: number;
    /** First eligible tick of this effect's own duration clock. */
    readonly eligibleFromClockTick: number;
    readonly eligibleFromActivationTick: number;
    readonly eligibleFromRoundTick: number;
    readonly runtimeDataVersion: number;
    readonly runtimeData: Readonly<Record<string, number | string | boolean | null>>;
}
export interface ShieldInstanceV11 {
    readonly instanceId: string;
    readonly holderUnitId: string;
    readonly source: EffectSourceRefV11;
    readonly createdSequence: number;
    readonly amount: number;
    readonly lifetime: 'current_step' | 'effect_duration';
    readonly stepScopeId?: string;
    readonly clock?: 'holder_action_end' | 'round_end';
    readonly remainingDuration: number | null;
    readonly eligibleFromClockTick: number;
}

export interface CastInstanceV11 {
    readonly castId: string;
    readonly skillId: string;
    readonly casterUnitId: string;
    readonly status: 'charging' | 'channeling' | 'resolving' | 'completed' | 'interrupted' | 'fizzled' | 'terminated' | 'cancelled';
    readonly startedActionId: string;
    readonly createdSequence: number;
    readonly remainingChargeOpportunities: number;
    readonly completedPulses: number;
    readonly nextStepIndex: number;
    readonly lockedTarget: { readonly kind: 'unit' | 'tile' | 'self'; readonly id?: string; readonly x?: number; readonly y?: number; readonly direction?: AreaDirectionV11 };
    readonly committedStepIds: readonly string[];
    readonly paidInitialCosts: readonly ResourceCostV11[];
    readonly runtimeDataVersion: number;
    /** RH: one outbound strength gain per AOE cast, including across channeled pulses. */
    readonly strengthAwardedAoe?: boolean;
}
export interface ReactionUsageV11 {
    readonly ownerUnitId: string;
    readonly reactionId: string;
    /** Different equipment/Buff grants of the same reaction do not share counters. */
    readonly grantInstanceId: string;
    readonly usedThisRound: number;
    readonly usedInRootAction: number;
    readonly usedForTriggerEvent: number;
    readonly cooldownRemainingRounds: number;
    /** Tracking keys make independent limits safe across rounds, roots and trigger events. */
    readonly lastUsedRound?: number;
    readonly rootActionId?: string;
    readonly triggerEventId?: string;
    readonly cooldownReadyRound?: number;
}

export type ActionStatusV11 =
    | 'rejected' | 'completed' | 'pending' | 'skipped'
    | 'interrupted' | 'fizzled' | 'terminated' | 'error';
export interface ActionExecutionResultV11 {
    readonly actionId: string;
    readonly castId?: string;
    readonly status: ActionStatusV11;
    readonly committedChangeIds: readonly string[];
    readonly reasonCode?: string;
    readonly stateRevision: number;
}

interface EventContextV11 {
    readonly eventId: string;
    readonly sequence: number;
    readonly rootActionId: string;
    readonly parentEventId?: string;
    readonly triggerDepth: number;
    readonly actorUnitId?: string;
    readonly subjectUnitId?: string;
    readonly castId?: string;
    readonly stepId?: string;
}
/** Event payloads are discriminated by type; extend this union when implementing more event families. */
export type BattleEventV11 = EventContextV11 & (
    | { readonly type: 'unit.element.changed'; readonly payload: {
        readonly unitId: string;
        readonly previousElement: ElementIdV11 | null;
        readonly currentElement: ElementIdV11 | null;
        readonly causeEffectInstanceId?: string;
    } }
    | { readonly type: 'effect.applied' | 'effect.removed'; readonly payload: {
        readonly targetUnitId: string;
        readonly effectId: string;
        readonly instanceId: string;
        readonly reasonCode?: string;
    } }
    | { readonly type: 'effect.duration.changed'; readonly payload: {
        readonly targetUnitId: string;
        readonly instanceId: string;
        readonly remainingDuration: number;
    } }
    | { readonly type: 'healing.applied'; readonly payload: {
        readonly targetUnitId: string;
        readonly healed: number;
    } }
    | { readonly type: 'shield.changed'; readonly payload: {
        readonly targetUnitId: string;
        readonly shieldInstanceId: string;
        readonly before: number;
        readonly after: number;
    } }
    | { readonly type: 'terminal.effect.triggered'; readonly payload: {
        readonly ownerUnitId: string;
        readonly targetUnitId: string;
        readonly effectId: string;
        readonly trigger: 'on_death' | 'on_kill';
    } }
    | { readonly type: 'unit.died'; readonly payload: {
        readonly targetUnitId: string;
        readonly sourceUnitId?: string;
    } }
    | { readonly type: 'attack.evaded' | 'shield.hit_consumed'; readonly payload: {
        readonly sourceUnitId: string; readonly targetUnitId: string; readonly stepId?: string;
        readonly effectInstanceId: string; readonly chargesBefore: number; readonly chargesAfter: number;
    } }
    | { readonly type: 'combat.primary.completed'; readonly payload: {
        readonly castId: string; readonly sourceUnitId: string; readonly targetUnitId: string;
        readonly segments: number;
    } }
    | { readonly type: 'hit.validated'; readonly payload: {
        readonly sourceUnitId: string; readonly targetUnitId: string;
        readonly skillId?: string; readonly stepId?: string;
        readonly attackKind: 'physical' | 'magic' | 'fixed';
        readonly attackElement: ElementIdV11 | null;
    } }
    | { readonly type: 'damage.prevented'; readonly payload: {
        readonly sourceUnitId: string; readonly targetUnitId: string;
        readonly reasonCode: 'special_damage_immunity';
        readonly effectInstanceId: string; readonly chargesBefore: number | null;
        readonly chargesAfter: number | null;
    } }
    | { readonly type: 'strength.gained'; readonly payload: {
        readonly unitId: string; readonly amount: number;
        readonly before: number; readonly after: number;
        readonly cause: 'dealt_hp_loss' | 'received_hp_loss';
        readonly sourceUnitId: string; readonly targetUnitId: string;
        readonly skillId?: string; readonly stepId?: string;
    } }
    | { readonly type: 'damage.applied'; readonly payload: {
        readonly sourceUnitId: string;
        readonly targetUnitId: string;
        readonly channel: DamageChannelV11;
        readonly beforeShield: number;
        readonly shieldAbsorbed: number;
        readonly hpLost: number;
        readonly preventedBy?: 'special_damage_immunity';
        readonly critical?: boolean;
        readonly origin?: 'active' | 'reaction' | 'passive' | 'dot' | 'environment';
    } }
    | { readonly type: 'effect.application.blocked'; readonly payload: {
        readonly targetUnitId: string;
        readonly effectId: string;
        readonly reasonCode: 'effect_immune';
    } }
    | { readonly type: 'reaction.window.opened'; readonly payload: {
        readonly window: ReactionWindowV11;
        readonly eventType: ReactionTriggerEventV11;
        readonly triggerEventId: string;
        readonly sourceUnitId: string;
        readonly targetUnitId: string;
        readonly stepScopeId?: string;
    } }
    | { readonly type: 'reaction.intercepted'; readonly payload: {
        readonly guardUnitId: string;
        readonly protectedUnitId: string;
        readonly virtualPosition: { readonly x: number; readonly y: number };
    } }
    | { readonly type: 'reaction.executed'; readonly payload: {
        readonly reactionId: string;
        readonly ownerUnitId: string;
        readonly grantInstanceId: string;
        readonly triggerEventId: string;
    } }
    | { readonly type: 'skill.cast.interrupted'; readonly payload: {
        readonly castId: string;
        readonly reasonCode: string;
    } }
    | { readonly type: 'skill.cast.started' | 'skill.cast.completed' | 'skill.cast.fizzled'
        | 'skill.cast.terminated' | 'skill.cast.cancelled' | 'skill.cast.released'; readonly payload: {
        readonly castId: string;
        readonly skillId: string;
        readonly reasonCode?: string;
    } }
    | { readonly type: 'skill.cast.charge.progressed' | 'skill.cast.pulse'; readonly payload: {
        readonly castId: string;
        readonly skillId: string;
        readonly progress: number;
    } }
    | { readonly type: 'skill.step.resolved'; readonly payload: {
        readonly castId: string;
        readonly skillId: string;
        readonly stepId: string;
        readonly status: 'executed' | 'condition_skipped';
    } }
    | { readonly type: 'unit.reactivation.granted'; readonly payload: {
        readonly unitId: string; readonly credits: number; readonly reasonCode: string;
    } }
    | { readonly type: 'terrain.changed'; readonly payload: {
        readonly x: number; readonly y: number; readonly beforeTerrainId: string | null;
        readonly afterTerrainId: string | null; readonly reasonCode: 'applied' | 'refreshed' | 'replaced' | 'cleared' | 'expired';
    } }
    | { readonly type: 'unit.displaced'; readonly payload: {
        readonly unitId: string; readonly operation: DisplacementOperationRH35|'PATH';
        readonly from: { readonly x: number; readonly y: number };
        readonly to: { readonly x: number; readonly y: number };
    } }
    | { readonly type: 'unit.displacement.resolved'; readonly payload: {
        readonly unitId: string; readonly operation: DisplacementOperationRH35|'PATH';
        readonly stepsTaken: number; readonly reasonCode: string;
    } }
    | { readonly type: 'unit.enter.tile'; readonly payload: {
        readonly unitId: string;
        readonly from: { readonly x: number; readonly y: number };
        readonly to: { readonly x: number; readonly y: number };
    } }
    | { readonly type: 'unit.movement.finished'; readonly payload: {
        readonly actionId: string;
        readonly unitId: string;
        readonly stepsTaken: number;
        readonly status: 'completed' | 'interrupted' | 'terminated';
    } }
    | { readonly type: 'action.skipped'; readonly payload: {
        readonly actionId: string;
        readonly reasonCode: string;
    } }
    | { readonly type: 'action.finished'; readonly payload: {
        readonly actionId: string;
        readonly status: Exclude<ActionStatusV11, 'rejected' | 'error'>;
    } }
);

export interface BattleChangeV11 {
    readonly changeId: string;
    readonly sequence: number;
    readonly kind: string;
    readonly unitId?: string;
    readonly sourceEffectInstanceId?: string;
    readonly effectInstanceId?: string;
    readonly shieldInstanceId?: string;
    readonly reasonCode?: string;
    readonly before?: number | string | null;
    readonly after?: number | string | null;
}
export interface BattleTransactionV11 {
    readonly transactionId: string;
    readonly actionId: string;
    readonly castId?: string;
    readonly committedChanges: readonly BattleChangeV11[];
    readonly emittedEvents: readonly BattleEventV11[];
}

export interface UnitRuntimeV11 {
    /** Off-map story units are not defeated; no death triggers or occupancy. */
    readonly storyPresence?: 'dormant'|'withdrawn';
    readonly unitId: string;
    readonly templateId: string;
    readonly teamId: string;
    readonly hp: number;
    readonly position: { readonly x: number; readonly y: number };
    /** RH snapshot-backed loadout; absent in legacy V11. */
    readonly equippedSkillIds?: readonly string[];
    readonly resources: Readonly<Record<string, number>>;
    readonly effects: readonly EffectInstanceV11[];
    readonly shields: readonly ShieldInstanceV11[];
    readonly actionEnds: number;
    readonly activationEnds: number;
    readonly reactionUsage: readonly ReactionUsageV11[];
    readonly activeCastId?: string;
    /** Number of active action opportunities committed in the current activation. */
    readonly actionOpportunitiesUsed: number;
    /** Voluntary movement commands used in the current activation (not action opportunities). */
    readonly movesUsed: number;
    readonly movedTilesSinceAction?: number;
    /** DEV567 only; serialized with the authoritative transaction. */
    readonly actionQuotaUsage?: Readonly<Record<string, ActionQuotaUsageRH35>>;
    readonly extraMoveRanges?: readonly number[];
    readonly extraAttackPending?: true;
    readonly extraMovesGranted?: number;
    readonly reactivationGrantRound?: number;
    /** Zero until the unit first receives a scheduler-managed activation. */
    readonly lastActivatedRound: number;
    /** Event/skill-awarded extra activation permissions; not a UI toggle. */
    readonly reactivationCredits?: number;
    /** Absolute first round in which a skill can be started again. */
    readonly skillCooldownReadyRounds: Readonly<Record<string, number>>;
    /** Optional for backwards-compatible snapshots. Missing counters mean unused/full. */
    readonly skillUses?: Readonly<Record<string, number>>;
    readonly skillCharges?: Readonly<Record<string, { readonly remaining: number; readonly nextRechargeRound: number }>>;
}
/** Only stable, fully committed boundaries are saveable in the first runtime milestone. */
export interface BattleSnapshotV11 {
    readonly schemaVersion: 11;
    readonly ruleset: 'unified-effects-v2';
    readonly contentVersion: string;
    readonly contentHash: string;
    readonly scenarioId: string;
    readonly activeActivationUnitId?: string;
    readonly roundEnds: number;
    readonly revision: number;
    readonly sequence: number;
    readonly rngState: number;
    readonly round: number;
    readonly units: readonly UnitRuntimeV11[];
    readonly casts: readonly CastInstanceV11[];
    /** Optional for compatibility with pre-stage-10 snapshots. */
    readonly terrainEffects?: readonly TerrainInstanceV11[];
    readonly changes: readonly BattleChangeV11[];
    readonly events: readonly BattleEventV11[];
}
