/** Main-story UI scene orchestration. A selected node is NOT a game save or battle grant. */
import {JsonAsset,Node,resources,sys} from 'cc';
import {getOnlineFortressSession,isOnlineFortressRequired} from '../Fortress/Online/OnlineFortressGateway';
import {AccountStoryState,meetsAccountConditions,DEFAULT_STORY_REWARD,sideQuestStatus} from './AccountStoryState';
import type {AccountCondition,AccountFacts,AccountVariableDefinition,SideQuestDefinition,AccountExperienceReward,StoryGlobalEffects} from './AccountStoryState';
import {HeroDevelopmentAccountRH} from '../HeroState/HeroDevelopmentAccountRH';
import {StoryOnlineClient} from './StoryOnlineClient';
import {getStorySelection,previewStoryCatalog,setStorySelection,normalizeStorylines,describeConditions} from './StoryModel';
import type {AuthoredStoryline,NormalizedStoryline,StoryBook,StoryCatalog,StoryChapter,StoryCompletionKind,StoryLineState,StoryPhase,StoryScript,StoryScriptPack,StorySection,StoryStatus} from './StoryModel';
import {StorySelectView} from './StorySelectView';
import {StoryDialogueView} from './StoryDialogueView';
import {button,label,panel,ST_BG,ST_INK} from './StoryViewUtils';

