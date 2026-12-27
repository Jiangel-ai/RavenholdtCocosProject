import {StoryPreviewView} from './StoryPreviewView';
import { FINAL_SCENES, DEV111_PREVIEW_FLAG, DEV111_PREVIEW_PACK, DEV113_APPROVED_FLAG, DEV113_APPROVED_PACK, DEV113_ONLINE_FLAG, DEV113_TRAINING_FLAG, BATTLE_HANDOFF_KEY, resolveLauncherRoute, storySaveSuffix, tacticalSaveKey as makeTacticalSaveKey } from './LauncherRoutePolicy';
import { _decorator, Button, Canvas, Camera, Color, Component, director, find,
    Label, Layers, Node, JsonAsset, resources, sys, UITransform, view } from 'cc';
import * as ccNamespace from 'cc';
import { V11TacticalBattleView } from '../BattleView/V11TacticalBattleView';
import { loadBattlePackV11 } from '../Battle/Engine/Adapters/CocosBattleLoaderV11';
import { TacticalPlaytestControllerV11 } from '../Battle/Engine/V11/TacticalPlaytestController';
import type { TacticalSaveV11 } from '../Battle/Engine/V11/TacticalPlaytestController';
import { getFortressModuleFactory, FORTRESS_DEBUG_KEYS } from '../Fortress/FortressContracts';
import type { FortressModuleHandle } from '../Fortress/FortressContracts';
// 必须是有名字的 import：副作用导入（`import '...'`）在模块**不存在**时 tsc 不报
// TS2307，会让「FortressModule 忘了落地」变成回归全绿的假绿灯。namespace import
// 既触发模块顶层注册，又让编译器强制解析该模块并把它的依赖链拉进同一次编译。
import * as FortressModule from '../Fortress/FortressModule';
import { planFortressLayout } from '../Fortress/Visual/FortressAdaptiveLayout';
import { getOnlineFortressSession,isOnlineFortressRequired,createOnlineXhrWire } from '../Fortress/Online/OnlineFortressGateway';
import {Dev113BattleBridge} from '../Battle/Online/Dev113BattleBridge';
import {OnlineBattleSessionAdapter} from '../Battle/Online/OnlineBattleSessionAdapter';
import {Dev113TrainingBridge} from '../Battle/Online/Dev113TrainingBridge';
import type {BattleIntent,OnlineTrainingPlacementRH} from '../Battle/Online/OnlineBattleClient';
import { showStorySelection, showStoryDialogue, showStoryBlock, localAccountStoryState, settleLocalStoryBattle, completeLocalDialogueNode, LOCAL_FORTRESS_SNAPSHOT_KEY } from '../Story/StoryStageController';
import { getStorySelection, clearStorySelection } from '../Story/StoryModel';
import { loadStoryScript } from '../Story/StoryStageController';
import { StoryCombatTriggers } from '../Story/StoryCombatTriggers';
import { StoryDialogueView } from '../Story/StoryDialogueView';
import type {StoryScript} from '../Story/StoryModel';
import {panel as storyPanel,label as storyLabel,button as storyButton} from '../Story/StoryViewUtils';
import type { StorySelectView } from '../Story/StorySelectView';
import {HeroRosterStorageRH} from '../HeroState/HeroRosterStorageRH';
import {HeroRosterViewRH,projectGlobalHeroRosterRH,projectServerHeroRosterRH} from '../HeroState/HeroRosterViewRH';
import {loadOnlineHeroRosterRH} from '../HeroState/OnlineHeroRosterRH';
import {HeroDevelopmentAccountRH,LEGACY_ROSTER_KEY,approvedHeroExperienceCurveRH} from '../HeroState/HeroDevelopmentAccountRH';
import type {GlobalBattleLeaseRH,HeroExperienceCurveRH} from '../HeroState/GlobalHeroStateRH';
import {prepareGlobalBattleRH,assembleGlobalBattleRH,receiptFromCompletedBattleRH} from '../HeroState/HeroBattleBridgeRH';
import type {BattleContentPackV11} from '../Battle/Engine/V11/Contracts';
import type {HeroGrowthPackRH} from '../Battle/Engine/V11/HeroGrowthResolver';
import {projectStoryAccountReserves} from '../Battle/Engine/V11/StoryAccountSnapshot';
import {parseBattleContentPackV11} from '../Battle/Engine/V11/ContentValidator';
void FortressModule;

const { ccclass, property } = _decorator;
const TACTICAL_PACK = 'v11packs/playtest-tactical';
const TACTICAL_SCENARIO = 'scenario.v11-lab';
/** Local roster is an OFFLINE DEV cache; online roster always comes from server. */
const OFFLINE_GLOBAL_HERO_KEY = LEGACY_ROSTER_KEY;
const DEV_GLOBAL_BATTLE_FLAG = 'ravenholdt.dev.globalHeroes.battle';
const DEV_GLOBAL_SEED_FLAG = 'ravenholdt.dev.globalHeroes.seedFourSR';
const DEV_GLOBAL_SEQ_KEY = 'ravenholdt.dev.globalHeroes.battleSeq';
const RH_DEV_PACK_PATH = 'ravenholdt/m23-development-battle';
/** Explicit OFFLINE four-hero test, never an online P2 battle ticket. */
const RH_M34_TRAINING_FLAG = 'ravenholdt.dev.m34.training';
const RH_M34_TRAINING_PACK = 'ravenholdt/m34-training-battle';
const RH_M34_SCENARIO = 'rh.training.equipment';
const RH_GROWTH_PATH = 'ravenholdt/hero-growth-v1.3';
const RH_XP_DEV_PATH = 'ravenholdt/m3-dev-experience-curve';
const FORTRESS_FINAL_FLAGS = ['stageB', 'stageC', 'stageD', 'stageE', 'stageF'] as const;
function clearLocalStorageKey(key: string): void {
    const store = sys.localStorage as typeof sys.localStorage & { removeItem?: (key: string) => void };
    if (typeof store.removeItem === 'function') store.removeItem(key);
    else store.setItem(key, ''); // headless test shim compatibility
}



/**
 * 临时调试按钮（断网开关）的几何 —— **后期随调试通道整体移除**（与 route_toggle 同一命运）。
 *
 * 位置依据（M1 修复轮 / QA C-02 / R-04：断网→恢复→重放必须在同一会话里可走）：
 *   · 与「进入战斗」（route_toggle）**同排同尺寸**：dock 命中约定 y608..696
 *     （hotspots.meta.constraints.dockHitAreas.hitY = 608 / hitH = 88 / minHitSide = 88）；
 *   · x 取 dock 行内**唯一不覆盖任何真实入口**的空位 **228..316**：dock 五个真实入口从
 *     collect(324..604) 起向右排，左栏 leftRail(140..196) 到 608 为止 —— 228..316 与两者
 *     都不相交，且与 collect 的间隙取 **8px**（324 − 316 = 8），正好守住
 *     `hotspots.meta.constraints.minGapRecommended = 8`（dock 真实入口之间同样都是 8：
 *     700−604… 836−828… 972−964… 1108−1100 全部为 8）。原先试算的 232..320 只留 4px，
 *     低于该建议值 → 误触会落到「搜集」，故按裁定右移 4px（尺寸/纵向不变）。
 *   · 设计坐标 → cocos 中心原点（fullCanvas 1560×720，与 route_toggle 同一换算）：
 *     posX = 228 + 88/2 − 1560/2 = **−508** ; posY = 360 − (608 + 88/2) = **−292**。
 *   · **不入 hotspots.json、不进热点数**（它是调试件，不是设计数据；改 JSON 会牵动
 *     prefab 校验与双副本 sha 红线）。
 *
 * 层级说明（如实记录）：本按钮挂在 UI Canvas 上、位于要塞模块根节点之后，
 * 因此**详情面板的遮罩盖不到它**（遮罩在模块子树内）。它只切离线态，不影响
 * 「遮罩吞输入」的验收判据（那条判的是真实 dock 入口）。
 */
const DEBUG_OFFLINE_BTN_SIZE = 88;
const DEBUG_OFFLINE_BTN_POS_X = -508;
const DEBUG_OFFLINE_BTN_POS_Y = -292;
/** 按钮文案 = **当前连接态**（不是"点了会变成什么"）：在线 / 离线。 */
const DEBUG_OFFLINE_TEXT_ONLINE = '在线';
const DEBUG_OFFLINE_TEXT_OFFLINE = '离线';
const DEBUG_OFFLINE_FONT_SIZE = 20;
const DEBUG_OFFLINE_LINE_H = 24;
/** 布尔调试键的两种真值写法（与 FortressModule 读同一份 `localStorage` 约定）。 */
const DEBUG_FLAG_ON = '1';
const DEBUG_FLAG_TRUE = 'true';

