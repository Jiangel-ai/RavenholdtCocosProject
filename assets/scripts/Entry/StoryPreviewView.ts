/** Explicit local-test shell mounted by GameLauncher, never calls the offline progression path. */
import {Node,JsonAsset,resources,sys,Label,Color,Component} from 'cc';
import * as cc from 'cc';
import {StoryPreviewClient,defaultConfig,previewAccountPlatform,projectPreviewCatalog,validateConfig} from './StoryPreviewClient';
import type {ContactChannel,ContactRequest,ContactChallenge,AuthRealm} from '../OnlineAuth/PhoneDeviceSdkPort';
import type {OnlineBattleClient,BattleSessionView,BattleSettlement} from '../Battle/Online/OnlineBattleClient';
import type {StoryScriptPack,StorySection} from '../Story/StoryModel';
import {StoryGrowthClient,assetName,qualityName,rewardRows} from './StoryGrowthClient';
import type {GrowthCommand} from './StoryGrowthClient';
import {StoryGachaR2Client,Command as GachaCommand} from './StoryGachaR2Client';
import {StoryFortressClient} from './StoryFortressClient';
import type {FortressCommand} from '../Fortress/FortressContracts';
import {HeroBattlePreviewView} from './HeroBattlePreviewView';
import {StoryPreviewBattleView} from './StoryPreviewBattleView';
import {StorySelectView} from '../Story/StorySelectView';
import {StoryDialogueView} from '../Story/StoryDialogueView';
import {button,label,panel,ST_BG,ST_GOLD,ST_INK,ST_DIM} from '../Story/StoryViewUtils';

