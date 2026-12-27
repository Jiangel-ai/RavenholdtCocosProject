/** M3-6 pure shared layout + Cocos adapter + SafeAreaRoot binding (headless). */
const assert=require('assert'),path=require('path'),fs=require('fs'),Module=require('module');
const build=path.join(__dirname,'.build-view-run');
const stubPath=path.join(build,'tests/cc-runtime-stub.js');
const old=Module._load;
Module._load=function(name,parent,isMain){return old.call(this,name==='cc'?stubPath:name,parent,isMain)};
const cc=require(stubPath);
const core=require(path.join(build,'assets/scripts/Layout/ScreenLayoutServiceRH.js'));
const adapter=require(path.join(build,'assets/scripts/Layout/CocosScreenLayoutRH.js'));
const safe=require(path.join(build,'assets/scripts/Layout/SafeAreaRootRH.js'));
const hero=require(path.join(build,'assets/scripts/HeroState/HeroCollectionLayoutRH.js'));
const fortress=require(path.join(build,'assets/scripts/Fortress/Visual/FortressAdaptiveLayout.js'));
let checks=0;const ok=(v,msg)=>{assert(v,msg);checks++};
const close=(a,b)=>Math.abs(a-b)<1e-7;
const cases=[[1280,720],[1560,720],[1920,1080],[1920,1200],[2360,1640],[2160,1620],[3440,1440]];
for(const [w,h] of cases){
 const l=core.calculateFixedHeightLayoutRH(w,h),p=fortress.planFortressLayout(w,h);
 ok(close(l.visibleWidth,720*w/h),`${w}x${h} visible width`);
 ok(close(l.visibleHeight,720),'fixed height');
 ok(l.mode===(w/h>=16/9?'wide':'tablet'),'mode');
 ok(close(l.worldScale,p.scale),'existing fortress art scale preserved');
 ok(close(l.safeLeft,l.left)&&close(l.safeRight,l.right),'zero safe insets');
 ok(l.safeWidth>0&&l.safeHeight>0,'safe area positive');
 const v=hero.planHeroCollectionLayoutRH(w,h);
 ok(close(v.usableWidth,l.safeWidth)&&close(v.usableTop,l.safeTop),'hero shares safe rect');
 const panel=core.fitPanelToSafeAreaRH(l,3000,2000,16);
 ok(panel.width<=l.safeWidth-32&&panel.height<=l.safeHeight-32,'panel safe constraint');
 cc.screen.windowSize={width:w,height:h};
 // The legacy getVisibleSize could report the fixed design width on a tablet.
 cc.view.getVisibleSize=()=>({width:1560,height:720});
 const read=adapter.readCocosScreenLayoutRH();
 ok(close(read.visibleWidth,l.visibleWidth),'physical viewport preferred over stale visible size');
}
const p=core.calculateFixedHeightLayoutRH(2160,1620,{left:40,right:48,top:18,bottom:22});
ok(close(p.safeInsets.left,40*720/1620),'physical px -> logical units');
ok(close(p.safeInsets.right,48*720/1620),'right safe conversion');
ok(close(p.safeCenterX,(p.safeLeft+p.safeRight)/2),'safe center');
const wide=core.calculateSceneLayoutRH(1280,720);
ok(wide.mode==='wide'&&wide.worldScale===1,'16:9 keeps central 1280 world');
const tablet=core.calculateSceneLayoutRH(960,720);
ok(tablet.mode==='tablet'&&close(tablet.worldScale,960/1560),'tablet world fits design');
for(const [w,h] of [[0,720],[-1,720],[NaN,720],[1560,0]]){
 assert.throws(()=>core.calculateSceneLayoutRH(w,h));checks++;
}
assert.throws(()=>core.calculateSceneLayoutRH(100,100,{safeInsets:{left:60,right:60}}));checks++;
assert.throws(()=>core.calculateSceneLayoutRH(100,100,{safeInsets:{left:-1}}));checks++;
assert.throws(()=>core.fitPanelToSafeAreaRH(wide,300,200,1000));checks++;
const root=new cc.Node('ScreenUIRootRH');
const safeRoot=new cc.Node('SafeAreaRoot');root.addChild(safeRoot);
for(const n of ['TopHUD','LeftRail','RightRail','BottomDock','PanelHost','PopupHost','ToastHost']){const host=new cc.Node(n);host.addComponent(cc.UITransform);safeRoot.addChild(host);}
const hosts=safe.bindSafeAreaHostsRH(root);
ok(hosts.popupHost.name==='PopupHost'&&hosts.topHUD.name==='TopHUD','safe area editable hosts bound');
const transform=safeRoot.addComponent(cc.UITransform);
safe.applyManualSafeAreaRH(hosts,p);
ok(close(safeRoot.getPosition().x,p.safeCenterX),'manual safe center x');
ok(close(transform.width,p.safeWidth),'manual safe width');
ok(close(hosts.topHUD.getPosition().y,p.safeHeight/2-37),'top HUD anchored inside safe area');
ok(close(hosts.bottomDock.getPosition().y,-p.safeHeight/2+37),'bottom dock anchored inside safe area');
ok(close(hosts.popupHost.getComponent(cc.UITransform).width,p.safeWidth),'popup host fits safe width');
ok(!safe.ensureNativeSafeAreaRH(hosts),'stub without native SafeArea uses manual fallback');
assert.throws(()=>safe.bindSafeAreaHostsRH(new cc.Node('BrokenRoot')));checks++;

// Bind the ACTUAL shipped prefab (not a hand-constructed node tree).
const asset=JSON.parse(fs.readFileSync(path.join(__dirname,
    '../assets/resources/ravenholdt/layout/ScreenUIRootRH.prefab'),'utf8'));
function deserialize(id){
 const raw=asset[id],n=new cc.Node(raw._name);
 for(const ref of raw._components||[]){
  const c=asset[ref.__id__];
  if(c.__type__==='cc.UITransform'){
   n.addComponent(cc.UITransform).setContentSize(c._contentSize.width,c._contentSize.height);
  }
 }
 for(const ref of raw._children||[])n.addChild(deserialize(ref.__id__));
 return n;
}
const actual=deserialize(1),actualHosts=safe.bindSafeAreaHostsRH(actual);
safe.applyManualSafeAreaRH(actualHosts,p);
ok(close(actualHosts.topHUD.getComponent(cc.UITransform).width,p.safeWidth),
   'serialized prefab TopHUD adapts to safe width');
ok(close(actualHosts.rightRail.getPosition().x,p.safeWidth/2-80),
   'serialized prefab right rail hugs safe edge');

console.log('M36_SHARED_LAYOUT_OK '+checks+' assertions, 7 viewports, SafeArea hosts, Cocos adapter');