/** Single production entry: v11 tactical deployment + battle. No v10/old playtest routing. */
@ccclass('GameLauncher')
export class GameLauncher extends Component {
    @property({ tooltip: '玩家阵营 ID' }) playerTeamId = 'blue';
    @property({ tooltip: 'v11 战术存档键' }) tacticalSaveKey = 'ravenholdt.v11.tactical';
    @property({ tooltip: '横屏安全区域左边距' }) v11SafeInsetLeft = 0;
    @property({ tooltip: '横屏安全区域右边距' }) v11SafeInsetRight = 0;
    @property({ tooltip: '横屏安全区域上边距' }) v11SafeInsetTop = 0;
    @property({ tooltip: '横屏安全区域下边距' }) v11SafeInsetBottom = 0;
    /** 入口路由。默认 battle 时 start() 走原有路径，回归与真机行为逐字不变。 */
    @property({ tooltip: '旧入口兼容（正式场景请使用 sceneRole）' }) entryRoute: string = 'battle';
    @property({ tooltip: '正式场景角色：fortress | preparation | battle | story-select | story-dialogue' })
    sceneRole: string = 'legacy';
    @property({ tooltip: 'A03本地联网主线验收入口（仅开发，默认关闭）' }) onlineStoryPreview = false;
    private storyPreview:StoryPreviewView|null=null;
    private finalFlagSnapshot: Array<{ key: string; value: string | null }> = [];
    private finalTransitioning = false;
    private dev111StoryPreview = false;
    private dev113ApprovedStory = false;
    private dev113Online:Dev113BattleBridge|Dev113TrainingBridge|null=null;
    private onlineSession:OnlineBattleSessionAdapter|null=null;
    private dev113TrainingPanel:Node|null=null;
    private canUseDev113Training():boolean{
        const auth=getOnlineFortressSession();return !!auth&&/^http:\/\/127\.0\.0\.1(?::\d+)?\/?$/.test(auth.baseUrl)&&sys.localStorage.getItem(DEV113_TRAINING_FLAG)==='1'&&!getStorySelection();
    }
    private trainingReturn():string{return this.dev113Online instanceof Dev113TrainingBridge?FINAL_SCENES.fortress:FINAL_SCENES.storySelect;}
    private clearTrainingPanel():void{if(this.dev113TrainingPanel){this.dev113TrainingPanel.parent=null;this.dev113TrainingPanel.destroy();this.dev113TrainingPanel=null;}}
    private async bindTrainingHost(host:TacticalPlaytestControllerV11):Promise<void>{
        this.clearTrainingPanel();if(!this.view)this.view=new V11TacticalBattleView(()=>this.restart(),()=>this.save(),()=>this.load(),{left:this.v11SafeInsetLeft,right:this.v11SafeInsetRight,top:this.v11SafeInsetTop,bottom:this.v11SafeInsetBottom});
        await this.bindDev113Online(host);
    }
    private async startDev113Training(generation:number):Promise<void>{
        if(this.sceneRole==='preparation'){this.openFinalScene(FINAL_SCENES.battle);return;}
        const auth=getOnlineFortressSession();if(!auth)throw Error('TRAINING_AUTH_REQUIRED');
        const bridge=new Dev113TrainingBridge({...auth,battleOutbox:sys.localStorage});this.dev113Online=bridge;this.dev113Busy=true;
        try{
            const resumed=await bridge.recover();if(!this.node.isValid||generation!==this.generation)return;
            if(resumed){await this.bindTrainingHost(resumed);return;}
            if(bridge.client.recoveredTerminal){this.openFinalScene(FINAL_SCENES.fortress);return;}
            const wire=auth.wire??createOnlineXhrWire(),response=await wire.send('GET',auth.baseUrl.replace(/\/$/,'')+'/v1/player/state',auth.accessToken,null);
            const env=JSON.parse(response.body);if(response.status!==200||env.code!==0||typeof env.data?.stateRevision!=='string')throw Error('TRAINING_PLAYER_REVISION_INVALID');
            const revision=env.data.stateRevision;
            const heroes=(await loadOnlineHeroRosterRH(auth)).filter(h=>['rh.lorn','rh.kai','rh.veil','rh.elia'].includes(h.templateId)&&h.expedition.injury==='healthy'&&h.expedition.expeditionId===null);
            if(!this.node.isValid||generation!==this.generation)return;
            const placed:OnlineTrainingPlacementRH[]=[];let chosen='',page=0,message='选择人物，再选择战场允许的出战格。';
            const draw=()=>{
                if(!this.node.isValid||generation!==this.generation)return;
                this.clearTrainingPanel();const root=storyPanel(this.ensureUICanvas(),'Dev113TrainingDeployment',0,0,1040,610);this.dev113TrainingPanel=root;
                storyLabel(root,'TrainingTitle','联网训练布阵 · 本地验收 · 2～4人',0,268,1000,42,26);
                storyLabel(root,'TrainingHelp',message,0,216,1000,40,18);
                const visible=heroes.slice(page*5,page*5+5);const names:Record<string,string>={'rh.lorn':'洛恩','rh.kai':'凯伊','rh.veil':'薇尔','rh.elia':'艾莉亚'};
                visible.forEach((h,i)=>{const slot=placed.find(p=>p.heroInstanceId===h.instanceId);storyButton(root,'TrainingHero_'+i,`${chosen===h.instanceId?'▶ ':''}${names[h.templateId]??h.templateId} Lv.${h.level} · ${h.skillSlots??2}槽${slot?' · 已上阵':''}`,-288,155-i*62,390,52,()=>{chosen=h.instanceId;draw();},!this.dev113Busy);});
                storyButton(root,'TrainingPrev','上一页',-392,-175,170,42,()=>{page--;draw();},page>0&&!this.dev113Busy);
                storyButton(root,'TrainingNext','下一页',-190,-175,170,42,()=>{page++;draw();},(page+1)*5<heroes.length&&!this.dev113Busy);
                for(let y=0;y<5;y++)for(let x=0;x<2;x++){
                    const tile=placed.find(p=>p.position.x===x&&p.position.y===y);
                    const caption=tile?`${tile.heroInstanceId}\n(${x},${y})`:`空格 (${x},${y})`;
                    storyButton(root,`TrainingTile_${x}_${y}`,caption,60+x*198,155-y*62,180,52,()=>{
                        if(!chosen){message='请先选择人物。';draw();return;}
                        if(tile&&tile.heroInstanceId!==chosen){message='该格已有其他人物，请选择空格。';draw();return;}
                        const prior=placed.findIndex(p=>p.heroInstanceId===chosen);
                        if(prior<0&&placed.length>=4){message='最多4人，请先撤下一人。';draw();return;}
                        if(prior>=0)placed.splice(prior,1);placed.push({heroInstanceId:chosen,position:{x,y}});message=`已上阵 ${placed.length}/4`;draw();
                    },!this.dev113Busy);
                }
                storyButton(root,'TrainingBench','撤下选中人物',280,-175,240,42,()=>{const i=placed.findIndex(p=>p.heroInstanceId===chosen);if(i>=0)placed.splice(i,1);draw();},placed.some(p=>p.heroInstanceId===chosen)&&!this.dev113Busy);
                storyButton(root,'TrainingBack','返回要塞',-310,-255,220,54,()=>this.openFinalScene(FINAL_SCENES.fortress));
                storyButton(root,'TrainingStart',`开始联网训练（${placed.length}/4）`,100,-255,350,54,()=>{
                    if(this.dev113Busy)return;this.dev113Busy=true;message='服务器正在核对拥有资格、装备、技能槽及位置…';draw();
                    const deployment=placed.map(p=>({heroInstanceId:p.heroInstanceId,position:{...p.position}}));
                    void bridge.open(deployment,revision).then(h=>{if(this.node.isValid&&generation===this.generation)return this.bindTrainingHost(h);}).catch(e=>{
                        if(!this.node.isValid||generation!==this.generation)return;
                        if(bridge.client.hasPendingCommand()||bridge.client.session){this.clearTrainingPanel();this.showDev113Error(e);}else{this.dev113Busy=false;message=String(e)+'（刷新账号或调整布阵后重试）';draw();}
                    }).finally(()=>{if(this.node.isValid&&generation===this.generation){this.dev113Busy=false;this.view?.setNetworkBlocked(!!this.dev113Error);}});
                },placed.length>=2&&!this.dev113Busy);
            };
            this.dev113Busy=false;draw();
        }catch(e){if(this.node.isValid&&generation===this.generation)this.showDev113Error(e);}
        finally{if(this.node.isValid&&generation===this.generation)this.dev113Busy=false;}
    }
    private dev113Busy=false;
    private dev113Error:Node|null=null;
    private canUseDev113Online():boolean{
        const auth=getOnlineFortressSession(),sid=getStorySelection()?.scenarioId;
        return !!auth&&/^http:\/\/127\.0\.0\.1(?::\d+)?\/?$/.test(auth.baseUrl)&&sys.localStorage.getItem(DEV113_ONLINE_FLAG)==='1'&&['story.0-1','story.0-2'].includes(sid??'');
    }
    private async bindDev113Online(host:TacticalPlaytestControllerV11):Promise<void>{
        const bridge=this.dev113Online,view=this.view,gen=this.generation;
        if(!bridge||!view||!bridge.client.session)throw Error('ONLINE_BIND_REQUIRED');
        view.setNetworkBlocked(true);
        let projection=host;
        const ticket=bridge.client.session;
        const adapter=await OnlineBattleSessionAdapter.open(bridge.client,ticket.deploymentPack??host.basePack,ticket.contentSha256,{
            dispatch: command=>bridge.submit(command),
            verifyProjection: s=>{projection=bridge.verifyProjection(s);},
            onError: error=>{if(this.node.isValid&&gen===this.generation&&this.view===view)this.showDev113Error(error);},
            onCommandBusy: busy=>{if(this.node.isValid&&gen===this.generation&&this.view===view){this.dev113Busy=busy;view.setNetworkBlocked(busy||!!this.dev113Error);}}
        });
        if(!this.node.isValid||gen!==this.generation||this.view!==view){adapter.dispose();return;}
        this.onlineSession=adapter;this.host=projection;
        view.bind(projection,adapter,()=>{this.host=projection;return projection;});
        const cursor=adapter.getPresentationCursor();view.resetPresentationCheckpoint(cursor.engineSequence,cursor.sessionSequence);
        this.view?.setLoading(this.dev113Online instanceof Dev113TrainingBridge?'联网训练验收 · 权威阵容，服务器自动保存':'DEV113 联网验收 · 服务器已确认，自动保存');
    }
    private async startDev113Online(generation:number,scenarioId:string):Promise<void>{
        if(this.sceneRole==='preparation'){this.openFinalScene(FINAL_SCENES.battle);return;}
        const auth=getOnlineFortressSession();if(!auth)throw Error('DEV113_AUTH_REQUIRED');
        this.dev113Busy=true;
        this.view=new V11TacticalBattleView(()=>this.restart(),()=>this.save(),()=>this.load(),{left:this.v11SafeInsetLeft,right:this.v11SafeInsetRight,top:this.v11SafeInsetTop,bottom:this.v11SafeInsetBottom});
        this.view.setLoading('正在连接 DEV113 权威服务器…');this.view.setNetworkBlocked(true);
        try{
            const pack=await loadBattlePackV11(DEV113_APPROVED_PACK);
            if(!this.node.isValid||generation!==this.generation)return;
            this.dev113Online=new Dev113BattleBridge({...auth,battleOutbox:sys.localStorage},pack,scenarioId);
            const result=await this.dev113Online.open();
            if(!this.node.isValid||generation!==this.generation)return;
            await this.bindDev113Online(result.host);
            // Fixed story actors; no client-side deployment or account settlement number.
            await this.startStoryBattleOverlay(result.resumed?'inBattle':'preBattle');
        }catch(e){if(this.node.isValid&&generation===this.generation){if(String(e).includes('BATTLE_RECOVERED_TERMINAL'))this.openFinalScene(this.trainingReturn());else this.showDev113Error(e);}}
        finally{if(this.node.isValid&&generation===this.generation){this.dev113Busy=false;this.view?.setNetworkBlocked(!!this.dev113Error);}}
    }
    private showDev113Error(error:unknown):void{
        this.view?.setNetworkBlocked(true);this.dev113Error?.destroy();
        const root=storyPanel(this.ensureUICanvas(),'Dev113Recovery',0,0,750,250);this.dev113Error=root;
        storyLabel(root,'Dev113RecoveryTitle','联网验收暂停 · 本地不提交战斗结果',0,75,710,48,24);
        storyLabel(root,'Dev113RecoveryReason',String(error),0,10,700,70,17);
        storyButton(root,'Dev113Retry','重试 / 恢复服务器状态',-175,-75,300,52,()=>{void this.recoverDev113();});
        storyButton(root,'Dev113Return','保留票据返回',175,-75,300,52,()=>this.openFinalScene(this.trainingReturn()));
    }
    private async submitDev113(intent:BattleIntent):Promise<void>{
        if(!this.dev113Online||this.dev113Busy||this.dev113Error)return;
        const gen=this.generation;this.dev113Busy=true;this.view?.setNetworkBlocked(true);this.view?.setLoading('正在等待服务器确认…');
        try{if(!this.onlineSession||intent.type!=='ackStory')throw Error('ONLINE_SESSION_COMMAND_REQUIRED');
            const receipt=await this.onlineSession.acknowledgeStory(intent.presentationId);if(!receipt.accepted)throw Error(receipt.reasonCode??'ONLINE_COMMAND_REJECTED');}
        catch(e){if(this.node.isValid&&gen===this.generation)this.showDev113Error(e);}
        finally{if(this.node.isValid&&gen===this.generation){this.dev113Busy=false;this.view?.setNetworkBlocked(!!this.dev113Error);}}
    }
    private async recoverDev113():Promise<void>{
        if(this.dev113Busy)return;
        if(!this.dev113Online){this.openFinalScene(FINAL_SCENES.storySelect);return;}
        const gen=this.generation;this.dev113Busy=true;this.view?.setNetworkBlocked(true);
        try{if(this.onlineSession){
                try{await this.onlineSession.recover();}catch(error){if(!this.dev113Online.client.session&&!this.dev113Online.client.hasPendingCommand()){this.openFinalScene(this.trainingReturn());return;}throw error;}
                if(!this.node.isValid||gen!==this.generation)return;
                this.dev113Error?.destroy();this.dev113Error=null;this.view?.clearOnlinePreview();this.view?.setLoading('服务器状态已恢复');return;
            }
            const h=await this.dev113Online.recover();if(!this.node.isValid||gen!==this.generation)return;
            this.dev113Error?.destroy();this.dev113Error=null;
            if(!h){this.openFinalScene(this.trainingReturn());return;}
            if(this.dev113Online instanceof Dev113TrainingBridge)await this.bindTrainingHost(h);
            else {await this.bindDev113Online(h);this.storyPostPlayed=false;if(!this.storyScript)await this.startStoryBattleOverlay('inBattle');}
        }catch(e){if(this.node.isValid&&gen===this.generation)this.showDev113Error(e);}
        finally{if(this.node.isValid&&gen===this.generation){this.dev113Busy=false;this.view?.setNetworkBlocked(!!this.dev113Error);}}
    }
    private async settleDev113():Promise<void>{
        if(!this.dev113Online||this.dev113Busy||this.dev113Error)return;
        const gen=this.generation;this.dev113Busy=true;this.view?.setNetworkBlocked(true);
        try{await this.dev113Online.settle();if(this.node.isValid&&gen===this.generation)this.openFinalScene(this.trainingReturn());}
        catch(e){if(this.node.isValid&&gen===this.generation)this.showDev113Error(e);}
        finally{if(this.node.isValid&&gen===this.generation){this.dev113Busy=false;this.view?.setNetworkBlocked(!!this.dev113Error);}}
    }
    private ackStoryCommand(id:string):void{
        if(this.dev113Online){void this.submitDev113({type:'ackStory',presentationId:id});return;}
        this.host?.acknowledgeStoryPresentation(id);this.view?.refreshStory();
    }
    private get storySaveSuffix(): string {return storySaveSuffix(this.dev113ApprovedStory,this.dev111StoryPreview);}
    private get handoffKey(): string { return BATTLE_HANDOFF_KEY + this.storySaveSuffix; }
    private get currentTacticalSaveKey(): string {
        return makeTacticalSaveKey(this.tacticalSaveKey,this.storySaveSuffix,this.host?.hasStoryRules()?this.host.scenarioId:undefined);
    }


