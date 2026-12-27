/** A03-04 joint local-test UI. Server owns all rules; persistent exact command outbox. */
import {secureOnlineRequestId} from '../Fortress/Online/OnlineFortressGateway';
import type {FortressCommand,FortressSnapshot} from '../Fortress/FortressContracts';
export const FORTRESS_PREVIEW='/v1/preview/story-fortress-v1/snapshot';
export const STARTER_CLAIM='/v1/preview/starter-tasks-v1/claim';
export type StarterTask={id:string;title:string;status:'locked'|'ready'|'claimed';prerequisites:string[];trigger:{kind:string;value:string|number};rewards:{kind:string;templateId:string;quantity:number;quality?:string}[]};
type StarterState={reviewSha256:string;stateRevision:string;playerId:string;realmId:string;tasks:StarterTask[];reserve:Record<string,number>;resources:Record<string,number>;battleLocked:boolean};
type TaskPending={requestId:string;expectedRevision:string;taskId:string;reviewSha256:string};
export const FORTRESS_WRITES:Record<FortressCommand['kind'],string>={upgrade:'/v1/fortress/upgrade',cancel:'/v1/fortress/upgrade/cancel',claim:'/v1/fortress/upgrade/claim',claimProduction:'/v1/fortress/production/claim',research:'/v1/fortress/tech/research',collect:'/v1/fortress/collect'};
export type FortressPreviewSnapshot={realmId:string;playerId:string;profileCreatedAt:number;jointManifestSha256:string;stateRevision:string;contentVersion:number;serverTime:number;unlocked:boolean;battleLocked:boolean;formationEnabled:false;starterTasks?:StarterState|null;snapshot:FortressSnapshot|null;resources:{id:string;name:string}[];buildings:{id:string;name:string;maxLevel:number;levels:{level:number;cost:Record<string,number>;buildDurationSec:number}[]}[];tech:{id:string;name:string;tier:number;requires:string[];cost:Record<string,number>;researchDurationSec:number;effect:string}[]};
type Wire=(path:string,body:object|null)=>Promise<{status:number;body:string}>;
type Store={getItem(k:string):string|null;setItem(k:string,v:string):void};
type Pending={requestId:string;expectedRevision:string;expectedContentVersion:number;cmd:FortressCommand};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const num=(v:unknown,min=0):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
const str=(v:unknown):v is string=>typeof v==='string'&&v.length>0;
const rev=(v:unknown):v is string=>typeof v==='string'&&/^[1-9]\d{0,15}$/.test(v)&&Number.isSafeInteger(Number(v));
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const cost=(v:unknown)=>obj(v)&&Object.values(v).every(x=>num(x));
function command(v:unknown):v is FortressCommand{if(!obj(v))return false;const k=v.kind;if(k==='upgrade'||k==='research')return Object.keys(v).length===2&&str(v[k==='upgrade'?'buildingId':'techId']);if(k==='cancel'||k==='claim')return Object.keys(v).length===2&&num(v.queueId,1);return (k==='collect'||k==='claimProduction')&&Object.keys(v).length===1;}
export function parseFortress(d:unknown,realm:string):FortressPreviewSnapshot{
    if(!obj(d)||d.realmId!==realm||d.previewOnly!==true||d.productionEnabled!==false||d.formationEnabled!==false||!rev(d.playerId)||!num(d.profileCreatedAt)||!rev(d.stateRevision)||!num(d.contentVersion)||!num(d.serverTime)||typeof d.jointManifestSha256!=='string'||!/^[a-f0-9]{64}$/.test(d.jointManifestSha256)||typeof d.unlocked!=='boolean'||typeof d.battleLocked!=='boolean'||!Array.isArray(d.resources)||!Array.isArray(d.buildings)||!Array.isArray(d.tech))throw Error('FORTRESS_PREVIEW_INVALID');
    if(!d.resources.every(r=>obj(r)&&str(r.id)&&str(r.name))||!d.buildings.every(b=>obj(b)&&str(b.id)&&str(b.name)&&num(b.maxLevel,1)&&Array.isArray(b.levels)&&b.levels.every(l=>obj(l)&&num(l.level,1)&&cost(l.cost)&&num(l.buildDurationSec)))||!d.tech.every(t=>obj(t)&&str(t.id)&&str(t.name)&&num(t.tier,1)&&Array.isArray(t.requires)&&t.requires.every(str)&&cost(t.cost)&&num(t.researchDurationSec)&&typeof t.effect==='string'))throw Error('FORTRESS_CATALOG_INVALID');
    const s=d.snapshot;if(!d.unlocked){if(s!==null)throw Error('FORTRESS_PREVIEW_INVALID');}else if(!obj(s)||!obj(s.fortress)||!num(s.fortress.level,1)||!num(s.fortress.version,1)||!num(s.fortress.lastSettledAt)||!cost(s.resources)||!cost(s.storageCap)||!num(s.capOfflineH)||!obj(s.queueSlots)||!num(s.queueSlots.total,1)||!Array.isArray(s.buildings)||!s.buildings.every(b=>obj(b)&&str(b.buildingId)&&num(b.level,1))||!Array.isArray(s.buildQueue)||!s.buildQueue.every(q=>obj(q)&&num(q.queueId,1)&&(q.taskType===0||q.taskType===1)&&(q.status===0||q.status===1||q.status===2||q.status===3)&&num(q.completeAt)&&num(q.startedAt)&&num(q.targetLevel)&&(q.buildingId===null||str(q.buildingId))&&(q.techId==null||str(q.techId))&&(q.cancelRefundRate===1||q.cancelRefundRate===.6))||!obj(s.tech)||!Array.isArray(s.tech.done)||!s.tech.done.every(str)||!Array.isArray(s.tech.researching)||!s.tech.researching.every(x=>obj(x)&&str(x.techId)&&num(x.completeAt)))throw Error('FORTRESS_SNAPSHOT_INVALID');
    const st=d.starterTasks;
    if(st!=null&&(!obj(st)||st.previewOnly!==true||st.productionEnabled!==false||st.realmId!==realm||st.playerId!==d.playerId||st.stateRevision!==d.stateRevision||st.battleLocked!==d.battleLocked||typeof st.reviewSha256!=='string'||!/^[a-f0-9]{64}$/.test(st.reviewSha256)||!cost(st.reserve)||!cost(st.resources)||!Array.isArray(st.tasks)||st.tasks.length>50||!st.tasks.every(t=>obj(t)&&str(t.id)&&str(t.title)&&['locked','ready','claimed'].includes(String(t.status))&&Array.isArray(t.prerequisites)&&t.prerequisites.every(str)&&obj(t.trigger)&&str(t.trigger.kind)&&(str(t.trigger.value)||num(t.trigger.value))&&Array.isArray(t.rewards)&&t.rewards.every(r=>obj(r)&&str(r.kind)&&str(r.templateId)&&num(r.quantity,1)))))throw Error('STARTER_SNAPSHOT_INVALID');
    return d as unknown as FortressPreviewSnapshot;
}
function envelope(r:{status:number;body:string}){let d:unknown;try{d=JSON.parse(r.body);}catch{throw Error('FORTRESS_RESULT_UNKNOWN');}if(!obj(d)||!num(d.code)||typeof d.msg!=='string')throw Error('FORTRESS_RESULT_UNKNOWN');return d as Record<string,unknown>&{code:number;msg:string};}
export class StoryFortressClient{
    snapshot:FortressPreviewSnapshot|null=null;private key='';private pending:Pending|null=null;private taskPending:TaskPending|null=null;private busy=false;
    constructor(private realm:string,private origin:string,private wire:Wire,private store:Store,private makeId=secureOnlineRequestId){}
    get hasPending(){return !!this.pending||!!this.taskPending;}
    private async exclusive<T>(f:()=>Promise<T>){if(this.busy)throw Error('FORTRESS_BUSY');this.busy=true;try{return await f();}finally{this.busy=false;}}
    private async load(){const r=await this.wire(FORTRESS_PREVIEW,null),e=envelope(r);if(r.status!==200||e.code!==0)throw Error('FORTRESS_HTTP_'+r.status+'_CODE_'+e.code);const s=parseFortress(e.data,this.realm);
        const key='rh.fortress.outbox.v1:'+JSON.stringify([this.origin,this.realm,s.playerId,s.profileCreatedAt,s.jointManifestSha256,s.contentVersion,...(s.starterTasks?[s.starterTasks.reviewSha256]:[])]);if(this.key&&key!==this.key)throw Error('FORTRESS_IDENTITY_CHANGED');this.key=key;
        const raw=this.store.getItem(key);let p:Pending|null=null;if(raw){try{p=JSON.parse(raw);if(!p||Object.keys(p).length!==4||!uuid(p.requestId)||!rev(p.expectedRevision)||p.expectedContentVersion!==s.contentVersion||!command(p.cmd))throw Error();}catch{throw Error('FORTRESS_OUTBOX_CORRUPT');}}
        if(this.pending&&JSON.stringify(this.pending)!==JSON.stringify(p))throw Error('FORTRESS_OUTBOX_CHANGED');this.pending=p;
        const taskRaw=this.store.getItem(key+':task');let tp:TaskPending|null=null;
        if(taskRaw){try{tp=JSON.parse(taskRaw);if(!tp||Object.keys(tp).length!==4||!uuid(tp.requestId)||!rev(tp.expectedRevision)||!str(tp.taskId)||tp.reviewSha256!==s.starterTasks?.reviewSha256)throw Error();}catch{throw Error('STARTER_OUTBOX_CORRUPT');}}
        if(this.taskPending&&JSON.stringify(this.taskPending)!==JSON.stringify(tp))throw Error('STARTER_OUTBOX_CHANGED');this.taskPending=tp;
        if(p&&tp)throw Error('FORTRESS_MULTIPLE_PENDING');this.snapshot=s;return s;}
    refresh(){return this.exclusive(()=>this.load());}
    private persist(p:Pending){if(this.store.getItem(this.key))throw Error('FORTRESS_OUTBOX_OCCUPIED');const raw=JSON.stringify(p);this.store.setItem(this.key,raw);if(this.store.getItem(this.key)!==raw)throw Error('FORTRESS_OUTBOX_WRITE_FAILED');this.pending=p;}
    private clear(p:Pending){if(this.store.getItem(this.key)!==JSON.stringify(p))throw Error('FORTRESS_OUTBOX_CHANGED');this.store.setItem(this.key,'');if(this.store.getItem(this.key))throw Error('FORTRESS_OUTBOX_CLEAR_FAILED');this.pending=null;this.snapshot=null;}
    private async submit(p:Pending){const r=await this.wire(FORTRESS_WRITES[p.cmd.kind],p),e=envelope(r),d=e.data;
        if(obj(d)&&d.requestId===p.requestId&&d.code===e.code&&rev(d.stateRevision)&&typeof d.replayed==='boolean'&&d.retryable===false&&obj(d.snapshot)&&((r.status===200&&e.code===0)||(r.status>=400&&r.status<500&&e.code!==0))){
            if(e.code===0&&Number(d.stateRevision)<Number(p.expectedRevision)+1)throw Error('FORTRESS_RESULT_UNKNOWN');
            this.clear(p);if(e.code!==0)throw Error('FORTRESS_BUSINESS_'+e.code);return d;
        }
        // Only explicit pre-write rejections known to occur AFTER idempotency lookup are terminal.
        if(r.status===409&&d===null&&['CONFLICT_VERSION','CONTENT_VERSION_MISMATCH','BATTLE_BUILD_LOCKED','STARTER_RESERVE_PROTECTED'].includes(e.msg)){this.clear(p);throw Error(e.msg);}
        throw Error('FORTRESS_RESULT_UNKNOWN_HTTP_'+r.status);}
    apply(cmd:FortressCommand){return this.exclusive(async()=>{const old=this.snapshot;if(!old)throw Error('FORTRESS_REFRESH_REQUIRED');const s=await this.load();if(this.hasPending)throw Error('FORTRESS_RETRY_REQUIRED');if(s.stateRevision!==old.stateRevision)throw Error('FORTRESS_REFRESH_REQUIRED');if(!s.unlocked||s.battleLocked||!command(cmd))throw Error('FORTRESS_COMMAND_UNAVAILABLE');const p={requestId:this.makeId(),expectedRevision:s.stateRevision,expectedContentVersion:s.contentVersion,cmd};if(!uuid(p.requestId))throw Error('FORTRESS_REQUEST_ID_INVALID');this.persist(p);return this.submit(p);});}
    private clearTask(p:TaskPending){const k=this.key+':task';if(this.store.getItem(k)!==JSON.stringify(p))throw Error('STARTER_OUTBOX_CHANGED');this.store.setItem(k,'');if(this.store.getItem(k))throw Error('STARTER_OUTBOX_CLEAR_FAILED');this.taskPending=null;this.snapshot=null;}
    private async submitTask(p:TaskPending){const r=await this.wire(STARTER_CLAIM,p),e=envelope(r),d=e.data;
        if(r.status===200&&e.code===0&&obj(d)&&d.requestId===p.requestId&&d.taskId===p.taskId&&d.reviewSha256===p.reviewSha256&&d.previewOnly===true&&d.productionEnabled===false&&rev(d.stateRevision)&&Number(d.stateRevision)===Number(p.expectedRevision)+1){this.clearTask(p);return d;}
        if(r.status===409&&d===null&&['CONFLICT_VERSION','BATTLE_BUILD_LOCKED','STARTER_TASK_ALREADY_CLAIMED','STARTER_TASK_NOT_READY'].includes(e.msg)){this.clearTask(p);throw Error(e.msg);}
        throw Error('STARTER_RESULT_UNKNOWN_HTTP_'+r.status);}
    claimTask(taskId:string){return this.exclusive(async()=>{const old=this.snapshot;if(!old)throw Error('FORTRESS_REFRESH_REQUIRED');const s=await this.load();if(this.hasPending)throw Error('FORTRESS_RETRY_REQUIRED');if(s.stateRevision!==old.stateRevision)throw Error('FORTRESS_REFRESH_REQUIRED');if(!s.starterTasks||s.battleLocked||!s.starterTasks.tasks.some(t=>t.id===taskId&&t.status==='ready'))throw Error('STARTER_TASK_UNAVAILABLE');const p={requestId:this.makeId(),expectedRevision:s.stateRevision,taskId,reviewSha256:s.starterTasks.reviewSha256};if(!uuid(p.requestId))throw Error('FORTRESS_REQUEST_ID_INVALID');const k=this.key+':task',raw=JSON.stringify(p);if(this.store.getItem(k)||this.store.getItem(this.key))throw Error('FORTRESS_OUTBOX_OCCUPIED');this.store.setItem(k,raw);if(this.store.getItem(k)!==raw)throw Error('STARTER_OUTBOX_WRITE_FAILED');this.taskPending=p;return this.submitTask(p);});}
    retry(){return this.exclusive(async()=>{await this.load();if(this.taskPending)return this.submitTask(this.taskPending);if(!this.pending)throw Error('FORTRESS_NO_PENDING');return this.submit(this.pending);});}
}
