/** Local-test UI: PVE local execution, legacy online authority, server-only rewards. */
import {Node} from 'cc';
import {HeroBattlePreviewClient} from '../Battle/Online/HeroBattlePreviewClient';
import {HeroPveLocalSession} from '../Battle/Online/HeroPveLocalSession';
import type {BattleContentPackV11} from '../Battle/Engine/V11/Contracts';
import {HeroBattleSessionAdapter} from '../Battle/Online/HeroBattleSessionAdapter';
import {V11TacticalBattleView} from '../BattleView/V11TacticalBattleView';
import {button,label,panel,ST_BG,ST_GOLD} from '../Story/StoryViewUtils';
export class HeroBattlePreviewView {
 private adapter:HeroBattleSessionAdapter|HeroPveLocalSession|null=null;private content:Record<string,unknown>|null=null;private view:V11TacticalBattleView|null=null;private overlay:Node|null=null;
 private disposed=false;private busy=false;
 constructor(private parent:Node,private client:HeroBattlePreviewClient,private exit:()=>void){}
 async mount(){const s=this.client.session;if(s?.mode==='pve'&&s.status!=='active'){this.terminal();return;}
  let a:HeroBattleSessionAdapter|HeroPveLocalSession;
  if(s?.mode==='pve'){this.content=await this.client.content();a=new HeroPveLocalSession(s,this.content.pack as BattleContentPackV11,this.client.loadCheckpoint(),r=>this.client.saveCheckpoint(r));}else a=await HeroBattleSessionAdapter.open(this.client);if(this.disposed){a.dispose();return;}this.adapter=a;
  this.view=new V11TacticalBattleView(()=>this.menu(),()=>this.recover(),()=>this.recover());
  this.view.bind(a.getProjectedHost(),a,()=>a.getProjectedHost());this.view.setLoading(a instanceof HeroPveLocalSession?'自由编队 · 本地PVE':'自由编队 · 联网测试');this.tick(0);}
 private clear(){this.overlay?.destroy();this.overlay=null;this.view?.setStoryModalOpen(false);}
 private modal(title:string,body:string,actions:Array<[string,()=>void]>){this.clear();this.overlay=panel(this.parent,'HeroBattleModal',0,0,780,270,ST_BG);label(this.overlay,'Title',title,0,95,740,45,26,ST_GOLD);label(this.overlay,'Body',body,0,15,740,105,18);actions.forEach(([text,fn],i)=>button(this.overlay!,'Action'+i,text,(i-(actions.length-1)/2)*240,-90,220,50,()=>{if(!this.busy&&!this.disposed)fn();}));this.view?.setStoryModalOpen(true);}
 private run(fn:()=>Promise<void>){if(this.busy||this.disposed)return;this.busy=true;this.view?.setNetworkBlocked(true);void fn().catch(()=>{if(!this.disposed)this.failure();}).finally(()=>{this.busy=false;if(!this.disposed)this.view?.setNetworkBlocked(!!this.adapter?.needsRecovery);});}
 private rewardText(r:Record<string,unknown>){const xp=Array.isArray(r.heroXp)?r.heroXp:[];const a=r.asset as {changes?:Array<{templateId:string;delta:number}>}|null;return xp.map(x=>{const c=x.change;return '英雄 '+String(c?.heroId??'').slice(0,8)+'：Lv.'+String(c?.before?.level??'?')+' → '+String(c?.after?.level??'?')+'，经验 '+String(c?.before?.experience??'?')+' → '+String(c?.after?.experience??'?');}).concat((a?.changes??[]).map(x=>x.templateId+' × '+x.delta)).join('\n');}
 private terminal(){const s=this.client.session;const r=this.client.receipt;this.modal('战斗已结束',r?.sessionId===s?.sessionId?'审核通过，权威结果：'+r?.outcome+'\n'+this.rewardText(r!):'会话已终止，无继续操作。',[['返回大厅',()=>this.exit()]]);}
 private submit(){this.modal('等待审核','正在提交战斗记录，奖励尚未确认。',[]);this.run(async()=>{if(this.client.hasPending)await this.client.retry();else if(this.client.receipt?.sessionId!==this.client.session?.sessionId)await this.client.audit((this.adapter as HeroPveLocalSession).record(),this.content!);await this.client.resume();this.client.clearCheckpoint();if(!this.disposed)this.terminal();});}
 private failure(){if(this.adapter instanceof HeroPveLocalSession){this.modal('PVE战斗暂停','审核未确认，不能领取奖励或继续关卡。',[['重试审核',()=>this.submit()],['保存返回',()=>this.exit()],['放弃战斗',()=>this.run(async()=>{if(this.client.hasPending)await this.client.retry();await this.client.forfeit();this.client.clearCheckpoint();if(!this.disposed)this.exit();})]]);return;}this.modal('联网战斗暂停','请恢复原请求，不会切换到离线战斗。',[['恢复连接',()=>this.recover()],['保留返回',()=>this.exit()]]);}
 private recover(){if(this.adapter instanceof HeroPveLocalSession){this.failure();return;}this.run(async()=>{if(this.adapter instanceof HeroPveLocalSession){throw Error('PVE_LOCAL_RECOVERY_UNAVAILABLE');}await this.adapter!.recover();if(!this.disposed){this.clear();this.view?.clearOnlinePreview();}});}
 private menu(){if(this.busy||this.disposed||this.adapter?.commandInFlight||this.view?.hasPendingPresentation)return;if(this.adapter instanceof HeroPveLocalSession){this.modal('离开本地战斗','已完成行动自动保存，可稍后恢复。',[['继续',()=>this.clear()],['保存返回',()=>this.exit()],['确认放弃',()=>this.run(async()=>{await this.client.forfeit();this.client.clearCheckpoint();if(!this.disposed)this.exit();})]]);return;}this.modal('离开自由编队战斗','保留会话可稍后恢复；放弃不发奖励。',[['继续',()=>this.clear()],['保留返回',()=>this.exit()],['确认放弃',()=>this.run(async()=>{await this.client.forfeit();this.client.clearCheckpoint();if(!this.disposed)this.exit();})]]);}
 tick(dt:number){if(this.disposed)return;this.view?.tick(dt);if(this.busy||this.overlay||!this.adapter||this.adapter.commandInFlight||this.view?.hasPendingPresentation)return;if(this.adapter.needsRecovery){this.failure();return;}if(this.adapter instanceof HeroPveLocalSession){if(this.adapter.getReadModel().outcome)this.submit();return;}const s=this.client.session;if(s&&s.status!=='active')this.modal('战斗已结束',s.status==='finished'?'权威结果：'+s.battle.outcome+'；测试奖励由服务器结算。':'会话已终止，无继续操作。',[['返回大厅',()=>this.exit()]]);}
 destroy(){if(this.disposed)return;this.disposed=true;this.clear();this.view?.destroy();this.view=null;this.adapter?.dispose();this.adapter=null;}
}
