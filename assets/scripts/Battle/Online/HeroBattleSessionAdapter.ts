import type {BattleSessionPort,BattleIntent,BattlePreview,BattleCommitReceipt,BattleSessionUpdate,BattleSessionSubscribeOptions} from '../Session/BattleSessionPort';
import {cloneSessionDto,deepFreezeSessionDto} from '../Session/contracts/BattleSessionTypes';
import {TacticalV11SessionAdapter} from '../Session/TacticalV11SessionAdapter';
import {TacticalPlaytestControllerV11,type TacticalSaveV11} from '../Engine/V11/TacticalPlaytestController';
import type {BattleContentPackV11} from '../Engine/V11/Contracts';
import type {CandidateBattleIntent} from './OnlineBattleClient';
import {HeroBattlePreviewClient} from './HeroBattlePreviewClient';
/** Preview-only bridge. Local engine is used for projection and previews, never commits. */
export class HeroBattleSessionAdapter implements BattleSessionPort {
 readonly sessionId:string;
 private local:TacticalV11SessionAdapter;
 private host!:TacticalPlaytestControllerV11;
 getProjectedHost(){this.active();return this.host;}
 get commandInFlight(){return this.busy;}
 get needsRecovery(){return this.recovery||this.client.hasPending;}
 private listeners=new Set<(u:BattleSessionUpdate)=>void>();
 private pending=new Map<string,{intent:BattleIntent;valid:boolean;sequence:number}>();
 private serial=0;private busy=false;private disposed=false;private recovery=false;private sequence=0;
 private constructor(private client:HeroBattlePreviewClient,private pack:BattleContentPackV11,private build:string){this.sessionId=client.session!.sessionId;this.local=this.project();}
 static async open(client:HeroBattlePreviewClient){if(client.hasPending)await client.retry();await client.resume();const d=await client.content();return new HeroBattleSessionAdapter(client,d.pack as unknown as BattleContentPackV11,String(d.buildSha256));}
 private project(){const v=this.client.session;if(!v||v.sessionId!==this.sessionId||v.buildSha256!==this.build)throw Error('HERO_SESSION_MISMATCH');const h=TacticalPlaytestControllerV11.restore(this.pack,v.battle.state as unknown as TacticalSaveV11);if(h.scenarioId!=='hero.build.preview.v1'||h.getPhase()!==v.battle.phase||h.getOutcome()!==v.battle.outcome)throw Error('HERO_PROJECTION_MISMATCH');this.sequence=v.sequence;this.host=h;return new TacticalV11SessionAdapter(h,{sessionId:this.sessionId});}
 private active(){if(this.disposed)throw Error('HERO_SESSION_DISPOSED');}
 private ready(){this.active();if(this.busy||this.recovery||this.client.hasPending||this.client.session?.status!=='active'||this.client.session.sequence!==this.sequence)throw Error('HERO_SESSION_NOT_READY');}
 getReadModel(){this.active();return this.local.getReadModel();}
 async startBattle(){return this.getReadModel();}
 async preview(intent:BattleIntent):Promise<BattlePreview>{this.ready();const source=this.local,seq=this.sequence;const p=await source.preview(intent);this.ready();if(source!==this.local||seq!==this.sequence)throw Error('HERO_PREVIEW_STALE');source.cancelPreview(p.previewId);const previewId=`${this.sessionId}:hero:${++this.serial}`;this.pending.set(previewId,{intent:cloneSessionDto(intent),valid:p.valid,sequence:seq});if(this.pending.size>32)this.pending.delete(this.pending.keys().next().value!);return deepFreezeSessionDto({...p,previewId});}
 cancelPreview(id:string){this.pending.delete(id);}
 private receipt(status:BattleCommitReceipt['status'],reasonCode?:string):BattleCommitReceipt{const readModel=this.getReadModel();return deepFreezeSessionDto({status,accepted:status==='committed',reasonCode,revision:readModel.revision,readModel,eventBatch:null});}
 async commit(id:string){this.ready();const p=this.pending.get(id);this.pending.delete(id);if(!p||p.sequence!==this.sequence)return this.receipt('stale','PREVIEW_STALE');if(!p.valid)return this.receipt('rejected','PREVIEW_INVALID');const {kind,unitId,...options}=p.intent;return this.submit({type:'act',kind,unitId,options});}
 async endActivation(unitId:string){this.ready();return this.submit({type:'endHero',unitId});}
 private install(){this.active();const next=this.project();const old=this.local;this.local=next;old.dispose();this.pending.clear();const readModel=this.getReadModel();for(const f of [...this.listeners])try{f({kind:'state',reason:'battle.committed',readModel,checkpoint:{engineSequence:readModel.lastEventSequence,sessionSequence:0}});}catch{/* isolate UI */}return readModel;}
 private async submit(command:CandidateBattleIntent){this.busy=true;this.pending.clear();try{await this.client.action(command);this.install();return this.receipt('committed');}catch(e){this.recovery=true;if(this.disposed)throw e;return this.receipt('error',String(e));}finally{this.busy=false;}}
 async recover(){this.active();if(this.busy)throw Error('HERO_SESSION_BUSY');this.busy=true;try{if(this.client.hasPending)await this.client.retry();await this.client.resume();const r=this.install();this.recovery=false;return r;}catch(e){this.recovery=true;throw e;}finally{this.busy=false;}}
 subscribe(f:(u:BattleSessionUpdate)=>void,options?:BattleSessionSubscribeOptions){this.active();if(options?.afterEventSequence!==undefined)throw Error('HERO_CHECKPOINT_ONLY');this.listeners.add(f);return()=>this.listeners.delete(f);}
 dispose(){if(this.disposed)return;this.disposed=true;this.local.dispose();this.listeners.clear();this.pending.clear();}
}
