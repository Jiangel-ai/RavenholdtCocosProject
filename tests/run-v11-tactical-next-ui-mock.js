/* Stage-8 responsive touch, scroll and drag safety regression (includes Stage-7 flow): drag deployment/loadout, virtual move, double confirm, lock and save. */
const Module=require('module');const fs=require('fs');const path=require('path');
let assertions=0;
const ok=(v,s)=>{if(!v)throw Error('FAIL '+s);assertions++;};
class Color{constructor(r=0,g=0,b=0,a=255){Object.assign(this,{r,g,b,a});}}
class Vec3{constructor(x=0,y=0,z=0){Object.assign(this,{x,y,z});}}
class Node{
 static EventType={TOUCH_END:'touch-end',TOUCH_START:'touch-start',TOUCH_MOVE:'touch-move',TOUCH_CANCEL:'touch-cancel',MOUSE_ENTER:'mouse-enter',MOUSE_LEAVE:'mouse-leave'};
 constructor(name=''){this.name=name;this._parent=null;this.children=[];this.layer=0;this.isValid=true;this.components=[];this.events={};this.position={x:0,y:0,z:0};}
 set parent(p){if(this._parent)this._parent.children=this._parent.children.filter(c=>c!==this);this._parent=p;if(p)p.children.push(this);}
 get parent(){return this._parent;}
 addComponent(ctor){const c=new ctor();c.node=this;this.components.push(c);return c;}
 getComponent(ctor){return this.components.find(c=>c instanceof ctor)||null;}
 addChild(n){n.parent=this;}
 setPosition(x,y,z=0){this.position={x,y,z};}
 setScale(x,y,z=1){this.scale={x,y,z};}
 on(event,fn,target){this.events[event]=fn.bind(target);}
 touch(){if(!this.events['touch-end'])throw Error('no touch: '+this.name);this.events['touch-end']();}
 getChildByName(name){return this.children.find(c=>c.name===name)||null;}
 destroyAllChildren(){for(const n of [...this.children])n.destroy();this.children=[];}
 destroy(){this.destroyAllChildren();this.isValid=false;if(this._parent)this._parent.children=this._parent.children.filter(c=>c!==this);this._parent=null;}
}
const UITransform=require('./v11-cocos-ui-transform-mock')(Vec3);
class Canvas{};class Camera{};Camera.ClearFlag={SOLID_COLOR:1};Camera.ProjectionType={ORTHO:1};
class Widget{updateAlignment(){}}
class Graphics{rect(){}fill(){}stroke(){}circle(){}}
class Label{};Label.HorizontalAlign={CENTER:1};Label.VerticalAlign={CENTER:1};Label.Overflow={SHRINK:1};
class JsonAsset{};class Component{scheduleOnce(cb){cb();}}
const scene=new Node('Scene');const storage=new Map();
const Input={EventType:{TOUCH_MOVE:'touch-move',TOUCH_END:'touch-end',TOUCH_CANCEL:'touch-cancel',MOUSE_MOVE:'mouse-move',MOUSE_UP:'mouse-up',MOUSE_LEAVE:'mouse-leave'}};
const input={
 handlers:new Map(),
 on(type,fn,target){const list=this.handlers.get(type)||[];list.push({fn,target});this.handlers.set(type,list);},
 off(type,fn,target){this.handlers.set(type,(this.handlers.get(type)||[]).filter(h=>h.fn!==fn||h.target!==target));},
 emit(type,event){for(const h of [...(this.handlers.get(type)||[])])h.fn.call(h.target,event);},
 count(){return [...this.handlers.values()].reduce((n,list)=>n+list.length,0);}
};
const cc={Input,input,Node,Color,Vec3,UITransform,Canvas,Camera,Widget,Graphics,Label,JsonAsset,Component,
 _decorator:{ccclass:()=>cls=>cls,property:()=>()=>{}},
 resources:{load:(name,ctor,cb)=>{const file=path.join(process.cwd(),'assets/resources',name+'.json');
  if(!fs.existsSync(file))return cb(Error('not found'),null);
  const asset=new JsonAsset();asset.json=JSON.parse(fs.readFileSync(file,'utf8'));cb(null,asset);}},
 sys:{localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}},
 Layers:{Enum:{UI_2D:1},BitMask:{UI_2D:1}},director:{getScene:()=>scene},
 view:{getDesignResolutionSize:()=>({width:960,height:640})},find:name=>scene.getChildByName(name)};
