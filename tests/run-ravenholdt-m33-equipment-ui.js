/** M3-3: Cocos UI headless integration, preview and reinforcement limit. */
const assert=require('assert'),path=require('path'),Module=require('module');
const build=path.join(__dirname,'.build-view-run'),ccPath=path.join(build,'tests/cc-runtime-stub.js');
const original=Module._load;
Module._load=function(name,parent,isMain){return original.call(this,name==='cc'?ccPath:name,parent,isMain)};
const cc=require(ccPath);
const {GameLauncher}=require(path.join(build,'assets/scripts/Entry/GameLauncher.js'));
cc.ResolutionPolicy={FIXED_HEIGHT:1,SHOW_ALL:2};cc.Widget.prototype.updateAlignment=function(){};
cc.view.getFrameSize=()=>({width:1560,height:720});
const find=(node,name)=>{if(node.name===name)return node;for(const child of node.children){const x=find(child,name);if(x)return x}return null};
const hit=(root,name)=>{const el=find(root,name);assert(el,'missing UI '+name);assert(el.emit(cc.Button.EventType.CLICK),'button inactive '+name)};
let count=0;const ok=(test,msg)=>{assert(test,msg);count++};
const flush=async()=>{for(let i=0;i<32;i++)await Promise.resolve()};
(async()=>{
 cc.sys.localStorage.clear();cc.director.__setScene(new cc.Node('Scene'));
 const launcher=new GameLauncher();launcher.sceneRole='fortress';launcher.node=new cc.Node('Root');
 cc.director.getScene().addChild(launcher.node);launcher.onLoad();launcher.start();await flush();
 launcher.inventoryButton.emit('touch-end');await flush();
 const view=launcher.heroRosterPanel,root=view.root,acc=launcher.developmentAccount();
 hit(root,'InventoryEquipmentTab');
 assert(find(root,'BagEquipmentItem_2').emit(cc.Node.EventType.TOUCH_END),'bag item touch selection'); // bow
 const selected=acc.equipmentItems()[2];
 ok(selected.templateId==='rh.equipment.bow_2h','selected the two-handed bow');
 const preview=()=>find(root,'EquipmentEnhancePreview').getComponent(cc.Label).string;
 const current=()=>find(root,'EquipmentDetailStats').getComponent(cc.Label).string;
 ok(preview().includes('攻+1'),'bow next step says attack +1, not +2');
 ok(current().includes('攻击 +9'),'bow initial stat +9');
 hit(root,'EquipmentTestEnhance');
 ok(acc.equipmentItems().find(e=>e.instanceId===selected.instanceId).enhancementLevel===1,'bow +1 committed');
 ok(current().includes('攻击 +10')&&preview().includes('攻+1'),'bow new stat and next delta displayed');
 for(let level=2;level<=16;level++){
  hit(root,'EquipmentTestEnhance');
  const eq=acc.equipmentItems().find(e=>e.instanceId===selected.instanceId);
  ok(eq.enhancementLevel===level,'bow enhanced to '+level);
 }
 ok(current().includes('攻击 +25'),'bow +16 endpoint rendered');
 ok(preview().includes('上限'),'at cap preview informs user');
 const maxButton=find(root,'EquipmentTestEnhance');
 ok(!maxButton.getComponent(cc.Button).interactable,'cannot click enhance at +16');
 // Sword has the same one-bit attack step and a different base stat.
 assert(find(root,'BagEquipmentItem_0').emit(cc.Node.EventType.TOUCH_END),'sword selection');
 ok(current().includes('攻击 +5')&&preview().includes('攻+1'),'sword independent base/next preview');
 ok(acc.equipmentItems()[0].enhancementLevel===0,'bow enhancements do not modify sword instance');
 launcher.onDestroy();console.log('M33_EQUIPMENT_UI_OK '+count);
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
