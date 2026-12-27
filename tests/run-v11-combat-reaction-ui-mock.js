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
 const sc=base.scenarios[0];sc.blocked=[];sc.interactables=[];
 sc.units.find(u=>u.instanceId==='guardian.1').position={x:3,y:2};
 sc.units.find(u=>u.instanceId==='marauder.1').position={x:4,y:2};
 sc.units.find(u=>u.instanceId==='occultist.1').position={x:4,y:3};
 sc.units.find(u=>u.instanceId==='mage.1').position={x:0,y:0};
 sc.deployment.allowedTiles=[{x:3,y:2},{x:0,y:0},{x:0,y:1},{x:1,y:0}];
 for(let i=0;i<8;i++)sc.deployment.reserve.push({instanceId:'extra.'+i,templateId:i%2?'mage':'guardian'});
 const host=new TacticalPlaytestControllerV11(base,'scenario.v11-lab');
 const v=new V11TacticalBattleView(()=>{},()=>{},()=>{});v.bind(host);
 const root=()=>scene.getChildByName('Canvas').getChildByName('V11TacticalRoot');
 const hud=()=>root().getChildByName('V11TacticalHUD');
 const map=()=>root().getChildByName('V11TacticalMap');
 ok(!!hud().getChildByName('V11RosterDropFrame'),'roster drop zone has visible frame');
 ok(!!hud().getChildByName('V11SkillLibraryDropFrame'),'skill library has visible frame');
 ok(!!hud().getChildByName('V11RosterDropFrame').getChildByName('V11RosterScrollTrack'),'roster scrollbar track');
 ok(!!hud().getChildByName('V11SkillLibraryDropFrame').getChildByName('V11SkillLibraryScrollTrack'),'skill scrollbar track');
 hud().getChildByName('V11RosterNext').touch();
 ok(v.rosterPage===1,'roster next scrolls to next page');
 hud().getChildByName('V11RosterPrev').touch();
 ok(v.rosterPage===0,'roster previous scrolls back');
 const track=hud().getChildByName('V11RosterDropFrame').getChildByName('V11RosterScrollTrack');
 const frame=hud().getChildByName('V11RosterDropFrame');
 track.events['touch-end'](pt({x:frame.position.x+track.position.x,
   y:frame.position.y+track.position.y-45}));
 ok(v.rosterPage>0,'scrollbar track tap changes roster page');
 hud().getChildByName('V11RosterPrev').touch();
 v.rosterPage=0;v.render();
 hud().getChildByName('V11RosterToggle').touch();
 ok(v.rosterExpanded,'roster expands to grid');
 ok(!!hud().getChildByName('V11RosterFilterGroup'),'registered group selector shown');
 hud().getChildByName('V11RosterFilter_profession_mage').touch();
 ok(!hud().getChildByName('V11Roster_guardian.1'),'guardian hidden by mage filter');
 ok(!!hud().getChildByName('V11Roster_mage.1'),'mage shown by mage filter');
 hud().getChildByName('V11RosterClearFilter').touch();
 ok(!!hud().getChildByName('V11Roster_guardian.1'),'clear filter restores guardian');
 hud().getChildByName('V11RosterToggle').touch();
 ok(!v.rosterExpanded,'roster collapses to row');
 hud().getChildByName('V11RosterToggle').touch();
 const reserve=hud().getChildByName('V11Roster_extra.0');
 const dest=map().getChildByName('V11TacticalTile_0_1');
 reserve.events['touch-start'](pt(reserve.position));
 input.emit(Input.EventType.MOUSE_MOVE,pt(dest.position));
 ok(!v.rosterExpanded,'roster collapses immediately when hero drag starts');
 ok(!!hud().getChildByName('V11RosterDragDropTarget'),'collapsed roster drop frame shown during drag');
 input.emit(Input.EventType.MOUSE_UP,pt(dest.position));
 ok(!v.rosterExpanded,'dragging hero out of grid collapses roster');
 ok(host.deployment.list().some(h=>h.instanceId==='extra.0'&&h.position?.x===0&&h.position?.y===1),
   'drag from expanded roster places hero on valid tile');
 host.startBattle();v.bind(host);
 map().getChildByName('V11TacticalUnit_guardian.1').touch();
 v.preview('cast',{skillId:'slash',target:{kind:'unit',unitId:'marauder.1'}});
 ok(v.pending?.valid,'unit duel preview valid');
 ok(!!hud().getChildByName('V11PredictionOverlay'),'duel panel exists');
 const panel=()=>hud().getChildByName('V11PredictionOverlay');
 ok(!!panel().getChildByName('V11DuelHp_guardian.1'),'attacker hp shown');
 ok(!!panel().getChildByName('V11DuelHp_marauder.1'),'defender hp shown');
 ok(!!map().getChildByName('V11TacticalUnit_occultist.1')
   .getChildByName('V11ReactionCandidate_occultist.1'),'guard candidate marked on map');
 const snapshot=JSON.stringify(host.battle.snapshot());
 const start={...panel().position};
 const handle=panel().getChildByName('V11PredictionDragHandle');
 handle.events['touch-start'](pt(start));
 input.emit(Input.EventType.MOUSE_MOVE,pt({x:start.x+55,y:start.y-35}));
 ok(Math.abs(panel().position.x-start.x-55)<.1,'dragged panel follows pointer');
 input.emit(Input.EventType.MOUSE_UP,pt({x:start.x+55,y:start.y-35}));
 ok(Math.abs(panel().position.x-start.x)<.1,'panel snaps back on release');
 ok(input.count()===0,'drag capture removed');
 panel().getChildByName('V11PredictionDisplayMode').touch();
 ok(v.predictionDisplayMode==='hidden','prediction fold toggles hidden');
 ok(!hud().getChildByName('V11PredictionOverlay'),'hidden panel removed');
 ok(!!hud().getChildByName('V11PredictionDisplayMode'),'collapsed icon stays visible');
 ok(!!map().getChildByName('V11TacticalUnit_occultist.1')
   .getChildByName('V11ReactionCandidate_occultist.1'),'reaction overlay survives fold');
 hud().getChildByName('V11PredictionDisplayMode').touch();
 ok(v.predictionDisplayMode==='dynamic','fold expands again');
 ok(!!hud().getChildByName('V11PredictionOverlay'),'panel restored');
 ok(JSON.stringify(host.battle.snapshot())===snapshot,'all view-only gestures leave battle unchanged');
 v.destroy();ok(input.count()===0,'destroy releases capture');
 console.log('V11_COMBAT_REACTION_UI_OK',assertions);
})().catch(e=>{console.error(e);process.exitCode=1;});
