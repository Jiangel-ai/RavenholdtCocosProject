/** Read-only offline account reserve projection. No lease, grant, reward or account write. */
import type {BattleContentPackV11,UnitDefinitionV11} from './Contracts';
import type {StoryCondition} from './StoryBattleRules';
import type {GlobalHeroSnapshotRH} from '../HeroAccountContractsRH';
import type {HeroGrowthPackRH} from './HeroGrowthResolver';
import {resolveHeroBuildRH,toV11CombatStatsRH} from './HeroGrowthResolver';
import {parseBattleContentPackV11} from './ContentValidator';
export function projectStoryAccountReserves(pack:BattleContentPackV11,scenarioId:string,roster:GlobalHeroSnapshotRH,growth:HeroGrowthPackRH):BattleContentPackV11 {
 const scenario=pack.scenarios.find(s=>s.id===scenarioId);if(!scenario?.storyRules||!scenario.deployment)throw Error('STORY_ACCOUNT_SCENARIO');
 const templates:UnitDefinitionV11[]=[];const reserve: {instanceId:string;templateId:string;accountHeroInstanceId:string}[]=[];
 for(const slot of scenario.deployment.reserve){
  const hero=roster.heroes.find(h=>'rh.'+h.build.heroId===slot.templateId&&!reserve.some(r=>r.accountHeroInstanceId===h.instanceId));
  if(!hero||roster.activeBattle?.participants.some(p=>p.heroInstanceId===hero.instanceId))continue;
  const t=pack.units.find(u=>u.id===slot.templateId)!;const built=resolveHeroBuildRH(growth,hero.build);
  if(built.hasBlockedProfessionMigration)continue;
  const id=t.id+'__account__'+hero.instanceId;
  // Candidate profession entitlements are effective before event/reference projection.
  // Read-only projection does not write the corresponding account grant.
  const professionSkills=pack.ravenholdtProfile?.id==='ravenholdt-v35-dev9'
    ? pack.professionSkillGrants?.[built.hero.professionId]??[] : [];
  const skills=t.skillIds.filter(s=>s===t.basicAttackSkillId||hero.unlockedSkillIds.includes(s)||professionSkills.includes(s));
  const equipped=hero.equippedSkillIds.filter(s=>skills.includes(s));
  const resources={...t.resources};if(t.strength&&!equipped.includes(t.strength.enabledBySkillId))delete resources.strength;
  templates.push({...t,id,stats:toV11CombatStatsRH(built.finalStats,t.stats.moveRange),skillIds:skills,equippedSkillIds:equipped,skillSlotCapacity:hero.skillSlots,resources,
    weaponAttackBonus:(hero.build.equipment||[]).filter(e=>e.slot==='one_hand'||e.slot==='two_hand').reduce((sum,e)=>sum+e.stats[1],0)});
  reserve.push({instanceId:slot.instanceId,templateId:id,accountHeroInstanceId:hero.instanceId});
 }
 const present=new Set([...scenario.units.map(u=>u.instanceId),...reserve.map(u=>u.instanceId)]);
 const projectCondition=(w:StoryCondition):StoryCondition|null=>{
  if(w.kind==='anyOf'){const conditions=w.conditions.map(projectCondition).filter((v):v is StoryCondition=>!!v);return conditions.length?{...w,conditions}:null;}
  if('unitId'in w&&!present.has(w.unitId)||w.kind==='unitNear'&&!present.has(w.targetUnitId)||w.kind==='unitDamaged'&&w.sourceUnitId&&!present.has(w.sourceUnitId))return null;
  if(w.kind==='skillUsed'){const r=reserve.find(v=>v.instanceId===w.unitId);if(r&&!templates.find(t=>t.id===r.templateId)?.skillIds.includes(w.skillId))return null;}
  return w;
 };
 const rules={...scenario.storyRules,events:scenario.storyRules.events.flatMap(e=>{const when=projectCondition(e.when);return when?[{...e,when,...(e.bubbleUnitId&&!present.has(e.bubbleUnitId)?{bubbleUnitId:undefined}:{})}]:[];})};
 return parseBattleContentPackV11({...pack,units:[...pack.units,...templates],scenarios:pack.scenarios.map(s=>s.id!==scenarioId?s:{...scenario,storyRules:rules,deployment:{...scenario.deployment,reserve,skillSlots:Math.max(scenario.deployment!.skillSlots,...templates.map(t=>t.skillSlotCapacity||2))}})});
}
