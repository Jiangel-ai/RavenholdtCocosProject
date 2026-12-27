import type { BattleSessionPort, BattleIntent, BattleReadModel, BattlePreview, BattleCommitReceipt, BattleSessionUpdate, BattleSessionSubscribeOptions, BattleEventBatch } from '../Session/contracts/BattleSessionTypes';
import { cloneSessionDto, deepFreezeSessionDto } from '../Session/contracts/BattleSessionTypes';
import { TacticalV11SessionAdapter } from '../Session/TacticalV11SessionAdapter';
import { TacticalPlaytestControllerV11, type TacticalSaveV11 } from '../Engine/V11/TacticalPlaytestController';
import type { BattleContentPackV11 } from '../Engine/V11/Contracts';
import { OnlineBattleClient, type PresentationCursor, type PresentationRecord, type OnlineBattleState, type BattleSessionView, type BattleIntent as WireIntent, type CandidateBattleIntent } from './OnlineBattleClient';

const same=(a:PresentationCursor,b:PresentationCursor)=>a.step===b.step&&a.engineSequence===b.engineSequence&&a.sessionSequence===b.sessionSequence;
// JSON DTOs only: canonicalize key order for comparisons against committed snapshots.
const canonical=(v:unknown):string=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const valid=(c:PresentationCursor)=>!!c&&[c.step,c.engineSequence,c.sessionSequence].every(n=>Number.isSafeInteger(n)&&n>=0);
/** Verify a contiguous committed command stream. Engine sequences can contain gaps (Change records). */
export function validatePresentationRecord(r:PresentationRecord, prior:PresentationCursor, sessionId:string):PresentationCursor {
    const {fromCursor:a,toCursor:b,batch}=r;
    if(!valid(a)||!valid(b)||!same(a,prior)||b.step!==a.step+1||batch.sessionId!==sessionId||batch.batchId!==`${sessionId}:step:${b.step}`)throw Error('PRESENTATION_BATCH_GAP');
    let e=a.engineSequence,s=a.sessionSequence;const ids=new Set<string>();
    for(const event of batch.engineEvents){if(!Number.isSafeInteger(event.sequence)||event.sequence<=e||ids.has(event.eventId))throw Error('PRESENTATION_ENGINE_ORDER');e=event.sequence;ids.add(event.eventId);}
    const er=batch.engineEvents;
    if(er.length?batch.engineRange?.fromSequence!==er[0].sequence||batch.engineRange.toSequence!==e:batch.engineRange!==null)throw Error('PRESENTATION_RANGE');
    for(const event of batch.sessionEvents){if(event.sequence!==++s||event.eventId!==`${sessionId}:session-event:${s}`)throw Error('PRESENTATION_SESSION_ORDER');}
    if(e!==b.engineSequence||s!==b.sessionSequence)throw Error('PRESENTATION_CURSOR_MISMATCH');
    return b;
}
export interface OnlineSessionIntegration {
    /** Preserve existing story/training bridge parity and deployment checks. */
    dispatch?: (command:WireIntent)=>Promise<unknown>;
    verifyProjection?: (view:BattleSessionView)=>void;
    onError?: (error:unknown)=>void;
    onCommandBusy?: (busy:boolean)=>void;
}
/** Server-backed session; local V11 is used only for previews and read projection. */
export class OnlineBattleSessionAdapter implements BattleSessionPort {
    readonly sessionId:string;
    private cursor:PresentationCursor|null=null;
    private local:TacticalV11SessionAdapter;
    private listeners=new Set<(update:BattleSessionUpdate)=>void>();
    private pending=new Map<string,{intent:BattleIntent;step:number;valid:boolean}>();
    private serial=0; private busy=false; private disposed=false; private needsRecovery=false;
    private constructor(private readonly client:OnlineBattleClient,private readonly pack:BattleContentPackV11, private readonly expectedSha:string, private readonly integration:OnlineSessionIntegration){
        const view=client.session;if(!view||view.contentSha256!==expectedSha)throw Error('ONLINE_CONTENT_MISMATCH');
        this.sessionId=view.sessionId;this.local=this.project(view.battle);
    }
    static async open(client:OnlineBattleClient,pack:BattleContentPackV11,expectedSha:string,integration:OnlineSessionIntegration={}):Promise<OnlineBattleSessionAdapter>{
        const a=new OnlineBattleSessionAdapter(client,pack,expectedSha,integration);
        try {await a.sync();return a;} catch(e){a.dispose();throw e;}
    }
    private project(battle:OnlineBattleState):TacticalV11SessionAdapter{
        const view=this.client.session;if(!view||view.sessionId!==this.sessionId||view.contentSha256!==this.expectedSha)throw Error('ONLINE_SESSION_MISMATCH');
        const h=TacticalPlaytestControllerV11.restore(this.pack,battle.state as unknown as TacticalSaveV11);
        if(h.scenarioId!==view.scenarioId||h.getPhase()!==battle.phase||h.getOutcome()!==battle.outcome)throw Error('ONLINE_STATE_MISMATCH');
        return new TacticalV11SessionAdapter(h,{sessionId:this.sessionId});
    }
    getPresentationCursor():PresentationCursor{this.assertActive();if(!this.cursor)throw Error('ONLINE_CHECKPOINT_REQUIRED');return this.cursor;}
    getReadModel():BattleReadModel{this.assertActive();return this.local.getReadModel();}
    async startBattle():Promise<BattleReadModel>{return this.getReadModel();} // server already started at entry
    async preview(intent:BattleIntent):Promise<BattlePreview>{
        this.assertReady();const source=this.local,step=this.cursor!.step;const local=await source.preview(intent);
        this.assertReady();if(source!==this.local||step!==this.cursor!.step)throw Error('ONLINE_PREVIEW_STALE');source.cancelPreview(local.previewId);const previewId=`${this.sessionId}:online-preview:${++this.serial}`;
        this.pending.set(previewId,{intent:cloneSessionDto(intent),step:this.cursor!.step,valid:local.valid});
        if(this.pending.size>32)this.pending.delete(this.pending.keys().next().value!);
        return deepFreezeSessionDto({...local,previewId});
    }
    cancelPreview(id:string):void{this.pending.delete(id);}
    async commit(id:string):Promise<BattleCommitReceipt>{
        this.assertReady();const p=this.pending.get(id);this.pending.delete(id);
        if(!p||p.step!==this.cursor!.step)return this.receipt('stale','PREVIEW_STALE',null);
        if(!p.valid)return this.receipt('rejected','PREVIEW_INVALID',null);
        const {kind,unitId,...options}=p.intent;
        return this.submit({type:'act',kind,unitId,options});
    }
    async endActivation(unitId:string):Promise<BattleCommitReceipt>{this.assertReady();return this.submit({type:'endHero',unitId});}
    /** Story acknowledgement stays an explicit server command, not a locally simulated state change. */
    async acknowledgeStory(presentationId:string):Promise<BattleCommitReceipt>{this.assertReady();return this.submit({type:'ackStory',presentationId});}
    /** Candidate only; the server, not the local projection, ends the remaining activations. */
    canEndFaction():boolean{
        if(this.disposed||this.busy||this.needsRecovery||!this.cursor||!this.client.supportsEndFaction)return false;
        const b=this.client.session?.battle;
        return !!b&&b.turnMode==='faction'&&b.phase==='player'&&b.expectedTeam==='blue'&&b.pendingStory===null&&!b.outcome&&Array.isArray(b.controllable)&&b.controllable.length>0;
    }
    async endFaction():Promise<BattleCommitReceipt>{this.assertReady();if(!this.canEndFaction())return this.receipt('rejected','END_FACTION_NOT_AVAILABLE',null);return this.submit({type:'endFaction'});}
    private async submit(command:CandidateBattleIntent):Promise<BattleCommitReceipt>{
        this.busy=true;this.pending.clear();
        try{this.integration.onCommandBusy?.(true);}catch{/* UI diagnostics */}
        try{if(this.integration.dispatch&&command.type!=='endFaction')await this.integration.dispatch(command);else await this.client.act(command);const batch=await this.sync();return this.receipt('committed',undefined,batch);}
        catch(e){this.needsRecovery=true;try{this.integration.onError?.(e);}catch{/* UI diagnostics */}return this.receipt('error',String(e),null);}
        finally{this.busy=false;try{this.integration.onCommandBusy?.(false);}catch{/* UI diagnostics */}}
    }
    /** Exact request retry first, then pull committed batches. No local commit on failure. */
    async recover():Promise<BattleReadModel>{
        this.assertActive();if(this.busy)throw Error('ONLINE_SESSION_BUSY');this.busy=true;this.pending.clear();
        try{if(this.client.hasPendingCommand())await this.client.retryPending();await this.client.active();await this.sync();this.needsRecovery=false;return this.getReadModel();}
        catch(e){this.needsRecovery=true;throw e;}
        finally{this.busy=false;}
    }
    private async sync():Promise<BattleEventBatch|null>{
        let c=this.cursor, reset=false;const records:PresentationRecord[]=[];let final:OnlineBattleState|undefined;
        for(let i=0;i<257;i++){
            const page=await this.client.presentationSync(c);this.assertActive();
            if(!valid(page.cursor)||!Array.isArray(page.records)||typeof page.reset!=='boolean'||typeof page.hasMore!=='boolean')throw Error('ONLINE_INVALID_PAGE');
            if(page.reset){if(page.records.length||page.hasMore||!page.battle)throw Error('ONLINE_INVALID_RESET');reset=true;records.length=0;c=page.cursor;final=page.battle;break;}
            if(!c)throw Error('ONLINE_CHECKPOINT_REQUIRED');
            for(const record of page.records){c=validatePresentationRecord(record,c,this.sessionId);records.push(record);}
            if(!same(c,page.cursor))throw Error('ONLINE_PAGE_CURSOR');
            if(!page.hasMore){final=page.battle;break;}
            if(!page.records.length)throw Error('ONLINE_EMPTY_PAGE');
        }
        if(!final||!c)throw Error('ONLINE_INCOMPLETE_SYNC');
        const next=this.project(final);if(next.getReadModel().lastEventSequence!==c.engineSequence){next.dispose();throw Error('ONLINE_SNAPSHOT_CURSOR_MISMATCH');}
        // A legacy record may lack its own snapshot. Never invent intermediate positions.
        if(records.slice(0,-1).some(r=>!r.battle))reset=true;
        const frames:{batch:BattleEventBatch;before:BattleReadModel;after:BattleReadModel}[]=[];
        try {
            let before=this.local.getReadModel();
            if(!reset)for(let i=0;i<records.length;i++){
                const r=records[i];const last=i===records.length-1;
                const snapshot=last?final:r.battle!;
                const raw=snapshot.state as unknown as TacticalSaveV11;
                const actual=(raw.battle?.events??[]).filter(e=>e.sequence>r.fromCursor.engineSequence);
                if(canonical(actual)!==canonical(r.batch.engineEvents))throw Error('ONLINE_FRAME_EVENT_MISMATCH');
                if(last&&r.battle&&canonical(r.battle)!==canonical(final))throw Error('ONLINE_FINAL_FRAME_MISMATCH');
                const intermediate=last?next:this.project(snapshot);
                try {
                    const after=intermediate.getReadModel();
                    if(after.lastEventSequence!==r.toCursor.engineSequence||after.revision!==r.batch.revision)throw Error('ONLINE_FRAME_CURSOR_MISMATCH');
                    frames.push({batch:deepFreezeSessionDto(cloneSessionDto(r.batch)),before,after});before=after;
                } finally {if(!last)intermediate.dispose();}
            }
            this.integration.verifyProjection?.({...this.client.session!,step:c.step,battle:final});
        } catch(e){next.dispose();throw e;}
        // Install only after every frame and the bridge projection have validated.
        const old=this.local;this.local=next;old.dispose();this.cursor=deepFreezeSessionDto(cloneSessionDto(c));this.pending.clear();
        this.client.session={...this.client.session!,step:c.step,battle:final};
        for(const frame of frames)if(frame.batch.engineEvents.length||frame.batch.sessionEvents.length)this.publish({kind:'events',...frame});
        this.publish({kind:'state',reason:'battle.committed',readModel:this.getReadModel(),...(reset?{checkpoint:{engineSequence:c.engineSequence,sessionSequence:c.sessionSequence}}:{})});
        return frames[frames.length-1]?.batch??null;
    }
    subscribe(listener:(u:BattleSessionUpdate)=>void,options?:BattleSessionSubscribeOptions):()=>void{
        this.assertActive();if(options?.afterEventSequence!==undefined)throw Error('ONLINE_USE_RECOVER_FOR_REPLAY');
        this.listeners.add(listener);return()=>this.listeners.delete(listener);
    }
    private publish(u:BattleSessionUpdate):void{for(const listener of [...this.listeners])try{listener(u);}catch{/* isolate view failures */}}
    private receipt(status:BattleCommitReceipt['status'],reasonCode:string|undefined,eventBatch:BattleEventBatch|null):BattleCommitReceipt{
        const readModel=this.getReadModel();return deepFreezeSessionDto({status,accepted:status==='committed',reasonCode,revision:readModel.revision,readModel,eventBatch});
    }
    private assertActive():void{if(this.disposed)throw Error('ONLINE_SESSION_DISPOSED');}
    private assertReady():void{this.assertActive();if(this.busy||this.needsRecovery||!this.cursor)throw Error('ONLINE_RECOVERY_OR_BUSY');}
    dispose():void{if(this.disposed)return;this.disposed=true;this.local.dispose();this.listeners.clear();this.pending.clear();}
}
