import type {
    BattleEventV11, CastInstanceV11, CombatStatsV11, EffectCategoryV11, ElementIdV11,
    SkillDefinitionV11, TerrainInstanceV11,
} from '../../Engine/V11/Contracts';
import type { GridTileV11, ReachableTileV11 } from '../../Engine/V11/GridPathfinder';
import type { HeroStatusV11, TacticalActionKindV11, TacticalPhaseV11 } from '../../Engine/V11/TacticalPlaytestController';
import type { PotentialReactionV11 } from '../../Engine/V11/ReactionCandidatePreview';

/** A UI intent. It deliberately contains no combat outcome or rule-calculation fields. */
export type BattleTarget =
    | { readonly kind: 'unit'; readonly unitId: string }
    | { readonly kind: 'tile'; readonly x: number; readonly y: number; readonly direction?: 'north' | 'east' | 'south' | 'west' };

export type BattleIntent =
    | { readonly kind: 'cast'; readonly unitId: string; readonly skillId: string; readonly target?: BattleTarget;
        readonly destination?: GridTileV11; readonly autoApproach?: boolean }
    | { readonly kind: 'move'; readonly unitId: string; readonly destination: GridTileV11 }
    | { readonly kind: 'wait' | 'continue'; readonly unitId: string }
    | { readonly kind: 'interact'; readonly unitId: string; readonly objectId: string; readonly interactionActionId: string;
        readonly destination?: GridTileV11; readonly autoApproach?: boolean };

export interface BattleSkillReadModel {
    readonly skillId: string;
    readonly isPassive: boolean;
    readonly isBasicAttack: boolean;
    readonly isEquipped: boolean;
    readonly targeting: SkillDefinitionV11['targeting'];
    readonly area: SkillDefinitionV11['area'] | null;
    readonly timeline: SkillDefinitionV11['timeline'];
    readonly cooldownRounds: number;
    readonly cooldownReadyRound: number;
    readonly cooldownRemainingRounds: number;
    readonly used: number;
    readonly maxUsesPerBattle: number | null;
    readonly charges: number | null;
    readonly maxCharges: number | null;
    readonly nextRechargeRound: number | null;
    readonly tags: readonly string[];
    /** Read-only usability projection from V11; UI must not recalculate permissions/costs. */
    readonly blockReason: string;
}

export interface BattleEffectReadModel {
    readonly effectId: string;
    readonly instanceId: string;
    readonly category: EffectCategoryV11;
    readonly tags: readonly string[];
    readonly stacks: number;
    readonly charges: number | null;
    readonly remainingDuration: number | null;
    readonly source: {
        readonly kind: string;
        readonly contentId: string;
        readonly casterUnitId: string | null;
        readonly sourceInstanceId: string | null;
    };
}

export interface BattleUnitReadModel {
    readonly unitId: string;
    readonly templateId: string;
    readonly displayName: string;
    readonly teamId: string;
    readonly position: GridTileV11;
    readonly storyPresence: 'dormant' | 'withdrawn' | null;
    readonly hp: number;
    readonly maxHp: number;
    readonly shields: readonly { readonly instanceId: string; readonly amount: number; readonly lifetime: string;
        readonly remainingDuration: number | null }[];
    readonly resources: Readonly<Record<string, number>>;
    readonly effects: readonly BattleEffectReadModel[];
    readonly baseElement: ElementIdV11 | null;
    readonly currentElement: ElementIdV11 | null;
    readonly stats: CombatStatsV11;
    readonly activationStatus: HeroStatusV11;
    readonly canControl: boolean;
    readonly remainingActions: number;
    readonly remainingMoves: number;
    readonly actionOpportunitiesUsed: number;
    readonly movesUsed: number;
    readonly lastActivatedRound: number;
    readonly activeCast: CastInstanceV11 | null;
    readonly basicAttackSkillId: string | null;
    readonly skills: readonly BattleSkillReadModel[];
    readonly reachableTiles: readonly ReachableTileV11[];
    readonly inspectionReachableTiles: readonly ReachableTileV11[];
}

