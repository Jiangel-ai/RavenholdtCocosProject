declare function require(name:string):any;
const fs=require('fs');
import {HeroDevelopmentAccountRH,approvedHeroExperienceCurveRH} from '../assets/scripts/HeroState/HeroDevelopmentAccountRH';
import {prepareGlobalBattleRH,receiptFromCompletedBattleRH} from '../assets/scripts/HeroState/HeroBattleBridgeRH';
import {TacticalPlaytestControllerV11} from '../assets/scripts/Battle/Engine/V11/TacticalPlaytestController';
import {parseBattleContentPackV11} from '../assets/scripts/Battle/Engine/V11/ContentValidator';
import {resolveHeroBuildRH} from '../assets/scripts/Battle/Engine/V11/HeroGrowthResolver';
import type {BattleContentPackV11} from '../assets/scripts/Battle/Engine/V11/Contracts';
import type {HeroGrowthPackRH} from '../assets/scripts/Battle/Engine/V11/HeroGrowthResolver';

let checks=0;
function ok(value:unknown,msg:string):void{if(!value)throw Error('M34_INTEGRATION:'+msg);checks++}
function rejects(fn:()=>unknown,msg:string):void{let rejected=false;try{fn()}catch(_){rejected=true}ok(rejected,msg)}
const load=(path:string)=>JSON.parse(fs.readFileSync('assets/resources/ravenholdt/'+path+'.json','utf8'));
const pack=parseBattleContentPackV11(JSON.parse(fs.readFileSync('reference/RH35_DEV9_DOCS/original16.dev9.preview.pack.json','utf8')));
const growth=load('hero-growth-v1.3') as HeroGrowthPackRH;
const awards=load('m3-dev-experience-curve');
const accountData=new Map<string,string>();
const storage={read:(k:string)=>accountData.get(k)||null,write:(k:string,v:string)=>{accountData.set(k,v)}};
const account=new HeroDevelopmentAccountRH(storage);
account.seedDemo(growth,pack);
const base=account.snapshot();
ok(base.roster.heroes.length===4,'test owns four heroes');
ok(account.equipmentItems().length===11,'test owns 11 independent equipment entities');
const idByHero=(heroId:string)=>account.snapshot().roster.heroes.find(h=>h.build.heroId===heroId)!.instanceId;
const lorn=idByHero('lorn'),kai=idByHero('kai'),veil=idByHero('veil'),elia=idByHero('elia');
ok(base.roster.heroes.every(h=>h.build.star===3),'all rank three');
for(const [eqId,heroId] of [
 ['rh.eq.demo.sword.001',lorn],['rh.eq.demo.shield.001',lorn],
 ['rh.eq.demo.bow.001',kai],['rh.eq.demo.heavy.001',lorn],
 ['rh.eq.demo.chain.001',kai],['rh.eq.demo.robe.001',veil],
 ['rh.eq.demo.robe.002',elia],['rh.eq.demo.earring.001',lorn],
 ['rh.eq.demo.earring.002',kai],['rh.eq.demo.earring.003',veil],
 ['rh.eq.demo.earring.004',elia]] as const)account.equipEquipment(eqId,heroId);
account.enhanceEquipmentForTest('rh.eq.demo.sword.001');
account.enhanceEquipmentForTest('rh.eq.demo.sword.001');
for(let i=0;i<3;i++)account.enhanceEquipmentForTest('rh.eq.demo.bow.001');
account.enhanceEquipmentForTest('rh.eq.demo.shield.001');
account.useBigExperiencePotion(kai,1);
ok(account.snapshot().roster.heroes.find(h=>h.instanceId===kai)!.build.level===2,'Kai reaches level two from account XP');
account.setHeroSkills(lorn,['rh.lorn.bash','rh.lorn.road_sunder']);
const afterLoadout=account.snapshot();
const scenario=pack.scenarios[0];
const deployed=scenario.units.filter(u=>u.teamId==='blue');
const battleId='rh.dev102.integration.1';
const entry={battleId,scenarioId:scenario.id,mode:'story' as const,nowMs:1000000,
 participants:deployed.map(u=>({heroInstanceId:u.instanceId,unitId:u.instanceId}))};
