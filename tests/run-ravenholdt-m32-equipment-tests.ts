declare function require(name:string):any;
const fs=require('fs');
import {HeroDevelopmentAccountRH} from '../assets/scripts/HeroState/HeroDevelopmentAccountRH';
import {equipmentTemplateRH,equipmentGrowthLineRH,equipmentStatsRH,DEMO_EQUIPMENT_GRANTS_RH} from '../assets/scripts/HeroState/EquipmentCatalogRH';
import {resolveHeroBuildRH} from '../assets/scripts/Battle/Engine/V11/HeroGrowthResolver';
import {GlobalHeroRosterRH} from '../assets/scripts/HeroState/GlobalHeroStateRH';
import {prepareGlobalBattleRH} from '../assets/scripts/HeroState/HeroBattleBridgeRH';
import {AuthoritativeBattleV11} from '../assets/scripts/Battle/Engine/V11/AuthoritativeBattle';
import type {HeroGrowthPackRH} from '../assets/scripts/Battle/Engine/V11/HeroGrowthResolver';
import type {BattleContentPackV11} from '../assets/scripts/Battle/Engine/V11/Contracts';
let tests=0;
const ok=(v:unknown,m:string)=>{if(!v)throw Error('M32_TEST_FAIL: '+m);tests++};
const throws=(f:()=>unknown,m:string)=>{let failed=false;try{f()}catch(_){failed=true;}ok(failed,m)};
const storeMap=new Map<string,string>();
const storage={read:(k:string)=>storeMap.get(k)||null,write:(k:string,v:string)=>{storeMap.set(k,v)}};
const growth=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/hero-growth-v1.3.json','utf8')) as HeroGrowthPackRH;
const pack=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m23-development-battle.json','utf8')) as BattleContentPackV11;
const account=new HeroDevelopmentAccountRH(storage);
account.seedDemo(growth,pack);
const initial=account.snapshot();
ok(initial.equipment?.length===11,'11 individually owned equipment instances');
ok(initial.equipmentSeeded===true,'seeding is one-time');
ok(new Set(initial.equipment?.map(x=>x.instanceId)).size===11,'all instance IDs unique');
ok(initial.equipment?.every(x=>x.level===1 && x.enhancementLevel===0 && x.equippedHeroId===null),'initial level1 +0 and not equipped');
const counts=Object.fromEntries(DEMO_EQUIPMENT_GRANTS_RH.map(x=>[x.templateId,initial.equipment?.filter(e=>e.templateId===x.templateId).length]));
ok(counts['rh.equipment.sword_1h']===1 && counts['rh.equipment.round_shield']===1 && counts['rh.equipment.bow_2h']===1,'weapon grants exact');
ok(counts['rh.equipment.heavy_armor']===1 && counts['rh.equipment.chain_armor']===1 && counts['rh.equipment.robe']===2 && counts['rh.equipment.earring']===4,'armor, robes and earrings exact');
account.seedDemo(growth,pack);
ok(account.equipmentItems().length===11,'repeat seed does not regrant');
const find=(id:string)=>account.snapshot().roster.heroes.find(h=>h.build.heroId===id)!.instanceId;
const lorn=find('lorn'),kai=find('kai'),veil=find('veil'),elia=find('elia');
const inv=(needle:string)=>account.equipmentItems().find(x=>x.instanceId.includes(needle))!.instanceId;
const sword=inv('sword'),shield=inv('shield'),bow=inv('bow'),heavy=inv('heavy'),chain=inv('chain');
const robes=account.equipmentItems().filter(x=>x.templateId==='rh.equipment.robe').map(x=>x.instanceId);
const earrings=account.equipmentItems().filter(x=>x.templateId==='rh.equipment.earring').map(x=>x.instanceId);
const originalAtk=resolveHeroBuildRH(growth,account.snapshot().roster.heroes.find(h=>h.instanceId===lorn)!.build).finalStats[1];
account.equipEquipment(sword,lorn);
account.equipEquipment(shield,lorn);
account.equipEquipment(heavy,lorn);
account.equipEquipment(earrings[0],lorn);
let equipped=account.snapshot().roster.heroes.find(h=>h.instanceId===lorn)!.build;
ok(equipped.equipment?.length===4,'Lorn wears four different equipment slots');
ok(resolveHeroBuildRH(growth,equipped).finalStats[1]===originalAtk+5,'sword +5 ATK on hero build');
ok(resolveHeroBuildRH(growth,equipped).finalStats[2]===11,'shield +4 PDEF on hero build');
ok(equipmentTemplateRH('rh.equipment.heavy_armor').approvedStats===false,'heavy armor stats pending approval');
throws(()=>account.equipEquipment(sword,kai),'cannot steal equipped sword from another hero');
throws(()=>account.equipEquipment(bow,lorn),'cannot equip bow on warrior');
const intact=JSON.stringify(account.snapshot());
throws(()=>account.equipEquipment(robes[0],lorn),'robe incompatible with warrior');
ok(intact===JSON.stringify(account.snapshot()),'invalid equip leaves account unchanged');
account.equipEquipment(bow,kai);
account.equipEquipment(chain,kai);
account.equipEquipment(earrings[1],kai);
account.equipEquipment(robes[0],veil);
account.equipEquipment(robes[1],elia);
account.equipEquipment(earrings[2],veil);
account.equipEquipment(earrings[3],elia);
ok(account.equipmentItems().filter(x=>x.equippedHeroId!==null).length===11,'all 11 items can be allocated across four heroes');
const beforeEnhance=resolveHeroBuildRH(growth,account.snapshot().roster.heroes.find(h=>h.instanceId===lorn)!.build).finalStats[1];
account.enhanceEquipmentForTest(sword);
ok(account.equipmentItems().find(x=>x.instanceId===sword)?.enhancementLevel===1,'enhancement level stored per item');
ok(resolveHeroBuildRH(growth,account.snapshot().roster.heroes.find(h=>h.instanceId===lorn)!.build).finalStats[1]===beforeEnhance+1,'equipped enhancement recalculates hero stat');
ok(account.equipmentItems().find(x=>x.instanceId===bow)?.enhancementLevel===0,'enhancing one item does not enhance another');
throws(()=>account.enhanceEquipmentForTest(heavy),'unapproved armor progression blocked');
const afterEnhanceSnapshot=JSON.stringify(account.snapshot());
account.unequipEquipment(sword);
ok(account.equipmentItems().find(x=>x.instanceId===sword)?.equippedHeroId===null,'unequip returns item to backpack');
ok(account.snapshot().roster.heroes.find(h=>h.instanceId===lorn)?.build.equipment?.length===3,'unequip removes combat line');
account.equipEquipment(sword,elia); // other owner, same role allowed; may coexist with robe and earring
ok(account.snapshot().roster.heroes.find(h=>h.instanceId===elia)?.build.equipment?.length===3,'unequipped weapon can be equipped on other eligible hero');
const beforeSkill=account.snapshot().roster.heroes.find(h=>h.instanceId===kai)!;
ok(beforeSkill.allowedSkillIds?.includes('rh.kai.barrage') && !beforeSkill.allowedSkillIds.includes('rh.lorn.guard'),'explicit hero skill ID whitelist');
account.setHeroSkills(kai,['rh.kai.shot','rh.kai.block_arrow']);
ok(JSON.stringify(account.snapshot().roster.heroes.find(h=>h.instanceId===kai)!.equippedSkillIds)===JSON.stringify(['rh.kai.shot','rh.kai.block_arrow']),'replace two skill IDs via loadout');
throws(()=>account.setHeroSkills(kai,['rh.lorn.guard']),'other hero skill ID rejected');
throws(()=>account.setHeroSkills(kai,['rh.basic.kai']),'basic attack is not in the equipped-slot whitelist');
throws(()=>account.setHeroSkills(kai,['rh.kai.shot','rh.kai.shot']),'duplicate skill rejected');
throws(()=>account.setHeroSkills(kai,['rh.kai.shot','rh.kai.block_arrow','rh.kai.barrage']),'third slot locked');
const restored=new HeroDevelopmentAccountRH(storage);
ok(restored.equipmentItems().length===11 && restored.equipmentItems().find(e=>e.instanceId===sword)?.equippedHeroId===elia,'equipment persists after restart');
ok(restored.snapshot().roster.heroes.find(h=>h.instanceId===kai)?.equippedSkillIds[0]==='rh.kai.shot','skills persist after restart');
restored.seedDemo(growth,pack);ok(restored.equipmentItems().length===11,'restart no regrant');
// Battle copy and lock: the battle always sees a staged clone of committed global state.
const beforeBattle=restored.snapshot();
const copy=JSON.parse(JSON.stringify(beforeBattle.roster.heroes.find(h=>h.instanceId===elia)!.build));
copy.equipment[0].stats[1]=999;
ok(JSON.stringify(copy)!==JSON.stringify(restored.snapshot().roster.heroes.find(h=>h.instanceId===elia)!.build),'combat stat copy detached from global state');
const rosterStorage=restored.rosterStorage();
rosterStorage.transaction(r=>r.beginBattle({battleId:'m32-test-battle',scenarioId:'rh-m32-scenario',mode:'story',nowMs:100,participants:[{unitId:'rh-elia',heroInstanceId:elia}]}));
throws(()=>restored.equipEquipment(robes[0],elia),'battle lock rejects equipment mutation');
throws(()=>restored.setHeroSkills(veil,['rh.veil.rust_weapon']),'battle lock rejects skill mutation');
throws(()=>restored.enhanceEquipmentForTest(bow),'battle lock rejects enhancement');
rosterStorage.transaction(r=>r.abortBattle('m32-test-battle'));
// Legacy M3 saves with seeded:true and no gear list receive the 11 items once without regenerating heroes or potions.
const migrationMap=new Map<string,string>();
const migrationStorage={read:(k:string)=>migrationMap.get(k)||null,write:(k:string,v:string)=>{migrationMap.set(k,v)}};
migrationMap.set('ravenholdt.dev.heroAccount.v1',JSON.stringify({version:1,seeded:true,roster:initial.roster,inventory:initial.inventory}));
const migration=new HeroDevelopmentAccountRH(migrationStorage);
migration.seedDemo(growth,pack);
ok(migration.equipmentItems().length===11 && migration.quantity()===100,'existing account migrated without losing items');
migration.seedDemo(growth,pack);ok(migration.equipmentItems().length===11,'migration seeding is idempotent');
for(let i=2;i<=4;i++)migration.grantEquipmentForTest('rh.eq.test.sword.00'+i,'rh.equipment.sword_1h');
ok(migration.equipmentItems().filter(x=>x.templateId==='rh.equipment.sword_1h').length===4,
 'four independent sword entities can share one template');
