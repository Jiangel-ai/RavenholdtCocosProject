/** M3-12: production-shaped launcher, real serialized chrome and safe host. */
const assert=require('assert'),fs=require('fs'),path=require('path'),Module=require('module');
const build=path.join(__dirname,'.build-view-run'),stub=path.join(build,'tests/cc-runtime-stub.js');
const original=Module._load;Module._load=function(n,p,m){return original.call(this,n==='cc'?stub:n,p,m)};
const cc=require(stub);
const {GameLauncher}=require(path.join(build,'assets/scripts/Entry/GameLauncher.js'));
const {HERO_STAR_FRAGMENT_ID_RH}=require(path.join(build,'assets/scripts/HeroState/HeroDevelopmentAccountRH.js'));
cc.ResolutionPolicy={FIXED_HEIGHT:1,SHOW_ALL:2};cc.Widget.prototype.updateAlignment=function(){};
cc.view.getFrameSize=()=>({width:1560,height:720});cc.screen.windowSize={width:1560,height:720};
const assets={};
for(const name of ['HeroCollectionChromeRH','HeroRosterCardRH','EquipmentTileRH','SkillSlotRH','CollectionPanelFrameRH',
 'HeroDetailContentRH','EquipmentDetailContentRH','EquipmentPickerContentRH','SkillPickerContentRH','PotionModalContentRH','HeroProgressContentRH']){
 const file=path.join(__dirname,'../assets/resources/ravenholdt/ui/'+name+'.prefab');
 if(fs.existsSync(file))assets['ravenholdt/ui/'+name]=JSON.parse(fs.readFileSync(file));
}
assets['ravenholdt/layout/ScreenUIRootRH']=JSON.parse(fs.readFileSync(path.join(__dirname,
 '../assets/resources/ravenholdt/layout/ScreenUIRootRH.prefab')));
const from=(data,id=1)=>{
 const raw=data[id],node=new cc.Node(raw._name);node.setPosition(raw._lpos?.x||0,raw._lpos?.y||0);
 for(const ref of raw._components||[]){const o=data[ref.__id__];
  if(o.__type__==='cc.UITransform')node.addComponent(cc.UITransform).setContentSize(o._contentSize.width,o._contentSize.height);
  if(o.__type__==='cc.Label'){const l=node.addComponent(cc.Label);l.string=o._string;}
  if(o.__type__==='cc.Sprite')node.addComponent(cc.Sprite);
  if(o.__type__==='cc.Button')node.addComponent(cc.Button);
 }
 for(const child of raw._children||[])node.addChild(from(data,child.__id__));return node;
};
cc.Prefab=class Prefab{};cc.instantiate=asset=>from(asset.data);
const load=cc.resources.load;cc.resources.load=(p,ctor,cb)=>assets[p]?cb(null,{data:assets[p]}):load(p,ctor,cb);
const find=(n,name)=>n.name===name?n:n.children.map(c=>find(c,name)).find(Boolean);
const click=(root,name)=>{const node=find(root,name);assert(node&&node.active,'missing or hidden '+name);
 assert(node.emit(cc.Button.EventType.CLICK),'unwired '+name);return node};