const {lease,assembled}=account.rosterStorage().transaction(r=>prepareGlobalBattleRH(r,pack,growth,entry));
ok(lease.participants.length===4,'all four heroes leased from account');
ok(assembled.pack.scenarios[0].units.filter(u=>u.teamId==='blue').length===4,'four playable battle units');
for(const p of lease.participants){
 const global=afterLoadout.roster.heroes.find(h=>h.instanceId===p.heroInstanceId)!;
 const derived=resolveHeroBuildRH(growth,global.build);
 const templateId=assembled.pack.scenarios[0].units.find(u=>u.instanceId===p.unitId)!.templateId;
 const runtime=assembled.pack.units.find(u=>u.id===templateId)!;
 ok(runtime.stats.atk===derived.finalStats[1]&&runtime.stats.def===derived.finalStats[2],p.unitId+' stats use global build');
 ok(JSON.stringify(runtime.equippedSkillIds)===JSON.stringify(global.equippedSkillIds),p.unitId+' equipped skill copies');
 ok(JSON.stringify(global.build.equipment)===JSON.stringify(p.build.equipment),p.unitId+' equipment is included');
}
const heroLorn=assembled.pack.units.find(u=>u.id.includes('rh.lorn:instance:'))!;
const heroKai=assembled.pack.units.find(u=>u.id.includes('rh.kai:instance:'))!;
ok(heroLorn.weaponAttackBonus===7,'sword +2 adds 7 weapon attack');
ok(heroKai.weaponAttackBonus===12,'bow +3 adds 12 weapon attack');
ok(heroLorn.stats.def>0,'shield +1 contributes to physical defense');
rejects(()=>account.enhanceEquipmentForTest('rh.eq.demo.bow.001'),'equipment enhancement is locked in battle');
rejects(()=>account.setHeroSkills(kai,[]),'skill change is locked in battle');
const firstHeroState=JSON.stringify(account.snapshot().roster.heroes);
let battle=new TacticalPlaytestControllerV11(assembled.pack,scenario.id,'blue');
ok(battle.getPhase()==='deployment','battle opens deployment');
battle.startBattle();
ok(battle.getTurnMode()==='alternating','RH alternates sides');
ok(battle.getPhase()==='player','scenario gives player first selection');
let moves=0,casts=0,steps=0,restored=false;const usedSkills:string[]=[];
function distance(a:{x:number;y:number},b:{x:number;y:number}){return Math.abs(a.x-b.x)+Math.abs(a.y-b.y)}
for(;steps<160 && battle.getPhase()!=='finished';steps++){
  ok(battle.getPhase()==='player','enemy turn pumped by authoritative controller');
  const all=(battle.save().battle?.units||[]);
  const available=deployed.map(u=>u.instanceId).filter(id=>battle.canControl(id));
  if(!available.length)throw Error('M34_NO_PLAYER_AVAILABLE');
  let acted=false;
  for(const actorId of available){
    const actor=battle.getUnit(actorId)!;
    const enemies=all.filter(u=>u.teamId==='red'&&u.hp>0).sort((a,b)=>distance(a.position,actor.position)-distance(b.position,actor.position));
    for(const enemy of enemies){
      const ids=battle.getSkills(actorId).filter(s=>s.targeting.mode==='unit'&&s.targeting.team==='enemy').map(s=>s.id);
      ids.sort((a,b)=>Number(a.startsWith('rh.basic.'))-Number(b.startsWith('rh.basic.')));
      for(const skillId of ids){const draft=battle.plan(actorId,'cast',{skillId,target:{kind:'unit',unitId:enemy.unitId},autoApproach:true});
      if(draft.valid){ok(battle.commit(draft),'skill commits via preview/authority');casts++;acted=true;usedSkills.push(skillId);break;}}
      if(acted)break;
    }
    if(acted)break;
    const tiles=battle.getReachableTiles(actorId);
    const nearest=tiles.slice().sort((a,b)=>Math.min(...enemies.map(e=>distance(a.destination,e.position)))-
            Math.min(...enemies.map(e=>distance(b.destination,e.position)))||a.distance-b.distance)[0];
    if(nearest){
      const draft=battle.plan(actorId,'move',{destination:nearest.destination});
      if(draft.valid){ok(battle.commit(draft),'movement commits via preview/authority');moves++;acted=true;break;}
    }
    if(battle.endHero(actorId)){acted=true;break;}
  }
  if(!acted)throw Error('M34_STALLED');
  if(!restored&&steps>=2&&battle.getPhase()==='player'){
      battle=TacticalPlaytestControllerV11.restore(assembled.pack,battle.save());restored=true;
      ok(battle.getPhase()==='player','in-battle snapshot restores');
  }
}
ok(battle.getPhase()==='finished','battle finishes without fabricated result');
ok(battle.getOutcome()==='victory','training encounter ends in actual player victory');
ok(casts>=2,'multiple real skill attacks committed');
ok(moves>=1,'real grid movement committed');
ok(JSON.stringify(account.snapshot().roster.heroes)===firstHeroState,'battle runtime did not mutate global account');
const receipt=receiptFromCompletedBattleRH(lease,battle,
 Object.fromEntries(lease.participants.map(p=>[p.heroInstanceId,awards.heroExperienceByOutcome.victory])));