    private view: V11TacticalBattleView | null = null;
    private host: TacticalPlaytestControllerV11 | null = null;
    private fortress: FortressModuleHandle | null = null;
    private storySelectView: StorySelectView | null = null;
    private storyDialogueView: StoryDialogueView | null = null;
    private storyCombatTriggers:StoryCombatTriggers|null=null;
    private storyPostPlayed=false;
    private storyScript:StoryScript|null=null;
    private storyOverlayLoading=false;
    private storyBubble:{node:Node;eventId:string;unitId?:string;elapsed:number}|null=null;
    private generation = 0;
    private restarting = false;
    /** UI Canvas（战斗视图与要塞树共用；Boot.scene 没有画布，首次需要时现建）。 */
    private uiCanvas: Node | null = null;
    /** 主城/战斗统一切换按钮（永远保持在 Canvas 最上层兄弟位）。 */
    private routeToggle: Node | null = null;
    private heroRosterButton: Node | null = null;
    private inventoryButton: Node | null = null;
    private heroRosterPanel: HeroRosterViewRH | null = null;
    private devHeroBattleActive=false;
    private devHeroBattleSettled=false;
    private devHeroXpConfig:({requiredPerLevel:number[];heroExperienceByOutcome:Record<string,number>;
        expeditionWoundRecoveryTurns:number;devOnly:boolean})|null=null;
    /** 临时断网调试按钮（M1 修复轮 / C-02：`setOffline` 的唯一真机入口）。 */
    private offlineToggle: Node | null = null;
    /** 当前路由（切换按钮文案与 toggle 方向依据）。 */
    private currentRoute: 'battle' | 'fortress' | null = null;
    private lastStageBButtonScreen = '';
    private lastUnifiedDockState: boolean | null = null;

    /** The fortress scene enables all shipped Stage F visual features itself. */
    onLoad(): void {
        if (this.sceneRole !== 'fortress') return;
        for (const flag of FORTRESS_FINAL_FLAGS) {
            const key = `ravenholdt.fortress.${flag}`;
            this.finalFlagSnapshot.push({ key, value: sys.localStorage.getItem(key) });
            sys.localStorage.setItem(key, '1');
        }
        const routeKey = 'ravenholdt.route.debug';
        this.finalFlagSnapshot.push({ key: routeKey, value: sys.localStorage.getItem(routeKey) });
        sys.localStorage.setItem(routeKey, 'fortress');
    }

    /** No in-place route switch in the final three-scene build. */
    private openFinalScene(name: string): void {
        if (this.finalTransitioning || this.restarting || !this.node.isValid) return;
        this.finalTransitioning = true;
        const sceneDirector = director as unknown as { loadScene(scene: string): boolean };
        try {
            if (!sceneDirector.loadScene(name)) {
                this.finalTransitioning = false;
                this.view?.setLoading('无法打开场景 ' + name + '：请将其加入构建场景列表');
            }
        } catch (error) {
            this.finalTransitioning = false;
            this.view?.setLoading('切换场景失败：' + String(error));
        }
    }

    /** 覆盖优先级：dev 调试键 > Inspector 属性。未知值一律回退 battle。 */
    private resolveRoute(): 'battle' | 'fortress' {
        const dev = sys.localStorage.getItem('ravenholdt.route.debug');
        return resolveLauncherRoute(dev,this.entryRoute);
    }

    /**
     * 确保场景里存在 UI Canvas（含 UI 相机）。Boot.scene 只有 3D 主相机、没有
     * 画布节点——战斗视图在缺画布时自建一套，本方法与其形状保持一致，保证
     * 先后创建的一方总能被 find('Canvas') 复用，避免出现两个画布两台相机。
     */
    private ensureUICanvas(): Node {
        if (this.uiCanvas && this.uiCanvas.isValid) return this.uiCanvas;
        let canvas = find('Canvas');
        if (!canvas) {
            canvas = new Node('Canvas');
            canvas.layer = Layers.Enum.UI_2D;
            const size = view.getDesignResolutionSize();
            canvas.addComponent(UITransform).setContentSize(size.width, size.height);
            canvas.addComponent(Canvas);
            const cameraNode = new Node('UICamera');
            cameraNode.parent = canvas;
            cameraNode.layer = Layers.Enum.UI_2D;
            const camera = cameraNode.addComponent(Camera);
            camera.clearFlags = Camera.ClearFlag.SOLID_COLOR;
            camera.clearColor = new Color(24, 28, 34, 255);
            camera.projection = Camera.ProjectionType.ORTHO;
            camera.orthoHeight = size.height / 2;
            camera.visibility = Layers.BitMask.UI_2D;
            camera.priority = 100;
            cameraNode.setPosition(0, 0, 1000);
            director.getScene()?.addChild(canvas);
        }
        this.uiCanvas = canvas;
        return canvas;
    }

