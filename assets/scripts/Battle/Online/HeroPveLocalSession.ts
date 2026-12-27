import {TacticalV11SessionAdapter} from '../Session/TacticalV11SessionAdapter';
import {TacticalPlaytestControllerV11,type TacticalSaveV11} from '../Engine/V11/TacticalPlaytestController';
import type {BattleContentPackV11} from '../Engine/V11/Contracts';
import type {BattleIntent,BattleSessionPort,BattleSessionUpdate,BattleSessionSubscribeOptions} from '../Session/BattleSessionPort';
import {cloneSessionDto} from '../Session/contracts/BattleSessionTypes';
import type {CandidateBattleIntent} from './OnlineBattleClient';
import type {HeroBattleView} from './HeroBattlePreviewClient';
/** Isolated PVE candidate. No network or reward mutation during local execution. */
export class HeroPveLocalSession implements BattleSessionPort {
 readonly sessionId:string;
 private readonly buildSha256:string;
 private readonly host:TacticalPlaytestControllerV11;
 private readonly local:TacticalV11SessionAdapter;
 private readonly commands:CandidateBattleIntent[]=[];
 private readonly previews=new Map<string,BattleIntent>();
 private busy=false;private failed=false;private disposed=false;
 constructor(entry:HeroBattleView,pack:BattleContentPackV11,checkpoint?:ReturnType<HeroPveLocalSession['record']>,private persist?:(record:ReturnType<HeroPveLocalSession['record']>)=>void){
  if(entry.status!=='active'||entry.sequence!==0||entry.battle.phase!=='player'||entry.battle.outcome!==null)throw Error('PVE_INITIAL_ENTRY_REQUIRED');
  this.sessionId=entry.sessionId;this.buildSha256=entry.buildSha256;this.host=TacticalPlaytestControllerV11.restore(pack,entry.battle.state as unknown as TacticalSaveV11);
  if(this.host.scenarioId!=='hero.build.preview.v1'||this.host.getPhase()!=='player'||this.host.getOutcome()!==null)throw Error('PVE_INITIAL_STATE_INVALID');
  if(checkpoint){if(checkpoint.sessionId!==this.sessionId||checkpoint.buildSha256!==this.buildSha256||!Array.isArray(checkpoint.commands)||checkpoint.commands.length>256)throw Error('PVE_CHECKPOINT_INVALID');this.host=TacticalPlaytestControllerV11.restore(pack,checkpoint.state);this.commands.push(...cloneSessionDto(checkpoint.commands));if(this.host.scenarioId!=='hero.build.preview.v1'||this.host.getOutcome()!==checkpoint.clientResult)throw Error('PVE_CHECKPOINT_INVALID');}
  this.local=new TacticalV11SessionAdapter(this.host,{sessionId:this.sessionId});
 }
 getProjectedHost(){return this.host;}
 get commandInFlight(){return this.busy;}
 get needsRecovery(){return this.failed;}
 private ready(){if(this.disposed||this.failed||this.busy||this.commands.length>=256||this.host.getOutcome())throw Error('PVE_NOT_READY');}
 getReadModel(){return this.local.getReadModel();}
 async startBattle(){return this.getReadModel();} // already started by authority
 async preview(intent:BattleIntent){this.ready();const copy=cloneSessionDto(intent);const p=await this.local.preview(copy);this.ready();this.previews.set(p.previewId,copy);if(this.previews.size>32)this.previews.delete(this.previews.keys().next().value!);return p;}
 cancelPreview(id:string){this.previews.delete(id);this.local.cancelPreview(id);}
 private async execute(command:CandidateBattleIntent,fn:()=>ReturnType<BattleSessionPort['commit']>){
  this.ready();this.busy=true;this.previews.clear();const before=JSON.stringify(this.host.save());
  try{const r=await fn();if(r.accepted){this.commands.push(cloneSessionDto(command));this.persist?.(this.snapshot());}else if(JSON.stringify(this.host.save())!==before)this.failed=true;return r;}
  catch(e){this.failed=true;throw e;}finally{this.busy=false;}
 }
 async commit(id:string){this.ready();const intent=this.previews.get(id);if(!intent)throw Error('PVE_PREVIEW_UNKNOWN');const {kind,unitId,...options}=intent;return this.execute({type:'act',kind,unitId,options},()=>this.local.commit(id));}
 async endActivation(unitId:string){return this.execute({type:'endHero',unitId},()=>this.local.endActivation(unitId));}
 /** Diagnostic record only. Never authorizes permanent rewards. */
 record(){if(this.disposed||this.failed||this.busy)throw Error('PVE_RECORD_UNAVAILABLE');return this.snapshot();}
 private snapshot(){return cloneSessionDto({sessionId:this.sessionId,buildSha256:this.buildSha256,commands:this.commands,clientResult:this.host.getOutcome(),state:this.host.save()});}
 subscribe(f:(u:BattleSessionUpdate)=>void,options?:BattleSessionSubscribeOptions){return this.local.subscribe(f,options);}
 dispose(){this.disposed=true;this.previews.clear();this.local.dispose();}
}