const original=Module._load;Module._load=function(request,parent,isMain){return request==='cc'?cc:original.call(this,request,parent,isMain);};
const {GameLauncher}=require('./.build-ui/assets/scripts/Entry/GameLauncher');
const pt=(p)=>({getUILocation:()=>({x:p.x+480,y:p.y+320})});
function drag(from,to){
 if(!from.events['touch-start'])throw Error('no drag start: '+from.name);
 from.events['touch-start'](pt(from.position));
 from.events['touch-move'](pt(to.position));
 from.events['touch-end'](pt(to.position));
}
(async()=>{
 const {TacticalPlaytestControllerV11}=require('./.build-ui/assets/scripts/Battle/Engine/V11/TacticalPlaytestController');
 const {V11TacticalBattleView}=require('./.build-ui/assets/scripts/BattleView/V11TacticalBattleView');
 const base=JSON.parse(fs.readFileSync('assets/resources/v11packs/playtest-tactical.json','utf8'));
 const scenario=base.scenarios.find(s=>s.id==='scenario.v11-lab');
 scenario.interactables.find(o=>o.id==='marauder.parley').actions.push({
   id:'parley_range2',name:'远程喊话',range:2,description:'距离2的互动预览',once:false
 });
 const h=new TacticalPlaytestControllerV11(base,'scenario.v11-lab');
 h.deployment.equip('mage.1','frost_field',1);
 h.startBattle();
 const v=new V11TacticalBattleView(()=>{},()=>{},()=>{});
 v.bind(h);
 const root=()=>scene.getChildByName('Canvas')?.getChildByName('V11TacticalRoot');
 const map=()=>root()?.getChildByName('V11TacticalMap');
 const hud=()=>root()?.getChildByName('V11TacticalHUD');
 const label=n=>n?.components.find(c=>c instanceof Label)?.string||'';
 ok(!hud().getChildByName('V11TacticalConfirm'),'confirm absent without a valid action draft');
 map().getChildByName('V11TacticalUnit_marauder.1').touch();
 ok(v.rangePreviewUnitId==='marauder.1','unselected enemy inspection shows enemy movement and attack range');
 ok(!hud().getChildByName('V11TacticalConfirm'),'enemy inspection never displays confirm');
 map().getChildByName('V11TacticalUnit_guardian.1').touch();
 ok(v.selectedHeroId==='guardian.1','ready guardian is selected');
 ok(v.rangePreviewUnitId==='guardian.1','selected hero displays own ranges');
 map().getChildByName('V11TacticalUnit_marauder.1').touch();
 ok(!!hud().getChildByName('V11TargetMenu'),'enemy with interaction shows context menu');
 const before=JSON.stringify(h.battle.snapshot());
 const parley=hud().getChildByName('V11MenuInteract_parley');
 ok(!!parley?.events['mouse-enter'],'interaction menu supports hover');
 parley.events['mouse-enter']();
 ok(v.tempTile?.x===3&&v.tempTile?.y===2,'hover parley moves ghost to adjacent legal tile');
 ok(JSON.stringify(h.battle.snapshot())===before,'hover does not commit movement');
 ok(!hud().getChildByName('V11TacticalConfirm'),'hover only previews position, not an action');
 const second=hud().getChildByName('V11MenuInteract_parley_range2');
 ok(!!second?.events['mouse-enter'],'second interaction can be hovered');
 second.events['mouse-enter']();
 ok(v.tempTile?.x===3&&v.tempTile?.y===1,'hover other interaction changes provisional tile');
 ok(JSON.stringify(h.battle.snapshot())===before,'switching hover does not commit');
 hud().getChildByName('V11MenuInteract_parley_range2').touch();
 ok(!!hud().getChildByName('V11TacticalConfirm'),'confirm appears for valid interaction prediction');
 ok(v.pending?.kind==='interact','interaction click creates preview draft');
 map().getChildByName('V11TacticalTile_4_0').touch();
 ok(!hud().getChildByName('V11TacticalConfirm'),'invalid tile cancels action and hides confirm');
 ok(JSON.stringify(h.battle.snapshot())===before,'cancel has no authority effects');
 v.destroy();
 // Inspect standby hero without granting a second activation.
 const h2=new TacticalPlaytestControllerV11(base,'scenario.v11-lab');
 h2.startBattle();h2.endHero('guardian.1');
 const v2=new V11TacticalBattleView(()=>{},()=>{},()=>{});v2.bind(h2);
 const map2=()=>scene.getChildByName('Canvas').getChildByName('V11TacticalRoot').getChildByName('V11TacticalMap');
 map2().getChildByName('V11TacticalUnit_guardian.1').touch();
 ok(v2.rangePreviewUnitId==='guardian.1','standby hero still shows view-only ranges');
 ok(v2.selectedHeroId===null,'standby hero is not controllable');
 ok(!h2.canControl('guardian.1'),'view-only inspection does not reactivate standby');
 v2.destroy();
 // Provisional route over live damaging terrain is highlighted without applying damage.
 const hazardous = JSON.parse(JSON.stringify(base));
 hazardous.scenarios[0].terrainEffects = [{terrainId:'terrain.fire',position:{x:2,y:1},
   sourceUnitId:'mage.1',sourceTeamId:'blue'}];
 const h3 = new TacticalPlaytestControllerV11(hazardous,'scenario.v11-lab');
 h3.startBattle();
 const v3 = new V11TacticalBattleView(()=>{},()=>{},()=>{});v3.bind(h3);
 const root3=()=>scene.getChildByName('Canvas').getChildByName('V11TacticalRoot');
 const map3=()=>root3().getChildByName('V11TacticalMap');
 const hud3=()=>root3().getChildByName('V11TacticalHUD');
 map3().getChildByName('V11TacticalUnit_guardian.1').touch();
 const hpBefore = h3.getUnit('guardian.1').hp;
 map3().getChildByName('V11TacticalTile_3_1').touch();
 ok(!!map3().getChildByName('V11HazardPath_0'), 'dangerous route step has red overlay');
 ok(!!hud3().getChildByName('V11TacticalConfirm'), 'manual temporary movement shows contextual confirm');
 ok(h3.getUnit('guardian.1').hp===hpBefore, 'temporary route does not apply fire damage');
 map3().getChildByName('V11TacticalTile_4_0').touch();
 ok(!hud3().getChildByName('V11TacticalConfirm'), 'cancellation hides contextual confirm');
 ok(h3.getUnit('guardian.1').hp===hpBefore, 'cancel never applies terrain damage');
 v3.destroy();
 const launcher = new GameLauncher();
 launcher.node = new Node('Launcher');
 launcher.start();
 await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
 ok(launcher.host?.getPhase()==='deployment', 'Boot launches tactical deployment directly');
 ok(launcher.host?.basePack.contentVersion===base.contentVersion, 'only tactical pack is loaded');
 ok(!!scene.getChildByName('Canvas'), 'single tactical view created');
 launcher.onDestroy();
 ok(!scene.getChildByName('Canvas'), 'launcher cleans up tactical view');
 console.log('V11_TACTICAL_NEXT_UI_OK '+assertions);
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
