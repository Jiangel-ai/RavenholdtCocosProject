import type { TacticalPoint } from './TacticalGeometry';
import type { TacticalSceneViewState } from '../core/TacticalViewState';

/** P3 pan gesture only. Authority for pan is scene-level view state, never grid data. */
export class TacticalMapPanController {
    private startPoint: TacticalPoint | null = null;
    private origin: TacticalPoint = { x: 0, y: 0 };
    private moved = false;
    private cancelled = false;
    constructor(private readonly scene: TacticalSceneViewState,
        private readonly getViewport: () => { width: number; height: number },
        private readonly onPanChanged: (pan: TacticalPoint) => void) {}

    get isActive(): boolean { return this.startPoint !== null; }
    get hasMoved(): boolean { return this.moved; }
    get wasCancelled(): boolean { return this.cancelled; }
    get pan(): TacticalPoint { return this.scene.mapPan; }
    start(at: TacticalPoint): void {
        this.startPoint = { ...at };
        this.origin = { ...this.scene.mapPan };
        this.moved = false;
        this.cancelled = false;
    }
    move(to: TacticalPoint): void {
        if (!this.startPoint) return;
        const dx = to.x - this.startPoint.x, dy = to.y - this.startPoint.y;
        if (!this.moved && Math.hypot(dx, dy) >= 8) this.moved = true;
        if (this.moved) this.set(this.origin.x + dx, this.origin.y + dy);
    }
    end(): boolean {
        const active = this.isActive;
        this.startPoint = null;
        // Preserve moved flag until the source's TOUCH_END has consumed it.
        return active;
    }
    cancel(): void { this.startPoint = null; this.moved = false; this.cancelled = true; }
    set(x: number, y: number): void {
        const { width, height } = this.getViewport();
        const maxX = width * .42, maxY = height * .42;
        this.scene.mapPan.x = Math.max(-maxX, Math.min(maxX, x));
        this.scene.mapPan.y = Math.max(-maxY, Math.min(maxY, y));
        this.onPanChanged(this.scene.mapPan);
    }
    reset(): void { this.cancel(); this.set(0, 0); }
}
