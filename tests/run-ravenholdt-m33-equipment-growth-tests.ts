declare function require(name:string):any;
const fs=require('fs');
import {equipmentMaskGain16RH,equipmentStatStep16RH,resolveEquipmentGrowth16RH,armorPendingTotals16RH,
  validateArmorSplitCandidate16RH,RH_ONE_HAND_GROWTH16,RH_TWO_HAND_GROWTH16,RH_SHIELD_GROWTH16} from '../assets/scripts/HeroState/EquipmentGrowth16RH';
import {EQUIPMENT_ENHANCEMENT_CAP_RH,equipmentEnhancementCapRH,equipmentQualityRH,
  equipmentAllowsHeroRH,equipmentTemplateRH,equipmentStatsRH,equipmentNextEnhancementPreviewRH} from '../assets/scripts/HeroState/EquipmentCatalogRH';
import type {OwnedEquipmentRH} from '../assets/scripts/HeroState/EquipmentCatalogRH';
import {HeroDevelopmentAccountRH} from '../assets/scripts/HeroState/HeroDevelopmentAccountRH';
import type {HeroGrowthPackRH} from '../assets/scripts/Battle/Engine/V11/HeroGrowthResolver';
import type {BattleContentPackV11} from '../assets/scripts/Battle/Engine/V11/Contracts';
let checks=0;
const ok=(v:unknown,description:string)=>{if(!v)throw Error('M33_SINGLEBIT_FAIL:'+description);checks++};
const throws=(fn:()=>unknown,description:string)=>{let failed=false;try{fn()}catch(_){failed=true;}ok(failed,description)};
const item=(templateId:string,n:number,quality:'common'|'uncommon'|'rare'|'legendary'='legendary'):OwnedEquipmentRH=>({
 instanceId:'test',templateId,level:1,enhancementLevel:n,quality,equippedHeroId:null});
const sword='rh.equipment.sword_1h',bow='rh.equipment.bow_2h',shield='rh.equipment.round_shield';
for(let n=0;n<=16;n++){
 ok(equipmentStatsRH(item(sword,n))[1]===5+n,'sword +'+n);
 ok(equipmentStatsRH(item(bow,n))[1]===9+n,'bow +'+n);
 ok(equipmentStatsRH(item(shield,n))[2]===4+n,'shield +'+n);
 const total=armorPendingTotals16RH(n);
 ok(total.hp===6+n&&total.defenseTotal===6+Math.floor(3*n/2),'pending armor totals +'+n);
 for(let i=0;i<3;i++){
  const masks=[RH_ONE_HAND_GROWTH16,RH_TWO_HAND_GROWTH16,RH_SHIELD_GROWTH16][i];
  if(n>0)ok(equipmentStatStep16RH(masks,n).every(v=>v===0||v===1),'per-step single stat <=1');
 }
 const next=equipmentNextEnhancementPreviewRH(item(bow,n));
 if(n<16)ok(next!==null && next.delta[1]===1,'bow incremental preview +1');
 else ok(next===null,'cap preview hidden');
}
ok(RH_ONE_HAND_GROWTH16.atk===0xffff&&RH_TWO_HAND_GROWTH16.atk===0xffff,'single bitplane for each weapon');
ok(equipmentTemplateRH(sword).growthMask16?.atk===0xffff&&equipmentTemplateRH(bow).growthMask16?.atk===0xffff,'template owns mask');
ok(equipmentTemplateRH(shield).baseStats?.[2]===4,'template owns base stats');
ok(JSON.stringify(resolveEquipmentGrowth16RH([0,9,0,0],RH_TWO_HAND_GROWTH16,16))==='[0,25,0,0]','bow+16=25');
for(const [quality,cap] of [['common',4],['uncommon',8],['rare',12],['legendary',16]] as const){
 ok(EQUIPMENT_ENHANCEMENT_CAP_RH[quality]===cap&&equipmentEnhancementCapRH(item(sword,0,quality))===cap,quality+' cap');
 throws(()=>equipmentStatsRH(item(sword,cap+1,quality)),quality+' overcap');
 if(quality!=='legendary')throws(()=>equipmentStatsRH(item(sword,0,quality)),'nonlegendary stats unapproved');
}
throws(()=>resolveEquipmentGrowth16RH([0,9,0,0],{hp:0,atk:[0xffff,0x2492] as any,pdef:0,mdef:0},3),'reject multi masks for one stat');
throws(()=>equipmentMaskGain16RH(0x10000,3),'reject 17 bit mask');
throws(()=>equipmentStatsRH(item(bow,17)),'reject old +17');
validateArmorSplitCandidate16RH([6,0,4,2],{hp:0xffff,atk:0,pdef:0xffff,mdef:0x5555});
throws(()=>validateArmorSplitCandidate16RH([6,0,4,2],{hp:0xffff,atk:0,pdef:0xffff,mdef:0xffff}),'reject unapproved armor total');
ok(equipmentAllowsHeroRH(equipmentTemplateRH(bow),'kai'),'ranger bow permitted');
ok(!equipmentAllowsHeroRH(equipmentTemplateRH(bow),'lorn'),'warrior bow rejected');
ok(equipmentQualityRH({instanceId:'old',templateId:bow,level:1,enhancementLevel:0,equippedHeroId:null})==='legendary','old demo defaults legendary');
const growth=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/hero-growth-v1.3.json','utf8')) as HeroGrowthPackRH;
const pack=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m23-development-battle.json','utf8')) as BattleContentPackV11;
const map=new Map<string,string>();
const account=new HeroDevelopmentAccountRH({read:(key:string)=>map.get(key)||null,write:(key:string,value:string)=>{map.set(key,value)}});
account.seedDemo(growth,pack);
const id=account.equipmentItems().find(e=>e.templateId===bow)!.instanceId;
const hero=account.snapshot().roster.heroes.find(h=>h.build.heroId==='kai')!.instanceId;
account.equipEquipment(id,hero);
for(let n=1;n<=16;n++){
 account.enhanceEquipmentForTest(id);
 ok(account.equipmentItems().find(e=>e.instanceId===id)?.enhancementLevel===n,'independent instance +'+n);
 const line=account.snapshot().roster.heroes.find(h=>h.instanceId===hero)!.build.equipment!.find(e=>e.id===id)!;
 ok(line.stats[1]===9+n,'battle build atk +'+n);
}
throws(()=>account.enhanceEquipmentForTest(id),'cannot exceed +16');
const reloaded=new HeroDevelopmentAccountRH({read:(key:string)=>map.get(key)||null,write:(key:string,val:string)=>{map.set(key,val)}});
ok(reloaded.equipmentItems().find(e=>e.instanceId===id)?.enhancementLevel===16,'reopened +16 persisted');
const changed=JSON.parse(JSON.stringify(reloaded.snapshot()));changed.equipment.find((e:any)=>e.instanceId===id).enhancementLevel=18;
map.set('ravenholdt.dev.heroAccount.v1',JSON.stringify(changed));
throws(()=>reloaded.snapshot(),'old +18 not silently clamped');
console.log('M33_SINGLEBIT_TEST_OK '+checks);