    /** 同步切换按钮：确保存在、置顶、按当前路由改文案。每次路由切换后调用。 */
    private syncRouteToggle(): void {
        this.lastStageBButtonScreen = ''; 
        const canvas = this.ensureUICanvas();
        if (!this.routeToggle || !this.routeToggle.isValid) {
            const n = new Node('route_toggle');
            n.layer = Layers.Enum.UI_2D;
            // 临时调试按钮（后期随调试通道移除）：挪到底栏 dock 行，与搜集按钮平齐。
            // 几何对齐 hotspots.meta.constraints.dockHitAreas：命中约定 y608..696
            //（hitY 608 / hitH 88 / minHitSide 88），x 取 collect(324+280=604) 与
            // expedition(700) 之间的唯一空槽 612..700 → 设计坐标矩形 (612,608,88,88)。
            // cocosConvert：posX = 612+44-780 = -124 ; posY = 360-(608+44) = -292。
            n.addComponent(UITransform).setContentSize(88, 88);
            n.setPosition(-124, -292);
            const btn = n.addComponent(Button);
            btn.transition = Button.Transition.NONE;
            btn.interactable = true;
            n.on(Node.EventType.TOUCH_END, () => this.toggleRoute());
            const label = n.addComponent(Label);
            label.fontSize = 20;
            label.lineHeight = 24;
            label.overflow = Label.Overflow.SHRINK;
            label.horizontalAlign = Label.HorizontalAlign.CENTER;
            label.verticalAlign = Label.VerticalAlign.CENTER;
            label.color = new Color(232, 226, 212, 255);
            this.routeToggle = n;
        }
        const t = this.routeToggle;
        if (!t) return;
        t.parent = null; // 先摘再挂：保证渲染序在战斗/要塞根节点之后（永远可点、可见）
        canvas.addChild(t);
        const label = t.getComponent(Label);
        if (label) label.string = this.sceneRole === 'fortress' ? '战斗准备'
            : this.sceneRole !== 'legacy' ? '返回要塞'
            : this.currentRoute === 'fortress' ? '进入战斗' : '返回主城';
        if (this.sceneRole === 'legacy') this.syncOfflineToggle();
    }

    /**
     * 断网调试按钮：确保存在、置顶、按**当前真值**改文案（在线 / 离线）。
     * 真值优先读 `handle.isOffline`（模块启动时可能已被 `FORTRESS_DEBUG_KEYS.OFFLINE`
     * 置成离线）；模块未就绪时退回读同一个调试键，绝不用按钮自己记的影子开关
     * ——影子开关与模块初值一旦分叉，文案就会撒谎。
     * 只在主城路由且模块已装配时显示（战斗路由没有要塞模块，切了也没有意义）。
     */
    private syncOfflineToggle(): void {
        const canvas = this.ensureUICanvas();
        if (!this.offlineToggle || !this.offlineToggle.isValid) {
            const n = new Node('offline_toggle');
            n.layer = Layers.Enum.UI_2D;
            n.addComponent(UITransform).setContentSize(DEBUG_OFFLINE_BTN_SIZE, DEBUG_OFFLINE_BTN_SIZE);
            n.setPosition(DEBUG_OFFLINE_BTN_POS_X, DEBUG_OFFLINE_BTN_POS_Y);
            const btn = n.addComponent(Button);
            btn.transition = Button.Transition.NONE;
            btn.interactable = true;
            n.on(Node.EventType.TOUCH_END, () => this.toggleOffline());
            const label = n.addComponent(Label);
            label.fontSize = DEBUG_OFFLINE_FONT_SIZE;
            label.lineHeight = DEBUG_OFFLINE_LINE_H;
            label.overflow = Label.Overflow.SHRINK;
            label.horizontalAlign = Label.HorizontalAlign.CENTER;
            label.verticalAlign = Label.VerticalAlign.CENTER;
            label.color = new Color(232, 226, 212, 255);
            this.offlineToggle = n;
        }
        const t = this.offlineToggle;
        if (!t) return;
        t.parent = null;            // 先摘再挂：渲染序排在要塞模块根节点之后（可点、可见）
        canvas.addChild(t);
        t.active = this.fortress !== null;
        const label = t.getComponent(Label);
        if (label) label.string = this.isFortressOffline() ? DEBUG_OFFLINE_TEXT_OFFLINE : DEBUG_OFFLINE_TEXT_ONLINE;
    }

    /** 当前断网态（模块优先；未装配时读调试键初值，与 Module 的读取口径一致）。 */
    private isFortressOffline(): boolean {
        if (this.fortress !== null) return this.fortress.isOffline;
        const raw = sys.localStorage.getItem(FORTRESS_DEBUG_KEYS.OFFLINE);
        return raw === DEBUG_FLAG_ON || raw === DEBUG_FLAG_TRUE;
    }

    /** 切一次断网态：转发给模块（离线期命令入队 pending，恢复时按序重放）。 */
    private toggleOffline(): void {
        if (this.fortress === null) return;
        this.fortress.setOffline(!this.fortress.isOffline);
        this.syncOfflineToggle();
    }

    /** 统一切换：主城 ↔ 战斗。选择同步写入调试键，刷新后保持。 */
    private toggleRoute(): void {
        if (this.sceneRole !== 'legacy') {
            this.openFinalScene(this.sceneRole === 'fortress' ? FINAL_SCENES.preparation : FINAL_SCENES.fortress);
            return;
        }
        if (this.restarting) return;
        const next = this.currentRoute === 'fortress' ? 'battle' : 'fortress';
        sys.localStorage.setItem('ravenholdt.route.debug', next);
        if (next === 'fortress') {
            ++this.generation;
            this.view?.destroy(); this.view = null; this.host = null;
            this.startFortress();
        } else {
            this.routeToBattle();
        }
    }

    start(): void {
        // 设计分辨率（v3.1.2 修复黑边）：Boot.scene 没有 Canvas 节点，引擎会回落
        // 960x640 默认值——要塞 fullCanvas(1560x720, 19.5:9) 会被 FortressModule 的
        // fit 兜底缩到 0.615 居中，四周出现大片黑边。按 05 §H.1 在入口一次性钉死：
        //   aspect >= 16/9（1.778）→ FIXED_HEIGHT：适配高度、只裁左右氛围带
        //   aspect <  16/9        → SHOW_ALL：letterbox，整画布等比可见（平板留黑）
        // 两条分支共用同一份 1560x720 设计坐标（§H.3：分支只出现在"怎么摆"，不出现在"元素在哪"）。
        // cc 类型桩（原仓库冻结，224 文件零写入）只声明了 getDesignResolutionSize，
        // setDesignResolutionSize / getFrameSize / ResolutionPolicy 引擎运行时存在，
        // 走窄化调用，不在桩上扩声明（同 FortressHomeView 的 LABEL_ALIGN_LEFT 处理）。
        const viewExt = view as unknown as {
            setDesignResolutionSize(width: number, height: number, policy: number): void;
            getFrameSize(): { width: number; height: number };
        };
        const policy = (ccNamespace as unknown as {
            ResolutionPolicy: { FIXED_HEIGHT: number; SHOW_ALL: number };
        }).ResolutionPolicy;
        const frame = viewExt.getFrameSize();
        const wideEnoughToCrop = frame.width / frame.height >= 1280 / 720;
        // Stage B tablet keeps a *real* FIXED_HEIGHT Canvas and width-fits the
        // entire fortress root. SHOW_ALL would make the extra top/bottom space
        // unreachable and show black letterboxes. Legacy route unchanged.
        const stageB = sys.localStorage.getItem('ravenholdt.fortress.stageB');
        const stageBEnabled = stageB === DEBUG_FLAG_ON || stageB === DEBUG_FLAG_TRUE;
        viewExt.setDesignResolutionSize(1560, 720,
            (stageBEnabled || this.sceneRole === 'story-dialogue' || ((this.sceneRole==='battle'||this.sceneRole==='preparation')&&!!getStorySelection())) ? policy.FIXED_HEIGHT :
                (wideEnoughToCrop ? policy.FIXED_HEIGHT : policy.SHOW_ALL));
        if(this.onlineStoryPreview){viewExt.setDesignResolutionSize(1560,720,policy.SHOW_ALL);this.storyPreview=new StoryPreviewView(this.ensureUICanvas());return;}
        if (this.sceneRole === 'story-select') { void this.startStorySelect(); return; }
        if (this.sceneRole === 'story-dialogue') { void this.startStoryScene(); return; }
        if (this.sceneRole === 'fortress' || this.sceneRole === 'preparation' || this.sceneRole === 'battle') {
            this.currentRoute = this.sceneRole === 'fortress' ? 'fortress' : 'battle';
            if (this.sceneRole === 'fortress') {clearStorySelection();this.startFortress();}
            else void this.startBattle();
            this.syncRouteToggle();
            return;
        }
        const route = this.resolveRoute();
        this.currentRoute = route;
        if (route === 'fortress') this.startFortress();
        else void this.startBattle();
        this.syncRouteToggle();
    }
    update(dt: number): void {
        if(this.storyPreview){this.storyPreview.tick(dt);return;}
        this.view?.tick(dt);
        this.storyDialogueView?.tick(dt);
        if(this.dev113Online instanceof Dev113TrainingBridge&&this.dev113Online.client.session&&this.host?.getPhase()==='finished'&&!this.dev113Busy&&!this.dev113Error&&!this.view?.hasPendingPresentation){void this.settleDev113();}
        if(this.devHeroBattleActive && !this.devHeroBattleSettled && this.host?.getPhase()==='finished'&&!this.view?.hasPendingPresentation){
            try{this.settleDevelopmentGlobalBattle();this.devHeroBattleSettled=true;}
            catch(error){this.view?.setLoading('英雄结算未提交：'+String(error));}
        }
        if(this.storyBubble){
            const b=this.storyBubble;b.elapsed+=Math.max(0,Math.min(dt,.25));
            const p=b.unitId?this.view?.storyUnitPoint(b.unitId):null;
            if(p)b.node.setPosition(p.x,p.y+55);
            if(b.elapsed>=3){b.node.destroy();this.storyBubble=null;this.ackStoryCommand(b.eventId);}
        }
        if(this.sceneRole==='battle' && this.host && getStorySelection() && !this.storyDialogueView&&!this.storyOverlayLoading&&!this.storyBubble&&!this.dev113Busy&&!this.dev113Error&&!this.view?.hasPendingPresentation){
            const host=this.host;
            const queued=host.peekStoryPresentation();
            if(queued&&this.storyScript){
                const lines=this.storyScript.combatEvents?.find(e=>e.id===queued.presentationId)?.lines??[];
                const tile=queued.cameraPointId?host.deployment.scenario.storyRules?.cameraPoints?.[queued.cameraPointId]:undefined;
                if(tile)this.view?.focusStoryTile(tile);
                if(!lines.length){this.ackStoryCommand(queued.id);}
                else if(queued.mode==='bubble'){
                    const node=storyPanel(this.ensureUICanvas(),'StoryBattleBubble',0,235,380,90);
                    storyLabel(node,'StoryBubbleText',lines.map(l=>(l.speaker?l.speaker+'：':'')+l.text).join('\n'),0,0,360,80,18);
                    this.storyBubble={node,eventId:queued.id,unitId:queued.bubbleUnitId,elapsed:0};
                }else{
                    this.view?.setStoryModalOpen(true);
                    this.storyDialogueView=new StoryDialogueView(this.ensureUICanvas(),lines,'inBattle',()=>{
                        this.view?.setStoryModalOpen(false);this.storyDialogueView=null;this.ackStoryCommand(queued.id);
                    });
                }
            }else if(!host.hasStoryRules()&&this.storyCombatTriggers){
                const battle=host.save().battle;
                const event=battle?this.storyCombatTriggers.observe({round:battle.round,defeatedUnitIds:battle.units.filter(u=>u.hp<=0&&!u.storyPresence).map(u=>u.unitId)}):null;
                if(event&&event.lines.length){this.view?.setStoryModalOpen(true);this.storyDialogueView=new StoryDialogueView(this.ensureUICanvas(),event.lines,'inBattle',()=>{this.view?.setStoryModalOpen(false);this.storyDialogueView=null;});}
                else if(host.getPhase()==='finished'&&!this.storyPostPlayed){this.storyPostPlayed=true;void this.startStoryBattleOverlay('postBattle');}
            }else if(host.getPhase()==='finished'&&!this.storyPostPlayed&&!queued){
                this.storyPostPlayed=true;void this.startStoryBattleOverlay('postBattle');
            }
        }
        this.fortress?.tick(dt);
        this.heroRosterPanel?.refreshViewport();
        if(this.currentRoute==='fortress') {
            const unified=!!this.fortress?.hasUnifiedDock;
            if(unified!==this.lastUnifiedDockState){
                this.lastUnifiedDockState=unified;this.syncHeroRosterButton();
            }
        }
        // The deployment button has already committed the authoritative battle state.
        // Transfer that exact snapshot before opening the separate combat scene.
        if (this.sceneRole === 'preparation' && !this.finalTransitioning && this.host &&
            this.host.getPhase() !== 'deployment') {
            try {
                sys.localStorage.setItem(this.handoffKey, JSON.stringify(this.host.save()));
                this.openFinalScene(FINAL_SCENES.battle);
            } catch (error) { this.view?.setLoading('战斗状态交接失败：' + String(error)); }
        }
        this.syncStageBDebugButtons();
    }