interface AuthorCatalog {
 version:string;accountVariables?:AccountVariableDefinition[];sideQuests?:SideQuestDefinition[];storylines?:AuthoredStoryline[];books:Array<{id:string;title:string;chapters:Array<{id:string;index:number;title:string;sections:Array<{id:string;title:string;scriptId:string|null;battleScenarioId:string|null;unlockConditions?:AccountCondition[];accountExperience?:AccountExperienceReward;globalOnFirstClear?:StoryGlobalEffects}>}>}>;
}
const localStorageAdapter={read:(key:string)=>sys.localStorage.getItem(key),write:(key:string,value:string)=>sys.localStorage.setItem(key,value)};
export function localAccountStoryState(registry:readonly AccountVariableDefinition[]=[]):AccountStoryState {
 if(getOnlineFortressSession()||isOnlineFortressRequired())throw Error('STORY_OFFLINE_ONLY');
 return new AccountStoryState(localStorageAdapter,undefined,registry);
}
export const LOCAL_FORTRESS_SNAPSHOT_KEY='ravenholdt.local.fortress.v1';
function localFacts():AccountFacts {
 let castleLevel:number|undefined;try{const raw=sys.localStorage.getItem(LOCAL_FORTRESS_SNAPSHOT_KEY);if(raw){const level=JSON.parse(raw).fortress?.level;if(Number.isSafeInteger(level)&&level>=1)castleLevel=level;}}catch{}
 return {accountLevel:localAccountStoryState().accountExperience().level,castleLevel,heroes:new HeroDevelopmentAccountRH(localStorageAdapter).snapshot().roster.heroes.map(h=>({heroId:h.build.heroId,star:h.build.star,level:h.build.level}))};
}
function loadJSON<T>(key:string):Promise<T>{
 return new Promise((resolve,reject)=>resources.load(key,JsonAsset,(err,asset)=>{
   if(err||!asset)reject(Error('STORY_ASSET_MISSING: '+key));else resolve(asset.json as T);
 }));
}
/** 节点 → 所属支线（storylines 容器内）；主线段落返回 undefined。 */
function findStorylineSection(lines:readonly NormalizedStoryline[],nodeId:string):{line:NormalizedStoryline;section:NormalizedStoryline['chapters'][number]['sections'][number]}|undefined{
 for(const line of lines)for(const c of line.chapters)for(const s of c.sections)if(s.id===nodeId)return {line,section:s};
 return undefined;
}
function storylineNodeIds(line:NormalizedStoryline):string[]{return line.chapters.flatMap(c=>c.sections.map(s=>s.id));}
/** 锁定原因（§4.4 #3）：单条件且是「前置节完成」时给玩家可读的 `需先完成 <节标题>`，其它条件走 describeConditions。 */
function lockedPrerequisiteHint(conditions:readonly AccountCondition[],storyline:NormalizedStoryline,mainSections:ReadonlyArray<{id:string;title:string}>):string|undefined{
 if(!Array.isArray(conditions)||conditions.length!==1)return undefined;
 const c=conditions[0];if(!c||(c.kind!=='sideQuestCompleted'&&c.kind!=='storyCompleted'))return undefined;
 const title=storyline.chapters.flatMap(ch=>ch.sections).find(s=>s.id===c.id)?.title??mainSections.find(s=>s.id===c.id)?.title??c.id;
 return `需先完成 ${title}`;
}
export function completeLocalAccountEvent(id:string):void{localAccountStoryState().completeEvent(id);}
export async function settleLocalStoryBattle(nodeId:string,attempt:number,outcome:'victory'|'defeat'|'draw'){
 const authored=await loadJSON<AuthorCatalog>('story/story_catalog');
 const storylines=normalizeStorylines(authored);
 const sections=authored.books.flatMap(b=>b.chapters.flatMap(c=>c.sections));
 const line=findStorylineSection(storylines,nodeId);
 const section=sections.find(s=>s.id===nodeId)??line?.section;
 if(!section)throw Error('STORY_SECTION_MISSING');
 const q=authored.sideQuests?.find(q=>q.sectionId===nodeId);
 const sideNodes=new Set<string>([...(authored.sideQuests?.map(q=>q.sectionId).filter((id):id is string=>!!id)??[]),...storylines.flatMap(storylineNodeIds)]);
 const chapters=authored.books.flatMap(b=>b.chapters.map(c=>({id:c.id,sectionIds:c.sections.filter(s=>!sideNodes.has(s.id)).map(s=>s.id)})));
 // legacy sideQuests 传 quest id（保持旧语义/旧存档）；storylines 节点传节点 id 并附线级 sectionIds（整线齐了由 settleBattle 补写线 id）。
 const sideQuestId=q?.id??(line?nodeId:undefined);
 const sideLines=line?[{id:line.line.id,sectionIds:storylineNodeIds(line.line)}]:[];
 const account=localAccountStoryState(authored.accountVariables??[]);
 // §5.3 节级/线级 contentReady=false：未完成节点不结算、不发奖（已完成节点允许重玩结算，完成状态单调保留）。
 if(line){const progress=account.snapshot();const cleared=!!progress.completedSideQuests?.includes(nodeId)||progress.completedStories.includes(nodeId);if(!cleared&&(!line.line.contentReady||!line.section.contentReady))throw Error('STORY_CONTENT_NOT_READY');}
 return account.settleBattle(attempt,nodeId,outcome,section.accountExperience??DEFAULT_STORY_REWARD,sideQuestId,chapters,section.globalOnFirstClear,sideLines);
}
/** 纯剧情支线节点（completionKind==='dialogue'）本地完成：只记完成，不发经验、不写结算单。仅本地离线（localAccountStoryState 守卫）。 */
export async function completeLocalDialogueNode(nodeId:string):Promise<void>{
 const authored=await loadJSON<AuthorCatalog>('story/story_catalog');
 const storylines=normalizeStorylines(authored);
 const found=findStorylineSection(storylines,nodeId);
 if(!found)throw Error('STORY_SECTION_MISSING');
 if(found.section.completionKind!=='dialogue')throw Error('STORY_NOT_DIALOGUE_NODE');
 if(found.section.scriptId!==nodeId)throw Error('STORY_DIALOGUE_SCRIPT_MISSING');
 const line=found.line;
 const account=localAccountStoryState(authored.accountVariables??[]);
 if(!account.snapshot().completedSideQuests?.includes(nodeId)&&(!line.contentReady||!found.section.contentReady))throw Error('STORY_CONTENT_NOT_READY');
 account.completeDialogueNode(nodeId,line.id,[{id:line.id,sectionIds:storylineNodeIds(line)}]);
}
export async function loadStoryScript(nodeId:string):Promise<StoryScript|null>{
 const selection=getStorySelection();if(!selection||selection.nodeId!==nodeId)return null;
 const [catalog,pack]=await Promise.all([
   loadJSON<AuthorCatalog>('story/story_catalog'),loadJSON<StoryScriptPack>('story/dialogue_scripts')]);
 if(catalog.version!==pack.version||catalog.version!==selection.catalogVersion)throw Error('STORY_SCRIPT_VERSION_MISMATCH');
 const scripted=pack.scripts[nodeId];return scripted?.id===nodeId?scripted:null;
}
export async function showStorySelection(parent:Node,onBack:()=>void,onChooseScene:()=>void):Promise<StorySelectView>{
 const auth=getOnlineFortressSession();if(!auth&&isOnlineFortressRequired())throw Error('STORY_ONLINE_SESSION_REQUIRED');let catalog:StoryCatalog;let offline:Record<string,string>={};let experience:string|undefined;
 if(auth){catalog=await new StoryOnlineClient(auth).catalog();const xp=catalog.accountExperience;if(xp&&[xp.level,xp.experience,xp.required].every(Number.isSafeInteger)&&xp.level>0&&xp.experience>=0&&xp.required===100*xp.level&&xp.experience<xp.required)experience=`账号 Lv.${xp.level} · 经验 ${xp.experience}/${xp.required}`;}
 else{
   if(isOnlineFortressRequired())throw Error('STORY_LOGIN_REQUIRED');
   const authored=await loadJSON<AuthorCatalog>('story/story_catalog');
   catalog=previewStoryCatalog(authored);
   const storylines=normalizeStorylines(authored);
   const account=localAccountStoryState();const sideNodes=new Set(authored.sideQuests?.map(q=>q.sectionId));account.reconcileChapters(authored.books.flatMap(b=>b.chapters.map(c=>({id:c.id,sectionIds:c.sections.filter(s=>!sideNodes.has(s.id)).map(s=>s.id)}))));
   if(storylines.length)account.reconcileSideLines(storylines.map(l=>({id:l.id,sectionIds:storylineNodeIds(l)})));
   const progress=account.snapshot(),facts=localFacts();
   const sections=authored.books.flatMap(b=>b.chapters.flatMap(c=>c.sections));
   for(const b of catalog.books)for(const c of b.chapters)for(const s of c.sections){
    const rules=sections.find(x=>x.id===s.id)?.unlockConditions;
    s.status=progress.completedStories.includes(s.id)?'cleared':rules&&meetsAccountConditions(rules,progress,facts,authored.accountVariables??[])?'current':'locked';
   }
   // 硬约束：activeNodeId 只按主线 books 计算，且必须先于任何支线篇 push（否则主线推进游标会被支线污染）。
   catalog.activeNodeId=catalog.books.flatMap(b=>b.chapters.flatMap(c=>c.sections)).find(s=>s.status==='current')?.id??null;
   try{const m=await loadJSON<{version:number;scenarios:Record<string,string>}>('story/offline_battle_catalog');if(m.version===1)offline=m.scenarios;}catch{}
   for(const b of catalog.books)for(const c of b.chapters)for(const s of c.sections)s.battleReady=!!offline[s.id];
   const quests=authored.sideQuests??[],mapped=new Set(quests.map(q=>q.sectionId).filter(Boolean));
   const sideSections:StorySection[]=quests.filter(q=>q.sectionId).map(q=>{const id=q.sectionId!,status=sideQuestStatus(q,progress,facts,authored.accountVariables??[]);return {id,title:q.title,status:status==='completed'?'cleared':status==='available'||status==='unimplemented'?'current':'locked',hasDialogue:!!sections.find(s=>s.id===id)?.scriptId,battleReady:!!q.contentReady&&!!offline[id]};});
   for(const b of catalog.books)for(const c of b.chapters)c.sections=c.sections.filter(s=>!mapped.has(s.id));
   if(sideSections.length)catalog.books.push({id:'side',title:'支线任务',chapters:[{id:'side-all',index:0,title:'支线目录',sections:sideSections}]});
   for(const q of quests)if(q.sectionId&&!q.contentReady)delete offline[q.sectionId];
   // 支线故事线（storylines）：每条线合成 1 篇（book.id='line:'+lineId）。§5.3：线级 contentReady=false 整线不进篇列表（对玩家不可见）；线未开启时全部节 locked（仍显示，不删）。
   for(const line of storylines){
    if(!line.contentReady)continue;
    const nodes=line.chapters.flatMap(c=>c.sections);
    const cleared=(id:string)=>!!progress.completedSideQuests?.includes(id);
    const completed=nodes.length>0&&nodes.every(n=>cleared(n.id));
    const available=line.contentReady&&meetsAccountConditions(line.unlockConditions,progress,facts,authored.accountVariables??[]);
    const open=completed||available;
    const lineState:StoryLineState=completed?'completed':available?'available':'locked';
    const lineReason=lineState==='locked'?(describeConditions(line.unlockConditions)||undefined):undefined;
    const chapters:StoryChapter[]=line.chapters.map(c=>({id:c.id,index:c.index,title:c.title,sections:c.sections.map((n):StorySection=>{
     const status:StoryStatus=cleared(n.id)?'cleared':open&&n.contentReady&&meetsAccountConditions(n.unlockConditions,progress,facts,authored.accountVariables??[])?'current':'locked';
     // 节级 contentReady=false 未完成 → locked 且 lockedReason 留空（视图显示「🔒 内容制作中」）；其它锁定给前置节标题或 describeConditions。
     const reason=status==='locked'&&open&&n.contentReady?(lockedPrerequisiteHint(n.unlockConditions,line,sections)??(describeConditions(n.unlockConditions)||undefined)):undefined;
     return {id:n.id,title:n.title,status,hasDialogue:!!n.scriptId,completionKind:n.completionKind,contentReady:n.contentReady,battleReady:open&&n.contentReady&&n.completionKind!=='dialogue'&&!!offline[n.id],lockedReason:reason};
    })}));
    const book:StoryBook={id:'line:'+line.id,title:line.title,chapters,lineState,lockedReason:lineReason};
    catalog.books.push(book);
   }
   const xp=localAccountStoryState().accountExperience();experience=`账号 Lv.${xp.level} · 经验 ${xp.experience}/${xp.required}`;
 }
 return new StorySelectView(parent,catalog,async(section:StorySection)=>{
  if(section.status==='locked')throw Error('STORY_LOCKED');
  let scenarioId:string|null=null;
  if(auth){const a=await new StoryOnlineClient(auth).authorize(section.id);
   if(a.status!==section.status)throw Error('STORY_PROGRESS_CHANGED_REFRESH_CATALOG');
   scenarioId=a.scenarioId;
  }else scenarioId=offline[section.id]??null;
  setStorySelection({nodeId:section.id,scenarioId,status:section.status,catalogVersion:catalog.version,...(section.completionKind==='dialogue'?{completionKind:'dialogue' as StoryCompletionKind}:{})});
  onChooseScene();
 },onBack,experience);
}
export async function showStoryDialogue(parent:Node,phase:StoryPhase,onFinish:()=>void,outcome?:'victory'|'defeat'|'draw'|null):Promise<StoryDialogueView|null>{
 const selected=getStorySelection();if(!selected)return null;
 const script=await loadStoryScript(selected.nodeId);
 const lines=phase==='postBattle'&&outcome?(script?.postBattleResults?.[outcome]??script?.phases.postBattle??[]):script?.phases[phase]??[];
 if(!lines.length){onFinish();return null;}
 return new StoryDialogueView(parent,lines,phase,onFinish,script?.background);
}
export function showStoryBlock(parent:Node,message:string,goBack:()=>void):Node{
 const root=panel(parent,'StoryCombatNotAvailable',0,0,1540,650,ST_BG);
 label(root,'NoticeTitle','剧情关卡尚未具备正式战斗数据',0,120,1200,80,32,ST_INK);
 label(root,'NoticeBody',message,0,-16,1200,100,22,ST_INK);
 button(root,'BackToStory','返回主线选择',0,-183,290,60,goBack);
 return root;
}
