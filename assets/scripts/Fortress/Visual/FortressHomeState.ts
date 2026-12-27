/**
 * Stage C4: projection-only home presenter.
 *
 * The accepted Stage B.2 HomeView remains untouched for rollback. In Stage C,
 * the editor-authored city prefab owns region hotspots, the three chrome prefabs
 * own their buttons, and the toast prefab owns feedback. This class creates NO
 * Cocos nodes (including hidden placeholders) and retains the original single
 * projection/time-source contract for lists, details, tech and the HUD.
 */
import type { FortressContent, FortressProjection, FortressSnapshot, HotspotsDocument } from '../FortressContracts';
import { createFortressProjection } from '../Simulation/FortressProjection';

const HUD_REFRESH_INTERVAL_SEC = 1;

export interface FortressHomeState {
    readonly projection: FortressProjection;
    tick(dt: number, nowMs: number): void;
    setSnapshot(snapshot: FortressSnapshot, nowMs: number): void;
    showToast(message: string): void;
    setPendingCount(count: number): void;
    destroy(): void;
}

export function createFortressHomeState(
    hotspots: HotspotsDocument,
    snapshot: FortressSnapshot,
    content: FortressContent,
    nowMs: number,
    onToast: (message: string) => void,
): FortressHomeState {
    let currentSnapshot = snapshot;
    let projection = createFortressProjection(snapshot, content, hotspots, nowMs);
    let elapsed = 0;
    let destroyed = false;
    return {
        get projection(): FortressProjection { return projection; },
        tick(dt, currentTime): void {
            if (destroyed) return;
            elapsed += dt;
            if (elapsed < HUD_REFRESH_INTERVAL_SEC) return;
            elapsed %= HUD_REFRESH_INTERVAL_SEC;
            // Same authoritative snapshot, newly injected clock. This keeps
            // countdowns and idle-claimable states live without a new response.
            projection = createFortressProjection(currentSnapshot, content, hotspots, currentTime);
        },
        setSnapshot(next, currentTime): void {
            if (destroyed) return;
            currentSnapshot = next;
            elapsed = 0;
            projection = createFortressProjection(next, content, hotspots, currentTime);
        },
        showToast(message): void { if (!destroyed) onToast(message); },
        // Stage C's queue label is bound from the client pending count directly.
        setPendingCount(_count): void {},
        destroy(): void { destroyed = true; },
    };
}
