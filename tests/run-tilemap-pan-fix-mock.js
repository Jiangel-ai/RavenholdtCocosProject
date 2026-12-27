/* Regression for UI-node touch movement not reaching scene-wide input.
 * Compile tests/tsconfig.unified-ui.json first. */
const assert = require('node:assert/strict');
const Module = require('node:module');
const EVENTS = {TOUCH_START:'touch-start', TOUCH_MOVE:'touch-move',TOUCH_END:'touch-end',TOUCH_CANCEL:'touch-cancel'};
class Node {
  static EventType = EVENTS;
  listeners = new Map();
  on(kind, cb) { this.listeners.set(kind, cb); }
  emit(kind, x, y) { const callback = this.listeners.get(kind); assert.ok(callback,`missing ${kind}`); callback({x,y}); }
}
class Color {constructor() {}}
const orig=Module._load;
Module._load=function(name,...args){return name === 'cc' ? {Node,Color} : orig.call(this,name,...args);};
const {TacticalMapView}=require('./.build-ui/assets/scripts/BattleView/map/TacticalMapView.js');
const {TacticalMapPanController}=require('./.build-ui/assets/scripts/BattleView/input/TacticalMapPanController.js');
function setup(options={}){
  const scene={mapPan:{x:0,y:0}}, changes=[];
  const pan=new TacticalMapPanController(scene,()=>({width:800,height:600}),p=>changes.push({...p}));
  const taps=[];
  const ports={
    beginMapPan:e=>{ if(options.reject)return false; pan.start(e); return true; },
    moveMapPan:e=>pan.move(e), endMapPan:()=>pan.end(),
    isMapPanMoved:()=>pan.hasMoved, wasMapPanCancelled:()=>pan.wasCancelled,
  };
  const n=new Node();
  const view=new TacticalMapView({isInputBlocked:()=>!!options.blocked});
  view.bindPanTap(n,ports,()=>taps.push('tap'));
  return {n,pan,scene,changes,taps};
}
{
  const {n,pan,scene,taps}=setup();
  n.emit(EVENTS.TOUCH_START,10,10);
  n.emit(EVENTS.TOUCH_MOVE,14,10); // below 8px pan threshold
  n.emit(EVENTS.TOUCH_END,14,10);
  assert.deepEqual(taps,['tap']);
  assert.deepEqual(scene.mapPan,{x:0,y:0});
  assert.equal(pan.isActive,false);
}
{
  const {n,pan,scene,taps,changes}=setup();
  n.emit(EVENTS.TOUCH_START,10,10);
  n.emit(EVENTS.TOUCH_MOVE,30,12); // no global input MOVE: node event must move
  assert.deepEqual(scene.mapPan,{x:20,y:2});
  n.emit(EVENTS.TOUCH_MOVE,35,12);
  assert.deepEqual(scene.mapPan,{x:25,y:2});
  n.emit(EVENTS.TOUCH_END,35,12);
  assert.deepEqual(taps,[],'no tap after dragging');
  assert.equal(pan.isActive,false);
  assert.ok(changes.length>=2);
}
{
  const {n,scene,taps}=setup();
  n.emit(EVENTS.TOUCH_START,0,0);
  n.emit(EVENTS.TOUCH_END,25,8); // no TOUCH_MOVE delivered
  assert.deepEqual(scene.mapPan,{x:25,y:8});
  assert.deepEqual(taps,[]);
}
{
  const {n,pan,scene,taps}=setup();
  n.emit(EVENTS.TOUCH_START,0,0);
  n.emit(EVENTS.TOUCH_MOVE,17,0);
  n.emit(EVENTS.TOUCH_CANCEL,23,0); // released outside source tile
  assert.deepEqual(scene.mapPan,{x:23,y:0});
  assert.deepEqual(taps,[]);
  assert.equal(pan.isActive,false);
}
{
  const {n,pan,scene,taps}=setup();
  n.emit(EVENTS.TOUCH_START,0,0);
  n.emit(EVENTS.TOUCH_MOVE,21,0);
  pan.end(); // scene-wide global release arrived ahead of node release
  n.emit(EVENTS.TOUCH_END,21,0);
  assert.deepEqual(scene.mapPan,{x:21,y:0});
  assert.deepEqual(taps,[], 'global/local END race cannot trigger accidental tap');
}
{
  const {n,taps,pan}=setup({reject:true});
  n.emit(EVENTS.TOUCH_START,10,10);
  n.emit(EVENTS.TOUCH_END,10,10);
  assert.deepEqual(taps,[],'gesture rejected by deployment drag must not tap');
  assert.equal(pan.isActive,false);
}
{
  const {n,taps}=setup({blocked:true});
  n.emit(EVENTS.TOUCH_START,10,10);
  n.emit(EVENTS.TOUCH_END,10,10);
  assert.deepEqual(taps,[],'modal overlay must block underlying grid tap');
}
{
  const {n,pan,taps}=setup();
  n.emit(EVENTS.TOUCH_START,10,10);
  pan.cancel(); // pinch zoom or route transition cancels one-finger gesture
  n.emit(EVENTS.TOUCH_END,10,10);
  assert.deepEqual(taps,[],'pinch cancellation must not accidentally tap a unit');
}
{
  const {n,pan,taps}=setup();
  n.emit(EVENTS.TOUCH_START,10,10);
  pan.end(); // global end wins the race for a genuine tap
  n.emit(EVENTS.TOUCH_END,10,10);
  assert.deepEqual(taps,['tap'],'global/local END race preserves a real tap');
}
console.log('TACTICAL_TILEMAP_PAN_FIX_OK');
