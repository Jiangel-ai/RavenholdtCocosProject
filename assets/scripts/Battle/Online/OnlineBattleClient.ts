/** P2 online battle contract: server is the ONLY source of battle state and awards.
 * This adapter does not replace battle-scene rendering until real story scenarios
 * and a server-validated deployment/hero roster are published.
 */
import { createOnlineXhrWire, secureOnlineRequestId } from '../../Fortress/Online/OnlineFortressGateway';
import type {BattleContentPackV11} from '../Engine/V11/Contracts';
import type { OnlineFortressSession, OnlineWire } from '../../Fortress/Online/OnlineFortressGateway';

import type { BattleEventBatch } from '../Session/BattleSessionPort';
export interface PresentationCursor { readonly step:number; readonly engineSequence:number; readonly sessionSequence:number; }
export interface PresentationRecord { readonly fromCursor:PresentationCursor; readonly toCursor:PresentationCursor; readonly batch:BattleEventBatch; readonly battle?:OnlineBattleState; }
export interface PresentationPage { readonly sessionId:string; readonly cursor:PresentationCursor; readonly reset:boolean; readonly hasMore:boolean; readonly records:readonly PresentationRecord[]; readonly battle?:OnlineBattleState; }
export interface OnlineBattleState {
    phase: 'player'|'finished'; outcome: 'victory'|'defeat'|'draw'|null;
    round: number; state: Record<string,unknown>;
    turnMode?:'faction'|'alternating'; expectedTeam?:string|null; pendingStory?:string|null; controllable?:string[];
}
export type BattleIntent =
    | {type:'ackStory';presentationId:string}
    | {type:'endHero';unitId:string}
    | {type:'act';unitId:string;kind:'move'|'cast'|'wait'|'continue'|'interact';options?:{
        destination?:{x:number;y:number};skillId?:string;
        target?:{kind:'unit';unitId:string}|{kind:'tile';x:number;y:number;direction?:'north'|'east'|'south'|'west'};
        autoApproach?:boolean;objectId?:string;interactionActionId?:string;
    }};
export type CandidateBattleIntent = BattleIntent | {type:'endFaction'};
export interface OnlineTrainingPlacementRH {heroInstanceId:string;position:{x:number;y:number};}
export interface BattleSessionView {
    sessionId:string;scenarioId:string;step:number;contentSha256:string;
    expiresAt:number;battle:OnlineBattleState;contentVersion?:string;engineSha256?:string;contentReleaseId?:string;
    trainingOnly?:boolean;deploymentSha256?:string;deploymentPack?:BattleContentPackV11;participants?:string[];
}
export interface BattleSettlement {
    sessionId:string;outcome:'victory'|'defeat'|'draw';stateRevision:string;
    credited:{accountItems:Record<string,number>;fortressResources:Record<string,number>};
    actionsHash?:string;
    accountProgress?:{level:number;experience:number;required:number;awarded:number;firstClear?:boolean};
    storyProgress?:{nodeId:string;firstClear:boolean;activeNodeId:string;nextContentReady:boolean};
    trainingOnly?:boolean;heroProgress?:{heroInstanceId:string;oldLevel:number;newLevel:number;experienceAwarded:number;experienceRemaining:number}[];
}

