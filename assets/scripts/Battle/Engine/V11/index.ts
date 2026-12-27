/** v11 isolated headless engine: contracts, authoritative state and active-action scheduler. */
export * from './Contracts';
export * from './ContentValidator';
export * from './CombatMath';
export * from './EffectRules';
export * from './ReactionRules';
export * from './StatResolver';
export * from './AuthoritativeBattle';
export * from './SnapshotCodec';
export * from './ActionScheduler';
export * from './ReactionScheduler';
export * from './MovementScheduler';
export * from './BattlefieldUnitPresence';
export * from './GridPathfinder';
export * from './DeploymentSession';
export * from './TacticalPlaytestController';

export * from './SkillArea';
export * from './ReactionCandidatePreview';
export * from './TagRegistry';

// E0-E4: shared combat conditions, effects, declared trigger timings and clock scheduling.
export * from './conditions/ConditionEvaluator';
export * from './effects/CombatEffectExecutor';
export * from './effects/EffectDurationScheduler';
export * from './triggers/CombatTimingRegistry';
export * from './triggers/TriggerDefinitionIndex';
export * from './triggers/EffectTriggerResolver';

// E5: reaction discovery from live authoritative grants, and deterministic policies.
export * from './reactions/ReactionTriggerIndex';
export * from './reactions/ReactionTriggerResolver';
export { compareReactionExecutionV11, reactionStepTargetV11, compareClockwiseGuardRH } from './reactions/ReactionExecutionPolicy';
// E6: terminal exceptions and terrain timing policy; V11 content schema unchanged.
export * from './terminal/TerminalEffectResolver';
export * from './terrain/TerrainEffectResolver';

// Ravenholdt M0/M1 opt-in domain adapters; legacy v11 pack behavior remains unchanged.
export * from './AlternatingTurnController';
export * from './HeroGrowthResolver';

export * from './EffectiveDamagePolicyRH';

// M2-3: explicit per-fielded-unit four-stat build adapter.
export * from './HeroBattleAssemblerRH';

export * from './TargetQueryRH35';
