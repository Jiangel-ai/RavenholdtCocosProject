/** v1.2.1 - event-level deployment gesture regression without Cocos renderer.
 * Execute after `tsc -p tests/tsconfig.unified-ui.json`.
 * The project must still be visually verified in Creator 3.8.8. */
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('node:fs');
const old = Module._load;
class Color {constructor(...args){this.value=args}}
class Node {
 static EventType = {TOUCH_START:'touch-start',TOUCH_MOVE:'touch-move',TOUCH_END:'touch-end',TOUCH_CANCEL:'touch-cancel'};
 constructor(name){this.name=name;this.handlers=new Map();this.active=true;this.destroyed=false}
 on(type, cb, owner){this.handlers.set(type,(e)=>cb.call(owner,e))}
 fire(type, point, extra){const fn=this.handlers.get(type); assert.ok(fn,'missing '+type+' on '+this.name); fn(point==null?null:{getUILocation:()=>point,p:point,...extra})}
 setPosition(x,y){this.position={x,y}}
 destroy(){this.destroyed=true}
}
Module._load=function(id,parent,isMain){return id==='cc'?{Node,Color}:old.call(this,id,parent,isMain)};
const {DeploymentController}=require('./.build-ui/assets/scripts/BattleView/deployment/DeploymentController');
const {DeploymentSessionV11}=require('./.build-ui/assets/scripts/Battle/Engine/V11/DeploymentSession');
const pack=JSON.parse(fs.readFileSync('assets/resources/v11packs/playtest-tactical.json','utf8'));
let checks=0;
function ok(condition,text){assert.ok(condition,text);checks++}
function eq(a,b){return a&&b&&a.x===b.x&&a.y===b.y}
function make(compact=false){
 const deployment=new DeploymentSessionV11(pack,'scenario.v11-lab','blue');
 const port={host:{deployment,getName: id=>id},hud:new Node('hud'),notice:'',deployDrag:null,
  deploySelectedHeroId:null, deployLayout:{compact,roster:{x:0,y:0,w:150,h:350}},rosterDrawerOpen:!compact,
  deployRosterRect:{x:0,y:0,w:150,h:350},deployLibraryRect:{x:395,y:0,w:100,h:130},
  deploySlotRects:Array.from({length:4},(_,i)=>({x:500+i*60,y:0,w:45,h:50})),
  panController:{isActive:false},captureDrag:()=>true,releaseDragCapture:()=>{},cancelMapPan:()=>{},
  local: e=>e?.p||null,inside:(p,r)=>!!r&&Math.abs(p.x-r.x)<=r.w/2&&Math.abs(p.y-r.y)<=r.h/2,
  gridAt:p=>p.x>=180&&p.x<=310?{x:p.x<220?0:p.x<265?1:p.x<290?0:1,y:p.x<290?3:1}:
    p.x>=312&&p.x<=355?{x:0,y:2}:null,
  rect:(_parent,name,x,y,w,h)=>new Node(name),label:()=>new Node('label'),render:()=>{},
 };
 const controller=new DeploymentController(port);
 port.cancelDeployDrag=()=>controller.cancelDeployDrag();
 port.dropDeploy=(d,p)=>controller.dropDeploy(d,p);
 port.endDeployDrag=e=>controller.endDeployDrag(e);
 port.selectDeploymentHero=id=>controller.selectDeploymentHero(id);
 return {controller,port,deployment};
}
function source(c,id,from='roster',kind='hero',extra={}){
 const n=new Node('source');
 c.controller.attachDeployDrag(n,{heroId:id,from,kind,...extra},()=>c.controller.selectDeploymentHero(id));
 return n;
}
const START={x:0,y:0}, SLOT0={x:195,y:20}, SLOT1={x:240,y:20}, SLOT2={x:327,y:20}, ROSTER={x:45,y:45}, OUTSIDE={x:900,y:500};
const pos=(c,id)=>c.deployment.get(id).position;
async function main(){
 {const c=make(),n=source(c,'guardian.reserve');n.fire('touch-start',START);n.fire('touch-end',START);
  ok(c.port.deploySelectedHeroId==='guardian.reserve','avatar tap selects');
  ok(pos(c,'guardian.reserve')===null,'avatar tap is not deployment');
  c.controller.tapDeploymentTile({x:0,y:3});ok(pos(c,'guardian.reserve')===null,'empty-tile tap cannot deploy');
  c.controller.tapDeploymentTile({x:1,y:1});ok(c.port.deploySelectedHeroId==='guardian.1','occupied-tile tap only selects');
 }
 {const c=make(),n=source(c,'guardian.reserve');n.fire('touch-start',START);
  n.fire('touch-move',SLOT0);ok(c.port.deployDrag?.moved,'source-node move starts drag');
  n.fire('touch-end',SLOT0);ok(eq(pos(c,'guardian.reserve'),{x:0,y:3}),'avatar drag deploys on release');
  ok(c.port.deployDrag===null,'drag cleared after release');}
 {const c=make(),n=source(c,'guardian.reserve');n.fire('touch-start',START);n.fire('touch-end',SLOT0);
  ok(eq(pos(c,'guardian.reserve'),{x:0,y:3}),'release displacement counts even without move event');}
 {const c=make(),n=source(c,'guardian.reserve');n.fire('touch-start',START);n.fire('touch-move',SLOT0);
  n.fire('touch-cancel',SLOT0);ok(!!c.port.deployDrag,'node outside cancel awaits global event');
  await Promise.resolve();ok(eq(pos(c,'guardian.reserve'),{x:0,y:3}),'outside-node release commits once');
  ok(c.port.deployDrag===null,'outside-node release clears pointer');}
 {const c=make(),n=source(c,'guardian.reserve');let before=JSON.stringify(c.deployment.save());
  n.fire('touch-start',START);n.fire('touch-move',SLOT0);n.fire('touch-cancel',SLOT0);
  c.controller.cancelDeployDrag();await Promise.resolve();
  ok(JSON.stringify(c.deployment.save())===before,'global system cancel prevents commit');}
 {const c=make(),n=source(c,'guardian.reserve');let before=JSON.stringify(c.deployment.save());
  n.fire('touch-start',START);n.fire('touch-move',OUTSIDE);n.fire('touch-end',OUTSIDE);
  ok(JSON.stringify(c.deployment.save())===before,'invalid drop does not change authority');}
 {const c=make(),n=source(c,'guardian.1','map');
  const a={...pos(c,'guardian.1')},b={...pos(c,'mage.1')};
  n.fire('touch-start',START);n.fire('touch-end',START);
  ok(eq(pos(c,'guardian.1'),a),'tap map hero cannot move');
  n.fire('touch-start',START);n.fire('touch-move',SLOT2);n.fire('touch-end',SLOT2);
  ok(eq(pos(c,'guardian.1'),b),'drag onto occupied tile swaps source');
  ok(eq(pos(c,'mage.1'),a),'drag onto occupied tile swaps target');}
 for(const compact of [false,true]){
  const c=make(compact),n=source(c,'guardian.1','map');
  n.fire('touch-start',SLOT1);n.fire('touch-move',ROSTER);
  if(compact)ok(c.port.deployRosterRect.w>0,'compact exposes temporary bench target');
  n.fire('touch-cancel',ROSTER);await Promise.resolve();
  ok(pos(c,'guardian.1')===null,(compact?'compact':'desktop')+' bench by dragging anywhere into roster');
 }
 {const c=make(),n=source(c,'guardian.reserve');const before=JSON.stringify(c.deployment.save());
  n.fire('touch-start',START);n.fire('touch-move',{x:3,y:4});n.fire('touch-end',{x:3,y:4});
  ok(JSON.stringify(c.deployment.save())===before,'minor pointer jitter does not deploy');}
 {const c=make(),n=source(c,'guardian.reserve');n.fire('touch-start',START);n.fire('touch-move',SLOT0);
  n.fire('touch-end',SLOT0);let state=JSON.stringify(c.deployment.save());n.fire('touch-end',SLOT0);
  ok(JSON.stringify(c.deployment.save())===state,'duplicate end event cannot commit twice');}
 {const c=make(),n=source(c,'guardian.reserve');let e=(p,id,touches=1)=>({p,getID:()=>id,getAllTouches:()=>Array(touches).fill({})});
  n.handlers.get('touch-start')(e(START,4));n.handlers.get('touch-move')(e(SLOT0,8));
  n.handlers.get('touch-end')(e(SLOT0,8));
  ok(pos(c,'guardian.reserve')===null,'second pointer cannot move hero');
  ok(c.port.deployDrag!==null,'second pointer cannot end original drag');
  n.handlers.get('touch-end')(e(SLOT0,4));ok(eq(pos(c,'guardian.reserve'),{x:0,y:3}),'original pointer still commits');}
 {const c=make(),n=source(c,'guardian.reserve');let e=(p,touches=1)=>({p,getAllTouches:()=>Array(touches).fill({})});
  n.handlers.get('touch-start')(e(START));n.handlers.get('touch-move')(e(SLOT0,2));
  ok(c.port.deployDrag===null,'two-finger interruption cancels drag');
  ok(pos(c,'guardian.reserve')===null,'two-finger interruption leaves deployment unchanged');}
 {const c=make(),id=c.deployment.get('guardian.1').skills[0];c.deployment.unequip('guardian.1',0);
  const n=source(c,'guardian.1','library','skill',{skillId:id});
  n.fire('touch-start',START);n.fire('touch-move',{x:500,y:0});n.fire('touch-end',{x:500,y:0});
  ok(c.deployment.get('guardian.1').skills[0]===id,'skill drag to slot equips');
  const u=source(c,'guardian.1','slot','skill',{skillId:id,slot:0});
  u.fire('touch-start',{x:500,y:0});u.fire('touch-move',{x:395,y:0});u.fire('touch-end',{x:395,y:0});
  ok(c.deployment.get('guardian.1').skills[0]===null,'skill drag back to library unequips');}
 console.log('V12_DEPLOYMENT_GESTURE_REGRESSION_OK',checks);
}
main().catch(e=>{console.error(e.stack);process.exitCode=1});
