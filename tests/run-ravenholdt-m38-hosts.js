/** M3-8: tests actual serialized host/frame prefabs and runtime clicks. No pixels. */
const assert=require('assert'),fs=require('fs'),path=require('path'),Module=require('module');
const build=path.join(__dirname,'.build-view-run'),stub=path.join(build,'tests/cc-runtime-stub.js');
const old=Module._load;Module._load=function(n,p,m){return old.call(this,n==='cc'?stub:n,p,m)};
const cc=require(stub);
const {HeroRosterViewRH}=require(path.join(build,'assets/scripts/HeroState/HeroRosterViewRH.js'));
const {planCollectionDialogRH}=require(path.join(build,'assets/scripts/HeroState/HeroCollectionLayoutRH.js'));
const {DEMO_EQUIPMENT_GRANTS_RH}=require(path.join(build,'assets/scripts/HeroState/EquipmentCatalogRH.js'));
const assets={};
for(const n of ['HeroCollectionChromeRH','HeroRosterCardRH','EquipmentTileRH','SkillSlotRH','CollectionPanelFrameRH']){
 assets['ravenholdt/ui/'+n]=JSON.parse(fs.readFileSync(path.join(__dirname,'../assets/resources/ravenholdt/ui/'+n+'.prefab')));
}
assets['ravenholdt/layout/ScreenUIRootRH']=JSON.parse(fs.readFileSync(path.join(__dirname,'../assets/resources/ravenholdt/layout/ScreenUIRootRH.prefab')));
const from=(data,id=1)=>{
 const raw=data[id],node=new cc.Node(raw._name);node.setPosition(raw._lpos?.x||0,raw._lpos?.y||0);
 for(const ref of raw._components||[]){const obj=data[ref.__id__];
  if(obj.__type__==='cc.UITransform')node.addComponent(cc.UITransform).setContentSize(obj._contentSize.width,obj._contentSize.height);
  if(obj.__type__==='cc.Sprite')node.addComponent(cc.Sprite);
  if(obj.__type__==='cc.Label'){const l=node.addComponent(cc.Label);l.string=obj._string;}
  if(obj.__type__==='cc.Button')node.addComponent(cc.Button);
 }
 for(const ref of raw._children||[])node.addChild(from(data,ref.__id__));return node;
};
cc.Prefab=class Prefab{};cc.instantiate=asset=>from(asset.data);
const load=cc.resources.load;cc.resources.load=(p,ctor,cb)=>assets[p]?cb(null,{data:assets[p]}):load(p,ctor,cb);
const find=(n,name)=>n.name===name?n:n.children.map(c=>find(c,name)).find(Boolean);
const tap=(root,name)=>{const node=find(root,name);assert(node,'missing '+name);assert(node.emit(cc.Button.EventType.CLICK),'unclickable '+name);};
const close=(a,b)=>Math.abs(a-b)<1e-4;
let checks=0;const ok=(v,msg)=>{assert(v,msg);checks++};
const heroes=['lorn','kai','veil','elia'].map((heroId,i)=>({instanceId:'hero.'+i,heroId,level:1,star:3,experience:0,status:'healthy',expeditionId:null,fatigueUntilMs:0,
 skillCount:2,skillSlots:2,unlockedSkillIds:['rh.'+heroId+'.guard','rh.'+heroId+'.bash'],allowedSkillIds:['rh.'+heroId+'.guard','rh.'+heroId+'.bash'],equippedSkillIds:['rh.'+heroId+'.guard']}));
const items=DEMO_EQUIPMENT_GRANTS_RH.map(e=>({...e,level:1,enhancementLevel:0,quality:'legendary',equippedHeroId:null}));
const resolutions=[[1280,720],[1560,720],[1920,1080],[1920,1200],[2360,1640],[2160,1620],[3440,1440]];
let skillChanges=0,closeCount=0;
cc.screen.windowSize={width:1560,height:720};
const insets={left:26,right:32,top:16,bottom:24};
const v=new HeroRosterViewRH(new cc.Node('Parent'),()=>{closeCount++},{initialTab:'heroes',safeInsets:insets,
 potionQuantity:()=>100,usePotion:()=>({remaining:99,newLevel:2,newExp:0}),equipmentItems:()=>items,
 equipEquipment:()=>{},unequipEquipment:()=>{},setHeroSkills:()=>{skillChanges++}});
