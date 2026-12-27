import type { ActionExecutionResultV11, BattleTransactionV11 } from './Contracts';
import { AuthoritativeBattleV11 } from './AuthoritativeBattle';
import { GridTileV11, reachableTilesV11, shortestMovePathV11 } from './GridPathfinder';
import type { ReachableTileV11 } from './GridPathfinder';
import { ReactionSchedulerV11 } from './ReactionScheduler';
import { isBattlefieldUnitPresentV11 } from './BattlefieldUnitPresence';

export interface MovementCommandV11 {
    readonly kind: 'move';
    readonly actionId: string;
    readonly unitId: string;
    readonly destination: GridTileV11;
}
export interface ScheduledMovementV11 {
    readonly result: ActionExecutionResultV11;
    readonly transaction: BattleTransactionV11 | null;
    /** Planned path; starts after the origin tile. */
    readonly path: readonly GridTileV11[];
    /** Actual committed entries (may be shorter if a reaction stops the mover). */
    readonly traversed: readonly GridTileV11[];
}

/**
 * Separate movement budget from action opportunities. Every tile entry is a safe
 * reaction boundary within one rollback-safe command transaction. No action-end
 * clock advances and no v10 movement path is touched.
 */
export class MovementSchedulerV11 {
    private readonly reactions: ReactionSchedulerV11;
    constructor(readonly battle: AuthoritativeBattleV11) {
        this.reactions = new ReactionSchedulerV11(battle);
    }

    reachable(unitId: string): readonly ReachableTileV11[] {
        const unit = this.battle.getUnit(unitId);
        const stats = this.battle.getStats(unitId);
        const units = this.battle.getUnits().filter(other => other.unitId !== unitId &&
            isBattlefieldUnitPresentV11(this.battle.pack, this.battle.scenarioId, other));
        // Persisting defeated special units block their tile even when allied.
        const hostile = units.filter(other => other.hp <= 0 || other.teamId !== unit.teamId)
            .map(other => other.position);
        const friendly = units.filter(other => other.hp > 0 && other.teamId === unit.teamId)
            .map(other => other.position);
        const objects = (this.battle.getScenario().interactables || [])
            .filter(o => !o.attachedUnitId).map(o => o.position);
        return reachableTilesV11(this.battle.getScenario(), unit.position,
            [...hostile, ...objects], this.battle.getMovementCommandRange(unitId), friendly);
    }

    preview(command: MovementCommandV11): ScheduledMovementV11 {
        const detached = AuthoritativeBattleV11.restore(this.battle.pack, this.battle.snapshot());
        return new MovementSchedulerV11(detached).perform(command);
    }

    perform(command: MovementCommandV11): ScheduledMovementV11 {
        const failure = this.validate(command);
        if (failure) return this.rejected(command.actionId, failure);
        const unit = this.battle.getUnit(command.unitId);
        const units = this.battle.getUnits().filter(other => other.unitId !== unit.unitId &&
            isBattlefieldUnitPresentV11(this.battle.pack, this.battle.scenarioId, other));
        const obstacles = units.filter(other => other.hp <= 0 || other.teamId !== unit.teamId)
            .map(other => other.position)
            .concat((this.battle.getScenario().interactables || []).filter(o => !o.attachedUnitId).map(o => o.position));
        const friends = units.filter(other => other.hp > 0 && other.teamId === unit.teamId)
            .map(other => other.position);
        const path = shortestMovePathV11(this.battle.getScenario(), unit.position, command.destination,
            obstacles, this.battle.getMovementCommandRange(unit.unitId), friends)!;
        const { result: movement, transaction } = this.battle.execute(command.actionId, core => {
            core.beginMovement(command.unitId);
            const traversed: GridTileV11[] = [];
            // The last safe position is used if a reaction interrupts transit through an ally.
            let safeTile: GridTileV11 = { ...unit.position };
            let status: 'completed' | 'interrupted' | 'terminated' = 'completed';
            for (const tile of path) {
                if (!core.checkPermission(command.unitId, ['move.voluntary']).allowed) {
                    status = 'interrupted'; break;
                }
                const friendlyTransit = friends.some(f => f.x === tile.x && f.y === tile.y);
                const entryEventId = core.enterTile(command.unitId, tile, friendlyTransit);
                traversed.push(tile);
                if (!friendlyTransit) safeTile = { ...tile };
                core.flushTriggers();
                this.reactions.onUnitEnteredTile(command.unitId, entryEventId);
                core.flushTriggers();
                if (core.getUnit(command.unitId).hp <= 0) { status = 'terminated'; break; }
            }
            // Never persist two living units on the same tile, including after a lethal reaction.
            if (friends.some(f => f.x === core.getUnit(command.unitId).position.x &&
                f.y === core.getUnit(command.unitId).position.y)) {
                core.restoreTransitPosition(command.unitId, safeTile);
            }
            core.finishMovement(command.unitId, status, traversed.length);
            return { status, traversed };
        });
        return { result: {
            actionId: command.actionId, status: movement.status,
            ...(movement.status === 'terminated' ? { reasonCode: 'mover_dead' } : {}),
            ...(movement.status === 'interrupted' ? { reasonCode: 'movement_restricted' } : {}),
            committedChangeIds: transaction.committedChanges.map(change => change.changeId),
            stateRevision: this.battle.snapshot().revision,
        }, transaction, path, traversed: movement.traversed };
    }

    private validate(command: MovementCommandV11): string | null {
        if (command.kind !== 'move' || !command.actionId || !command.unitId) return 'invalid_movement_command';
        if (this.battle.hasFinishedActionId(command.actionId)) return 'duplicate_action_id';
        const unit = this.battle.getUnits().find(u => u.unitId === command.unitId);
        if (!unit) return 'unknown_unit';
        if (unit.hp <= 0) return 'unit_dead';
        if (this.battle.getActiveActivationUnitId() !== command.unitId) return 'not_active_unit';
        if (this.battle.getActiveCast(command.unitId)) return 'cast_active';
        if (this.battle.getMovementCommandsLeft(command.unitId) <= 0) return 'no_movement_commands';
        if (!this.battle.checkPermission(command.unitId, ['move.voluntary']).allowed) return 'movement_forbidden';
        if (!command.destination || !Number.isSafeInteger(command.destination.x) ||
            !Number.isSafeInteger(command.destination.y)) return 'invalid_destination';
        if (unit.position.x === command.destination.x && unit.position.y === command.destination.y) {
            return 'same_destination';
        }
        return this.reachable(unit.unitId).some(t => t.destination.x === command.destination.x &&
            t.destination.y === command.destination.y) ? null : 'unreachable_destination';
    }

    private rejected(actionId: string, reasonCode: string): ScheduledMovementV11 {
        return { result: { actionId, status: 'rejected', reasonCode, committedChangeIds: [],
            stateRevision: this.battle.snapshot().revision }, transaction: null, path: [], traversed: [] };
    }
}
