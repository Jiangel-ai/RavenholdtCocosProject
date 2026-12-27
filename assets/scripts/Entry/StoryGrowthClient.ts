/** A03-03: isolated reward preview, no grants or client-supplied prices. */
import {secureOnlineRequestId} from '../Fortress/Online/OnlineFortressGateway';
export const GROWTH_PREFIX='/v1/preview/story-growth-v1';
export type GrowthCommand={type:'useEssence';heroId:string;count:number}|{type:'ascend';heroId:string}|{type:'equip';heroId:string;equipmentId:string}|{type:'unequip'|'enhance';equipmentId:string};
export interface GrowthSnapshot {
    realmId:string;playerId:string;profileCreatedAt:number;rewardReleaseSha256:string;stateRevision:string;policyId:string;battleLocked:boolean;enhancementEnabled:false;
    heroes:{instanceId:string;templateId:string;level:number;star:number;experience:number}[];
    equipment:{instanceId:string;templateId:string;quality:string;enhancementLevel:number;equippedHeroId:string|null;usable:boolean;stats:number[]|null}[];
    items:{itemId:string;quantity:number}[];
    heroCatalog:{templateId:string;name:string;professionId:string}[];
    equipmentCatalog:{templateId:string;name:string;professions:string[];slot:string}[];
    essence:{id:string;xp:number};fragments:{id:string;costByCurrentStar:Record<string,number>};
}
export interface GrowthReceipt {requestId:string;realmId:string;policyId:string;revisionBefore:string;stateRevision:string;change:{type:string};}
type Wire=(path:string,body:object|null)=>Promise<Record<string,unknown>>;
type Storage={getItem(key:string):string|null;setItem(key:string,value:string):void};
type Pending={requestId:string;expectedRevision:string;command:GrowthCommand};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const rev=(v:unknown):v is string=>typeof v==='string'&&/^[1-9]\d{0,15}$/.test(v)&&Number.isSafeInteger(Number(v));
const integer=(v:unknown,min=0)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
const string=(v:unknown)=>typeof v==='string'&&v.length>0;
function command(v:unknown):v is GrowthCommand {
    if(!obj(v))return false;const t=v.type;
    if(t==='useEssence')return Object.keys(v).length===3&&id(v.heroId)&&integer(v.count,1);
    if(t==='ascend')return Object.keys(v).length===2&&id(v.heroId);
    if(t==='equip')return Object.keys(v).length===3&&id(v.heroId)&&id(v.equipmentId);
    return (t==='unequip'||t==='enhance')&&Object.keys(v).length===2&&id(v.equipmentId);
}
export function parseGrowth(d:Record<string,unknown>,realm:string):GrowthSnapshot{
    if(d.realmId!==realm||d.previewOnly!==true||d.productionEnabled!==false||d.enhancementEnabled!==false||!rev(d.playerId)||!integer(d.profileCreatedAt)||!rev(d.stateRevision)||!string(d.policyId)||typeof d.rewardReleaseSha256!=='string'||!/^[a-f0-9]{64}$/.test(d.rewardReleaseSha256)||typeof d.battleLocked!=='boolean'||!Array.isArray(d.heroes)||!Array.isArray(d.equipment)||!Array.isArray(d.items)||!Array.isArray(d.heroCatalog)||!Array.isArray(d.equipmentCatalog)||!obj(d.essence)||!string(d.essence.id)||!integer(d.essence.xp,1)||!obj(d.fragments)||!string(d.fragments.id)||!obj(d.fragments.costByCurrentStar))throw Error('GROWTH_SNAPSHOT_INVALID');
    if(!d.heroes.every(h=>obj(h)&&id(h.instanceId)&&string(h.templateId)&&integer(h.level,1)&&integer(h.star,1)&&integer(h.experience))||!d.equipment.every(e=>obj(e)&&id(e.instanceId)&&string(e.templateId)&&string(e.quality)&&integer(e.enhancementLevel)&&(e.equippedHeroId===null||id(e.equippedHeroId))&&typeof e.usable==='boolean'&&(e.stats===null||Array.isArray(e.stats)&&e.stats.length===4&&e.stats.every(n=>integer(n))))||!d.items.every(i=>obj(i)&&string(i.itemId)&&integer(i.quantity))||!d.heroCatalog.every(h=>obj(h)&&string(h.templateId)&&string(h.name)&&string(h.professionId))||!d.equipmentCatalog.every(e=>obj(e)&&string(e.templateId)&&string(e.name)&&string(e.slot)&&Array.isArray(e.professions)&&e.professions.every(string))||!Object.values(d.fragments.costByCurrentStar).every(n=>integer(n,1)))throw Error('GROWTH_SNAPSHOT_INVALID');
    return d as unknown as GrowthSnapshot;
}
export class GrowthRejected extends Error {constructor(public status:number,public code:string){super('GROWTH_REJECTED_'+status+'_'+code);}}
export class StoryGrowthClient {
    snapshot:GrowthSnapshot|null=null;private key='';private pending:Pending|null=null;private busy=false;
    constructor(private readonly realm:string,private readonly origin:string,private readonly call:Wire,private readonly store:Storage,private readonly uuid=secureOnlineRequestId){}
    get hasPending(){return !!this.pending;}
    private async exclusive<T>(fn:()=>Promise<T>):Promise<T>{if(this.busy)throw Error('GROWTH_BUSY');this.busy=true;try{return await fn();}finally{this.busy=false;}}
    private async load(){const s=parseGrowth(await this.call(GROWTH_PREFIX+'/snapshot',null),this.realm);
        const k='rh.growth.outbox.v1:'+JSON.stringify([this.origin,this.realm,s.playerId,s.profileCreatedAt,s.rewardReleaseSha256,s.policyId]);if(this.key&&this.key!==k)throw Error('GROWTH_IDENTITY_CHANGED');this.key=k;
        const raw=this.store.getItem(k);let p:Pending|null=null;if(raw){try{p=JSON.parse(raw);if(!p||!id(p.requestId)||!rev(p.expectedRevision)||!command(p.command)||Object.keys(p).length!==3)throw Error();}catch{throw Error('GROWTH_OUTBOX_CORRUPT');}}
        if(this.pending&&JSON.stringify(this.pending)!==JSON.stringify(p))throw Error('GROWTH_OUTBOX_CHANGED');this.pending=p;this.snapshot=s;return s;}
    refresh(){return this.exclusive(()=>this.load());}
    private persist(p:Pending){if(this.store.getItem(this.key))throw Error('GROWTH_OUTBOX_OCCUPIED');const raw=JSON.stringify(p);this.store.setItem(this.key,raw);if(this.store.getItem(this.key)!==raw)throw Error('GROWTH_OUTBOX_WRITE_FAILED');this.pending=p;}
    private clear(p:Pending){if(this.store.getItem(this.key)!==JSON.stringify(p))throw Error('GROWTH_OUTBOX_CHANGED');this.store.setItem(this.key,'');if(this.store.getItem(this.key))throw Error('GROWTH_OUTBOX_CLEAR_FAILED');this.pending=null;}
    private async submit(p:Pending):Promise<GrowthReceipt>{let d:Record<string,unknown>;try{d=await this.call(GROWTH_PREFIX+'/intent',p);}catch(e){if(e instanceof GrowthRejected&&[400,404,409].includes(e.status)){this.clear(p);this.snapshot=null;}throw e;}
        if(d.requestId!==p.requestId||d.realmId!==this.realm||d.policyId!==this.snapshot?.policyId||d.revisionBefore!==p.expectedRevision||!rev(d.stateRevision)||Number(d.stateRevision)!==Number(p.expectedRevision)+1||!obj(d.change)||d.change.type!==p.command.type)throw Error('GROWTH_RECEIPT_INVALID');
        this.clear(p);this.snapshot=null;return d as unknown as GrowthReceipt;}
    apply(c:GrowthCommand){return this.exclusive(async()=>{const old=this.snapshot;if(!old)throw Error('GROWTH_REFRESH_REQUIRED');const s=await this.load();if(this.pending)throw Error('GROWTH_RETRY_REQUIRED');if(s.stateRevision!==old.stateRevision)throw Error('GROWTH_REFRESH_REQUIRED');if(s.battleLocked)throw Error('GROWTH_BATTLE_LOCKED');if(!command(c)||c.type==='enhance')throw Error('GROWTH_COMMAND_UNAVAILABLE');const p={requestId:this.uuid(),expectedRevision:s.stateRevision,command:c};if(!id(p.requestId))throw Error('GROWTH_REQUEST_ID_INVALID');this.persist(p);return this.submit(p);});}
    retry(){return this.exclusive(async()=>{await this.load();if(!this.pending)throw Error('GROWTH_NO_PENDING');return this.submit(this.pending);});}
}
const names:Record<string,string>={'wood':'木材','stone':'石料','material':'建材','soul':'灵魂结晶','gold':'金币','rh.consumable.ember_soul_essence_large':'烬魂精露·大','rh.material.soulfeather.lorn':'洛恩·英魂铭羽','rh.equipment.sword_1h':'鸦纹单手剑','rh.equipment.round_shield':'灰铁小圆盾','rh.equipment.bow_2h':'暮鸦长弓','rh.equipment.heavy_armor':'守誓重甲','rh.equipment.chain_armor':'猎影链甲','rh.equipment.robe':'灰烛长袍','rh.equipment.earring':'渡鸦耳环'};
export const assetName=(key:string)=>Object.prototype.hasOwnProperty.call(names,key)?names[key]:key;
const qualityNames:Record<string,string>={common:'普通',uncommon:'优秀',rare:'稀有',legendary:'传说'};
export const qualityName=(key:string)=>Object.prototype.hasOwnProperty.call(qualityNames,key)?qualityNames[key]:key;
/** Actual credited receipt only, never configured probabilities or pool candidates. */
export function rewardRows(receipt:unknown):string[]{if(!obj(receipt))return [];const rows:string[]=[];
    if(obj(receipt.fortressProgress)&&receipt.fortressProgress.newlyUnlocked===true&&receipt.fortressProgress.unlocked===true)rows.push('要塞 · 已解锁（一级）');
    if(!obj(receipt.rewardBatch))return rows;const b=receipt.rewardBatch;
    const release=obj(receipt.rewardRelease)?receipt.rewardRelease:null;
    const participants=release&&obj(release.participants)?release.participants:{};
    const xp=release&&Array.isArray(release.heroXp)?release.heroXp:[];
    if(Array.isArray(b.heroReceipts))for(const r of b.heroReceipts){if(obj(r)&&obj(r.change)&&id(r.change.heroId)&&obj(r.change.before)&&obj(r.change.after)&&integer(r.change.before.level,1)&&integer(r.change.after.level,1)&&integer(r.change.before.experience)&&integer(r.change.after.experience)){
        const heroId=r.change.heroId,actor=Object.keys(participants).find(k=>participants[k]===heroId);
        const name=actor&&/^story\.0-[12]\.lorn$/.test(actor)?'洛恩':actor&&/^story\.0-[12]\.elia$/.test(actor)?'艾莉亚':'英雄 '+heroId.slice(0,8);
        const award=xp.find(x=>obj(x)&&x.heroId===heroId&&integer(x.amount,1));
        rows.push(`${name} · Lv.${r.change.before.level} → Lv.${r.change.after.level}${award?' · 获得经验 '+award.amount:''} · 当前经验 ${r.change.after.experience}`);
    }}
    if(obj(b.assetReceipt)&&Array.isArray(b.assetReceipt.changes))for(const a of b.assetReceipt.changes){if(obj(a)&&typeof a.templateId==='string'&&integer(a.delta,1)&&(a.kind==='stack'||a.kind==='equipmentGrant'||a.kind==='fortressResource'))rows.push(`${assetName(a.templateId)} ×${a.delta}${typeof a.quality==='string'?' · '+qualityName(a.quality):''}${typeof a.instanceId==='string'?' · '+a.instanceId.slice(0,8):''}`);}
    return rows;
}