    /** Debug route/offline buttons are siblings of the scaled FortressModuleRoot.
     * Move/scale them together with its tablet layout, or the offline toggle
     * would be clipped at the 4:3 viewport left edge. */
    private syncStageBDebugButtons(): void {
        if (this.currentRoute !== 'fortress') return;
        const flag = sys.localStorage.getItem('ravenholdt.fortress.stageB');
        if (flag !== DEBUG_FLAG_ON && flag !== DEBUG_FLAG_TRUE) return;
        const screenExt = (ccNamespace as unknown as {
            screen?: { windowSize?: { width: number; height: number } };
        }).screen?.windowSize;
        if (!screenExt || screenExt.width <= 0 || screenExt.height <= 0) return;
        const signature = `${screenExt.width}x${screenExt.height}`;
        if (signature === this.lastStageBButtonScreen) return;
        this.lastStageBButtonScreen = signature;
        const scale = planFortressLayout(screenExt.width, screenExt.height).scale;
        const buttons: Array<{ node: Node | null; x: number; y: number }> = [
            { node: this.routeToggle, x: -124, y: -292 },
            { node: this.offlineToggle, x: DEBUG_OFFLINE_BTN_POS_X, y: DEBUG_OFFLINE_BTN_POS_Y },
        ];
        for (const b of buttons) {
            if (b.node && b.node.isValid) {
                b.node.setPosition(b.x * scale, b.y * scale);
                b.node.setScale(scale, scale, 1);
            }
        }
    }

    /** When switching from the Stage B playtest fortress to battle, restore
     * the legacy viewport policy for the battle scene (and vice versa). */
    private applyStageBRoutePolicy(route: 'battle' | 'fortress'): void {
        const flag = sys.localStorage.getItem('ravenholdt.fortress.stageB');
        if (flag !== DEBUG_FLAG_ON && flag !== DEBUG_FLAG_TRUE) return;
        const ext = view as unknown as {
            setDesignResolutionSize(width: number, height: number, policy: number): void;
            getFrameSize(): { width: number; height: number };
        };
        const policy = (ccNamespace as unknown as {
            ResolutionPolicy: { FIXED_HEIGHT: number; SHOW_ALL: number };
        }).ResolutionPolicy;
        const frame = ext.getFrameSize();
        const wide = frame.width / frame.height >= 1280 / 720;
        ext.setDesignResolutionSize(1560, 720,
            route === 'fortress' || wide ? policy.FIXED_HEIGHT : policy.SHOW_ALL);
    }

    /** 同场景创建要塞 UI 节点树；任何失败都不得阻断游戏进程。 */
    private startFortress(): void {
        this.applyStageBRoutePolicy('fortress');
        const generation = ++this.generation;
        this.currentRoute = 'fortress';
        this.view?.destroy(); this.view = null; this.host = null;
        try {
            const factory = getFortressModuleFactory();
            this.fortress = factory({
                snapshot: null,
                ...(!getOnlineFortressSession()&&!isOnlineFortressRequired()?{localSnapshotStore:{load:()=>{const raw=sys.localStorage.getItem(LOCAL_FORTRESS_SNAPSHOT_KEY);return raw?JSON.parse(raw):null;},save:(snapshot:import('../Fortress/FortressContracts').FortressSnapshot)=>sys.localStorage.setItem(LOCAL_FORTRESS_SNAPSHOT_KEY,JSON.stringify(snapshot))}}:{}),
                hotspots: null,
                content: null,
                onExitToBattle: () => this.routeToBattle(),
                onOpenMainStory: () => this.openFinalScene(FINAL_SCENES.storySelect),
                onOpenHeroRoster: () => {void this.openHeroRosterPanel('heroes');},
                onOpenInventory: () => {void this.openHeroRosterPanel('bag');},
                safeInsets:{left:this.v11SafeInsetLeft,right:this.v11SafeInsetRight,
                    top:this.v11SafeInsetTop,bottom:this.v11SafeInsetBottom},
            });
            if (!this.node.isValid || generation !== this.generation) {
                this.fortress?.destroy(); this.fortress = null;
            } else {
                // 装配根挂到 UI Canvas 下才会被渲染（M0 白屏事故修复点）。
                this.fortress.mount(this.ensureUICanvas());
            }
        } catch (_error) {
            // 降级只读态：装配失败（离线 / 超时 / 模块未注册）只显示提示，
            // 并保留「进入战斗」——战斗永远可离线玩（03 §E.1 第 5 点）。
            this.fortress = null;
            this.showFortressFallback();
        }
        this.syncRouteToggle();
        this.syncHeroRosterButton();
    }

