import type { TacticalPlaytestControllerV11 } from '../../Battle/Engine/V11/TacticalPlaytestController';
import { createTacticalSceneViewState, type TacticalSceneViewState, type TacticalStage } from './TacticalViewState';

/** P1 stage observer. Does not mutate authoritative host or own a second battle phase.
 * P4-P6 will move phase enter/exit and state creation here after behavioral parity.
 */
export class TacticalSceneCoordinator {
    readonly viewState: TacticalSceneViewState = createTacticalSceneViewState();
    private host: TacticalPlaytestControllerV11 | null = null;
    private observedStage: TacticalStage | null = null;
    private phaseSource: (() => TacticalStage) | null = null;

    bind(host: TacticalPlaytestControllerV11, phaseSource?: () => TacticalStage): void {
        this.host = host;
        this.phaseSource = phaseSource ?? (() => host.getPhase());
        this.observedStage = this.phaseSource();
        this.viewState.mapPan.x = 0;
        this.viewState.mapPan.y = 0;
    }
    currentStage(): TacticalStage { return this.host ? (this.phaseSource?.() ?? this.host.getPhase()) : 'deployment'; }
    /** Returns transition only if the authority has actually changed phase. */
    observeTransition(): { from: TacticalStage; to: TacticalStage } | null {
        const next = this.currentStage();
        const old = this.observedStage;
        this.observedStage = next;
        return old && old !== next ? { from: old, to: next } : null;
    }
    dispose(): void { this.host = null; this.phaseSource = null; this.observedStage = null; }
}
