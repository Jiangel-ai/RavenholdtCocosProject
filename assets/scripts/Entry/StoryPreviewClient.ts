import {HeroBattlePreviewClient,HeroBattleRejected,HERO_BATTLE_PREFIX} from '../Battle/Online/HeroBattlePreviewClient';
import {secureOnlineRequestId as heroRequestId} from '../Fortress/Online/OnlineFortressGateway';
/** A03-01: local-test only. No implicit offline fallback, no production credentials. */
import {StoryFortressClient,FORTRESS_PREVIEW,FORTRESS_WRITES,STARTER_CLAIM} from './StoryFortressClient';
import {StoryGachaR2Client,GACHA_R2,GachaRejected} from './StoryGachaR2Client';
import {StoryGrowthClient,GROWTH_PREFIX,GrowthRejected} from './StoryGrowthClient';
import {RealmContactAuthClient} from '../OnlineAuth/PhoneDeviceSdkPort';
import type {AuthRealm,ContactRequest,ContactProof,ContactSession,DeviceHashedSignals,RealmAuthWire,ContactChallenge} from '../OnlineAuth/PhoneDeviceSdkPort';
import {OnlineBattleClient,STORY_CANDIDATE_PREFIX,STORY_CANDIDATE_POLICY,STORY_CANDIDATE_RELEASE} from '../Battle/Online/OnlineBattleClient';
import type {OnlineFortressSession} from '../Fortress/Online/OnlineFortressGateway';
import {previewStoryCatalog} from '../Story/StoryModel';
import type {StoryCatalog} from '../Story/StoryModel';
export type PreviewConfig={realm:AuthRealm;origin:string};
export interface PlatformAccountPort {
    deviceSignals():Promise<DeviceHashedSignals>;
    /** Native Keychain/Keystore. Slot includes origin and realm; never implement using localStorage. */
    load(slot:string):Promise<string|null>;
    save(slot:string,refresh:string):Promise<void>;
    clear(slot:string):Promise<void>;
    uuidV4?():string;
}
let platform:PlatformAccountPort|undefined;
export function installPreviewAccountPlatform(port:PlatformAccountPort):void {platform=port;}
export function previewAccountPlatform():PlatformAccountPort|undefined{return platform;}
export const defaultConfig=(realm:AuthRealm):PreviewConfig=>({realm,origin:realm==='cn.local-test'?'http://127.0.0.1:8761':'http://127.0.0.1:8762'});
export function validateConfig(c:PreviewConfig):PreviewConfig{
    const match=/^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/?$/.exec(c.origin);
    if(!['cn.local-test','global.local-test'].includes(c.realm)||!match||Number(match[1])>65535)throw Error('PREVIEW_LOOPBACK_REQUIRED');
    return Object.freeze({realm:c.realm,origin:'http://127.0.0.1:'+match[1]});
}
export function xhrPreviewWire(config:PreviewConfig):RealmAuthWire {
    const c=validateConfig(config);
    return r=>new Promise((resolve,reject)=>{
        if(!/^\/v1\/[a-z0-9/-]+$/.test(r.path)||r.path.includes('//')||r.headers['X-RH-Realm']!==c.realm){reject(Error('PREVIEW_ROUTE_INVALID'));return;}
        if(typeof XMLHttpRequest==='undefined'){reject(Error('PREVIEW_XHR_UNAVAILABLE'));return;}
        const x=new XMLHttpRequest();x.open(r.method,c.origin+r.path,true);x.timeout=15000;
        for(const [k,v] of Object.entries(r.headers))x.setRequestHeader(k,v);
        x.onload=()=>{if(x.responseURL&&x.responseURL!==c.origin+r.path){reject(Error('PREVIEW_REDIRECT_REJECTED'));return;}resolve({status:x.status,body:x.responseText});};
        x.onerror=x.ontimeout=()=>reject(Error('PREVIEW_NETWORK_UNCERTAIN'));x.send(r.body);
    });
}
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export interface StoryPreviewProgress {stateRevision:string;activeNodeId:string;clearedNodeIds:string[];availableScenarios:string[];nextContentReady:boolean;accountProgress:{level:number;experience:number;required:number};}
export function parseProgress(d:Record<string,unknown>):StoryPreviewProgress{
    const xp=d.accountProgress;
    if(d.previewOnly!==true||d.productionEnabled!==false||d.policyId!==STORY_CANDIDATE_POLICY||typeof d.stateRevision!=='string'||!/^\d+$/.test(d.stateRevision)||!['0-1','0-2','1-1'].includes(String(d.activeNodeId))||!Array.isArray(d.clearedNodeIds)||!Array.isArray(d.availableScenarios)||typeof d.nextContentReady!=='boolean'||!record(xp)||![xp.level,xp.experience,xp.required].every(Number.isSafeInteger)||Number(xp.level)<1||Number(xp.experience)<0||Number(xp.required)!==100*Number(xp.level)||Number(xp.experience)>=Number(xp.required))throw Error('PREVIEW_PROGRESS_INVALID');
    const cleared=d.clearedNodeIds, available=d.availableScenarios, node=String(d.activeNodeId);
    const expectedCleared=node==='0-1'?[]:node==='0-2'?['0-1']:['0-1','0-2'];
    const expectedAvailable=['0-1','0-2'].filter(n=>n===node||expectedCleared.includes(n)).map(n=>'story.'+n);
    if(JSON.stringify([...cleared].sort())!==JSON.stringify(expectedCleared)||JSON.stringify([...available].sort())!==JSON.stringify(expectedAvailable)||d.nextContentReady!==(node!=='1-1'))throw Error('PREVIEW_PROGRESS_INVALID');
    return d as unknown as StoryPreviewProgress;
}
export function projectPreviewCatalog(authored:Parameters<typeof previewStoryCatalog>[0],progress:StoryPreviewProgress):StoryCatalog{
    const c=previewStoryCatalog(authored);c.activeNodeId=progress.activeNodeId;c.accountExperience={...progress.accountProgress};
    for(const b of c.books)for(const ch of b.chapters)for(const s of ch.sections){s.status=progress.clearedNodeIds.includes(s.id)?'cleared':s.id===progress.activeNodeId?'current':'locked';s.battleReady=progress.availableScenarios.includes('story.'+s.id);}
    return c;
}
/** One manager per region+origin, one identity epoch. No secret persistence except the injected native port. */
export class StoryPreviewClient {
    readonly config:PreviewConfig;readonly auth:RealmContactAuthClient;
    private access:string|null=null;private refresh:string|null=null;private expiresAt=0;private epoch=0;
    private kind:'contact'|'dev'|null=null;private identityBusy=false;private renew:Promise<string>|null=null;
    private readonly wire:RealmAuthWire;private readonly baseSlot:string;private deploymentScope:string|null|undefined;private gachaCapability:boolean|undefined;private heroCapability:boolean|undefined;
    constructor(config:PreviewConfig,wire?:RealmAuthWire,private readonly port?:PlatformAccountPort,private readonly clock=()=>Date.now()){
        this.config=validateConfig(config);const raw=wire??xhrPreviewWire(this.config);
        this.wire=r=>raw(this.deploymentScope&&r.path!=='/v1/realm'?{...r,headers:{...r.headers,'X-RH-Deployment':this.deploymentScope}}:r);
        this.auth=new RealmContactAuthClient(this.config.realm,this.wire);this.baseSlot='rh.contact.v1:'+this.config.realm+':'+this.config.origin;
    }
    private get slot(){return this.deploymentScope?this.baseSlot+':'+this.deploymentScope:this.baseSlot;}
    private scopedOutbox(store:OnlineFortressSession['battleOutbox']):OnlineFortressSession['battleOutbox']{
        const scope=this.deploymentScope;if(!store||!scope)return store;
        const prefix='rh.managed.v1:'+scope+':';return {getItem:k=>store.getItem(prefix+k),setItem:(k,v)=>store.setItem(prefix+k,v)};
    }
    get mode(){return this.kind;}
    get heroBattleAvailable(){return this.kind==='dev'&&this.heroCapability===true&&this.gachaR2Available;}
    get gachaR2Available(){return this.gachaCapability===true;}
    get hasPlatform(){return !!this.port;}
    private async call(path:string,body:object|null,token?:string):Promise<Record<string,unknown>>{
        const headers:Record<string,string>={'X-RH-Realm':this.config.realm,'Content-Type':'application/json'};if(token)headers.Authorization='Bearer '+token;
        const r=await this.wire({method:body===null?'GET':'POST',path,headers,body:body===null?null:JSON.stringify(body)});
        let e:unknown;try{e=JSON.parse(r.body);}catch{throw Error('PREVIEW_INVALID_RESPONSE');}
        if(!record(e)||r.status<200||r.status>=300||e.code!==0||!record(e.data))throw Error(`PREVIEW_HTTP_${r.status}_CODE_${record(e)&&typeof e.code==='number'?e.code:'UNKNOWN'}`);
        return e.data;
    }
    async discover():Promise<void>{const d=await this.call('/v1/realm',null);if(d.realmId!==this.config.realm||d.environment!=='local-test'||d.productionReady!==false||d.apiVersion!==1)throw Error('PREVIEW_REALM_MISMATCH');
        const scope=d.deploymentScope===undefined?null:d.deploymentScope;
        if(scope!==null&&(typeof scope!=='string'||!new RegExp('^(development|test)\\.'+this.config.realm.split('.')[0]+'\\.[0-9a-f]{64}$').test(scope)))throw Error('PREVIEW_DEPLOYMENT_INVALID');
        if(this.deploymentScope!==undefined&&scope!==this.deploymentScope)throw Error('PREVIEW_DEPLOYMENT_CHANGED');
        const capability=d.gachaR2Enabled===true;if(d.gachaR2Enabled!==undefined&&!capability)throw Error('PREVIEW_GACHA_CAPABILITY_INVALID');if(this.gachaCapability!==undefined&&this.gachaCapability!==capability)throw Error('PREVIEW_DEPLOYMENT_CHANGED');this.gachaCapability=capability;
        const hero=d.heroBattlePreviewEnabled===true;if(this.heroCapability!==undefined&&this.heroCapability!==hero)throw Error('PREVIEW_DEPLOYMENT_CHANGED');this.heroCapability=hero;
        this.deploymentScope=scope;
    }
    private async exclusive<T>(fn:()=>Promise<T>):Promise<T>{if(this.identityBusy)throw Error('PREVIEW_AUTH_BUSY');this.identityBusy=true;try{return await fn();}finally{this.identityBusy=false;}}
    private reset(){this.epoch++;this.access=null;this.refresh=null;this.expiresAt=0;this.kind=null;}
    private async adopt(s:ContactSession):Promise<void>{if(!this.port)throw Error('PREVIEW_PLATFORM_REQUIRED');if(!Number.isFinite(s.expiresInSec)||s.expiresInSec<=0)throw Error('PREVIEW_INVALID_SESSION');await this.port.save(this.slot,s.refreshToken);this.access=s.accessToken;this.refresh=s.refreshToken;this.expiresAt=this.clock()+s.expiresInSec*1000;this.kind='contact';}
    async requestCode(r:ContactRequest):Promise<ContactChallenge>{await this.discover();return this.auth.requestCode(r,r.purpose==='bind'?await this.token():undefined);}
    async contactSignIn(proof:ContactProof&{purpose:'register'|'login'}):Promise<void>{return this.exclusive(async()=>{if(this.kind)throw Error('PREVIEW_SIGN_OUT_FIRST');if(!this.port)throw Error('PREVIEW_PLATFORM_REQUIRED');await this.discover();try{await this.adopt(await this.auth.signIn(proof,await this.port.deviceSignals()));await this.bootstrap();}catch(e){this.reset();await this.port.clear(this.slot);throw e;}});}
    async restoreContact():Promise<void>{return this.exclusive(async()=>{if(this.kind)throw Error('PREVIEW_SIGN_OUT_FIRST');if(!this.port)throw Error('PREVIEW_PLATFORM_REQUIRED');await this.discover();const refresh=await this.port.load(this.slot);if(!refresh)throw Error('PREVIEW_NO_SAVED_CREDENTIAL');try{await this.adopt(await this.auth.refresh(refresh,await this.port.deviceSignals()));await this.bootstrap();}catch(e){this.reset();await this.port.clear(this.slot);throw e;}});}
    async devSignIn(subject:string):Promise<void>{return this.exclusive(async()=>{if(this.kind)throw Error('PREVIEW_SIGN_OUT_FIRST');if(!/^[A-Za-z0-9._-]{3,60}$/.test(subject))throw Error('PREVIEW_TEST_SUBJECT_INVALID');await this.discover();const d=await this.call('/v1/dev/test-login',{provider:'dev',subject});if(typeof d.accessToken!=='string'||d.accessToken.length<32||d.refreshToken!==null||typeof d.expiresInSec!=='number'||!Number.isFinite(d.expiresInSec)||d.expiresInSec<=0)throw Error('PREVIEW_INVALID_SESSION');this.access=d.accessToken;this.expiresAt=this.clock()+d.expiresInSec*1000;this.kind='dev';try{await this.bootstrap();}catch(e){this.reset();throw e;}});}
    private async bootstrap(){const d=await this.call('/v1/player/bootstrap',{},this.access??undefined);if(!this.access||typeof d.playerId!=='string'||!/^\d+$/.test(d.playerId)||d.contentReleaseId!==STORY_CANDIDATE_RELEASE)throw Error('PREVIEW_PLAYER_RELEASE_MISMATCH');}
    private async token():Promise<string>{if(this.renew)return this.renew;if(this.access&&this.expiresAt-this.clock()>30000)return this.access;if(this.kind!=='contact'||!this.refresh||!this.port)throw Error('PREVIEW_RELOGIN_REQUIRED');const p=this.port,r=this.refresh,epoch=this.epoch;const task=(async()=>{try{const s=await this.auth.refresh(r,await p.deviceSignals());if(epoch!==this.epoch)throw Error('PREVIEW_SESSION_CHANGED');await this.adopt(s);return this.access!;}catch(e){this.reset();await p.clear(this.slot);throw e;}})();this.renew=task;try{return await task;}finally{this.renew=null;}}
    async status(){return this.auth.status(await this.token());}
    async devices(){return this.auth.devices(await this.token());}
    async bind(proof:ContactProof&{purpose:'bind'}){return this.auth.bind(proof,await this.token());}
    async revokeDevice(id:string){return this.auth.revokeDevice(await this.token(),id);}
    async closure(cancel=false){return this.auth.closure(await this.token(),cancel);}
    async signOut(all=false):Promise<void>{return this.exclusive(async()=>{const contact=this.kind==='contact';try{if(this.kind)await this.auth.logout(await this.token(),all);}finally{this.reset();if(contact&&this.port)await this.port.clear(this.slot);}});}
    /** Reauth is explicit. A failed request never triggers dev-login or offline mutation. */
    async progress():Promise<StoryPreviewProgress>{if(this.kind!=='dev')throw Error('PREVIEW_BATTLE_DEV_IDENTITY_ONLY');return parseProgress(await this.call(STORY_CANDIDATE_PREFIX+'/progress',null,await this.token()));}
    growth(outbox:NonNullable<OnlineFortressSession['battleOutbox']>,uuid?:()=>string):StoryGrowthClient{
        if(this.kind!=='dev')throw Error('GROWTH_DEV_IDENTITY_ONLY');const epoch=this.epoch;
        return new StoryGrowthClient(this.config.realm,this.config.origin,async(path,body)=>{
            if(epoch!==this.epoch||this.kind!=='dev'||![GROWTH_PREFIX+'/snapshot',GROWTH_PREFIX+'/intent'].includes(path))throw Error('PREVIEW_SESSION_CHANGED');
            const token=await this.token();const r=await this.wire({method:body===null?'GET':'POST',path,headers:{'X-RH-Realm':this.config.realm,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===null?null:JSON.stringify(body)});
            let e:unknown;try{e=JSON.parse(r.body);}catch{throw Error('GROWTH_UNCERTAIN_RESPONSE');}
            if(!record(e)||epoch!==this.epoch)throw Error('GROWTH_UNCERTAIN_RESPONSE');
            if(r.status>=400&&r.status<500&&typeof e.code==='number'&&e.code!==0&&typeof e.msg==='string'&&/^[A-Z0-9_]+$/.test(e.msg)&&e.data===null)throw new GrowthRejected(r.status,e.msg);
            if(r.status!==200||e.code!==0||!record(e.data))throw Error('GROWTH_UNCERTAIN_RESPONSE');return e.data;
        },this.scopedOutbox(outbox)!,uuid??(this.port?.uuidV4?()=>this.port!.uuidV4!():undefined));
    }
    gachaR2(outbox:NonNullable<OnlineFortressSession['battleOutbox']>,uuid?:()=>string):StoryGachaR2Client{
        if(this.kind!=='dev'||!this.gachaR2Available)throw Error('GACHA_R2_NOT_ENABLED');const epoch=this.epoch;
        return new StoryGachaR2Client(this.config.realm,this.config.origin,async(path,body)=>{
            if(epoch!==this.epoch||this.kind!=='dev'||!(body===null?path===GACHA_R2+'/snapshot':path===GACHA_R2+'/intent'))throw Error('PREVIEW_SESSION_CHANGED');
            const token=await this.token();if(epoch!==this.epoch)throw Error('PREVIEW_SESSION_CHANGED');const r=await this.wire({method:body===null?'GET':'POST',path,headers:{'X-RH-Realm':this.config.realm,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===null?null:JSON.stringify(body)});let e:unknown;try{e=JSON.parse(r.body);}catch{throw Error('GACHA_UNCERTAIN_RESPONSE');}
            if(!record(e)||epoch!==this.epoch)throw Error('GACHA_UNCERTAIN_RESPONSE');if(r.status>=400&&r.status<500&&typeof e.code==='number'&&e.code!==0&&typeof e.msg==='string'&&/^[A-Z0-9_]+$/.test(e.msg)&&e.data===null)throw new GachaRejected(r.status,e.msg);
            if(r.status!==200||e.code!==0||!record(e.data))throw Error('GACHA_UNCERTAIN_RESPONSE');return e.data;
        },this.scopedOutbox(outbox)!,uuid??(this.port?.uuidV4?()=>this.port!.uuidV4!():undefined));
    }
    async heroBattle(outbox:NonNullable<OnlineFortressSession['battleOutbox']>,uuid=heroRequestId):Promise<HeroBattlePreviewClient>{
        if(this.kind!=='dev'||!this.heroCapability||!this.gachaR2Available)throw Error('HERO_BATTLE_NOT_ENABLED');const epoch=this.epoch;
        const snapshot=await this.gachaR2(outbox).refresh();if(epoch!==this.epoch)throw Error('PREVIEW_SESSION_CHANGED');
        const key='rh.hero.battle.v1:'+JSON.stringify([this.config.origin,this.config.realm,snapshot.playerId,snapshot.profileCreatedAt,snapshot.policySha256]);
        return new HeroBattlePreviewClient(key,this.scopedOutbox(outbox)!,async(path,body)=>{
            if(epoch!==this.epoch||this.kind!=='dev'||!path.startsWith(HERO_BATTLE_PREFIX+'/'))throw Error('PREVIEW_SESSION_CHANGED');
            const token=await this.token();if(epoch!==this.epoch)throw Error('PREVIEW_SESSION_CHANGED');const r=await this.wire({method:'POST',path,headers:{'X-RH-Realm':this.config.realm,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});if(epoch!==this.epoch)throw Error('PREVIEW_SESSION_CHANGED');let d:unknown;try{d=JSON.parse(r.body);}catch{throw Error('HERO_BATTLE_UNCERTAIN_RESPONSE');}if(record(d)&&[400,404,409].includes(r.status)&&typeof d.code==='number'&&d.code!==0&&d.data===null&&typeof d.msg==='string')throw new HeroBattleRejected(r.status,d.msg);if(r.status!==200||!record(d)||d.code!==0||!record(d.data))throw Error('HERO_BATTLE_UNCERTAIN_RESPONSE');return d.data;
        },uuid);
    }
    fortress(outbox:NonNullable<OnlineFortressSession['battleOutbox']>,uuid?:()=>string):StoryFortressClient{
        if(this.kind!=='dev')throw Error('FORTRESS_DEV_IDENTITY_ONLY');const epoch=this.epoch;
        return new StoryFortressClient(this.config.realm,this.config.origin,async(path,body)=>{
            if(epoch!==this.epoch||this.kind!=='dev'||!(body===null?path===FORTRESS_PREVIEW:(Object.values(FORTRESS_WRITES).includes(path)||path===STARTER_CLAIM)))throw Error('PREVIEW_SESSION_CHANGED');
            const token=await this.token();if(epoch!==this.epoch)throw Error('PREVIEW_SESSION_CHANGED');
            const result=await this.wire({method:body===null?'GET':'POST',path,headers:{'X-RH-Realm':this.config.realm,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===null?null:JSON.stringify(body)});
            if(epoch!==this.epoch)throw Error('PREVIEW_SESSION_CHANGED');return result;
        },this.scopedOutbox(outbox)!,uuid??(this.port?.uuidV4?()=>this.port!.uuidV4!():undefined));
    }
    async battle(outbox:OnlineFortressSession['battleOutbox'],uuid?:()=>string):Promise<OnlineBattleClient>{
        if(this.kind!=='dev')throw Error('PREVIEW_BATTLE_DEV_IDENTITY_ONLY');const token=await this.token(),epoch=this.epoch,base=this.config.origin;
        const auth:OnlineFortressSession&{realmScope:AuthRealm}={baseUrl:base,accessToken:token,realmScope:this.config.realm,battleOutbox:this.scopedOutbox(outbox),uuidV4:uuid??(this.port?.uuidV4?()=>this.port!.uuidV4!():undefined),wire:{send:async(method,url,_bearer,body)=>{
            if(epoch!==this.epoch||this.kind!=='dev'||!url.startsWith(base+'/v1/'))throw Error('PREVIEW_SESSION_CHANGED');const path=url.slice(base.length);
            if(path!=='/v1/player/state'&&!path.startsWith(STORY_CANDIDATE_PREFIX+'/'))throw Error('PREVIEW_ROUTE_INVALID');
            return this.wire({method,path,headers:{'X-RH-Realm':this.config.realm,Authorization:'Bearer '+await this.token(),'Content-Type':'application/json'},body});
        }}};
        return new OnlineBattleClient(auth,STORY_CANDIDATE_PREFIX);
    }
}