    /** Bottom feature navigation, on both Fortress.scene and legacy fortress route. */
    private syncHeroRosterButton():void {
        if(this.currentRoute!=='fortress'||this.fortress?.hasUnifiedDock){
            if(this.heroRosterButton)this.heroRosterButton.active=false;
            if(this.inventoryButton)this.inventoryButton.active=false;
            if(this.currentRoute!=='fortress'){this.heroRosterPanel?.destroy();this.heroRosterPanel=null;}
            return;
        }
        const install=(existing:Node|null,name:string,title:string,x:number,
            onClick:()=>void):Node=>{
            const n=existing&&existing.isValid?existing:new Node(name);
            if(!existing||!existing.isValid){
                n.layer=Layers.Enum.UI_2D;
                n.addComponent(UITransform).setContentSize(142,66);
                const btn=n.addComponent(Button);btn.transition=Button.Transition.NONE;btn.interactable=true;
                n.on(Node.EventType.TOUCH_END,onClick);
                const text=n.addComponent(Label);
                text.string=title;text.fontSize=23;text.lineHeight=29;
                text.overflow=Label.Overflow.SHRINK;
                text.horizontalAlign=Label.HorizontalAlign.CENTER;
                text.verticalAlign=Label.VerticalAlign.CENTER;
                text.color=new Color(232,196,127,255);
            }
            n.parent=null;this.ensureUICanvas().addChild(n);n.active=true;
            n.setPosition(x,-217);return n;
        };
        // Fallback only: the seven-entry editor prefab is the primary dock.
        // Place fallback buttons ABOVE the old five-entry dock, never on '更多'.
        this.heroRosterButton=install(this.heroRosterButton,'global_hero_roster_entry','英雄',-110,
            ()=>{void this.openHeroRosterPanel('heroes')});
        this.inventoryButton=install(this.inventoryButton,'global_inventory_entry','背包',110,
            ()=>{void this.openHeroRosterPanel('bag')});
    }
    private developmentAccount():HeroDevelopmentAccountRH {
        return new HeroDevelopmentAccountRH({
            read:key=>sys.localStorage.getItem(key),
            write:(key,value)=>sys.localStorage.setItem(key,value),
        });
    }
    private async openHeroRosterPanel(tab:'heroes'|'bag'='heroes'):Promise<void>{
        if(this.currentRoute!=='fortress')return;
        if(this.heroRosterPanel){this.heroRosterPanel.showTab(tab);return;}
        const online=getOnlineFortressSession();
        const account=online?null:this.developmentAccount();
        const panel=new HeroRosterViewRH(this.ensureUICanvas(),()=>{
            panel.destroy();if(this.heroRosterPanel===panel)this.heroRosterPanel=null;
        },{
            initialTab:tab,readonlyOnline:!!online,
            safeInsets:{left:this.v11SafeInsetLeft,right:this.v11SafeInsetRight,
                top:this.v11SafeInsetTop,bottom:this.v11SafeInsetBottom},
            onTrainingBattle:online&&this.canUseDev113Training()?()=>{this.routeToBattle();}:account?()=>{
                const active=account.snapshot().roster.activeBattle;
                if(active && active.scenarioId!==RH_M34_SCENARIO){
                    panel.setError('另一个战斗会话尚未结算，不能覆盖其英雄锁定。');return;
                }
                // Offline-only retry: reuse the same lease/hero snapshot rather
                // than minting a second award-bearing ticket for an unfinished trial.
                sys.localStorage.setItem(RH_M34_TRAINING_FLAG,'1');
                this.routeToBattle();
            }:undefined,
            potionQuantity:()=>account?.quantity()??0,
            starFragmentQuantity:()=>account?.quantity('rh.material.soulfeather.lorn')??0,
            pendingUnfinishedDemoBattle:account?()=>account.pendingUnfinishedDemoBattle():undefined,
            abandonUnfinishedDemoBattle:account?()=>{
                account.abandonUnfinishedDemoBattle();
                // The abandoned development battle must not be restored by
                // training-mode or preparation handoff on the next entry.
                clearLocalStorageKey(RH_M34_TRAINING_FLAG);
                clearLocalStorageKey(BATTLE_HANDOFF_KEY);
                clearLocalStorageKey(this.tacticalSaveKey);
                if(this.heroRosterPanel===panel)
                    panel.setHeroes(projectGlobalHeroRosterRH(account.snapshot().roster.heroes));
            }:undefined,
            upgradeHeroStar:account?(instanceId)=>{
                const result=account.upgradeHeroStarForTest(instanceId);
                if(this.heroRosterPanel===panel){
                    panel.setHeroes(projectGlobalHeroRosterRH(account.snapshot().roster.heroes));
                }
                return result;
            }:undefined,
            usePotion:account?(instanceId,count)=>{
                const result=account.useBigExperiencePotion(instanceId,count);
                if(this.heroRosterPanel===panel){
                    panel.setHeroes(projectGlobalHeroRosterRH(account.snapshot().roster.heroes));
                }
                return result;
            }:undefined,
            equipmentItems:account?()=>account.equipmentItems():undefined,
            equipEquipment:account?(itemId,heroId)=>{
                account.equipEquipment(itemId,heroId);
                if(this.heroRosterPanel===panel)panel.setHeroes(projectGlobalHeroRosterRH(account.snapshot().roster.heroes));
            }:undefined,
            unequipEquipment:account?(itemId)=>{
                account.unequipEquipment(itemId);
                if(this.heroRosterPanel===panel)panel.setHeroes(projectGlobalHeroRosterRH(account.snapshot().roster.heroes));
            }:undefined,
            enhanceEquipmentForTest:account?(itemId)=>{
                account.enhanceEquipmentForTest(itemId);
                if(this.heroRosterPanel===panel)panel.setHeroes(projectGlobalHeroRosterRH(account.snapshot().roster.heroes));
            }:undefined,
            setHeroSkills:account?(heroId,ids)=>{
                account.setHeroSkills(heroId,ids);
                if(this.heroRosterPanel===panel)panel.setHeroes(projectGlobalHeroRosterRH(account.snapshot().roster.heroes));
            }:undefined,
        });
        this.heroRosterPanel=panel;
        try {
            if(online){
                const heroes=await loadOnlineHeroRosterRH(online);
                if(this.heroRosterPanel===panel)panel.setHeroes(projectServerHeroRosterRH(heroes));
            }else{
                const [growth,pack]=await Promise.all([
                    this.loadRavenholdtJson<HeroGrowthPackRH>(RH_GROWTH_PATH),
                    this.loadRavenholdtJson<BattleContentPackV11>(RH_DEV_PACK_PATH),
                ]);
                account!.seedDemo(growth,pack);
                if(this.heroRosterPanel===panel){
                    panel.setHeroContent(growth,pack);
                    panel.setHeroes(projectGlobalHeroRosterRH(account!.snapshot().roster.heroes));
                }
            }
        }catch(error){
            if(this.heroRosterPanel===panel)panel.setError('英雄/背包加载失败：'+String(error));
        }
    }

    private showFortressFallback(): void {
        const canvas = this.ensureUICanvas();
        const tip = new Node('FortressFallbackTip');
        canvas.addChild(tip);
        tip.addComponent(UITransform).setContentSize(560, 56);
        tip.setPosition(0, 64);
        const label = tip.addComponent(Label);
        label.string = '要塞离线，操作不可用（仍可进入战斗）';
        label.fontSize = 24;
        label.lineHeight = 28;
        label.overflow = Label.Overflow.SHRINK;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        const enter = new Node('FortressFallbackEnterBattle');
        canvas.addChild(enter);
        enter.addComponent(UITransform).setContentSize(160, 48);
        enter.setPosition(0, 0);
        const enterBtn = enter.addComponent(Button);
        enterBtn.transition = Button.Transition.NONE;
        enterBtn.interactable = true;
        enter.on(Node.EventType.TOUCH_END, () => this.routeToBattle());
        const enterLabel = enter.addComponent(Label);
        enterLabel.string = '进入战斗';
        enterLabel.fontSize = 24;
        enterLabel.lineHeight = 28;
        enterLabel.overflow = Label.Overflow.SHRINK;
        enterLabel.horizontalAlign = Label.HorizontalAlign.CENTER;
        enterLabel.verticalAlign = Label.VerticalAlign.CENTER;
    }

    private async startStorySelect(): Promise<void> {
        clearStorySelection();
        const gen=++this.generation;
        try {
            const ui=await showStorySelection(this.ensureUICanvas(),
                ()=>this.openFinalScene(FINAL_SCENES.fortress),
                ()=>this.openFinalScene(FINAL_SCENES.storyDialogue));
            if(!this.node.isValid||gen!==this.generation) ui.destroy();
            else this.storySelectView=ui;
        } catch (e) {
            if(this.node.isValid&&gen===this.generation)showStoryBlock(this.ensureUICanvas(),
                '读取服务器剧情目录失败：'+String(e),()=>this.openFinalScene(FINAL_SCENES.fortress));
        }
    }
    private async startStoryScene(): Promise<void> {
        const gen=++this.generation;
        try {
            const selected=getStorySelection();
            if(!selected) {this.openFinalScene(FINAL_SCENES.storySelect);return;}
            const ui=await showStoryDialogue(this.ensureUICanvas(),'scene',()=>{
                if(this.node.isValid&&gen===this.generation) this.afterStoryScene();
            });
            if(!this.node.isValid||gen!==this.generation)ui?.destroy();
            else this.storyDialogueView=ui;
        } catch(e) {
            if(this.node.isValid&&gen===this.generation)showStoryBlock(this.ensureUICanvas(),
                '剧情素材加载失败：'+String(e),()=>this.openFinalScene(FINAL_SCENES.storySelect));
        }
    }
    private afterStoryScene(): void {
        const selected=getStorySelection();
        if(!selected){this.openFinalScene(FINAL_SCENES.storySelect);return;}
        // P2-A engine contains only a dev lab; production must not route story 0-1 into lab.
        const previewAllowed=!getOnlineFortressSession() &&
             sys.localStorage.getItem('ravenholdt.story.devPreview')==='1';
        if(!selected.scenarioId){
            // 纯剧情支线节点（completionKind==='dialogue'）：仅本地离线，走 completeLocalDialogueNode（不发经验、不写结算单），完成后回选关刷新。
            if(selected.completionKind==='dialogue'){
                const localOnly=!getOnlineFortressSession()&&!isOnlineFortressRequired();
                if(localOnly){
                    const gen=this.generation;
                    void completeLocalDialogueNode(selected.nodeId).then(()=>{
                        if(this.node.isValid&&gen===this.generation)this.openFinalScene(FINAL_SCENES.storySelect);
                    }).catch(e=>{
                        if(this.node.isValid&&gen===this.generation)this.view?.setLoading('剧情结算失败：'+String(e));
                    });
                    return;
                }
                showStoryBlock(this.ensureUICanvas(),
                  '本节对白可预览；正式战斗地图与服务器关卡配置尚未发布。',
                  ()=>this.openFinalScene(FINAL_SCENES.storySelect));
                return;
            }
            if(!previewAllowed){
                showStoryBlock(this.ensureUICanvas(),
                  '本节对白可预览；正式战斗地图与服务器关卡配置尚未发布。',
                  ()=>this.openFinalScene(FINAL_SCENES.storySelect));
                return;
            }
        }
        this.openFinalScene(this.canUseDev113Online()?FINAL_SCENES.battle:FINAL_SCENES.preparation);
    }
    private async startStoryBattleOverlay(phase:'preBattle'|'inBattle'|'postBattle'):Promise<void>{
        const selected=getStorySelection();if(!selected||!this.view)return;
        this.storyOverlayLoading=true;this.view.setStoryModalOpen(true);
        const gen=this.generation;
        try {
            const script=await loadStoryScript(selected.nodeId);
            if(!this.node.isValid||gen!==this.generation)return;
            this.storyScript=script;
            if(phase==='inBattle'&&!this.host?.hasStoryRules())this.storyCombatTriggers=new StoryCombatTriggers(script?.combatEvents??[]);
            const finish=()=>{this.view?.setStoryModalOpen(false);this.storyDialogueView=null;if(phase==='postBattle'){if(this.dev113Online){void this.settleDev113();return;}if(this.dev111StoryPreview){this.view?.setLoading('V3.5 候选测试结束 · 不发放奖励');this.openFinalScene(FINAL_SCENES.storySelect);return;}const outcome=this.host?.getOutcome(),attempt=this.host?.getStoryAttempt();if(outcome&&attempt!==undefined&&selected.scenarioId?.startsWith('story.')&&!getOnlineFortressSession()&&!isOnlineFortressRequired()){this.storyOverlayLoading=true;void settleLocalStoryBattle(selected.nodeId,attempt,outcome).then(()=>{if(this.node.isValid&&gen===this.generation)this.openFinalScene(FINAL_SCENES.storySelect);}).catch(e=>{this.view?.setLoading('账号结算失败：'+String(e));this.storyPostPlayed=false;}).finally(()=>{this.storyOverlayLoading=false;});}else{if(selected.scenarioId?.startsWith('story.')&&outcome)this.view?.setLoading('旧战斗存档缺少本地结算编号；请重新挑战，本次不重复发奖。');this.openFinalScene(FINAL_SCENES.storySelect);}}};
            const notice=()=>{
                const lines=phase==='preBattle'?script?.preBattleNotice??[]:[];
                if(lines.length)this.storyDialogueView=new StoryDialogueView(this.ensureUICanvas(),lines,'preBattle',finish);else finish();
            };
            const outcome=this.host?.getOutcome();
            let lines=phase==='postBattle'&&outcome?(script?.postBattleResults?.[outcome]??script?.phases.postBattle??[]):script?.phases[phase]??[];
            if(phase==='postBattle'&&outcome==='defeat'&&this.host?.hasStoryRules()){const reason=this.host.getStoryFailureReason();if(reason)lines=[{speaker:'系统',text:reason},...lines];}
            if(lines.length)this.storyDialogueView=new StoryDialogueView(this.ensureUICanvas(),lines,phase,notice,script?.background);else notice();
        } catch(error) {
            this.view.setStoryModalOpen(false);this.view.setLoading('剧情脚本加载失败：'+String(error));
        } finally{this.storyOverlayLoading=false;}
    }

