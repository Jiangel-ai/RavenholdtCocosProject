/** M3-10 UI integration: real serialized prefabs, live account, 7 viewports. */
const assert=require('assert'),fs=require('fs'),path=require('path'),Module=require('module');
const build=path.join(__dirname,'.build-view-run'),stub=path.join(build,'tests/cc-runtime-stub.js');
const old=Module._load;Module._load=function(n,p,m){return old.call(this,n==='cc'?stub:n,p,m)};
const cc=require(stub);
const {HeroRosterViewRH,projectGlobalHeroRosterRH}=require(path.join(build,'assets/scripts/HeroState/HeroRosterViewRH.js'));
const {HeroDevelopmentAccountRH,HERO_STAR_FRAGMENT_ID_RH}=require(path.join(build,'assets/scripts/HeroState/HeroDevelopmentAccountRH.js'));
const assets={};
for(const n of ['HeroCollectionChromeRH','HeroRosterCardRH','EquipmentTileRH','SkillSlotRH','CollectionPanelFrameRH',
  'HeroDetailContentRH','EquipmentDetailContentRH','EquipmentPickerContentRH','SkillPickerContentRH',
  'PotionModalContentRH','HeroProgressContentRH']){
 assets['ravenholdt/ui/'+n]=JSON.parse(fs.readFileSync(path.join(__dirname,'../assets/resources/ravenholdt/ui/'+n+'.prefab')));
}
assets['ravenholdt/layout/ScreenUIRootRH']=JSON.parse(fs.readFileSync(path.join(__dirname,'../assets/resources/ravenholdt/layout/ScreenUIRootRH.prefab')));
const instantiate=(data,id=1)=>{
 const raw=data[id],n=new cc.Node(raw._name);n.setPosition(raw._lpos?.x||0,raw._lpos?.y||0);
 for(const r of raw._components||[]){const o=data[r.__id__];
  if(o.__type__==='cc.UITransform')n.addComponent(cc.UITransform).setContentSize(o._contentSize.width,o._contentSize.height);
  if(o.__type__==='cc.Label'){const l=n.addComponent(cc.Label);l.string=o._string;}
  if(o.__type__==='cc.Sprite')n.addComponent(cc.Sprite);
  if(o.__type__==='cc.Button')n.addComponent(cc.Button);
 }
 for(const r of raw._children||[])n.addChild(instantiate(data,r.__id__));return n;
};
cc.Prefab=class Prefab{};cc.instantiate=a=>instantiate(a.data);
const origLoad=cc.resources.load;cc.resources.load=(p,ctor,cb)=>assets[p]?cb(null,{data:assets[p]}):origLoad(p,ctor,cb);
const find=(n,name)=>n.name===name?n:n.children.map(c=>find(c,name)).find(Boolean);
const tap=(root,name)=>{const n=find(root,name);assert(n,'missing '+name);assert(n.active,'inactive '+name);
 const b=n.getComponent(cc.Button);assert(b&&b.interactable,'disabled '+name);assert(n.emit(cc.Button.EventType.CLICK),'not wired '+name)};
const touch=(root,name)=>{const n=find(root,name);assert(n,'missing '+name);assert(n.emit(cc.Node.EventType.TOUCH_END),'not wired '+name)};
let checks=0;const ok=(v,m)=>{assert(v,m);checks++};
const growth=JSON.parse(fs.readFileSync(path.join(__dirname,'../assets/resources/ravenholdt/hero-growth-v1.3.json')));
const pack=JSON.parse(fs.readFileSync(path.join(__dirname,'../assets/resources/ravenholdt/m34-training-battle.json')));
const store=new Map(),account=new HeroDevelopmentAccountRH({read:k=>store.get(k)||null,write:(k,v)=>store.set(k,v)});
account.seedDemo(growth,pack);
let closes=0,view;
const refresh=()=>view.setHeroes(projectGlobalHeroRosterRH(account.snapshot().roster.heroes));
cc.screen.windowSize={width:1560,height:720};
view=new HeroRosterViewRH(new cc.Node('Parent'),()=>{closes++},{initialTab:'heroes',growth,battlePack:pack,
 potionQuantity:()=>account.quantity(),starFragmentQuantity:()=>account.quantity(HERO_STAR_FRAGMENT_ID_RH),
 usePotion:(id,n)=>{const result=account.useBigExperiencePotion(id,n);refresh();return result},
 upgradeHeroStar:(id)=>{const result=account.upgradeHeroStarForTest(id);refresh();return result},
 equipmentItems:()=>account.equipmentItems(),equipEquipment:(a,b)=>{account.equipEquipment(a,b);refresh()},
 unequipEquipment:id=>{account.unequipEquipment(id);refresh()},setHeroSkills:(id,skills)=>{account.setHeroSkills(id,skills);refresh()}});
