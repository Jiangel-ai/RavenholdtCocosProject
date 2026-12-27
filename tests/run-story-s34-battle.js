'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const root=path.join(__dirname,'.build-view-run','assets/scripts','Battle','Engine','V11');
const {TacticalPlaytestControllerV11:H}=require(path.join(root,'TacticalPlaytestController'));
const {resolveBareGrowthRH}=require(path.join(root,'HeroGrowthResolver'));
const {parseBattleContentPackV11}=require(path.join(root,'ContentValidator'));
const {matchesStoryCondition}=require(path.join(root,'StoryBattleRules'));
const pack=require('../assets/resources/v11packs/story-battles.json');const growth=require('../assets/resources/ravenholdt/hero-growth-v1.3.json');
const sid='story.0-2', lorn=sid+'.lorn',elia=sid+'.elia',pursuer=sid+'.pursuer1';const scenario=pack.scenarios.find(s=>s.id===sid);
let checks=0;const eq=(a,b,msg)=>{assert.deepEqual(a,b,msg);checks++;};const ok=(v,msg)=>{assert.ok(v,msg);checks++;};
for(const [id,hero,level] of [[lorn,'lorn',5],[elia,'elia',3]]){const u=scenario.units.find(u=>u.instanceId===id);const s=pack.units.find(t=>t.id===u.templateId).stats;eq([s.maxHp,s.atk,s.def,s.mdef],resolveBareGrowthRH(growth,hero,1,level));}
for(const [name,level,hp,atk] of [['guard1',1,12,3],['guard2',1,12,3],['archer',2,12,3],['pursuer1',15,100,17],['pursuer2',15,100,17]]){const id=sid+'.'+name,u=scenario.units.find(u=>u.instanceId===id),stats=pack.units.find(t=>t.id===u.templateId).stats;eq(scenario.storyRules.unitLevels[id],level);eq([stats.maxHp,stats.atk],[hp,atk]);}
let invalid=structuredClone(pack);invalid.scenarios.find(s=>s.id===sid).storyRules.enemyAI[lorn]={kind:'pursuit'};assert.throws(()=>parseBattleContentPackV11(invalid),/STORY_RULE_INVALID/);checks++;
let h=new H(pack,sid);h.startBattle();let presented=[];function drain(){while(h.peekStoryPresentation()){const e=h.peekStoryPresentation();presented.push(e.id);h.acknowledgeStoryPresentation(e.id);}}
const goal=scenario.storyRules.regions['region.escape'];const dist=(p,q)=>Math.abs(p.x-q.x)+Math.abs(p.y-q.y);const d=p=>Math.min(...goal.map(q=>dist(p,q)));
const describe=()=>h.battle.getUnits().map(u=>[u.unitId.split('.').pop(),u.hp,`${u.position.x},${u.position.y}`,u.storyPresence||'']);
console.log('initial',JSON.stringify(describe()));
// Drive actual engine plan/commit/endHero; greedily pick moves toward the exit and attacks against guards.
for(let i=0;i<80&&!h.getOutcome();i++){
 drain();const u=h.battle.getUnits().find(u=>h.canControl(u.unitId));if(!u)break;
 const round=h.battle.getRound();const moves=h.getReachableTiles(u.unitId).filter(t=>d(t.destination)<d(u.position)).sort((a,b)=>d(a.destination)-d(b.destination)||a.distance-b.distance||a.destination.y-b.destination.y);
 const casts=[];for(const target of h.battle.getUnits().filter(e=>e.hp>0&&e.teamId!==u.teamId&&!e.unitId.includes('pursuer')))for(const skill of h.getSkills(u.unitId)){const p=h.plan(u.unitId,'cast',{skillId:skill.id,target:{kind:'unit',unitId:target.unitId},autoApproach:false});if(p.valid&&p.forecast){const score=p.forecast.hp.reduce((v,x)=>v+(x.after-x.before)*(h.getUnit(x.unitId).teamId==='blue'?1:-1),0);if(score>0)casts.push([score,p]);}}
 casts.sort((a,b)=>b[0]-a[0]);
 if(casts.length&&d(u.position)>0&&h.commit(casts[0][1])){}else if(moves.length){const p=h.plan(u.unitId,'move',{destination:moves[0].destination});if(p.valid&&h.commit(p)){}else h.endHero(u.unitId);}else h.endHero(u.unitId);
 drain(); if(h.battle.getRound()!==round||h.getOutcome())console.log('round',round,JSON.stringify(describe()),'outcome',h.getOutcome());
 const saved=h.save();h=H.restore(pack,saved);eq(h.save(),saved);
}
console.log('outcome',h.getOutcome(),'round',h.battle.getRound(),'events',presented);
eq(h.getOutcome(),'victory');eq(h.battle.getRound(),4);eq(h.getUnit(lorn).storyPresence,'withdrawn');eq(h.getUnit(elia).storyPresence,'withdrawn');eq(h.getStoryObjectiveSummary(),{maxRounds:10,escaped:2,required:2});ok(presented.includes('s02-start'));ok(presented.includes('s02-start-exit')&&presented.includes('s02-escape-guide'));ok(new Set(presented).size===presented.length);
// Repeat with delayed exit: stop one tile short and let pursuing units close the gap.
h=new H(pack,sid);h.startBattle();presented=[];let nearRound=null;
for(let i=0;i<100&&!h.getOutcome()&&h.battle.getRound()<=7;i++){
 drain();const u=h.battle.getUnits().find(u=>h.canControl(u.unitId));if(!u)break;const round=h.battle.getRound();
 const moves=h.getReachableTiles(u.unitId).filter(t=>d(t.destination)>=1&&d(t.destination)<d(u.position)).sort((a,b)=>d(a.destination)-d(b.destination)||a.distance-b.distance||a.destination.y-b.destination.y);
 const casts=[];for(const target of h.battle.getUnits().filter(e=>e.hp>0&&e.teamId!==u.teamId&&!e.unitId.includes('pursuer')))for(const skill of h.getSkills(u.unitId)){const p=h.plan(u.unitId,'cast',{skillId:skill.id,target:{kind:'unit',unitId:target.unitId},autoApproach:false});if(p.valid&&p.forecast){const score=p.forecast.hp.reduce((v,x)=>v+(x.after-x.before)*(h.getUnit(x.unitId).teamId==='blue'?1:-1),0);if(score>0)casts.push([score,p]);}}
 casts.sort((a,b)=>b[0]-a[0]);if(casts.length&&h.commit(casts[0][1])){}else if(moves.length){const p=h.plan(u.unitId,'move',{destination:moves[0].destination});if(p.valid&&h.commit(p)){}else h.endHero(u.unitId);}else h.endHero(u.unitId);
 const close=h.battle.getUnits().some(v=>v.unitId.includes('pursuer')&&v.hp>0&&d(v.position)<=3);if(close&&nearRound===null)nearRound=round;
 drain();if(h.battle.getRound()!==round||h.getOutcome())console.log('delayed round',round,JSON.stringify(describe()),'outcome',h.getOutcome());
}
console.log('delayed near exit (<=3 cells) round',nearRound,'events',presented);
ok(presented.includes('s02-pursuer-near'));eq(nearRound,6);eq(h.getOutcome(),'defeat');eq(presented,['s02-start','s02-start-exit','s02-pursuer-near']);
console.log('S34_BATTLE_CHECKS '+checks);
