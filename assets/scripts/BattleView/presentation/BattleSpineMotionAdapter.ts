import type { MotionSemantic } from './SkillPresentationRegistry';
import { battleAnimationRate, type BattlePlaybackMode } from './BattlePresentationDirector';

/** Structural subset of Cocos 3.8 sp.Skeleton. No runtime/asset assumed in a headless test. */
export interface BattleSpineSkeleton {
    paused: boolean;
    timeScale: number;
    findAnimation(name: string): unknown;
    seekProgress?(progress:number):void;
    setAnimation(trackIndex: number, name: string, loop: boolean): unknown;
}
export interface BattleMotionHandle {
    play(semantic: MotionSemantic): boolean;
    seekProgress?(progress:number):void;
    stop(): void;
    setMode(mode: BattlePlaybackMode): void;
    dispose(): void;
}
/** Wrap a mounted sp.Skeleton. Model-specific mappings belong to the character asset profile. */
export class BattleSpineMotionAdapter implements BattleMotionHandle {
    private disposed = false;
    private active = false;
    private entry: {trackTime:number;timeScale:number;animationStart:number;animationEnd:number}|null=null;
    private readonly originalPaused: boolean;
    private readonly originalSpeed: number;
    constructor(private readonly skeleton: BattleSpineSkeleton,
        private readonly motions: Readonly<Partial<Record<MotionSemantic | 'idle', string>>>,
        private readonly release: () => void = () => {}) {
        this.originalPaused = skeleton.paused; this.originalSpeed = skeleton.timeScale;
    }
    play(semantic: MotionSemantic): boolean {
        if (this.disposed) return false;
        try {
            const name = this.motions[semantic] || this.motions[semantic === 'attack_heavy' ? 'attack' : semantic === 'hit_heavy' ? 'hit' : semantic];
            if (!name || !this.skeleton.findAnimation(name)) return false;
            const result=this.skeleton.setAnimation(0,name,semantic==='move') as typeof this.entry;
            this.entry=result&&[result.trackTime,result.timeScale,result.animationStart,result.animationEnd].every(Number.isFinite)&&result.animationEnd>result.animationStart?result:null;
            this.active=true;return true;
        } catch { return false; }
    }
    seekProgress(progress:number):void {
        if(this.disposed||!this.active)return;
        if(this.skeleton.seekProgress){this.skeleton.seekProgress(progress);return;}
        if(this.entry)try{this.entry.timeScale=0;this.entry.trackTime=Math.max(0,Math.min(1,progress))*(this.entry.animationEnd-this.entry.animationStart);}catch{this.entry=null;}
    }
    stop(): void {
        if (this.disposed || !this.active) return;
        this.active = false;this.entry=null;
        try { const idle = this.motions.idle; if (idle && this.skeleton.findAnimation(idle)) this.skeleton.setAnimation(0, idle, true); }
        catch { /* asset disappeared; no combat consequence */ }
    }
    setMode(mode: BattlePlaybackMode): void {
        if (this.disposed) return;
        try { this.skeleton.paused = mode === 'paused'; this.skeleton.timeScale = this.originalSpeed * (mode === 'paused' || mode === 'skip' ? 0.5 : battleAnimationRate(mode)); }
        catch { /* invalid render instance */ }
    }
    dispose(): void {
        if (this.disposed) return;
        this.stop(); this.disposed = true;
        try { this.skeleton.paused = this.originalPaused; this.skeleton.timeScale = this.originalSpeed; } catch {}
        this.release();
    }
}
