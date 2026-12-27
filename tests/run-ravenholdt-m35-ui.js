/** M3-5: pure layout + actual headless UI clicks/resize (NOT editor rendering). */
const assert=require('assert'),path=require('path'),Module=require('module');
const build=path.join(__dirname,'.build-view-run');
const stubPath=path.join(build,'tests/cc-runtime-stub.js');
const old=Module._load;
Module._load=function(name,parent,isMain){return old.call(this,name==='cc'?stubPath:name,parent,isMain)};
const cc=require(stubPath);
const {planSevenDockRH,FORTRESS_DOCK_ORDER_RH}=require(path.join(build,'assets/scripts/Fortress/Visual/FortressSevenDockLayout.js'));
const {planHeroCollectionLayoutRH}=require(path.join(build,'assets/scripts/HeroState/HeroCollectionLayoutRH.js'));
const {GameLauncher}=require(path.join(build,'assets/scripts/Entry/GameLauncher.js'));
cc.ResolutionPolicy={FIXED_HEIGHT:1,SHOW_ALL:2};
cc.Widget.prototype.updateAlignment=function(){};
cc.view.getFrameSize=()=>({...cc.screen.windowSize});
let checks=0;const ok=(v,why)=>{assert(v,why);checks++};
const find=(n,name)=>n.name===name?n:n.children.map(c=>find(c,name)).find(Boolean);
const press=(root,name,event=cc.Button.EventType.CLICK)=>{
 const n=find(root,name);ok(!!n,'missing '+name);ok(n.emit(event),'unwired '+name);
};
const cases=[[1280,720],[1560,720],[1920,1080],[1920,1200],[2360,1640],[2160,1620],[3440,1440]];
for(const [w,h] of cases){
 const vw=720*w/h, dock=planSevenDockRH(vw),lay=planHeroCollectionLayoutRH(w,h);
 let right=-Infinity;
 for(const id of FORTRESS_DOCK_ORDER_RH){
  const left=(dock.positions[id]-dock.sizes[id]/2)*dock.scale;
  const next=(dock.positions[id]+dock.sizes[id]/2)*dock.scale;
  ok(left>=right-1e-6,`${w}x${h} dock overlap at ${id}`);
  right=next;
  ok(left>=-vw/2+15-1e-6&&next<=vw/2-15+1e-6,`${w}x${h} dock outside safe width`);
 }
 ok(lay.headerY+37<=lay.usableTop+1e-6&&lay.footerY-37>=lay.usableBottom-1e-6,'chrome respects safe edges');
 if(lay.mode==='compact'){
  const bodyLeft=lay.bodyX-1212*lay.bodyScale/2,bodyRight=lay.bodyX+1212*lay.bodyScale/2;
  ok(bodyLeft>=lay.usableLeft-1&&bodyRight<=lay.usableRight+1,'hero body stays in compact safe width');
  const gridRight=lay.gridX+385*lay.gridScale/2;
  const detailLeft=lay.detailX-734*lay.detailScale/2;
  ok(gridRight+10<=detailLeft,'inventory grid/detail not overlapping');
 }
}
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve()};
(async()=>{
 cc.sys.localStorage.clear();cc.screen.windowSize={width:1560,height:720};
 cc.director.__setScene(new cc.Node('Scene'));
 const app=new GameLauncher();app.sceneRole='fortress';app.node=new cc.Node('Root');
 cc.director.getScene().addChild(app.node);app.onLoad();app.start();await flush();
 ok(!!app.heroRosterButton?.active,'legacy fallback has a hero entry');
 ok(app.heroRosterButton.getPosition().y!==-304,'legacy fallback moved away from More');
 await app.openHeroRosterPanel('heroes');await flush();
 const v=app.heroRosterPanel;ok(!!v,'hero panel opened');
 for(const [w,h] of cases){
  cc.screen.windowSize={width:w,height:h};app.update(1/60);
  const layout=planHeroCollectionLayoutRH(w,h);
  ok(v.layout.mode===layout.mode,`runtime mode ${w}x${h}`);
  const close=find(v.root,'CloseCollection');
  ok(!!close,'fallback close exists');
  ok(Math.abs(close.getPosition().x-(layout.usableRight-94))<.1,'close anchors to safe right');
  const portrait=find(v.root,'HeroPortraitStage');
  ok(!!portrait,'portrait still visible');
  if(layout.mode==='compact'){
   ok(Math.abs(portrait.getScale().x-layout.bodyScale)<1e-6,'body independently scaled');
   ok(!!find(v.root,'HeroChoose_3'),'four heroes selectable in compact mode');
  }
  press(v.root,'BottomBag');
  press(v.root,'InventoryEquipmentTab');
  ok(!!find(v.root,'EquipmentDetailPage'),'equipment detail exists after resize');
  press(v.root,'BottomHero');
 }
 // safe inset test, including no loss of item/hero state on resizing.
 v.options.safeInsets={left:40,right:48,top:18,bottom:22};
 cc.screen.windowSize={width:2160,height:1620};app.update(1/60);
 const inset=planHeroCollectionLayoutRH(2160,1620,v.options.safeInsets);
 ok(Math.abs(find(v.root,'CloseCollection').getPosition().x-(inset.usableRight-94))<1e-6,
   'right safe inset respected');
 ok(v.heroes.length===4,'hero roster preserved on resize');
 app.onDestroy();
 console.log('M35_UI_LAYOUT_OK '+checks+' assertions; 7 viewports + live resize + inventory clicks');
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
