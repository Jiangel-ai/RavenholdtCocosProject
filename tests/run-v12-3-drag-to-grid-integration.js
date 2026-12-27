/** Cocos 3.8.8 viewport -> UI pointer -> real mapper -> real deployment controller. */
const assert=require('node:assert/strict'),Module=require('node:module'),fs=require('node:fs');
const original=Module._load;
class Vec3{constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z}}
class UITransform{
  constructor(x=0,y=0){this.x=x;this.y=y}
  convertToWorldSpaceAR(p){return new Vec3(p.x+this.x,p.y+this.y)}
  convertToNodeSpaceAR(p){return new Vec3(p.x-this.x,p.y-this.y)}
}
class Color{constructor(){}}
class Node{
  static EventType={TOUCH_START:'start',TOUCH_MOVE:'move',TOUCH_END:'end',TOUCH_CANCEL:'cancel'};
  constructor(name){this.name=name;this.handlers=new Map();this.position={x:0,y:0}}
  on(name,fn,scope){this.handlers.set(name,e=>fn.call(scope,e))}
  setPosition(x,y){this.position={x,y}}
  destroy(){this.destroyed=true}
  getComponent(k){return k===UITransform?this.transform:null}
  fire(name,event){const f=this.handlers.get(name);assert.ok(f);f(event)}
}
let viewport={x:0,y:0,width:1560,height:720},scale=1;
const view={getViewportRect:()=>viewport,getScaleX:()=>scale,getScaleY:()=>scale,
  getDesignResolutionSize:()=>({width:1560,height:720})};
Module._load=(id,p,m)=>id==='cc'?{Node,Color,Vec3,UITransform,view}:original.call(Module,id,p,m);
const {TacticalCoordinateMapper}=require('./.build-ui/assets/scripts/BattleView/input/TacticalCoordinateMapper');
const {DeploymentController}=require('./.build-ui/assets/scripts/BattleView/deployment/DeploymentController');
const {DeploymentSessionV11}=require('./.build-ui/assets/scripts/Battle/Engine/V11/DeploymentSession');
const pack=JSON.parse(fs.readFileSync('assets/resources/v11packs/playtest-tactical.json','utf8'));
let checks=0;
function pointEvent(local){
  // Independent physical cursor position: a Cocos render of `local` is drawn
  // at the physical pixel below; getUILocation re-applies the engine's viewport
  // subtraction and scale division from cocos/ui/view.ts.
  const pixel={x:viewport.x+(local.x+viewport.width/scale/2)*scale,
    y:viewport.y+(local.y+viewport.height/scale/2)*scale};
  return {getUILocation:()=>({x:(pixel.x-viewport.x)/scale,y:(pixel.y-viewport.y)/scale}),
    getAllTouches:()=>[{}],pixel};
}
function make(){
  const canvas=new Node('Canvas');canvas.transform=new UITransform(0,0);
  const root=new Node('V11TacticalRoot');root.transform=new UITransform(0,0);
  const mapper=new TacticalCoordinateMapper(canvas,root);
  const deployment=new DeploymentSessionV11(pack,'scenario.v11-lab','blue');
  const port={host:{deployment,getName:id=>id},hud:new Node('hud'),notice:'',deployDrag:null,
    deploySelectedHeroId:null,deployLayout:{compact:false},rosterDrawerOpen:true,
    deployRosterRect:{x:-425,y:30,w:180,h:480},deployLibraryRect:{x:400,y:20,w:110,h:180},
    deploySlotRects:[],panController:{isActive:false},captureDrag:()=>true,
    releaseDragCapture:()=>{},cancelMapPan:()=>{},local:e=>mapper.toLocal(e),
    rect:(_parent,name,x,y,w,h)=>{const n=new Node(name);n.setPosition(x,y);return n},
    label:()=>new Node('label'),render:()=>{},
    inside:(p,r)=>Math.abs(p.x-r.x)<=r.w/2&&Math.abs(p.y-r.y)<=r.h/2,
    gridAt:p=>p.x>=190&&p.x<=260&&p.y>=-25&&p.y<=45?{x:0,y:3}:null};
  const controller=new DeploymentController(port);
  port.cancelDeployDrag=()=>controller.cancelDeployDrag();
  port.endDeployDrag=e=>controller.endDeployDrag(e);
  port.dropDeploy=(d,p)=>controller.dropDeploy(d,p);
  port.selectDeploymentHero=id=>controller.selectDeploymentHero(id);
  return {controller,port,deployment};
}
for (const [w,h,policy] of [[1560,720,'FIXED_HEIGHT'],[1280,720,'FIXED_HEIGHT'],
 [1040,720,'SHOW_ALL'],[2360,1640,'SHOW_ALL']]) {
  scale=policy==='SHOW_ALL'?Math.min(w/1560,h/720):h/720;
  viewport=policy==='SHOW_ALL'?{x:(w-1560*scale)/2,y:(h-720*scale)/2,
    width:1560*scale,height:720*scale}:{x:0,y:0,width:w,height:h};
  const c=make(), n=new Node('candidateHero');
  c.controller.attachDeployDrag(n,{kind:'hero',heroId:'guardian.reserve',from:'roster'},()=>{});
  n.fire(Node.EventType.TOUCH_START,pointEvent({x:-420,y:80}));
  const end=pointEvent({x:224,y:12});
  n.fire(Node.EventType.TOUCH_MOVE,end);
  assert.ok(c.port.deployDrag?.ghost);checks++;
  assert.ok(Math.abs(c.port.deployDrag.ghost.position.x-224)<1e-5);checks++;
  assert.ok(Math.abs(c.port.deployDrag.ghost.position.y-12)<1e-5);checks++;
  n.fire(Node.EventType.TOUCH_END,end);
  assert.deepEqual(c.deployment.get('guardian.reserve').position,{x:0,y:3});checks++;
  assert.equal(c.port.deployDrag,null);checks++;
  // An already-deployed unit returns to the bench in exactly the same space.
  const deployed=new Node('mapHero');
  c.controller.attachDeployDrag(deployed,{kind:'hero',heroId:'guardian.reserve',from:'map'},()=>{});
  deployed.fire(Node.EventType.TOUCH_START,pointEvent({x:224,y:12}));
  deployed.fire(Node.EventType.TOUCH_MOVE,pointEvent({x:-421,y:80}));
  deployed.fire(Node.EventType.TOUCH_END,pointEvent({x:-421,y:80}));
  assert.equal(c.deployment.get('guardian.reserve').position,null);checks++;
}
console.log('V12_3_DRAG_TO_GRID_INTEGRATION_OK',checks);
