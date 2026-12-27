import type {InventoryStorage} from '../Inventory/InventoryPersistence';
export type AccountCondition = {kind:'storyCompleted'|'chapterCompleted'|'eventCompleted'|'sideQuestCompleted'|'heroOwned';id:string}|{kind:'accountLevel'|'castleLevel';min:number}|{kind:'heroStar'|'heroLevel';id:string;min:number}|{kind:'variableEquals';id:string;value:boolean|number}|{kind:'variableAtLeast';id:string;min:number}|{kind:'and'|'or';conditions:AccountCondition[]};
export interface AccountFacts {accountLevel?:number;castleLevel?:number;heroes:ReadonlyArray<{heroId:string;star:number;level?:number}>;}
export type AccountVariableDefinition = {id:string;name:string;description?:string;type:'boolean';defaultValue:boolean}|{id:string;name:string;description?:string;type:'number';defaultValue:number};
export const ACCOUNT_FACT_REGISTRY = Object.freeze([
 {id:'completedStories',name:'已完成主线',type:'idSet',source:'story'},
 {id:'completedSideQuests',name:'已完成支线',type:'idSet',source:'story'},
 {id:'completedEvents',name:'已完成事件',type:'idSet',source:'event'},
 {id:'accountLevel',name:'账号等级',type:'number',source:'account'},
 {id:'accountExperience',name:'当前等级账号经验',type:'number',source:'account'},
 {id:'completedChapters',name:'已完成章节',type:'idSet',source:'story'},
 {id:'castleLevel',name:'城堡等级',type:'number',source:'fortress'},
 {id:'heroes',name:'正式人物 / 星级 / 等级',type:'heroRoster',source:'hero'}
]);
export interface StoryGlobalEffects {events?:string[];variables?:Record<string,boolean|number>;}
export interface AccountExperienceReward {base:number;firstClear:number;}
export const DEFAULT_STORY_REWARD:AccountExperienceReward=Object.freeze({base:20,firstClear:80});
export interface BattleSettlement {attempt:number;nodeId:string;sideQuestId?:string;outcome:"victory"|"defeat"|"draw";experience:number;firstClear:boolean;}
export interface StoryProgress {accountLevel?:number;accountExperience?:number;nextBattleAttempt?:number;settlements?:BattleSettlement[];completedChapters?:string[];version:1;completedStories:string[];completedEvents:string[];completedSideQuests?:string[];variables?:Record<string,boolean|number>;}
export interface SideQuestDefinition {id:string;title:string;unlockConditions:AccountCondition[];contentReady?:boolean;sectionId?:string;}
export type SideQuestStatus='locked'|'available'|'completed'|'unimplemented';
const validValue=(v:unknown):v is boolean|number=>typeof v==='boolean'||typeof v==='number'&&Number.isSafeInteger(v);
export function validateVariableRegistry(definitions:readonly AccountVariableDefinition[]):void{
 if(!Array.isArray(definitions))throw Error('INVALID_VARIABLE_REGISTRY');const seen=new Set(ACCOUNT_FACT_REGISTRY.map(v=>v.id));
 for(const d of definitions){if(!d||!validId(d.id)||seen.has(d.id)||typeof d.name!=='string'||!d.name.trim()||!['boolean','number'].includes(d.type)||typeof d.defaultValue!==d.type||!validValue(d.defaultValue))throw Error('INVALID_VARIABLE_DEFINITION');seen.add(d.id);}
}
export function resolveAccountVariable(id:string,progress:StoryProgress,registry:readonly AccountVariableDefinition[]):boolean|number|undefined{
 const d=registry.find(v=>v.id===id);if(!d)return undefined;const v=progress.variables&&Object.prototype.hasOwnProperty.call(progress.variables,id)?progress.variables[id]:d.defaultValue;return typeof v===d.type&&validValue(v)?v:undefined;
}

