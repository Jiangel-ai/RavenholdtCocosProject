/** DEV1170 real campaign playback and contact timing; Cocos stub, actual texture bytes. */
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),Module=require('module');
const build=path.join(__dirname,'.build-view-run'),stub=path.join(build,'tests/cc-runtime-stub.js'),orig=Module._load;
Module._load=function(n,...a){return orig.call(this,n==='cc'?stub:n,...a)};
const cc=require(stub),load=p=>require(path.join(build,'assets/scripts',p));
const {V11TacticalBattleView}=load('BattleView/V11TacticalBattleView.js'),{TacticalPlaytestControllerV11}=load('Battle/Engine/V11/TacticalPlaytestController.js'),{TacticalUIFactory}=load('BattleView/common/TacticalUIFactory.js'),{CocosBattleSpineActors}=load('BattleView/presentation/CocosBattleSpineActors.js'),{BattleMotionRegistry}=load('BattleView/presentation/BattleMotionRegistry.js'),{BattleSpineMotionAdapter}=load('BattleView/presentation/BattleSpineMotionAdapter.js'),{SkillPresentationRegistry}=load('BattleView/presentation/SkillPresentationRegistry.js');
const registry=require('../assets/resources/story/character_presentations.json'),root=path.join(__dirname,'../assets/resources'),pack=require('../assets/resources/v11packs/story-battles.json');
let count=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);count++},ok=(a,m)=>{assert.ok(a,m);count++};
cc.Widget.prototype.updateAlignment=function(){};cc.Node.prototype.setSiblingIndex=function(i){if(!this.parent)return;const a=this.parent.children;a.splice(a.indexOf(this),1);a.splice(Math.max(0,Math.min(i,a.length)),0,this);};const oldNode=TacticalUIFactory.prototype.node;TacticalUIFactory.prototype.node=function(n,p,w,h){const r=oldNode.call(this,n,p,w,h);if(!p.children.includes(r))p.addChild(r);return r;};
const oldLoad=cc.resources.load,frames=new Map();let missing='',delayed=null;
cc.resources.load=function(p,c,cb){if(c!==cc.SpriteFrame)return oldLoad.call(this,p,c,cb);const f=path.join(root,p.replace(/\/spriteFrame$/,'')+'.png');if(p===missing||!fs.existsSync(f))return cb(Error('missing'),null);let s=frames.get(p);if(!s){const b=fs.readFileSync(f);s=new cc.SpriteFrame(b.readUInt32BE(16),b.readUInt32BE(20));s.refs=0;s.addRef=()=>s.refs++;s.decRef=()=>s.refs--;frames.set(p,s);}if(delayed&&p.includes('battle-cutout'))delayed.push(()=>cb(null,s));else cb(null,s);};
const walk=(n,name)=>n.name===name?n:n.children.map(c=>walk(c,name)).find(Boolean);
const pose=n=>n.children.map(c=>[c.name,c.getPosition().x,c.getPosition().y,c.angle,c.getScale().x,c.getScale().y]);

