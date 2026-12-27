import { TacticalPlaytestControllerV11 } from '../assets/scripts/Battle/Engine/V11/TacticalPlaytestController';
import { TacticalV11SessionAdapter } from '../assets/scripts/Battle/Session/TacticalV11SessionAdapter';
import { BattleInteractionController } from '../assets/scripts/BattleView/combat/BattleInteractionController';
import { BattlePresentationDirector, type BattlePresentationCue, type BattlePlaybackMode, type BattlePresentationSink } from '../assets/scripts/BattleView/presentation/BattlePresentationDirector';
import { BattleMotionRegistry } from '../assets/scripts/BattleView/presentation/BattleMotionRegistry';
import { BattleSpineMotionAdapter } from '../assets/scripts/BattleView/presentation/BattleSpineMotionAdapter';
import { SkillPresentationRegistry } from '../assets/scripts/BattleView/presentation/SkillPresentationRegistry';
import type { BattleEventBatch } from '../assets/scripts/Battle/Session/contracts/BattleSessionTypes';
import type { TacticalFeaturePort } from '../assets/scripts/BattleView/core/TacticalFeaturePort';

declare function require(id: string): any;
declare function setImmediate(callback: () => void): void;
declare const process: { exitCode?: number };
const fs = require('fs');
const originalPack = JSON.parse(fs.readFileSync('assets/resources/v11packs/story-battles.json', 'utf8'));
const unitId = 'story.0-1.lorn', targetId = 'bandit.leader.1', skillId = 'rh.lorn.road_sunder';
// Test-only clone. Production pack and frozen skill mechanics are never changed.
function fixture(): any {
    const pack = JSON.parse(JSON.stringify(originalPack));
    pack.units.find((u: any) => u.id === 'rh.lorn').equippedSkillIds = [skillId, 'rh.lorn.guard'];
    pack.scenarios.find((s: any) => s.id === 'story.0-1').units.find((u: any) => u.instanceId === targetId).position = { x: 4, y: 3 };
    return pack;
}
function eq(a: unknown,b: unknown,message: string): void {ok(JSON.stringify(a)===JSON.stringify(b),message+' expected '+JSON.stringify(b)+' got '+JSON.stringify(a));}
class FakeSink implements BattlePresentationSink {
    readonly begun: BattlePresentationCue[] = []; readonly ended: string[] = []; readonly progress: number[] = [];
    readonly modes: BattlePlaybackMode[] = []; disposed = 0; readonly motion = new BattleMotionRegistry();
    readonly fallback: string[] = [];
    begin(cue: BattlePresentationCue): void {this.begun.push(cue); if(cue.kind!=='damage'&&!this.motion.play(cue.unitId,cue.motion))this.fallback.push(cue.eventId);}
    update(_cue: BattlePresentationCue, p: number): void {this.progress.push(p);}
    end(cue: BattlePresentationCue): void {this.ended.push(cue.eventId);if(cue.kind!=='damage')this.motion.stop(cue.unitId);}
    setMode(mode: BattlePlaybackMode): void {this.modes.push(mode);this.motion.setMode(mode);}
    dispose(): void {this.disposed++;this.motion.dispose();}
}
function drain(d: BattlePresentationDirector): void {for(let i=0;i<1000&&d.pendingCount;i++)d.tick(.1);eq(d.pendingCount,0,'queue drains without relying on animation callback');}
let assertions = 0;
function ok(value: unknown, message: string): void { if (!value) throw Error('FAIL ' + message); assertions++; }
async function flush(): Promise<void> { await new Promise<void>(resolve => setImmediate(resolve)); }

