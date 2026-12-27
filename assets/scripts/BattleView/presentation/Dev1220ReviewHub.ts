import {_decorator,Component,Node,UITransform,Label,find} from 'cc';
import {TacticalPlaytestControllerV11} from '../../Battle/Engine/V11/TacticalPlaytestController';
import {V11TacticalBattleView} from '../V11TacticalBattleView';
import {StoryDialogueView} from '../../Story/StoryDialogueView';
import {uiNode,panel,label,button,ST_BG,ST_GOLD,ST_DIM} from '../../Story/StoryViewUtils';
import {DEV1217_STORY_SCENES,createDev1220ReviewPack} from './Dev1217LabData';
import {REVIEW_ACTORS} from './Dev1215ReviewData';
import {Dev1220ActorInspector} from './Dev1220ActorInspector';
import {DEV1220_GROUNDING_PREVIEW} from './Dev1220ReviewOptions';
const {ccclass}=_decorator;
const BATTLES=['伊莱 / 玛蕾娜 · 赫克托 / 马洛','埃德蒙 / 拾荒者 · 阿德里克 / 重装护卫','裂隙勘探员 / 重装步兵 · 普通守卫 / 弩手','庇护骑士 / 审查官 · 巡行医师 / 贵族剑士','封印术士 / 重斧猎人 · 契约执行者 / 荒野猎手','烈焰技师 / 生命医师 · 记忆学者 / 骸生守卫','深渊研究者 / 伊莱 · 深渊异化者 / 赫克托'];
/** Only staged into a disposable review project. No production entry, network or save. */
@ccclass('Dev1220ReviewHub')
export class Dev1220ReviewHub extends Component {
 private alive=true;private token=0;private mode='';private chrome:Node|null=null;private content:Node|null=null;private status:Label|null=null;
 private actor:Dev1220ActorInspector|null=null;private story:StoryDialogueView|null=null;private battle:V11TacticalBattleView|null=null;
 private deployment=false;private staticOnly=false;private pack:unknown=null;private loadElapsed=0;
 start(){if(find('Canvas')!==this.node){console.error('DEV1220: attach only to the scene Canvas');return;}this.home();}
 private remove(n:Node|null){if(n?.isValid){n.active=false;n.destroy();}}
 private clear(){++this.token;this.actor?.dispose();this.actor=null;this.story?.destroy();this.story=null;this.battle?.destroy();this.battle=null;this.remove(this.chrome);this.remove(this.content);this.chrome=null;this.content=null;this.status=null;this.pack=null;}
 private viewport(){const s=this.node.getComponent(UITransform)?.contentSize;return {w:s?.width||1280,h:s?.height||720};}
 private page(name:string){const {w,h}=this.viewport();const n=this.content=panel(this.node,name,0,0,1120,720,ST_BG);const k=Math.min(1,w/1120,h/720);n.setScale(k,k);return n;}
 private home(){if(!this.alive)return;this.clear();this.mode='home';const n=this.page('DEV1220Home');label(n,'Title','RAVENHOLDT  /  最终人工验收',0,310,1040,50,30,ST_GOLD);label(n,'Subtitle','DEV1220 · 仅本地表现验收 · '+(DEV1220_GROUNDING_PREVIEW?'战场贴地候选':'战场原版')+' · 禁止发布',0,260,1040,38,18,ST_DIM);
  label(n,'BattleTitle','战场演练  /  7组',-260,208,510,40,22,ST_GOLD);BATTLES.forEach((s,i)=>button(n,'Battle_'+(i+1),`${i+1}  ${s}`,-260,158-i*53,520,45,()=>this.loadBattle(i+1)));
  label(n,'StoryTitle','剧情展示  /  3组',270,208,490,40,22,ST_GOLD);DEV1217_STORY_SCENES.forEach((s,i)=>button(n,'Story_'+(i+1),s.title,270,158-i*53,490,45,()=>this.openStory(i)));
  button(n,'Actors','角色与动作检视  /  28 × 16',270,-30,490,53,()=>this.actorMenu());
  button(n,'Deployment','布阵：'+(this.deployment?'先布阵':'直接开战'),270,-100,490,44,()=>{this.deployment=!this.deployment;this.home();});
  button(n,'Static','战场初始表现：'+(this.staticOnly?'静态':'动态'),270,-153,490,44,()=>{this.staticOnly=!this.staticOnly;this.home();});
  label(n,'Help','角色数值为其他 Agent 的独立职责。本页只验收资源、动作、UI。',0,-310,1040,48,17,ST_DIM);
 }
 private actorMenu(){if(!this.alive)return;this.clear();this.mode='actors';const n=this.page('DEV1220Actors');label(n,'Title','角色资源检视 · 选择角色',0,304,1000,52,28,ST_GOLD);button(n,'Back','返回',-470,304,120,42,()=>this.home());REVIEW_ACTORS.forEach((a,i)=>button(n,'Actor_'+a.id,`${i+1}  ${a.name}`,-402+(i%4)*268,225-Math.floor(i/4)*76,250,62,()=>this.openActor(i)));}
 private openActor(i:number){if(!this.alive)return;this.clear();this.mode='actor';this.actor=new Dev1220ActorInspector(this.node,i,()=>this.actorMenu());}
 private toolbar(title:string,withBattle=false){const {w,h}=this.viewport();const n=this.chrome=panel(this.node,'DEV1220Toolbar',0,h/2-24,w,48,ST_BG);button(n,'Exit','返回菜单',-w/2+75,0,138,40,()=>this.home());this.status=label(n,'Mode',title,withBattle? -30:0,0,Math.max(100,w-(withBattle?620:310)),44,16,ST_GOLD).getComponent(Label)!;return n;}
 private openStory(i:number){if(!this.alive||!DEV1217_STORY_SCENES[i])return;this.clear();this.mode='story';const t=this.token;try{this.story=new StoryDialogueView(this.node,DEV1217_STORY_SCENES[i].lines,'scene',()=>{if(this.alive&&t===this.token){this.story=null;this.home();}}); // Keep original story controls unobstructed; use built-in skip/completion to return.
  console.log('DEV1220_STORY',i+1);
 }catch(e){this.error('剧情加载失败 '+String(e));}}
 private error(message:string){if(!this.alive)return;this.clear();this.mode='error';const n=this.page('DEV1220Error');label(n,'Error',message,0,60,970,150,24);button(n,'Back','返回菜单',0,-90,260,54,()=>this.home());console.error('DEV1220_ERROR',message);}
 private loadBattle(i:number){if(!this.alive)return;this.clear();try{this.pack=createDev1220ReviewPack();this.beginBattle(i);}catch(e){this.error('演练战斗包读取失败 '+String(e));}}
 private beginBattle(i:number){if(!this.alive||!this.pack)return;this.battle?.destroy();this.battle=null;this.remove(this.chrome);this.chrome=null;this.mode='battle';try{const id='review.dev1216.batch'+String(i).padStart(2,'0'),host=new TacticalPlaytestControllerV11(this.pack,id,'blue');if(!this.deployment)host.startBattle();const blocked=()=>console.warn('DEV1220 save/load disabled');this.battle=new V11TacticalBattleView(()=>this.beginBattle(i),blocked,blocked,{left:0,right:0,top:50,bottom:0});this.battle.bind(host);if(this.staticOnly&&!this.battle.setRegisteredActorAnimationEnabled(false))console.warn('DEV1220 初始静态模式未成功，请重试');const n=this.toolbar(`战斗 ${i} · ${DEV1220_GROUNDING_PREVIEW?'贴地候选':'原版'}`,true);const {w}=this.viewport();button(n,'StaticNow','静态',w/2-240,0,94,40,()=>this.toggle(false));button(n,'DynamicNow','动态',w/2-140,0,94,40,()=>this.toggle(true));button(n,'Diagnostics','诊断',w/2-48,0,86,40,()=>{console.log('DEV1220_BATTLE_DIAGNOSTICS',JSON.stringify(this.battle?.battleAnimationDiagnostics()??[]));if(this.status)this.status.string='挂载诊断已输出控制台';});console.log('DEV1220_BATTLE',id);
 }catch(e){this.error('战斗启动失败 '+String(e));}}
 private toggle(enabled:boolean){if(!this.battle)return;const ok=this.battle.setRegisteredActorAnimationEnabled(enabled);if(this.status)this.status.string=ok?(enabled?'动态模式：加载中 / 可查诊断':'静态模式'):'演出中，请等待本次行动结束再切换';}
 update(dt:number){if(!this.alive||!Number.isFinite(dt)||dt<0)return;if(this.mode==='loading'){this.loadElapsed+=dt;if(this.loadElapsed>=20)this.error('加载超时，请返回重试');return;}this.actor?.tick(dt);this.story?.tick(dt);this.battle?.tick(dt);}
 onDestroy(){this.alive=false;this.clear();}
}
