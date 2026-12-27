import type { BattleEventV11 } from '../Engine/V11/Contracts';
import type { TacticalDraftV11, TacticalPlaytestControllerV11 } from '../Engine/V11/TacticalPlaytestController';
import { BattleEventJournal } from './BattleEventJournal';
import { BattleReadModelProjector } from './BattleReadModelProjector';
import type {
    BattleCommitReceipt, BattleEventBatch, BattleIntent, BattlePreview, BattleReadModel,
    BattleSessionLifecycleDraft, BattleSessionPort, BattleSessionSubscribeOptions, BattleSessionUpdate,
} from './contracts/BattleSessionTypes';
import { cloneSessionDto, deepFreezeSessionDto } from './contracts/BattleSessionTypes';

interface PendingPreview {
    readonly draft: TacticalDraftV11;
    readonly preview: BattlePreview;
}

let localSessionOrdinal = 0;

export interface TacticalV11SessionAdapterOptions {
    readonly sessionId?: string;
    readonly onListenerError?: (error: unknown) => void;
    readonly maxPendingPreviews?: number;
}

/** Local V11 implementation of the UI-facing BattleSessionPort. */
export class TacticalV11SessionAdapter implements BattleSessionPort {
    readonly sessionId: string;
    private readonly projector: BattleReadModelProjector;
    private readonly journal: BattleEventJournal;
    private readonly pendingPreviews = new Map<string, PendingPreview>();
    private readonly stateListeners = new Set<(update: BattleSessionUpdate) => void>();
    private previewCursor = 0;
    private disposed = false;
    private latestReadModel: BattleReadModel;
    private readonly maxPendingPreviews: number;
    private readonly onListenerError?: (error: unknown) => void;

    constructor(private readonly host: TacticalPlaytestControllerV11, options: TacticalV11SessionAdapterOptions = {}) {
        this.sessionId = options.sessionId ?? 'local:' + host.scenarioId + ':' + host.playerTeamId + ':' + (++localSessionOrdinal);
        this.maxPendingPreviews = Math.max(1, options.maxPendingPreviews ?? 32);
        this.onListenerError = options.onListenerError;
        this.projector = new BattleReadModelProjector(host, this.sessionId);
        const initial = this.projector.capture();
        this.latestReadModel = initial.readModel;
        this.journal = new BattleEventJournal(this.sessionId, initial.snapshot?.events ?? [],
            { onListenerError: options.onListenerError }, initial.readModel.revision);
    }

    getReadModel(): BattleReadModel {
        this.assertActive();
        return this.projector.capture().readModel;
    }

    async startBattle(): Promise<BattleReadModel> {
        this.assertActive();
        const before = this.latestReadModel;
        this.host.startBattle();
        const after = this.projector.capture();
        const lifecycle: BattleSessionLifecycleDraft[] = [
            { type: 'battle.started', payload: { scenarioId: after.readModel.scenarioId } },
            ...this.diffLifecycle(before, after.readModel),
        ];
        this.pendingPreviews.clear();
        this.publishUpdate(before, after.readModel, after.snapshot?.events ?? [], lifecycle, 'battle.started');
        return after.readModel;
    }

    async preview(intent: BattleIntent): Promise<BattlePreview> {
        this.assertActive();
        const draft = this.host.plan(intent.unitId, intent.kind, {
            ...(intent.kind === 'cast' ? { skillId: intent.skillId, target: intent.target } : {}),
            ...(intent.kind === 'move' ? { destination: intent.destination } : {}),
            ...(intent.kind === 'interact' ? { objectId: intent.objectId, interactionActionId: intent.interactionActionId } : {}),
            ...('destination' in intent && intent.destination ? { destination: intent.destination } : {}),
            ...('autoApproach' in intent && intent.autoApproach ? { autoApproach: true } : {}),
        });
        const previewId = this.sessionId + ':preview:' + (++this.previewCursor);
        const preview: BattlePreview = deepFreezeSessionDto({
            previewId,
            sessionId: this.sessionId,
            baseRevision: draft.revision,
            unitId: draft.heroId,
            kind: draft.kind,
            valid: draft.valid,
            description: draft.description,
            ...(draft.valid ? {} : { reasonCode: 'V11_PREVIEW_REJECTED' }),
            ...(draft.skillId ? { skillId: draft.skillId } : {}),
            ...(draft.target ? { target: cloneSessionDto(draft.target) } : {}),
            ...(draft.objectId ? { objectId: draft.objectId } : {}),
            ...(draft.interactionActionId ? { interactionActionId: draft.interactionActionId } : {}),
            ...(draft.action?.transaction ? { reactionSummary: {
                evadeCount: draft.action.transaction.emittedEvents.filter(event => event.type === 'attack.evaded').length,
                interceptedUnitIds: draft.action.transaction.emittedEvents.flatMap(event =>
                    event.type === 'reaction.intercepted' ? [event.payload.guardUnitId] : []),
            } } : {}),
            ...(draft.destination ? { destination: cloneSessionDto(draft.destination) } : {}),
            movement: draft.movement ? {
                path: cloneSessionDto(draft.movement.path),
                traversed: cloneSessionDto(draft.movement.traversed),
                status: draft.movement.result.status,
                ...(draft.movement.result.reasonCode ? { reasonCode: draft.movement.result.reasonCode } : {}),
            } : null,
            action: draft.action ? {
                actionId: draft.action.result.actionId,
                status: draft.action.result.status,
                ...(draft.action.result.castId ? { castId: draft.action.result.castId } : {}),
                ...(draft.action.result.reasonCode ? { reasonCode: draft.action.result.reasonCode } : {}),
            } : null,
            ...(draft.forecast ? { forecast: cloneSessionDto(draft.forecast) } : {}),
        });
        this.pendingPreviews.set(previewId, { draft, preview });
        while (this.pendingPreviews.size > this.maxPendingPreviews) {
            const oldest = this.pendingPreviews.keys().next().value as string | undefined;
            if (!oldest) break;
            this.pendingPreviews.delete(oldest);
        }
        return preview;
    }

