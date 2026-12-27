declare function require(name:string):any;
const fs = require("fs") as {readFileSync(path:string,encoding:string):string};
import { GlobalHeroRosterRH, makeOwnedHeroRH, heroCanJoinBattleRH } from '../assets/scripts/HeroState/GlobalHeroStateRH';
import type { HeroExperienceCurveRH } from '../assets/scripts/HeroState/GlobalHeroStateRH';
import { HeroRosterStorageRH } from '../assets/scripts/HeroState/HeroRosterStorageRH';
import {prepareGlobalBattleRH,receiptFromCompletedBattleRH} from '../assets/scripts/HeroState/HeroBattleBridgeRH';
import type {HeroGrowthPackRH} from '../assets/scripts/Battle/Engine/V11/HeroGrowthResolver';
import type {BattleContentPackV11} from '../assets/scripts/Battle/Engine/V11/Contracts';
import {AuthoritativeBattleV11} from '../assets/scripts/Battle/Engine/V11/AuthoritativeBattle';

let count=0;
function check(value:unknown,label:string){if(!value)throw Error('CHECK_FAILED: '+label);count++;}
function throws(fn:()=>unknown,label:string,expected?:string){let error='';try{fn();}catch(e){error=String(e)}check(Boolean(error)&&(!expected||error.includes(expected)),label+' error: '+error)}
const curve:HeroExperienceCurveRH={requiredPerLevel:Array.from({length:64},(_,i)=>(i+1)*100)};
const empty=()=>new GlobalHeroRosterRH();
const h=(id:string,heroId:string)=>makeOwnedHeroRH(id,{heroId,level:1,star:6},
 ['rh.'+heroId+'.guard','rh.'+heroId+'.bash','rh.'+heroId+'.guard_oath'],
 ['rh.'+heroId+'.guard','rh.'+heroId+'.bash']);
const make=()=>{const r=empty();r.grantOwnedHero(h('lorn-1','lorn'));r.grantOwnedHero(h('lorn-2','lorn'));return r};
const begin=(r:GlobalHeroRosterRH,id='battle-1',mode:'story'|'expedition'='story',heroIds=['lorn-1','lorn-2'],run='expedition-1')=>r.beginBattle({battleId:id,scenarioId:'scenario.v11-lab',mode,expeditionId:run,nowMs:10000000,
 participants:heroIds.map((h,i)=>({heroInstanceId:h,unitId:'rh.lorn.'+(i+1)}))});
