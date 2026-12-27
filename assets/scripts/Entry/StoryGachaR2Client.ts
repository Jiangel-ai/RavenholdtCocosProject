/** Local-test R2 only. All rolls and assets originate on the server. */
import {secureOnlineRequestId} from '../Fortress/Online/OnlineFortressGateway';
export const GACHA_R2='/v1/preview/gacha-r2';
export type Pool={id:string;version:string;kind:'standard'|'up'|'wish'|'newbie';open:boolean;misses:number;featuredNext:boolean;rates:{R:number;S:number;SR:number};featured:string[];wishOptions:string[];wishes:string[];locked:boolean;members:string[]};
export type Draft={draft_id:string;pool_id:string;hero_ids:string[];upgrades:boolean[]};
export type Draw={hero_id:string;rarity:'R'|'S'|'SR';converted:boolean;fragments:number;ten_upgrade:boolean};
export type Hero={id:string;name:string;rarity:'R'|'S'|'SR';owned:boolean;fragments:number;unlockCost:number};
export type Owned={instanceId:string;templateId:string;star:number;level:number;experience:number;previewStats:number[];bareStats:number[];available:boolean;battleReady:false};
export type Snapshot={realmId:string;playerId:string;profileCreatedAt:number;policySha256:string;stateRevision:string;battleLocked:boolean;tickets:number;universal:number;pools:Pool[];heroes:Hero[];ownedHeroes:Owned[];starCosts:Record<string,number>;newbie:{eligible:boolean;claimed:boolean;draft:Draft|null};teams:Record<string,string[]>;history:Receipt[];battleInheritanceEnabled:false};
type PoolRef={poolId:string;poolVersion:string};
export type Command=({type:'draw';count:1|10}|{type:'wish';heroes:string[]}|{type:'newbiePreview'}|{type:'newbieConfirm';draftId:string})&PoolRef|{type:'unlock';heroTemplateId:string}|{type:'ascend';heroId:string;universalCount:number}|{type:'team';mode:'story'|'expedition'|'pvp';slots:string[]};
export type Receipt={realmId:string;playerId:string;requestId:string;policySha256:string;stateRevision:string;type:Command['type'];draws:Draw[];detail:Record<string,unknown>;productionEnabled:false};
type Pending={requestId:string;expectedRevision:string;policySha256:string;command:Command};
type Storage={getItem(key:string):string|null;setItem(key:string,value:string):void};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const str=(x:unknown):x is string=>typeof x==='string'&&x.length>0;
const num=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const hex=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const rev=(x:unknown)=>typeof x==='string'&&/^[1-9]\d{0,15}$/.test(x)&&Number.isSafeInteger(Number(x));
const strings=(x:unknown):x is string[]=>Array.isArray(x)&&x.every(str);
const rarity=(x:unknown)=>['R','S','SR'].includes(x as string);
const bool=(x:unknown)=>typeof x==='boolean';
const four=(x:unknown)=>Array.isArray(x)&&x.length===4&&x.every(num);
const draft=(x:unknown)=>obj(x)&&str(x.draft_id)&&str(x.pool_id)&&strings(x.hero_ids)&&x.hero_ids.length===10&&Array.isArray(x.upgrades)&&x.upgrades.length===10&&x.upgrades.every(bool);
const draw=(x:unknown)=>obj(x)&&str(x.hero_id)&&rarity(x.rarity)&&bool(x.converted)&&num(x.fragments)&&bool(x.ten_upgrade);
function validCommand(c:unknown):c is Command{
    if(!obj(c)||!str(c.type))return false;const n=Object.keys(c).length;
    if(c.type==='unlock')return n===2&&str(c.heroTemplateId);
    if(c.type==='ascend')return n===3&&uuid(c.heroId)&&num(c.universalCount);
    if(c.type==='team')return n===3&&['story','expedition','pvp'].includes(c.mode as string)&&Array.isArray(c.slots)&&c.slots.every(uuid)&&c.slots.length<=4;
    if(!str(c.poolId)||!hex(c.poolVersion))return false;
    if(c.type==='draw')return n===4&&(c.count===1||c.count===10);
    if(c.type==='wish')return n===4&&strings(c.heroes)&&c.heroes.length>=1&&c.heroes.length<=2;
    if(c.type==='newbiePreview')return n===3;
    return c.type==='newbieConfirm'&&n===4&&str(c.draftId);
}
export function parseR2(d:Record<string,unknown>,realm:string):Snapshot{
    if(d.realmId!==realm||!rev(d.playerId)||!num(d.profileCreatedAt)||!rev(d.stateRevision)||!hex(d.policySha256)||d.previewOnly!==true||d.productionEnabled!==false||d.rosterApproved!==false||d.battleInheritanceEnabled!==false||!bool(d.battleLocked)||!num(d.tickets)||!num(d.universal)||!Array.isArray(d.pools)||!Array.isArray(d.heroes)||!Array.isArray(d.ownedHeroes)||!Array.isArray(d.history)||!obj(d.teams)||!obj(d.starCosts)||!obj(d.newbie))throw Error('GACHA_R2_SNAPSHOT_INVALID');
    if(!d.pools.every(p=>obj(p)&&str(p.id)&&hex(p.version)&&['standard','up','wish','newbie'].includes(p.kind as string)&&bool(p.open)&&num(p.misses)&&p.misses<=235&&bool(p.featuredNext)&&bool(p.locked)&&obj(p.rates)&&num(p.rates.R)&&num(p.rates.S)&&num(p.rates.SR)&&p.rates.R+p.rates.S+p.rates.SR===10000&&strings(p.featured)&&strings(p.wishOptions)&&strings(p.wishes)&&strings(p.members))||!d.heroes.every(h=>obj(h)&&str(h.id)&&str(h.name)&&rarity(h.rarity)&&bool(h.owned)&&num(h.fragments)&&num(h.unlockCost))||!d.ownedHeroes.every(h=>obj(h)&&uuid(h.instanceId)&&str(h.templateId)&&num(h.star)&&num(h.level)&&num(h.experience)&&four(h.previewStats)&&four(h.bareStats)&&bool(h.available)&&h.battleReady===false)||!Object.values(d.teams).every(x=>Array.isArray(x)&&x.every(uuid))||!Object.values(d.starCosts).every(num)||!bool(d.newbie.eligible)||!bool(d.newbie.claimed)||!(d.newbie.draft===null||draft(d.newbie.draft))||!d.history.every(x=>obj(x)&&Array.isArray(x.draws)&&x.draws.every(draw)&&str(x.type)&&obj(x.detail)))throw Error('GACHA_R2_SNAPSHOT_INVALID');return d as unknown as Snapshot;
}
export class GachaRejected extends Error{constructor(public status:number,code:string){super('GACHA_REJECTED_'+status+'_'+code);}}
export class StoryGachaR2Client{
    snapshot:Snapshot|null=null;last:Receipt|null=null;private key='';private pending:Pending|null=null;private busy=false;
    constructor(private realm:string,private origin:string,private call:(path:string,body:object|null)=>Promise<Record<string,unknown>>,private store:Storage,private newId=secureOnlineRequestId){}
    get hasPending(){return !!this.pending;}
    private async exclusive<T>(f:()=>Promise<T>){if(this.busy)throw Error('GACHA_BUSY');this.busy=true;try{return await f();}finally{this.busy=false;}}
    private async load(){const s=parseR2(await this.call(GACHA_R2+'/snapshot',null),this.realm);const k='rh.gacha.r2:'+JSON.stringify([this.origin,this.realm,s.playerId,s.profileCreatedAt,s.policySha256]);if(this.key&&this.key!==k)throw Error('GACHA_IDENTITY_CHANGED');this.key=k;const raw=this.store.getItem(k);let p:Pending|null=null;if(raw){try{p=JSON.parse(raw);if(!p||!uuid(p.requestId)||!rev(p.expectedRevision)||p.policySha256!==s.policySha256||!validCommand(p.command)||Object.keys(p).length!==4)throw Error();}catch{throw Error('GACHA_OUTBOX_CORRUPT');}}if(this.pending&&JSON.stringify(this.pending)!==JSON.stringify(p))throw Error('GACHA_OUTBOX_CHANGED');this.pending=p;this.snapshot=s;return s;}
    refresh(){return this.exclusive(()=>this.load());}
    private clear(p:Pending){if(this.store.getItem(this.key)!==JSON.stringify(p))throw Error('GACHA_OUTBOX_CHANGED');this.store.setItem(this.key,'');if(this.store.getItem(this.key))throw Error('GACHA_OUTBOX_CLEAR_FAILED');this.pending=null;}
    private async submit(p:Pending){let d:Record<string,unknown>;try{d=await this.call(GACHA_R2+'/intent',p);}catch(e){if(e instanceof GachaRejected&&[400,404,409].includes(e.status)){this.clear(p);this.snapshot=null;}throw e;}
        if(d.realmId!==this.realm||d.playerId!==this.snapshot?.playerId||d.requestId!==p.requestId||d.policySha256!==p.policySha256||d.type!==p.command.type||d.productionEnabled!==false||!rev(d.stateRevision)||Number(d.stateRevision)!==Number(p.expectedRevision)+1||!Array.isArray(d.draws)||!d.draws.every(draw)||!obj(d.detail))throw Error('GACHA_RECEIPT_INVALID');this.clear(p);this.last=d as unknown as Receipt;this.snapshot=null;return this.last;}
    apply(command:Command){return this.exclusive(async()=>{const old=this.snapshot;if(!old)throw Error('GACHA_REFRESH_REQUIRED');const s=await this.load();if(this.pending)throw Error('GACHA_RETRY_REQUIRED');if(old.stateRevision!==s.stateRevision||s.battleLocked)throw Error('GACHA_REFRESH_REQUIRED');if(!validCommand(command))throw Error('GACHA_COMMAND_INVALID');const p={requestId:this.newId(),expectedRevision:s.stateRevision,policySha256:s.policySha256,command};if(!uuid(p.requestId)||this.store.getItem(this.key))throw Error('GACHA_OUTBOX_OCCUPIED');const raw=JSON.stringify(p);this.store.setItem(this.key,raw);if(this.store.getItem(this.key)!==raw)throw Error('GACHA_OUTBOX_WRITE_FAILED');this.pending=p;return this.submit(p);});}
    retry(){return this.exclusive(async()=>{await this.load();if(!this.pending)throw Error('GACHA_NO_PENDING');return this.submit(this.pending);});}
}
