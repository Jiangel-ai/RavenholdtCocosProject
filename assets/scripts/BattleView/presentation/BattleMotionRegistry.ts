import type { BattleMotionHandle } from './BattleSpineMotionAdapter';
import type { MotionSemantic } from './SkillPresentationRegistry';
import type { BattlePlaybackMode } from './BattlePresentationDirector';

/** Ownership registry: mounted character renderer registers by stable V11 unit ID, never display name. */
export class BattleMotionRegistry {
    private readonly actors = new Map<string, BattleMotionHandle>();
    private mode: BattlePlaybackMode = 'normal';
    register(unitId: string, handle: BattleMotionHandle): () => void {
        const old = this.actors.get(unitId);
        if (old && old !== handle) this.safe(() => old.dispose());
        this.actors.set(unitId, handle); this.safe(() => handle.setMode(this.mode));
        return () => { if (this.actors.get(unitId) === handle) {
            this.actors.delete(unitId); this.safe(() => handle.dispose());
        } };
    }
    play(unitId: string, motion: MotionSemantic): boolean {
        try { return this.actors.get(unitId)?.play(motion) ?? false; } catch { return false; }
    }
    seekProgress(unitId:string,progress:number):void { this.safe(()=>this.actors.get(unitId)?.seekProgress?.(progress)); }
    stop(unitId: string): void { this.safe(() => this.actors.get(unitId)?.stop()); }
    stopAll():void { for(const handle of this.actors.values())this.safe(()=>handle.stop()); }
    setMode(mode: BattlePlaybackMode): void {
        this.mode = mode; for (const handle of this.actors.values()) this.safe(() => handle.setMode(mode));
    }
    dispose(): void {
        for (const handle of this.actors.values()) this.safe(() => handle.dispose());
        this.actors.clear(); this.mode = 'normal';
    }
    private safe(run: () => unknown): void { try { run(); } catch { /* no combat write path */ } }
}