const result=account.rosterStorage().transaction(r=>r.settleBattle(receipt,approvedHeroExperienceCurveRH()));
ok(result.changes.length===4,'four global heroes settled');
const settled=account.snapshot();
ok(settled.roster.activeBattle===null,'battle lease released after real outcome');
ok(settled.roster.settledBattleIds.includes(battleId),'receipt ledger has battle id');
for(const h of settled.roster.heroes){
  const previous=afterLoadout.roster.heroes.find(v=>v.instanceId===h.instanceId)!;
  ok(h.build.level===previous.build.level+(h.build.heroId==='kai'?0:1),'per-hero XP progression '+h.instanceId);
  ok(h.experience=== (h.build.heroId==='kai'?120:20),'XP remainder '+h.instanceId);
  ok(JSON.stringify(h.build.equipment)===JSON.stringify(previous.build.equipment),'battle preserves equipment '+h.instanceId);
}
rejects(()=>account.rosterStorage().transaction(r=>r.settleBattle(receipt,approvedHeroExperienceCurveRH())),
 'duplicate outcome cannot grant XP twice');
const reopened=new HeroDevelopmentAccountRH(storage);
ok(JSON.stringify(reopened.snapshot().roster.heroes)===JSON.stringify(settled.roster.heroes),'reopen persistent roster');
const summary={usedSkills,status:'victory',round:battle.save().battle?.round,steps,moves,casts,
  heroes:deployed.map(u=>({instanceId:u.instanceId,hp:battle.getUnit(u.instanceId)?.hp})),
  enemies:scenario.units.filter(u=>u.teamId==='red').map(u=>({instanceId:u.instanceId,hp:battle.getUnit(u.instanceId)?.hp})),
  levels:settled.roster.heroes.map(h=>({id:h.instanceId,level:h.build.level,experience:h.experience})),
  checks,combatLog:battle.getLog()};
ok(usedSkills.some(id=>!id.startsWith('rh.basic.')),'at least one authored skill executed');
fs.mkdirSync('tests/.build-reports/dev102',{recursive:true});fs.writeFileSync('tests/.build-reports/dev102/training-account-battle.json',JSON.stringify({...summary,checks},null,2)+'\n');
console.log('RH35_DEV102_ACCOUNT_PASS '+checks+' assertions; round '+summary.round+'; '+casts+' casts');