export interface BattleTerrainReadModel {
    readonly instanceId: string;
    readonly terrainId: string;
    readonly name: string;
    readonly description: string;
    readonly position: GridTileV11;
    readonly sourceUnitId: string | null;
    readonly sourceTeamId: string | null;
    readonly remainingRounds: number;
}

export interface BattleInteractableReadModel {
    readonly id: string;
    readonly name: string;
    readonly attachedUnitId: string | null;
    readonly position: GridTileV11;
    readonly completed: boolean;
    readonly actions: readonly {
        readonly id: string;
        readonly name: string;
        readonly description: string;
        readonly range: number;
        readonly once: boolean;
        readonly completed: boolean;
    }[];
}

export interface BattleReadModel {
    readonly schemaVersion: 1;
    readonly sessionId: string;
    readonly scenarioId: string;
    readonly revision: number;
    /** V11 global sequence includes Change and Event records; never use it as an event cursor. */
    readonly engineSequence: number;
    /** Highest BattleEventV11.sequence; this is the event-consumption cursor. */
    readonly lastEventSequence: number;
    readonly phase: TacticalPhaseV11;
    readonly turnMode: 'legacy' | 'alternating' | 'faction';
    readonly round: number;
    readonly activeUnitId: string | null;
    readonly expectedPickerTeamId: string | null;
    readonly outcome: 'victory' | 'defeat' | 'draw' | null;
    readonly map: { readonly width: number; readonly height: number; readonly blocked: readonly GridTileV11[] };
    readonly units: readonly BattleUnitReadModel[];
    readonly terrains: readonly BattleTerrainReadModel[];
    readonly interactables: readonly BattleInteractableReadModel[];
    readonly objective: { readonly maxRounds: number; readonly escaped: number; readonly required: number } | null;
    readonly log: readonly string[];
}

export interface BattlePreviewForecast {
    readonly hp: readonly { readonly unitId: string; readonly before: number; readonly after: number }[];
    readonly shields: readonly { readonly unitId: string; readonly before: number; readonly after: number }[];
    readonly resources: readonly { readonly unitId: string; readonly resourceId: string; readonly before: number; readonly after: number }[];
    readonly reactionIds: readonly string[];
    readonly candidates: readonly PotentialReactionV11[];
    readonly effects: readonly { readonly unitId: string; readonly before: readonly string[]; readonly after: readonly string[] }[];
    readonly terrain: readonly { readonly x: number; readonly y: number; readonly before: TerrainInstanceV11 | null;
        readonly after: TerrainInstanceV11 | null }[];
    readonly fullReactionChain?: true;
    readonly duel?: {
        readonly attackSegments: number;
        readonly counterSegments: number;
        readonly attacker: { readonly unitId: string; readonly hpBefore: number; readonly hpAfter: number;
            readonly shieldBefore: number; readonly shieldAfter: number; readonly effectsBefore: readonly string[]; readonly effectsAfter: readonly string[] };
        readonly defender: { readonly unitId: string; readonly hpBefore: number; readonly hpAfter: number;
            readonly shieldBefore: number; readonly shieldAfter: number; readonly effectsBefore: readonly string[]; readonly effectsAfter: readonly string[] };
    };
}

export interface BattlePreview {
    readonly previewId: string;
    readonly sessionId: string;
    readonly baseRevision: number;
    readonly unitId: string;
    readonly kind: TacticalActionKindV11;
    readonly valid: boolean;
    readonly description: string;
    readonly reasonCode?: string;
    readonly skillId?: string;
    readonly target?: BattleTarget;
    readonly objectId?: string;
    readonly interactionActionId?: string;
    /** Preview-only reaction labels; never published as committed engine events. */
    readonly reactionSummary?: { readonly evadeCount: number; readonly interceptedUnitIds: readonly string[] };
    readonly destination?: GridTileV11;
    readonly movement: { readonly path: readonly GridTileV11[]; readonly traversed: readonly GridTileV11[];
        readonly status: string; readonly reasonCode?: string } | null;
    readonly action: { readonly actionId: string; readonly status: string; readonly castId?: string;
        readonly reasonCode?: string } | null;
    readonly forecast?: BattlePreviewForecast;
}