refresh();
const sizes=[[1280,720],[1560,720],[1920,1080],[1920,1200],[2360,1640],[2160,1620],[3440,1440]];
for(const [w,h] of sizes){
 cc.screen.windowSize={width:w,height:h};view.refreshViewport();
 ok(!!find(view.root,'HeroDetailContentRH'),'hero detail prefab visible');
 ok(find(view.root,'HeroStarFragments').getComponent(cc.Label).string.includes('180 / 60'),'fragment counter under stars');
 ok(!!find(view.root,'HeroGrowthPreview'),'level preview button');
 tap(view.root,'HeroGrowthPreview');
 ok(!!find(view.root,'HeroProgressContentRH'),'growth dialog serialized prefab');
 ok(find(view.root,'ProgressLevel').getComponent(cc.Label).string.includes('Lv.1 → Lv.2'),'level preview correct');
 ok(find(view.root,'ProgressStatValue_0').getComponent(cc.Label).string.includes('→'),'growth preview includes before/after');
 ok(!find(view.root,'ProgressConfirm').active,'preview does not mutate progression');
 tap(view.root,'ProgressClose');
 ok(!find(view.root,'HeroProgressContentRH'),'preview closes');
 tap(view.root,'Button_Bag');
 ok(!!find(view.root,'Button_Close'),'bag has return to fortress');
 ok(find(view.root,'Button_Close').children.find(n=>n.name==='Text_Close').getComponent(cc.Label).string==='返回要塞','header return explicit');
 ok(find(view.root,'Button_Home').children.find(n=>n.name==='Text_Home').getComponent(cc.Label).string==='返回要塞','bottom return explicit');
 touch(view.root,'SoulfeatherItemSelect');
 ok(find(view.root,'SoulfeatherOwned').getComponent(cc.Label).string.includes('180'),'bag shard stack 180');
 tap(view.root,'SoulfeatherGoHero');
 ok(view.tab==='heroes'&&view.current().heroId==='lorn','bag shortcut returns to Lorn');
}
// Actual star-up UI, including confirmation and account deduction.
tap(view.root,'HeroStarUpgrade');
ok(find(view.root,'ProgressTitle').getComponent(cc.Label).string==='升星预览','star preview title');
ok(find(view.root,'ProgressStatValue_1').getComponent(cc.Label).string.includes('7 → 8'),'3->4 atk preview');
tap(view.root,'ProgressConfirm');
ok(account.quantity(HERO_STAR_FRAGMENT_ID_RH)===120,'first star consumes 60');
ok(account.snapshot().roster.heroes.find(h=>h.build.heroId==='lorn').build.star===4,'star 4 committed');
ok(find(view.root,'ProgressTitle').getComponent(cc.Label).string==='升星成功','star success modal');
tap(view.root,'ProgressClose');
ok(find(view.root,'HeroStarFragments').getComponent(cc.Label).string.includes('120 / 120'),'next cost shown');
tap(view.root,'HeroStarUpgrade');tap(view.root,'ProgressConfirm');tap(view.root,'ProgressClose');
ok(account.snapshot().roster.heroes.find(h=>h.build.heroId==='lorn').build.star===5,'star 5 committed');
ok(account.quantity(HERO_STAR_FRAGMENT_ID_RH)===0,'180 consumed total');
ok(!find(view.root,'HeroStarUpgrade').getComponent(cc.Button).interactable,'cannot star up without 180 new shards');
ok(find(view.root,'HeroStarFragments').getComponent(cc.Label).string.includes('0 / 180'),'5->6 required 180 shown');
// XP consumption that levels hero triggers the four-stat change modal.
tap(view.root,'ExperienceAdd');tap(view.root,'PotionConfirm');
ok(account.snapshot().roster.heroes.find(h=>h.build.heroId==='lorn').build.level===2,'potion grants level');
ok(find(view.root,'ProgressTitle').getComponent(cc.Label).string==='英雄升级成功','level result dialog');
ok(find(view.root,'ProgressLevel').getComponent(cc.Label).string.includes('Lv.1 → Lv.2'),'level result accurate');
tap(view.root,'ProgressClose');
// Safe area changes while the star/level dialog is open must retain content and selection.
tap(view.root,'HeroGrowthPreview');view.updateSafeInsets({left:30,right:50,top:20,bottom:20});
ok(!!find(view.root,'HeroProgressContentRH'),'progress modal survives safe inset reflow');
ok(find(view.root,'ProgressLevel').getComponent(cc.Label).string.includes('Lv.2 → Lv.3'),'progress data survives reflow');
ok(find(view.root,'HeroProgressContentRH').parent===find(view.root,'PopupHost'),'progress modal uses popup host');
tap(view.root,'ProgressClose');
tap(view.root,'Button_Bag');tap(view.root,'Button_Close');
ok(closes===1,'return fortress callback wired from bag');
view.showTab('heroes');tap(view.root,'Button_Home');ok(closes===2,'return fortress callback wired from heroes');
view.destroy();
console.log('M310_UI_OK '+checks+' assertions, 7 viewports, star-up, XP and safe area');
