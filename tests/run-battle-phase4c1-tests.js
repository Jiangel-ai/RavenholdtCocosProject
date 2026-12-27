/** Phase 4C1: HD visual-only resources, command layout, repeated unit inspection, status chips + hold. */
const assert=require('node:assert/strict'), path=require('path'), Module=require('module'),fs=require('fs');
const compiled=path.join(__dirname,'.build-view-run'), stub=path.join(compiled,'tests/cc-runtime-stub.js');
const orig=Module._load;Module._load=function(name,...args){return orig.call(this,name==='cc'?stub:name,...args)};
const cc=require(stub),load=rel=>require(path.join(compiled,'assets/scripts',rel));
const {calculateBattlefieldLayoutV11,battleStatusChipsV11}=load('BattleView/TacticalCombatPresentationV11.js');
const {battleCommandDockV12}=load('BattleView/TacticalViewportV12.js');
const {TacticalTileMapBackdrop}=load('BattleView/map/TacticalTileMapBackdrop.js');
const {TacticalMapView}=load('BattleView/map/TacticalMapView.js');
const {V11TacticalBattleView}=load('BattleView/V11TacticalBattleView.js');
const {TacticalPlaytestControllerV11}=load('Battle/Engine/V11/TacticalPlaytestController.js');
const {TacticalUIFactory}=load('BattleView/common/TacticalUIFactory.js');
cc.Widget.prototype.updateAlignment=function(){};
const nodeOriginal=TacticalUIFactory.prototype.node;TacticalUIFactory.prototype.node=function(name,parent,w,h){const n=nodeOriginal.call(this,name,parent,w,h);if(!parent.children.includes(n))parent.addChild(n);return n};
let count=0;const ok=(v,m)=>{assert.ok(v,m);count++},eq=(a,b,m)=>{assert.deepEqual(a,b,m);count++};
for(const [w,h] of [[1560,720],[1280,720],[960,640],[854,480],[740,360],[640,960],[800,450]]){
 const field=calculateBattlefieldLayoutV11(w,h,12,8),dock=battleCommandDockV12(field.actionBar.x,field.actionBar.y,field.actionBar.w-12,field.actionBar.h);
 eq(dock.skills.length,6,'six fixed slots');eq(dock.controls.length,3,'three commands');
 for(const slot of [...dock.skills,...dock.controls]) ok(slot.w>0&&slot.x-slot.w/2>=field.left&&slot.x+slot.w/2<=field.right&&slot.y-18>=field.bottom&&slot.y+18<=field.top,'slot safe bounds '+w);
 for(const a of dock.skills) for(const b of dock.controls) ok(Math.abs(a.x-b.x)>=(a.w+b.w)/2||Math.abs(a.y-b.y)>=36,'independent action dock');
 ok(field.detail.x+field.detail.w/2<=field.right&&field.detail.y+field.detail.h/2<=field.top,'detail safe');
}
const effects=Array.from({length:10},(_,i)=>({effectId:'effect'+i,instanceId:'inst'+i,category:i<4?'buff':'debuff',tags:[],stacks:i===0?4:1,remainingDuration:3}));
const defs=[{id:'effect2',control:{kind:'stun'},triggers:[]},{id:'effect6',countedProtection:{},triggers:[]}];
const chips=battleStatusChipsV11(effects,defs);
eq(chips.map(c=>c.kind==='effect'?c.effect.instanceId:c.count),['inst2',3,'inst6',5],'priority and 4/6 overflow');eq(effects.length,10,'input not mutated');
// Load exact-size HD frame and retain/release, stale callback ignored. In stub we explicitly inject the SpriteFrame loader.
const oldLoad=cc.resources.load;const requests=[];cc.resources.load=(p,c,cb)=>requests.push({p,c,cb});
let changed=0;const backdrop=new TacticalTileMapBackdrop(new cc.Node('map'),()=>changed++);
backdrop.setProjection({cx:10,cy:-20,cell:64,width:12,height:8});backdrop.setPan(3,4);backdrop.ensureScenario('story.0-1',12,8);
eq(requests[0].p,'battle-maps/story-0-1/background-hd/spriteFrame','HD resource path');
const frame=new cc.SpriteFrame(1536,1024);let refs=0;frame.addRef=()=>refs++;frame.decRef=()=>refs--;
requests[0].cb(null,frame);ok(backdrop.ready,'HD ready');eq(backdrop.node.getPosition().x,13,'pan x');eq(backdrop.node.getPosition().y,-16,'pan y');eq(backdrop.node.getScale().x,.5,'128 source pixels at 64 screen');eq(refs,1,'asset retained');
backdrop.ensureScenario('story.0-2',16,12);eq(refs,0,'old HD released');requests[0].cb(null,frame);ok(!backdrop.ready,'stale HD callback ignored');requests[1].cb(null,new cc.SpriteFrame(100,100));ok(!backdrop.ready,'invalid dimensions rejected');backdrop.ensureScenario('story.0-1',12,8);backdrop.dispose();requests[2].cb(null,frame);ok(!backdrop.ready&&refs===0,'dispose suppresses late mount');eq(changed,1,'one completed mount');cc.resources.load=oldLoad;
// Hold handling on the actual map view. Cancel on drag, pinch and release; no double invocation.
const mv=new TacticalMapView(new TacticalUIFactory(()=>new cc.Node('hud'),()=>null));let moved=false,cancelled=false,inspected=0,ended=0;
const ports={beginMapPan:()=>true,moveMapPan:()=>{},endMapPan:()=>ended++,isMapPanMoved:()=>moved,wasMapPanCancelled:()=>cancelled};
const badge=new cc.Node('badge');mv.bindPanTap(badge,ports,()=>inspected++,true);const e=()=>({});const start=()=>badge.emit(cc.Node.EventType.TOUCH_START,e()),end=()=>badge.emit(cc.Node.EventType.TOUCH_END,e()),tick=()=>{for(let i=0;i<6;i++)mv.tick(.1)};
start();tick();eq(inspected,1,'held opens while pressed');end();eq(inspected,1,'release does not duplicate long press');start();moved=true;badge.emit(cc.Node.EventType.TOUCH_MOVE,e());tick();end();eq(inspected,1,'drag cancelled');moved=false;start();cancelled=true;tick();end();eq(inspected,1,'pinch cancelled');cancelled=false;start();badge.emit(cc.Node.EventType.TOUCH_CANCEL,e());tick();eq(inspected,1,'touch cancel');start();end();eq(inspected,2,'short tap accessible');
const flush=()=>new Promise(r=>setImmediate(r));
(async()=>{
 cc.director.__setScene(new cc.Node('Scene'));
 const pack=JSON.parse(JSON.stringify(require('../assets/resources/v11packs/story-battles.json'))),hero='story.0-1.lorn',target='bandit.leader.1',skill='rh.lorn.road_sunder';
 pack.units.find(u=>u.id==='rh.lorn').equippedSkillIds=[skill,'rh.lorn.guard'];pack.scenarios.find(s=>s.id==='story.0-1').units.find(u=>u.instanceId===target).position={x:4,y:3};
 const host=new TacticalPlaytestControllerV11(pack,'story.0-1');host.startBattle();const view=new V11TacticalBattleView(()=>{},()=>{},()=>{});view.bind(host);
 const before=host.save();view.battleInteractionController.tapUnit(hero);view.battleInteractionController.tapUnit(hero);eq(view.detailUnitId,hero,'second friendly tap details');
 view.battleInteractionController.tapUnit(target);await flush();ok(view.pending?.valid && view.pending.skillId===view.session.getReadModel().units.find(u=>u.unitId===hero).basicAttackSkillId,'direct enemy click previews basic attack');eq(host.save(),before,'direct basic preview does not mutate authority');view.battleInteractionController.tapUnit(target);eq(view.detailUnitId,target,'direct basic attack second click opens details');
 view.battleInteractionController.tapSkill(pack.skills.find(s=>s.id===skill));view.battleInteractionController.tapUnit(target);await flush();ok(view.pending?.valid,'first target tap creates authoritative preview');const token=view.pending.previewId;
 view.battleInteractionController.tapUnit(target);eq(view.detailUnitId,target,'second target tap details');eq(view.pending.previewId,token,'preview preserved');eq(host.save(),before,'no hidden commit');
 const names=view.hud.children.map(n=>n.name);eq(names.filter(n=>n.startsWith('V12Command_Skill_')||n.startsWith('V12EmptySkill_')).length,6,'actual HUD six slots');ok(!names.includes('V12Command_Attack')&&!names.includes('V12StatusPanel'),'no basic attack button or permanent info panel');ok(names.includes('V12Command_Confirm'),'explicit confirm');
 view.battleInteractionController.confirm();await flush();ok(view.lastSessionEventBatch?.engineEvents.some(e=>e.type==='damage.applied'),'explicit confirm creates committed damage');view.destroy();console.log('BATTLE_PHASE4C1_OK assertions='+count);
})().catch(e=>{console.error(e);process.exitCode=1});