const {BattlePresentationDirector}=load('BattleView/presentation/BattlePresentationDirector.js');
const {GameLauncher}=load('Entry/GameLauncher.js');
const {setStorySelection,clearStorySelection}=load('Story/StoryModel.js');
const reg=new SkillPresentationRegistry();
const a='a',b='b',m={sessionId:'s',units:[{unitId:a,position:{x:1,y:1}},{unitId:b,position:{x:3,y:1}}]};
function event(type,payload,sequence,actorUnitId=a,rootActionId='root'){return {type,payload,sequence,actorUnitId,rootActionId,eventId:'e'+sequence,triggerDepth:0};}
function cues(events){const out=[],d=new BattlePresentationDirector('s',0,{begin:c=>out.push(c),update(){},end(){},setMode(){},dispose(){}});d.consume({sessionId:'s',engineEvents:events,sessionEvents:[],replay:false},m,m);for(let i=0;i<100&&d.pendingCount;i++)d.tick(.1);eq(d.pendingCount,0);return out;}
const cast=event('skill.cast.started',{skillId:'rh.basic.kai',castId:'c'},1),hit=event('hit.validated',{skillId:'rh.basic.kai',sourceUnitId:a,targetUnitId:b,attackElement:'blood'},2),damage=event('damage.applied',{sourceUnitId:a,targetUnitId:b,hpLost:5,shieldAbsorbed:3,critical:false},3);
let cs=cues([cast,hit,damage]);eq(cs.map(c=>c.kind),['cast','projectile','impact','damage']);eq(cs[0].motionEnd,.6);eq(cs[1].continuation,{unitId:a,motion:'attack',from:.6,to:.6,finish:false});eq(cs[2].continuation.to,1);eq(cs[2].feedback,{hpLost:5,shieldAbsorbed:3,critical:false,prevented:false});ok(cs[3].presentedWithImpact);eq(cs[3].eventId,damage.eventId);
cs=cues([cast,event('attack.evaded',{sourceUnitId:a,targetUnitId:b,stepId:'hit'},2)]);eq(cs.map(c=>c.kind),['cast','projectile','event']);eq(cs[2].label,'闪避');eq(cs[2].motion,'none');eq(cs[2].continuation.finish,true);ok(!cs.some(c=>c.kind==='impact'||c.kind==='damage'));
cs=cues([cast,event('attack.evaded',{sourceUnitId:a,targetUnitId:b},2,a,'different')]);ok(!cs.some(c=>c.kind==='projectile'),'unrelated root never infers arrow');
cs=cues([cast,hit,{...damage,rootActionId:'different'}]);ok(!cs[2].feedback&&!cs[3].presentedWithImpact,'unrelated damage not paired');
cs=cues([cast,hit,event('effect.applied',{targetUnitId:b,effectId:'x'},3),{...damage,sequence:4,eventId:'e4'}]);ok(!cs[2].feedback,'non-adjacent damage not paired');
const counter=event('reaction.executed',{ownerUnitId:a,reactionId:'rh.react.counter.kai'},1);cs=cues([counter,{...hit,payload:{...hit.payload,skillId:'rh.react.counter.kai'}},damage]);eq(cs[0].label,'反击');eq(cs[0].motion,'attack');eq(cs[0].facingTile,m.units[1].position);eq(cs[1].kind,'projectile');ok(cs[2].feedback);
for(const [h,style] of [['lorn','slash'],['kai','arrow'],['elia','arcane'],['veil','arcane']])eq(reg.resolve('rh.react.counter.'+h).impactStyle,style);
// Native TrackEntry interface is a structural test, not a native Spine runtime test.
let track;const fake={paused:false,timeScale:1,findAnimation:()=>true,setAnimation:()=>track={trackTime:0,timeScale:1,animationStart:0,animationEnd:.24}};const adapter=new BattleSpineMotionAdapter(fake,{idle:'idle',attack:'attack'});ok(adapter.play('attack'));adapter.seekProgress(.6);eq(track.timeScale,0);eq(track.trackTime,.144);adapter.stop();eq(track.timeScale,1);adapter.dispose();
const approved=require('../assets/resources/v11packs/story-dev113-approved.json');
const castCmd=(unitId,skillId,target)=>({type:'act',kind:'cast',unitId,options:{skillId,target:{kind:'unit',unitId:target},autoApproach:true}});
const commands1=[castCmd('story.0-1.lorn','rh.lorn.bash','bandit.leader.1'),{type:'act',kind:'move',unitId:'story.0-1.elia',options:{destination:{x:3,y:4}}},{type:'endHero',unitId:'story.0-1.elia'},{type:'ackStory',presentationId:'round2'},castCmd('story.0-1.lorn','rh.basic.lorn','bandit.1')];
const commands2=require('./fixtures/dev112_story02_commands.json');
async function campaign(sid,commands){
 cc.director.__setScene(new cc.Node('Scene'));const h=new TacticalPlaytestControllerV11(approved,sid);h.startBattle();const v=new V11TacticalBattleView(()=>{},()=>{},()=>{});v.bind(h);v.tick(0);let events=0,impacts=0,deaths=0,moves=0,paired=0,heal=0;
 for(const cmd of commands){
  if(cmd.type==='ackStory'){const q=h.peekStoryPresentation();ok(q&&q.id===cmd.presentationId,JSON.stringify(q));h.acknowledgeStoryPresentation(q.id);v.refreshStory();continue;}
  let receipt;if(cmd.type==='endHero')receipt=await v.session.endActivation(cmd.unitId);else{const pr=await v.session.preview({kind:cmd.kind,unitId:cmd.unitId,...cmd.options});ok(pr.valid,JSON.stringify(cmd));receipt=await v.session.commit(pr.previewId);}ok(receipt.accepted,JSON.stringify(receipt));
  const snapshot=h.save();const batch=receipt.eventBatch;events+=batch?.engineEvents.length??0;
  let last='',deathNode=null;
  for(let i=0;i<1200&&v.hasPendingPresentation;i++){
   v.tick(.025);const cue=v.mapView.lastPresentationCue;if(!cue||cue.eventId===last)continue;last=cue.eventId;
   if(cue.kind==='impact'){impacts++;if(cue.feedback){paired++;ok(walk(v.mapView.presentationNode,'CommittedDamageText'),'damage during hit');}}
   if(cue.kind==='event'&&cue.visual==='move')moves++;
   if(cue.kind==='event'&&cue.visual==='heal')heal++;
   if(cue.kind==='event'&&cue.visual==='death'){deaths++;deathNode=walk(v.root,'BattleCutoutActor_'+cue.unitId);ok(deathNode?.isValid,'terminal actor survives until death animation');}
  }
  eq(v.hasPendingPresentation,false);if(deathNode)ok(!deathNode.isValid,'death actor released after cue');eq(h.save(),snapshot,'visual playback leaves save unchanged');
 }
 eq(h.getOutcome(),'victory',sid);ok(impacts>0&&moves>0&&deaths>0&&paired>0,sid+' complete battle');v.destroy();ok([...frames.values()].every(f=>f.refs===0));console.log('CAMPAIGN',sid,JSON.stringify({commands:commands.length,events,impacts,deaths,moves,paired,heal}));
}
async function reactionFixtures(){
 const H='story.0-1.lorn',T='bandit.leader.1',G='bandit.1',E='story.0-1.elia';
 const fixture=()=>{const p=structuredClone(approved),s=p.scenarios.find(x=>x.id==='story.0-1');return {p,at:(id,x,y)=>{s.units.find(u=>u.instanceId===id).position={x,y}},unit:id=>s.units.find(u=>u.instanceId===id)};};
 const open=h=>{cc.director.__setScene(new cc.Node('Scene'));const v=new V11TacticalBattleView(()=>{},()=>{},()=>{});v.bind(h);v.tick(0);return v;};
 async function commit(v,unitId,skillId,target){const pr=await v.session.preview({kind:'cast',unitId,skillId,target:{kind:'unit',unitId:target}});ok(pr.valid,JSON.stringify(pr));const r=await v.session.commit(pr.previewId);ok(r.accepted);return r.eventBatch;}
 function drain(v,visit){for(let i=0;i<500&&v.hasPendingPresentation;i++){v.tick(.02);const c=v.mapView.lastPresentationCue;if(c)visit(c);}eq(v.hasPendingPresentation,false);}
 let f=fixture();f.unit(H).templateId='rh.kai';f.unit(T).templateId='rh.kai';f.at(H,3,3);f.at(T,5,3);f.at(E,3,4);f.at('story.0-1.driver',6,3);f.p.units.find(u=>u.id==='rh.kai').stats.maxHp=100;
 let h=new TacticalPlaytestControllerV11(f.p,'story.0-1');h.startBattle();let v=open(h);const r=await commit(v,H,'rh.basic.kai',T);ok(r.engineEvents.some(e=>e.type==='reaction.executed'&&e.payload.reactionId==='rh.react.counter.kai'));const saved=h.save(),actor=walk(v.root,'BattleCutoutActor_'+H);let flights=new Set(),heldPose=null,holdChecked=false,counterSeen=false;
 drain(v,c=>{if(c.kind==='projectile'){flights.add(c.eventId);if(c.sourceUnitId===H){const now=JSON.stringify(pose(actor));if(heldPose!==null){eq(now,heldPose,'bow release pose held during flight');holdChecked=true;}heldPose=now;}}if(c.kind==='event'&&c.label==='反击'){counterSeen=true;eq(c.motion,'attack');}});eq(flights.size,2);ok(holdChecked&&counterSeen);eq(h.save(),saved);ok(h.getUnit(H).hp<100);ok((await v.session.endActivation(H)).accepted);drain(v,()=>{});const healBatch=await commit(v,E,'rh.elia.heal',H);const healEvent=healBatch.engineEvents.find(e=>e.type==='healing.applied');ok(healEvent&&healEvent.payload.healed>0);let healSeen=false;drain(v,c=>{if(c.kind==='event'&&c.visual==='heal'){healSeen=true;eq(c.label,'+'+healEvent.payload.healed);eq(c.unitId,H);}});ok(healSeen);v.destroy();ok([...frames.values()].every(f=>f.refs===0));
 f=fixture();f.at(H,3,3);f.at(T,4,3);f.at(G,4,4);h=new TacticalPlaytestControllerV11(f.p,'story.0-1');h.startBattle();h.battle.execute('fixture.guard',b=>b.applyEffect({targetUnitId:G,effectId:'rh.effect.lorn.guard',source:{kind:'skill',contentId:'rh.lorn.guard',casterUnitId:G}}));v=open(h);const guardBatch=await commit(v,H,'rh.basic.lorn',T);ok(guardBatch.engineEvents.some(e=>e.type==='reaction.intercepted'));const gs=h.save();let guardSeen=false,guardHit=false;drain(v,c=>{if(c.kind==='event'&&c.label==='护卫拦截'){guardSeen=true;eq(c.from,{x:4,y:4});eq(c.tile,{x:4,y:3});ok(c.continuation);}
 if(c.kind==='impact'&&c.unitId===G){guardHit=true;eq(c.tile,{x:4,y:3});eq(c.returnTile,{x:4,y:4});ok(c.feedback);}});ok(guardSeen&&guardHit);eq(v.presentationDirector.positionFor(G,{x:4,y:4}),{x:4,y:4});eq(h.save(),gs);v.destroy();ok([...frames.values()].every(f=>f.refs===0));
}
(async()=>{await campaign('story.0-1',commands1);await campaign('story.0-2',commands2);await reactionFixtures();
 // Local story overlay must wait for visual queue, just as online does.
 const l=new GameLauncher();l.sceneRole='battle';l.host={getPhase:()=> 'finished',peekStoryPresentation:()=>null,hasStoryRules:()=>true};l.view={tick(){},hasPendingPresentation:true};l.storyPostPlayed=false;let overlays=0;l.startStoryBattleOverlay=()=>{overlays++;};setStorySelection({nodeId:'0-1',scenarioId:'story.0-1',status:'available',catalogVersion:'test'});l.update(.01);eq(overlays,0);l.view.hasPendingPresentation=false;l.update(.01);eq(overlays,1);clearStorySelection();
 console.log('DEV1170_TIMING_OK assertions='+count+' (actual V11 campaigns + Cocos stub; synthetic evasion and TrackEntry)');})().catch(e=>{console.error(e);process.exitCode=1;});