ok(new Set(migration.equipmentItems().map(x=>x.instanceId)).size===14,'no merging of same-template equipment');
throws(()=>migration.grantEquipmentForTest('rh.eq.test.sword.002','rh.equipment.sword_1h'),
 'reusing an owned equipment instance ID is forbidden');
ok(equipmentStatsRH({instanceId:'test',templateId:'rh.equipment.bow_2h',level:1,enhancementLevel:16,equippedHeroId:null})[1]===25,'two-hand +16 endpoint correct');
ok(equipmentStatsRH({instanceId:'test',templateId:'rh.equipment.sword_1h',level:1,enhancementLevel:16,equippedHeroId:null})[1]===21,'one-hand +16 endpoint correct');
ok(equipmentStatsRH({instanceId:'test',templateId:'rh.equipment.round_shield',level:1,enhancementLevel:16,equippedHeroId:null})[2]===20,'shield +16 endpoint correct');
// Tampered equipment ownership must not allow combat stats to diverge from inventory.
const tampered=JSON.parse(JSON.stringify(restored.snapshot()));
tampered.equipment[0].enhancementLevel=17;
const tamperMap=new Map<string,string>();tamperMap.set('ravenholdt.dev.heroAccount.v1',JSON.stringify(tampered));
throws(()=>new HeroDevelopmentAccountRH({read:k=>tamperMap.get(k)||null,write:(_k,_v)=>{}}).snapshot(),'tampered item enhancement rejected if hero stat not synchronized');
// Committed inventory-derived stats and slot IDs must be available to the actual tactical runtime.
const liveRoster=new GlobalHeroRosterRH(restored.snapshot().roster);
const prepared=prepareGlobalBattleRH(liveRoster,pack,growth,{
 battleId:'m32-authority-battle',scenarioId:'scenario.v11-lab',mode:'story',nowMs:200,
 participants:[{unitId:'rh.lorn.1',heroInstanceId:lorn},{unitId:'rh.veil.1',heroInstanceId:veil}],
});
const lornUnit=prepared.assembled.pack.units.find(u=>u.id==='rh.lorn:instance:rh.lorn.1')!;
ok(lornUnit.stats.def===11,'equipped small shield bonus enters authoritative battle PDEF');
ok(lornUnit.skillIds.includes('rh.lorn.guard') && lornUnit.equippedSkillIds?.length===2,
    'allowed skills and chosen loadout propagated to battle');
ok(prepared.assembled.sourcesByInstance['rh.lorn.1'].some(s=>s.sourceId.includes(shield)),
    'combat source ledger retains actual owned equipment instance ID');
const engine=new AuthoritativeBattleV11(prepared.assembled.pack,'scenario.v11-lab');
ok(engine.getUnit('rh.lorn.1')?.hp===lornUnit.stats.maxHp,'tactical runtime instantiates inventory-derived unit');
// All equipped slots remain independent and cannot duplicate an item instance.
const invalid=JSON.parse(JSON.stringify(restored.snapshot()));
invalid.roster.heroes.find((h:any)=>h.instanceId===elia).build.equipment.push(
 invalid.roster.heroes.find((h:any)=>h.instanceId===elia).build.equipment[0]);
const badMap=new Map<string,string>([['ravenholdt.dev.heroAccount.v1',JSON.stringify(invalid)]]);
throws(()=>new HeroDevelopmentAccountRH({read:k=>badMap.get(k)||null,write:(_k,_v)=>{}}).snapshot(),
 'tampered duplicate equipped slot must fail');
console.log('M32_EQUIPMENT_TEST_OK '+tests);
