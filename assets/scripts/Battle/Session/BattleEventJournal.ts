import type { BattleEventV11 } from '../Engine/V11/Contracts';
import type {
    BattleEventBatch, BattleSessionLifecycleDraft, BattleSessionLifecycleEvent,
} from './contracts/BattleSessionTypes';
import { cloneSessionDto, deepFreezeSessionDto } from './contracts/BattleSessionTypes';

export interface BattleEventJournalOptions {
    readonly onListenerError?: (error: unknown) => void;
}

/**
 * In-memory event journal. The engine cursor is max(BattleSnapshotV11.events[].sequence),
 * never BattleSnapshotV11.sequence (which is shared by Changes and Events).
 */
export class BattleEventJournal {
    private engineCursor = 0;
    private sessionCursor = 0;
    private batchCursor = 0;
    private latestRevision = 0;
    private readonly seenEngineEventIds = new Set<string>();
    private readonly engineHistory: BattleEventV11[] = [];
    private readonly listeners = new Set<(batch: BattleEventBatch) => void>();
    private disposed = false;

    constructor(readonly sessionId: string, initialEvents: readonly BattleEventV11[] = [],
        private readonly options: BattleEventJournalOptions = {}, initialRevision = 0) {
        this.latestRevision = initialRevision;
        const sorted = [...initialEvents].sort((a, b) => a.sequence - b.sequence);
        for (const event of sorted) {
            if (this.seenEngineEventIds.has(event.eventId)) continue;
            this.seenEngineEventIds.add(event.eventId);
            this.engineHistory.push(cloneSessionDto(event));
            this.engineCursor = Math.max(this.engineCursor, event.sequence);
        }
    }

    get lastEventSequence(): number { return this.engineCursor; }
    get lastSessionSequence(): number { return this.sessionCursor; }

    append(snapshotEvents: readonly BattleEventV11[], lifecycle: readonly BattleSessionLifecycleDraft[], revision: number): BattleEventBatch | null {
        this.assertActive();
        this.latestRevision = revision;
        const fresh = snapshotEvents.filter(event => event.sequence > this.engineCursor && !this.seenEngineEventIds.has(event.eventId))
            .sort((a, b) => a.sequence - b.sequence);
        for (const event of fresh) {
            this.seenEngineEventIds.add(event.eventId);
            this.engineHistory.push(cloneSessionDto(event));
            this.engineCursor = Math.max(this.engineCursor, event.sequence);
        }
        const sessionEvents: BattleSessionLifecycleEvent[] = lifecycle.map(row => ({
            ...cloneSessionDto(row),
            eventId: this.sessionId + ':session-event:' + (++this.sessionCursor),
            sequence: this.sessionCursor,
        }));
        if (!fresh.length && !sessionEvents.length) return null;
        const batch: BattleEventBatch = {
            sessionId: this.sessionId,
            batchId: this.sessionId + ':batch:' + (++this.batchCursor),
            revision,
            engineRange: fresh.length ? { fromSequence: fresh[0].sequence, toSequence: fresh[fresh.length - 1].sequence } : null,
            engineEvents: fresh,
            sessionEvents,
        };
        return deepFreezeSessionDto(batch);
    }

    publish(batch: BattleEventBatch): void {
        this.assertActive();
        for (const listener of [...this.listeners]) {
            try { listener(batch); } catch (error) { this.options.onListenerError?.(error); }
        }
    }

    subscribe(listener: (batch: BattleEventBatch) => void, afterEventSequence?: number): () => void {
        this.assertActive();
        this.listeners.add(listener);
        if (afterEventSequence !== undefined) {
            if (!Number.isSafeInteger(afterEventSequence) || afterEventSequence < 0) {
                this.listeners.delete(listener);
                throw Error('INVALID_EVENT_CURSOR');
            }
            const replayEvents = this.engineHistory.filter(event => event.sequence > afterEventSequence)
                .sort((a, b) => a.sequence - b.sequence);
            if (replayEvents.length) {
                const replay: BattleEventBatch = deepFreezeSessionDto({
                    sessionId: this.sessionId,
                    batchId: this.sessionId + ':replay:' + afterEventSequence + ':' + replayEvents[0].sequence + ':' + replayEvents[replayEvents.length - 1].sequence,
                    revision: this.latestRevision,
                    engineRange: { fromSequence: replayEvents[0].sequence, toSequence: replayEvents[replayEvents.length - 1].sequence },
                    engineEvents: replayEvents,
                    sessionEvents: [],
                    replay: true as const,
                });
                try { listener(replay); } catch (error) { this.options.onListenerError?.(error); }
            }
        }
        return () => this.listeners.delete(listener);
    }

    dispose(): void {
        this.disposed = true;
        this.listeners.clear();
        this.engineHistory.length = 0;
        this.seenEngineEventIds.clear();
    }

    private assertActive(): void {
        if (this.disposed) throw Error('BATTLE_EVENT_JOURNAL_DISPOSED');
    }
}
