/** Headless actual Cocos View button interactions for M3-2 equipment + skill UI. */
const assert=require('assert'),path=require('path'),Module=require('module');
const build=path.join(__dirname,'.build-view-run'),ccPath=path.join(build,'tests/cc-runtime-stub.js');
const original=Module._load;
Module._load=function(name,parent,isMain){return original.call(this,name==='cc'?ccPath:name,parent,isMain)};
const cc=require(ccPath);
const {GameLauncher}=require(path.join(build,'assets/scripts/Entry/GameLauncher.js'));
cc.ResolutionPolicy={FIXED_HEIGHT:1,SHOW_ALL:2};cc.Widget.prototype.updateAlignment=function(){};
cc.view.getFrameSize=()=>({width:1560,height:720});
const find=(node,name)=>{if(node.name===name)return node;for(const child of node.children){const x=find(child,name);if(x)return x}return null};
const hit=(root,name)=>{const el=find(root,name);assert(el,'missing UI '+name);assert(el.emit(cc.Button.EventType.CLICK),'button not active '+name)};
let count=0;const ok=(test,msg)=>{assert(test,msg);count++};
const flush=async()=>{for(let i=0;i<32;i++)await Promise.resolve()};
(async()=>{
 cc.sys.localStorage.clear();cc.director.__setScene(new cc.Node('Scene'));
 const launcher=new GameLauncher();launcher.sceneRole='fortress';launcher.node=new cc.Node('Root');
 cc.director.getScene().addChild(launcher.node);launcher.onLoad();launcher.start();await flush();
 launcher.inventoryButton.emit('touch-end');await flush();
 const view=launcher.heroRosterPanel,root=view.root,acc=launcher.developmentAccount();
 hit(root,'InventoryEquipmentTab');
 ok(view.bagCategory==='equipment','bag equipment category opened');
 ok(!!find(root,'EquipmentInventoryGrid')&&!!find(root,'EquipmentDetailPage'),'equipment grid + details rendered');
 ok(!!find(root,'BagEquipmentItem_10'),'11th independent inventory item visible');
 ok(acc.equipmentItems().length===11,'11 owned equipment items listed');
 // First equipment is the sword. Equip from the bag to current Lorn.
 hit(root,'BagEquipToHero');ok(view.equipmentSlotPicker==='weapon','bag opens equip picker');
 hit(root,'EquipmentChoice_0');
 const lorn=acc.snapshot().roster.heroes.find(h=>h.build.heroId==='lorn');
 ok(lorn.build.equipment.length===1,'bag equip commits to global Lorn');
 ok(acc.equipmentItems()[0].equippedHeroId===lorn.instanceId,'item ownership set');
 ok(view.equipmentSlotPicker===null,'modal closes after success');
 hit(root,'BagUnequip');
 ok(!acc.equipmentItems()[0].equippedHeroId,'bag unequip clears ownership');
 // Change to hero page; tapping equip slot should open selector and equip sword.
 view.showTab('heroes');hit(root,'HeroEquipChange_0');
 ok(view.equipmentSlotPicker==='weapon','hero equipment slot is interactive');
 hit(root,'EquipmentChoice_0');
 ok(acc.equipmentItems()[0].equippedHeroId===lorn.instanceId,'equip from hero slot persists');
 const before=acc.snapshot().roster.heroes.find(h=>h.instanceId===lorn.instanceId);
 ok(before.allowedSkillIds.length===4,'hero has 4 allowed ID-indexed skills');
 hit(root,'HeroSkillChange_0');
 ok(view.skillSlotPicker===0,'skill slot picker opens');
 ok(!!find(root,'SkillPick_2'),'third allowed skill selectable');
 hit(root,'SkillPick_2');
 ok(acc.snapshot().roster.heroes.find(h=>h.instanceId===lorn.instanceId).equippedSkillIds[0]==='rh.lorn.road_sunder',
  'skill choice replaces first skill ID');
 ok(view.skillSlotPicker===null,'skill modal closes after use');
 hit(root,'HeroSkillChange_1');hit(root,'SkillPickerUnequip');
 ok(acc.snapshot().roster.heroes.find(h=>h.instanceId===lorn.instanceId).equippedSkillIds.length===1,
  'skill can be unequipped from its slot');
 // Inventory category back to consumables retains old potion behavior.
 view.showTab('bag');hit(root,'InventoryConsumables');
 ok(!!find(root,'PotionItemSprite'),'consumables tab still functional');
 hit(root,'PotionUseFromInventory');hit(root,'PotionConfirm');
 ok(acc.quantity()===99,'potion use unchanged by equipment UI');
 ok(acc.snapshot().roster.heroes.find(h=>h.instanceId===lorn.instanceId).build.level===2,'XP level increments');
 view.destroy();launcher.heroRosterPanel=null;
 await launcher.openHeroRosterPanel('bag');
 ok(acc.equipmentItems().length===11,'reopening bag never grants more equipment');
 ok(acc.equipmentItems()[0].equippedHeroId===lorn.instanceId,'equipped sword state persists after view reset');
 ok(acc.snapshot().roster.heroes.find(h=>h.instanceId===lorn.instanceId).equippedSkillIds[0]==='rh.lorn.road_sunder',
  'skill state persists after view reset');
 // New equipment grants of the same template appear as different entities on page two.
 acc.grantEquipmentForTest('rh.eq.test.sword.002','rh.equipment.sword_1h');
 acc.grantEquipmentForTest('rh.eq.test.sword.003','rh.equipment.sword_1h');
 acc.grantEquipmentForTest('rh.eq.test.sword.004','rh.equipment.sword_1h');
 hit(launcher.heroRosterPanel.root,'InventoryEquipmentTab');
 ok(!!find(launcher.heroRosterPanel.root,'EquipmentBagNext'),'equipment page navigation appears above 12 instances');
 hit(launcher.heroRosterPanel.root,'EquipmentBagNext');
 ok(!!find(launcher.heroRosterPanel.root,'BagEquipmentItem_0'),'second equipment inventory page shows extra swords');

 launcher.onDestroy();console.log('M32_EQUIPMENT_UI_OK '+count);
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
