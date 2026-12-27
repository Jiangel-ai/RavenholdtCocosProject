/** Local-test transport only; never calculates battle outcomes. */
import type {CandidateBattleIntent,OnlineBattleState} from './OnlineBattleClient';
export const HERO_BATTLE_PREFIX='/v1/preview/hero-battle-v1';
type Storage={getItem(k:string):string|null;setItem(k:string,v:string):void};
export class HeroBattleRejected extends Error{constructor(public readonly status:number,code:string){super(code);}}
type Op='entry'|'pve-entry'|'audit'|'action'|'forfeit'|'settle';
type Pending={op:Op;body:Record<string,unknown>};
export type HeroBattleView={sessionId:string;mode?:'online'|'pve';sequence:number;status:'active'|'finished'|'forfeited'|'expired';buildSha256:string;expiresAt:number;rewardPolicy:string;battle:OnlineBattleState};
type Saved={session:HeroBattleView|null;pending:Pending|null;receipt?:Record<string,unknown>};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v);
function view(v:unknown):HeroBattleView{
 if(!obj(v)||!id(v.sessionId)||!Number.isSafeInteger(v.sequence)||Number(v.sequence)<0||Number(v.sequence)>256||!['active','finished','forfeited','expired'].includes(String(v.status))||typeof v.buildSha256!=='string'||! /^[a-f0-9]{64}$/.test(v.buildSha256)||!Number.isSafeInteger(v.expiresAt)||typeof v.rewardPolicy!=='string'||!obj(v.battle)||!obj(v.battle.state)||!['player','finished'].includes(String(v.battle.phase))||![null,'victory','defeat','draw'].includes(v.battle.outcome as never))throw Error('HERO_BATTLE_VIEW_INVALID');
 return v as unknown as HeroBattleView;
}
export class HeroBattlePreviewClient{
 private busy=false;
 constructor(private key:string,private store:Storage,private call:(path:string,body:object)=>Promise<Record<string,unknown>>,private uuid:()=>string){}
 private read():Saved{const raw=this.store.getItem(this.key);if(!raw)return {session:null,pending:null};const s=JSON.parse(raw);if(!obj(s)||!(s.session===null||view(s.session))||!(s.pending===null||(obj(s.pending)&&['entry','pve-entry','audit','action','forfeit','settle'].includes(String(s.pending.op))&&obj(s.pending.body))))throw Error('HERO_BATTLE_OUTBOX_INVALID');return s as Saved;}
 private write(s:Saved){const raw=JSON.stringify(s);this.store.setItem(this.key,raw);if(this.store.getItem(this.key)!==raw)throw Error('HERO_BATTLE_OUTBOX_WRITE_FAILED');}
 async content(){const s=this.read().session;if(!s)throw Error('HERO_BATTLE_NO_SESSION');const d=await this.call(HERO_BATTLE_PREFIX+'/content',{sessionId:s.sessionId});if(d.sessionId!==s.sessionId||d.buildSha256!==s.buildSha256||typeof d.packSha256!=='string'||!obj(d.pack)||this.read().session?.sessionId!==s.sessionId)throw Error('HERO_BATTLE_CONTENT_MISMATCH');return d;}
 saveCheckpoint(record:object){const s=this.session;if(s?.mode!=='pve'||s.status!=='active')throw Error('PVE_CHECKPOINT_INVALID');const raw=JSON.stringify(record),key=this.key+':checkpoint:'+s.sessionId;this.store.setItem(key,raw);if(this.store.getItem(key)!==raw)throw Error('PVE_CHECKPOINT_WRITE_FAILED');}
 loadCheckpoint(){const s=this.session;const raw=s&&this.store.getItem(this.key+':checkpoint:'+s.sessionId);return raw?JSON.parse(raw):undefined;}
 clearCheckpoint(){const s=this.session;if(s)this.store.setItem(this.key+':checkpoint:'+s.sessionId,'');}
 get session(){return this.read().session;}
 get hasPending(){return !!this.read().pending;}
 private async exclusive<T>(f:()=>Promise<T>){if(this.busy)throw Error('HERO_BATTLE_BUSY');this.busy=true;try{return await f();}finally{this.busy=false;}}
 private async send(s:Saved){const p=s.pending;if(!p)throw Error('HERO_BATTLE_NO_PENDING');const before=JSON.stringify(s);let d:Record<string,unknown>;try{d=await this.call(HERO_BATTLE_PREFIX+'/'+p.op,p.body);}catch(e){if(e instanceof HeroBattleRejected&&[400,404,409].includes(e.status)&&JSON.stringify(this.read())===before)this.write({session:s.session,pending:null});throw e;}if(JSON.stringify(this.read())!==before)throw Error('HERO_BATTLE_OUTBOX_CHANGED');if(p.op==='settle'||p.op==='audit'){if(d.sessionId!==p.body.sessionId||(p.op==='audit'&&d.outcome!==p.body.clientResult)||!['victory','defeat','draw'].includes(String(d.outcome))||!Array.isArray(d.heroXp)||typeof d.stateRevision!=='string')throw Error('HERO_BATTLE_RECEIPT_INVALID');this.write({session:s.session,pending:null,receipt:d});return d;}
 const next=view(d);if(p.op==='pve-entry'&&next.mode!=='pve')throw Error('PVE_MODE_MISMATCH');if(p.op!=='entry'&&p.op!=='pve-entry'&&(next.sessionId!==p.body.sessionId||next.buildSha256!==s.session?.buildSha256||next.sequence<(s.session?.sequence??0)))throw Error('HERO_BATTLE_SESSION_MISMATCH');if(p.op==='action'&&next.sequence<=Number(p.body.sequence))throw Error('HERO_BATTLE_SEQUENCE_INVALID');this.write({session:next,pending:null});return next;}
 private start(op:Op,body:(s:Saved)=>Record<string,unknown>){return this.exclusive(async()=>{const s=this.read();if(s.pending)throw Error('HERO_BATTLE_RETRY_REQUIRED');s.pending={op,body:body(s)};this.write(s);return this.send(s);});}
 entry(expectedRevision:string,mode:'online'|'pve'='online',deployment?:{x:number;y:number}[],stageId?:string){return this.start(mode==='pve'?'pve-entry':'entry',s=>{if(s.session?.status==='active'||! /^[1-9]\d*$/.test(expectedRevision))throw Error('HERO_BATTLE_ENTRY_INVALID');const requestId=this.uuid();if(!id(requestId))throw Error('HERO_BATTLE_ID_INVALID');return {requestId,expectedRevision,...(mode==='pve'&&deployment?{deployment}: {}),...(mode==='pve'&&stageId?{stageId}:{})};});}
 async progress(){return this.call(HERO_BATTLE_PREFIX+'/progress',{});}
 get receipt(){return this.read().receipt;}
 audit(record:{sessionId:string;buildSha256:string;commands:CandidateBattleIntent[];clientResult:string|null;state:object},content:Record<string,unknown>){return this.start('audit',s=>{
  if(s.session?.mode!=='pve'||s.session.sessionId!==record.sessionId||s.session.buildSha256!==record.buildSha256||content.sessionId!==record.sessionId||content.buildSha256!==record.buildSha256||!['victory','defeat','draw'].includes(String(record.clientResult))||record.commands.length<1||record.commands.length>256)throw Error('PVE_AUDIT_INVALID');
  for(const k of ['packSha256','engineSha256'])if(typeof content[k]!=='string'||! /^[a-f0-9]{64}$/.test(String(content[k])))throw Error('PVE_CONTENT_INVALID');
  return {sessionId:record.sessionId,buildSha256:record.buildSha256,packSha256:content.packSha256,engineSha256:content.engineSha256,commands:JSON.parse(JSON.stringify(record.commands)),clientResult:record.clientResult,clientState:record.state};
 });}
 action(command:CandidateBattleIntent){return this.start('action',s=>{if(s.session?.status!=='active'||s.session.mode==='pve')throw Error('HERO_BATTLE_NOT_ACTIVE');return {sessionId:s.session.sessionId,sequence:s.session.sequence,command};});}
 forfeit(){return this.start('forfeit',s=>{if(!s.session)throw Error('HERO_BATTLE_NO_SESSION');return {sessionId:s.session.sessionId};});}
 settle(){return this.start('settle',s=>{if(s.session?.status!=='finished')throw Error('HERO_BATTLE_NOT_FINISHED');return {sessionId:s.session.sessionId};});}
 retry(){return this.exclusive(()=>this.send(this.read()));}
 resume(){return this.exclusive(async()=>{const s=this.read();if(s.pending||!s.session)throw Error('HERO_BATTLE_RETRY_OR_ENTRY_REQUIRED');const next=view(await this.call(HERO_BATTLE_PREFIX+'/resume',{sessionId:s.session.sessionId}));if(next.sessionId!==s.session.sessionId||next.buildSha256!==s.session.buildSha256||next.sequence<s.session.sequence||JSON.stringify(this.read())!==JSON.stringify(s))throw Error('HERO_BATTLE_SESSION_MISMATCH');this.write({session:next,pending:null,receipt:s.receipt});return next;});}
}
