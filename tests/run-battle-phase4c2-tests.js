/** Phase 4C2 — real resource wiring, visual geometry and resource lifecycle, headless only. */
const assert=require('node:assert/strict'),path=require('path'),fs=require('fs'),Module=require('module');
const compiled=path.join(__dirname,'.build-view-run'), stub=path.join(compiled,'tests/cc-runtime-stub.js');
const oldLoad=Module._load;Module._load=function(n,...a){return oldLoad.call(this,n==='cc'?stub:n,...a)};
const cc=require(stub),load=r=>require(path.join(compiled,'assets/scripts',r));
const {BattleArtCache,actorArtGeometry,skillArtPaths,statusMotif}=load('BattleView/presentation/GothicBattleArt.js');
const {SkillPresentationRegistry}=load('BattleView/presentation/SkillPresentationRegistry.js');
const {V11TacticalBattleView}=load('BattleView/V11TacticalBattleView.js');
const {TacticalPlaytestControllerV11}=load('Battle/Engine/V11/TacticalPlaytestController.js');
const {TacticalUIFactory}=load('BattleView/common/TacticalUIFactory.js');
const {battleCommandDockV12}=load('BattleView/TacticalViewportV12.js');
const {calculateBattlefieldLayoutV11}=load('BattleView/TacticalCombatPresentationV11.js');
let n=0;const ok=(v,m)=>{assert.ok(v,m);n++},eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};
const root=path.join(__dirname,'../assets/resources'), catalog=require('../assets/resources/ravenholdt/battle-skill-presentations.json'),registry=new SkillPresentationRegistry();
for(const [id,p] of Object.entries(catalog.profiles)){
 for(const element of ['holy','blood','abyss','fire','bone',null]){
  const paths=skillArtPaths(registry.resolve(id),element);ok(fs.existsSync(path.join(root,paths.ground+'.png')),'ground exists');ok(fs.existsSync(path.join(root,paths.motif+'.png')),'motif exists');
  if(p.palette==='caster_effective')eq(paths.ground.split('/').at(-1),element||'neutral','current element; not a gameplay change');
 }
}
for(const cell of [18,32,64,128,180]){const g=actorArtGeometry(cell),scale=g.size/256;ok(Math.abs(g.y-104*scale-g.footY)<1e-8,'feet aligned');ok(Math.abs(g.headY-g.footY-cell*150/128)<1e-8,'150px reference');}
for(const [w,h] of [[1560,720],[1280,720],[960,640],[854,480],[740,360],[640,960],[800,450]]){const f=calculateBattlefieldLayoutV11(w,h,12,8);const d=battleCommandDockV12(f.actionBar.x,f.actionBar.y,f.actionBar.w-12,f.actionBar.h);for(const s of d.skills){ok(s.y-s.h/2>=f.bottom&&s.y+s.h/2<=f.top,'skill vertical safe');for(const c of d.controls)ok(Math.abs(s.x-c.x)>=(s.w+c.w)/2||Math.abs(s.y-c.y)>=(s.h+c.h)/2,'action area no overlap');}}
eq(statusMotif({control:{}}),'chain');eq(statusMotif({damageImmunity:{}}),'shield');eq(statusMotif({dotSnapshot:{}}),'drop');eq(statusMotif({weaponAttackPenalty:1}),'mirror');eq(statusMotif({category:'buff'}),'rose');
const prior=cc.resources.load, requests=[];cc.resources.load=(p,c,cb)=>requests.push({p,cb});
const cache=new BattleArtCache(),parent=new cc.Node('cache'),frame=new cc.SpriteFrame(256,256);let refs=0,ready=0;frame.addRef=()=>refs++;frame.decRef=()=>refs--;
const a=cache.mount(parent,'a','art/a',0,0,20,20,()=>ready++),b=cache.mount(parent,'b','art/a',0,0,20,20,()=>ready++);eq(requests.length,1,'dedup loads');a.destroy();requests[0].cb(null,frame);eq(ready,1,'dead waiter ignored');eq(refs,1,'single retained asset');ok(b.getComponent(cc.Sprite)?.spriteFrame===frame,'sprite mounted');
cache.mount(parent,'cached','art/a',0,0,20,20,()=>ready++);eq(ready,2,'immediate cached mount');eq(requests.length,1,'no extra request');const missing=cache.mount(parent,'missing','art/b',0,0,20,20,()=>ready++);requests[1].cb(new Error('missing'),null);ok(!missing.getComponent(cc.Sprite),'missing leaves fallback');cache.mount(parent,'missing2','art/b',0,0,20,20);eq(requests.length,2,'failed request cached');const late=cache.mount(parent,'late','art/c',0,0,20,20);cache.dispose();eq(refs,0,'release');requests[2].cb(null,frame);ok(!late.getComponent(cc.Sprite),'disposed ignores late callback');eq(refs,0,'late does not retain');cache.dispose();eq(refs,0,'idempotent');
cc.Widget.prototype.updateAlignment=function(){};const origNode=TacticalUIFactory.prototype.node;TacticalUIFactory.prototype.node=function(name,parent,w,h){const result=origNode.call(this,name,parent,w,h);if(!parent.children.includes(result))parent.addChild(result);return result};
const frames=new Map();cc.resources.load=(p,c,cb)=>{if(c===cc.SpriteFrame&&fs.existsSync(path.join(root,p.replace(/\/spriteFrame$/,'')+'.png'))){let f=frames.get(p);if(!f){f=new cc.SpriteFrame(256,256);f.refs=0;f.addRef=()=>f.refs++;f.decRef=()=>f.refs--;frames.set(p,f);}cb(null,f);}else prior.call(cc.resources,p,c,cb);};
cc.director.__setScene(new cc.Node('Scene'));const pack=JSON.parse(JSON.stringify(require('../assets/resources/v11packs/story-battles.json'))),host=new TacticalPlaytestControllerV11(pack,'story.0-1');host.startBattle();const before=host.save(),view=new V11TacticalBattleView(()=>{},()=>{},()=>{});view.bind(host);const unitId='story.0-1.lorn';view.battleInteractionController.tapUnit(unitId);
const walk=(p,name)=>{if(p.name===name)return p;for(const c of p.children){const r=walk(c,name);if(r)return r;}return null};const actor=walk(view.root,'V11TacticalUnit_'+unitId);ok(actor,'real battle actor');const body=walk(actor,'UnitStaticBody'),draft=walk(actor,'FullBodyDraft'),fallback=walk(actor,'UnitMissingArtFallback');ok(draft?.getComponent(cc.Sprite)?.spriteFrame,'full body sprite actually mounted');ok(!fallback.active,'text tile fallback hidden after load');ok(walk(walk(view.root,'V11UnitWorldInfo_'+unitId),'V11HpBarBg'),'health retained');view.mapView.syncNativeVisibility(id=>id===unitId);ok(!body.active,'native actor hides only static body');ok(walk(walk(view.root,'V11UnitWorldInfo_'+unitId),'V11HpBarBg').active,'HP still visible');view.mapView.syncNativeVisibility(()=>false);ok(body.active,'fallback restored');ok(walk(view.hud,'BattleHeroPortrait')?.getComponent(cc.Sprite)?.spriteFrame,'real portrait mounted');ok(walk(view.hud,'SkillElementGround')?.getComponent(cc.Sprite)?.spriteFrame,'ground in actual HUD');ok(walk(view.hud,'SkillFunctionMotif')?.getComponent(cc.Sprite)?.spriteFrame,'motif in actual HUD');ok(walk(view.hud,'SkillCommonFrame')?.getComponent(cc.Sprite)?.spriteFrame,'independent frame in actual HUD');
eq(host.save(),before,'rendering and selecting do not write battle state');view.destroy();for(const f of frames.values())eq(f.refs,0,'view disposed all cached frames');cc.resources.load=prior;
console.log('BATTLE_PHASE4C2_OK assertions='+n+' (resource-backed headless integration, not native rendering)');
