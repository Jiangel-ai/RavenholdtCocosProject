/** Regression for Cocos Creator stale EquipmentCatalogRH chunk reported in
 * HeroRosterViewRH.renderEquipmentBag (TypeError: ... is not a function).
 * This test runs the actual generated Cocos UI with its normal runtime stub,
 * then deliberately removes the export that an old cached catalog lacks. */
const assert=require('assert');
const path=require('path');
const Module=require('module');
const root=path.join(__dirname,'.build-view-run');
const ccPath=path.join(root,'tests/cc-runtime-stub.js');
const originalLoad=Module._load;
Module._load=function(name,parent,isMain){return originalLoad.call(this,name==='cc'?ccPath:name,parent,isMain)};
const cc=require(ccPath);
const catalog=require(path.join(root,'assets/scripts/HeroState/EquipmentCatalogRH.js'));
const {HeroRosterViewRH}=require(path.join(root,'assets/scripts/HeroState/HeroRosterViewRH.js'));
function find(n,name){if(n.name===name)return n;for(const c of n.children){const found=find(c,name);if(found)return found;}return null;}
function click(n,name){const target=find(n,name);assert(target,'missing '+name);assert(target.emit(cc.Button.EventType.CLICK),'button disabled '+name);}
let passed=0;
function check(condition,description){assert(condition,description);passed++;}
const gear={instanceId:'rh.eq.demo.sword.001',templateId:'rh.equipment.sword_1h',level:1,enhancementLevel:0,quality:'legendary',equippedHeroId:null};
cc.director.__setScene(new cc.Node('Scene'));
const view=new HeroRosterViewRH(cc.director.getScene(),()=>{}, {initialTab:'bag',equipmentItems:()=>[gear],potionQuantity:()=>100});
const ui=view.root;
click(ui,'InventoryEquipmentTab');
check(!!find(ui,'EquipmentDetailPage'),'fresh catalog: equipment tab renders detail');
check(find(ui,'EquipmentDetailStats').getComponent(cc.Label).string.includes('攻击 +5'),'fresh catalog: sword stats correct');
check(!!find(ui,'EquipmentEnhancePreview'),'fresh catalog: enhancement preview exists');
check(!find(ui,'EquipmentVersionErrorTitle'),'fresh catalog: no version mismatch banner');
// A loaded M3-2 catalog lacks this M3-3 export. Earlier code crashed at line 280.
const qualityFn=catalog.equipmentQualityRH;
catalog.equipmentQualityRH=undefined;
view.showTab('bag');
check(!!find(ui,'EquipmentVersionErrorTitle'),'stale catalog: readable mismatch message instead of TypeError');
check(find(ui,'EquipmentVersionErrorText').getComponent(cc.Label).string.includes('temp / library'),'stale catalog: cache-recovery instructions');
click(ui,'EquipmentVersionErrorBack');
check(!!find(ui,'PotionItemFrame'),'stale catalog: player can safely return to consumables');
catalog.equipmentQualityRH=qualityFn;
click(ui,'InventoryEquipmentTab');
check(!!find(ui,'EquipmentDetailPage'),'reimport: equipment tab works again');
// A different partial merge: exported helper exists, but its preview function is missing.
const previewFn=catalog.equipmentNextEnhancementPreviewRH;
catalog.equipmentNextEnhancementPreviewRH=undefined;
view.showTab('bag');
check(!!find(ui,'EquipmentVersionErrorTitle'),'partial patch: preview API mismatch handled');
catalog.equipmentNextEnhancementPreviewRH=previewFn;
view.destroy();
console.log('M34_EQUIPMENT_RUNTIME_REGRESSION_OK '+passed);
