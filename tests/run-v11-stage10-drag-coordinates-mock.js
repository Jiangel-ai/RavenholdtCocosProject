/* Production-like viewport-to-world drag/drop regression. */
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
 const pack=JSON.parse(fs.readFileSync('assets/resources/v11packs/playtest-tactical.json','utf8'));
 const host=new TacticalPlaytestControllerV11(pack,'scenario.v11-lab');
 const v=new V11TacticalBattleView(()=>{},()=>{},()=>{});
 v.bind(host);
 const canvas=scene.getChildByName('Canvas');
 const root=canvas.getChildByName('V11TacticalRoot');
 const map=root.getChildByName('V11TacticalMap');
 const hud=root.getChildByName('V11TacticalHUD');
 let viewport={width:960,height:640};
 let origin={x:0,y:0};
 cc.view.getVisibleSize=()=>viewport;
 cc.view.getVisibleOrigin=()=>origin;
 const pointer=(node)=>{
   const world=node.getComponent(UITransform).convertToWorldSpaceAR(new Vec3(0,0,0));
   // The UI camera follows the Canvas; getUILocation is Canvas-viewport space.
   const inCanvas=canvas.getComponent(UITransform).convertToNodeSpaceAR(world);
   return {x:inCanvas.x+viewport.width/2+origin.x,
           y:inCanvas.y+viewport.height/2+origin.y};
 };
 const eventAt=(p)=>({getUILocation:()=>p,getAllTouches:()=>[{}]});
 const near=(a,b)=>Math.abs(a-b)<.0001;
 const ghostAt=(target)=>{
   const ghost=hud.getChildByName('V11DragGhost');
   ok(!!ghost,'drag ghost exists');
   ok(near(ghost.position.x,target.position.x)&&near(ghost.position.y,target.position.y),
      'drag ghost follows pointer in root-local space');
   const p=pointer(ghost), t=pointer(target);
   ok(near(p.x,t.x)&&near(p.y,t.y),'ghost world position coincides with touch');
 };
 function drag(from,to,checkGhost=true){
   const start=eventAt(pointer(from));const end=eventAt(pointer(to));
   from.events['touch-start'](start);
   ok(!hud.getChildByName('V11DragGhost'),'no ghost on touch start');
   from.events['touch-move'](end);
   if(checkGhost)ghostAt(to);
   from.events['touch-end'](end);
   ok(!hud.getChildByName('V11DragGhost'),'ghost disposed after drop');
 }
 const roster=(id)=>hud.getChildByName('V11Roster_'+id);
 const tile=(x,y)=>map.getChildByName('V11TacticalTile_'+x+'_'+y);
 const unit=(id)=>map.getChildByName('V11TacticalUnit_'+id);
 const slot=(i)=>hud.getChildByName('V11SkillSlot_'+i);
 const lib=(id)=>hud.getChildByName('V11Library_'+id);
 // The former mock subtracted half the viewport inside convertToNodeSpaceAR,
 // concealing the production bug. Here world and node coordinates are distinct.
 const center=v.local(eventAt({x:480,y:320}));
 ok(near(center.x,0)&&near(center.y,0),'UI viewport centre maps to root origin');
 const source=roster('guardian.reserve');
 const sourceLocal=v.local(eventAt(pointer(source)));
 ok(near(sourceLocal.x,source.position.x)&&near(sourceLocal.y,source.position.y),
    'pointer over roster maps to roster local coordinates');
 // Realistic canvas/root translations and non-uniform scaling.
 canvas.setPosition(23,-11);canvas.setScale(1.08,.92);
 root.setPosition(16,-9);root.setScale(.86,1.14);
 origin={x:17,y:9};
 const src=roster('guardian.reserve');
 const srcLocal=v.local(eventAt(pointer(src)));
 ok(near(srcLocal.x,src.position.x)&&near(srcLocal.y,src.position.y),
    'canvas/root transform + visible origin correctly inverted');
 drag(src,tile(0,3));
 ok(host.deployment.get('guardian.reserve').position.x===0&&
    host.deployment.get('guardian.reserve').position.y===3,
    'hero drop uses same corrected coordinate as ghost');
 drag(unit('guardian.reserve'),roster('guardian.reserve'));
 ok(host.deployment.get('guardian.reserve').position===null,'drag from map to roster benches hero');
 // Equipment uses the same coordinate conversion as deployment.
 roster('mage.1').touch();
 ok(!!lib('frost_field'),'frost skill is offered');
 drag(lib('frost_field'),slot(1));
 ok(host.deployment.get('mage.1').skills[1]==='frost_field',
    'skill drop into target slot works under transformed Canvas');
 const first=host.deployment.get('mage.1').skills[0];
 drag(slot(1),slot(0));
 ok(host.deployment.get('mage.1').skills[0]==='frost_field'&&
    host.deployment.get('mage.1').skills[1]===first,'equipped slots swap with correct hit tests');
 // Small finger jitter is a tap, not a drag; cancelled gesture must never commit.
 const cancelSource=lib('firebolt');
 const before=JSON.stringify(host.deployment.get('mage.1').skills);
 const startPoint=pointer(cancelSource);
 cancelSource.events['touch-start'](eventAt(startPoint));
 cancelSource.events['touch-move'](eventAt({x:startPoint.x+3,y:startPoint.y+4}));
 ok(!hud.getChildByName('V11DragGhost'),'jitter below threshold does not create ghost');
 cancelSource.events['touch-cancel']();
 cancelSource.events['touch-end'](eventAt(pointer(slot(0))));
 ok(JSON.stringify(host.deployment.get('mage.1').skills)===before,
    'cancelled skill drag does not alter loadout');
 // Resize and recompute UI coordinates; drag stays aligned on compact landscape.
 canvas.getComponent(UITransform).setContentSize(854,480);
 viewport={width:854,height:480};
 v.tick(.016);
 const newSource=roster('guardian.reserve');
 const newTarget=tile(0,3);
 const newLocal=v.local(eventAt(pointer(newTarget)));
 ok(near(newLocal.x,newTarget.position.x)&&near(newLocal.y,newTarget.position.y),
    'compact landscape touch maps to target after resize');
 drag(newSource,newTarget);
 ok(host.deployment.get('guardian.reserve').position.x===0&&
    host.deployment.get('guardian.reserve').position.y===3,
    'resized landscape still allows hero deployment');
 // Creator dispatches node TOUCH_CANCEL (not TOUCH_END) when a drag is
 // released OUTSIDE the source card. The global TOUCH_END must commit the drop.
 function nativeDrag(from,to,id=71){
   const start={...eventAt(pointer(from)),getID:()=>id};
   const end={...eventAt(pointer(to)),getID:()=>id};
   from.events['touch-start'](start);
   ok(input.count()===6,'touch and mouse release streams captured on start');
   input.emit(Input.EventType.TOUCH_MOVE,end);
   ghostAt(to);
   from.events['touch-cancel'](end); // the actual Cocos node release-outside event
   ok(!!hud.getChildByName('V11DragGhost'),'node cancel does not discard a valid drag');
   input.emit(Input.EventType.TOUCH_END,end);
   ok(!hud.getChildByName('V11DragGhost'),'global end disposes ghost');
   ok(input.count()===0,'global drag listeners removed after drop');
 }
 // Field -> field swaps two deployed units; roster -> field deploys a reserve.
 nativeDrag(unit('guardian.1'),unit('mage.1'));
 ok(host.deployment.get('guardian.1').position.x===0&&host.deployment.get('guardian.1').position.y===2,
    'native release-outside swaps field guardian');
 ok(host.deployment.get('mage.1').position.x===1&&host.deployment.get('mage.1').position.y===1,
    'native release-outside swaps field mage');
 nativeDrag(unit('guardian.1'),roster('guardian.1'));
 ok(host.deployment.get('guardian.1').position===null,'native field-to-roster withdraws hero');
 nativeDrag(roster('mage.reserve'),tile(1,3));
 ok(host.deployment.get('mage.reserve').position?.y===3,'native reserve-to-empty deploys hero');
 nativeDrag(roster('frost.reserve'),unit('mage.reserve'));
 ok(host.deployment.get('frost.reserve').position?.y===3 &&
    host.deployment.get('mage.reserve').position===null,'native reserve-to-field replaces occupant');
 nativeDrag(unit('frost.reserve'),unit('guardian.reserve'));
 ok(host.deployment.get('frost.reserve').position?.x===0&&
    host.deployment.get('guardian.reserve').position?.x===1,'native field-to-field swaps');
 // Skill slot -> library must actually unequip and leave a nullable slot.
 roster('mage.1').touch();
 const oldSkill=host.deployment.get('mage.1').skills[0];
 nativeDrag(slot(0),lib('firebolt'));
 ok(host.deployment.get('mage.1').skills[0]===null,'native slot-to-library unequips');
 ok(!!lib('frost_field'),'unequipped skill appears in library');
 nativeDrag(lib('frost_field'),slot(0));
 ok(host.deployment.get('mage.1').skills[0]==='frost_field','native library-to-slot equips');
 nativeDrag(slot(0),slot(1));
 ok(host.deployment.get('mage.1').skills[1]==='frost_field','native slot-to-slot swaps');
 // Browser mouse drags must also finish on global MOUSE_UP.
 const mouseSource=roster('mage.reserve'), mouseTarget=tile(1,3);
 mouseSource.events['touch-start'](eventAt(pointer(mouseSource)));
 input.emit(Input.EventType.MOUSE_MOVE,eventAt(pointer(mouseTarget)));
 ok(!!hud.getChildByName('V11DragGhost'),'mouse movement creates drag ghost');
 mouseSource.events['touch-cancel'](eventAt(pointer(mouseTarget)));
 input.emit(Input.EventType.MOUSE_UP,eventAt(pointer(mouseTarget)));
 ok(host.deployment.get('mage.reserve').position?.y===3,'mouse up outside source commits replacement');
 ok(input.count()===0,'mouse drag listeners cleaned');
 // Genuine system cancel is NOT a drop, and must not leak global listeners.
 const canceled=JSON.stringify(host.deployment.save());
 const csource=roster('guardian.1'), ctarget=tile(0,2);
 csource.events['touch-start']({...eventAt(pointer(csource)),getID:()=>101});
 input.emit(Input.EventType.TOUCH_MOVE,{...eventAt(pointer(ctarget)),getID:()=>101});
 input.emit(Input.EventType.TOUCH_CANCEL,{...eventAt(pointer(ctarget)),getID:()=>101});
 ok(input.count()===0,'system cancel releases global capture');
 ok(JSON.stringify(host.deployment.save())===canceled,'system cancel never commits');
 // A different finger cannot finish the captured drag.
 const isource=roster('guardian.1'), itarget=tile(0,2);
 isource.events['touch-start']({...eventAt(pointer(isource)),getID:()=>201});
 input.emit(Input.EventType.TOUCH_MOVE,{...eventAt(pointer(itarget)),getID:()=>201});
 input.emit(Input.EventType.TOUCH_END,{...eventAt(pointer(itarget)),getID:()=>202});
 ok(input.count()===6,'unrelated touch end ignored');
 ok(JSON.stringify(host.deployment.save())===canceled,'unrelated touch end does not commit');
 input.emit(Input.EventType.TOUCH_END,{...eventAt(pointer(itarget)),getID:()=>201});
 ok(host.deployment.get('guardian.1').position?.x===0,'matching touch end commits');
 ok(input.count()===0,'no drag listener leak after all gestures');
 // A normal short tap remains a tap; a re-render cancels pending global capture.
 const tapCard=roster('mage.1'), tapPoint=eventAt(pointer(tapCard));
 tapCard.events['touch-start'](tapPoint);
 tapCard.events['touch-end'](tapPoint);
 ok(v.inspectedId==='mage.1','short tap still selects hero details');
 ok(input.count()===0,'tap removes global listeners');
 const stale=roster('frost.reserve');
 stale.events['touch-start'](eventAt(pointer(stale)));
 ok(input.count()===6,'pending drag capture exists');
 v.render();
 ok(input.count()===0,'render cancels capture before destroying touch source');
 v.destroy();
 ok(!scene.getChildByName('Canvas'),'view and owned canvas disposed');
 console.log('V11_STAGE10_DRAG_COORDINATES_MOCK_OK '+assertions);
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
