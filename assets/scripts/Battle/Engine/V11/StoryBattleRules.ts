/** S3-2 deterministic offline scenario rules. Only committed engine events are observed. */
import type {BattleEventV11, ScenarioDefinitionV11, UnitRuntimeV11} from './Contracts';
import type { StoryOutcome, Cell, StoryCondition, StoryAction, StoryRuleEvent, StoryEnemyAI, StoryBattleRules, StoryRuleState } from '../StoryBattleContracts';
export type { StoryOutcome, Cell, StoryCondition, StoryAction, StoryRuleEvent, StoryEnemyAI, StoryBattleRules, StoryRuleState } from '../StoryBattleContracts';
export interface Observation {round:number;roundEnds:number;units:readonly UnitRuntimeV11[];events:readonly BattleEventV11[];interactions:readonly string[];playerTeamId:string;maxHp:(id:string)=>number;outcome?:StoryOutcome|null;}
const ID=/^[A-Za-z0-9._-]{1,100}$/;
const int=(n:unknown,min:number,max:number)=>Number.isSafeInteger(n)&&Number(n)>=min&&Number(n)<=max;
const fail=(m:string):never=>{throw Error('STORY_RULE_INVALID: '+m);};
const arr=(a:unknown):a is unknown[]=>Array.isArray(a);
export function validateStoryRules(s:ScenarioDefinitionV11, templateSkills?:ReadonlyMap<string,readonly string[]>):void {
 const r=s.storyRules;if(!r)return;
 const units=new Map(s.units.map(u=>[u.instanceId,u]));const ids=new Set([...units.keys(),...(s.deployment?.reserve||[]).map(u=>u.instanceId)]);
 const validCell=(c:Cell)=>!!c&&int(c.x,0,s.width-1)&&int(c.y,0,s.height-1);
 const free=(c:Cell)=>validCell(c)&&!s.blocked.some(p=>p.x===c.x&&p.y===c.y)&&!(s.interactables||[]).some(o=>!o.attachedUnitId&&o.position.x===c.x&&o.position.y===c.y);
 if(r.weather!==undefined&&!['none','rain'].includes(r.weather))fail('weather');
 if(r.version!==1||!int(r.maxRounds,1,1000))fail('version/maxRounds');
 for(const a of [r.fixedUnitIds,r.nonCombatantIds,r.dormantUnitIds])if(!arr(a)||new Set(a).size!==a.length||a.some(id=>!units.has(id)))fail('unit identity lists');
 if(r.nonCombatantIds.some(id=>!r.fixedUnitIds.includes(id))||r.dormantUnitIds.some(id=>!r.fixedUnitIds.includes(id)||r.nonCombatantIds.includes(id)))fail('fixed/noncombatant/dormant relationship');
 for(const [id,cells] of Object.entries(r.regions||{}))if(!ID.test(id)||!arr(cells)||!cells.length||cells.some(c=>!validCell(c)))fail('region '+id);
 for(const [id,c] of Object.entries(r.spawnPoints||{}))if(!ID.test(id)||!free(c))fail('spawn '+id);
 for(const [id,c] of Object.entries(r.cameraPoints||{}))if(!ID.test(id)||!validCell(c))fail('camera '+id);
 for(const [id,region] of Object.entries(r.escapeOnEnd||{}))if(!r.fixedUnitIds.includes(id)||units.get(id)?.teamId!=='blue'||!r.regions[region])fail('escape reference');
 for(const [id,level] of Object.entries(r.unitLevels||{}))if(!units.has(id)||!int(level,1,65))fail('unit level '+id);
 for(const [id,ai] of Object.entries(r.enemyAI||{})){if(!units.has(id)||units.get(id)!.teamId==='blue'||!ai||!['fixed','guard','area','pursuit'].includes(ai.kind))fail('enemyAI '+id);if((ai.kind==='guard'||ai.kind==='area')&&(!int(ai.alertRange,1,100)||!int(ai.chaseRange,0,100)))fail('enemyAI range '+id);}
 const cond=(c:StoryCondition,objective=false,depth=0)=>{
  if(depth>6)fail('condition nesting');
  if(!c||typeof c.kind!=='string')fail('condition');
  if('unitId'in c&&!ids.has(c.unitId))fail('unknown unit '+c.unitId);
  if(objective&&'unitId'in c&&!units.has(c.unitId))fail('objective cannot require optional account hero');
  if(objective&&!['unitWithdrawn','unitDefeated','unitAlive','unitEnterRegion','unitEnterTile','interaction','allEnemiesDefeated','surviveRounds','roundAtLeast'].includes(c.kind))fail('unsupported objective '+c.kind);
  switch(c.kind){case 'battleStart':case 'battleVictory':case 'battleDefeat':case 'battleDraw':case 'allEnemiesDefeated':break;
   case 'roundAtLeast':case 'surviveRounds':if(!int(c.round,1,1000))fail('round');break;
   case 'anyOf':if(!Array.isArray(c.conditions)||!c.conditions.length||c.conditions.length>32)fail('condition group');c.conditions.forEach(v=>{if(['battleVictory','battleDefeat','battleDraw'].includes(v?.kind))fail('terminal conditions must be top-level');cond(v,false,depth+1);});break;
   case 'unitDamaged':if(!ids.has(c.unitId)||(c.sourceUnitId!==undefined&&!ids.has(c.sourceUnitId)))fail('damage unit');break;
   case 'unitWithdrawn':case 'unitDefeated':case 'unitAlive':case 'unitHealed':if(!ids.has(c.unitId))fail('unit');break;
   case 'unitNear':if(!ids.has(c.unitId)||!ids.has(c.targetUnitId)||c.targetUnitId===c.unitId||!int(c.distance,1,100))fail('near reference');break;
   case 'hpBelow':if(!ids.has(c.unitId)||!int(c.percent,1,100))fail('hp threshold');break;
   case 'unitEnterRegion':if(!ids.has(c.unitId)||!r.regions?.[c.regionId])fail('region reference');break;
   case 'unitEnterTile':if(!ids.has(c.unitId)||!validCell(c.cell))fail('tile');break;
   case 'skillUsed':{const t=units.get(c.unitId)?.templateId||s.deployment?.reserve.find(u=>u.instanceId===c.unitId)?.templateId;if(!t||typeof c.skillId!=='string'||(templateSkills&&!templateSkills.get(t)?.includes(c.skillId)))fail('skill reference');break;}
   case 'interaction':if(!(s.interactables||[]).some(o=>o.actions.some(a=>o.id+':'+a.id===c.interactionId)))fail('interaction reference');break;
   default:fail('unknown condition');
  }
 };
 if(!arr(r.events)||r.events.length>128||!arr(r.victory)||!r.victory.length||!arr(r.defeat))fail('events/objectives');
 const seen=new Set<string>(),spawned=new Set<string>();
 for(const e of r.events){if(!e||!ID.test(e.id)||seen.has(e.id)||!int(e.priority??0,-1000,1000)||!int(e.maxTriggers??1,1,32)||e.presentationId!==undefined&&!ID.test(e.presentationId))fail('event');seen.add(e.id);cond(e.when);if(e.when.kind==='anyOf'&&(e.maxTriggers??1)!==1)fail('anyOf supports one-shot events only');
  if(e.mode!==undefined&&!['modal','bubble'].includes(e.mode)||e.cameraPointId!==undefined&&!r.cameraPoints?.[e.cameraPointId]||e.bubbleUnitId!==undefined&&!ids.has(e.bubbleUnitId))fail('presentation reference');
  if(['battleVictory','battleDefeat','battleDraw'].includes(e.when.kind)&&e.actions?.length)fail('terminal events are presentation only');
  if(e.actions!==undefined&&(!arr(e.actions)||e.actions.length>16))fail('actions');
  for(const a of e.actions||[]){if(!a||!units.has(a.unitId))fail('action unit');
   if(a.kind==='spawn'){if(!r.dormantUnitIds.includes(a.unitId)||spawned.has(a.unitId)||!r.spawnPoints?.[a.spawnId]||!['wait','nearest','cancel'].includes(a.policy)||!int(a.maxWaitRounds,0,100)||!int(a.radius??2,0,32)||(e.maxTriggers??1)!==1)fail('spawn action');spawned.add(a.unitId);}
   else if(a.kind==='withdraw'){if(!r.fixedUnitIds.includes(a.unitId))fail('withdraw fixed unit only');}else fail('action kind');
  }
 }
 for(const c of [...r.victory,...r.defeat])cond(c,true);
}
export function newStoryState():StoryRuleState{return {cursor:0,counts:{},latched:[],queue:[],pending:[],reached:[],deferred:[]};}
const same=(a:Cell,b:Cell)=>a.x===b.x&&a.y===b.y;
export function matchesStoryCondition(c:StoryCondition,o:Observation,r:StoryBattleRules,events=o.events):boolean{
 const u='unitId'in c?o.units.find(u=>u.unitId===c.unitId):undefined;
 switch(c.kind){
 case 'battleStart':return true;
 case 'battleVictory':return o.outcome==='victory';case 'battleDefeat':return o.outcome==='defeat';case 'battleDraw':return o.outcome==='draw';
 case 'roundAtLeast':return o.round>=c.round;
 case 'surviveRounds':return o.roundEnds>=c.round;
 case 'unitWithdrawn':return u?.storyPresence==='withdrawn';
 case 'unitDefeated':return !!u&&u.hp===0&&!u.storyPresence;
 case 'anyOf':return c.conditions.some(v=>matchesStoryCondition(v,o,r,events));
 case 'unitAlive':return !!u&&u.hp>0&&!u.storyPresence;
 case 'unitDamaged':return events.some(e=>e.type==='damage.applied'&&e.payload.targetUnitId===c.unitId&&(!c.sourceUnitId||e.payload.sourceUnitId===c.sourceUnitId)&&e.payload.hpLost>0);
 case 'unitHealed':return events.some(e=>e.type==='healing.applied'&&e.payload.targetUnitId===c.unitId&&e.payload.healed>0);
 case 'unitNear':{const t=o.units.find(v=>v.unitId===c.targetUnitId);return !!u&&!!t&&u.hp>0&&t.hp>0&&!u.storyPresence&&!t.storyPresence&&Math.abs(u.position.x-t.position.x)+Math.abs(u.position.y-t.position.y)<=c.distance;}
 case 'hpBelow':return !!u&&u.hp>0&&u.hp*100<o.maxHp(u.unitId)*c.percent;
 case 'unitEnterTile':case 'unitEnterRegion':{const cells=c.kind==='unitEnterTile'?[c.cell]:r.regions[c.regionId]||[];return events.some(e=>e.type==='unit.enter.tile'&&e.payload.unitId===c.unitId&&cells.some(p=>same(p,e.payload.to)));}
 case 'skillUsed':return events.some(e=>e.type==='skill.cast.started'&&e.actorUnitId===c.unitId&&e.payload.skillId===c.skillId);
 case 'interaction':return o.interactions.includes(c.interactionId);
 case 'allEnemiesDefeated':return !o.units.some(u=>u.teamId!==o.playerTeamId&&u.hp>0);
 }
}
/** Edge-triggered state predicates, event predicates consume only new committed events. */
export function collectStoryEvents(r:StoryBattleRules,s:StoryRuleState,o:Observation):StoryRuleEvent[]{
 const fresh=o.events.filter(e=>e.sequence>s.cursor);s.cursor=Math.max(s.cursor,...fresh.map(e=>e.sequence));
 const result:StoryRuleEvent[]=[];
 for(const e of r.events){const yes=matchesStoryCondition(e.when,o,r,fresh),was=s.latched.includes(e.id);
  const transient=['unitDamaged','unitHealed','unitEnterTile','unitEnterRegion','skillUsed'].includes(e.when.kind);
  if(yes&&(transient||!was)&&(s.counts[e.id]||0)<(e.maxTriggers??1)){s.counts[e.id]=(s.counts[e.id]||0)+1;result.push(e);}
  if(yes&&!was)s.latched.push(e.id);else if(!yes&&was)s.latched=s.latched.filter(id=>id!==e.id);
 }
 for(const [i,c] of [...r.victory,...r.defeat].entries())if(matchesStoryCondition(c,o,r,fresh)&&!s.reached.includes(String(i)))s.reached.push(String(i));
 return result.sort((a,b)=>(b.priority??0)-(a.priority??0));
}
export function storyOutcome(r:StoryBattleRules,s:StoryRuleState,o:Observation):StoryOutcome|null{
 const matched=(c:StoryCondition,i:number)=>['unitEnterRegion','unitEnterTile','interaction'].includes(c.kind)?s.reached.includes(String(i)):matchesStoryCondition(c,o,r,[]);
 if(r.defeat.some((c,i)=>matched(c,r.victory.length+i)))return 'defeat';
 if(r.victory.every((c,i)=>matched(c,i))&&!s.pending.length)return 'victory';
 if(!o.units.some(u=>u.teamId===o.playerTeamId&&u.hp>0&&!r.nonCombatantIds.includes(u.unitId)))return 'defeat';
 return o.round>r.maxRounds?'draw':null;
}
