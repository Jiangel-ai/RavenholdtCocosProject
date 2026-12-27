/** Enemy rig + arrow flight + facing + committed events + actual resource-backed geometry; no native Cocos/GPU. */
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
const roles=['enemy','bandit_leader','archer','pursuer','driver'],ids=['story.bandit','story.bandit.leader','story.s33.archer','story.s33.pursuer','story.driver'];
const model={phase:'battle',units:roles.map((h,i)=>({unitId:h,templateId:ids[i]+'__story__fixture',hp:10}))};
const r=new cc.Node('root'),motion=new BattleMotionRegistry(),a=new CocosBattleSpineActors(r,(id,s,m,release)=>motion.register(id,new BattleSpineMotionAdapter(s,m,release)),null);
a.sync(model,()=>({x:12,y:34}),128);eq(a.mountedCount,5);eq(a.diagnostics().map(x=>x.mode),roles.map(()=> 'cutout'));
for(const h of roles){const n=walk(r,'BattleCutoutActor_'+h),rig=require('../assets/resources/ravenholdt/battle-cutout-dev1169/'+h+'/rig.json');eq(n.children.length,7);ok(n.children.every(c=>c.getComponent(cc.Sprite)?.spriteFrame));const idle=pose(n);a.tick(.12);ok(JSON.stringify(idle)!==JSON.stringify(pose(n)),h+' idle');for(const name of Object.keys(rig.animations).filter(n=>n!=='idle')){ok(motion.play(h,name),h+' '+name);const p=pose(n);motion.seekProgress(h,.42);ok(JSON.stringify(p)!==JSON.stringify(pose(n)),h+' '+name);eq(n.getPosition().x,12);motion.stop(h);}a.face(h,-1);eq(n.getScale().x,-1);a.face(h,0);eq(n.getScale().x,-1);a.face(h,1);eq(n.getScale().x,1);a.sync(model,()=>({x:24,y:45}),64);eq(n.getScale().x,.5);eq(n.getPosition().x,24);a.sync(model,()=>({x:12,y:34}),128);}
a.sync({...model,phase:'deployment'},()=>({x:0,y:0}),128);eq(a.mountedCount,0);a.dispose();ok([...frames.values()].every(f=>f.refs===0));
const reg=new SkillPresentationRegistry();eq(reg.resolve('story.bandit.slash').casterMotion,'attack');eq(reg.resolve('story.s33.arrow').impactStyle,'arrow');eq(reg.size,16);
(async()=>{
 cc.director.__setScene(new cc.Node('Scene'));
 const p=structuredClone(pack),scenario=p.scenarios.find(s=>s.id==='story.0-1'),hero='story.0-1.lorn',target='bandit.leader.1';
 scenario.units.find(u=>u.instanceId===hero).templateId='rh.kai';scenario.units.find(u=>u.instanceId===hero).position={x:4,y:3};scenario.units.find(u=>u.instanceId===target).position={x:2,y:3};
 const host=new TacticalPlaytestControllerV11(p,'story.0-1');host.startBattle();const v=new V11TacticalBattleView(()=>{},()=>{},()=>{});v.bind(host);v.tick(0);
 const n=walk(v.root,'BattleCutoutActor_'+hero),enemy=walk(v.root,'BattleCutoutActor_'+target);ok(n&&enemy,'real battle mounts both');ok(!walk(walk(v.root,'V11TacticalUnit_'+target),'UnitStaticBody').active,'enemy static hidden after mount');
 const pr=await v.session.preview({kind:'cast',unitId:hero,skillId:'rh.basic.kai',target:{kind:'unit',unitId:target},autoApproach:true});ok(pr.valid,JSON.stringify(pr));const result=await v.session.commit(pr.previewId);ok(result.accepted);const snapshot=host.save();
 let seenCast=false,seenFlight=false,seenImpact=false,previousX;
 for(let i=0;i<120&&v.presentationDirector.pendingCount;i++){
  v.tick(.02);const cue=v.mapView.lastPresentationCue,node=v.mapView.presentationNode;
  if(cue?.kind==='cast'&&cue.unitId===hero){seenCast=true;ok(n.getScale().x<0,'archer faces target left');}
  if(cue?.kind==='projectile'){
   ok(seenCast,'flight after cast');ok(!seenImpact,'flight before hit');eq(cue.sourceUnitId,hero);ok(walk(node,'FlyingArrow')?.getComponent(cc.Sprite)?.spriteFrame,'actual arrow texture');
   const x=node.getPosition().x;if(previousX!==undefined)ok(x<previousX,'arrow moves left');previousX=x;
   if(!seenFlight){v.setBattlePlaybackMode('paused');v.tick(.15);eq(node.getPosition().x,x);v.setBattlePlaybackMode('normal');}
   seenFlight=true;
  }
  if(cue?.kind==='impact'&&cue.unitId===target){ok(seenFlight,'hit after flight');ok(enemy.getScale().x>0,'target faces source right');ok(walk(node,'ImpactArt')?.getComponent(cc.Sprite)?.spriteFrame,'actual impact texture');seenImpact=true;}
 }
 ok(seenCast&&seenFlight&&seenImpact,'complete committed bow sequence');eq(host.save(),snapshot,'presentation never changes authority');v.destroy();ok([...frames.values()].every(f=>f.refs===0));
 // Exercise the authored enemy skill through authority as a controllable test fixture; no shipped scenario changes.
 const ep=structuredClone(p);ep.scenarios.find(s=>s.id==='story.0-1').units.find(u=>u.instanceId===hero).templateId='story.s33.archer';
 const eh=new TacticalPlaytestControllerV11(ep,'story.0-1');eh.startBattle();const ev=new V11TacticalBattleView(()=>{},()=>{},()=>{});ev.bind(eh);ev.tick(0);
 const en=walk(ev.root,'BattleCutoutActor_'+hero);ok(en,'authored archer rig mounted');
 const epr=await ev.session.preview({kind:'cast',unitId:hero,skillId:'story.s33.arrow',target:{kind:'unit',unitId:target},autoApproach:true});ok(epr.valid,JSON.stringify(epr));ok((await ev.session.commit(epr.previewId)).accepted);const es=eh.save();let fired=false;
 for(let i=0;i<100&&ev.presentationDirector.pendingCount;i++){ev.tick(.02);const cue=ev.mapView.lastPresentationCue;if(cue?.kind==='cast'&&cue.unitId===hero){eq(cue.motion,'attack');const pp=pose(en);ev.tick(.02);ok(JSON.stringify(pp)!==JSON.stringify(pose(en)),'authored enemy attack changes limbs');fired=true;break;}}
 ok(fired);ev.setBattlePlaybackMode('skip');eq(eh.save(),es);ev.destroy();ok([...frames.values()].every(f=>f.refs===0));
 const host2=new TacticalPlaytestControllerV11(pack,'story.0-2');host2.startBattle();const v2=new V11TacticalBattleView(()=>{},()=>{},()=>{});v2.bind(host2);v2.tick(0);const actual=v2.session.getReadModel().units.filter(u=>u.hp>0&&!u.storyPresence&&u.templateId.startsWith('story.'));ok(actual.length>=3);for(const u of actual)ok(walk(v2.root,'BattleCutoutActor_'+u.unitId),'second map '+u.unitId);v2.destroy();ok([...frames.values()].every(f=>f.refs===0));
 console.log('DEV1169_ENEMY_ANIMATION_OK assertions='+count+' (real authority + actual textures + Cocos stub)');
})().catch(e=>{console.error(e);process.exitCode=1;});
