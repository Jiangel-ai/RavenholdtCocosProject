/** M3-9 serialized content prefab integration and live native safe-area reflow. */
const assert=require('assert'),fs=require('fs'),path=require('path'),Module=require('module');
const build=path.join(__dirname,'.build-view-run'),stub=path.join(build,'tests/cc-runtime-stub.js');
const old=Module._load;Module._load=function(n,p,m){return old.call(this,n==='cc'?stub:n,p,m)};
const cc=require(stub);
const {HeroRosterViewRH}=require(path.join(build,'assets/scripts/HeroState/HeroRosterViewRH.js'));
const {DEMO_EQUIPMENT_GRANTS_RH}=require(path.join(build,'assets/scripts/HeroState/EquipmentCatalogRH.js'));
const {planCollectionDialogRH}=require(path.join(build,'assets/scripts/HeroState/HeroCollectionLayoutRH.js'));
const assets={};
for(const n of ['HeroCollectionChromeRH','HeroRosterCardRH','EquipmentTileRH','SkillSlotRH','CollectionPanelFrameRH',
  'HeroDetailContentRH','EquipmentDetailContentRH','EquipmentPickerContentRH','SkillPickerContentRH','PotionModalContentRH']){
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
const tap=(root,name)=>{const n=find(root,name);assert(n,'missing '+name);assert(n.active,'inactive '+name);assert(n.emit(cc.Button.EventType.CLICK),'unclickable '+name)};
let checks=0;const ok=(value,message)=>{assert(value,message);checks++};
const close=(a,b)=>Math.abs(a-b)<0.001;
const heroes=['lorn','kai','veil','elia'].map((heroId,i)=>({instanceId:'hero.'+i,heroId,level:1,star:3,experience:0,status:'healthy',expeditionId:null,fatigueUntilMs:0,
 skillCount:2,skillSlots:2,unlockedSkillIds:['rh.'+heroId+'.guard','rh.'+heroId+'.bash'],allowedSkillIds:['rh.'+heroId+'.guard','rh.'+heroId+'.bash'],equippedSkillIds:['rh.'+heroId+'.guard']}));
const items=DEMO_EQUIPMENT_GRANTS_RH.map(e=>({...e,level:1,enhancementLevel:0,quality:'legendary',equippedHeroId:null}));
const sizes=[[1280,720],[1560,720],[1920,1080],[1920,1200],[2360,1640],[2160,1620],[3440,1440]];
let potionCalls=0,skillCalls=0,equipCalls=0;
cc.screen.windowSize={width:1560,height:720};
const view=new HeroRosterViewRH(new cc.Node('Parent'),()=>{}, {initialTab:'heroes',
 equipmentItems:()=>items, potionQuantity:()=>100,usePotion:()=>{potionCalls++;return {remaining:99,newLevel:2,newExp:0}},
 equipEquipment:()=>{equipCalls++},unequipEquipment:()=>{},setHeroSkills:()=>{skillCalls++},
 enhanceEquipmentForTest:()=>{}});
view.setHeroes(heroes);
for(const [w,h] of sizes){
 cc.screen.windowSize={width:w,height:h};view.refreshViewport();
 const root=view.root,hero=find(root,'HeroDetailContentRH');
 ok(!!hero,'hero details instantiated from serialized prefab');
 for(const name of ['HeroFullName','HeroElement','HeroExperience','StatName_0','StatVal_3','HeroEquipChange_0']){
  ok(find(hero,name)?.parent===hero,'hero binding '+name+' owned by editor prefab');
 }
 ok(find(root,'HeroDetailsParchment').parent===find(root,'PanelHost'),'original frame preserved');
 ok(find(hero,'HeroFullName').getComponent(cc.Label).string.includes('洛恩'),'hero data projected');
 tap(root,'ExperienceAdd');
 const potion=find(root,'PotionModalContentRH');ok(!!potion,'potion content prefab');
 ok(find(potion,'PotionConfirm').parent===potion,'potion button authored in prefab');
 ok(find(potion,'PotionChosenCount').getComponent(cc.Label).string==='1','potion count projected');
 tap(root,'PotionIncrement');
 ok(find(root,'PotionChosenCount').getComponent(cc.Label).string==='2','potion increment projects into prefab');
 tap(root,'PotionCancel');ok(!find(root,'PotionModalContentRH'),'cancel closes prefab');
 tap(root,'HeroSkillChange_0');
 const skill=find(root,'SkillPickerContentRH');ok(!!skill,'skill picker content prefab');
 ok(find(skill,'SkillPick_0')?.parent===skill,'skill choices are prefab buttons');
 tap(root,'SkillPickerClose');
 tap(root,'Button_Bag');tap(root,'InventoryEquipmentTab');
 const equip=find(root,'EquipmentDetailContentRH');ok(!!equip,'equipment details content prefab');
 ok(find(equip,'EquipmentDetailName')?.parent===equip,'equipment title editor owned');
 ok(find(equip,'EquipmentDetailName').getComponent(cc.Label).string.length>0,'equipment name projected');
 tap(root,'BagEquipToHero');
 const picker=find(root,'EquipmentPickerContentRH');ok(!!picker,'equipment picker content prefab');
 ok(find(picker,'EquipmentChoice_0')?.parent===picker,'equipment choice editor owned');
 tap(root,'EquipmentPickerClose');tap(root,'Button_Heroes');
}
ok(potionCalls===0&&skillCalls===0&&equipCalls===0,'cancel never changes business state');
// Exercise actual prefab buttons, not just opening/cancelling dialogs.
tap(view.root,'ExperienceAdd');tap(view.root,'PotionConfirm');
ok(potionCalls===1,'potion confirm calls existing business service exactly once');
tap(view.root,'HeroSkillChange_0');tap(view.root,'SkillPick_1');
ok(skillCalls===1,'skill choice calls existing skill service exactly once');
tap(view.root,'Button_Bag');tap(view.root,'InventoryEquipmentTab');tap(view.root,'BagEquipToHero');
tap(view.root,'EquipmentChoice_0');
ok(equipCalls===1,'equipment choice calls existing equipment service exactly once');
// Explicit/manual safe insets can change while the modal remains open.
tap(view.root,'Button_Heroes');tap(view.root,'ExperienceAdd');tap(view.root,'PotionIncrement');
view.updateSafeInsets({left:44,right:60,top:24,bottom:30});
ok(!!find(view.root,'PotionModalContentRH'),'manual safe-area update keeps open modal');
ok(find(view.root,'PotionChosenCount').getComponent(cc.Label).string==='2','manual safe-area update preserves count');
const manualPlan=planCollectionDialogRH(cc.screen.windowSize.width,cc.screen.windowSize.height,
  {left:44,right:60,top:24,bottom:30},'potion');
ok(close(find(view.root,'PotionModalPanel').getScale().x,manualPlan.scale),'manual safe-area update rescales modal');
tap(view.root,'PotionCancel');
view.destroy();
// Native safe-area may resize without a physical viewport change. Preserve an
// OPEN dialog, its current count, selected hero and tab while reprojecting.
cc.SafeArea=class SafeArea{};
cc.screen.windowSize={width:2160,height:1620};
const native=new HeroRosterViewRH(new cc.Node('NativeParent'),()=>{}, {initialTab:'heroes',
 equipmentItems:()=>items,potionQuantity:()=>100,usePotion:()=>{potionCalls++;return {remaining:99,newLevel:2,newExp:0}},
 setHeroSkills:()=>{skillCalls++},equipEquipment:()=>{equipCalls++}});
native.setHeroes(heroes);
tap(native.root,'ExperienceAdd');tap(native.root,'PotionIncrement');
const oldRoot=find(native.root,'SafeAreaRoot');
oldRoot.setPosition(14,-6);oldRoot.getComponent(cc.UITransform).setContentSize(825,625);
oldRoot.emit('size-changed');
const newRoot=find(native.root,'SafeAreaRoot');
ok(!!newRoot&&newRoot!==oldRoot,'native resize rebuilt screen hosts');
ok(close(native.layout.usableWidth,825),'native resize recomputes content width');
ok(close(find(native.root,'PanelHost').getComponent(cc.UITransform).width,825),'native resize updates panel host');
ok(!!find(native.root,'PotionModalContentRH'),'open potion prefab retained');
ok(find(native.root,'PotionChosenCount').getComponent(cc.Label).string==='2','quantity retained');
ok(native.tab==='heroes'&&native.chosenId==='hero.0','hero selection and tab retained');
const safeWidth=newRoot.getComponent(cc.UITransform).width,safeHeight=newRoot.getComponent(cc.UITransform).height;
ok(close(safeWidth,825)&&close(safeHeight,625),'safe dimensions retained after reflow');
const modal=find(native.root,'PotionModalPanel'),scale=modal.getScale().x;
ok(modal.getComponent(cc.UITransform).width*scale<=safeWidth-48+0.01,'modal fits new safe width');
ok(modal.getComponent(cc.UITransform).height*scale<=safeHeight-48+0.01,'modal fits new safe height');
ok(find(native.root,'PotionModalContentRH').parent===find(native.root,'PopupHost'),'modal content stays in popup host');
ok(find(native.root,'PotionConfirm').parent===find(native.root,'PotionModalContentRH'),'modal click controls survive reflow');
// Same safe size, different center: handle notch/OS inset redistribution.
const movedRoot=find(native.root,'SafeAreaRoot');
movedRoot.setPosition(21,-10);movedRoot.emit('transform-changed');
ok(close(native.layout.usableWidth,825),'position-only safe change preserves width');
ok(close((native.layout.usableLeft+native.layout.usableRight)/2,21),'position-only safe change re-centers UI');
ok(!!find(native.root,'PotionModalContentRH'),'position-only change preserves modal');
tap(native.root,'PotionCancel');
tap(native.root,'Button_Bag');tap(native.root,'InventoryEquipmentTab');tap(native.root,'BagEquipToHero');
const secondRoot=find(native.root,'SafeAreaRoot');secondRoot.setPosition(-9,8);
secondRoot.getComponent(cc.UITransform).setContentSize(790,610);secondRoot.emit('size-changed');
ok(!!find(native.root,'EquipmentPickerContentRH'),'equipment dialog preserved after second resize');
ok(native.equipmentSlotPicker!==null,'equipment target retained');
ok(find(native.root,'EquipmentPickerPanel').getComponent(cc.UITransform).width*find(native.root,'EquipmentPickerPanel').getScale().x<=790-48+0.01,'equipment picker refit');
tap(native.root,'EquipmentPickerClose');
ok(equipCalls===1,'native resize and cancellation did not equip extra items');
native.destroy();delete cc.SafeArea;
console.log('M39_CONTENT_UI_OK '+checks+' assertions, 7 viewports, 5 content prefabs and live safe-area reflow');