export type BattleSessionLifecycleDraft =
    | { readonly type: 'battle.started'; readonly payload: { readonly scenarioId: string } }
    | { readonly type: 'phase.changed'; readonly payload: { readonly from: TacticalPhaseV11; readonly to: TacticalPhaseV11 } }
    | { readonly type: 'activation.status.changed'; readonly payload: { readonly unitId: string;
        readonly from: HeroStatusV11 | null; readonly to: HeroStatusV11 | null } }
    | { readonly type: 'unit.spawned'; readonly payload: { readonly unitId: string; readonly teamId: string;
        readonly position: GridTileV11 } }
    | { readonly type: 'unit.withdrawn'; readonly payload: { readonly unitId: string } }
    | { readonly type: 'interaction.completed'; readonly payload: { readonly objectId: string; readonly actionId: string } }
    | { readonly type: 'battle.outcome.changed'; readonly payload: { readonly from: 'victory' | 'defeat' | 'draw' | null;
        readonly to: 'victory' | 'defeat' | 'draw' | null } };

export type BattleSessionLifecycleEvent = BattleSessionLifecycleDraft & {
    readonly eventId: string;
    readonly sequence: number;
};

export interface BattleEventBatch {
    readonly sessionId: string;
    readonly batchId: string;
    readonly revision: number;
    readonly engineRange: { readonly fromSequence: number; readonly toSequence: number } | null;
    readonly engineEvents: readonly BattleEventV11[];
    readonly sessionEvents: readonly BattleSessionLifecycleEvent[];
    readonly replay?: true;
}

export type BattleSessionUpdate =
    | { readonly kind: 'events'; readonly batch: BattleEventBatch; readonly before?: BattleReadModel; readonly after?: BattleReadModel }
    | { readonly kind: 'state'; readonly reason: 'battle.started' | 'battle.committed' | 'activation.ended';
        readonly readModel: BattleReadModel; readonly checkpoint?: { readonly engineSequence: number; readonly sessionSequence: number } };

export interface BattleCommitReceipt {
    readonly status: 'committed' | 'stale' | 'rejected' | 'error';
    readonly accepted: boolean;
    readonly reasonCode?: string;
    readonly revision: number;
    readonly readModel: BattleReadModel;
    readonly eventBatch: BattleEventBatch | null;
}

export interface BattleSessionSubscribeOptions {
    /** Replay V11 engine events with sequence greater than this cursor. Default: subscribe from now. */
    readonly afterEventSequence?: number;
}

export interface BattleSessionPort {
    readonly sessionId: string;
    getReadModel(): BattleReadModel;
    startBattle(): Promise<BattleReadModel>;
    preview(intent: BattleIntent): Promise<BattlePreview>;
    cancelPreview(previewId: string): void;
    commit(previewId: string): Promise<BattleCommitReceipt>;
    endActivation(unitId: string): Promise<BattleCommitReceipt>;
    subscribe(listener: (update: BattleSessionUpdate) => void,
        options?: BattleSessionSubscribeOptions): () => void;
    dispose(): void;
}

/** Recursive freeze for plain DTO objects; never passed engine-owned instances. */
export function deepFreezeSessionDto<T>(value: T): T {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const key of Object.keys(value as Record<string, unknown>)) {
            deepFreezeSessionDto((value as Record<string, unknown>)[key]);
        }
    }
    return value;
}

export function cloneSessionDto<T>(value: T): T {
    return value === undefined ? value : JSON.parse(JSON.stringify(value)) as T;
}
