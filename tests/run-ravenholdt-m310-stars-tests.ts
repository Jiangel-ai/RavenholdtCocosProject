declare function require(name:string):any;
const fs=require('fs');
import {HeroDevelopmentAccountRH,HERO_STAR_FRAGMENT_ID_RH,HERO_STAR_FRAGMENT_START_RH,
    requiredHeroStarFragmentsRH} from '../assets/scripts/HeroState/HeroDevelopmentAccountRH';
import {resolveBareGrowthRH,resolveHeroBuildRH} from '../assets/scripts/Battle/Engine/V11/HeroGrowthResolver';
import type {HeroGrowthPackRH} from '../assets/scripts/Battle/Engine/V11/HeroGrowthResolver';
import {parseBattleContentPackV11} from '../assets/scripts/Battle/Engine/V11/ContentValidator';
import {prepareGlobalBattleRH} from '../assets/scripts/HeroState/HeroBattleBridgeRH';
let checks=0;const ok=(v:unknown,m:string)=>{if(!v)throw Error('M310:'+m);checks++};
const fail=(fn:()=>unknown,m:string)=>{let failed=false;try{fn()}catch(_){failed=true}ok(failed,m)};
const read=(name:string)=>JSON.parse(fs.readFileSync('assets/resources/ravenholdt/'+name+'.json','utf8'));
const growth=read('hero-growth-v1.3') as HeroGrowthPackRH;
const pack=parseBattleContentPackV11(read('m34-training-battle'));
const map=new Map<string,string>();let failWrite=false;
const storage={read:(k:string)=>map.get(k)||null,write:(k:string,v:string)=>{
    if(failWrite)throw Error('SIMULATED_STORAGE_FAILURE');map.set(k,v);
}};
const account=new HeroDevelopmentAccountRH(storage);
account.seedDemo(growth,pack);
const initial=account.snapshot();
const lorn=initial.roster.heroes.find(h=>h.build.heroId==='lorn')!;
const kai=initial.roster.heroes.find(h=>h.build.heroId==='kai')!;
ok(account.quantity(HERO_STAR_FRAGMENT_ID_RH)===180,'first entry grants 180 fragments');
ok(initial.starFragmentSeeded===true,'fragment grant marker persisted');
account.seedDemo(growth,pack);
ok(account.quantity(HERO_STAR_FRAGMENT_ID_RH)===180,'reentry does not duplicate grant');
for(const [star,initialStats,lv65] of [
 [1,[16,6,5,5],[54,52,49,43]],[2,[16,6,7,5],[54,52,51,45]],
 [3,[17,7,7,5],[55,53,53,45]],[4,[17,8,8,5],[57,54,54,45]],
 [5,[18,8,9,5],[58,56,55,47]],[6,[19,9,9,5],[61,59,57,49]]
] as const){
 ok(JSON.stringify(resolveBareGrowthRH(growth,'lorn',star,1))===JSON.stringify(initialStats),`Lorn ${star} star level1 exact`);
 ok(JSON.stringify(resolveBareGrowthRH(growth,'lorn',star,65))===JSON.stringify(lv65),`Lorn ${star} star level65 exact`);
}
ok(requiredHeroStarFragmentsRH('lorn',3)===60&&requiredHeroStarFragmentsRH('lorn',4)===120&&requiredHeroStarFragmentsRH('lorn',5)===180,'approved costs');
ok(requiredHeroStarFragmentsRH('kai',3)===null&&requiredHeroStarFragmentsRH('lorn',2)===null,'unapproved costs unavailable');
fail(()=>account.upgradeHeroStarForTest(kai.instanceId),'Kai cannot use Lorn-only fragments');
account.equipEquipment('rh.eq.demo.sword.001',lorn.instanceId);
const equipped=account.snapshot().roster.heroes.find(h=>h.instanceId===lorn.instanceId)!;
const attackBefore=resolveHeroBuildRH(growth,equipped.build).finalStats[1];
const one=account.upgradeHeroStarForTest(lorn.instanceId);
ok(one.oldStar===3&&one.newStar===4&&one.consumed===60&&one.remaining===120,'3 to 4 costs 60');
let after=account.snapshot().roster.heroes.find(h=>h.instanceId===lorn.instanceId)!;
ok(after.build.star===4&&after.build.level===1&&after.experience===0,'star increase preserves level/XP');
ok(resolveHeroBuildRH(growth,after.build).finalStats[1]===attackBefore+1,'4-star attack rises one with equipment unchanged');
ok(JSON.stringify(after.build.equipment)===JSON.stringify(equipped.build.equipment),'equipped items preserved');
const two=account.upgradeHeroStarForTest(lorn.instanceId);
ok(two.oldStar===4&&two.newStar===5&&two.consumed===120&&two.remaining===0,'4 to 5 costs 120');
after=account.snapshot().roster.heroes.find(h=>h.instanceId===lorn.instanceId)!;
ok(after.build.star===5&&after.build.level===1,'5-star profile active');
const snapshot=JSON.stringify(account.snapshot());
fail(()=>account.upgradeHeroStarForTest(lorn.instanceId),'cannot upgrade to 6 with zero fragments');
ok(JSON.stringify(account.snapshot())===snapshot,'insufficient fragments is atomic');
// A promoted hero enters the actual battle assembly with the new star build.
const deployed=pack.scenarios[0].units.filter(u=>u.teamId==='blue');
const entry={battleId:'m310.promoted',scenarioId:pack.scenarios[0].id,mode:'story' as const,nowMs:12345,
    participants:deployed.map(u=>({heroInstanceId:u.instanceId,unitId:u.instanceId}))};
