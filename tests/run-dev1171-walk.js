/** Real battle view + committed events + actual resource-backed part geometry; no native Cocos/GPU. */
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
// Exact movement boundary, no idle flash; normal/fast/pause/skip retain authority.
const {BattlePresentationDirector}=load('BattleView/presentation/BattlePresentationDirector.js');
const {CocosBattleCutout}=load('BattleView/presentation/CocosBattleCutout.js');
const roles=['lorn','elia','kai','veil','enemy','bandit_leader','archer','pursuer','driver'];
for(const [i,h] of roles.entries()){
 const folder='ravenholdt/battle-cutout-dev'+(i<4?'1168':'1169')+'/'+h;
 const rig=require('../assets/resources/'+folder+'/rig.json'),node=new cc.Node('walk_'+h);node.setPosition(12,34);
 const parts=rig.slots.map(s=>{let f;cc.resources.load(folder+'/'+s.name+'/spriteFrame',cc.SpriteFrame,(e,a)=>{assert.ifError(e);f=a;});return f;});
 const actor=new CocosBattleCutout(node,rig,parts);actor.setAnimation(0,'move',true);const first=pose(node);actor.seekProgress(.25);const quarter=pose(node);actor.seekProgress(.75);ok(JSON.stringify(quarter)!==JSON.stringify(pose(node)),h+' alternating poses');actor.seekProgress(1);eq(JSON.stringify(pose(node)),JSON.stringify(first),h+' seamless cycle');eq(node.getPosition().x,12);eq(node.getPosition().y,34);actor.dispose();node.destroy();
}
const before={sessionId:'s',units:[{unitId:'a',position:{x:1,y:1}}]},after={...before,units:[{unitId:'a',position:{x:3,y:1}}]};
const E=(sequence,from,to)=>({type:'unit.enter.tile',payload:{unitId:'a',from,to},sequence,eventId:'e'+sequence});const batch={sessionId:'s',engineEvents:[E(1,{x:1,y:1},{x:2,y:1}),E(2,{x:2,y:1},{x:3,y:1})],sessionEvents:[]};
const ended=[];const dir=new BattlePresentationDirector('s',0,{begin(){},update(){},end(c,next){ended.push([c.duration,next?.eventId]);},setMode(){},dispose(){}});dir.consume(batch,before,after);dir.tick(.18);eq(dir.positionFor('a',{x:3,y:1}),{x:1.5,y:1});dir.setPlaybackMode('paused');dir.tick(.25);eq(dir.positionFor('a',{x:3,y:1}),{x:1.5,y:1});dir.setPlaybackMode('fast');dir.tick(.09);eq(ended,[[.36,'e2']]);dir.tick(.18);eq(ended,[[.36,'e2'],[.36,undefined]]);eq(dir.pendingCount,0);dir.dispose();
(async()=>{
 cc.director.__setScene(new cc.Node('Scene'));const h=new TacticalPlaytestControllerV11(pack,'story.0-1');h.startBattle();const v=new V11TacticalBattleView(()=>{},()=>{},()=>{});v.bind(h);v.tick(0);
 const id='story.0-1.lorn',actor=walk(v.root,'BattleCutoutActor_'+id),unit=v.session.getReadModel().units.find(u=>u.unitId===id),dest=unit.reachableTiles.find(t=>t.distance===2);ok(dest,'legal two-cell destination');const pr=await v.session.preview({kind:'move',unitId:id,destination:dest.destination});ok(pr.valid);const r=await v.session.commit(pr.previewId);ok(r.accepted);eq(r.eventBatch.engineEvents.filter(e=>e.type==='unit.enter.tile'&&e.payload.unitId===id).length,2);const saved=h.save();
 v.tick(0);const first=pose(actor);v.tick(.18);ok(JSON.stringify(pose(actor))!==JSON.stringify(first));v.tick(.18);eq(JSON.stringify(pose(actor)),JSON.stringify(first),'at exact tile boundary retains walk, not idle');v.tick(.09);ok(JSON.stringify(pose(actor))!==JSON.stringify(first),'second tile resumes stride');v.setBattlePlaybackMode('paused');const paused=pose(actor);v.tick(.2);eq(pose(actor),paused);v.setBattlePlaybackMode('fast');for(let i=0;i<20&&v.hasPendingPresentation;i++)v.tick(.05);eq(v.hasPendingPresentation,false);ok(JSON.stringify(pose(actor))!==JSON.stringify(first),'returns idle after last tile');eq(h.save(),saved);v.destroy();
 console.log('DEV1171_WALK_OK assertions='+count+' (9 cutout actors + actual V11 move, Cocos stub)');
})().catch(e=>{console.error(e);process.exitCode=1;});
