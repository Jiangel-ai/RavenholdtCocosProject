/**
 * Creator 3.8.8 mouse/touch UI location regression.
 * Unlike v1.2.2 mock (which fed WORLD positions to getUILocation), this test
 * independently models cocos/input/types/touch.ts + cocos/ui/view.ts:
 *     ui.x = (physical.x - viewport.x) / view.getScaleX()
 *     ui.y = (physical.y - viewport.y) / view.getScaleY()
 * It covers FIXED_HEIGHT, SHOW_ALL letterboxing, non-zero viewport offsets,
 * altered Canvas/Root transforms and HUD ghost correspondence.
 *
 * Run `tsc -p tests/tsconfig.unified-ui.json` first.
 */
const assert = require('node:assert/strict');
const Module = require('node:module');
const prev = Module._load;
class Vec3 { constructor(x=0,y=0,z=0) {this.x=x;this.y=y;this.z=z;} }
class UITransform {
  constructor(x=0,y=0,sx=1,sy=1) {this.x=x;this.y=y;this.sx=sx;this.sy=sy;}
  convertToNodeSpaceAR(point) {return new Vec3((point.x-this.x)/this.sx,(point.y-this.y)/this.sy,0);}
  convertToWorldSpaceAR(point) {return new Vec3(this.x+point.x*this.sx,this.y+point.y*this.sy,0);}
}
const engineView = {
  viewport: {x:0,y:0,width:1560,height:720}, scaleX:1,scaleY:1,
  getViewportRect(){return this.viewport},getScaleX(){return this.scaleX},getScaleY(){return this.scaleY},
  getDesignResolutionSize(){return {width:1560,height:720}},
};
Module._load=(id,parent,isMain)=>id==='cc' ? {UITransform,Vec3,view:engineView}:prev.call(Module,id,parent,isMain);
const {TacticalCoordinateMapper,uiLocationToCenteredCanvasV123}=require('./.build-ui/assets/scripts/BattleView/input/TacticalCoordinateMapper');
let checks=0;
function close(a,b,label) {assert.ok(Math.abs(a-b)<1e-6,`${label}: ${a} vs ${b}`);checks++;}
function testedSize(physicalWidth,physicalHeight,policy) {
  const scale=policy==='SHOW_ALL' ? Math.min(physicalWidth/1560,physicalHeight/720) : physicalHeight/720;
  const width=policy==='SHOW_ALL' ? 1560*scale : physicalWidth;
  const height=policy==='SHOW_ALL' ? 720*scale : physicalHeight;
  return {width,height,x:(physicalWidth-width)/2,y:(physicalHeight-height)/2,scale};
}
for (const [w,h,policy] of [
  [1560,720,'FIXED_HEIGHT'], [1280,720,'FIXED_HEIGHT'],[1920,1080,'FIXED_HEIGHT'],
  [1040,720,'SHOW_ALL'],[2360,1640,'SHOW_ALL'],[1920,1080,'SHOW_ALL'],
  [800,960,'SHOW_ALL'],[740,360,'SHOW_ALL']
]) {
  const vp=testedSize(w,h,policy);
  engineView.viewport={x:vp.x,y:vp.y,width:vp.width,height:vp.height};
  engineView.scaleX=vp.scale;engineView.scaleY=vp.scale;
  for (const [canvasX,canvasY,csx,csy,rootX,rootY,rsx,rsy] of [
    [0,0,1,1,0,0,1,1],[24,-13,1,1,24,-13,1,1],
    [0,0,1,1,17,-28,.8,1.35],[52,-49,1.2,.75,77,-83,1.1,1.3],
  ]) {
    const canvasTransform=new UITransform(canvasX,canvasY,csx,csy);
    const rootTransform=new UITransform(rootX,rootY,rsx,rsy);
    const canvas={getComponent:klass=>klass===UITransform?canvasTransform:null};
    const root={getComponent:klass=>klass===UITransform?rootTransform:null};
    const mapper=new TacticalCoordinateMapper(canvas,root);
    for (const local of [{x:0,y:0},{x:112,y:45},{x:-185,y:-94},{x:250,y:-179}]) {
      // The predicted HUD ghost position, independently computed as a world
      // position (root -> world) and projected through the viewport to pixels.
      const rootWorld=rootTransform.convertToWorldSpaceAR(new Vec3(local.x,local.y));
      const canvasLocal=canvasTransform.convertToNodeSpaceAR(rootWorld);
      const physical={x:vp.x+vp.scale*(canvasLocal.x+vp.width/vp.scale/2),
        y:vp.y+vp.scale*(canvasLocal.y+vp.height/vp.scale/2)};
      const ui={x:(physical.x-vp.x)/vp.scale,y:(physical.y-vp.y)/vp.scale};
      const result=mapper.toLocal({getUILocation:()=>ui});
      assert.ok(result,'point converts with viewport');checks++;
      close(result.x,local.x,`X ${w}x${h}/${policy}`);
      close(result.y,local.y,`Y ${w}x${h}/${policy}`);
      // On-screen crosshair is at exactly the same physical coordinates as the
      // touch, even when a half-screen offset would have survived old mock.
      const rendered=rootTransform.convertToWorldSpaceAR(new Vec3(result.x,result.y));
      const clip=canvasTransform.convertToNodeSpaceAR(rendered);
      close(vp.x+vp.scale*(clip.x+vp.width/vp.scale/2),physical.x,'cursor/ghost screen X');
      close(vp.y+vp.scale*(clip.y+vp.height/vp.scale/2),physical.y,'cursor/ghost screen Y');
    }
  }
}
// Most important regression: SHOW_ALL 2360x1640 does not centre on 1036 or 2360.
const show=testedSize(2360,1640,'SHOW_ALL');
close(show.width/show.scale,1560,'SHOW_ALL visible width design units');
close(show.height/show.scale,720,'SHOW_ALL visible height design units');
const centre=uiLocationToCenteredCanvasV123({x:780,y:360},
  {width:show.width,height:show.height,scaleX:show.scale,scaleY:show.scale});
close(centre.x,0,'SHOW_ALL centre X');close(centre.y,0,'SHOW_ALL centre Y');
assert.equal(uiLocationToCenteredCanvasV123({x:NaN,y:0},{width:1,height:1,scaleX:1,scaleY:1}),null);checks++;
assert.equal(uiLocationToCenteredCanvasV123({x:1,y:1},{width:1,height:1,scaleX:0,scaleY:1}),null);checks++;
console.log('V12_3_REAL_VIEWPORT_POINTER_ALIGNMENT_OK',checks);