    cancelPreview(previewId: string): void {
        this.assertActive();
        this.pendingPreviews.delete(previewId);
    }

    async commit(previewId: string): Promise<BattleCommitReceipt> {
        this.assertActive();
        const pending = this.pendingPreviews.get(previewId);
        if (!pending) return this.receipt('stale', false, 'PREVIEW_NOT_FOUND_OR_CONSUMED', null);
        // Consume before validation/execution: a token is never reusable, including on rejection.
        this.pendingPreviews.delete(previewId);
        if (!pending.preview.valid) return this.receipt('rejected', false, pending.preview.reasonCode ?? 'PREVIEW_INVALID', null);
        const beforeCapture = this.projector.capture();
        const before = beforeCapture.readModel;
        if (before.revision !== pending.preview.baseRevision) {
            this.pendingPreviews.clear();
            const previous = this.latestReadModel;
            const batch = this.publishUpdate(previous, before, beforeCapture.snapshot?.events ?? [],
                this.diffLifecycle(previous, before), 'battle.committed');
            return deepFreezeSessionDto({ status: 'stale', accepted: false, reasonCode: 'PREVIEW_REVISION_STALE',
                revision: before.revision, readModel: before, eventBatch: batch });
        }
        try {
            const accepted = this.host.commit(pending.draft);
            const afterCapture = this.projector.capture();
            this.pendingPreviews.clear();
            const lifecycle = this.diffLifecycle(before, afterCapture.readModel);
            const batch = this.publishUpdate(before, afterCapture.readModel, afterCapture.snapshot?.events ?? [], lifecycle,
                'battle.committed');
            if (accepted) return deepFreezeSessionDto({ status: 'committed', accepted: true,
                revision: afterCapture.readModel.revision, readModel: afterCapture.readModel, eventBatch: batch });
            const stale = afterCapture.readModel.revision !== before.revision;
            return deepFreezeSessionDto({ status: stale ? 'stale' : 'rejected', accepted: false,
                reasonCode: stale ? 'V11_DRAFT_STALE' : 'V11_COMMIT_REJECTED',
                revision: afterCapture.readModel.revision, readModel: afterCapture.readModel, eventBatch: batch });
        } catch (error) {
            // V11 may commit a movement transaction before a later action is rejected/throws.
            // Always resample and publish any authoritative changes before returning an error.
            const afterCapture = this.projector.capture();
            this.pendingPreviews.clear();
            const lifecycle = this.diffLifecycle(before, afterCapture.readModel);
            const batch = this.publishUpdate(before, afterCapture.readModel, afterCapture.snapshot?.events ?? [], lifecycle,
                'battle.committed');
            const changed = afterCapture.readModel.revision !== before.revision || !!batch;
            return deepFreezeSessionDto({ status: changed ? 'error' : 'rejected', accepted: false,
                reasonCode: error instanceof Error ? error.message : String(error),
                revision: afterCapture.readModel.revision, readModel: afterCapture.readModel, eventBatch: batch });
        }
    }

