import type { BattleEventBatch, BattleReadModel } from '../../Battle/Session/contracts/BattleSessionTypes';
import type { MotionSemantic, SkillPresentationProfile } from './SkillPresentationRegistry';
import { SkillPresentationRegistry } from './SkillPresentationRegistry';
import {resolveDev1217Motion} from './Dev1217LabData';

export type BattlePlaybackMode = 'normal' | 'fast' | 'x1' | 'x3' | 'x5' | 'paused' | 'skip';
export const BATTLE_ANIMATION_RATES = [['normal',0.5],['x1',1],['fast',2],['x3',3],['x5',5]] as const;
export function battleAnimationRate(mode:BattlePlaybackMode):number { return BATTLE_ANIMATION_RATES.find(([key])=>key===mode)?.[1] ?? 0; }
export interface PresentationTile { readonly x: number; readonly y: number }
export type BattleEventVisual = 'move' | 'displaced' | 'reaction' | 'guard' | 'heal' | 'status' | 'death' | 'spawn' | 'withdraw' | 'interact' | 'terrain';
export interface DamageFeedback { readonly hpLost:number; readonly shieldAbsorbed:number; readonly critical:boolean; readonly prevented:boolean }
interface MotionContinuation { readonly unitId:string; readonly motion:MotionSemantic; readonly from:number; readonly to:number; readonly finish:boolean }
interface CueBase {
    readonly eventId: string; readonly sequence: number; readonly unitId: string;
    readonly tile: PresentationTile | null; readonly duration: number;
    readonly facingTile?: PresentationTile;
    readonly rootActionId?: string; readonly sourceUnitId?: string; readonly attackSkillId?:string;
    readonly motionEnd?: number; readonly continuation?: MotionContinuation;
    readonly feedback?: DamageFeedback; readonly returnTile?: PresentationTile;
}
export type BattlePresentationCue = CueBase & (
    | { readonly kind: 'cast' | 'impact'; readonly profile: SkillPresentationProfile; readonly motion: MotionSemantic; readonly visualElement: string | null }
    | { readonly kind: 'projectile'; readonly profile: SkillPresentationProfile; readonly motion: 'none'; readonly visualElement: string | null; readonly sourceTile: PresentationTile; readonly sourceUnitId:string }
    | { readonly kind: 'event'; readonly visual: BattleEventVisual; readonly motion: MotionSemantic; readonly label: string; readonly tone: 'good' | 'bad' | 'neutral'; readonly from?: PresentationTile; readonly teleport?: boolean; readonly eventSource: 'engine' | 'session' }
    | { readonly kind: 'damage'; readonly hpLost: number; readonly shieldAbsorbed: number; readonly critical: boolean;
        readonly prevented: boolean; readonly presentedWithImpact?: boolean }
);
/** A renderer receives only immutable cues and elapsed visual progress. Never a Session write port. */
export interface BattlePresentationSink {
    begin(cue: BattlePresentationCue): void;
    update(cue: BattlePresentationCue, progress: number): void;
    end(cue: BattlePresentationCue, next?: BattlePresentationCue): void;
    setMode(mode: BattlePlaybackMode): void;
    dispose(): void;
    reset?():void;
}
export class BattlePresentationDirector {
    private cursor: number;
    private sessionCursor = 0;
    private readonly visualPositions = new Map<string, PresentationTile>();
    /** During playback, hold each moving unit at its last presented tile, not its final authoritative tile. */
    positionFor(unitId: string, fallback: PresentationTile): PresentationTile { return this.visualPositions.get(unitId) ?? fallback; }
    private queue: BattlePresentationCue[] = [];
    private current: BattlePresentationCue | null = null;
    private elapsed = 0;
    private disposed = false;
    private mode: BattlePlaybackMode = 'normal';
    constructor(private readonly sessionId: string, initialEventCursor: number,
        private readonly sink: BattlePresentationSink, private readonly registry = new SkillPresentationRegistry(),
        private readonly onError: (error: unknown) => void = () => {}) {
        this.cursor = initialEventCursor;
    }
    get pendingCount(): number { return this.queue.length + (this.current ? 1 : 0); }
    get lastEventSequence(): number { return this.cursor; }
    get lastSessionSequence(): number { return this.sessionCursor; }
    /** Previously mounted terminal actors stay alive only until their visual cue finishes. */
    get retainedTerminalUnits(): ReadonlySet<string> {
        return new Set([...(this.current ? [this.current] : []), ...this.queue]
            .filter(c => c.kind === 'event' && (c.visual === 'death' || c.visual === 'withdraw')).map(c => c.unitId));
    }
    get playbackMode(): BattlePlaybackMode { return this.mode; }
    consume(batch: BattleEventBatch, before: BattleReadModel, after: BattleReadModel): void {
        // Replays/other sessions never auto-play past attacks. Cursor is seeded from the initial read model.
        if (this.disposed || batch.replay || batch.sessionId !== this.sessionId ||
            before.sessionId !== this.sessionId || after.sessionId !== this.sessionId) return;
        const positions = new Map<string, PresentationTile>();
        for (const u of after.units) positions.set(u.unitId, u.position);
        for (const u of before.units) positions.set(u.unitId, u.position);
        // V11 sequence space has gaps (Change records), so order, not consecutiveness, matters.
        const events=[...batch.engineEvents].sort((a,b)=>a.sequence-b.sequence);
        const templates=new Map<string,string>();
        for(const u of after.units)templates.set(u.unitId,u.templateId);
        for(const u of before.units)templates.set(u.unitId,u.templateId);
        const resolve=(skillId:string|undefined,sourceUnitId:string):SkillPresentationProfile=>resolveDev1217Motion(this.registry.resolve(skillId),templates.get(sourceUnitId),skillId);
        const queueStart=this.queue.length;
        // Evasion has no skillId. Only use an explicitly started, still-open cast or
        // known counter in the same root action; never infer from target or profession.
        const evasionSkill=(index:number,source:string):string|undefined=>{
            const root=events[index].rootActionId;
            if(!root||!source)return undefined;
            for(let j=index-1;j>=0;j--){const prior=events[j];if(prior.rootActionId!==root)break;
                if(prior.type==='reaction.executed'&&prior.payload.ownerUnitId===source&&prior.payload.reactionId.startsWith('rh.react.counter.'))return prior.payload.reactionId;
                if(prior.actorUnitId!==source)continue;
                if(prior.type==='skill.cast.started')return prior.payload.skillId;
                if(prior.type==='skill.cast.completed'||prior.type==='skill.cast.interrupted'||prior.type==='skill.cast.cancelled'||prior.type==='skill.cast.terminated'||prior.type==='skill.cast.fizzled')break;
            }return undefined;
        };
        for (let i=0;i<events.length;i++) {
            const e=events[i];
            if (e.sequence <= this.cursor) continue;
            this.cursor = e.sequence;
            if (e.type === 'unit.enter.tile' || e.type === 'unit.displaced') positions.set(e.payload.unitId, e.payload.to);
            if (this.mode === 'skip') continue;
            const base = (id: string, duration: number): CueBase => ({ eventId: e.eventId, sequence: e.sequence,
                unitId: id, rootActionId:e.rootActionId, tile: positions.has(id) ? Object.freeze({ ...positions.get(id)! }) : null, duration });
            let cue: BattlePresentationCue | undefined;
            if (e.type === 'skill.cast.started' && e.actorUnitId) {
                const profile = resolve(e.payload.skillId,e.actorUnitId);
                // Cast-start only carries the caster. Use the first matching committed hit in this root action, never a guessed target.
                let facingTile:PresentationTile|undefined;
                for(let j=i+1;j<events.length;j++){
                    const next=events[j];if(next.rootActionId!==e.rootActionId)break;
                    if(next.type==='skill.cast.started'&&next.actorUnitId===e.actorUnitId)break;
                    if((next.type==='hit.validated'&&next.payload.sourceUnitId===e.actorUnitId&&next.payload.skillId===e.payload.skillId)||(next.type==='attack.evaded'&&next.payload.sourceUnitId===e.actorUnitId&&evasionSkill(j,e.actorUnitId)===e.payload.skillId)){const t=positions.get(next.payload.targetUnitId);if(t)facingTile=Object.freeze({...t});break;}
                }
                cue = { ...base(e.actorUnitId, profile.castSeconds), facingTile, attackSkillId:e.payload.skillId, kind: 'cast', profile, motion: profile.casterMotion, visualElement: profile.palette === 'caster_effective' || profile.palette === 'neutral' ? null : profile.palette };
            } else if (e.type === 'hit.validated' || e.type === 'attack.evaded') {
                const attackSkillId=e.type==='hit.validated'?e.payload.skillId:evasionSkill(i,e.payload.sourceUnitId);
                const profile = resolve(attackSkillId,e.payload.sourceUnitId);
                const source=positions.get(e.payload.sourceUnitId),target=positions.get(e.payload.targetUnitId);
                if(profile.impactStyle==='arrow'&&source&&target&&(source.x!==target.x||source.y!==target.y)){
                    const distance=Math.hypot(target.x-source.x,target.y-source.y);
                    this.queue.push(Object.freeze({...base(e.payload.sourceUnitId,Math.min(.42,.14+.055*distance)),eventId:e.eventId+':projectile',kind:'projectile',attackSkillId,profile,motion:'none',visualElement:null,sourceTile:Object.freeze({...source}),sourceUnitId:e.payload.sourceUnitId,tile:Object.freeze({...target}),facingTile:Object.freeze({...target})}));
                }
                if(e.type==='hit.validated')cue = { ...base(e.payload.targetUnitId, profile.impactSeconds), sourceUnitId:e.payload.sourceUnitId, attackSkillId, facingTile:source?Object.freeze({...source}):undefined, kind: 'impact', profile, motion: profile.targetMotion, visualElement: profile.palette === 'caster_effective' ? e.payload.attackElement : profile.palette === 'neutral' ? null : profile.palette };
            } else if (e.type === 'damage.applied') {
                // Do not infer a skill/cast ID from damage: V11 does not always attach it.
                // The numerical feedback is exactly what authority committed (including shield/zero damage).
                cue = { ...base(e.payload.targetUnitId, .48), kind: 'damage', sourceUnitId:e.payload.sourceUnitId, hpLost: e.payload.hpLost,
                    shieldAbsorbed: e.payload.shieldAbsorbed, critical: !!e.payload.critical, prevented: !!e.payload.preventedBy };
            }
            const event = (id: string, visual: BattleEventVisual, motion: MotionSemantic, label: string,
                tone: 'good' | 'bad' | 'neutral' = 'neutral', duration = .32, from?: PresentationTile, tile?: PresentationTile): BattlePresentationCue =>
                ({ ...base(id, duration), ...(tile ? { tile: Object.freeze({...tile}) } : {}), kind: 'event', visual, motion, label, tone,
                    ...(from ? { from: Object.freeze({...from}) } : {}), eventSource: 'engine' });
            if (e.type === 'unit.enter.tile' || e.type === 'unit.displaced') {
                const forced = e.type === 'unit.displaced';
                cue = event(e.payload.unitId, forced ? 'displaced' : 'move', forced ? 'displaced' : 'move',
                    forced ? '位移' : '移动', 'neutral', forced ? .20 : .36, e.payload.from, e.payload.to);
                if (!this.visualPositions.has(e.payload.unitId)) this.visualPositions.set(e.payload.unitId, Object.freeze({...e.payload.from}));
                if (forced && e.payload.operation === 'TELEPORT') cue = {...cue, teleport:true} as BattlePresentationCue;
            } else if (e.type === 'healing.applied') {
                cue = event(e.payload.targetUnitId, 'heal', 'heal', '+' + e.payload.healed, 'good', .48);
            } else if (e.type === 'effect.applied' || e.type === 'effect.removed') {
                const name = e.payload.effectId;
                cue = event(e.payload.targetUnitId, 'status', 'status', (e.type === 'effect.applied' ? '状态获得 · ' : '状态移除 · ') + name, 'neutral');
            } else if (e.type === 'effect.application.blocked') {
                cue = event(e.payload.targetUnitId, 'status', 'none', '状态免疫', 'neutral');
            } else if (e.type === 'shield.changed' && e.payload.after > e.payload.before) {
                cue = event(e.payload.targetUnitId, 'guard', 'guard', '护盾 +' + (e.payload.after-e.payload.before), 'good');
            } else if (e.type === 'attack.evaded') {
                cue = {...event(e.payload.targetUnitId, 'reaction', 'none', '闪避', 'neutral'),sourceUnitId:e.payload.sourceUnitId,attackSkillId:evasionSkill(i,e.payload.sourceUnitId),facingTile:positions.get(e.payload.sourceUnitId)?Object.freeze({...positions.get(e.payload.sourceUnitId)!}):undefined};
            } else if (e.type === 'reaction.executed') {
                // A reaction announcement is not a second hit. The actual cast/hit/damage events own those visuals.
                const id = e.payload.reactionId;
                const guard = id === 'guard' || id === 'intercept' || id === 'rh.react.lorn.guard2' || id === 'rh.react.lorn.guard3';
                const counter = id === 'counter' || id === 'retaliate' || id === 'counterspell' || id.startsWith('rh.react.counter.');
                cue = event(e.payload.ownerUnitId, 'reaction', guard ? 'guard' : id.startsWith('rh.react.counter.') ? this.registry.resolve(id).casterMotion : 'reaction',
                    guard ? '护卫' : id === 'assist_counter' ? '协助' : counter ? '反击' : '反应 · ' + id);
                if(id.startsWith('rh.react.counter.')){cue={...cue,attackSkillId:id};const next=events.slice(i+1).find(n=>n.rootActionId===e.rootActionId&&((n.type==='hit.validated'&&n.payload.sourceUnitId===e.payload.ownerUnitId&&n.payload.skillId===id)||(n.type==='attack.evaded'&&n.payload.sourceUnitId===e.payload.ownerUnitId&&evasionSkill(events.indexOf(n),e.payload.ownerUnitId)===id)));if(next&&(next.type==='hit.validated'||next.type==='attack.evaded')){const t=positions.get(next.payload.targetUnitId);if(t)cue={...cue,facingTile:Object.freeze({...t})};}}
            } else if (e.type === 'reaction.intercepted') {
                cue = event(e.payload.guardUnitId, 'guard', 'guard', '护卫拦截', 'good', .32, undefined, e.payload.virtualPosition);
            } else if (e.type === 'unit.died') {
                cue = event(e.payload.targetUnitId, 'death', 'death', '战败', 'bad', .55);
            } else if (e.type === 'terrain.changed') {
                cue = event('', 'terrain', 'none', '地形变化', 'neutral', .32, undefined, { x:e.payload.x, y:e.payload.y });
            }
            if (cue) this.queue.push(Object.freeze(cue));
        }
        this.alignContact(queueStart);
        // Lifecycle records have their own sequence space, and are snapshot-derived. Append after engine events.
        for (const e of [...(batch.sessionEvents ?? [])].sort((a,b)=>a.sequence-b.sequence)) {
            if (e.sequence <= this.sessionCursor) continue;
            this.sessionCursor = e.sequence;
            if (this.mode === 'skip') continue;
            let row: {unitId: string; tile: PresentationTile | undefined; visual: BattleEventVisual; motion: MotionSemantic; label: string} | undefined;
            if (e.type === 'unit.spawned') row = {unitId:e.payload.unitId,tile:e.payload.position,visual:'spawn',motion:'spawn',label:'增援'};
            else if (e.type === 'unit.withdrawn') row = {unitId:e.payload.unitId,tile:positions.get(e.payload.unitId),visual:'withdraw',motion:'withdraw',label:'撤离'};
            else if (e.type === 'interaction.completed') row = {unitId:'',tile:after.interactables?.find(x=>x.id===e.payload.objectId)?.position ?? before.interactables?.find(x=>x.id===e.payload.objectId)?.position,visual:'interact',motion:'none',label:'互动完成'};
            if (row) this.queue.push(Object.freeze({...row, tile:row.tile ? Object.freeze({...row.tile}) : null, kind:'event', tone:'neutral', duration:.45, eventSource:'session', eventId:e.eventId, sequence:e.sequence}));
        }
    }
    /** Pair only adjacent visual cues from the same committed action and actor.
     * Non-adjacent/ambiguous damage stays independent; event order and IDs are preserved. */
    private alignContact(start:number):void {
        const q=this.queue;
        const same=(a:BattlePresentationCue,b:BattlePresentationCue)=>!!a.rootActionId&&a.rootActionId===b.rootActionId;
        for(let i=start;i+1<q.length;i++){
            const a=q[i],b=q[i+1];
            if(a.kind==='impact'&&b.kind==='damage'&&same(a,b)&&a.unitId===b.unitId&&a.sourceUnitId&&a.sourceUnitId===b.sourceUnitId){
                const feedback=Object.freeze({hpLost:b.hpLost,shieldAbsorbed:b.shieldAbsorbed,critical:b.critical,prevented:b.prevented});
                q[i]=Object.freeze({...a,feedback,duration:Math.max(a.duration,.36)});
                q[i+1]=Object.freeze({...b,presentedWithImpact:true,duration:.01});
            }
        }
        // A guard interception is a temporary visual location, not an engine move.
        // Only use it when the immediately following hit actually targets that guard.
        for(let i=start;i+1<q.length;i++){
            const guard=q[i];if(guard.kind!=='event'||guard.label!=='护卫拦截'||!guard.tile)continue;
            const flight=q[i+1].kind==='projectile',j=i+(flight?2:1),hit=q[j];
            if(!hit||hit.kind!=='impact'||!same(guard,hit)||hit.unitId!==guard.unitId||!hit.tile)continue;
            const home=hit.tile;
            q[i]=Object.freeze({...guard,from:home});
            if(flight)q[i+1]=Object.freeze({...q[i+1],tile:guard.tile,facingTile:guard.tile});
            q[j]=Object.freeze({...hit,tile:guard.tile,returnTile:home});
        }
        for(let i=start;i+1<q.length;i++){
            const a=q[i];
            if(!(a.kind==='cast'||(a.kind==='event'&&a.visual==='reaction'&&a.label==='反击'))||a.motion==='none')continue;
            // A guard announcement/interception can occur between release and impact.
            // Other reactions or status events are not reordered or guessed.
            let j=i+1;
            while(j<q.length&&same(a,q[j])&&q[j].kind==='event'&&['护卫','护卫拦截'].includes((q[j] as Extract<BattlePresentationCue,{kind:'event'}>).label))j++;
            const b=q[j];if(!b||!same(a,b)||b.sourceUnitId!==a.unitId)continue;
            const contact=(c:BattlePresentationCue)=>c.kind==='impact'||(c.kind==='event'&&c.label==='闪避');
            const target=b.kind==='projectile'?q[j+1]:b;
            if(!target||!contact(target)||!same(a,target)||target.sourceUnitId!==a.unitId||!a.attackSkillId||a.attackSkillId!==target.attackSkillId||target.unitId===a.unitId)continue;
            // Hero attack keys peak at 60%, cast at 50%; enemy attack/cast at 58%.
            const peak=a.kind==='cast'&&a.profile.id.startsWith('story.')?.58:a.motion==='cast'?.5:.6;
            q[i]=Object.freeze({...a,motionEnd:peak,duration:a.duration*peak});
            const follow=(from:number,to:number,finish:boolean)=>Object.freeze({unitId:a.unitId,motion:a.motion,from,to,finish});
            for(let k=i+1;k<j;k++)q[k]=Object.freeze({...q[k],continuation:follow(peak,peak,false)});
            if(b.kind==='projectile')q[j]=Object.freeze({...b,continuation:follow(peak,peak,false)});
            const k=b.kind==='projectile'?j+1:j;
            q[k]=Object.freeze({...target,continuation:follow(peak,1,true)});
        }
    }
    private safe(run: () => void): void {
        try { run(); } catch (error) { try { this.onError(error); } catch { /* diagnostics cannot stop playback */ } }
    }
    tick(dt: number): void {
        if (this.disposed || this.mode === 'paused' || this.mode === 'skip') return;
        let remaining = Math.max(0, Math.min(Number.isFinite(dt) ? dt : 0, .25)) * battleAnimationRate(this.mode);
        // Consume elapsed time across boundaries without depending on animation callbacks.
        while (this.current || this.queue.length) {
            if (!this.current) {
                this.current = this.queue.shift()!; this.elapsed = 0;
                const cue = this.current;
                if (cue.kind === 'event' && cue.from) this.visualPositions.set(cue.unitId, cue.from);
                this.safe(() => this.sink.begin(cue));
            }
            const cue = this.current;
            // One visual clock controls movement, contact, projectiles, recovery and death.
            const used = Math.min(remaining, cue.duration - this.elapsed);
            this.elapsed += used; remaining -= used;
            const progress = Math.min(1, this.elapsed / cue.duration);
            if (cue.kind === 'event' && cue.from && cue.tile) {
                const t = cue.teleport ? (progress < .5 ? 0 : 1) : progress;
                this.visualPositions.set(cue.unitId, Object.freeze({x:cue.from.x+(cue.tile.x-cue.from.x)*t,y:cue.from.y+(cue.tile.y-cue.from.y)*t}));
            }
            if(cue.returnTile&&cue.tile){const t=Math.max(0,(progress-.55)/.45);this.visualPositions.set(cue.unitId,Object.freeze({x:cue.tile.x+(cue.returnTile.x-cue.tile.x)*t,y:cue.tile.y+(cue.returnTile.y-cue.tile.y)*t}));}
            this.safe(() => this.sink.update(cue, progress));
            if (this.elapsed + 1e-8 < cue.duration) break;
            this.current = null; this.elapsed = 0; this.safe(() => this.sink.end(cue, this.queue[0]));
            if (!this.queue.length) this.visualPositions.clear();
            if (remaining <= 0) break;
        }
    }
    setPlaybackMode(mode: BattlePlaybackMode): void {
        if (this.disposed) return;
        this.mode = mode;
        this.safe(() => this.sink.setMode(mode));
        if (mode === 'skip') this.clear();
    }
    resetCheckpoint(engineSequence:number,sessionSequence:number):void {
        if(this.disposed)return;this.clear();this.safe(()=>this.sink.reset?.());this.cursor=engineSequence;this.sessionCursor=sessionSequence;
    }
    private clear(): void {
        const cue = this.current; this.current = null; this.queue = []; this.elapsed = 0; this.visualPositions.clear();
        if (cue) this.safe(() => this.sink.end(cue));
    }
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true; this.clear(); this.safe(() => this.sink.dispose());
    }
}