const receipt=(battleId='battle-1',mode:'story'|'expedition'='story',hpAfter=1,exp=0,turn=1)=>({
 battleId,scenarioId:'scenario.v11-lab',mode,outcome:'victory' as const,
 units:[{unitId:'rh.lorn.1',hpAfter,...(hpAfter===0?{woundRecoverWorldTurns:2}:{})},
 {unitId:'rh.lorn.2',hpAfter:40}],
 experienceAwards:{'lorn-1':exp,'lorn-2':0},expeditionWorldTurn:turn,
});
{
 const r=make();const lease=begin(r);check(lease.participants.length===2,'two unique copies');
 const copy=lease.participants[0] as any;copy.build.level=51;copy.equippedSkillIds.push('forged');
 check(r.get('lorn-1').build.level===1,'lease copy isolated from global');
 throws(()=>begin(r,'battle-2'),'one active battle only','BATTLE_ALREADY_ACTIVE');
 throws(()=>r.replaceSkill('lorn-1','rh.lorn.guard','rh.lorn.guard_oath'),'loadout frozen','BATTLE_LOADOUT_LOCKED');
 throws(()=>r.settleBattle({...receipt(),experienceAwards:{'foreign':2}},curve),'foreign XP','INVALID_XP_AWARDS');
 throws(()=>r.settleBattle({...receipt(),units:receipt().units.slice(0,1)},curve),'incomplete receipt','BATTLE_RECEIPT_MISMATCH');
 const result=r.settleBattle(receipt('battle-1','story',0,370),curve);
 check(result.changes[0].newLevel===3 && result.changes[0].experienceRemaining===70,'multi-level XP 100+200 with 70 rest');
 check(r.get('lorn-1').expedition.injury==='healthy','story defeat causes no expedition wound');
 throws(()=>r.settleBattle(receipt(),curve),'idempotent settlement','ALREADY_SETTLED');
 throws(()=>begin(r,'battle-1'),'settled ticket cannot restart','SETTLED');
 check(r.snapshot().settledBattleIds.includes('battle-1'),'receipt ledger persisted');
}
{
 const r=make();r.grantSkill('lorn-1','rh.lorn.road_sunder');
 r.replaceSkill('lorn-1','rh.lorn.bash','rh.lorn.road_sunder');
 check(r.get('lorn-1').equippedSkillIds[1]==='rh.lorn.road_sunder','replace skill not level coefficient');
 throws(()=>r.replaceSkill('lorn-1','rh.lorn.guard','not-owned'),'replacement requires unlock','SKILL_REPLACEMENT');
 const snapshot=r.snapshot();r.updateBuild('lorn-1',{...r.get('lorn-1').build,star:6,level:1,classTechBonus:[1,1,1,1]});
 check(snapshot.heroes[0].build.classTechBonus===undefined,'old snapshot independent of new build');
}
{
 const r=make();begin(r,'e1','expedition');r.settleBattle(receipt('e1','expedition',0,20),curve);
 check(r.get('lorn-1').expedition.injury==='light' && r.get('lorn-1').expedition.recoverAfterWorldTurn===3,'first defeat -> light wound recovery at world turn+2');
 check(heroCanJoinBattleRH(r.get('lorn-1'),'expedition',10000000,'expedition-1'),'light injury may continue');
 check(!heroCanJoinBattleRH(r.get('lorn-1'),'expedition',10000000,'expedition-2'),'hero locked to active expedition');
 r.advanceExpeditionTurn('expedition-1',2);
 check(r.get('lorn-1').expedition.injury==='light','turn before recovery does not clear');
 begin(r,'e2','expedition');r.settleBattle(receipt('e2','expedition',0,0,2),curve);
 check(r.get('lorn-1').expedition.injury==='retired','repeat defeat light -> retired');
 throws(()=>begin(r,'e3','expedition'),'retired unavailable','HERO_NOT_AVAILABLE');
 r.advanceExpeditionTurn('expedition-1',100);
 check(r.get('lorn-1').expedition.injury==='retired','retired not healed by big map turn');
 r.finishExpedition('expedition-1',10000000,true);
 const x=r.get('lorn-1');
 check(x.expedition.injury==='healthy'&&x.expedition.expeditionId===null,'exit resets expedition injury');
 check(x.expedition.fatigueUntilMs===10000000+2*3600000+1800000+3600000-1800000,
   '2h base +0.5h wound +1h retired -0.5h boss victory');
 check(!heroCanJoinBattleRH(x,'expedition',10000000,'new-run'),'fatigue blocks new expedition');
 check(heroCanJoinBattleRH(x,'story',10000000),'fatigue does not block main story');
 check(heroCanJoinBattleRH(x,'expedition',x.expedition.fatigueUntilMs,'new-run'),'fatigue expires');
}
{
 const r=make();begin(r,'e1','expedition');
 throws(()=>r.settleBattle({...receipt('e1','expedition',0,0),units:[{unitId:'rh.lorn.1',hpAfter:0},{unitId:'rh.lorn.2',hpAfter:40}]},curve),
    'missing wound turn rule','WOUND_RECOVERY_RULE_REQUIRED');
 check(r.snapshot().activeBattle?.battleId==='e1' && r.get('lorn-1').expedition.injury==='healthy',
    'failed settlement rolls back entire roster');
 r.abortBattle('e1');check(r.snapshot().activeBattle===null,'abort battle does not award XP');
}
{
 const map=new Map<string,string>();const storage={read:(k:string)=>map.get(k)??null,write:(k:string,v:string)=>{map.set(k,v)}};
 const s=new HeroRosterStorageRH(storage,'heroes');
 s.transaction(r=>r.grantOwnedHero(h('lorn-1','lorn')));
 const previous=map.get('heroes')!;
 try{s.transaction(r=>{r.grantOwnedHero(h('lorn-2','lorn'));throw Error('failed-update')});}catch(_){}
 check(s.snapshot().heroes.length===1&&map.get('heroes')===previous,'staged callback error rollback');
 const broken=new HeroRosterStorageRH({read:storage.read,write:()=>{throw Error('disk-full')}},'heroes');
 throws(()=>broken.transaction(r=>r.grantOwnedHero(h('lorn-2','lorn'))),'disk failure','disk-full');
 check(broken.snapshot().heroes.length===1,'persist failure preserves memory');
 check(new HeroRosterStorageRH(storage,'heroes').snapshot().heroes.length===1,'restart reloads roster');
}
{
 const p=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m23-development-battle.json','utf8')) as BattleContentPackV11;
 const g=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/hero-growth-v1.3.json','utf8')) as HeroGrowthPackRH;
 const r=empty();
 for(const [id,hero] of [['instance-lorn','lorn'],['instance-veil','veil']]) {
  const t=p.units.find(u=>u.id==='rh.'+hero)!;
  r.grantOwnedHero(makeOwnedHeroRH(id,{heroId:hero,star:6,level:1},t.skillIds.filter(s=>s!==t.basicAttackSkillId),t.equippedSkillIds||[]));
 }
 const entry={battleId:'story1',scenarioId:'scenario.v11-lab',mode:'story' as const,nowMs:1234,
 participants:[{heroInstanceId:'instance-lorn',unitId:'rh.lorn.1'},
 {heroInstanceId:'instance-veil',unitId:'rh.veil.1'}]};
 const {lease,assembled}=prepareGlobalBattleRH(r,p,g,entry);
 check(r.snapshot().activeBattle?.battleId==='story1','bridge creates roster lease');
 check(assembled.pack.units.some(u=>u.id==='rh.lorn:instance:rh.lorn.1'),'battle unit cloned from global build');
 check(assembled.pack.scenarios[0].units.find(u=>u.instanceId==='rh.lorn.1')?.equippedSkillIds?.length===2,
    'global equipment loadout copied to scenario');
 const engine=new AuthoritativeBattleV11(assembled.pack,entry.scenarioId);
 check(engine.getUnits().some(u=>u.unitId==='rh.lorn.1'),'copied battle executes in authority engine');
 const fakeHost={getPhase:()=> 'finished',getOutcome:()=> 'victory' as const,
     getUnit:(id:string)=>engine.getUnits().find(u=>u.unitId===id)};
 const rc=receiptFromCompletedBattleRH(lease,fakeHost,{'instance-lorn':100,'instance-veil':0});
 check(rc.units.length===2&&rc.experienceAwards['instance-lorn']===100,'battle returns original instance mapping');
 r.settleBattle(rc,curve);
 check(r.get('instance-lorn').build.level===2 &&r.get('instance-veil').build.level===1,'battle settles XP by global hero id');
 const old=engine.getUnit('rh.lorn.1').hp;
 check(old>0,'battle runtime HP not reused as permanent HP');
}
console.log('Ravenholdt global hero state checks passed: '+count);
