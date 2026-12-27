import type {StoryPosition} from './StoryLayout';
import type {AccountCondition,AccountExperienceReward,StoryGlobalEffects} from './AccountStoryState';
/** Pure story data and phase interpreter. Story progress is NEVER saved here. */
export type StoryPhase = 'scene'|'preBattle'|'inBattle'|'postBattle';
export type StoryStatus = 'cleared'|'current'|'locked';
/** battle = 战斗结算（现状）；dialogue = 纯剧情节点（仅支线允许，不发经验）。缺省视为 battle。 */
export type StoryCompletionKind = 'battle'|'dialogue';
export type StoryLineState = 'locked'|'available'|'completed';
export interface StorySection { id:string; title:string; status:StoryStatus; hasDialogue:boolean; battleReady:boolean; completionKind?:StoryCompletionKind; lockedReason?:string; contentReady?:boolean; }
export interface StoryChapter { id:string; index:number; title:string; sections:StorySection[]; }
export interface StoryBook { id:string; title:string; chapters:StoryChapter[]; lineState?:StoryLineState; lockedReason?:string; }
export interface StoryCatalog {version:string; activeNodeId:string|null; books:StoryBook[];accountExperience?:{level:number;experience:number;required:number};}
import type { StoryCastCharacter, StoryACGKind, StoryACGEffect, StoryLine } from './StoryPresentationContracts';
export type { StoryCastCharacter, StoryACGKind, StoryACGEffect, StoryLine } from './StoryPresentationContracts';
import type {StoryCombatEvent} from './StoryCombatTriggers';
export interface StoryScript { id:string; background?:string; phases:Partial<Record<StoryPhase,StoryLine[]>>;
    combatEvents?:StoryCombatEvent[];
    preBattleNotice?:StoryLine[];
    postBattleResults?:Partial<Record<'victory'|'defeat'|'draw',StoryLine[]>>; }
export interface StoryScriptPack { version:string; scripts:Record<string,StoryScript>; }

/** 主线节点 id：既有 `\d+-\d+`（0-1 … 7-8），规则不变。 */
export const MAINLINE_NODE = /^\d+-\d+$/;
/** 支线节点 id（D7 语义化）：`side.<线名>.<n>`，如 side.ash-road.1；线名段 = 线 id 去 `line.` 前缀。 */
export const SIDE_NODE = /^side\.[a-z0-9]+(?:-[a-z0-9]+)*\.[1-9]\d*$/;
/** 可被选中的节点 id：主线号段 ∪ 语义化支线节点。setStorySelection 与 StageController 共用同一份。 */
export function isStoryNodeId(id:unknown):id is string{return typeof id==='string'&&(MAINLINE_NODE.test(id)||SIDE_NODE.test(id));}

/** Ephemeral scene handoff only: no progress, session secrets, rewards or server state. */
export interface StorySelection {nodeId:string;scenarioId:string|null;status:StoryStatus;catalogVersion:string;completionKind:StoryCompletionKind;}
let selection: StorySelection | null=null;
export function setStorySelection(value:{nodeId:string;scenarioId:string|null;status:StoryStatus;catalogVersion:string;completionKind?:StoryCompletionKind}):void {
    const completionKind:StoryCompletionKind=value.completionKind??'battle';
    if (!isStoryNodeId(value.nodeId) || value.status==='locked'||!value.catalogVersion||(completionKind!=='battle'&&completionKind!=='dialogue')) throw Error('STORY_INVALID_SELECTION');
    selection={...value,completionKind};
}
export function getStorySelection():Readonly<StorySelection>|null{return selection ? {...selection}:null;}
export function clearStorySelection():void{selection=null;}
export function normalizeStoryCatalog(raw:unknown):StoryCatalog{
    const obj=raw as StoryCatalog;
    if (!obj || typeof obj.version!=='string' || !Array.isArray(obj.books)) throw Error('STORY_CATALOG_INVALID');
    const seen=new Set<string>();
    for(const b of obj.books){
        if(!b.id||!Array.isArray(b.chapters))throw Error('STORY_CATALOG_INVALID');
        for(const c of b.chapters){
            if(!Array.isArray(c.sections))throw Error('STORY_CATALOG_INVALID');
            for(const s of c.sections){
                if(!MAINLINE_NODE.test(s.id)||seen.has(s.id)||!['cleared','current','locked'].includes(s.status))
                    throw Error('STORY_CATALOG_INVALID');
                seen.add(s.id);
            }
        }
    }
    if(!seen.has('0-1'))throw Error('STORY_CATALOG_INVALID');
    return obj;
}
export function previewStoryCatalog(content:{version:string;books:Array<{id:string;title:string;chapters:Array<{id:string;index:number;title:string;sections:Array<{id:string;title:string;scriptId?:string|null;battleScenarioId?:string|null}>}>}>}):StoryCatalog{
    // Explicit non-authoritative editor demo mode: only 0-1 is inspectable.
    return normalizeStoryCatalog({version:content.version,activeNodeId:'0-1',books:content.books.map(b=>({
        id:b.id,title:b.title,chapters:b.chapters.map(c=>({id:c.id,index:c.index,title:c.title,sections:c.sections.map(s=>({
            id:s.id,title:s.title,status:s.id==='0-1'?'current':'locked',hasDialogue:!!s.scriptId,battleReady:!!s.battleScenarioId
        }))}))}))});
}