type EditPort={string:string;maxLength:number;textLabel:Label;placeholderLabel:Label;inputMode:number;inputFlag:number;returnType:number};
function edit(parent:Node,name:string,value:string,placeholder:string,x:number,y:number,w:number,max=160):EditPort{
    const n=panel(parent,name,x,y,w,54,new Color(43,48,58,255));
    const cls=(cc as unknown as {EditBox?:(new()=>Component)&{InputMode?:{SINGLE_LINE:number}}}).EditBox;if(!cls)throw Error('PREVIEW_EDITBOX_UNAVAILABLE');
    const text=label(n,name+'Text','',0,0,w-20,48,20,ST_INK).getComponent(Label)!;
    const hint=label(n,name+'Placeholder',placeholder,0,0,w-20,48,20,ST_DIM).getComponent(Label)!;
    const e=n.addComponent(cls) as unknown as EditPort;e.textLabel=text;e.placeholderLabel=hint;e.maxLength=max;e.string=value;
    // SINGLE_LINE in Creator 3.8. InputMode.ANY (multiline) intentionally not used.
    e.inputMode=cls.InputMode?.SINGLE_LINE??6;return e;
}
function json<T>(path:string):Promise<T>{return new Promise((resolve,reject)=>resources.load(path,JsonAsset,(err,a)=>err||!a?reject(Error('PREVIEW_ASSET_MISSING:'+path)):resolve(a.json as T)));}
type AuthorCatalog=Parameters<typeof projectPreviewCatalog>[0];
const errorText=(e:unknown)=>{const s=e instanceof Error?e.message:String(e);return /^[A-Z0-9_:.\-\/ ]{1,180}$/.test(s)?s:'PREVIEW_REQUEST_FAILED';};
export class StoryPreviewView {
    private root:Node;private client:StoryPreviewClient;private realm:AuthRealm='cn.local-test';private origin=defaultConfig(this.realm).origin;
    private channel:ContactChannel='email';private purpose:'register'|'login'='login';private identifier='';private subject='';
    private pending:{request:ContactRequest;challenge:ContactChallenge}|null=null;private busy=false;private destroyed=false;private message='';
    private select:StorySelectView|null=null;private dialogue:StoryDialogueView|null=null;private battle:OnlineBattleClient|null=null;
    private heroView:HeroBattlePreviewView|null=null;private battleView:StoryPreviewBattleView|null=null;private receipt:BattleSettlement|null=null;
    private screen:'login'|'home'|'battle'|'bind'|'account'|'receipt'|'growth'|'rewardDetail'|'fortress'|'starter'|'gacha'='login';private bindChannel:ContactChannel='email';private bindIdentifier='';private confirmForfeit=false;
    private growthBuild:import("./StoryGachaR2Client").Snapshot|null=null;private growthDelta="";private growth:StoryGrowthClient|null=null;private growthTab:'heroes'|'equipment'|'items'='heroes';private growthPage=0;private heroId='';private equipmentId='';private rewardPage=0;
    private fortress:StoryFortressClient|null=null;private fortressTab:'buildings'|'queue'|'tech'='buildings';private fortressPage=0;private cancelQueueId=0;
    private gacha:StoryGachaR2Client|null=null;private gachaTab:'pools'|'heroes'|'team'|'history'='pools';private gachaPage=0;private poolId='test.standard.r2';private teamMode:'story'|'expedition'|'pvp'='story';private teamDraft:string[]=[];private deploymentIndex=0;private deploymentOffsets:number[]=[];private wishDraft:string[]=[];private confirmNewbie=false;
    private statusLine='';private devices:Awaited<ReturnType<StoryPreviewClient['devices']>>=[];private closureRequested=false;
    constructor(private parent:Node){this.root=panel(parent,'A03OnlineStoryPreview',0,0,1560,720,ST_BG);this.client=this.makeClient();this.draw();}
    private makeClient(){return new StoryPreviewClient({realm:this.realm,origin:this.origin},undefined,previewAccountPlatform());}
    destroy(){this.destroyed=true;this.heroView?.destroy();this.heroView=null;this.battleView?.destroy();this.battleView=null;this.select?.destroy();this.dialogue?.destroy();this.root.destroy();}
    tick(dt:number){this.heroView?.tick(dt);this.dialogue?.tick(dt);this.battleView?.tick(dt);}
    private clear(){this.select?.destroy();this.select=null;this.dialogue?.destroy();this.dialogue=null;this.root.destroyAllChildren();}
    private header(title:string,sub:string){label(this.root,'Title',title,0,303,1170,56,34,ST_GOLD);label(this.root,'Subtitle',sub,0,248,1180,42,19);label(this.root,'Message',this.message||'仅本机验收 · 不连接生产 · 不写入离线存档',0,-322,1160,48,18,ST_DIM);}
    private run(work:()=>Promise<void>){if(this.busy||this.destroyed)return;this.busy=true;this.message='正在请求服务器…';
        // Keep existing edit controls intact until operation returns; all handlers guard busy.
        const msg=this.root.children.find(n=>n.name==='Message')?.getComponent(Label);if(msg)msg.string=this.message;
        void work().catch(e=>{this.message=errorText(e);if(!this.client.mode){this.screen='login';this.battle=null;this.growth=null;this.fortress=null;this.gacha=null;this.teamDraft=[];this.wishDraft=[];this.confirmNewbie=false;this.cancelQueueId=0;}}).finally(()=>{this.busy=false;if(!this.destroyed&&!this.select&&!this.dialogue)this.draw();});}
    private draw(){if(this.destroyed)return;if(this.battleView||this.heroView){this.root.active=false;return;}this.root.active=true;this.clear();try{if(this.screen==='login')this.login();else if(this.screen==='home')this.home();else if(this.screen==='battle')this.battleScreen();else if(this.screen==='bind')this.bindScreen();else if(this.screen==='receipt')this.receiptScreen();else if(this.screen==='growth')this.growthScreen();else if(this.screen==='fortress')this.fortressScreen();else if(this.screen==='starter')this.starterScreen();else if(this.screen==='gacha')this.gachaScreen();else if(this.screen==='rewardDetail')this.rewardDetail();else this.account();}catch(e){this.clear();this.header('联网验收入口不可用',errorText(e));}}
    private login(){this.header('鸦巢堡 · 联网主线验收','国内／海外独立账号 · 邮箱与手机号需要真实供应商及原生安全凭据桥');
        button(this.root,'CN',this.realm==='cn.local-test'?'◆ 国内':'国内',-135,183,240,50,()=>this.changeRealm('cn.local-test'));
        button(this.root,'GLOBAL',this.realm==='global.local-test'?'◆ 海外':'海外',135,183,240,50,()=>this.changeRealm('global.local-test'));
        const origin=edit(this.root,'Origin',this.origin,'http://127.0.0.1:8761',0,120,650);
        const captureOrigin=()=>{const v=validateConfig({realm:this.realm,origin:origin.string.trim()}).origin;if(v!==this.origin){this.origin=v;this.pending=null;this.client=this.makeClient();}};
        // Use same client for an outstanding challenge, replace only if endpoint changes.
        const endpoint=()=>{if(origin.string.trim()!==this.origin)captureOrigin();};
        const change=()=>{try{endpoint();return true;}catch(e){this.message=errorText(e);this.draw();return false;}};
        button(this.root,'Email',this.channel==='email'?'◆ 邮箱':'邮箱',-255,55,150,46,()=>{if(this.busy||!change())return;this.channel='email';this.pending=null;this.identifier='';this.draw();});
        button(this.root,'Phone',this.channel==='phone'?'◆ 手机':'手机',-90,55,150,46,()=>{if(this.busy||!change())return;this.channel='phone';this.pending=null;this.identifier='';this.draw();});
        button(this.root,'Login',this.purpose==='login'?'◆ 登录':'登录',90,55,150,46,()=>{if(this.busy||!change())return;this.purpose='login';this.pending=null;this.draw();});
        button(this.root,'Register',this.purpose==='register'?'◆ 注册':'注册',255,55,150,46,()=>{if(this.busy||!change())return;this.purpose='register';this.pending=null;this.draw();});
        const id=edit(this.root,'Identifier',this.identifier,this.channel==='email'?'邮箱地址':'国际格式手机号（含+国家码）',-103,-9,444);
        const code=edit(this.root,'Code','','6位验证码',-103,-71,444,6);
        button(this.root,'RequestCode','发送验证码',240,-9,178,50,()=>this.run(async()=>{endpoint();this.identifier=id.string.trim();const request={channel:this.channel,purpose:this.purpose,identifier:this.identifier};this.pending=null;this.pending={request,challenge:await this.client.requestCode(request)};this.message='验证码请求已受理，请检查真实邮件／短信。';}));
        button(this.root,'VerifyCode','确认登录／注册',240,-71,178,50,()=>this.run(async()=>{endpoint();const p=this.pending;if(!p||p.request.identifier!==id.string.trim()||p.request.purpose!==this.purpose||p.request.channel!==this.channel)throw Error('PREVIEW_REQUEST_CODE_FIRST');await this.client.contactSignIn({...p.request,purpose:this.purpose,challengeId:p.challenge.challengeId,code:code.string.trim()});this.pending=null;this.screen='home';this.message='账号已验证；当前主线仅接受独立测试身份。';}),!!this.pending&&this.client.hasPlatform);
        button(this.root,'Restore','恢复已保存的账号',0,-132,360,48,()=>this.run(async()=>{endpoint();await this.client.restoreContact();this.screen='home';this.message='账号会话已恢复。';}),this.client.hasPlatform);
        label(this.root,'DevLabel','独立开发测试身份（不是邮箱／手机号认证）',0,-180,720,36,18,ST_GOLD);
        const subject=edit(this.root,'DevSubject',this.subject,'测试账号名（3–60个英文字符／数字）',-107,-228,450,60);
        button(this.root,'DevLogin','显式测试登录',240,-228,178,50,()=>this.run(async()=>{endpoint();this.subject=subject.string.trim();await this.client.devSignIn(this.subject);this.pending=null;this.screen='home';this.message='本地测试身份已登录。';}));
        if(!this.client.hasPlatform)label(this.root,'NativeNotice','原生安全桥未安装：真实联系方式登录及恢复不可用。',0,-275,1000,38,17,ST_DIM);
    }
    private changeRealm(realm:AuthRealm){if(this.busy||this.client.mode)return;this.realm=realm;this.origin=defaultConfig(realm).origin;this.pending=null;this.client=this.makeClient();this.draw();}
    private home(){this.header('联网主线 · 账号大厅',this.realm+'  ·  '+(this.client.mode==='dev'?'测试身份':'联系方式账号'));
        button(this.root,'Story','主线剧情',-245,100,430,70,()=>this.run(()=>this.openStory()),this.client.mode==='dev');
        button(this.root,'Resume','恢复服务器战斗',-245,10,430,70,()=>this.run(()=>this.openBattle()),this.client.mode==='dev');
        button(this.root,'Account','账号管理',245,10,430,70,()=>this.run(async()=>{await this.loadAccount();this.screen='account';}));
        button(this.root,'Logout','退出当前会话',245,-80,430,70,()=>this.run(async()=>{try{await this.client.signOut();this.message='已退出。';}finally{this.screen='login';this.battle=null;this.growth=null;this.fortress=null;this.gacha=null;this.teamDraft=[];this.wishDraft=[];this.confirmNewbie=false;this.cancelQueueId=0;this.pending=null;this.confirmForfeit=false;}}));
        button(this.root,'Growth','英雄／装备／背包',245,100,430,70,()=>this.run(()=>this.openGrowth()),this.client.mode==='dev');
        button(this.root,'Fortress','联网要塞',-245,-80,430,70,()=>this.run(()=>this.openFortress()),this.client.mode==='dev');
        if(this.client.gachaR2Available)button(this.root,'GachaR2','酒馆／召唤／编队（R2）',0,-172,480,62,()=>this.run(()=>this.openGacha()),this.client.mode==='dev');
        if(this.client.heroBattleAvailable)button(this.root,'HeroBattleResume','恢复自由编队测试战斗',0,-245,480,52,()=>this.run(()=>this.openHeroBattle(false)));
        else label(this.root,'Boundary','要塞仅限联合测试服；自由编队及正式美术场景尚未开放。',0,-245,1050,55,18,ST_DIM);
    }
    private deployment(n:number){const tiles=[{x:3,y:3},{x:3,y:5},{x:2,y:3},{x:2,y:5},{x:3,y:4},{x:2,y:4}];return Array.from({length:n},(_,i)=>tiles[this.deploymentOffsets[i]??i]);}
    private async openHeroBattle(start:boolean,stageId='pve.training'){
        const c=await this.client.heroBattle(sys.localStorage);
        const recovering=c.hasPending;
        if(recovering)await c.retry();
        if(c.session?.status==='active')await c.resume();
        if(start&&!recovering&&c.session?.status!=='active'){
            const snapshot=await this.client.gachaR2(sys.localStorage).refresh();
            if(snapshot.teams.story.length<2||snapshot.teams.story.length>4)throw Error('HERO_BATTLE_TEAM_INVALID');
            await c.entry(snapshot.stateRevision,'pve',this.deployment(snapshot.teams.story.length),stageId);
        }
        if(!c.session){this.message='没有可恢复的自由编队战斗。';return;}
        if(this.destroyed)return;
        const v=new HeroBattlePreviewView(this.parent,c,()=>{if(this.destroyed)return;this.heroView?.destroy();this.heroView=null;this.gacha=null;this.growth=null;this.fortress=null;this.screen='home';this.draw();});
        this.heroView=v;this.root.active=false;
        try{await v.mount();}catch(e){v.destroy();if(this.heroView===v)this.heroView=null;throw e;}
    }
    private async getBattle(){if(!this.battle)this.battle=await this.client.battle(sys.localStorage);return this.battle;}
    private async openStory(){const b=await this.getBattle(),active=await b.resume();if(this.destroyed)return;if(active){await this.mountBattle();return;}
        if(b.recoveredTerminal){this.consumeRecovered(b);if(this.receipt)return;}
        const [progress,authored]=await Promise.all([this.client.progress(),json<AuthorCatalog>('story/story_catalog')]);if(this.destroyed)return;
        const catalog=projectPreviewCatalog(authored,progress);this.clear();const xp=progress.accountProgress;
        this.select=new StorySelectView(this.root,catalog,s=>this.choose(s,authored.version),()=>{if(this.busy)return;this.screen='home';this.draw();},`测试账号 Lv.${xp.level} · ${xp.experience}/${xp.required}`);
    }
    private async choose(s:StorySection,version:string){if(this.busy||this.destroyed)return;this.busy=true;try{
        const progress=await this.client.progress(),sid='story.'+s.id;
        if(!progress.availableScenarios.includes(sid))throw Error('PREVIEW_CONTENT_NOT_READY');
        const pack=await json<StoryScriptPack>('story/dialogue_scripts');if(pack.version!==version)throw Error('PREVIEW_SCRIPT_VERSION_MISMATCH');
        const script=pack.scripts[s.id];if(!script||script.id!==s.id)throw Error('PREVIEW_SCRIPT_MISSING');if(this.destroyed)return;
        this.clear();const finish=()=>{this.dialogue=null;this.run(async()=>{await this.openBattle(sid);});};
        const notice=()=>{this.dialogue=null;if(this.destroyed)return;const lines=script.preBattleNotice??[];if(lines.length)this.dialogue=new StoryDialogueView(this.root,lines,'preBattle',finish);else finish();};
        const pre=()=>{this.dialogue=null;if(this.destroyed)return;const lines=script.phases.preBattle??[];if(lines.length)this.dialogue=new StoryDialogueView(this.root,lines,'preBattle',notice,script.background);else notice();};
        const lines=script.phases.scene??[];
        // Release busy before synchronous no-dialogue callbacks dispatch the next phase.
        this.busy=false;if(lines.length)this.dialogue=new StoryDialogueView(this.root,lines,'scene',pre,script.background);else pre();
    }catch(e){this.select?.setError(errorText(e));this.message=errorText(e);if(!this.select){this.screen='home';this.draw();}}finally{if(this.select)this.busy=false;}}
    private async openBattle(sid?:string){const b=await this.getBattle();const active=await b.resume();if(this.destroyed)return;if(active){await this.mountBattle();return;}
        if(!sid||b.recoveredTerminal){if(b.recoveredTerminal)this.consumeRecovered(b);else{this.screen='home';this.message='没有进行中的战斗。';}return;}
        const progress=await this.client.progress();if(!progress.availableScenarios.includes(sid))throw Error('PREVIEW_CONTENT_NOT_READY');
        await b.enter(sid,progress.stateRevision);if(this.destroyed)return;await this.mountBattle();
    }
    private consumeRecovered(b:OnlineBattleClient){const r=b.recoveredSettlement;b.recoveredTerminal=false;b.recoveredSettlement=null;this.receipt=r;this.rewardPage=0;this.screen=r?'receipt':'home';this.message='已恢复服务器终态，请重新读取主线进度。';}
    private async mountBattle(){
        this.screen='battle';this.clear();const battle=new StoryPreviewBattleView(this.parent,this.battle!,{exit:receipt=>{
            if(this.destroyed)return;this.battleView?.destroy();this.battleView=null;this.receipt=receipt??null;this.rewardPage=0;this.screen=receipt?'receipt':'home';this.message=receipt?'服务器已确认终态。':'战斗会话已保留。';this.draw();
        }});this.battleView=battle;this.root.active=false;
        try{await battle.mount();}catch(e){battle.destroy();if(this.battleView===battle)this.battleView=null;if(!this.destroyed)this.root.active=true;throw e;}
    }
    private battleScreen(){const s:BattleSessionView|null=this.battle?.session??null;this.header('权威战斗 · 恢复入口',s?`${s.scenarioId}  ·  第${s.battle.round}轮  ·  步骤 ${s.step}`:'未取得服务器会话');
        label(this.root,'Note','战斗视图未就绪；请恢复服务器状态。不会切换到离线战斗。',0,90,1000,70,20,ST_DIM);
        button(this.root,'Refresh','同步／恢复服务器状态',0,-10,430,60,()=>this.run(()=>this.openBattle()));
        button(this.root,'Back','保留会话返回大厅',0,-90,430,60,()=>{if(this.busy)return;this.screen='home';this.draw();});
    }
    private receiptScreen(){const r=this.receipt;if(!r){this.screen='home';this.home();return;}
        this.header('服务器结算回执',r.accountProgress?({victory:'胜利',defeat:'失败',draw:'平局'})[r.outcome]:'战斗已终止');
        const x=r.accountProgress;label(this.root,'Award',x?`账号经验 +${x.awarded}  ·  Lv.${x.level}  ·  ${x.experience}/${x.required}`:'未发放候选账号经验',0,110,1100,72,30,ST_GOLD);
        label(this.root,'First',x?((r.storyProgress?.firstClear??x.firstClear)?'首次通关':'非首次通关'):'无奖励／放弃回执',0,25,950,50,22);
        label(this.root,'Revision','服务器状态版本 '+r.stateRevision+(r.storyProgress?' · 当前剧情 '+r.storyProgress.activeNodeId:''),0,-35,950,42,18,ST_DIM);
        button(this.root,'NextStory','读取最新主线进度',-250,-115,450,60,()=>this.run(async()=>{this.receipt=null;await this.openStory();}));
        const rows=rewardRows(r);button(this.root,'RewardDetails',rows.length?`资产与英雄成长明细（${rows.length}条）`:'无非空奖励明细',250,-115,450,60,()=>{if(this.busy)return;this.rewardPage=0;this.screen='rewardDetail';this.draw();},rows.length>0);
        button(this.root,'Home','返回大厅',0,-195,450,60,()=>{if(this.busy)return;this.receipt=null;this.screen='home';this.draw();});
    }
    private async openFortress(){if(!this.fortress)this.fortress=this.client.fortress(sys.localStorage);await this.fortress.refresh();this.screen='fortress';this.fortressPage=0;this.cancelQueueId=0;this.message='已读取要塞权威快照（只读刷新不会领取资源）。';}
    private fortressAction(c:FortressCommand){this.run(async()=>{const f=this.fortress!;this.cancelQueueId=0;try{await f.apply(c);this.message='服务器已确认要塞操作。';}catch(e){try{await f.refresh();}catch{}throw e;}await f.refresh();});}
    private fortressScreen(){const f=this.fortress,s=f?.snapshot,ss=s?.snapshot;
        this.header('联网要塞 · 联合验收',s?`权威版本 ${s.stateRevision} · ${s.battleLocked?'战斗中：经营锁定':s.unlocked?'已解锁':'尚未解锁'}`:'尚未读取权威状态');
        button(this.root,'FortressBack','返回大厅',-535,-251,210,45,()=>{if(this.busy)return;this.screen='home';this.cancelQueueId=0;this.draw();});
        button(this.root,'FortressRefresh','刷新（只读）',-310,-251,210,45,()=>this.run(async()=>{this.cancelQueueId=0;await f!.refresh();this.message='权威快照已刷新。';}),!!f);
        button(this.root,'FortressRetry','恢复待确认操作',-85,-251,210,45,()=>this.run(async()=>{this.cancelQueueId=0;await f!.retry();await f!.refresh();this.message='原要塞回执已恢复。';}),!!f?.hasPending);
        button(this.root,'FortressGrowth','英雄／装备／背包',140,-251,210,45,()=>this.run(()=>this.openGrowth()));
        button(this.root,'FortressStory','继续主线',365,-251,210,45,()=>this.run(()=>this.openStory()));
        if(!s||!f)return;
        if(s.starterTasks)button(this.root,'StarterOpen','新手任务',590,-251,200,45,()=>{if(this.busy)return;this.screen='starter';this.fortressPage=0;this.draw();});
        if(!ss){label(this.root,'FortressLocked','首次通关0-1后解锁（候选规则）。　未解锁不发放任何经营资源。',0,70,1080,80,23,ST_GOLD);return;}
        if(this.client.gachaR2Available)button(this.root,'FortressGachaR2','酒馆召唤',500,160,170,40,()=>this.run(()=>this.openGacha()));
        const blocked=s.battleLocked||f.hasPending;const name=(id:string)=>s.resources.find(r=>r.id===id)?.name??id;
        const cost=(v:Record<string,number>)=>Object.entries(v).map(([k,n])=>`${name(k)} ${n}`).join(' / ')||'无';
        const enough=(v:Record<string,number>)=>Object.entries(v).every(([k,n])=>(ss.resources[k]??0)>=n);
        label(this.root,'FortressBalances',s.resources.map(r=>`${r.name} ${ss.resources[r.id]??0}`).join('   |   '),0,197,1210,42,21,ST_GOLD);
        label(this.root,'FortressLevel',`大厅 Lv.${ss.fortress.level} · 建造位 ${ss.queueSlots.total} · 离线产出上限 ${ss.capOfflineH}小时`,0,160,1050,36,18,ST_DIM);
        const tabs=['buildings','queue','tech'] as const;
        tabs.forEach((t,i)=>button(this.root,'FortressTab'+i,['建筑','施工／研究队列','科技'][i],-450+i*220,115,200,42,()=>{if(this.busy)return;this.fortressTab=t;this.fortressPage=0;this.cancelQueueId=0;this.draw();}));
        button(this.root,'FortressProduction','收取资源',260,115,190,42,()=>this.fortressAction({kind:'claimProduction'}),!blocked);
        button(this.root,'FortressCollect','一键收取',465,115,190,42,()=>this.fortressAction({kind:'collect'}),!blocked);
        const list=this.fortressTab==='buildings'?s.buildings:this.fortressTab==='queue'?ss.buildQueue.filter(q=>q.status===0||q.status===2):s.tech;
        const max=Math.max(0,Math.ceil(list.length/4)-1);this.fortressPage=Math.max(0,Math.min(this.fortressPage,max));
        if(!list.length)label(this.root,'FortressEmpty','没有待处理的队列。研发完成后自动生效。',0,0,1050,60,20,ST_DIM);
        for(let i=0;i<4;i++){const index=this.fortressPage*4+i,y=62-i*54;
            if(this.fortressTab==='buildings'){const b=s.buildings[index];if(!b)continue;const current=ss.buildings.find(x=>x.buildingId===b.id);const level=current?.level??0;const next=b.levels.find(x=>x.level===level+1);const queue=ss.buildQueue.some(q=>q.buildingId===b.id&&(q.status===0||q.status===2));
                label(this.root,'FortressRow'+i,`${b.name} · ${current?'Lv.'+level:'未解锁'}${queue?' · 队列中':''}${next&&current?' · '+cost(next.cost)+' · '+next.buildDurationSec+'秒':''}`,-180,y,850,48,17);
                button(this.root,'FortressUpgrade'+i,!current?'未解锁':!next?'已满级':queue?'队列中':'申请升级',460,y,215,45,()=>this.fortressAction({kind:'upgrade',buildingId:b.id}),!blocked&&!!current&&!!next&&!queue&&enough(next.cost));
            }else if(this.fortressTab==='queue'){const q=(list as typeof ss.buildQueue)[index];if(!q)continue;const title=q.taskType===1?(s.tech.find(t=>t.id===q.techId)?.name??q.techId):(s.buildings.find(b=>b.id===q.buildingId)?.name??q.buildingId);const seconds=Math.max(0,Math.ceil((q.completeAt-s.serverTime)/1000));
                label(this.root,'FortressRow'+i,`${title} ${q.taskType===1?'研发':'Lv.'+q.targetLevel} · ${q.status===2?'待收取':seconds+'秒（快照时）'}${q.status===0?' · 取消参考返还 '+Math.round(q.cancelRefundRate*100)+'%':''}`,-190,y,830,48,18);
                if(q.status===2&&q.taskType===0)button(this.root,'FortressClaim'+i,'领取完工',460,y,215,45,()=>this.fortressAction({kind:'claim',queueId:q.queueId}),!blocked);
                else if(q.status===0)button(this.root,'FortressCancel'+i,this.cancelQueueId===q.queueId?'确认取消（按服务端时刻）':'取消队列',460,y,215,45,()=>{if(this.busy)return;if(this.cancelQueueId===q.queueId)this.fortressAction({kind:'cancel',queueId:q.queueId});else{this.cancelQueueId=q.queueId;this.draw();}},!blocked);
            }else{const t=s.tech[index];if(!t)continue;const done=ss.tech.done.includes(t.id),research=ss.tech.researching.some(x=>x.techId===t.id),pre=t.requires.every(x=>ss.tech.done.includes(x));
                label(this.root,'FortressRow'+i,`${t.name} T${t.tier} · ${done?'已生效':research?'研发中':cost(t.cost)+' · '+t.researchDurationSec+'秒'} · ${t.effect}`,-180,y,850,48,17);
                button(this.root,'FortressResearch'+i,done?'已完成':research?'研发中':!pre?'前置未完成':'申请研发',460,y,215,45,()=>this.fortressAction({kind:'research',techId:t.id}),!blocked&&!done&&!research&&pre&&enough(t.cost));}}
        button(this.root,'FortressPrev','上一页',-190,-174,160,40,()=>{if(this.busy)return;this.fortressPage--;this.cancelQueueId=0;this.draw();},this.fortressPage>0);
        label(this.root,'FortressPage',`${this.fortressPage+1}/${max+1}`,0,-174,140,40,18);
        button(this.root,'FortressNext','下一页',190,-174,160,40,()=>{if(this.busy)return;this.fortressPage++;this.cancelQueueId=0;this.draw();},this.fortressPage<max);
        label(this.root,'FortressNotice',s.starterTasks&&!f.hasPending&&!s.battleLocked?'新手保护开启：必要大厅升级资源受到保护，详情见新手任务。':f.hasPending?'存在未确认请求，恢复原请求后才可继续经营。':s.battleLocked?'请先完成或放弃服务器战斗。':'价格和时间以服务器为准；刷新不收取，研发到时自动生效；自由编队未开放。',0,-212,1160,35,16,ST_DIM);
    }
    private starterScreen(){const f=this.fortress,s=f?.snapshot,t=s?.starterTasks;this.header('新手任务 · 候选保护',t?`权威版本 ${s!.stateRevision} · 任务仅可领取一次`:'未启用新手候选');
        button(this.root,'StarterBack','返回要塞',-440,-251,210,45,()=>{if(this.busy)return;this.screen='fortress';this.fortressPage=0;this.draw();});
        button(this.root,'StarterRefresh','刷新',-210,-251,210,45,()=>this.run(async()=>{await f!.refresh();this.message='已刷新任务。';}),!!f);
        button(this.root,'StarterRetry','恢复待确认请求',20,-251,210,45,()=>this.run(async()=>{await f!.retry();await f!.refresh();this.message='原回执已恢复。';}),!!f?.hasPending);
        if(!t||!f)return;
        label(this.root,'StarterReserve',`未支付的必要升级资源：建材 ${t.reserve.material??0}　结晶 ${t.reserve.soul??0}　金币 ${t.reserve.gold??0}`,0,181,1200,42,21,ST_GOLD);
        label(this.root,'StarterHint','非必要消费不得扩大资源缺口；请优先完成主线和大厅升级。',0,132,1200,36,18,ST_DIM);
        const max=Math.max(0,Math.ceil(t.tasks.length/4)-1);this.fortressPage=Math.max(0,Math.min(max,this.fortressPage));
        for(let i=0;i<4;i++){const a=t.tasks[this.fortressPage*4+i];if(!a)continue;const y=77-i*53;
            label(this.root,'StarterRow'+i,`${a.title} · ${a.status==='claimed'?'已领取':a.status==='ready'?'可领取':'未完成／前置未领取'} · ${a.rewards.length?a.rewards.map(r=>`${assetName(r.templateId)} ×${r.quantity}`).join('、'):'无额外奖励'}`,-170,y,890,48,17);
            button(this.root,'StarterClaim'+i,'领取任务',460,y,210,43,()=>this.run(async()=>{try{await f.claimTask(a.id);this.message='任务回执已确认。';}catch(e){try{await f.refresh();}catch{}throw e;}await f.refresh();}),a.status==='ready'&&!t.battleLocked&&!f.hasPending);}
        button(this.root,'StarterPrev','上一页',-190,-160,160,40,()=>{if(this.busy)return;this.fortressPage--;this.draw();},this.fortressPage>0);
        label(this.root,'StarterPage',`${this.fortressPage+1}/${max+1}`,0,-160,140,40,18);
        button(this.root,'StarterNext','下一页',190,-160,160,40,()=>{if(this.busy)return;this.fortressPage++;this.draw();},this.fortressPage<max);
    }
    private async openGacha(){if(!this.gacha)this.gacha=this.client.gachaR2(sys.localStorage);await this.gacha.refresh();this.screen='gacha';this.gachaTab='pools';this.gachaPage=0;this.confirmNewbie=false;this.wishDraft=[...(this.gacha.snapshot?.pools.find(p=>p.id===this.poolId)?.wishes??[])];this.message='仅四模板测试池；不代表正式名单。';}
    private gachaAction(c:GachaCommand){this.run(async()=>{const g=this.gacha!;try{await g.apply(c);this.confirmNewbie=false;this.message='服务器已确认原子事务。';}catch(e){try{await g.refresh();}catch{}throw e;}await g.refresh();});}
    private gachaScreen(){const g=this.gacha,s=g?.snapshot;this.header('酒馆 · R2 联网召唤',s?`测试券 ${s.tickets} · 万能碎片 ${s.universal} · 权威版本 ${s.stateRevision}`:'未读取权威快照');
        button(this.root,'GachaBack','返回大厅',-510,-255,210,45,()=>{if(this.busy)return;this.screen='home';this.draw();});
        button(this.root,'GachaRefresh','刷新',-280,-255,210,45,()=>this.run(async()=>{await g!.refresh();this.confirmNewbie=false;this.message='权威快照已刷新。';}),!!g);
        button(this.root,'GachaRetry','恢复原请求',-50,-255,220,45,()=>this.run(async()=>{await g!.retry();await g!.refresh();await this.refreshGrowthBuild();this.growthDelta="";this.message='原回执已恢复。';}),!!g?.hasPending);
        if(!s||!g)return;const blocked=s.battleLocked||g.hasPending;const name=(id:string)=>s.heroes.find(h=>h.id===id)?.name??id;
        (['pools','heroes','team','history'] as const).forEach((t,i)=>button(this.root,'GachaTab'+i,['召唤','英雄／碎片','编队草稿','历史'][i],-390+i*260,195,235,44,()=>{if(this.busy)return;this.gachaTab=t;this.gachaPage=0;this.teamDraft=[...(s.teams[this.teamMode]??[])];this.draw();}));
        if(this.gachaTab==='pools'){
            const p=s.pools.find(p=>p.id===this.poolId)??s.pools[0];if(!p)return;this.poolId=p.id;
            s.pools.forEach((a,i)=>button(this.root,'Pool'+i,(a.id===p.id?'◆ ':'')+(['常驻','限时UP','心愿','新手'][['standard','up','wish','newbie'].indexOf(a.kind)])+(a.id.endsWith('.2')?'Ⅱ':a.kind==='up'?'Ⅰ':'')+(a.open?'':'（关闭）'),-480+i*240,140,225,40,()=>{if(this.busy)return;this.poolId=a.id;this.wishDraft=[...a.wishes];this.confirmNewbie=false;this.draw();}));
            label(this.root,'GachaRates',p.kind==='newbie'?'固定恰好1名SR及至少1名S；只确认一次':`R ${(p.rates.R/100).toFixed(2)}%　S ${(p.rates.S/100).toFixed(2)}%　SR ${(p.rates.SR/100).toFixed(2)}%　连续未出SR ${p.misses}抽`,0,89,1150,38,20,ST_GOLD);
            const ref={poolId:p.id,poolVersion:p.version};const able=!blocked&&p.open;
            if(p.kind==='newbie'){
                const d=s.newbie.draft;label(this.root,'NewbieState',s.newbie.claimed?'已经领取':s.newbie.eligible?'已取得一次性资格（测试条件：0-2）':'通关0-2后开放（候选）',0,40,1000,42,20);
                if(d)label(this.root,'NewbieDraft',d.hero_ids.map((id,i)=>`${i+1}. ${name(id)}`).join('  '),0,-28,1150,94,18);
                button(this.root,'NewbiePreview',d?'免费重抽':'免费十连预览',-230,-128,420,50,()=>this.gachaAction({type:'newbiePreview',...ref}),able&&s.newbie.eligible&&!s.newbie.claimed);
                button(this.root,'NewbieConfirm',this.confirmNewbie?'再次点击确认（不可重抽）':'确认当前结果',230,-128,420,50,()=>{if(this.busy||!d)return;if(!this.confirmNewbie){this.confirmNewbie=true;this.draw();return;}this.gachaAction({type:'newbieConfirm',...ref,draftId:d.draft_id});},able&&!!d&&!s.newbie.claimed);
            }else{
                label(this.root,'PoolFeatured',p.kind==='wish'?`已选：${p.wishes.map(name).join('、')||'未选择'} · ${p.locked?'已锁定':'首抽前可更换'}`:p.kind==='up'?`UP ${p.featured.map(name).join('、')} · ${p.featuredNext?'下次SR必中':'SR 50/50'}`:'同稀有度等概率；十连补S不替换SR',0,40,1150,35,18);
                if(p.kind==='wish'){p.wishOptions.forEach((id,i)=>button(this.root,'Wish'+i,(this.wishDraft.includes(id)?'◆ ':'')+name(id),-360+i*300,-9,280,40,()=>{if(this.busy)return;this.wishDraft=this.wishDraft.includes(id)?this.wishDraft.filter(x=>x!==id):this.wishDraft.length<2?[...this.wishDraft,id]:this.wishDraft;this.draw();},able&&!p.locked));button(this.root,'WishSave','确认心愿',350,-9,230,40,()=>this.gachaAction({type:'wish',...ref,heroes:[...this.wishDraft]}),able&&!p.locked&&this.wishDraft.length>0);}
                const ready=able&&(p.kind!=='wish'||p.wishes.length>0);
                button(this.root,'DrawOne','单抽 · 1券',-230,-80,400,52,()=>this.gachaAction({type:'draw',...ref,count:1}),ready&&s.tickets>=1);
                button(this.root,'DrawTen','十连 · 10券',230,-80,400,52,()=>this.gachaAction({type:'draw',...ref,count:10}),ready&&s.tickets>=10);
            }
            const last=g.last;if(last?.draws.length)label(this.root,'GachaResult',last.draws.map(d=>`${d.rarity} ${name(d.hero_id)}${d.converted?' 碎片+'+d.fragments:' 新英雄'}${d.ten_upgrade?'（保底）':''}`).join(' / '),0,-192,1200,76,17,ST_GOLD);
        }else if(this.gachaTab==='heroes'){
            s.heroes.slice(this.gachaPage*4,this.gachaPage*4+4).forEach((h,i)=>{const y=122-i*77,owned=s.ownedHeroes.find(x=>x.templateId===h.id);label(this.root,'GachaHero'+i,`${h.rarity} ${h.name} · ${owned?'Lv.'+owned.level+' / '+owned.star+'星':'未拥有'} · 专属碎片 ${h.fragments}`, -160,y,870,46,18);if(owned){const cost=h.id==='lorn'?s.starCosts[String(owned.star)]:undefined;const u=cost?Math.max(0,cost-h.fragments):0;button(this.root,'Ascend'+i,cost?`升星 ${cost-u}专属+${u}万能`:'升星规则待批准',475,y,235,42,()=>this.gachaAction({type:'ascend',heroId:owned.instanceId,universalCount:u}),!blocked&&!!cost&&u<=s.universal&&owned.available);}else button(this.root,'Unlock'+i,`解锁 · ${h.unlockCost}碎片`,475,y,235,42,()=>this.gachaAction({type:'unlock',heroTemplateId:h.id}),!blocked&&h.fragments>=h.unlockCost);});
        }else if(this.gachaTab==='team'){
            (['story','expedition','pvp'] as const).forEach((m,i)=>button(this.root,'TeamMode'+i,(this.teamMode===m?'◆ ':'')+['主线','远征','PVP'][i],-300+i*300,145,275,40,()=>{if(this.busy)return;this.teamMode=m;this.deploymentOffsets=[];this.teamDraft=[...(s.teams[m]??[])];this.draw();}));
            s.ownedHeroes.slice(this.gachaPage*4,this.gachaPage*4+4).forEach((h,i)=>{const y=88-i*52;button(this.root,'TeamHero'+i,`${this.teamDraft.includes(h.instanceId)?'◆ ':''}${name(h.templateId)} Lv.${h.level} ${h.star}星 · 四维 ${h.previewStats.join('/')}`,-100,y,960,46,()=>{if(this.busy)return;this.deploymentOffsets=[];this.teamDraft=this.teamDraft.includes(h.instanceId)?this.teamDraft.filter(x=>x!==h.instanceId):this.teamDraft.length<4?[...this.teamDraft,h.instanceId]:this.teamDraft;this.draw();},!blocked&&h.available);});
            button(this.root,'DeployCycle','调整站位',480,-126,220,40,()=>{const n=this.teamDraft.length;if(!n)return;const i=this.deploymentIndex%n;const order=Array.from({length:n},(_,j)=>this.deploymentOffsets[j]??j);const next=(order[i]+1)%6;const other=order.indexOf(next);if(other>=0)order[other]=order[i];order[i]=next;this.deploymentOffsets=order;this.deploymentIndex=(i+1)%n;this.draw();},!blocked&&this.teamMode==='story');label(this.root,'TeamDraft','顺序／站位：'+this.teamDraft.map(id=>name(s.ownedHeroes.find(h=>h.instanceId===id)?.templateId??id)).join(' → ')+ ' / '+this.deployment(this.teamDraft.length).map(p=>`${p.x},${p.y}`).join(' / '),-120,-126,850,42,16);button(this.root,'SaveTeam','保存候选编队',-280,-181,450,44,()=>this.gachaAction({type:'team',mode:this.teamMode,slots:[...this.teamDraft]}),!blocked);
            if(this.client.heroBattleAvailable&&this.teamMode==='story')button(this.root,'HeroBattleStart','训练关卡',280,-181,450,44,()=>this.run(()=>this.openHeroBattle(true)),!blocked&&s.teams.story.length>=2&&s.teams.story.length<=4&&JSON.stringify(this.teamDraft)===JSON.stringify(s.teams.story));
            if(this.client.heroBattleAvailable&&this.teamMode==='story')button(this.root,'HeroBossStart','首领关卡（训练通关后）',280,-232,450,44,()=>this.run(()=>this.openHeroBattle(true,'pve.bandit-chief')),!blocked&&s.teams.story.length>=2&&s.teams.story.length<=4&&JSON.stringify(this.teamDraft)===JSON.stringify(s.teams.story));
            if(this.client.heroBattleAvailable&&this.teamMode==='story')button(this.root,'HeroResourceStart','经验资源副本',-280,-232,450,44,()=>this.run(()=>this.openHeroBattle(true,'pve.essence')),!blocked&&s.teams.story.length>=2&&s.teams.story.length<=4&&JSON.stringify(this.teamDraft)===JSON.stringify(s.teams.story));
        }else{s.history.slice(this.gachaPage*4,this.gachaPage*4+4).forEach((r,i)=>label(this.root,'History'+i,`${r.type} · ${r.draws.map(x=>x.rarity+' '+name(x.hero_id)+(x.converted?' +'+x.fragments:' 新')).join(' / ')}` ,0,115-i*76,1180,68,17));}
        const n=this.gachaTab==='heroes'?s.heroes.length:this.gachaTab==='team'?s.ownedHeroes.length:this.gachaTab==='history'?s.history.length:0;
        if(n>4){button(this.root,'GachaPrev','上一页',290,-255,170,42,()=>{if(this.busy)return;this.gachaPage--;this.draw();},this.gachaPage>0);button(this.root,'GachaNext','下一页',480,-255,170,42,()=>{if(this.busy)return;this.gachaPage++;this.draw();},(this.gachaPage+1)*4<n);}
        if(blocked)label(this.root,'GachaBlocked','战斗中或存在待确认请求；请先恢复原请求。',0,-294,1100,34,16,ST_DIM);
    }
    private async openGrowth(){if(!this.growth)this.growth=this.client.growth(sys.localStorage);await this.growth.refresh();await this.refreshGrowthBuild();this.growthDelta="";this.screen='growth';this.growthPage=0;this.message='已读取权威资产快照。';}
    private async refreshGrowthBuild(){this.growthBuild=null;if(!this.client.gachaR2Available)return;const s=await this.client.gachaR2(sys.localStorage).refresh();if(s.stateRevision===this.growth?.snapshot?.stateRevision&&s.playerId===this.growth.snapshot.playerId)this.growthBuild=s;}
    private growthAction(c:GrowthCommand){this.run(async()=>{const g=this.growth!;const before=this.growthBuild?.ownedHeroes.find(h=>h.instanceId===this.heroId);this.growthDelta="";this.growthBuild=null;try{await g.apply(c);this.message='服务器已确认养成操作。';}catch(e){try{await g.refresh();await this.refreshGrowthBuild();}catch{}throw e;}await g.refresh();await this.refreshGrowthBuild();const after=(this.growthBuild as import("./StoryGachaR2Client").Snapshot|null)?.ownedHeroes.find(h=>h.instanceId===before?.instanceId);if(before&&after)this.growthDelta=after.previewStats.map((n,i)=>{const d=n-before.previewStats[i];return d>0?'+'+d:String(d);}).join('/');});}
    private growthScreen(){const g=this.growth,s=g?.snapshot;this.header('联网英雄与资产',s?`权威版本 ${s.stateRevision} · ${s.battleLocked?'战斗中：养成锁定':'仅候选奖励测试服'}`:'尚未读取权威资产');
        button(this.root,'GrowthBack','返回大厅',-520,-250,220,48,()=>{if(this.busy)return;this.screen='home';this.draw();});
        button(this.root,'GrowthRefresh','刷新权威资产',-260,-250,220,48,()=>this.run(async()=>{await g!.refresh();await this.refreshGrowthBuild();this.growthDelta="";this.message='已刷新。';}),!!g);
        button(this.root,'GrowthRetry','恢复待确认操作',0,-250,230,48,()=>this.run(async()=>{await g!.retry();await g!.refresh();await this.refreshGrowthBuild();this.growthDelta="";this.message='原养成回执已恢复。';}),!!g?.hasPending);
        if(!g||!s)return;
        const tabs=['heroes','equipment','items'] as const;tabs.forEach((t,i)=>button(this.root,'GrowthTab'+i,['英雄','装备','背包'][i],-310+i*190,183,170,46,()=>{if(this.busy)return;this.growthTab=t;this.growthPage=0;this.draw();}));
        const locked=s.battleLocked||g.hasPending;const hero=s.heroes.find(h=>h.instanceId===this.heroId);const eq=s.equipment.find(e=>e.instanceId===this.equipmentId);
        const hname=(h:typeof s.heroes[number])=>s.heroCatalog.find(x=>x.templateId===h.templateId)?.name??h.templateId;
        const ename=(e:typeof s.equipment[number])=>s.equipmentCatalog.find(x=>x.templateId===e.templateId)?.name??assetName(e.templateId);
        const list=this.growthTab==='heroes'?s.heroes:this.growthTab==='equipment'?s.equipment:s.items;const max=Math.max(0,Math.ceil(list.length/5)-1);this.growthPage=Math.min(this.growthPage,max);
        if(!list.length)label(this.root,'EmptyAssets','暂无资产。剧情角色不会自动获得。',-290,45,520,64,20,ST_DIM);
        for(let i=0;i<5;i++){const index=this.growthPage*5+i;const y=125-i*58;
            if(this.growthTab==='heroes'){const h=s.heroes[index];if(!h)continue;button(this.root,'HeroRow'+i,`${h.instanceId===this.heroId?'◆ ':''}${hname(h)} Lv.${h.level} · ${h.star}星 · ${h.instanceId.slice(0,8)}`,-290,y,560,50,()=>{if(this.busy)return;this.heroId=h.instanceId;this.growthDelta='';this.draw();});}
            else if(this.growthTab==='equipment'){const e=s.equipment[index];if(!e)continue;button(this.root,'EquipmentRow'+i,`${e.instanceId===this.equipmentId?'◆ ':''}${ename(e)} +${e.enhancementLevel} · ${e.equippedHeroId?'穿戴 '+(s.heroes.find(h=>h.instanceId===e.equippedHeroId)?.templateId??e.equippedHeroId.slice(0,8)):'未穿戴'} · ${e.instanceId.slice(0,8)}`,-290,y,560,50,()=>{if(this.busy)return;this.equipmentId=e.instanceId;this.draw();});}
            else {const a=s.items[index];if(a)label(this.root,'ItemRow'+i,`${assetName(a.itemId)} ×${a.quantity}`,-290,y,560,50,20);}}
        button(this.root,'PrevGrowthPage','上一页',-480,-183,160,42,()=>{if(this.busy)return;this.growthPage--;this.draw();},this.growthPage>0);
        label(this.root,'GrowthPage',`${this.growthPage+1}/${max+1}`,-290,-183,100,40,18);button(this.root,'NextGrowthPage','下一页',-100,-183,160,42,()=>{if(this.busy)return;this.growthPage++;this.draw();},this.growthPage<max);
        label(this.root,'ChosenHero',hero?`选中英雄：${hname(hero)} · Lv.${hero.level} · ${hero.star}星 · XP ${hero.experience}`:'请先选择英雄',320,137,610,56,20,ST_GOLD);
        const essence=s.items.find(a=>a.itemId===s.essence.id)?.quantity??0;const fragments=s.items.find(a=>a.itemId===s.fragments.id)?.quantity??0;const cost=hero?.templateId==='lorn'?s.fragments.costByCurrentStar[String(hero.star)]:undefined;
        button(this.root,'EssenceOne',`使用1个精露（${essence}）`,190,75,230,46,()=>this.growthAction({type:'useEssence',heroId:hero!.instanceId,count:1}),!locked&&!!hero&&hero.level<65&&essence>=1);
        button(this.root,'EssenceTen','使用10个精露',440,75,230,46,()=>this.growthAction({type:'useEssence',heroId:hero!.instanceId,count:10}),!locked&&!!hero&&hero.level<65&&essence>=10);
        button(this.root,'Ascend',cost?`升星 ${cost}枚（${fragments}）`:'升星规则未配置／已满',315,15,480,46,()=>this.growthAction({type:'ascend',heroId:hero!.instanceId}),!locked&&!!hero&&!!cost&&fragments>=cost);
        label(this.root,'ChosenEquipment',eq?`${ename(eq)} +${eq.enhancementLevel} · ${qualityName(eq.quality)} · ${eq.stats?'HP/攻/物防/法防 '+eq.stats.join('/'):'属性待验收'}`:'请在装备页选择实例',320,-44,620,56,18,ST_GOLD);
        const def=s.equipmentCatalog.find(x=>x.templateId===eq?.templateId),prof=s.heroCatalog.find(x=>x.templateId===hero?.templateId)?.professionId;
        button(this.root,'Equip','穿戴（同栏自动替换）',190,-105,230,46,()=>this.growthAction({type:'equip',heroId:hero!.instanceId,equipmentId:eq!.instanceId}),!locked&&!!hero&&!!eq?.usable&&!eq.equippedHeroId&&!!prof&&!!def?.professions.includes(prof));
        button(this.root,'Unequip','卸下选中装备',440,-105,230,46,()=>this.growthAction({type:'unequip',equipmentId:eq!.instanceId}),!locked&&!!eq?.usable&&!!eq.equippedHeroId);
        const build=this.growthBuild?.stateRevision===s.stateRevision&&this.growthBuild.playerId===s.playerId?this.growthBuild.ownedHeroes.find(h=>h.instanceId===hero?.instanceId):undefined;
        label(this.root,'HeroStats',build?`HP/攻/物防/法防 ${build.previewStats.join('/')} · 装备增量 ${build.previewStats.map((n,i)=>n-build.bareStats[i]).join('/')}`:'权威战斗属性暂不可用',320,-159,620,42,17,ST_GOLD);
        label(this.root,'EnhanceDisabled',`强化未开放：价格尚未批准${this.growthDelta?' · 本次属性变化 '+this.growthDelta:''}`,320,-200,620,38,17,ST_DIM);
        if(g.hasPending)label(this.root,'PendingNotice','存在未确认的养成请求，请恢复原请求后再操作。',365,-245,520,42,17,ST_GOLD);
    }
    private rewardDetail(){const rows=rewardRows(this.receipt);this.header('服务器非空奖励明细','仅显示已提交资产及英雄成长回执，不展示候选掉落概率。');const max=Math.max(0,Math.ceil(rows.length/7)-1);this.rewardPage=Math.min(max,this.rewardPage);rows.slice(this.rewardPage*7,this.rewardPage*7+7).forEach((r,i)=>label(this.root,'RewardLine'+i,r,0,166-i*49,1100,46,21));
        button(this.root,'PrevReward','上一页',-250,-215,180,48,()=>{this.rewardPage--;this.draw();},this.rewardPage>0);button(this.root,'NextReward','下一页',250,-215,180,48,()=>{this.rewardPage++;this.draw();},this.rewardPage<max);button(this.root,'BackReceipt','返回结算',0,-215,220,48,()=>{this.screen='receipt';this.draw();});}
    private async loadAccount(){const [s,d]=await Promise.all([this.client.status(),this.client.devices()]);this.statusLine=`邮箱：${s.emailBound?'已绑定':'未绑定'}　手机：${s.maskedPhone??'未绑定'}　注销：${s.closureRequested?'申请中':'无申请'}`;this.devices=d;this.closureRequested=s.closureRequested;}
    private account(){this.header('账号管理',this.statusLine);const contact=this.client.mode==='contact';
        button(this.root,'BindEmail','绑定邮箱',-220,160,340,50,()=>this.goBind('email'),contact);
        button(this.root,'BindPhone','绑定手机号',220,160,340,50,()=>this.goBind('phone'),contact);
        this.devices.filter(x=>!x.revoked).slice(0,4).forEach((d,i)=>{label(this.root,'Device'+i,`设备 ${d.deviceId.slice(0,8)}…`,-165,86-i*49,500,43,18);button(this.root,'Revoke'+i,'撤销设备',250,86-i*49,220,44,()=>this.run(async()=>{await this.client.revokeDevice(d.deviceId);await this.loadAccount();}),contact);});
        button(this.root,'Closure',this.closureRequested?'撤回注销申请':'提交注销申请（不立即删除）',-220,-160,420,52,()=>this.run(async()=>{await this.client.closure(this.closureRequested);await this.loadAccount();this.message='仅处理申请，未删除玩家资产。';}),contact);
        button(this.root,'LogoutAll','全部设备退出',230,-160,350,52,()=>this.run(async()=>{try{await this.client.signOut(true);}finally{this.battle=null;this.growth=null;this.fortress=null;this.gacha=null;this.teamDraft=[];this.wishDraft=[];this.confirmNewbie=false;this.cancelQueueId=0;this.pending=null;this.confirmForfeit=false;this.screen='login';}}),contact);
        button(this.root,'BackHome','返回大厅',0,-242,320,52,()=>{if(this.busy)return;this.screen='home';this.draw();});
    }
    private goBind(channel:ContactChannel){if(this.busy)return;this.bindChannel=channel;this.bindIdentifier='';this.pending=null;this.screen='bind';this.draw();}
    private bindScreen(){this.header('绑定联系方式',this.bindChannel==='email'?'绑定邮箱 · 需近期身份验证':'绑定手机号 · 需近期身份验证');
        const id=edit(this.root,'BindIdentifier',this.bindIdentifier,'新联系方式',-100,95,450);
        const code=edit(this.root,'BindCode','','6位验证码',-100,20,450,6);
        button(this.root,'SendBind','发送验证码',240,95,190,52,()=>this.run(async()=>{this.bindIdentifier=id.string.trim();const request:ContactRequest={channel:this.bindChannel,purpose:'bind',identifier:this.bindIdentifier};this.pending={request,challenge:await this.client.requestCode(request)};this.message='绑定验证码请求已受理。';}));
        button(this.root,'VerifyBind','确认绑定',240,20,190,52,()=>this.run(async()=>{const p=this.pending;if(!p||p.request.identifier!==id.string.trim())throw Error('PREVIEW_REQUEST_CODE_FIRST');await this.client.bind({...p.request,purpose:'bind',challengeId:p.challenge.challengeId,code:code.string.trim()});this.pending=null;await this.loadAccount();this.screen='account';this.message='绑定成功。';}),!!this.pending);
        button(this.root,'CancelBind','返回账号管理',0,-120,350,52,()=>{if(this.busy)return;this.pending=null;this.screen='account';this.draw();});
    }
}