v.setHeroes(heroes);
for(const [w,h] of resolutions){
 cc.screen.windowSize={width:w,height:h};v.refreshViewport();
 const root=v.root,hosts=find(root,'ScreenUIRootRH'),safe=find(root,'SafeAreaRoot');
 ok(!!hosts&&!!safe,'serialized screen host mounted');
 for(const name of ['TopHUD','BottomDock','PanelHost','PopupHost','ToastHost'])ok(!!find(safe,name),'host '+name);
 const p=v.layout,host=find(safe,'PanelHost'),chrome=find(root,'HeroCollectionChromeRH');
 ok(chrome?.parent===host,'legacy chrome frame preserved in PanelHost');
 ok(find(root,'Button_Bag').parent===find(safe,'BottomDock'),'bottom navigation routed to BottomDock');
 ok(find(root,'HeaderTitle').parent===find(safe,'TopHUD'),'header routed to TopHUD');
 ok(find(root,'HeroDetailsParchment').parent===host,'hero details routed to PanelHost');
 ok(!!find(root,'HeroDetailsParchment').children.find(c=>c.name==='Frame'),'hero details background is editor prefab');
 ok(close(safe.getComponent(cc.UITransform).width,p.usableWidth),'host safe width');
 ok(close(safe.getPosition().x,(p.usableLeft+p.usableRight)/2),'safe center');
 tap(root,'ExperienceAdd');
 const modal=find(root,'PotionModalPanel');
 ok(!!modal&&modal.parent===find(root,'PopupHost'),'potion modal in PopupHost');
 ok(!!modal.children.find(c=>c.name==='Frame'),'potion modal uses frame prefab');
 const plan=planCollectionDialogRH(w,h,insets,'potion');
 ok(close(modal.getComponent(cc.UITransform).width*modal.getScale().x,plan.width),'modal fits safe width');
 ok(find(root,'PotionModalShade').parent===find(root,'PopupHost'),'shade blocks panel layer');
 tap(root,'PotionCancel');ok(!find(root,'PotionModalPanel'),'cancel closes modal');
 tap(root,'HeroSkillChange_0');
 ok(find(root,'SkillPickerPanel').parent===find(root,'PopupHost'),'skill modal hosted');
 tap(root,'SkillPickerClose');
 tap(root,'Button_Bag');tap(root,'InventoryEquipmentTab');
 ok(find(root,'EquipmentDetailPage').parent===find(root,'PanelHost'),'equipment details hosted');
 ok(!!find(root,'EquipmentDetailPage').children.find(c=>c.name==='Frame'),'equipment details editor prefab');
 tap(root,'BagEquipmentItem_0');tap(root,'BagEquipToHero');
 ok(find(root,'EquipmentPickerPanel').parent===find(root,'PopupHost'),'equipment picker hosted');
 const planEquip=planCollectionDialogRH(w,h,insets,'equipment');
 const equip=find(root,'EquipmentPickerPanel');
 ok(close(equip.getComponent(cc.UITransform).width*equip.getScale().x,planEquip.width),'equipment picker fits safe width');
 tap(root,'EquipmentPickerClose');tap(root,'Button_Heroes');
}
ok(skillChanges===0,'cancelled dialogs do not change skill state');
tap(v.root,'Button_Close');ok(closeCount===1,'close route preserved');
v.destroy();
// Native SafeArea path is distinct from manual insets. Simulate Cocos' delayed
// SafeArea resize and ensure all host rectangles follow it without remounting.
cc.SafeArea=class SafeArea{};
cc.screen.windowSize={width:2160,height:1620};
const nativeView=new HeroRosterViewRH(new cc.Node('NativeParent'),()=>{}, {initialTab:'bag',equipmentItems:()=>items});
const nativeRoot=find(nativeView.root,'SafeAreaRoot');
ok(!!nativeRoot.getComponent(cc.SafeArea),'native Cocos SafeArea component attached');
ok(close(nativeRoot.getPosition().x,0),'native path does not apply manual offset');
nativeRoot.getComponent(cc.UITransform).setContentSize(915,650);
nativeRoot.emit('size-changed');
ok(close(find(nativeView.root,'PopupHost').getComponent(cc.UITransform).width,915),'native safe resize updates popup host');
ok(close(find(nativeView.root,'BottomDock').getPosition().y,-650/2+37),'native safe resize updates dock anchor');
nativeView.destroy();delete cc.SafeArea;
console.log('M38_HOST_UI_OK '+checks+' assertions, 7 resolutions, serialized safe hosts, popup fit and navigation');
