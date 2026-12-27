import type { TacticalStage } from './TacticalViewState';

/** P6 phase-local cleanup only; never mutates TacticalPlaytestControllerV11.
 * Preserves scene-level mapPan and user display preferences across stages.
 */
export interface TacticalLifecyclePorts {
    cancelGesture(): void;
    cancelPan(): void;
    resetPrediction(): void;
    resetDeployment(): void;
    resetBattleInteraction(): void;
    resetDetail(): void;
    clearInspection(): void;
}

export class TacticalSceneLifecycle {
    constructor(private readonly port: TacticalLifecyclePorts) {}

    /** Replacing the authoritative host invalidates every transient UI handle. */
    rebind(): void {
        this.port.cancelGesture();
        this.port.cancelPan();
        this.port.resetPrediction();
        this.port.resetDeployment();
        this.port.resetBattleInteraction();
        this.port.resetDetail();
        this.port.clearInspection();
    }

    /** Called once for each authority-observed stage transition. */
    transition(from: TacticalStage, to: TacticalStage): void {
        if (from === to) return;
        this.port.cancelGesture();
        this.port.cancelPan();
        this.port.resetPrediction();
        if (from === 'deployment') {
            this.port.resetDeployment();
            this.port.resetBattleInteraction();
            this.port.resetDetail();
            this.port.clearInspection();
        } else if (to === 'finished') {
            this.port.resetBattleInteraction();
            this.port.clearInspection();
        }
    }

    dispose(): void {
        this.port.cancelGesture();
        this.port.cancelPan();
        this.port.resetPrediction();
    }
}