const {lease,assembled}=account.rosterStorage().transaction(r=>prepareGlobalBattleRH(r,pack,growth,entry));
const lornCopy=lease.participants.find(p=>p.heroInstanceId===lorn.instanceId)!;
ok(lornCopy.build.star===5,'battle lease copies promoted 5-star build');
const runtime=assembled.pack.units.find(u=>u.id.includes('rh.lorn:instance:'))!;
ok(runtime.stats.atk===resolveHeroBuildRH(growth,after.build).finalStats[1],
    'battle unit uses 5-star attack plus equipped weapon');
account.rosterStorage().transaction(r=>r.abortBattle('m310.promoted'));
// An account with another legitimate 180 shards can reach 6-star; no 7-star.
const extraMap=new Map<string,string>();const extra=JSON.parse(JSON.stringify(account.snapshot()));
extra.inventory[HERO_STAR_FRAGMENT_ID_RH]=180;
extraMap.set('ravenholdt.dev.heroAccount.v1',JSON.stringify(extra));
const sixAccount=new HeroDevelopmentAccountRH({read:k=>extraMap.get(k)||null,write:(k,v)=>{extraMap.set(k,v)}});
const six=sixAccount.upgradeHeroStarForTest(lorn.instanceId);
ok(six.newStar===6&&six.consumed===180&&six.remaining===0,'5 to 6 costs 180');
ok(JSON.stringify(resolveBareGrowthRH(growth,'lorn',six.newStar,1))===JSON.stringify([19,9,9,5]),
    '6-star level1 stats exactly match approved table');
fail(()=>sixAccount.upgradeHeroStarForTest(lorn.instanceId),'6-star max rejects 7-star');
const reload=new HeroDevelopmentAccountRH(storage);
reload.seedDemo(growth,pack);
ok(reload.quantity(HERO_STAR_FRAGMENT_ID_RH)===0&&reload.snapshot().roster.heroes.find(h=>h.instanceId===lorn.instanceId)?.build.star===5,'reopen retains consumed shards and star');
const migratedMap=new Map<string,string>();
const legacy=JSON.parse(JSON.stringify(initial));delete legacy.starFragmentSeeded;
legacy.inventory[HERO_STAR_FRAGMENT_ID_RH]=15;
migratedMap.set('ravenholdt.dev.heroAccount.v1',JSON.stringify(legacy));
const migrated=new HeroDevelopmentAccountRH({read:k=>migratedMap.get(k)||null,write:(k,v)=>{migratedMap.set(k,v)}});
migrated.seedDemo(growth,pack);
ok(migrated.quantity(HERO_STAR_FRAGMENT_ID_RH)===195,'old account migrates without wiping existing fragments');
migrated.seedDemo(growth,pack);
ok(migrated.quantity(HERO_STAR_FRAGMENT_ID_RH)===195,'migration once only');
const battleAccount=new HeroDevelopmentAccountRH({read:k=>migratedMap.get(k)||null,write:(k,v)=>{migratedMap.set(k,v)}});
const id=battleAccount.snapshot().roster.heroes.find(h=>h.build.heroId==='lorn')!.instanceId;
battleAccount.rosterStorage().transaction(r=>r.beginBattle({battleId:'m310.lock',scenarioId:'m310.test',mode:'story',nowMs:1,participants:[{unitId:'lorn',heroInstanceId:id}]}));
fail(()=>battleAccount.upgradeHeroStarForTest(id),'active battle locks star-up');
battleAccount.rosterStorage().transaction(r=>r.abortBattle('m310.lock'));
// Simulated storage failure must leave the whole account document unchanged.
const writeMap=new Map<string,string>();
const rollbackStorage={read:(k:string)=>writeMap.get(k)||null,write:(k:string,v:string)=>{if(failWrite)throw Error('DISK_FAILURE');writeMap.set(k,v)}};
const rollback=new HeroDevelopmentAccountRH(rollbackStorage);rollback.seedDemo(growth,pack);
const beforeWrite=JSON.stringify(rollback.snapshot());failWrite=true;
fail(()=>rollback.upgradeHeroStarForTest(rollback.snapshot().roster.heroes.find(h=>h.build.heroId==='lorn')!.instanceId),'write failure propagated');
failWrite=false;ok(JSON.stringify(rollback.snapshot())===beforeWrite,'write failure cannot consume currency or stars');
// Keep special skills unchanged: only basic attacks and basic-range counterattacks follow new class ranges.
for(const file of ['m1-development-battle','m22-development-battle','m23-development-battle','m34-training-battle']){
 const data=read(file);
 for(const [id,min,max] of [['rh.basic.kai',2,3],['rh.basic.veil',1,2],['rh.basic.elia',1,2]] as const){
  const skill=data.skills.find((s:any)=>s.id===id);
  ok(skill?.targeting?.minRange===min&&skill?.targeting?.maxRange===max,`${file} ${id} range`);
 }
 for(const [id,min,max] of [['rh.react.counter.kai',2,3],['rh.react.counter.veil',1,2],['rh.react.counter.elia',1,2]] as const){
  const reaction=data.reactions.find((r:any)=>r.id===id);
  if(reaction)ok(reaction.trigger.range.min===min&&reaction.trigger.range.max===max,`${file} ${id} counter range`);
 }
}
ok(read('m34-training-battle').skills.find((s:any)=>s.id==='rh.kai.shot').targeting.minRange===1,
    'authored active skill ranges remain independent');
console.log('M310_STAR_GROWTH_RANGE_OK '+checks+' assertions');
