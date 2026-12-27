/** Serialized Cocos prefab + actual HeroRosterView wiring. Headless, no pixels. */
const assert=require('assert'),fs=require('fs'),path=require('path'),Module=require('module');
const build=path.join(__dirname,'.build-view-run'),stub=path.join(build,'tests/cc-runtime-stub.js');
const old=Module._load;Module._load=function(n,p,m){return old.call(this,n==='cc'?stub:n,p,m)};
const cc=require(stub),{HeroRosterViewRH}=require(path.join(build,'assets/scripts/HeroState/HeroRosterViewRH.js'));
const {planEquipmentGridRH}=require(path.join(build,'assets/scripts/HeroState/HeroCollectionLayoutRH.js'));
const {DEMO_EQUIPMENT_GRANTS_RH}=require(path.join(build,'assets/scripts/HeroState/EquipmentCatalogRH.js'));
const prefabDir=path.join(__dirname,'../assets/resources/ravenholdt/ui');
const prefabPaths={
 'HeroCollectionChromeRH':'HeroCollectionChromeRH.prefab',
 'HeroRosterCardRH':'HeroRosterCardRH.prefab',
 'EquipmentTileRH':'EquipmentTileRH.prefab',
 'SkillSlotRH':'SkillSlotRH.prefab'
};
const assets=Object.fromEntries(Object.entries(prefabPaths).map(([k,file])=>[k,JSON.parse(fs.readFileSync(path.join(prefabDir,file),'utf8'))]));
const instantiate=(data,id=1)=>{
 const raw=data[id],n=new cc.Node(raw._name);n.setPosition(raw._lpos?.x||0,raw._lpos?.y||0);
 for(const c of raw._components||[]){const obj=data[c.__id__];
  if(obj.__type__==='cc.UITransform')n.addComponent(cc.UITransform).setContentSize(obj._contentSize.width,obj._contentSize.height);
  if(obj.__type__==='cc.Label'){const l=n.addComponent(cc.Label);l.string=obj._string;}
  if(obj.__type__==='cc.Sprite')n.addComponent(cc.Sprite);
  if(obj.__type__==='cc.Button')n.addComponent(cc.Button);
 }
 for(const c of raw._children||[])n.addChild(instantiate(data,c.__id__));return n;
};
cc.Prefab=class Prefab{};cc.instantiate=asset=>instantiate(asset.data);
const originalLoad=cc.resources.load;cc.resources.load=function(p,ctor,cb){
 if(p.startsWith('ravenholdt/ui/')&&assets[p.split('/').pop()])return cb(null,{data:assets[p.split('/').pop()]});
 return originalLoad(p,ctor,cb);
};
const find=(n,name)=>n.name===name?n:n.children.map(c=>find(c,name)).find(Boolean);
const countName=(n,name)=>(n.name===name?1:0)+n.children.reduce((s,c)=>s+countName(c,name),0);
const tap=(root,name)=>{const n=find(root,name);assert(n,'missing '+name);assert(n.emit(cc.Button.EventType.CLICK),'not clickable '+name)};
let checks=0;const ok=(value,message)=>{assert(value,message);checks++};
const heroes=['lorn','kai','veil','elia'].map((heroId,i)=>({instanceId:'hero.'+i,heroId,level:1,star:3,experience:0,status:'healthy',expeditionId:null,fatigueUntilMs:0,
 skillCount:2,skillSlots:2,unlockedSkillIds:['rh.'+heroId+'.guard','rh.'+heroId+'.bash'],allowedSkillIds:['rh.'+heroId+'.guard','rh.'+heroId+'.bash'],equippedSkillIds:['rh.'+heroId+'.guard']}));
const items=DEMO_EQUIPMENT_GRANTS_RH.map((e,i)=>({...e,level:1,enhancementLevel:0,quality:'legendary',equippedHeroId:null}));
const sizes=[[1280,720],[1560,720],[1920,1080],[1920,1200],[2360,1640],[2160,1620],[3440,1440]];
let closeCount=0,skillPickerCount=0;
cc.screen.windowSize={width:1560,height:720};
const v=new HeroRosterViewRH(new cc.Node('Parent'),()=>{closeCount++},{initialTab:'heroes',equipmentItems:()=>items,
 equipEquipment:()=>{},setHeroSkills:()=>{skillPickerCount++}});
v.setHeroes(heroes);
for(const [width,height] of sizes){
 cc.screen.windowSize={width,height};v.refreshViewport();
 const grid=planEquipmentGridRH(v.layout.usableWidth);
 ok(grid.pageSize===(v.layout.usableWidth<1160?8:12),'equipment grid density follows safe width');
 const first=find(v.root,'HeroChoose_0');ok(!!first&&!!first.getComponent(cc.Button),'hero card is a prefab button');
 ok(!!find(first,'HeroRosterThumb_0'),'hero portrait slot editable');
 ok(countName(v.root,'HeroChoose_0')===1,'no duplicate hero hitbox');
 ok(!!find(v.root,'HeroSkillSlot_0'),'skill prefab bound');
 ok(!!find(v.root,'HeroSkillChange_0').getComponent(cc.Button).interactable,'unlocked skill clickable');
 ok(!find(v.root,'HeroSkillChange_2').getComponent(cc.Button).interactable,'locked third slot disabled');
 tap(v.root,'HeroChoose_1');ok(v.chosenId==='hero.1','prefab card changes selected hero');
 tap(v.root,'HeroSkillChange_0');ok(!!find(v.root,'SkillPickerPanel'),'skill picker opens from prefab');
 tap(v.root,'SkillPickerClose');
 tap(v.root,'Button_Bag');tap(v.root,'InventoryEquipmentTab');
 ok(!!find(v.root,'BagEquipmentItem_'+(Math.min(grid.pageSize,items.length)-1)),'last equipment tile on current page');
 if(grid.pageSize===8){ok(!find(v.root,'BagEquipmentItem_8'),'narrow tablet paginates after eight');tap(v.root,'EquipmentBagNext');ok(!!find(v.root,'BagEquipmentItem_0'),'second page available');tap(v.root,'EquipmentBagPrev');}
 const item=find(v.root,'BagEquipmentItem_2');ok(!!item&&!!item.getComponent(cc.Button),'equipment tile prefab');
 ok(!!find(item,'EquipmentItemLabel_2'),'equipment item label editable');
 tap(v.root,'BagEquipmentItem_2');ok(v.selectedEquipmentId===items[2].instanceId,'tile selects unique item');
 ok(find(v.root,'EquipmentDetailName').getComponent(cc.Label).string==='暮鸦长弓','details project selected item');
 tap(v.root,'Button_Heroes');
}
ok(skillPickerCount===0,'opening and canceling picker did not mutate skills');
tap(v.root,'Button_Close');ok(closeCount===1,'close route preserved');
v.destroy();
console.log('M37_PREFAB_UI_OK '+checks+' assertions, 7 viewports, serialized prefabs, navigation and item clicks');
