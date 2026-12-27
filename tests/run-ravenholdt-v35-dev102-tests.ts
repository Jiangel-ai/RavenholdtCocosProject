/** DEV10-2 offline account / loadout acceptance, never a production approval. */
import {HeroDevelopmentAccountRH,DEMO_ACCOUNT_KEY} from '../assets/scripts/HeroState/HeroDevelopmentAccountRH';
import {grantCandidateProfessionSkillsRH,prepareGlobalBattleRH} from '../assets/scripts/HeroState/HeroBattleBridgeRH';
import {AuthoritativeBattleV11} from '../assets/scripts/Battle/Engine/V11/AuthoritativeBattle';
import {ActionSchedulerV11} from '../assets/scripts/Battle/Engine/V11/ActionScheduler';
import {TacticalPlaytestControllerV11} from '../assets/scripts/Battle/Engine/V11/TacticalPlaytestController';
import {DeploymentSessionV11} from '../assets/scripts/Battle/Engine/V11/DeploymentSession';
import {parseBattleContentPackV11} from '../assets/scripts/Battle/Engine/V11/ContentValidator';
import {projectStoryAccountReserves} from '../assets/scripts/Battle/Engine/V11/StoryAccountSnapshot';
import {resolveHeroBuildRH} from '../assets/scripts/Battle/Engine/V11/HeroGrowthResolver';
import type {HeroGrowthPackRH} from '../assets/scripts/Battle/Engine/V11/HeroGrowthResolver';
import type {BattleContentPackV11} from '../assets/scripts/Battle/Engine/V11/Contracts';
declare const require:any;
const fs=require('fs'),assert=require('node:assert/strict');
const read=(p:string)=>JSON.parse(fs.readFileSync(p,'utf8'));
const cp=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const p=parseBattleContentPackV11(read('reference/RH35_DEV9_DOCS/original16.dev9.preview.pack.json'));
const story=parseBattleContentPackV11(read('reference/RH35_DEV101_DOCS/story.dev101.candidate.pack.json'));
const old=parseBattleContentPackV11(read('assets/resources/ravenholdt/m34-training-battle.json'));
const growth=read('assets/resources/ravenholdt/hero-growth-v1.3.json') as HeroGrowthPackRH;
let n=0;const eq=(a:unknown,b:unknown,m:string)=>{assert.deepEqual(a,b,m);n++;};const ok=(v:unknown,m:string)=>{assert.ok(v,m);n++;};const reject=(f:()=>unknown,m:string)=>{assert.throws(f,undefined,m);n++;};
const accountMap=new Map<string,string>();const storage={read:(k:string)=>accountMap.get(k)??null,write:(k:string,v:string)=>{accountMap.set(k,v);}};
const acc=new HeroDevelopmentAccountRH(storage);acc.seedDemo(growth,p);
const base=acc.snapshot();const byHero=(id:string)=>acc.snapshot().roster.heroes.find(h=>h.build.heroId===id)!;
// Emulate an older account missing class grants; retain original innate ownership only.
const legacy=cp(base) as any;
for(const h of legacy.roster.heroes){const t=p.units.find(u=>u.id==='rh.'+h.build.heroId)!;const classIds=p.professionSkillGrants![t.professionId!];h.unlockedSkillIds=h.unlockedSkillIds.filter((s:string)=>!classIds.includes(s));h.allowedSkillIds=[...h.unlockedSkillIds];h.equippedSkillIds=h.equippedSkillIds.filter((s:string)=>h.unlockedSkillIds.includes(s));}
accountMap.set(DEMO_ACCOUNT_KEY,JSON.stringify(legacy));const legacyBefore=acc.snapshot();
const beforeProjection=projectStoryAccountReserves(story,'story.0-1',legacyBefore.roster,growth);
for(const r of beforeProjection.scenarios.find(s=>s.id==='story.0-1')!.deployment!.reserve){const t=beforeProjection.units.find(u=>u.id===r.templateId)!;ok(p.professionSkillGrants![t.professionId!].every(id=>t.skillIds.includes(id)),'projected class entitlement');}
eq(acc.snapshot(),legacyBefore,'projection never grants in persistent account');
reject(()=>acc.rosterStorage().transaction(r=>grantCandidateProfessionSkillsRH(r,old,growth)),'legacy pack not authorized');eq(acc.snapshot(),legacyBefore,'failed migration atomic');
const forgedGrants=cp(p) as any;forgedGrants.professionSkillGrants.warrior=['rh.lorn.guard','rh.lorn.road_sunder'];reject(()=>acc.rosterStorage().transaction(r=>grantCandidateProfessionSkillsRH(r,forgedGrants,growth)),'candidate version alone cannot authorize arbitrary grants');eq(acc.snapshot(),legacyBefore,'forged grant atomic');
const grants=acc.rosterStorage().transaction(r=>grantCandidateProfessionSkillsRH(r,p,growth));eq(grants.length,8,'exact eight missing class grants');
const migrated=acc.snapshot();for(const h of migrated.roster.heroes){const prior=legacyBefore.roster.heroes.find(x=>x.instanceId===h.instanceId)!;const t=p.units.find(u=>u.id==='rh.'+h.build.heroId)!;eq(h.unlockedSkillIds.slice().sort(),t.skillIds.filter(id=>id!==t.basicAttackSkillId).sort(),'all four skills owned');eq(h.equippedSkillIds,prior.equippedSkillIds,'no automatic equip');eq(h.skillSlots,prior.skillSlots,'no slot unlock');eq(h.build,prior.build,'no stat change');}
eq(migrated.inventory,legacyBefore.inventory,'no inventory change');eq(migrated.equipment,legacyBefore.equipment,'no equipment change');eq(acc.rosterStorage().transaction(r=>grantCandidateProfessionSkillsRH(r,p,growth)),[],'idempotent');
// Explicit test lease: no migration while any battle is active.
const first=migrated.roster.heroes[0];acc.rosterStorage().transaction(r=>r.beginBattle({battleId:'dev102.lock',scenarioId:p.scenarios[0].id,mode:'story',nowMs:1,participants:[{heroInstanceId:first.instanceId,unitId:first.instanceId}]}));const locked=acc.snapshot();reject(()=>acc.rosterStorage().transaction(r=>grantCandidateProfessionSkillsRH(r,p,growth)),'active lease blocks migration');eq(acc.snapshot(),locked,'locked account unchanged');acc.rosterStorage().transaction(r=>r.abortBattle('dev102.lock'));
// Restore seeded test account, equip actual catalog items and progress via account APIs.
accountMap.set(DEMO_ACCOUNT_KEY,JSON.stringify(base));
for(const [item,hero] of [['rh.eq.demo.sword.001','lorn'],['rh.eq.demo.shield.001','lorn'],['rh.eq.demo.bow.001','kai'],['rh.eq.demo.robe.001','veil'],['rh.eq.demo.robe.002','elia']])acc.equipEquipment(item,byHero(hero).instanceId);
acc.enhanceEquipmentForTest('rh.eq.demo.sword.001');acc.enhanceEquipmentForTest('rh.eq.demo.bow.001');acc.useBigExperiencePotion(byHero('kai').instanceId,1);
const equipped=acc.snapshot();const sid=p.scenarios[0].id;const records:any[]=[];
for(const capacity of [2,3] as const){
 // A three-slot fixture tests an already-authorized entitlement; never invent an unlock level.
 const fixture=cp(equipped) as any;for(const h of fixture.roster.heroes)h.skillSlots=capacity;accountMap.set(DEMO_ACCOUNT_KEY,JSON.stringify(fixture));
 for(const original of fixture.roster.heroes){const hero=original.build.heroId;const t=p.units.find(u=>u.id==='rh.'+hero)!;const ids=t.skillIds.filter(s=>s!==t.basicAttackSkillId);
  for(let bits=0;bits<16;bits++){const selected=ids.filter((_,i)=>(bits&(1<<i))!==0);if(selected.length>capacity)continue;
   acc.setHeroSkills(original.instanceId,selected);
   const prior=acc.snapshot();const participants=p.scenarios[0].units.filter(u=>u.teamId==='blue').map(u=>({unitId:u.instanceId,heroInstanceId:prior.roster.heroes.find(h=>'rh.'+h.build.heroId===u.templateId)!.instanceId}));
   const battleId='dev102.matrix.'+hero+'.'+capacity+'.'+bits;
   const {assembled}=acc.rosterStorage().transaction(r=>prepareGlobalBattleRH(r,p,growth,{battleId,scenarioId:sid,mode:'story',nowMs:100,participants}));
   const unitId=participants.find(x=>x.heroInstanceId===original.instanceId)!.unitId;const templateId=assembled.pack.scenarios[0].units.find(u=>u.instanceId===unitId)!.templateId;const built=assembled.pack.units.find(u=>u.id===templateId)!;
   const h=prior.roster.heroes.find(x=>x.instanceId===original.instanceId)!;const stats=resolveHeroBuildRH(growth,h.build).finalStats;
   eq([built.stats.maxHp,built.stats.atk,built.stats.def,built.stats.mdef],stats,'real growth and equipment');eq(built.equippedSkillIds,selected,'lease and template preserve loadout');eq(built.skillSlotCapacity,capacity,'capacity copied');
   const battle=new TacticalPlaytestControllerV11(assembled.pack,sid);eq(battle.deployment.get(unitId).skills.filter(Boolean),selected,'deployment loadout');battle.startBattle();
   const actual=battle.getSkills(unitId).map(s=>s.id).sort();const expected=[t.basicAttackSkillId!,...selected.filter(id=>!p.skills.find(s=>s.id===id)!.passive)].sort();eq(actual,expected,'only equipped active plus basic');
   if(hero==='kai')eq(battle.getUnit(unitId)!.resources.strength!==undefined,selected.includes('rh.kai.raven_pierce'),'strength only when spender equipped');
   const save=battle.save();eq(TacticalPlaytestControllerV11.restore(assembled.pack,save).save(),save,'save round trip');
   acc.rosterStorage().transaction(r=>r.abortBattle(battleId));eq(acc.snapshot().roster.heroes,prior.roster.heroes,'no account mutation by runtime');
   records.push({hero,capacity,selected,stats,weaponAttackBonus:built.weaponAttackBonus,castable:actual});
  }
 }
}
eq(records.length,104,'all subsets within capacity per hero; not cartesian product');
// Mixed 2/3-slot deployment: persisted third slot must not bypass a 2-slot unit's lock.
const mixed=cp(p) as any;mixed.scenarios[0].deployment.skillSlots=3;mixed.units.find((u:any)=>u.id==='rh.kai').skillSlotCapacity=3;
const deploy=new DeploymentSessionV11(mixed,sid,'blue');const lornId='rh.lorn.1';const snapshot=deploy.save();reject(()=>deploy.equip(lornId,'rh.lorn.road_sunder',2),'normal locked slot rejected');
const forged=cp(snapshot) as any;forged.heroes.find((h:any)=>h.instanceId===lornId).skills=[null,null,'rh.lorn.road_sunder'];reject(()=>deploy.load(forged),'persisted locked slot rejected');eq(deploy.save(),snapshot,'failed load atomic');
deploy.equip('rh.kai.reserve','rh.kai.shot',2);eq(new DeploymentSessionV11(mixed,sid,'blue',deploy.save()).save(),deploy.save(),'authorized third slot restores');
reject(()=>deploy.equip(lornId,'rh.kai.shot',0),'other profession rejected');reject(()=>deploy.equip(lornId,'rh.basic.lorn',0),'basic occupies no slot');
// Skill-combination encounters use account-derived attributes and weapon bonuses.
// Only test placement and teams differ from the published training scenario.
const comboData=cp(equipped) as any;for(const h of comboData.roster.heroes)h.skillSlots=3;accountMap.set(DEMO_ACCOUNT_KEY,JSON.stringify(comboData));
const combos:Record<string,string[]>={lorn:['rh.lorn.guard','rh.lorn.guard_oath','rh.lorn.bash'],kai:['rh.kai.barrage','rh.kai.raven_pierce','rh.kai.shot'],veil:['rh.veil.energy_blast','rh.veil.rust_weapon','rh.veil.ember_fan'],elia:['rh.elia.heal','rh.elia.dispel','rh.elia.travel_prayer']};
for(const [hero,skills] of Object.entries(combos))acc.setHeroSkills(byHero(hero).instanceId,skills);
const comboPrior=acc.snapshot();const participants=p.scenarios[0].units.filter(u=>u.teamId==='blue').map(u=>({unitId:u.instanceId,heroInstanceId:comboPrior.roster.heroes.find(h=>'rh.'+h.build.heroId===u.templateId)!.instanceId}));
const {assembled}=acc.rosterStorage().transaction(r=>prepareGlobalBattleRH(r,p,growth,{battleId:'dev102.combos',scenarioId:sid,mode:'story',nowMs:1,participants}));
const L='rh.lorn.1',K='rh.kai.reserve',V='rh.veil.1',E='rh.elia.reserve',F='rh.training.marauder.1';
function fixture(positions:Record<string,{x:number;y:number}>,enemyHero?:string){const q=cp(assembled.pack) as any;const sc=q.scenarios[0];delete sc.deployment;sc.blocked=[];for(const u of sc.units){u.position=positions[u.instanceId]??u.position;if(u.instanceId===enemyHero)u.teamId='red';}return new AuthoritativeBattleV11(q,sid);}
function cast(b:AuthoritativeBattleV11,actor:string,skillId:string,target?:any){const s=new ActionSchedulerV11(b);s.beginActivation(actor,'activate.'+actor);const cmd={kind:'cast' as const,actionId:'cast.'+actor,unitId:actor,skillId,...(target?{target}:{})};const before=b.snapshot();const preview=s.preview(cmd);eq(b.snapshot(),before,'real build preview read-only');const actual=s.perform(cmd);eq(actual.transaction,preview.transaction,'real build preview parity');eq(actual.result.status,'completed',skillId+' committed');return actual;}
const traces:any={};
{
 const b=fixture({[L]:{x:2,y:2},[K]:{x:3,y:2},[F]:{x:4,y:2},[V]:{x:0,y:0},[E]:{x:0,y:4}});cast(b,L,'rh.lorn.guard');new ActionSchedulerV11(b).finishActivation(L,'guard.end');ok(b.getReactionGrants(L).some(x=>x.reactionId==='rh.react.lorn.guard3'),'equipped oath upgrades actual guard');const r=cast(b,F,'slash',{kind:'unit',unitId:K});ok(r.transaction!.emittedEvents.some(x=>x.type==='reaction.intercepted'),'actual guard intercept');traces.guard=r.transaction;
}
{
 const b=fixture({[K]:{x:2,y:2},[F]:{x:4,y:2},[L]:{x:0,y:0},[V]:{x:0,y:3},[E]:{x:0,y:4}});const r=cast(b,K,'rh.kai.barrage',{kind:'unit',unitId:F});eq(r.transaction!.emittedEvents.filter(e=>e.type==='combat.primary.completed').length,1,'one duel completion');const hits=r.transaction!.emittedEvents.filter(e=>e.type==='damage.applied'&&(e.payload as any).sourceUnitId===K&&(e.payload as any).hpLost>0);ok(hits.length>0,'real damage');eq(b.getUnit(K).resources.strength,Math.min(3,hits.length),'real weapon barrage strength');traces.barrage=r.transaction;
}
{
 const b=fixture({[V]:{x:2,y:2},[L]:{x:3,y:2},[K]:{x:0,y:0},[E]:{x:0,y:4}},L);const before=b.getStats(L).atk;const def=b.pack.units.find(u=>u.id===b.getUnit(L).templateId)!;ok((def.weaponAttackBonus??0)>0,'target real equipped weapon');const r=cast(b,V,'rh.veil.energy_blast',{kind:'unit',unitId:L});ok(b.getUnit(L).hp>0,'target survives for rust test');eq(b.getStats(L).atk,before-Math.min(5,def.weaponAttackBonus!), 'rust modifies actual weapon bonus');traces.rust=r.transaction;
}
{
 const b=fixture({[E]:{x:2,y:2},[L]:{x:2,y:3},[K]:{x:0,y:0},[V]:{x:0,y:4}});b.execute('prepare',x=>{for(const targetUnitId of [E,L])for(const effectId of ['rh.effect.move_reduced','rh.effect.veil.rusted'])x.applyEffect({targetUnitId,effectId,source:{kind:'skill',contentId:'dev102.test',casterUnitId:F}});});const r=cast(b,E,'rh.elia.travel_prayer',{kind:'tile',x:2,y:2});for(const id of [E,L])eq(b.getUnit(id).effects.map(x=>x.effectId),['rh.effect.elia.prayer_atk'],'each real ally cleansed and buffed');traces.prayer=r.transaction;
}
acc.rosterStorage().transaction(r=>r.abortBattle('dev102.combos'));eq(acc.snapshot().roster.heroes,comboPrior.roster.heroes,'combination tests preserve account');
fs.mkdirSync('tests/.build-reports/dev102',{recursive:true});fs.writeFileSync('tests/.build-reports/dev102/equipment-combo-traces.json',JSON.stringify(traces,null,2)+'\n');
fs.mkdirSync('tests/.build-reports/dev102',{recursive:true});fs.writeFileSync('tests/.build-reports/dev102/loadout-matrix.json',JSON.stringify({count:records.length,records,grants,thirdSlotPolicy:'fixture only, no new unlock rule'},null,2)+'\n');
console.log('RH35_DEV102_MATRIX_PASS '+n+' assertions; '+records.length+' loadouts');
