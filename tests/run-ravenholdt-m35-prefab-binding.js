/** Deserialize the shipped Cocos prefab shape into headless nodes, then bind the
 * production Stage C controller. Tests the REAL serialized seven-button names.
 * Does not claim pixel rendering or Cocos editor import. */
const assert=require('assert'),path=require('path'),fs=require('fs'),Module=require('module');
const build=path.join(__dirname,'.build-view-run');const stub=path.join(build,'tests/cc-runtime-stub.js');
const original=Module._load;Module._load=function(n,p,m){return original.call(this,n==='cc'?stub:n,p,m)};
const cc=require(stub);
const {bindFortressChromeStageC}=require(path.join(build,'assets/scripts/Fortress/Visual/FortressStageCChrome.js'));
const {planFortressLayout}=require(path.join(build,'assets/scripts/Fortress/Visual/FortressAdaptiveLayout.js'));
const project=path.join(__dirname,'..');
function prefab(file){
 const a=JSON.parse(fs.readFileSync(path.join(project,'assets/resources/fortress/prefabs',file+'.prefab')));
 function nodeAt(id){
  const raw=a[id],node=new cc.Node(raw._name);
  node.setPosition(raw._lpos?.x||0,raw._lpos?.y||0);
  for(const comp of raw._components||[]){
   const o=a[comp.__id__];
   if(o.__type__==='cc.UITransform'){
    const c=node.addComponent(cc.UITransform);c.setContentSize(o._contentSize.width,o._contentSize.height);
   }else if(o.__type__==='cc.Label'){
    const c=node.addComponent(cc.Label);c.string=o._string;
   }else if(o.__type__==='cc.Button')node.addComponent(cc.Button);
  }
  for(const child of raw._children||[])node.addChild(nodeAt(child.__id__));
  return node;
 }
 return nodeAt(1);
}
const hud=prefab('FortressHUD'),rail=prefab('FortressLeftRail'),dock=prefab('FortressDockSeven');
const hs=JSON.parse(fs.readFileSync(path.join(project,'assets/resources/fortress/hotspots.json')));
const calls=[];const bound=bindFortressChromeStageC(hud,rail,dock,hs,()=>{},()=>{},key=>calls.push(key));
const find=(root,name)=>root.name===name?root:root.children.map(c=>find(c,name)).find(Boolean);
let count=0;
for(const [w,h] of [[1280,720],[1560,720],[1920,1080],[1920,1200],[2360,1640],[2160,1620],[3440,1440]]){
 const plan=planFortressLayout(w,h);bound.applyViewport(plan);
 const scale=dock.getScale().x;let right=-Infinity;
 for(const id of ['collect','expedition','queue','shop','heroes','bag','more']){
  const node=find(dock,'Button_'+id);assert(node);count++;
  const width=node.getComponent(cc.UITransform).width*scale;
  const x=node.getPosition().x*scale;
  assert(x-width/2>=right-1e-5,`${w} dock overlap at ${id}`);count++;
  assert(x+width/2<=plan.viewportWidth/2-15,`${w} dock off right at ${id}`);count++;
  assert(x-width/2>=-plan.viewportWidth/2+15,`${w} dock off left at ${id}`);count++;
  right=x+width/2;
 }
}
const tablet=planFortressLayout(2160,1620);
bound.applyViewport(tablet,{left:35,right:47,top:20,bottom:24});
const safeScale=dock.getScale().x,safeCenter=dock.getPosition().x;
for(const id of ['collect','expedition','queue','shop','heroes','bag','more']){
 const n=find(dock,'Button_'+id),half=n.getComponent(cc.UITransform).width*safeScale/2;
 const center=safeCenter+n.getPosition().x*safeScale;
 assert(center-half>=-tablet.viewportWidth/2+35+15-1e-6);count++;
 assert(center+half<=tablet.viewportWidth/2-47-15+1e-6);count++;
}
for(const id of ['heroes','bag','more']){
 assert(find(dock,'Button_'+id).emit(cc.Node.EventType.TOUCH_END));count++;
}
assert.deepStrictEqual(calls,['heroes','bag','more']);count++;
assert.strictEqual(find(dock,'Text_heroes').getComponent(cc.Label).string,'英雄');count++;
assert.strictEqual(find(dock,'Text_bag').getComponent(cc.Label).string,'背包');count++;
bound.destroy();
console.log('M35_PREFAB_DOCK_BINDING_OK '+count);
