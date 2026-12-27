/** Local-only online training client. Never sends a computed build or snapshot. */
import {OnlineBattleClient} from './OnlineBattleClient';
import type {BattleIntent,BattleSessionView,OnlineTrainingPlacementRH,BattleSettlement} from './OnlineBattleClient';
import type {OnlineFortressSession} from '../../Fortress/Online/OnlineFortressGateway';
import {TacticalPlaytestControllerV11} from '../Engine/V11/TacticalPlaytestController';
import type {TacticalSaveV11} from '../Engine/V11/TacticalPlaytestController';
export const DEV113_TRAINING_SCENARIO='rh.dev9.original16.preview';
function normalize(v:unknown):unknown {if(Array.isArray(v))return v.map(normalize);if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,x])=>[k,normalize(x)]));return v;}
const equal=(a:unknown,b:unknown)=>JSON.stringify(normalize(a))===JSON.stringify(normalize(b));
export class Dev113TrainingBridge {
    readonly client:OnlineBattleClient;
    private expected:TacticalSaveV11|null=null;
    private binding:{id:string;hash:string;pack:unknown}|null=null;
    constructor(auth:OnlineFortressSession){this.client=new OnlineBattleClient(auth,'/v1/dev113/training');}
    verifyProjection(s:BattleSessionView):TacticalPlaytestControllerV11 {return this.restore(s);}
 private restore(s:BattleSessionView):TacticalPlaytestControllerV11 {
        const p=s.deploymentPack;
        if(s.scenarioId!==DEV113_TRAINING_SCENARIO||s.trainingOnly!==true||!p||p.contentVersion!==s.contentVersion||!s.deploymentSha256||!s.participants)throw Error('TRAINING_CONTENT_MISMATCH');
        const ids=p.scenarios.find(x=>x.id===s.scenarioId)?.units.filter(x=>x.teamId==='blue').map(x=>x.instanceId).sort();
        if(!ids||!equal(ids,[...s.participants].sort()))throw Error('TRAINING_ROSTER_MISMATCH');
        if(this.binding&&this.binding.id===s.sessionId&&(this.binding.hash!==s.deploymentSha256||!equal(this.binding.pack,p)))throw Error('TRAINING_DEPLOYMENT_CHANGED');
        this.binding={id:s.sessionId,hash:s.deploymentSha256,pack:JSON.parse(JSON.stringify(p))};
        const h=TacticalPlaytestControllerV11.restore(p,s.battle.state as unknown as TacticalSaveV11);
        if(h.getPhase()!==s.battle.phase||h.getOutcome()!==s.battle.outcome||h.scenarioId!==s.scenarioId||h.getStoryAttempt()!==undefined)throw Error('TRAINING_INVALID_PROJECTION');
        if(this.expected&&!equal(h.save(),this.expected)){this.expected=null;throw Error('TRAINING_PARITY_MISMATCH');}
        this.expected=null;return h;
    }
    async open(deployment:readonly OnlineTrainingPlacementRH[],revision:string):Promise<TacticalPlaytestControllerV11>{
        const active=await this.client.resume();if(this.client.recoveredTerminal&&!active)throw Error('BATTLE_RECOVERED_TERMINAL');return this.restore(active??await this.client.enterTraining(DEV113_TRAINING_SCENARIO,revision,deployment));
    }
    async submit(command:BattleIntent):Promise<TacticalPlaytestControllerV11>{
        if(!this.client.session||this.client.hasPendingCommand())throw Error('TRAINING_NOT_READY');
        if(command.type==='ackStory')throw Error('TRAINING_NO_STORY_EVENT');
        const h=this.restore(this.client.session);
        if(command.type==='endHero'){if(!h.endHero(command.unitId))throw Error('TRAINING_ILLEGAL_PREVIEW');}
        else {const plan=h.plan(command.unitId,command.kind,command.options);if(!plan.valid||!h.commit(plan))throw Error('TRAINING_ILLEGAL_PREVIEW');}
        this.expected=h.save();try{return this.restore(await this.client.act(command));}catch(e){if(!this.client.hasPendingCommand())this.expected=null;throw e;}
    }
    async recover():Promise<TacticalPlaytestControllerV11|null>{
        if(this.client.hasPendingCommand()){await this.client.retryPending();return this.client.session?this.restore(this.client.session):null;}
        this.expected=null;const s=await this.client.resume();return s?this.restore(s):null;
    }
    async settle():Promise<BattleSettlement>{if(!this.client.session?.battle.outcome)throw Error('TRAINING_NOT_FINISHED');return this.client.settle();}
}
