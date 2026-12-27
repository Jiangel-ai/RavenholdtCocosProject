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
 const h=new TacticalPlaytestControllerV11(base,'scenario.v11-lab');
 const v=new V11TacticalBattleView(()=>{},()=>{},()=>{});
 v.bind(h);
 const root=()=>scene.getChildByName('Canvas')?.getChildByName('V11TacticalRoot');
 const map=()=>root()?.getChildByName('V11TacticalMap');
 const hud=()=>root()?.getChildByName('V11TacticalHUD');
 const label=n=>n?.components.find(c=>c instanceof Label)?.string||'';
 hud().getChildByName('V11Roster_mage.1').touch();
 ok(!!hud().getChildByName('V11Library_frost_field'),'area skill available in preparation');
 drag(hud().getChildByName('V11Library_frost_field'),hud().getChildByName('V11SkillSlot_1'));
 ok(h.deployment.get('mage.1').skills[1]==='frost_field','drag equips area skill');
 hud().getChildByName('V11StartBattle').touch();
 map().getChildByName('V11TacticalUnit_mage.1').touch();
 ok(!!hud().getChildByName('V11ActionSkill_frost_field'),'equipped skill button appears on selection');
 const initialRevision=h.battle.snapshot().revision;
 hud().getChildByName('V11ActionSkill_frost_field').touch();
 ok(!!map().getChildByName('V11TacticalTile_3_2'),'legal area release tile shown');
 map().getChildByName('V11TacticalTile_3_2').touch();
 ok(!!hud().getChildByName('V11AreaImpactPreview'),'tile aim shows area forecast');
 ok(!map().getChildByName('V11ForecastHpDelta_marauder.1'),'forecast HP delta is child of unit');
 const enemy=map().getChildByName('V11TacticalUnit_marauder.1');
 ok(!!enemy.getChildByName('V11ForecastHpDelta_marauder.1'),'affected enemy HP bar shows predicted segment');
 ok(!!map().getChildByName('V11TerrainOverlay_3_2'),'predicted frost overlay rendered');
 const forecastRevision=h.battle.snapshot().revision;
 ok(forecastRevision===initialRevision,'AOE forecast does not commit');
 v.tick(.016);
 ok(!!enemy.getChildByName('V11ForecastHpDelta_marauder.1').scale,'predicted HP delta animates');
 map().getChildByName('V11TerrainOverlay_3_1').touch();
 ok(!!hud().getChildByName('V11TerrainDetail'),'click ghost tile opens top-right terrain details');
 ok(label(hud().getChildByName('V11TerrainDetailTransition')).includes('→'),'terrain panel shows before/after');
 ok(label(hud().getChildByName('V11TerrainDetailTitle')).includes('预计'),'terrain panel identifies prediction');
 hud().getChildByName('V11TerrainDetailClose').touch();
 ok(!hud().getChildByName('V11TerrainDetail'),'terrain tooltip closes');
 ok(h.battle.snapshot().revision===initialRevision,'terrain tooltip is side-effect free');
 map().getChildByName('V11TerrainOverlay_3_2').touch();
 ok(h.getActiveHeroId()==='mage.1','second click release tile commits and locks caster');
 ok(h.battle.getTerrains().length===5,'five real terrain instances created');
 ok(!!map().getChildByName('V11TerrainOverlay_3_2'),'committed terrain persists');
 map().getChildByName('V11TerrainOverlay_3_2').touch();
 ok(label(hud().getChildByName('V11TerrainDetailTitle')).includes('当前'),'committed terrain detail shows current');
 const saved=h.save();
 const restored=TacticalPlaytestControllerV11.restore(base,saved);
 v.bind(restored);
 ok(!!map().getChildByName('V11TerrainOverlay_3_2'),'restored terrain visible in UI');
 ok(restored.battle.getTerrains().length===5,'terrain save restored');
 v.destroy();
 ok(!scene.getChildByName('Canvas'),'first view disposed');
 const directional=JSON.parse(JSON.stringify(base));
 directional.skills.find(s=>s.id==='frost_field').area={shape:'line',length:2};
 const h2=new TacticalPlaytestControllerV11(directional,'scenario.v11-lab');
 h2.deployment.equip('mage.1','frost_field',1);
 const v2=new V11TacticalBattleView(()=>{},()=>{},()=>{});
 v2.bind(h2);h2.startBattle();v2.bind(h2);
 map().getChildByName('V11TacticalTile_5_0').touch();
 ok(!!hud().getChildByName('V11TerrainDetail'),'unselected map tile opens ordinary terrain info');
 ok(label(hud().getChildByName('V11TerrainDetailTitle')).includes('普通地形'),'ordinary tile is explicit');
 hud().getChildByName('V11TerrainDetailClose').touch();
 map().getChildByName('V11TacticalUnit_mage.1').touch();
 hud().getChildByName('V11ActionSkill_frost_field').touch();
 map().getChildByName('V11TacticalTile_3_2').touch();
 ok(!!hud().getChildByName('V11Aim_east'),'direction selection offered for line skill');
 ok(!hud().getChildByName('V11AreaImpactPreview'),'no impact forecast before direction');
 hud().getChildByName('V11Aim_east').touch();
 ok(!!hud().getChildByName('V11AreaImpactPreview'),'direction choice computes forecast');
 ok(!!map().getChildByName('V11TerrainOverlay_4_2'),'east line covers second tile');
 ok(!map().getChildByName('V11TerrainOverlay_2_2'),'east line excludes west tile');
 const rev=h2.battle.snapshot().revision;
 map().getChildByName('V11TacticalTile_5_0').touch();
 ok(h2.battle.snapshot().revision===rev,'invalid tile cancels aim without cost');
 ok(!hud().getChildByName('V11AreaImpactPreview'),'cancel clears forecast');
 v2.destroy();
 console.log('V11_STAGE10_COCOS_AOE_TERRAIN_MOCK_OK '+assertions);
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
