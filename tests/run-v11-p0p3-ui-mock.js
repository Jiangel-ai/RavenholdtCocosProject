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
class Button {
 static EventType={CLICK:'click'};static Transition={NONE:0};
 constructor(){this.interactable=true;}
 set node(n){this._node=n;let pressed=false;
  n.on(Node.EventType.TOUCH_START,()=>{pressed=true;},this);
  n.on(Node.EventType.TOUCH_CANCEL,()=>{pressed=false;},this);
  n.on(Node.EventType.TOUCH_END,()=>{const accept=pressed;pressed=false;
   if(accept&&this.interactable)n.events['click']?.();},this);
 }
 get node(){return this._node;}
}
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
const cc={Input,input,Node,Color,Vec3,UITransform,Canvas,Camera,Widget,Graphics,Label,Button,JsonAsset,Component,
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
 let restartCalls=0, saveCalls=0, loadCalls=0;
 const v=new V11TacticalBattleView(()=>restartCalls++,()=>saveCalls++,()=>loadCalls++);v.bind(host);
 const root=()=>scene.getChildByName('Canvas').getChildByName('V11TacticalRoot');
 const hud=()=>root().getChildByName('V11TacticalHUD');
 const map=()=>root().getChildByName('V11TacticalMap');
 const content=()=>map().getChildByName('V11MapContent');
 const worldPoint=node=>{
  const t=node.getComponent(UITransform);
  const w=t.convertToWorldSpaceAR(new Vec3());
  return {x:w.x,y:w.y};
 };
 const event=p=>({getUILocation:()=>({x:p.x+480,y:p.y+320}),getID:()=>0,getAllTouches:()=>[{}]});
 const center=node=>event(worldPoint(node));
 const get=name=>hud().getChildByName(name);
 const click=node=>{
  ok(!!node,'click target exists');
  node.events[Node.EventType.TOUCH_START]?.(center(node));
  node.events[Node.EventType.TOUCH_END]?.(center(node));
 };
 const dragTo=(node,p)=>{
  ok(!!node?.events[Node.EventType.TOUCH_START],'drag source');
  node.events[Node.EventType.TOUCH_START](center(node));
  input.emit(Input.EventType.MOUSE_MOVE,event(p));
  input.emit(Input.EventType.MOUSE_UP,event(p));
 };
 const captures=[];
 const trace=rootNode=>{
   const out=[];
   const walk=(node,path)=>{
     const p=path+'/'+node.name;
     out.push([p,Number((node.position?.x||0).toFixed(3)),Number((node.position?.y||0).toFixed(3)),
       node.getComponent(UITransform)?.contentSize?.width ?? null,
       node.getComponent(UITransform)?.contentSize?.height ?? null]);
     for(const child of node.children)walk(child,p);
   };
   walk(rootNode,'');return out;
 };
 const capture=label=>captures.push({label,phase:host.getPhase(),tree:trace(root())});
 const countMaps=()=>map().children.filter(n=>n.name==='V11MapContent').length;
 capture('initial-deployment');
 ok(v.deploymentController.state.selectedHeroId===null,'deployment state starts in controller');
 ok(v.deploymentHUD.rosterRect===v.deployRosterRect,'roster hit rectangle has one owner');
 ok(countMaps()===1,'exactly one map at deployment');
 ok(!!content().getChildByName('V11TacticalTile_0_0'),'shared map tile exists');
 ok(!!content().getChildByName('V11TacticalUnit_guardian.1'),'deployed unit shown');
 ok(!!get('V11DeployRoster'),'candidate drawer exists');
 ok(!!get('V11DeployConfig'),'config drawer exists');
 ok(!!get('V11DeployStart'),'start button exists');
 const originalPos=host.deployment.get('guardian.1').position;
 const tile=content().getChildByName('V11TacticalTile_'+originalPos.x+'_'+originalPos.y);
 const c=worldPoint(tile);
 ok(v.gridAt(c)?.x===originalPos.x&&v.gridAt(c)?.y===originalPos.y,'unmoved grid inverse');
 const snapshot=JSON.stringify(host.deployment.save());
 // Map pan from an empty grid, preserving authoritative data.
 const blank=content().getChildByName('V11TacticalTile_3_1');
 const start=worldPoint(blank);
 blank.events[Node.EventType.TOUCH_START](event(start));
 input.emit(Input.EventType.MOUSE_MOVE,event({x:start.x+50,y:start.y-25}));
 ok(Math.abs(content().position.x-50)<1e-4,'map pans horizontally');
 ok(Math.abs(content().position.y+25)<1e-4,'map pans vertically');
 input.emit(Input.EventType.MOUSE_UP,event({x:start.x+50,y:start.y-25}));
 ok(JSON.stringify(host.deployment.save())===snapshot,'map pan does not change deployment authority');
 capture('deployment-panned');
 const after=worldPoint(content().getChildByName('V11TacticalTile_'+originalPos.x+'_'+originalPos.y));
 ok(v.gridAt(after)?.x===originalPos.x&&v.gridAt(after)?.y===originalPos.y,'panned grid inverse');
 // Click tabs after pan, without changing underlying deployment.
 click(get('V11DeployCard_guardian.1'));
 ok(v.deploymentController.state.selectedHeroId==='guardian.1','selection belongs to deployment controller');
 click(get('V11DeployTab_skill'));
 ok(!!get('V11DeploySlotsTitle'),'skill tab usable');
 ok(v.deploymentController.state.activeTab==='skill','skill tab belongs to deployment state');
 capture('deployment-skill-tab');
 click(get('V11DeployTab_equip'));
 ok(!!get('V11DeployEquipHint'),'equipment placeholder usable');
 ok(v.deploymentController.state.activeTab==='equip','equipment tab belongs to deployment state');
 capture('deployment-equip-tab');
 click(get('V11DeployTab_detail'));
 ok(!!get('V11DeployDetailPage'),'detail tab usable');
 ok(v.deploymentController.state.activeTab==='detail','detail tab belongs to deployment state');
 capture('deployment-detail-tab');
 // Drag a deployed unit into the candidate panel, which must complete on a single release.
 const current=host.deployment.get('guardian.1');ok(!!current.position,'hero initially deployed');
 const hero=content().getChildByName('V11TacticalUnit_guardian.1');
 dragTo(hero, worldPoint(get('V11DeployRoster')));
 ok(host.deployment.get('guardian.1').position===null,'drag to roster background immediately benches');
 ok(input.count()===0,'global pointer capture released');
 ok(countMaps()===1,'still one map after bench');
 // Drag candidate to permitted tile while map is offset.
 const reserve=get('V11DeployCard_guardian.1');
 const allowed=host.deployment.allowedTiles.find(t=>!host.deployment.list().some(h=>h.position?.x===t.x&&h.position?.y===t.y));
 ok(!!allowed,'at least one free deploy cell');
 const allowedNode=content().getChildByName('V11TacticalTile_'+allowed.x+'_'+allowed.y);
 dragTo(reserve,worldPoint(allowedNode));
 ok(host.deployment.get('guardian.1').position?.x===allowed.x&&host.deployment.get('guardian.1').position?.y===allowed.y,
    'drag candidate to map works with pan');
 ok(input.count()===0,'no listener leakage after place');
 capture('deployment-after-place');
 // In the skill tab, unequip via the available-skill library rectangle.
 click(get('V11DeployTab_skill'));
 const currentSlots=host.deployment.get('guardian.1').skills;
 const slotIndex=currentSlots.findIndex(Boolean);
 if(slotIndex!==-1){
   const skillSlot=get('V11DeploySlot_'+slotIndex);
   const lib=get('V11DeployLibraryTitle');
   ok(!!lib,'skill library visible');
   const libRect=v.deployLibraryRect;
   dragTo(skillSlot,{x:libRect.x,y:libRect.y});
   ok(host.deployment.get('guardian.1').skills[slotIndex]===null,'unequip skill in one drop');
   ok(input.count()===0,'skill drop releases listeners');
 }
 // Reset pan, then enter battle; map renderer remains a single shared path.
 click(get('V11PanReset'));
 ok(content().position.x===0&&content().position.y===0,'reset pan');
 click(get('V11DeployStart'));
 ok(host.getPhase()!=='deployment','start battle works');
 ok(countMaps()===1,'exactly one map after battle begins');
 ok(!!get('V11TacticalSave'),'battle HUD created');
 ok(!!get('V11TacticalSave').getComponent(Button),'battle save uses native Button');
 ok(!!content().getChildByName('V11TacticalUnit_guardian.1'),'battle uses shared map unit');
 capture('battle-initial');
 click(get('V11TacticalSave'));
 ok(saveCalls===1,'battle save button responds');
 for(let i=0;i<5;i++)click(get('V11TacticalSave'));
 ok(saveCalls===6,'native save button handles repeated clicks without dropping events');
 click(get('V11TacticalLoad'));
 ok(loadCalls===1,'battle load button responds');
 const battleBlank=content().getChildByName('V11TacticalTile_3_1');
 const bs=worldPoint(battleBlank);
 battleBlank.events[Node.EventType.TOUCH_START](event(bs));
 input.emit(Input.EventType.MOUSE_MOVE,event({x:bs.x+33,y:bs.y+18}));
 input.emit(Input.EventType.MOUSE_UP,event({x:bs.x+33,y:bs.y+18}));
 const shifted=worldPoint(content().getChildByName('V11TacticalTile_0_0'));
 ok(v.gridAt(shifted)?.x===0&&v.gridAt(shifted)?.y===0,'battle pan uses same inverse map transform');
 capture('battle-panned');
 v.resetMapPan();
 const battleHero=content().getChildByName('V11TacticalUnit_guardian.1');
 click(battleHero);
 ok(v.selectedHeroId==='guardian.1','battle map unit click selects correct hero');
 ok(v.battleInteractionController.state.selectedHeroId==='guardian.1','battle selection has one state owner');
 capture('battle-selected');
 // P6/P7: details own their own state, and HUD-only rerender preserves the map's
 // actual Node and all children (not merely equivalent coordinates).
 v.inspect('guardian.1');
 ok(v.detailPanel.state.target?.id==='guardian.1','P6 detail target belongs to detail panel');
 ok(v.selectedHeroId==='guardian.1','inspection never changes action selection');
 const reusableMap=content(), authorityOnDetail=JSON.stringify(host.save());
 v.detailPanel.scrollDetails(3);
 ok(content()===reusableMap,'P7 detail scrolling does not rebuild map nodes');
 ok(JSON.stringify(host.save())===authorityOnDetail,'detail scrolling cannot mutate game authority');

 // P5: previews are provisional and must never mutate the authoritative host.
 const authorityBefore=JSON.stringify(host.save());
 v.preview('move',{destination:{x:0,y:0}});
 ok(v.battleInteractionController.state.pending!==null,'pending action owned by interaction state');
 ok(JSON.stringify(host.save())===authorityBefore,'plan does not mutate the authoritative save');
 v.clearDraft();
 ok(v.battleInteractionController.state.pending===null,'draft clears in interaction state');
 const predictionBefore=v.battlePredictionPanel.displayMode;
 v.togglePredictionDisplay();
 ok(v.battlePredictionPanel.displayMode!==predictionBefore,'prediction display mode belongs to prediction panel');
 ok(JSON.stringify(host.save())===authorityBefore,'prediction mode never mutates battle authority');
 v.stopPredictionDrag();
 // P4/P5: the facade is a compatibility adapter, not a second state owner.
 ok(v.deploymentController.state.selectedHeroId===v.deploySelectedHeroId,
    'P4 deployment selection has one state owner');
 ok(v.battleInteractionController.state.selectedHeroId===v.selectedHeroId,
    'P5 battle selection has one state owner');
 ok(v.battleHUD.skillPage===v.skillPage,'P5 skill pagination is HUD-owned');
 ok(v.battlePredictionPanel.displayMode===v.predictionDisplayMode,
    'P5 prediction display mode is forecast-panel-owned');
 ok(v.battleInteractionController.state.pending===v.pending,
    'P5 action draft is not duplicated');
 // Rebinding a new authority must not retain a previous battle action or deployment edit.
 v.detailPanel.detailDisplayMode='pinned';
 const newHost=new TacticalPlaytestControllerV11(pack,'scenario.v11-lab');
 v.bind(newHost);
 ok(newHost.getPhase()==='deployment','P4/P5 rebind returns to deployment');
 ok(v.detailPanel.state.target===null && v.detailPanel.detailDisplayMode==='pinned',
    'P6 rebind drops stale target while preserving display preference');
 ok(v.selectedHeroId===null && v.pending===null && v.selectedSkillId===null,
    'P5 provisional action state cleared on authority replacement');
 ok(v.deploySelectedHeroId===null && v.deployTab==='detail',
    'P4 deployment selection and config tab reset on rebind');
 ok(countMaps()===1 && !!get('V11DeployRoster'),
    'P4 new authority uses the same map and roster HUD');
 // Cancelled drag must never mutate deployment authority or leak the capture.
 const cancelSource=content().getChildByName('V11TacticalUnit_guardian.1');
 const cancelBefore=JSON.stringify(newHost.deployment.save());
 const cancelPoint=worldPoint(cancelSource);
 cancelSource.events[Node.EventType.TOUCH_START](event(cancelPoint));
 input.emit(Input.EventType.MOUSE_MOVE,event({x:cancelPoint.x+40,y:cancelPoint.y+20}));
 input.emit(Input.EventType.TOUCH_CANCEL,event(worldPoint(get('V11DeployRoster'))));
 ok(JSON.stringify(newHost.deployment.save())===cancelBefore,'cancelled drag never commits');
 ok(v.deploymentController.drag===null,'P4 drag session cleared after cancel');
 ok(input.count()===0,'cancelled drag releases all global event handlers');
 // All candidate-surface descendants must be valid bench drop points.
 const unitAgain=content().getChildByName('V11TacticalUnit_guardian.1');
 const rosterCard=get('V11DeployCard_mage.reserve');
 ok(!!rosterCard,'bench target includes actual candidate card');
 dragTo(unitAgain,worldPoint(rosterCard));
 ok(newHost.deployment.get('guardian.1').position===null,
    'drop on candidate card immediately benches without another click');
 ok(input.count()===0,'P4 bench on card releases pointer capture');
 // P7: capture is exclusive; incorrect pointer IDs cannot finish a gesture.
 const {TacticalGestureRouter}=require('./.build-ui/assets/scripts/BattleView/input/TacticalGestureRouter');
 const g=new TacticalGestureRouter();let movedCount=0,endCount=0,cancelCount=0;
 const gestureCallbacks={move:()=>movedCount++,end:()=>endCount++,cancel:()=>cancelCount++};
 ok(g.capture('map-deployment',gestureCallbacks,{getID:()=>7}), 'capture acquired');
 ok(!g.capture('prediction',gestureCallbacks,{getID:()=>8}), 'prediction cannot steal map drag');
 input.emit(Input.EventType.TOUCH_MOVE,{getID:()=>8});
 input.emit(Input.EventType.TOUCH_END,{getID:()=>8});
 ok(movedCount===0&&endCount===0&&g.activeOwner==='map-deployment', 'foreign touch ignored');
 input.emit(Input.EventType.TOUCH_MOVE,{getID:()=>7});
 input.emit(Input.EventType.TOUCH_END,{getID:()=>7});
 input.emit(Input.EventType.MOUSE_UP,{});
 ok(movedCount===1&&endCount===1&&!g.activeOwner, 'single matching release commits once');
 ok(input.count()===0,'router removes all global handlers');
 ok(g.capture('prediction',gestureCallbacks),'prediction can capture after map ends');
 g.cancelActive();g.cancelActive();
 ok(cancelCount===1&&input.count()===0, 'cancel lifecycle idempotent');
 // Render tree parity checked against unchanged user-uploaded code.

 if(process.env.V11_UI_PARITY_FILE)fs.writeFileSync(process.env.V11_UI_PARITY_FILE,
   JSON.stringify(captures,null,2));
 v.destroy();ok(input.count()===0,'destroy leaves no global listeners');
 console.log('V11_P0_P3_CURRENT_UI_MOCK_OK',assertions);
})().catch(e=>{console.error(e);process.exitCode=1;});