async function run(): Promise<void> {
    const host = new TacticalPlaytestControllerV11(fixture(), 'story.0-1');
    const session = new TacticalV11SessionAdapter(host, { sessionId: 'test:ui-session:runtime' });
    await session.startBattle();
    let before = session.getReadModel();
    const sink = new FakeSink();
    const calls: string[] = [];
    let releases = 0;
    const skeleton = { paused: false, timeScale: 1, findAnimation: (name: string) => ['idle','attack03'].includes(name),
        setAnimation: (_track: number,name: string,loop: boolean) => {calls.push(name+':'+loop);return {};}};
    sink.motion.register(unitId,new BattleSpineMotionAdapter(skeleton,{idle:'idle',attack_heavy:'attack03'},()=>{releases++;}));
    const director = new BattlePresentationDirector(before.sessionId,before.lastEventSequence,sink);
    const batches: BattleEventBatch[] = [];
    const unsub = session.subscribe(update=>{
        if(update.kind==='events'){batches.push(update.batch);director.consume(update.batch,before,session.getReadModel());}
        else before=update.readModel;
    });
    const initial = before;
    const port: Record<string, any> = {
        host, session, get readModel() { return session.getReadModel(); },
        commandBusy: false, pending: null, selectedHeroId: unitId, selectedSkillId: skillId,
        selectedInteractionActionId: null, rangePreviewUnitId: unitId, tempTile: null,
        aimTile: null, aimDirection: null, menuTargetId: null, menuOriginTile: null,
        hoveredInteractionKey: null, inspectedId: null, inspectedObjectId: null,
        detailUnitId: null, detailObjectId: null, detailOffset: 0, statusPopover: null,
        terrainInspectTile: null, notice: '', onlineIntent: undefined,
        setCommandBusy(value: boolean) { this.commandBusy = value; },
        render() {}, dismissContextDetails() {},
        clearDraft() { this.pending = null; this.tempTile = null; this.selectedSkillId = null;
            this.selectedInteractionActionId = null; this.menuTargetId = null; this.aimTile = null; this.aimDirection = null; },
        confirm() { controller.confirm(); },
        preview(kind: any, options: any) { controller.preview(kind, options); },
        tapTile(tile: any) { controller.tapTile(tile); },
        tapDeploymentTile() {}, selectDeploymentHero() {}, inspect() {},
        tapArmedTarget(id: string) { return controller.tapArmedTarget(id); },
    };
    const controller = new BattleInteractionController(port as unknown as TacticalFeaturePort);
    const saveBeforeRevision = host.battle!.snapshot().revision;
    const saved = host.save();
    controller.preview('cast', { skillId, target: { kind: 'unit', unitId: targetId } });
    await flush();
    ok(port.pending?.valid === true, 'UI controller receives detached Session preview');
    ok(host.battle!.snapshot().revision === saveBeforeRevision, 'UI preview leaves authoritative battle revision unchanged');
    ok(typeof port.pending.previewId === 'string' && !('transaction' in port.pending.action),
        'UI receives opaque token and no engine transaction');
    eq(host.save(),saved,'preview leaves complete authority save unchanged');
    eq(director.pendingCount,0,'preview publishes no presentation cues');
    eq(batches.length,0,'preview publishes no committed batch');

    controller.confirm();
    await flush();
    const afterCommit = session.getReadModel();
    ok(afterCommit.revision > saveBeforeRevision, 'UI confirm commits through SessionPort and advances authority revision');
    ok(afterCommit.lastEventSequence > 0, 'UI commit produces an authoritative event cursor');
    ok(port.pending === null && port.commandBusy === false, 'UI clears pending preview and command lock after commit');

    ok(batches.length > 0,'actual UI commit emitted authority batch');
    const committed = batches.flatMap(b=>b.engineEvents);
    ok(committed.some(e=>e.type==='skill.cast.started'&&e.payload.skillId===skillId),'real Lorn cast');
    ok(committed.some(e=>e.type==='hit.validated'&&e.payload.skillId===skillId),'real validated hit');
    ok(committed.some(e=>e.type==='damage.applied'&&e.payload.sourceUnitId===unitId),'real committed damage');
    ok(committed.some(e=>e.type==='effect.applied'&&e.payload.effectId==='rh.effect.move_reduced'),'real slow status effect');
    const queued=director.pendingCount;
    for(const batch of batches)director.consume(batch,initial,afterCommit);
    eq(director.pendingCount,queued,'duplicate committed batches do not enqueue again');
    eq(director.lastEventSequence,afterCommit.lastEventSequence,'director tracks actual event cursor including nonvisual events');
    const afterSave=host.save();
    director.tick(.05);ok(calls.includes('attack03:false'),'semantic resolved to Fake Skeleton animation');
    director.setPlaybackMode('paused');const count=sink.progress.length;director.tick(.25);
    eq(sink.progress.length,count,'pause freezes visual clock');ok(skeleton.paused,'pause forwarded to Skeleton');
    director.setPlaybackMode('fast');eq(skeleton.timeScale,2,'fast playback forwarded to Skeleton');
    drain(director);ok(!skeleton.paused,'resume unpauses Skeleton');
    const cast=sink.begun.find(c=>c.kind==='cast'&&c.unitId===unitId);
    ok(cast?.kind==='cast'&&cast.profile.id==='skill.lorn.road_sunder.v1','specific profile resolved');
    const impact=sink.begun.find(c=>c.kind==='impact'&&c.unitId===targetId);
    ok(impact?.kind==='impact'&&impact.profile.impactStyle==='blood_slash','specific impact style resolved');
    ok(impact&&sink.fallback.includes(impact.eventId),'unmounted target uses procedural fallback');
    const damageCues=sink.begun.filter(c=>c.kind==='damage');
    eq(damageCues.map(c=>[c.eventId,c.hpLost,c.shieldAbsorbed,c.prevented]),committed.filter(e=>e.type==='damage.applied').map(e=>[e.eventId,e.payload.hpLost,e.payload.shieldAbsorbed,!!e.payload.preventedBy]),'feedback exactly matches committed damage, including shield/immune');
    eq(sink.begun.map(c=>c.sequence),[...sink.begun.map(c=>c.sequence)].sort((a,b)=>a-b),'cue order follows engine sequence');
    eq(sink.begun.map(c=>c.eventId),sink.ended,'each cue ended once');
    eq(host.save(),afterSave,'presentation playback cannot change authority');
    const skipSink=new FakeSink();const skip=new BattlePresentationDirector(initial.sessionId,initial.lastEventSequence,skipSink);
    for(const batch of batches)skip.consume(batch,initial,afterCommit);
    skip.tick(.05);skip.setPlaybackMode('skip');eq(skip.pendingCount,0,'skip clears current and queued cues');
    skip.setPlaybackMode('normal');for(const b of batches)skip.consume(b,initial,afterCommit);
    eq(skip.pendingCount,0,'skipped events cannot replay on resume');skip.dispose();
    const replay=new BattlePresentationDirector(initial.sessionId,afterCommit.lastEventSequence,new FakeSink());
    for(const b of batches)replay.consume({...b,replay:true},initial,afterCommit);
    eq(replay.pendingCount,0,'historical batches not autoplayed on restore');replay.dispose();
    const badSink=new FakeSink();badSink.begin=()=>{throw Error('missing resource');};let errors=0;
    const bad=new BattlePresentationDirector(initial.sessionId,initial.lastEventSequence,badSink,undefined,()=>errors++);
    for(const b of batches)bad.consume(b,initial,afterCommit);drain(bad);ok(errors>0,'renderer errors isolated');bad.dispose();
    director.dispose();director.dispose();eq(sink.disposed,1,'director releases once');eq(releases,1,'Spine adapter releases once');
    eq(skeleton.timeScale,1,'original Skeleton speed restored');eq(skeleton.paused,false,'original pause restored');
    const missing=new BattleSpineMotionAdapter({paused:false,timeScale:1,findAnimation:()=>null,setAnimation:()=>{throw Error('unexpected');}},{attack_heavy:'missing'});
    eq(missing.play('attack_heavy'),false,'missing motion returns false for static fallback');missing.dispose();
    const reg=new SkillPresentationRegistry();eq(reg.resolve('future.new.skill').id,'skill.generic','unregistered skill uses generic profile');
    const extra=new SkillPresentationRegistry({'future.new.skill':reg.resolve(skillId)});
    eq(extra.resolve('future.new.skill').id,reg.resolve(skillId).id,'new skill binding needs no director change');
    // Compare an independent session with no presentation subscribers at all.
    const directHost=new TacticalPlaytestControllerV11(fixture(),'story.0-1');const direct=new TacticalV11SessionAdapter(directHost,{sessionId:'no-presentation'});
    await direct.startBattle();const p=await direct.preview({kind:'cast',unitId,skillId,target:{kind:'unit',unitId:targetId}});
    ok(p.valid,'independent identical input valid');ok((await direct.commit(p.previewId)).accepted,'independent commit accepted');
    eq(host.battle!.snapshot(),directHost.battle!.snapshot(),'same input with and without renderer gives identical authority snapshot');
    direct.dispose();unsub();session.dispose();
    console.log('BATTLE_PRESENTATION_PHASE3_OK assertions='+assertions+' cues='+sink.begun.length+' authorityEvents='+committed.length);
}
run().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