const validId=(id:unknown):id is string=>typeof id==='string'&&/^[\w.:-]{1,128}$/.test(id);
const validMin=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=1;
export function meetsAccountConditions(conditions:readonly AccountCondition[],progress:StoryProgress,facts:AccountFacts,registry:readonly AccountVariableDefinition[]=[]):boolean {
 try{validateVariableRegistry(registry);}catch{return false;}
 const valid=(c:AccountCondition,depth:number):boolean=>{
  if(depth>12||!c||typeof c!=='object')return false;
  if(c.kind==='and'||c.kind==='or')return Array.isArray(c.conditions)&&c.conditions.length>0&&c.conditions.every(x=>valid(x,depth+1));
  switch(c.kind){
   case 'storyCompleted':case 'chapterCompleted':case 'eventCompleted':case 'sideQuestCompleted':case 'heroOwned':return validId(c.id);
   case 'variableEquals':return validId(c.id)&&validValue(c.value)&&registry.some(d=>d.id===c.id&&d.type===typeof c.value);
   case 'variableAtLeast':return validId(c.id)&&typeof c.min==='number'&&Number.isSafeInteger(c.min)&&registry.some(d=>d.id===c.id&&d.type==='number');
   case 'heroStar':case 'heroLevel':return validId(c.id)&&validMin(c.min);
   case 'accountLevel':case 'castleLevel':return validMin(c.min);
   default:return false;
  }
 };
 const evaluate=(c:AccountCondition):boolean=>{
  if(!c||typeof c!=='object')return false;
  switch(c.kind){
   case 'storyCompleted':return validId(c.id)&&progress.completedStories.includes(c.id);
   case 'chapterCompleted':return !!progress.completedChapters?.includes(c.id);
   case 'eventCompleted':return validId(c.id)&&progress.completedEvents.includes(c.id);
   case 'sideQuestCompleted':return !!progress.completedSideQuests?.includes(c.id);
   case 'variableEquals':return resolveAccountVariable(c.id,progress,registry)===c.value;
   case 'variableAtLeast':{const value=resolveAccountVariable(c.id,progress,registry);return typeof value==='number'&&value>=c.min;}
   case 'heroOwned':return validId(c.id)&&facts.heroes.some(h=>h.heroId===c.id);
   case 'and':return c.conditions.every(evaluate);
   case 'or':return c.conditions.some(evaluate);
   case 'heroLevel':return facts.heroes.some(h=>h.heroId===c.id&&validMin(h.level)&&h.level>=c.min);
   case 'heroStar':return validId(c.id)&&validMin(c.min)&&facts.heroes.some(h=>h.heroId===c.id&&h.star>=c.min);
   case 'accountLevel':return validMin(c.min)&&validMin(facts.accountLevel)&&facts.accountLevel>=c.min;
   case 'castleLevel':return validMin(c.min)&&validMin(facts.castleLevel)&&facts.castleLevel>=c.min;
   default:return false;
  }
 };
 return Array.isArray(conditions)&&conditions.every(c=>valid(c,0))&&conditions.every(evaluate);
}
/** Local demo account only. Online authority must supply its own facts and completion. */
export function sideQuestStatus(q:SideQuestDefinition,progress:StoryProgress,facts:AccountFacts,registry:readonly AccountVariableDefinition[]=[]):SideQuestStatus{
 if(progress.completedSideQuests?.includes(q.id))return 'completed';if(!meetsAccountConditions(q.unlockConditions,progress,facts,registry))return 'locked';return q.contentReady?'available':'unimplemented';
}
export class AccountStoryState {
 constructor(private storage:InventoryStorage,private key='ravenholdt.dev.accountStory.v1',private registry:readonly AccountVariableDefinition[]=[]){validateVariableRegistry(registry);}
 snapshot():StoryProgress {
  const raw=this.storage.read(this.key);if(raw===null)return {version:1,completedStories:[],completedEvents:[]};
  const p=JSON.parse(raw) as StoryProgress;
  if(!p||p.version!==1||![p.completedStories,p.completedEvents].every(a=>Array.isArray(a)&&a.every(validId)))throw Error('INVALID_ACCOUNT_STORY_STATE');
  if(p.completedSideQuests!==undefined&&(!Array.isArray(p.completedSideQuests)||!p.completedSideQuests.every(validId)))throw Error('INVALID_SIDE_QUEST_STATE');
  if(p.variables!==undefined&&(!p.variables||typeof p.variables!=='object'||Array.isArray(p.variables)||!Object.entries(p.variables).every(([id,v])=>validId(id)&&validValue(v))))throw Error('INVALID_ACCOUNT_VARIABLE_STATE');
  if(p.accountLevel!==undefined&&!validMin(p.accountLevel)||p.accountExperience!==undefined&&(!Number.isSafeInteger(p.accountExperience)||p.accountExperience<0||p.accountExperience>=100*(p.accountLevel??1)))throw Error('INVALID_ACCOUNT_EXPERIENCE');
  if(p.nextBattleAttempt!==undefined&&!validMin(p.nextBattleAttempt))throw Error('INVALID_BATTLE_ATTEMPT');
  if(p.completedChapters!==undefined&&(!Array.isArray(p.completedChapters)||!p.completedChapters.every(validId)))throw Error('INVALID_CHAPTER_STATE');
  if(p.settlements!==undefined&&(!Array.isArray(p.settlements)||new Set(p.settlements.map(r=>r.attempt)).size!==p.settlements.length||p.settlements.some(r=>!validMin(r.attempt)||r.attempt>=(p.nextBattleAttempt??1)||!validId(r.nodeId)||r.sideQuestId!==undefined&&!validId(r.sideQuestId)||!['victory','defeat','draw'].includes(r.outcome)||!Number.isSafeInteger(r.experience)||r.experience<0||typeof r.firstClear!=='boolean')))throw Error('INVALID_BATTLE_SETTLEMENT');
  return p;
 }
 /** Global single-player progression. Battle-local runtime units are never persisted here. */
 accountExperience():{level:number;experience:number;required:number}{const p=this.snapshot(),level=p.accountLevel??1;return {level,experience:p.accountExperience??0,required:100*level};}
 beginBattle():number{const p=this.snapshot(),id=p.nextBattleAttempt??1;if(id>=Number.MAX_SAFE_INTEGER)throw Error('BATTLE_ATTEMPT_OVERFLOW');p.nextBattleAttempt=id+1;this.storage.write(this.key,JSON.stringify(p));return id;}
 /** One atomic save of experience, first-clear and chapter completion; replaying an old battle save never awards twice. */
 settleBattle(attempt:number,nodeId:string,outcome:BattleSettlement['outcome'],reward:AccountExperienceReward=DEFAULT_STORY_REWARD,sideQuestId?:string,chapters:readonly {id:string;sectionIds:readonly string[]}[]=[] ,effects:StoryGlobalEffects={},sideLines:readonly {id:string;sectionIds:readonly string[]}[]=[]):BattleSettlement {
  const p=this.snapshot();if(!validMin(attempt)||attempt>=(p.nextBattleAttempt??1)||!validId(nodeId)||sideQuestId!==undefined&&!validId(sideQuestId)||!['victory','defeat','draw'].includes(outcome)||![reward.base,reward.firstClear].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000))throw Error('INVALID_STORY_SETTLEMENT');
  const existing=p.settlements?.find(r=>r.attempt===attempt);if(existing){if(existing.nodeId!==nodeId||existing.sideQuestId!==sideQuestId||existing.outcome!==outcome)throw Error('BATTLE_ATTEMPT_ALREADY_SETTLED');return existing;}
  const completed=sideQuestId?(p.completedSideQuests??=[]):p.completedStories,id=sideQuestId??nodeId,firstClear=outcome==='victory'&&!completed.includes(id);
  if(firstClear){completed.push(id);for(const event of effects.events??[]){if(!validId(event))throw Error('INVALID_COMPLETION_EVENT');if(!p.completedEvents.includes(event))p.completedEvents.push(event);}
   for(const [key,value] of Object.entries(effects.variables??{})){const def=this.registry.find(d=>d.id===key);if(!def||typeof value!==def.type||!validValue(value))throw Error('INVALID_COMPLETION_VARIABLE');p.variables={...p.variables,[key]:value};}}
  const experience=reward.base+(firstClear?reward.firstClear:0);let level=p.accountLevel??1,xp=(p.accountExperience??0)+experience;
  while(xp>=100*level){xp-=100*level;level++;}p.accountLevel=level;p.accountExperience=xp;
  for(const c of chapters)if(validId(c.id)&&c.sectionIds.length&&c.sectionIds.every(id=>p.completedStories.includes(id))){const list=p.completedChapters??=[];if(!list.includes(c.id))list.push(c.id);}
  // 支线（storylines）：节点完成后若整线节点齐了，补写线 id（供 sideQuestCompleted(lineId) 消费）；不写 completedStories/completedChapters。脏数据容错跳过，不阻断结算。
  if(sideQuestId)for(const line of sideLines){if(!line||!validId(line.id)||!Array.isArray(line.sectionIds)||!line.sectionIds.length||!line.sectionIds.every(validId))continue;const done=p.completedSideQuests??=[];if(line.sectionIds.every(id=>done.includes(id))&&!done.includes(line.id))done.push(line.id);}
  const receipt={attempt,nodeId,...(sideQuestId?{sideQuestId}:{}),outcome,experience,firstClear};(p.settlements??=[]).push(receipt);this.storage.write(this.key,JSON.stringify(p));return receipt;
 }
 reconcileChapters(chapters:readonly {id:string;sectionIds:readonly string[]}[]):void{const p=this.snapshot(),list=p.completedChapters??=[];let changed=false;for(const c of chapters){if(validId(c.id)&&c.sectionIds.length&&c.sectionIds.every(id=>p.completedStories.includes(id))&&!list.includes(c.id)){list.push(c.id);changed=true;}}if(changed)this.storage.write(this.key,JSON.stringify(p));}
 /** 支线整线补写（与 reconcileChapters 同款，记录在 completedSideQuests）：幂等、只增不减、无新字段。 */
 reconcileSideLines(lines:readonly {id:string;sectionIds:readonly string[]}[]):void{const p=this.snapshot(),done=p.completedSideQuests;if(!done)return;let changed=false;for(const line of lines){if(!line||!validId(line.id)||!Array.isArray(line.sectionIds)||!line.sectionIds.length||!line.sectionIds.every(validId))continue;if(line.sectionIds.every(id=>done.includes(id))&&!done.includes(line.id)){done.push(line.id);changed=true;}}if(changed)this.storage.write(this.key,JSON.stringify(p));}
 /** 纯剧情节点（仅支线 completionKind==='dialogue'）：只推进完成记录（completedSideQuests），不发放经验、不写 settlements/accountLevel/accountExperience，幂等。 */
 completeDialogueNode(nodeId:string,sideLineId?:string,sideLines:readonly {id:string;sectionIds:readonly string[]}[]=[]):void{
  if(!validId(nodeId))throw Error('INVALID_ACCOUNT_STORY_ID');
  if(sideLineId!==undefined&&!validId(sideLineId))throw Error('INVALID_ACCOUNT_STORY_ID');
  const p=this.snapshot();
  const target=sideLineId?(p.completedSideQuests??=[]):p.completedStories;
  if(!target.includes(nodeId))target.push(nodeId);
  if(sideLineId)for(const line of sideLines){if(!line||!validId(line.id)||!Array.isArray(line.sectionIds)||!line.sectionIds.length||!line.sectionIds.every(validId))continue;if(line.sectionIds.every(id=>target.includes(id))&&!target.includes(line.id))target.push(line.id);}
  this.storage.write(this.key,JSON.stringify(p));
 }
 private mark(field:'completedStories'|'completedEvents'|'completedSideQuests',id:string):void {
  if(!validId(id))throw Error('INVALID_ACCOUNT_STORY_ID');const p=this.snapshot();const list=p[field]??(p[field]=[]);if(list.includes(id))return;
  list.push(id);this.storage.write(this.key,JSON.stringify(p));
 }
 completeStory(id:string):void{this.mark('completedStories',id);}
 completeEvent(id:string):void{this.mark('completedEvents',id);}
 /** Only call from a trusted local gameplay completion handler, never authoring data or dialogue. */
 completeSideQuest(q:SideQuestDefinition,facts:AccountFacts):void{const status=sideQuestStatus(q,this.snapshot(),facts,this.registry);if(status==='completed')return;if(status!=='available')throw Error('SIDE_QUEST_NOT_AVAILABLE');this.mark('completedSideQuests',q.id);}
 setVariable(id:string,value:boolean|number):void{const d=this.registry.find(v=>v.id===id);if(!d||typeof value!==d.type||!validValue(value))throw Error('INVALID_ACCOUNT_VARIABLE');const p=this.snapshot();p.variables={...p.variables,[id]:value};this.storage.write(this.key,JSON.stringify(p));}

}