    async endActivation(unitId: string): Promise<BattleCommitReceipt> {
        this.assertActive();
        const beforeCapture = this.projector.capture();
        const before = beforeCapture.readModel;
        try {
            const accepted = this.host.endHero(unitId);
            const afterCapture = this.projector.capture();
            this.pendingPreviews.clear();
            const lifecycle = this.diffLifecycle(before, afterCapture.readModel);
            const batch = this.publishUpdate(before, afterCapture.readModel, afterCapture.snapshot?.events ?? [], lifecycle,
                'activation.ended');
            if (accepted) return deepFreezeSessionDto({ status: 'committed', accepted: true,
                revision: afterCapture.readModel.revision, readModel: afterCapture.readModel, eventBatch: batch });
            return deepFreezeSessionDto({ status: 'rejected', accepted: false, reasonCode: 'V11_END_ACTIVATION_REJECTED',
                revision: afterCapture.readModel.revision, readModel: afterCapture.readModel, eventBatch: batch });
        } catch (error) {
            const afterCapture = this.projector.capture();
            this.pendingPreviews.clear();
            const lifecycle = this.diffLifecycle(before, afterCapture.readModel);
            const batch = this.publishUpdate(before, afterCapture.readModel, afterCapture.snapshot?.events ?? [], lifecycle,
                'activation.ended');
            return deepFreezeSessionDto({ status: batch ? 'error' : 'rejected', accepted: false,
                reasonCode: error instanceof Error ? error.message : String(error),
                revision: afterCapture.readModel.revision, readModel: afterCapture.readModel, eventBatch: batch });
        }
    }

    subscribe(listener: (update: BattleSessionUpdate) => void, options: BattleSessionSubscribeOptions = {}): () => void {
        this.assertActive();
        const stateListener = (update: BattleSessionUpdate): void => {
            try { listener(update); } catch (error) {
                try { this.onListenerError?.(error); } catch { /* diagnostics must not break session delivery */ }
            }
        };
        const unsubscribeEvents = this.journal.subscribe(batch => stateListener({ kind: 'events', batch }), options.afterEventSequence);
        this.stateListeners.add(stateListener);
        return () => { this.stateListeners.delete(stateListener); unsubscribeEvents(); };
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.pendingPreviews.clear();
        this.stateListeners.clear();
        this.journal.dispose();
    }

    private publishUpdate(before: BattleReadModel, after: BattleReadModel, snapshotEvents: readonly BattleEventV11[],
        lifecycle: readonly BattleSessionLifecycleDraft[], reason: 'battle.started' | 'battle.committed' | 'activation.ended'): BattleEventBatch | null {
        const batch = this.journal.append(snapshotEvents, lifecycle, after.revision);
        this.latestReadModel = after;
        if (batch) this.journal.publish(batch);
        if (JSON.stringify(before) !== JSON.stringify(after)) {
            const update: BattleSessionUpdate = deepFreezeSessionDto({ kind: 'state', reason, readModel: after });
            for (const listener of [...this.stateListeners]) {
                try { listener(update); } catch { /* isolate presentation listeners */ }
            }
        }
        return batch;
    }

    private diffLifecycle(before: BattleReadModel, after: BattleReadModel): BattleSessionLifecycleDraft[] {
        const events: BattleSessionLifecycleDraft[] = [];
        if (before.phase !== after.phase) events.push({ type: 'phase.changed', payload: { from: before.phase, to: after.phase } });
        const oldUnits = new Map(before.units.map(unit => [unit.unitId, unit]));
        for (const unit of after.units) {
            const previous = oldUnits.get(unit.unitId);
            if (!previous) continue;
            if (previous.activationStatus !== unit.activationStatus) events.push({ type: 'activation.status.changed',
                payload: { unitId: unit.unitId, from: previous.activationStatus, to: unit.activationStatus } });
            if (previous.storyPresence === 'dormant' && unit.storyPresence === null) events.push({ type: 'unit.spawned',
                payload: { unitId: unit.unitId, teamId: unit.teamId, position: unit.position } });
            if (previous.storyPresence !== 'withdrawn' && unit.storyPresence === 'withdrawn') events.push({ type: 'unit.withdrawn',
                payload: { unitId: unit.unitId } });
        }
        for (const object of after.interactables) {
            const previous = before.interactables.find(row => row.id === object.id);
            if (!previous) continue;
            for (const action of object.actions) {
                const oldAction = previous.actions.find(row => row.id === action.id);
                if (action.completed && !oldAction?.completed) events.push({ type: 'interaction.completed',
                    payload: { objectId: object.id, actionId: action.id } });
            }
        }
        if (before.outcome !== after.outcome) events.push({ type: 'battle.outcome.changed',
            payload: { from: before.outcome, to: after.outcome } });
        // A removed unit is not synthesized as a withdrawal; explicit presence transitions own that event.
        return events;
    }

    private receipt(status: BattleCommitReceipt['status'], accepted: boolean, reasonCode: string,
        eventBatch: BattleEventBatch | null): BattleCommitReceipt {
        const readModel = this.getReadModel();
        return deepFreezeSessionDto({ status, accepted, reasonCode, revision: readModel.revision, readModel, eventBatch });
    }

    private assertActive(): void {
        if (this.disposed) throw Error('BATTLE_SESSION_DISPOSED');
    }
}