/** Authored `storylines[]` shape (loose on read: unknown/bad nodes are skipped, never a full-screen throw). */
export interface AuthoredStorylineSection {id:string;title:string;scriptId?:string|null;battleScenarioId?:string|null;completionKind?:StoryCompletionKind;contentReady?:boolean;unlockConditions?:AccountCondition[];accountExperience?:AccountExperienceReward;globalOnFirstClear?:StoryGlobalEffects;}
export interface AuthoredStorylineChapter {id:string;index:number;title:string;sections:AuthoredStorylineSection[];}
export interface AuthoredStoryline {id:string;title:string;contentReady?:boolean;unlockConditions?:AccountCondition[];chapters:AuthoredStorylineChapter[];}
export interface NormalizedStorylineSection extends AuthoredStorylineSection {scriptId:string|null;battleScenarioId:string|null;completionKind:StoryCompletionKind;contentReady:boolean;unlockConditions:AccountCondition[];}
export interface NormalizedStoryline {id:string;title:string;contentReady:boolean;unlockConditions:AccountCondition[];chapters:Array<{id:string;index:number;title:string;sections:NormalizedStorylineSection[]}>;}
/** `storylines[]` → 运行时视图（§3.3/§4.2/§5.3）。宽松自检：非 `SIDE_NODE` 的节点、缺字段的线/章直接跳过；`storylines` 缺失返回 []。
 *  `contentReady` 逐级保留（缺省 true）：线级 `false` 的整线由 StageController 隐藏（不进篇列表）；节点级 `false` 保留在列表但运行时视为 locked（已完成状态单调保留）。 */
export function normalizeStorylines(authored:{storylines?:readonly AuthoredStoryline[]}|null|undefined):NormalizedStoryline[]{
    const raw=authored?.storylines;
    if(!Array.isArray(raw))return [];
    const seen=new Set<string>(),out:NormalizedStoryline[]=[];
    for(const line of raw){
        if(!line||typeof line.id!=='string'||!line.id||seen.has(line.id)||typeof line.title!=='string'||!line.title.trim()||!Array.isArray(line.chapters))continue;
        const chapters:NormalizedStoryline['chapters']=[];
        for(const c of line.chapters){
            if(!c||typeof c.id!=='string'||!c.id||typeof c.title!=='string'||!Array.isArray(c.sections))continue;
            const sections:NormalizedStorylineSection[]=[];
            for(const s of c.sections){
                if(!s||typeof s.id!=='string'||!SIDE_NODE.test(s.id)||seen.has(s.id)||typeof s.title!=='string'||!s.title.trim())continue;
                seen.add(s.id);
                sections.push({...s,id:s.id,title:s.title,scriptId:typeof s.scriptId==='string'?s.scriptId:null,battleScenarioId:typeof s.battleScenarioId==='string'?s.battleScenarioId:null,completionKind:s.completionKind==='dialogue'?'dialogue':'battle',contentReady:s.contentReady!==false,unlockConditions:Array.isArray(s.unlockConditions)?s.unlockConditions:[]});
            }
            if(sections.length)chapters.push({id:c.id,index:typeof c.index==='number'&&Number.isFinite(c.index)?c.index:chapters.length,title:c.title,sections});
        }
        if(!chapters.length)continue;
        seen.add(line.id);
        out.push({id:line.id,title:line.title,contentReady:line.contentReady!==false,unlockConditions:Array.isArray(line.unlockConditions)?line.unlockConditions:[],chapters});
    }
    return out;
}

/** 条件 DSL → UI 文案（纯函数；覆盖 `AccountCondition` 现有全部 kind，不新增 kind）。 */
export function describeConditions(conditions:readonly AccountCondition[]|undefined):string{
    if(!Array.isArray(conditions)||!conditions.length)return '';
    const one=(c:AccountCondition):string=>{
        if(!c||typeof c!=='object')return '未知条件';
        switch(c.kind){
            case 'storyCompleted':return `通关主线 ${c.id}`;
            case 'chapterCompleted':return `通关主线章节 ${c.id}`;
            case 'eventCompleted':return `完成事件 ${c.id}`;
            case 'sideQuestCompleted':return `已完成支线 ${c.id}`;
            case 'heroOwned':return `拥有角色 ${c.id}`;
            case 'accountLevel':return `账号等级达到 ${c.min} 级`;
            case 'castleLevel':return `城堡等级达到 ${c.min} 级`;
            case 'heroStar':return `角色 ${c.id} 星级达到 ${c.min}`;
            case 'heroLevel':return `角色 ${c.id} 等级达到 ${c.min}`;
            case 'variableEquals':return `变量 ${c.id} 为 ${String(c.value)}`;
            case 'variableAtLeast':return `变量 ${c.id} 不低于 ${c.min}`;
            case 'and':return c.conditions.map(one).join(' 且 ');
            case 'or':return `（${c.conditions.map(one).join(' 或 ')}）`;
            default:return '未知条件';
        }
    };
    return conditions.map(one).join(' 且 ');
}
/** Each phase has its own log; accessing later phases never leaks future dialogue. */
export class StoryDialogueFlow {
    private position=0;
    readonly history:StoryLine[]=[];
    constructor(readonly lines:ReadonlyArray<StoryLine>){}
    get current():StoryLine|null{return this.position<this.lines.length?this.lines[this.position]:null;}
    get finished():boolean{return this.current===null;}
    next():StoryLine|null{
        if(this.finished)return null;
        const line=this.lines[this.position++];this.history.push(line);
        return this.current;
    }
    skip():void{while(!this.finished)this.next();}
    get index():number{return this.position;}
}
