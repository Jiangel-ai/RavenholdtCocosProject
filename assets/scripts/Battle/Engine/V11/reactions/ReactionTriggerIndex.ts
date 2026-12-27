import type { ReactionDefinitionV11, ReactionTriggerEventV11, ReactionWindowV11 } from '../Contracts';
import type { AuthoritativeBattleV11 } from '../AuthoritativeBattle';

/** E5: content-only reaction index. Runtime grants are ALWAYS queried from authority.
 * Never serialize this index, cache grant instances, or subscribe persistent callbacks.
 * A definition may be granted multiple times; the index merely narrows by window. */
export class ReactionTriggerIndexV11 {
    private readonly definitions = new Map<string, ReactionDefinitionV11>();
    private readonly byPoint = new Map<string, ReadonlySet<string>>();
    constructor(definitions: readonly ReactionDefinitionV11[]) {
        const mutable = new Map<string, Set<string>>();
        for (const def of definitions) {
            if (this.definitions.has(def.id)) throw Error('duplicate reaction definition: ' + def.id);
            this.definitions.set(def.id, def);
            const key = ReactionTriggerIndexV11.key(def.trigger.window, def.trigger.eventType);
            const ids = mutable.get(key) ?? new Set<string>();
            ids.add(def.id);
            mutable.set(key, ids);
        }
        for (const [key, ids] of mutable) this.byPoint.set(key, ids);
    }
    static key(window: ReactionWindowV11, event: ReactionTriggerEventV11): string {
        return window + ':' + event;
    }
    get(id: string): ReactionDefinitionV11 | undefined { return this.definitions.get(id); }
    matches(id: string, window: ReactionWindowV11, event: ReactionTriggerEventV11): boolean {
        return !!this.byPoint.get(ReactionTriggerIndexV11.key(window, event))?.has(id);
    }
    /** Live check matters after death, cleanse, source-removal, restore and rollback. */
    hasActiveListener(battle: AuthoritativeBattleV11,
        window: ReactionWindowV11, event: ReactionTriggerEventV11): boolean {
        const ids = this.byPoint.get(ReactionTriggerIndexV11.key(window, event));
        if (!ids) return false;
        return battle.getUnits().some(unit => unit.hp > 0 &&
            battle.getReactionGrants(unit.unitId).some(grant => ids.has(grant.reactionId)));
    }
}
