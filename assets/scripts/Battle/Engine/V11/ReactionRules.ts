import type {
    ActionCapabilityV11, ReactionDefinitionV11, ReactionTriggerEventV11,
    ReactionUsageV11, ReactionWindowV11,
} from './Contracts';
import { checkActionPermissionV11 } from './EffectRules';

export interface ReactionCandidateV11 {
    readonly definition: ReactionDefinitionV11;
    readonly ownerUnitId: string;
    readonly grantInstanceId: string;
    readonly createdSequence: number;
    readonly ownerRelation: 'self' | 'ally' | 'enemy';
    readonly alive: boolean;
    readonly conditionsSatisfied: boolean;
    readonly deniedCapabilities: readonly ActionCapabilityV11[];
    readonly availableResources: Readonly<Record<string, number>>;
    readonly usage: ReactionUsageV11;
}

export interface ReactionWindowContextV11 {
    readonly window: ReactionWindowV11;
    readonly eventType: ReactionTriggerEventV11;
    readonly origin: 'active' | 'reaction' | 'passive' | 'dot' | 'environment';
    readonly rootReactionCount: number;
    readonly maxReactionsPerRoot: number;
}

export type ReactionRejectReasonV11 =
    | 'event_mismatch' | 'chain_forbidden' | 'root_limit' | 'dead'
    | 'conditions_failed' | 'capability_forbidden' | 'cooldown'
    | 'round_limit' | 'root_usage_limit' | 'trigger_usage_limit' | 'insufficient_resource';

/** The caller must re-check eligibility after each reaction commits changes. */
export function checkReactionEligibilityV11(
    candidate: ReactionCandidateV11,
    context: ReactionWindowContextV11,
): ReactionRejectReasonV11 | null {
    const { definition, usage } = candidate;
    if (definition.trigger.window !== context.window || definition.trigger.eventType !== context.eventType ||
        definition.trigger.ownerRelation !== candidate.ownerRelation) return 'event_mismatch';
    if (context.origin === 'reaction' && !definition.usage.allowReactionChain) return 'chain_forbidden';
    if (context.rootReactionCount >= context.maxReactionsPerRoot) return 'root_limit';
    if (!candidate.alive) return 'dead';
    if (!candidate.conditionsSatisfied) return 'conditions_failed';
    if (!checkActionPermissionV11(definition.requiredCapabilities, candidate.deniedCapabilities).allowed) return 'capability_forbidden';
    if (usage.cooldownRemainingRounds > 0) return 'cooldown';
    if (definition.usage.maxPerRound !== undefined && usage.usedThisRound >= definition.usage.maxPerRound) return 'round_limit';
    if (usage.usedInRootAction >= (definition.usage.maxPerRootAction ?? 1)) return 'root_usage_limit';
    if (usage.usedForTriggerEvent >= (definition.usage.maxPerTriggerEvent ?? 1)) return 'trigger_usage_limit';
    const totals: Record<string, number> = {};
    for (const cost of definition.costs) totals[cost.resourceId] = (totals[cost.resourceId] ?? 0) + cost.amount;
    for (const [id, total] of Object.entries(totals)) {
        if ((candidate.availableResources[id] ?? 0) < total) return 'insufficient_resource';
    }
    return null;
}

/** No global reaction points: each granted skill owns its usage and cooldown. */
export function selectEligibleReactionsV11(
    candidates: readonly ReactionCandidateV11[],
    context: ReactionWindowContextV11,
): readonly ReactionCandidateV11[] {
    return candidates.filter(candidate => checkReactionEligibilityV11(candidate, context) === null)
        .sort((a, b) =>
            b.definition.priority - a.definition.priority ||
            a.createdSequence - b.createdSequence ||
            (a.definition.id < b.definition.id ? -1 : a.definition.id > b.definition.id ? 1 : 0) ||
            (a.ownerUnitId < b.ownerUnitId ? -1 : a.ownerUnitId > b.ownerUnitId ? 1 : 0) ||
            (a.grantInstanceId < b.grantInstanceId ? -1 : a.grantInstanceId > b.grantInstanceId ? 1 : 0),
        );
}