    /** 要塞 → 战斗：先销毁整棵要塞树，再走原有 startBattle。 */
    private routeToBattle(): void {
        if (this.sceneRole !== 'legacy') {
            this.heroRosterPanel?.destroy();this.heroRosterPanel=null;
            clearLocalStorageKey(BATTLE_HANDOFF_KEY);
            this.openFinalScene(FINAL_SCENES.preparation);
            return;
        }
        this.applyStageBRoutePolicy('battle');
        ++this.generation;
        this.currentRoute = 'battle';
        this.fortress?.destroy(); this.fortress = null;
        this.heroRosterPanel?.destroy();this.heroRosterPanel=null;
        if(this.heroRosterButton)this.heroRosterButton.active=false;
        if(this.inventoryButton)this.inventoryButton.active=false;
        if (this.node.isValid) void this.startBattle();
        this.syncRouteToggle();
    }

    /** Local development-only end-to-end integration. This NEVER handles online tickets. */
    private developmentHeroStorage():HeroRosterStorageRH {
        return this.developmentAccount().rosterStorage();
    }
    private loadRavenholdtJson<T>(key:string):Promise<T>{
        return new Promise((resolve,reject)=>resources.load(key,JsonAsset,(err,asset)=>{
            if(err||!asset){reject(err||Error('RH_ASSET_MISSING_'+key));return;}
            resolve(asset.json as T);
        }));
    }
    private async loadDevelopmentGlobalBattlePack(training=false):Promise<BattleContentPackV11>{
        const scenarioId=training?RH_M34_SCENARIO:TACTICAL_SCENARIO;
        const [raw,growth,config]=await Promise.all([
            this.loadRavenholdtJson<BattleContentPackV11>(training?RH_M34_TRAINING_PACK:RH_DEV_PACK_PATH),
            this.loadRavenholdtJson<HeroGrowthPackRH>(RH_GROWTH_PATH),
            this.loadRavenholdtJson<{requiredPerLevel:number[];heroExperienceByOutcome:Record<string,number>;
                expeditionWoundRecoveryTurns:number;devOnly:boolean}>(RH_XP_DEV_PATH),
        ]);
        if(!config.devOnly ||config.requiredPerLevel.length!==64)throw Error('RH_DEV_CONFIG_INVALID');
        const pack=parseBattleContentPackV11(raw);
        const scenario=pack.scenarios.find(s=>s.id===scenarioId);
        if(!scenario || !pack.ravenholdtProfile)throw Error('RH_DEV_SCENARIO_MISSING');
        const deployed=scenario.units.filter(u=>u.teamId===this.playerTeamId);
        this.developmentAccount().seedDemo(growth,pack);
        const store=this.developmentHeroStorage();
        const previous=store.snapshot().activeBattle;
        let lease:GlobalBattleLeaseRH;
        if(previous){
            if(previous.scenarioId!==scenarioId || previous.mode!=='story')
                throw Error('HERO_DEV_ACTIVE_BATTLE_DIFFERENT_MODE');
            lease=previous;
        }else{
            const rawSeq=Number(sys.localStorage.getItem(DEV_GLOBAL_SEQ_KEY)||'0');
            if(!Number.isSafeInteger(rawSeq)||rawSeq<0)throw Error('HERO_DEV_SEQUENCE_INVALID');
            const nextSeq=rawSeq+1;
            sys.localStorage.setItem(DEV_GLOBAL_SEQ_KEY,String(nextSeq));
            const entry={battleId:'rh.dev.battle.'+nextSeq,scenarioId,
                mode:'story' as const,nowMs:Date.now(),
                participants:deployed.map(u=>({heroInstanceId:u.instanceId,unitId:u.instanceId}))};
            const result=store.transaction(roster=>prepareGlobalBattleRH(roster,pack,growth,entry));
            lease=result.lease;
        }
        const assembled=assembleGlobalBattleRH(pack,growth,lease);
        this.devHeroXpConfig=config;
        this.devHeroBattleActive=true;this.devHeroBattleSettled=false;
        // The older lab preparation has 2 unassembled reserves. Disable those only
        // in this opt-in fixture; they cannot bypass ownership or use template stats.
        const battlePack={...assembled.pack,scenarios:assembled.pack.scenarios.map(s=>
            s.id===scenarioId && s.deployment ? {...s,
                deployment:{...s.deployment,reserve:[]}} : s)};
        return parseBattleContentPackV11(battlePack);
    }
    private settleDevelopmentGlobalBattle():void{
        if(!this.host||!this.devHeroXpConfig||!this.devHeroBattleActive)return;
        const storage=this.developmentHeroStorage();
        const lease=storage.snapshot().activeBattle;
        if(!lease)return;
        const outcome=this.host.getOutcome();
        if(!outcome||this.host.getPhase()!=='finished')return;
        const amount=this.devHeroXpConfig.heroExperienceByOutcome[outcome]||0;
        const awards:Record<string,number>={};
        for(const p of lease.participants){
            awards[p.heroInstanceId]=this.host.getUnit(p.unitId)?amount:0;
        }
        const receipt=receiptFromCompletedBattleRH(lease,this.host,awards);
        const curve:HeroExperienceCurveRH={requiredPerLevel:this.devHeroXpConfig.requiredPerLevel};
        storage.transaction(roster=>roster.settleBattle(receipt,curve));
        if(lease.scenarioId===RH_M34_SCENARIO)clearLocalStorageKey(RH_M34_TRAINING_FLAG);
    }

