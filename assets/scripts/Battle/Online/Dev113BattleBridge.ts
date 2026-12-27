/** DEV113 loopback acceptance bridge. The host is a server snapshot projection,
 * never the source of an accepted command or campaign reward. */
import {OnlineBattleClient} from './OnlineBattleClient';
import type {BattleIntent,BattleSessionView} from './OnlineBattleClient';
import {createOnlineXhrWire} from '../../Fortress/Online/OnlineFortressGateway';
import type {OnlineFortressSession} from '../../Fortress/Online/OnlineFortressGateway';
import {TacticalPlaytestControllerV11} from '../Engine/V11/TacticalPlaytestController';
import type {TacticalSaveV11} from '../Engine/V11/TacticalPlaytestController';
import type {BattleContentPackV11} from '../Engine/V11/Contracts';
// Approved source bytes, pinned by release.dev113.manifest.json, not by remote input.
export const DEV113_CONTENT_SHA256='8be3f0ecd3c92d90376a1782f3d2cfef963e4d270f4493fcc2db900e08a02f59';
function normalized(v:unknown):unknown {if(Array.isArray(v))return v.map(normalized);if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,x])=>[k,normalized(x)]));return v;}
const equivalent=(a:unknown,b:unknown)=>JSON.stringify(normalized(a))===JSON.stringify(normalized(b));
export class Dev113BattleBridge {
 readonly client:OnlineBattleClient;
 private expected: TacticalSaveV11|null=null;
 constructor(private readonly auth:OnlineFortressSession,private readonly pack:BattleContentPackV11,readonly scenarioId:string){
  if(pack.contentVersion!=='rh-v35-dev113-story-approved-1'||!['story.0-1','story.0-2'].includes(scenarioId))throw Error('DEV113_CONTENT_MISMATCH');
  this.client=new OnlineBattleClient(auth,'/v1/dev113/battle');
 }
 verifyProjection(s:BattleSessionView):TacticalPlaytestControllerV11 {return this.restore(s);}
 private restore(s:BattleSessionView):TacticalPlaytestControllerV11 {
  if(s.scenarioId!==this.scenarioId||s.contentSha256!==DEV113_CONTENT_SHA256||s.contentVersion!==this.pack.contentVersion)throw Error('DEV113_SESSION_OR_CONTENT_MISMATCH');
  const h=TacticalPlaytestControllerV11.restore(this.pack,s.battle.state as unknown as TacticalSaveV11);
  if(h.scenarioId!==s.scenarioId||h.getPhase()!==s.battle.phase||h.getOutcome()!==s.battle.outcome||h.getStoryAttempt()!==undefined)throw Error('DEV113_INVALID_SERVER_PROJECTION');
  if(this.expected&&!equivalent(h.save(),this.expected)){this.expected=null;throw Error('DEV113_PREVIEW_PARITY_MISMATCH');}
  this.expected=null;return h;
 }
 private async revision():Promise<string>{
  const w=this.auth.wire??createOnlineXhrWire(),r=await w.send('GET',this.auth.baseUrl.replace(/\/$/,'')+'/v1/player/state',this.auth.accessToken,null);
  const e=JSON.parse(r.body);if(r.status!==200||e.code!==0||typeof e.data?.stateRevision!=='string'||!/^\d+$/.test(e.data.stateRevision))throw Error('DEV113_PLAYER_STATE_INVALID');return e.data.stateRevision;
 }
 async open():Promise<{host:TacticalPlaytestControllerV11;resumed:boolean}>{
  const s=await this.client.resume();if(this.client.recoveredTerminal&&!s)throw Error('BATTLE_RECOVERED_TERMINAL');if(s)return{host:this.restore(s),resumed:true};
  return{host:this.restore(await this.client.enter(this.scenarioId,await this.revision())),resumed:false};
 }
 async submit(command:BattleIntent):Promise<TacticalPlaytestControllerV11>{
  if(!this.client.session)throw Error('DEV113_NO_SESSION');
  const projected=this.restore(this.client.session);
  // Detached preview uses the exact intent. Never commit the rendered host.
  if(command.type==='ackStory')projected.acknowledgeStoryPresentation(command.presentationId);
  else if(command.type==='endHero'){if(!projected.endHero(command.unitId))throw Error('DEV113_ILLEGAL_PREVIEW');}
  else {const d=projected.plan(command.unitId,command.kind,command.options);if(!d.valid||!projected.commit(d))throw Error('DEV113_ILLEGAL_PREVIEW');}
  this.expected=projected.save();try{return this.restore(await this.client.act(command));}catch(e){if(!this.client.hasPendingCommand())this.expected=null;throw e;}
 }
 async recover():Promise<TacticalPlaytestControllerV11|null>{
  if(this.client.hasPendingCommand()){
   await this.client.retryPending();return this.client.session?this.restore(this.client.session):null;
  }
  this.expected=null;const s=await this.client.resume();return s?this.restore(s):null;
 }
 async settle():Promise<void>{if(!this.client.session?.battle.outcome)throw Error('DEV113_NOT_FINISHED');await this.client.settle();}
}
