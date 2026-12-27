/** A03-02: isolated candidate UI; never invokes local account settlement or commits a local host. */
import {Node,JsonAsset,resources,UITransform} from 'cc';
import {OnlineBattleSessionAdapter} from '../Battle/Online/OnlineBattleSessionAdapter';
import {STORY_CANDIDATE_CONTENT,type OnlineBattleClient,type BattleSettlement,type BattleSessionView} from '../Battle/Online/OnlineBattleClient';
import {TacticalPlaytestControllerV11,type TacticalSaveV11} from '../Battle/Engine/V11/TacticalPlaytestController';
import {parseBattleContentPackV11} from '../Battle/Engine/V11/ContentValidator';
import {V11TacticalBattleView} from '../BattleView/V11TacticalBattleView';
import {StoryDialogueView} from '../Story/StoryDialogueView';
import type {StoryScriptPack,StoryScript,StoryLine} from '../Story/StoryModel';
import {button,label,panel,ST_BG,ST_GOLD,ST_DIM} from '../Story/StoryViewUtils';

// JsonAsset has parsed JSON, not the original file bytes. Pin its canonical JSON separately.
export const CANDIDATE_PACK_JSON_SHA='cfe6a214679f8b5c7f1fb3d1d6c7282ebab2472e2d795eb6415fc8a6ff976863';
export const CANDIDATE_SCRIPT_JSON_SHA='76252b27df64f7762dbc70f3afa99e9788b94c8c49f4035ae7202d60491fc614';
export async function verifyCandidateJson(value:unknown,expected:string):Promise<void>{
    const canonical=JSON.stringify(value,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
    if(!globalThis.crypto?.subtle||typeof TextEncoder==='undefined')throw Error('PREVIEW_CONTENT_CRYPTO_UNAVAILABLE');
    const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical));
    if(Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')!==expected)throw Error('PREVIEW_CONTENT_LOCAL_HASH_MISMATCH');
}
function json(path:string):Promise<unknown>{return new Promise((resolve,reject)=>resources.load(path,JsonAsset,(err,a)=>err||!a?reject(Error('PREVIEW_ASSET_MISSING:'+path)):resolve(a.json)));}
function errorText(e:unknown){const s=e instanceof Error?e.message:String(e);return /^[A-Za-z0-9_: .\-/]{1,180}$/.test(s)?s:'PREVIEW_BATTLE_REQUEST_FAILED';}
export interface PreviewBattleCallbacks {exit:(receipt?:BattleSettlement)=>void;}
export class StoryPreviewBattleView {
    private adapter:OnlineBattleSessionAdapter|null=null;private view:V11TacticalBattleView|null=null;
    private host:TacticalPlaytestControllerV11|null=null;private script:StoryScript|null=null;
    private overlay:Node|null=null;private dialogue:StoryDialogueView|null=null;
    private busy=false;private networkBusy=false;private failed=false;private disposed=false;private postPlayed=false;
    constructor(private parent:Node,private client:OnlineBattleClient,private callbacks:PreviewBattleCallbacks){}
    async mount():Promise<void>{
        const ticket=this.client.session;if(!ticket||ticket.contentSha256!==STORY_CANDIDATE_CONTENT)throw Error('PREVIEW_TICKET_REQUIRED');
        const [raw,scripts]=await Promise.all([json('v11packs/story-battles'),json('story/dialogue_scripts')]);
        await Promise.all([verifyCandidateJson(raw,CANDIDATE_PACK_JSON_SHA),verifyCandidateJson(scripts,CANDIDATE_SCRIPT_JSON_SHA)]);
        if(this.disposed)return;
        const pack=parseBattleContentPackV11(raw),script=(scripts as StoryScriptPack).scripts[ticket.scenarioId.slice(6)];
        if(!script||script.id!==ticket.scenarioId.slice(6)||pack.contentVersion!==ticket.contentVersion)throw Error('PREVIEW_CONTENT_VERSION_MISMATCH');
        this.script=script;
        const project=(s:BattleSessionView)=>{
            const h=TacticalPlaytestControllerV11.restore(pack,s.battle.state as unknown as TacticalSaveV11);
            const controllable=h.battle?.getUnits().map(u=>u.unitId).filter(id=>h.canControl(id)).sort();
            if(h.scenarioId!==ticket.scenarioId||h.getPhase()!==s.battle.phase||h.getOutcome()!==s.battle.outcome||h.battle?.getRound()!==s.battle.round||h.peekStoryPresentation()?.id!==(s.battle.pendingStory??undefined)||h.getTurnMode()!==s.battle.turnMode||h.getExpectedPickerTeamId()!==s.battle.expectedTeam||JSON.stringify(controllable)!==JSON.stringify(s.battle.controllable))throw Error('PREVIEW_SERVER_PROJECTION_MISMATCH');
            this.host=h;
        };
        const adapter=await OnlineBattleSessionAdapter.open(this.client,pack,STORY_CANDIDATE_CONTENT,{verifyProjection:project,onError:e=>{if(!this.disposed)this.failure(e);},onCommandBusy:b=>{this.networkBusy=b;this.block();}});
        if(this.disposed){adapter.dispose();return;}this.adapter=adapter;
        if(!this.host)throw Error('PREVIEW_PROJECTION_REQUIRED');
        this.view=new V11TacticalBattleView(()=>this.exitMenu(),()=>this.recover(),()=>this.recover());
        this.view.bind(this.host,adapter,()=>this.host!);
        const cursor=adapter.getPresentationCursor();this.view.resetPresentationCheckpoint(cursor.engineSequence,cursor.sessionSequence);
        this.view.setStoryPreviewControls({canEndFaction:()=>this.ready()&&adapter.canEndFaction(),endFaction:()=>this.run(async()=>{const r=await adapter.endFaction();if(!r.accepted)throw Error(r.reasonCode??'PREVIEW_ACTION_REJECTED');})});
        this.view.setLoading('联网权威战斗 · 服务器自动保存 · 设置中可恢复连接或退出');this.block();
    }
    private ready(){return !this.disposed&&!this.busy&&!this.networkBusy&&!this.failed&&!this.overlay&&!this.dialogue&&!this.view?.hasPendingPresentation;}
    private block(){this.view?.setNetworkBlocked(this.busy||this.networkBusy||this.failed);this.view?.setStoryModalOpen(!!this.overlay||!!this.dialogue);}
    private clearOverlay(){this.overlay?.destroy();this.overlay=null;this.dialogue?.destroy();this.dialogue=null;this.block();}
    private modal(title:string,body:string,actions:Array<{text:string;run:()=>void}>){
        this.clearOverlay();const w=Math.min(700,this.parent.getComponent(UITransform)?.contentSize.width??700);
        this.overlay=panel(this.parent,'A03BattleModal',0,0,w,270,ST_BG);
        label(this.overlay,'Heading',title,0,95,w-32,48,25,ST_GOLD);label(this.overlay,'Body',body,0,18,w-36,100,18);
        actions.forEach((a,i)=>button(this.overlay!,'Action'+i,a.text,(i-(actions.length-1)/2)*(w-24)/actions.length,-88,(w-42)/actions.length,52,()=>{if(!this.busy&&!this.networkBusy&&!this.disposed)a.run();}));this.block();
    }
    private run(fn:()=>Promise<void>,recovery=false){
        if(this.disposed||this.busy||this.networkBusy||(!recovery&&this.failed))return;
        this.busy=true;this.block();void fn().catch(e=>{if(!this.disposed)this.failure(e);}).finally(()=>{this.busy=false;if(!this.disposed){this.block();this.view?.refreshStory();}});
    }
    private failure(e:unknown){this.failed=true;this.modal('联网战斗暂停',errorText(e)+'\n未确认的请求将按原编号恢复，不使用离线存档。',[{text:'恢复连接',run:()=>this.recover()},{text:'保留会话返回',run:()=>this.leave()}]);}
    private recover(){if(this.disposed||this.busy||this.networkBusy||this.view?.hasPendingPresentation)return;
        this.run(async()=>{
            if(this.client.hasPendingCommand())await this.client.retryPending();
            const active=await this.client.active();if(this.disposed)return;
            if(!active){const r=this.client.recoveredSettlement??undefined;this.client.recoveredSettlement=null;this.client.recoveredTerminal=false;this.leave(r);return;}
            await this.adapter!.recover();if(this.disposed)return;this.failed=false;this.clearOverlay();this.view?.clearOnlinePreview();this.view?.setLoading('已恢复服务器权威状态');
        },true);
    }
    private leave(receipt?:BattleSettlement){if(this.disposed||this.networkBusy)return;this.callbacks.exit(receipt);}
    private exitMenu(){if(!this.ready())return;this.modal('离开联网战斗','保留票据可以稍后恢复。放弃战斗不可撤回，且无奖励。',[
        {text:'继续战斗',run:()=>this.clearOverlay()},{text:'保留返回',run:()=>this.leave()},{text:'确认放弃',run:()=>this.run(async()=>{const r=await this.client.forfeit();if(!this.disposed)this.leave(r);})}]);}
    private showDialogue(lines:ReadonlyArray<StoryLine>,phase:'inBattle'|'postBattle',done:()=>void){
        this.dialogue=new StoryDialogueView(this.parent,lines,phase,()=>{this.dialogue=null;if(!this.disposed){this.block();done();}},phase==='postBattle'?this.script?.background:undefined);this.block();
    }
    private acknowledge(id:string){this.clearOverlay();this.run(async()=>{const r=await this.adapter!.acknowledgeStory(id);if(!r.accepted)throw Error(r.reasonCode??'PREVIEW_STORY_ACK_FAILED');});}
    tick(dt:number){if(this.disposed)return;this.view?.tick(dt);this.dialogue?.tick(dt);if(!this.ready()||!this.host||!this.script)return;
        const queued=this.host.peekStoryPresentation();
        if(queued){const lines=this.script.combatEvents?.find(e=>e.id===queued.presentationId)?.lines??[];
            const tile=queued.cameraPointId?this.host.deployment.scenario.storyRules?.cameraPoints?.[queued.cameraPointId]:undefined;if(tile)this.view?.focusStoryTile(tile);
            if(lines.length)this.showDialogue(lines,'inBattle',()=>this.acknowledge(queued.id));
            else this.modal('战斗剧情确认','当前事件：'+queued.id+'。此事件无对白文本，请确认继续。',[{text:'继续',run:()=>this.acknowledge(queued.id)}]);return;
        }
        const outcome=this.host.getOutcome();if(!outcome)return;
        if(!this.postPlayed){this.postPlayed=true;let lines=this.script.postBattleResults?.[outcome]??this.script.phases.postBattle??[];
            const reason=outcome==='defeat'?this.host.getStoryFailureReason():null;if(reason)lines=[{speaker:'系统',text:reason},...lines];
            if(lines.length){this.showDialogue(lines,'postBattle',()=>this.finishMenu());return;}}
        this.finishMenu();
    }
    private finishMenu(){const outcome=this.client.session?.battle.outcome;if(!outcome)return;
        this.modal('战斗结束',({victory:'胜利',defeat:'失败',draw:'平局'})[outcome]+' · 请领取服务器结算回执。',[{text:'保留会话返回',run:()=>this.leave()},{text:'确认结算',run:()=>this.run(async()=>{if(this.client.session?.battle.pendingStory||!this.client.session?.battle.outcome)throw Error('PREVIEW_BATTLE_NOT_FINISHED');const r=await this.client.settle();if(!this.disposed)this.leave(r);})}]);
    }
    destroy(){if(this.disposed)return;this.disposed=true;this.clearOverlay();this.view?.destroy();this.view=null;this.adapter?.dispose();this.adapter=null;}
}
