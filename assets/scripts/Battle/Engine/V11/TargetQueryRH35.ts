import type { AuthoritativeBattleV11 } from './AuthoritativeBattle';
import type { TargetQueryRH35, UnitRuntimeV11, CombatStatsV11 } from './Contracts';
export type TargetQueryReaderRH35 = Pick<AuthoritativeBattleV11,'getUnits'|'getStats'|'pack'|'getScenario'>;
export type QueryPointRH35 = {readonly x:number;readonly y:number};
export interface QueryBindingRH35 {readonly casterId:string; readonly selectedUnitId?:string|null; readonly selectedTile?:QueryPointRH35|null}
export interface QuerySelectionRH35 {readonly center:QueryPointRH35|null;readonly unitIds:readonly string[]}
const present=(u:UnitRuntimeV11|undefined):u is UnitRuntimeV11=>!!u&&u.hp>0&&!u.storyPresence;
const distance=(a:QueryPointRH35,b:QueryPointRH35,q:TargetQueryRH35)=>q.distanceMetric==='CHEBYSHEV'?Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y)):Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
const cmp=(a:number,b:number)=>a<b?-1:a>b?1:0;
const bigCmp=(a:bigint,b:bigint)=>a<b?-1:a>b?1:0;
const stringCmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
function matchTeam(c:UnitRuntimeV11,t:UnitRuntimeV11,team:TargetQueryRH35['team']):boolean {
    switch(team){case 'self':return c.unitId===t.unitId;case 'ally':return c.teamId===t.teamId&&c.unitId!==t.unitId;case 'friendly':return c.teamId===t.teamId;case 'enemy':return c.teamId!==t.teamId;case 'any':return true;}
}
function matches(reader:TargetQueryReaderRH35,q:TargetQueryRH35,c:UnitRuntimeV11,t:UnitRuntimeV11,stats:CombatStatsV11,center:QueryPointRH35):boolean {
    if(!present(t)||!matchTeam(c,t,q.team))return false;
    const d=distance(center,t.position,q);
    if(q.range&&(d<q.range.min||d>q.range.max))return false;
    if(q.hpRatioBp){const hp=BigInt(t.hp)*10000n,max=BigInt(stats.maxHp);if(hp<BigInt(q.hpRatioBp.min)*max||hp>BigInt(q.hpRatioBp.max)*max)return false;}
    const ids=new Set(t.effects.map(e=>e.effectId));
    if(q.effectsAll?.some(id=>!ids.has(id))||q.effectsNone?.some(id=>ids.has(id)))return false;
    const definitions=reader.pack.effects.filter(e=>ids.has(e.id));
    const tags=new Set(definitions.flatMap(e=>[...e.tags]));
    if(q.tagsAll?.some(tag=>!tags.has(tag))||q.tagsNone?.some(tag=>tags.has(tag)))return false;
    if(q.categoriesAll?.some(cat=>!definitions.some(e=>e.category===cat)))return false;
    return true;
}
/** Snapshot ordered IDs and center once per effect step. Never changes engine state. */
export function selectTargetsRH35(reader:TargetQueryReaderRH35,q:TargetQueryRH35,binding:QueryBindingRH35):QuerySelectionRH35 {
    const units=reader.getUnits(),c=units.find(u=>u.unitId===binding.casterId);
    if(!present(c))return {center:null,unitIds:[]};
    const selected=units.find(u=>u.unitId===binding.selectedUnitId);
    const anchor=q.anchor==='CASTER'?c.position:q.anchor==='SELECTED_UNIT'?(present(selected)?selected.position:null):binding.selectedTile;
    const scenario=reader.getScenario();
    if(!anchor||!Number.isSafeInteger(anchor.x)||!Number.isSafeInteger(anchor.y)||anchor.x<0||anchor.y<0||anchor.x>=scenario.width||anchor.y>=scenario.height)return {center:null,unitIds:[]};
    const center={x:anchor.x,y:anchor.y};
    const candidates=units.filter(present).map(u=>({u,stats:reader.getStats(u.unitId)})).filter(({u,stats})=>matches(reader,q,c,u,stats,center));
    candidates.sort((a,b)=>{
        for(const sort of q.sort){let n:number;
            switch(sort.key){
            case 'distance':n=cmp(distance(center,a.u.position,q),distance(center,b.u.position,q));break;
            case 'hp':n=cmp(a.u.hp,b.u.hp);break;
            case 'hpRatio':n=bigCmp(BigInt(a.u.hp)*BigInt(b.stats.maxHp),BigInt(b.u.hp)*BigInt(a.stats.maxHp));break;
            default:n=cmp(a.stats[sort.key],b.stats[sort.key]);break;
            }
            if(n)return sort.direction==='asc'?n:-n;
        }
        return stringCmp(a.u.unitId,b.u.unitId);
    });
    return {center,unitIds:candidates.slice(0,q.limit===null?candidates.length:q.limit).map(x=>x.u.unitId)};
}
/** Recheck live membership, never rerank or refill the original step selection. */
export function revalidateTargetRH35(reader:TargetQueryReaderRH35,q:TargetQueryRH35,binding:QueryBindingRH35,selection:QuerySelectionRH35,id:string):boolean {
    if(!selection.center||!selection.unitIds.includes(id))return false;
    const units=reader.getUnits(),c=units.find(u=>u.unitId===binding.casterId),t=units.find(u=>u.unitId===id);
    return present(c)&&present(t)&&matches(reader,q,c,t,reader.getStats(id),selection.center);
}
