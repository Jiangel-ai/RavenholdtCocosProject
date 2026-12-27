/** Actual view + Cocos runtime stub; no real GPU/Spine asset playback is claimed. */
const assert = require('assert');
const path = require('path');
const Module = require('module');
const compiled = path.join(__dirname, '.build-view-run');
const stubPath = path.join(compiled, 'tests/cc-runtime-stub.js');
const originalLoad = Module._load;
Module._load = function(name, parent, isMain) { return originalLoad.call(this, name === 'cc' ? stubPath : name, parent, isMain); };
const cc = require(stubPath);
const load = rel => require(path.join(compiled, 'assets/scripts', rel));
const { V11TacticalBattleView } = load('BattleView/V11TacticalBattleView.js');
const { TacticalPlaytestControllerV11 } = load('Battle/Engine/V11/TacticalPlaytestController.js');
const { TacticalUIFactory } = load('BattleView/common/TacticalUIFactory.js');
const { CocosBattleSpineActors } = load('BattleView/presentation/CocosBattleSpineActors.js');
const { BattleMotionRegistry } = load('BattleView/presentation/BattleMotionRegistry.js');
const { BattleSpineMotionAdapter } = load('BattleView/presentation/BattleSpineMotionAdapter.js');
cc.Widget.prototype.updateAlignment = function() {};
// The frozen headless stub uses a plain parent field; emulate Cocos parent setter's child bookkeeping.
const originalNode = TacticalUIFactory.prototype.node;
TacticalUIFactory.prototype.node = function(name, parent, w, h) {
    const node = originalNode.call(this, name, parent, w, h); if (!parent.children.includes(node)) parent.addChild(node); return node;
};
const original = require('../assets/resources/v11packs/story-battles.json');
const hero = 'story.0-1.lorn', target = 'bandit.leader.1', skill = 'rh.lorn.road_sunder';
function makeHost() {
    const pack = JSON.parse(JSON.stringify(original));
    pack.units.find(u=>u.id==='rh.lorn').equippedSkillIds=[skill,'rh.lorn.guard'];
    pack.scenarios.find(s=>s.id==='story.0-1').units.find(u=>u.instanceId===target).position={x:4,y:3};
    const host = new TacticalPlaytestControllerV11(pack,'story.0-1'); host.startBattle(); return host;
}
const flush = () => new Promise(resolve=>setImmediate(resolve));
let checks = 0;
const ok = (condition, message)=>{assert(condition,message);checks++;};
class FakeSkeleton extends cc.Component {
    paused = false; timeScale = 1; calls = [];
    findAnimation(name) {return ['stand','heavy','hit'].includes(name);}
    setAnimation(track, name, loop) {this.calls.push({track,name,loop});return {};}
}
class FakeData {refs=0;addRef(){this.refs++;}decRef(){this.refs--;}}
const fakeApi = {Skeleton: FakeSkeleton,SkeletonData: FakeData};
const registryData={version:1,characters:[{id:'lorn',legacyPortraits:['ravenholdt/portraits/lorn'],slots:{battle:{kind:'spine',model:'battle/spine/lorn.json',motions:{idle:'stand',attack_heavy:'heavy',hit_heavy:'hit'}}}}]};
(async()=>{
    cc.director.__setScene(new cc.Node('Scene'));
    const host=makeHost(), view=new V11TacticalBattleView(()=>{},()=>{},()=>{});view.bind(host);
    const before=host.save();
    view.selectedHeroId=hero;view.selectedSkillId=skill;
    view.battleInteractionController.preview('cast',{skillId:skill,target:{kind:'unit',unitId:target}});await flush();
    ok(view.pending?.valid,'actual view got Session preview');ok(view.presentationDirector.pendingCount===0,'actual preview did not enqueue cues');
    assert.deepStrictEqual(host.save(),before);checks++;
    view.battleInteractionController.confirm();await flush();
    ok(view.presentationDirector.pendingCount===4,'actual view subscribed to cast, impact, damage and status cues');
    const after=host.save(), committed=view.lastSessionEventBatch.engineEvents.find(e=>e.type==='damage.applied');
    view.tick(.05);
    let n=view.mapView.presentationNode;
    ok(n?.getComponent(cc.Graphics)?.ops.some(op=>op.op==='circle'),'fallback cast rendered circle draw command');
    ok(n.children.some(x=>x.name==='CastFallbackLabel'&&x.getComponent(cc.Label).string==='断路重斩'),'fallback shows skill name');
    view.setBattlePlaybackMode('paused');view.render();view.tick(.2);
    ok(view.mapView.presentationNode===n&&n.isValid,'pause retains cue across redraw');
    // DEV1220 kept 'normal' as the half-speed key. The historical .35s wall-clock
    // check reaches only .175s of the .192s contact cue. Preserve the slash assertion.
    const {battleAnimationRate, BATTLE_ANIMATION_RATES} = load('BattleView/presentation/BattlePresentationDirector.js');
    assert.deepStrictEqual(BATTLE_ANIMATION_RATES.map(x=>x[1]),[.5,1,2,3,5]);checks++;
    ok(battleAnimationRate('normal')===.5,'normal is the approved half-speed key');
    view.setBattlePlaybackMode('normal');
    view.tick(.24);view.tick(.06);
    ok(view.mapView.lastPresentationCue.kind==='cast','half-speed is still before contact');
    view.tick(.04); // .195s of visual time crosses contact at .192s.

    n=view.mapView.presentationNode;
    ok(n?.getComponent(cc.Graphics)?.ops.filter(op=>op.op==='lineTo').length===2,'blood impact issued two slash draw commands');
    ok(view.mapView.lastPresentationCue.kind==='impact','damage text appears during impact, not after recovery');
    const expected=(committed.payload.hpLost?'-'+committed.payload.hpLost:'0')+(committed.payload.shieldAbsorbed?'  盾-'+committed.payload.shieldAbsorbed:'')+(committed.payload.critical?' 暴击':'');
    ok(n?.children.some(x=>x.name==='CommittedDamageText'&&x.getComponent(cc.Label).string===expected),'real view damage label matches committed event');
    view.setBattlePlaybackMode('skip');ok(view.presentationDirector.pendingCount===0&&!view.mapView.presentationNode,'skip releases actual cue node');
    assert.deepStrictEqual(host.save(),after);checks++;
    view.setBattlePlaybackMode('normal');view.bind(host);ok(view.presentationDirector.pendingCount===0,'rebinding restored authority starts with no historical playback');
    view.setOnlineIntentHandler(()=>{});ok(!view.presentationDirector&&!view.spineActors,'online proxy cannot run local playback');view.destroy();
    // Native-mount branch, using the actual actor class and a delayed injected fake asset loader.
    const host2=makeHost(), view2=new V11TacticalBattleView(()=>{},()=>{},()=>{});view2.bind(host2);
    const model=view2.session.getReadModel(), layer=new cc.Node('ActorTest'), motion=new BattleMotionRegistry();
    let delayed,loads=0;const asset=new FakeData();
    const actors=new CocosBattleSpineActors(layer,(id,sk,motions,release)=>motion.register(id,new BattleSpineMotionAdapter(sk,motions,release)),fakeApi,{
        registry:cb=>cb(registryData),model:(modelPath,cb)=>{ok(modelPath==='battle/spine/lorn.json','native loader gets explicit profile path');loads++;delayed=cb;}
    });
    actors.sync(model,()=>({x:10,y:20}),128);actors.sync(model,()=>({x:11,y:22}),64);
    ok(loads===1,'one load request across repeated sync');ok(actors.mountedCount===0,'not mounted before asset callback');delayed(asset);
    ok(actors.mountedCount===1&&asset.refs===1,'asset reference retained for mounted actor');
    const nativeNode=layer.children[0], sk=nativeNode.getComponent(FakeSkeleton);
    ok(nativeNode.getScale().x===.5&&nativeNode.getPosition().x===11,'actor uses latest projection and tile scale');
    ok(motion.play(hero,'attack_heavy')&&sk.calls.some(c=>c.name==='heavy'&&!c.loop),'native skeleton bridge calls named animation');
    motion.setMode('paused');ok(sk.paused,'native pause applied');
    motion.setMode('normal');actors.dispose();ok(asset.refs===0&&layer.children.length===0,'native mount releases node and asset ref');
    actors.dispose();ok(asset.refs===0,'native dispose idempotent');
    let late;const staleAsset=new FakeData(),stale=new CocosBattleSpineActors(layer,()=>{throw Error('stale should not mount');},fakeApi,{registry:cb=>cb(registryData),model:(_p,cb)=>{late=cb;}});
    stale.sync(model,()=>({x:0,y:0}),128);stale.dispose();late(staleAsset);ok(staleAsset.refs===0&&layer.children.length===0,'late callback after scene disposal creates no actor');
    view2.destroy();
    // Phase 4A: the editable JsonAsset is consumed by the actual View, not only the generated fallback.
    const catalog=require('../assets/resources/ravenholdt/battle-skill-presentations.json');
    const loadOriginal=cc.resources.load, callbacks=[];
    cc.resources.load=function(name,ctor,callback){
        if(name==='ravenholdt/battle-skill-presentations') {callbacks.push(callback);return;}
        return loadOriginal.call(this,name,ctor,callback);
    };
    const view3=new V11TacticalBattleView(()=>{},()=>{},()=>{});view3.bind(makeHost());
    const oldDirector=view3.presentationDirector;
    ok(oldDirector.registry.size===16,'bundled 16 skills available before delayed JSON load');
    view3.bind(makeHost());
    const liveDirector=view3.presentationDirector;
    ok(callbacks.length===2,'each binding requests editable resource');
    const edited=JSON.parse(JSON.stringify(catalog));edited.profiles[skill].label='RESOURCE_OVERRIDE_TEST';
    callbacks[0](null,new cc.JsonAsset(edited));
    ok(liveDirector.registry.resolve(skill).label==='断路重斩','stale catalog callback cannot affect new session');
    callbacks[1](null,new cc.JsonAsset(edited));
    ok(liveDirector.registry.resolve(skill).label==='RESOURCE_OVERRIDE_TEST','live resource override applied');
    view3.bind(makeHost());const live2=view3.presentationDirector;
    callbacks[2](new Error('missing'),null);
    ok(live2.registry.size===16,'failed resource loading retains bundled bindings');
    view3.bind(makeHost());const live3=view3.presentationDirector;
    callbacks[3](null,new cc.JsonAsset({schemaVersion:1,profiles:{}}));
    ok(live3.registry.size===16,'malformed resource retains bundled bindings');
    view3.bind(makeHost());const disposed=view3.presentationDirector;view3.destroy();
    callbacks[4](null,new cc.JsonAsset(edited));
    ok(disposed.registry.resolve(skill).label==='断路重斩','disposed session ignores late asset callback');
    cc.resources.load=loadOriginal;
    console.log('BATTLE_PRESENTATION_COCOS_MOCK_OK assertions='+checks);
})().catch(error=>{console.error(error);process.exitCode=1;});