    private async startBattle(): Promise<void> {
        const generation = ++this.generation;
        const selected=getStorySelection();
        if(!selected&&sys.localStorage.getItem(DEV113_TRAINING_FLAG)==='1'){
            if(this.canUseDev113Training()){await this.startDev113Training(generation);return;}
            showStoryBlock(this.ensureUICanvas(),'联网训练仅允许本地测试服务器和已登录测试账号。',()=>this.openFinalScene(FINAL_SCENES.fortress));return;
        }
        const previewAllowed=!getOnlineFortressSession()&&
            sys.localStorage.getItem('ravenholdt.story.devPreview')==='1';
        if(selected?.scenarioId&&this.canUseDev113Online()){await this.startDev113Online(generation,selected.scenarioId);return;}
        if(selected && (getOnlineFortressSession()||isOnlineFortressRequired())) {
            showStoryBlock(this.ensureUICanvas(),
               '在线剧情的战场表现尚需接入服务端战斗票据；此版本不会执行本地测试战斗或伪造结算。',
               ()=>this.openFinalScene(FINAL_SCENES.storySelect));return;
        }
        if(selected&&!selected.scenarioId&&!previewAllowed) {
            showStoryBlock(this.ensureUICanvas(),
               '本剧情节尚无正式战斗数据。',()=>this.openFinalScene(FINAL_SCENES.storySelect));return;
        }
        this.dev111StoryPreview = !!selected?.scenarioId?.startsWith('story.') &&
            !getOnlineFortressSession() && !isOnlineFortressRequired() &&
            sys.localStorage.getItem(DEV111_PREVIEW_FLAG) === '1';
        this.dev113ApprovedStory=!!selected?.scenarioId?.startsWith('story.')&&!getOnlineFortressSession()&&!isOnlineFortressRequired()&&sys.localStorage.getItem(DEV113_APPROVED_FLAG)==='1';
        if(this.dev113ApprovedStory)this.dev111StoryPreview=true; // isolated acceptance: no official settlement
        this.devHeroBattleActive=false;this.devHeroBattleSettled=false;this.devHeroXpConfig=null;
        this.view = new V11TacticalBattleView(() => this.restart(), () => this.save(),
            () => this.load(), { left: this.v11SafeInsetLeft, right: this.v11SafeInsetRight,
                top: this.v11SafeInsetTop, bottom: this.v11SafeInsetBottom });
        this.view.setLoading('正在加载 v11 战术布阵与战场…');
        try {
            const training = !getOnlineFortressSession()&&!selected &&
                sys.localStorage.getItem(RH_M34_TRAINING_FLAG)==='1';
            const devGlobal = !getOnlineFortressSession()&&!selected &&
                (training || sys.localStorage.getItem(DEV_GLOBAL_BATTLE_FLAG)==='1');
            let pack = devGlobal ? await this.loadDevelopmentGlobalBattlePack(training) :
                await loadBattlePackV11(this.dev113ApprovedStory ? DEV113_APPROVED_PACK : this.dev111StoryPreview ? DEV111_PREVIEW_PACK : selected?.scenarioId?.startsWith('story.')?'v11packs/story-battles':TACTICAL_PACK);
            if (this.dev111StoryPreview && (pack.ravenholdtProfile?.id !== 'ravenholdt-v35-dev9' || pack.ravenholdtProfile.approval !== 'development_only')) throw Error('DEV111 candidate version mismatch');
            if (!this.node.isValid || generation !== this.generation) return;
            const chosenScenario=training ? RH_M34_SCENARIO : selected?.scenarioId ?? TACTICAL_SCENARIO;
            if(selected?.scenarioId?.startsWith('story.')&&!this.dev111StoryPreview){
                const growth=await this.loadRavenholdtJson<HeroGrowthPackRH>(RH_GROWTH_PATH);
                pack=projectStoryAccountReserves(pack,chosenScenario,this.developmentAccount().snapshot().roster,growth);
                if(!this.node.isValid||generation!==this.generation)return;
            }
            // Never silently substitute the lab when a story scenario is missing.
            this.host = new TacticalPlaytestControllerV11(pack, chosenScenario, this.playerTeamId);
            if (this.sceneRole === 'battle') {
                const handoff = sys.localStorage.getItem(this.handoffKey);
                if (handoff) {
                    try {
                        const restored = TacticalPlaytestControllerV11.restore(pack,
                            JSON.parse(handoff) as TacticalSaveV11);
                        if (restored.getPhase() === 'deployment'||restored.scenarioId!==chosenScenario||(this.dev111StoryPreview&&restored.getStoryAttempt()!==undefined)) throw Error('handoff scenario mismatch');
                        this.host = restored;
                        clearLocalStorageKey(this.handoffKey);
                    } catch (error) {
                        this.view?.setLoading('战斗交接数据无效，请重新布阵：' + String(error));
                        this.openFinalScene(FINAL_SCENES.preparation);
                        return;
                    }
                } else {
                    // Opening Battle.scene directly in the editor is supported if
                    // the pack's default deployment is valid; otherwise use preparation.
                    try { if(selected?.scenarioId?.startsWith('story.')&&!this.dev111StoryPreview)this.host.assignStoryAttempt(localAccountStoryState().beginBattle()); this.host.startBattle(); }
                    catch (error) {
                        this.view?.setLoading('请先进入战斗准备：' + String(error));
                        this.openFinalScene(FINAL_SCENES.preparation);
                        return;
                    }
                }
            }
            if(!this.dev111StoryPreview&&selected?.scenarioId?.startsWith('story.')&&this.host.getStoryAttempt()===undefined&&this.host.getPhase()==='deployment')this.host.assignStoryAttempt(localAccountStoryState().beginBattle());
            this.view.bind(this.host);
            if(selected) void this.startStoryBattleOverlay(this.sceneRole==='preparation'?'preBattle':'inBattle');
        } catch (error) {
            if (this.node.isValid && generation === this.generation)
                this.view?.setLoading('战术战场启动失败：' + String(error));
        }
    }
    private save(): void {
        if(this.dev113Online){this.view?.setLoading('联网战斗由服务器自动保存，不创建本地存档');return;}
        if (!this.host) return;
        try {
            sys.localStorage.setItem(this.currentTacticalSaveKey, JSON.stringify(this.host.save()));
            this.view?.setLoading('战术存档成功');
        } catch (error) { this.view?.setLoading('战术存档失败：' + String(error)); }
    }
    private load(): void {
        if(this.dev113Online){void this.recoverDev113();return;}
        if (!this.host) return;
        try {
            const raw = sys.localStorage.getItem(this.currentTacticalSaveKey);
            if (!raw) throw Error('没有战术存档');
            const restored = TacticalPlaytestControllerV11.restore(this.host.basePack,
                JSON.parse(raw) as TacticalSaveV11);
            if (this.dev111StoryPreview && restored.getStoryAttempt()!==undefined) throw Error('候选存档不得包含正式结算编号');
            if(restored.scenarioId!==this.host.scenarioId)throw Error('存档关卡不匹配');
            if (this.sceneRole === 'battle' && restored.getPhase() === 'deployment') {
                throw Error('该存档处于布阵阶段，请在战斗准备场景读取');
            }
            if (this.sceneRole === 'preparation' && restored.getPhase() !== 'deployment') {
                sys.localStorage.setItem(this.handoffKey, JSON.stringify(restored.save()));
                this.openFinalScene(FINAL_SCENES.battle);
                return;
            }
            if(restored.scenarioId!==this.host.scenarioId)throw Error('存档关卡不匹配');
            this.storyBubble?.node.destroy();this.storyBubble=null;this.storyPostPlayed=false;
            this.host = restored;
            if(!this.dev111StoryPreview&&this.host.hasStoryRules()&&this.host.getPhase()==='deployment'&&this.host.getStoryAttempt()===undefined)this.host.assignStoryAttempt(localAccountStoryState().beginBattle());
            this.view?.bind(this.host);
            this.view?.setLoading('战术存档已恢复');
        } catch (error) { this.view?.setLoading('战术读档失败：' + String(error)); }
    }
    private showTrainingExit():void{
        if(this.dev113Busy||this.dev113Error||!(this.dev113Online instanceof Dev113TrainingBridge))return;
        const bridge=this.dev113Online;this.view?.setNetworkBlocked(true);
        const root=storyPanel(this.ensureUICanvas(),'TrainingExit',0,0,760,255);this.dev113Error=root;
        storyLabel(root,'TrainingExitTitle','结束联网训练？',0,76,720,44,25);
        storyLabel(root,'TrainingExitDetail','保留票据可下次继续；放弃不会发放经验。',0,12,720,52,18);
        storyButton(root,'TrainingContinue','继续战斗',-245,-77,214,52,()=>{if(this.dev113Busy)return;root.destroy();this.dev113Error=null;this.view?.setNetworkBlocked(false);});
        storyButton(root,'TrainingKeep','保留并返回',0,-77,214,52,()=>{if(!this.dev113Busy)this.openFinalScene(FINAL_SCENES.fortress);});
        storyButton(root,'TrainingForfeit','确认放弃',245,-77,214,52,()=>{
            if(this.dev113Busy)return;this.dev113Busy=true;const gen=this.generation;
            void bridge.client.forfeit().then(()=>{if(this.node.isValid&&gen===this.generation)this.openFinalScene(FINAL_SCENES.fortress);}).catch(e=>{if(this.node.isValid&&gen===this.generation)this.showDev113Error(e);}).finally(()=>{if(this.node.isValid&&gen===this.generation)this.dev113Busy=false;});
        });
    }
    private restart(): void {
        if(this.dev113Online instanceof Dev113TrainingBridge){this.showTrainingExit();return;}
        if(this.dev113Online){this.openFinalScene(this.trainingReturn());return;}
        if (this.sceneRole !== 'legacy') {
            this.heroRosterPanel?.destroy();this.heroRosterPanel=null;
            clearLocalStorageKey(this.handoffKey);
            this.openFinalScene(FINAL_SCENES.preparation);
            return;
        }
        if (this.restarting) return;
        this.restarting = true; ++this.generation;
        this.view?.destroy(); this.view = null; this.host = null;
        this.fortress?.destroy(); this.fortress = null;
        this.scheduleOnce(() => {
            this.restarting = false;
            if (this.node.isValid) void this.startBattle();
        }, 0);
    }
    onDestroy(): void {
        this.storyPreview?.destroy();this.storyPreview=null;
        ++this.generation;
        this.clearTrainingPanel();
        this.dev113Error?.destroy();this.dev113Error=null;this.dev113Online=null;this.onlineSession?.dispose();this.onlineSession=null;
        this.view?.destroy(); this.view = null; this.host = null;
        this.fortress?.destroy(); this.fortress = null;
        this.storySelectView?.destroy();this.storySelectView=null;
        this.storyDialogueView?.destroy();this.storyDialogueView=null;
        this.storyCombatTriggers=null;this.storyScript=null;this.storyBubble?.node.destroy();this.storyBubble=null;
        this.heroRosterPanel?.destroy();this.heroRosterPanel=null;
        this.heroRosterButton?.destroy();this.heroRosterButton=null;
        this.inventoryButton?.destroy();this.inventoryButton=null;
        this.routeToggle?.destroy(); this.routeToggle = null;
        this.offlineToggle?.destroy(); this.offlineToggle = null;
        this.uiCanvas = null; this.currentRoute = null;
        for (const flag of this.finalFlagSnapshot) {
            if (flag.value === null) clearLocalStorageKey(flag.key);
            else sys.localStorage.setItem(flag.key, flag.value);
        }
        this.finalFlagSnapshot = [];
    }
}