/** A03-01: explicitly isolated, pinned A02-02 candidate. Not a production route. */
export const STORY_CANDIDATE_PREFIX='/v1/preview/story-settlement-v1/battle' as const;
export const STORY_CANDIDATE_POLICY='a08-preview-d615eb43bcb56f8a7cb49894';
export const STORY_CANDIDATE_RELEASE='a02-story-settlement-v1-local-test';
export const STORY_CANDIDATE_CONTENT='c9c78c33e1fcd0d107e5d0adb2fa329a8a6f75316d47e69ab178c54a0494d9d3';
export const STORY_CANDIDATE_ENGINE='a5215ac9013f9022b9663cb1da15803d622713ac51b640f9b22eb621914c41c6';
interface Pending {route:string;body:string;}
export class OnlineBattleClient {
    private readonly url:string;
    private readonly token:string;
    private readonly wire:OnlineWire;
    private readonly uuid:()=>string;
    private pending:Pending|null=null;
    private readonly realmScope:string|undefined;
    private readonly storage:OnlineFortressSession['battleOutbox'];
    private storageKey:string|null=null;
    /** True only when a pending settlement/forfeit was recovered; do not auto-enter another battle. */
    recoveredTerminal=false;
    recoveredSettlement:BattleSettlement|null=null;
    get supportsEndFaction():boolean{return this.prefix===STORY_CANDIDATE_PREFIX;}
    private tail:Promise<unknown>=Promise.resolve();
    session:BattleSessionView|null=null;
    constructor(auth:OnlineFortressSession,private readonly prefix:'/v1/battle'|'/v1/dev113/battle'|'/v1/dev113/training'|typeof STORY_CANDIDATE_PREFIX='/v1/battle'){
        if(prefix!=='/v1/battle'&&prefix!=='/v1/dev113/battle'&&prefix!=='/v1/dev113/training'&&prefix!==STORY_CANDIDATE_PREFIX)throw Error('BATTLE_ROUTE_INVALID');
        if(prefix!=='/v1/battle'&&!/^http:\/\/127\.0\.0\.1(?::\d+)?\/?$/.test(auth.baseUrl))throw Error('DEV113_LOOPBACK_ONLY');
        if (!/^https:\/\//.test(auth.baseUrl) && !/^http:\/\/127\.0\.0\.1(?::\d+)?\/?$/.test(auth.baseUrl))
            throw Error('BATTLE_HTTPS_REQUIRED');
        if (!auth.accessToken || auth.accessToken.length<32)throw Error('BATTLE_AUTH_REQUIRED');
        this.url=auth.baseUrl.replace(/\/$/,'');this.token=auth.accessToken;
        this.wire=auth.wire ?? createOnlineXhrWire();
        this.uuid=auth.uuidV4??secureOnlineRequestId;this.storage=auth.battleOutbox;
        this.realmScope=(auth as OnlineFortressSession & {realmScope?:string}).realmScope;
        if(prefix===STORY_CANDIDATE_PREFIX&&!['cn.local-test','global.local-test'].includes(this.realmScope??''))throw Error('BATTLE_REALM_REQUIRED');
    }
    private async send(route:string,body:string|null):Promise<Record<string,unknown>>{
        const r=await this.wire.send(body===null?'GET':'POST',this.url+route,this.token,body);
        let env:Record<string,unknown>;
        try{env=JSON.parse(r.body);}catch(_){throw Error('BATTLE_UNCERTAIN_RESPONSE');}
        if(!env||typeof env!=='object'||Array.isArray(env))throw Error('BATTLE_UNCERTAIN_RESPONSE');
        if(r.status>=500)throw Error('BATTLE_UNCERTAIN_RESPONSE');
        if(r.status<200||r.status>=300||env.code!==0)
            throw Error(`BATTLE_REJECTED_HTTP_${r.status}_CODE_${String(env.code)}`);
        if(!env.data||typeof env.data!=='object'||Array.isArray(env.data))throw Error('BATTLE_UNCERTAIN_RESPONSE');
        return env.data as Record<string,unknown>;
    }
    private queue<T>(fn:()=>Promise<T>):Promise<T>{
        const run=this.tail.then(fn);this.tail=run.then(()=>undefined,()=>undefined);return run;
    }
    /** Resolve the storage namespace using the authenticated server identity, not a caller-supplied account ID. */
    private async loadOutbox():Promise<void>{
        if(!this.storage)return;
        if(!this.storageKey){
            const state=await this.send('/v1/player/state',null);
            if(this.prefix===STORY_CANDIDATE_PREFIX&&state.contentReleaseId!==STORY_CANDIDATE_RELEASE)throw Error('BATTLE_STORY_CANDIDATE_VERSION_MISMATCH');
            const profile=state.profile as {createdAt?:unknown}|undefined;
            if(typeof state.playerId!=='string'||!/^\d+$/.test(state.playerId)||!Number.isSafeInteger(profile?.createdAt))throw Error('BATTLE_OUTBOX_IDENTITY_INVALID');
            this.storageKey='ravenholdt.battle.outbox.v1:'+JSON.stringify([this.url,this.prefix,state.playerId,profile!.createdAt,...(this.prefix===STORY_CANDIDATE_PREFIX?[state.contentReleaseId, this.realmScope]:[])]);
        }
        const raw=this.storage.getItem(this.storageKey);
        if(!raw){if(this.pending)throw Error('BATTLE_OUTBOX_CHANGED');return;}
        let p:Pending;try{p=JSON.parse(raw);this.validatePending(p);}catch{throw Error('BATTLE_OUTBOX_CORRUPT');}
        if(this.pending&&(this.pending.route!==p.route||this.pending.body!==p.body))throw Error('BATTLE_OUTBOX_CHANGED');
        this.pending=p;
    }
    private validatePending(p:Pending):void{
        if(!p||!['entry','action','settle','forfeit'].some(x=>p.route===this.prefix+'/'+x)||typeof p.body!=='string'||p.body.length>65536)throw Error('BATTLE_OUTBOX_INVALID');
        const b=JSON.parse(p.body);
        if(!b||typeof b!=='object'||! /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(b.requestId))throw Error('BATTLE_OUTBOX_INVALID');
        if(p.route.endsWith('/entry')?typeof b.scenarioId!=='string'||typeof b.expectedRevision!=='string':typeof b.sessionId!=='string')throw Error('BATTLE_OUTBOX_INVALID');
        if((p.route.endsWith('/action')||p.route.endsWith('/settle'))&&(!Number.isSafeInteger(b.expectedStep)||b.expectedStep<0))throw Error('BATTLE_OUTBOX_INVALID');
    }
    private persist(p:Pending):void{
        if(this.storage){
            if(!this.storageKey||this.storage.getItem(this.storageKey))throw Error('BATTLE_OUTBOX_OCCUPIED');
            this.storage.setItem(this.storageKey,JSON.stringify(p));
            if(this.storage.getItem(this.storageKey)!==JSON.stringify(p))throw Error('BATTLE_OUTBOX_WRITE_FAILED');
        }
        this.pending=p;
    }
    private clearPending(p:Pending):void{
        if(this.storage){
            if(!this.storageKey||this.storage.getItem(this.storageKey)!==JSON.stringify(p))throw Error('BATTLE_OUTBOX_CHANGED');
            this.storage.setItem(this.storageKey,'');
            if(this.storage.getItem(this.storageKey))throw Error('BATTLE_OUTBOX_CLEAR_FAILED');
        }
        this.pending=null;
    }
    private validateReceipt(p:Pending,data:Record<string,unknown>):void{
        const b=JSON.parse(p.body);
        if(p.route.endsWith('/entry')){this.verifyVersion(data);if(data.scenarioId!==b.scenarioId||data.step!==0||typeof data.sessionId!=='string'||typeof data.contentSha256!=='string'||!data.battle)throw Error('BATTLE_INVALID_SERVER_SESSION');}
        else if(data.sessionId!==b.sessionId)throw Error('BATTLE_INVALID_SERVER_SESSION');
        if(this.prefix===STORY_CANDIDATE_PREFIX&&p.route.endsWith('/settle')){
            const xp=data.accountProgress as Record<string,unknown>|undefined;
            const story=data.storyProgress as Record<string,unknown>|undefined;
            if(data.policyId!==STORY_CANDIDATE_POLICY||data.testProgressionEnabled!==true||data.productionEnabled!==false||!xp||!story||![xp.awarded,xp.level,xp.experience,xp.required].every(Number.isSafeInteger)||Number(xp.awarded)<0||Number(xp.level)<1||Number(xp.required)!==100*Number(xp.level)||Number(xp.experience)<0||Number(xp.experience)>=Number(xp.required)||!['0-1','0-2','1-1'].includes(String(story.activeNodeId))||!['0-1','0-2'].includes(String(story.nodeId))||typeof story.firstClear!=='boolean'||typeof story.nextContentReady!=='boolean')throw Error('BATTLE_INVALID_STORY_SETTLEMENT');
        }
        if(p.route.endsWith('/action')&&(data.step!==b.expectedStep+1||!data.battle))throw Error('BATTLE_INVALID_SERVER_STEP');
        if((p.route.endsWith('/settle')||p.route.endsWith('/forfeit'))&&(!['victory','defeat','draw'].includes(String(data.outcome))||typeof data.stateRevision!=='string'))throw Error('BATTLE_INVALID_SETTLEMENT');
    }
    private async deliver(p:Pending,retry:boolean):Promise<Record<string,unknown>>{
        let data:Record<string,unknown>;
        try{data=await this.send(p.route,p.body);}
        catch(err){
            // Authentication, rate limit and uncertain infrastructure responses retain the exact request.
            const rejection=String(err).match(/BATTLE_REJECTED_HTTP_(400|403|404|409|413)_CODE_(\d+)$/);
            // Only explicit application rejections prove the request did not commit. A disabled route (3404),
            // auth failure, proxy error or unknown code must not erase a possible committed request.
            const code=rejection?Number(rejection[2]):-1;
            if(rejection&&([3001,3003,4404,4503,4504].includes(code)||(code>=4409&&code<=4425))){this.clearPending(p);throw err;}
            if(!this.storage&&!retry&&String(err).includes('BATTLE_REJECTED_HTTP_')){this.clearPending(p);throw err;}
            throw Error('BATTLE_PENDING_UNCERTAIN_COMMAND');
        }
        this.validateReceipt(p,data);
        // Clear only after response validation. A crash before clear causes an idempotent replay.
        this.clearPending(p);
        if(p.route.endsWith('/entry'))this.setEntry(data);
        else if(p.route.endsWith('/action')){if(this.session)this.setAction(data);}
        else {this.session=null;if(retry){this.recoveredTerminal=true;this.recoveredSettlement=data as unknown as BattleSettlement;}}
        return data;
    }
    private async post(route:string,payload:Record<string,unknown>):Promise<Record<string,unknown>>{
        await this.loadOutbox();if(this.pending)throw Error('BATTLE_PENDING_UNCERTAIN_COMMAND');
        const p={route,body:JSON.stringify({requestId:this.uuid(),...payload})};
        if(this.storage)this.validatePending(p);
        this.persist(p);return this.deliver(p,false);
    }
    hasPendingCommand():boolean{return this.pending!==null;}
    retryPending():Promise<Record<string,unknown>>{
        return this.queue(async()=>{await this.loadOutbox();if(!this.pending)throw Error('BATTLE_NO_PENDING_COMMAND');return this.deliver(this.pending,true);});
    }
    /** On process restart, retry exact bytes before asking for the current authoritative checkpoint. */
    resume():Promise<BattleSessionView|null>{
        return this.queue(async()=>{await this.loadOutbox();if(this.pending)await this.deliver(this.pending,true);return this.fetchActive();});
    }
    private verifyVersion(data:Record<string,unknown>):void{
        if(this.prefix===STORY_CANDIDATE_PREFIX && (!data || data.contentSha256!==STORY_CANDIDATE_CONTENT||data.engineSha256!==STORY_CANDIDATE_ENGINE||data.contentReleaseId!==STORY_CANDIDATE_RELEASE||data.policyId!==STORY_CANDIDATE_POLICY||data.testProgressionEnabled!==true||data.productionEnabled!==false||data.previewOnly!==true||!['story.0-1','story.0-2'].includes(String(data.scenarioId))||typeof data.sessionId!=='string'||!Number.isSafeInteger(data.step)||Number(data.step)<0||!data.battle))throw Error('BATTLE_STORY_CANDIDATE_VERSION_MISMATCH');
        if(this.prefix==='/v1/dev113/battle'&&(data.contentVersion!=='rh-v35-dev113-story-approved-1'||typeof data.engineSha256!=='string'||typeof data.contentReleaseId!=='string'))throw Error('BATTLE_CONTENT_VERSION_MISMATCH');
        if(this.prefix==='/v1/dev113/training'&&(data.contentVersion!=='rh-v35-dev113-training-1'||data.trainingOnly!==true||typeof data.deploymentSha256!=='string'||! /^[a-f0-9]{64}$/.test(data.deploymentSha256)||!data.deploymentPack||!Array.isArray(data.participants)||typeof data.engineSha256!=='string'||typeof data.contentReleaseId!=='string'))throw Error('BATTLE_TRAINING_VERSION_MISMATCH');
    }
    private setEntry(data:Record<string,unknown>):void{
        this.verifyVersion(data);
        if(typeof data.sessionId!=='string'||data.step!==0||typeof data.contentSha256!=='string')
            throw Error('BATTLE_INVALID_SERVER_SESSION');
        this.session=data as unknown as BattleSessionView;
    }
    private setAction(data:Record<string,unknown>):void{
        if(!this.session||data.sessionId!==this.session.sessionId||typeof data.step!=='number'||
            data.step!==this.session.step+1||!data.battle)throw Error('BATTLE_INVALID_SERVER_STEP');
        this.session={...this.session,step:data.step,battle:data.battle as OnlineBattleState};
    }
    enter(scenarioId:string,stateRevision:string):Promise<BattleSessionView>{
        return this.queue(async()=>{await this.post(this.prefix+'/entry',{scenarioId,expectedRevision:stateRevision});return this.session!;});
    }
    enterTraining(scenarioId:string,stateRevision:string,deployment:readonly OnlineTrainingPlacementRH[]):Promise<BattleSessionView>{
        if(this.prefix!=='/v1/dev113/training')return Promise.reject(Error('BATTLE_ROUTE_INVALID'));
        return this.queue(async()=>{await this.post(this.prefix+'/entry',{scenarioId,expectedRevision:stateRevision,deployment});return this.session!;});
    }
    private async fetchActive():Promise<BattleSessionView|null>{
        const d=await this.send(this.prefix+'/active',null);
        if(d.session!==null)this.verifyVersion(d.session as Record<string,unknown>);
        this.session=d.session as BattleSessionView|null;return this.session;
    }
    active():Promise<BattleSessionView|null>{
        return this.queue(async()=>{await this.loadOutbox();if(this.pending)throw Error('BATTLE_PENDING_UNCERTAIN_COMMAND');return this.fetchActive();});
    }
    act(command:CandidateBattleIntent):Promise<BattleSessionView>{
        return this.queue(async()=>{
            if(command.type==='endFaction'&&!this.supportsEndFaction)throw Error('BATTLE_ROUTE_INVALID');
            if(!this.session)throw Error('BATTLE_NO_ACTIVE_SESSION');
            await this.post(this.prefix+'/action',{sessionId:this.session.sessionId,
                expectedStep:this.session.step,command});return this.session!;
        });
    }
    /** Read-only request: safe to retry; never uses the mutation idempotency slot. */
    presentationSync(cursor:PresentationCursor|null,limit=16):Promise<PresentationPage>{
        return this.queue(async()=>{
            if(this.pending)throw Error('BATTLE_PENDING_UNCERTAIN_COMMAND');
            if(!this.session)throw Error('BATTLE_NO_ACTIVE_SESSION');
            const sessionId=this.session.sessionId;
            const data=await this.send(this.prefix+'/presentation-sync',JSON.stringify({sessionId,cursor,limit}));
            if(data.sessionId!==sessionId)throw Error('BATTLE_PRESENTATION_SESSION_MISMATCH');
            return data as unknown as PresentationPage;
        });
    }
    settle():Promise<BattleSettlement>{
        return this.queue(async()=>{
            if(!this.session)throw Error('BATTLE_NO_ACTIVE_SESSION');
            const d=await this.post(this.prefix+'/settle',{sessionId:this.session.sessionId,
                expectedStep:this.session.step});this.session=null;
            return d as unknown as BattleSettlement;
        });
    }
    forfeit():Promise<BattleSettlement>{
        return this.queue(async()=>{
            if(!this.session)throw Error('BATTLE_NO_ACTIVE_SESSION');
            const d=await this.post(this.prefix+'/forfeit',{sessionId:this.session.sessionId});
            this.session=null;return d as unknown as BattleSettlement;
        });
    }
}