const flush=async()=>{for(let i=0;i<45;i++)await Promise.resolve()};
let checks=0;const ok=(v,m)=>{assert(v,m);checks++};
(async()=>{
 cc.sys.localStorage.clear();cc.director.__setScene(new cc.Node('Scene'));
 const launcher=new GameLauncher();launcher.sceneRole='fortress';launcher.node=new cc.Node('GameRoot');
 cc.director.getScene().addChild(launcher.node);launcher.onLoad();launcher.start();await flush();
 await launcher.openHeroRosterPanel('heroes');await flush();
 const account=launcher.developmentAccount();
 const lorn=account.snapshot().roster.heroes.find(h=>h.build.heroId==='lorn');
 ok(!!lorn,'demo roster exists');
 // Close the first view, then inject the persisted old save which used to strand
 // all heroes and suppress the 180-piece fragment grant.
 click(launcher.heroRosterPanel.root,'Button_Close');
 ok(launcher.heroRosterPanel===null,'top return to fortress closes hero page');
 const old=JSON.parse(JSON.stringify(account.snapshot()));
 old.starFragmentSeeded=false;delete old.inventory[HERO_STAR_FRAGMENT_ID_RH];
 const {GlobalHeroRosterRH}=require(path.join(build,'assets/scripts/HeroState/GlobalHeroStateRH.js'));
 const roster=new GlobalHeroRosterRH(old.roster);
 roster.beginBattle({battleId:'rh.dev.battle.77',scenarioId:'scenario.rh-m34-training',mode:'story',nowMs:11,
  participants:[{unitId:lorn.instanceId,heroInstanceId:lorn.instanceId}]});
 old.roster=roster.snapshot();cc.sys.localStorage.setItem('ravenholdt.dev.heroAccount.v1',JSON.stringify(old));
 await launcher.openHeroRosterPanel('bag');await flush();
 const panel=launcher.heroRosterPanel,root=panel.root;
 ok(!!panel,'locked save still opens backpack');
 ok(launcher.developmentAccount().quantity(HERO_STAR_FRAGMENT_ID_RH)===180,'old locked save gets 180 fragments');
 ok(find(root,'SoulfeatherStackCount').getComponent(cc.Label).string.includes('180'),'bag count shows 180');
 const safe=find(root,'SafeAreaRoot'),hostNames=safe.children.map(n=>n.name);
 ok(hostNames.indexOf('PanelHost')<hostNames.indexOf('TopHUD'),'content renders behind header');
 ok(hostNames.indexOf('PanelHost')<hostNames.indexOf('BottomDock'),'content renders behind bottom navigation');
 ok(hostNames.indexOf('BottomDock')<hostNames.indexOf('PopupHost'),'dialog renders above navigation');
 ok(find(root,'Button_Close').parent===find(root,'TopHUD'),'top return hosted in top HUD');
 ok(find(root,'Button_Home').parent===find(root,'BottomDock'),'bottom return hosted in dock');
 ok(find(root,'Button_ReleaseTestBattle').parent===find(root,'ToastHost'),'recovery CTA stays above content');
 ok(find(root,'Button_ReleaseTestBattle').active,'recoverable test battle shows CTA');
 click(panel.root,'Button_Heroes');click(panel.root,'ExperienceAdd');click(panel.root,'PotionConfirm');
 ok(find(panel.root,'InventoryStatusMessage').getComponent(cc.Label).string.includes('未结算的战斗'),
  'locked potion displays actionable Chinese explanation instead of raw error code');
 click(panel.root,'Button_Bag');
 for(const [width,height] of [[1280,720],[1560,720],[1920,1080],[1920,1200],
                              [2360,1640],[2160,1620],[3440,1440]]){
  cc.screen.windowSize={width,height};panel.refreshViewport();
  const recovery=find(panel.root,'Button_ReleaseTestBattle');
  const p=panel.layout,pos=recovery.getPosition(),w=recovery.getComponent(cc.UITransform).width;
  ok(recovery.active&&recovery.parent.name==='ToastHost',`recovery visible ${width}x${height}`);
  ok(pos.x+w/2<=p.usableRight+0.001&&pos.x-w/2>=p.usableLeft-0.001,
    `recovery within safe width ${width}x${height}`);
  ok(find(panel.root,'Button_Close').parent.name==='TopHUD'&&
    find(panel.root,'Button_Home').parent.name==='BottomDock',`return navigation hosted ${width}x${height}`);
 }
 cc.screen.windowSize={width:1560,height:720};panel.refreshViewport();
 click(panel.root,'Button_ReleaseTestBattle');
 ok(launcher.developmentAccount().snapshot().roster.activeBattle!==null,'first tap only asks confirmation');
 ok(find(panel.root,'Text_ReleaseTestBattle').getComponent(cc.Label).string.includes('确认放弃'),'second step clearly labelled');
 click(panel.root,'Button_ReleaseTestBattle');
 ok(launcher.developmentAccount().snapshot().roster.activeBattle===null,'second tap releases battle lease');
 ok(launcher.developmentAccount().quantity(HERO_STAR_FRAGMENT_ID_RH)===180,'release keeps all 180 fragments');
 ok(!find(panel.root,'Button_ReleaseTestBattle').active,'CTA hides after recovery');
 ok(cc.sys.localStorage.getItem('ravenholdt.dev.m34.training')===null,'stale training flag cleared');
 click(panel.root,'Button_Heroes');
 ok(panel.tab==='heroes','bag switches to hero screen');
 click(panel.root,'ExperienceAdd');click(panel.root,'PotionConfirm');
 ok(launcher.developmentAccount().snapshot().roster.heroes.find(h=>h.instanceId===lorn.instanceId).build.level===2,
  'potion works again after recovery');
 // Return from hero and bag separately, via the two independent editor-owned buttons.
 click(panel.root,'Button_Home');ok(launcher.heroRosterPanel===null,'bottom return closes hero page');
 await launcher.openHeroRosterPanel('bag');await flush();
 ok(!!launcher.heroRosterPanel,'backpack can be reopened');
 click(launcher.heroRosterPanel.root,'Button_Close');
 ok(launcher.heroRosterPanel===null,'top return closes backpack page');
 launcher.onDestroy();
 console.log('M312_UI_LOCK_RECOVERY_OK '+checks+' assertions');
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
