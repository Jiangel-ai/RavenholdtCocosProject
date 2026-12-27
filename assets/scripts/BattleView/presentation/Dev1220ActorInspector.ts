import {Node,UITransform,Sprite,SpriteFrame,ImageAsset,resources,Label,Color,Graphics} from 'cc';
import {CocosBattleCutout,CutoutRig,loadCutout,resolveGroundProfile} from './CocosBattleCutout';
import {actorArtGeometry} from './GothicBattleArt';
import {REVIEW_ACTORS} from './Dev1215ReviewData';
import {uiNode,panel,label,button,ST_GOLD,ST_DIM,ST_BG} from '../../Story/StoryViewUtils';

export const REVIEW_MOTIONS=[['idle','待机'],['move','移动'],['attack','普攻'],['attack_heavy','重击'],['cast','施法'],['hit','受击'],['hit_heavy','重受击'],['displaced','位移'],['guard','护卫'],['reaction','反应'],['heal','治疗'],['status','状态'],['death','死亡'],['spawn','登场'],['withdraw','退场'],['interact','交互']] as const;

type Retainable={addRef?():unknown;decRef?():unknown};
type Frame=SpriteFrame & Retainable;

/** Review-only, same renderer and source pixels as battle. Explicit lifetime owned by hub. */
export class Dev1220ActorInspector {
 private root:Node;private stage:Node|null=null;private dynamic:Node|null=null;private staticNode:Node|null=null;
 private renderer:CocosBattleCutout|null=null;private rig:CutoutRig|null=null;private parts:Frame[]=[];private owned:Retainable[]=[];
 private token=0;private alive=true;private loading=false;private elapsed=0;private idx=0;private motion=0;private progress=0;private playing=true;private loop=true;private facing=1;private grounding=false;private speed=.5;
 private caption:Label;private state:Label;private dynamicLabel:Label|null=null;private dynamicUnavailable:Node|null=null;private readonly scale=1.8;

 constructor(parent:Node,actorIndex:number,private readonly back:()=>void){
  const size=parent.getComponent(UITransform)?.contentSize;const w=1100,h=720;
  this.root=panel(parent,'DEV1220Inspector',0,0,w,h,ST_BG);this.root.setScale(Math.min(1,(size?.width||1280)/1100,(size?.height||720)/720),Math.min(1,(size?.width||1280)/1100,(size?.height||720)/720));
  this.caption=label(this.root,'ActorCaption','',0,310,860,40,25,ST_GOLD).getComponent(Label)!;
  this.state=label(this.root,'ActorStatus','',0,267,940,36,17,ST_DIM).getComponent(Label)!;
  button(this.root,'Back','返回菜单',-470,310,134,42,()=>this.back());
  button(this.root,'Previous','上一角色',-345,-305,124,40,()=>this.select((this.idx+27)%28));
  button(this.root,'Next','下一角色',-210,-305,124,40,()=>this.select((this.idx+1)%28));
  button(this.root,'PlayPause','播放 / 暂停',-74,-305,130,40,()=>{this.playing=!this.playing;this.refresh();});
  button(this.root,'StepBack','−10%',40,-305,82,40,()=>this.seek(this.progress-.1));
  button(this.root,'StepForward','+10%',128,-305,82,40,()=>this.seek(this.progress+.1));
  button(this.root,'Reset','归零',216,-305,82,40,()=>this.seek(0));
  button(this.root,'Mirror','镜像',304,-305,82,40,()=>{this.facing*=-1;this.applyFacing();this.refresh();});
  button(this.root,'Ground','贴地对照',408,-305,116,40,()=>{this.grounding=!this.grounding;if(this.rig)this.mountDynamic();this.refresh();});
  button(this.root,'Loop','循环切换',-140,-254,132,36,()=>{this.loop=!this.loop;this.refresh();});
  button(this.root,'Speed','速度切换',5,-254,132,36,()=>{this.speed=this.speed===.5?1:this.speed===1?2:.5;this.refresh();});
  button(this.root,'End','终点',150,-254,132,36,()=>this.seek(1));
  REVIEW_MOTIONS.forEach((m,i)=>button(this.root,'Motion_'+m[0],m[1],-462+(i%8)*132,-161-Math.floor(i/8)*45,124,39,()=>this.chooseMotion(i)));
  this.select(actorIndex);
 }

 private retain(asset:Retainable){
  if(asset.addRef&&asset.decRef){asset.addRef();this.owned.push(asset);}
 }

 private cleanup(){
  ++this.token;this.loading=false;this.renderer?.dispose();this.renderer=null;this.rig=null;this.parts=[];
  if(this.stage?.isValid){this.stage.active=false;this.stage.destroy();}
  this.stage=null;this.dynamic=null;this.staticNode=null;this.dynamicLabel=null;this.dynamicUnavailable=null;
  // Release in reverse acquisition order: generated SpriteFrames before their ImageAssets.
  for(let i=this.owned.length-1;i>=0;i--)this.owned[i].decRef?.();
  this.owned=[];
 }

 private image(parent:Node,name:string,x:number,y:number,w:number,h:number,f:Frame){
  const n=uiNode(parent,name,x,y,w,h),s=n.addComponent(Sprite) as Sprite & {trim?:boolean};
  s.sizeMode=Sprite.SizeMode.CUSTOM;s.trim=false;s.spriteFrame=f;return n;
 }

 private select(i:number){
  if(!this.alive)return;
  this.cleanup();this.idx=i;this.motion=0;this.progress=0;this.elapsed=0;this.playing=true;this.loading=true;
  const a=REVIEW_ACTORS[i],t=++this.token;
  this.caption.string=`${i+1}/28 · ${a.name} · ${a.id}`;
  this.state.string='加载中…';

  if(!a.images||a.images.length!==3){
   this.loading=false;this.state.string=`资源配置错误：${a.id} 应配置静态图、头像、立绘三张图片`;
   console.error('DEV1220_ACTOR_CONFIG_ERROR',a.id,'images.length',a.images?.length);return;
  }

  let rig:CutoutRig|null=null,parts:Frame[]=[];
  let cutoutDone=false,cutoutError='';
  let built=false;
  const images:Frame[]=new Array<Frame>(a.images.length);
  const imageSources:string[]=new Array<string>(a.images.length);
  const imageDone:boolean[]=new Array<boolean>(a.images.length).fill(false);

  // Keep the request token valid after static images finish: cutout loading may complete later.
  const current=()=>this.alive&&t===this.token;
  const fail=(s:string)=>{
   if(!current())return;
   this.cleanup();this.state.string='加载失败：'+s;
   console.error('DEV1220_ACTOR_ERROR',a.id,s);
  };
  const verify=(f:Frame|null|undefined,w:number,h:number)=>!!f&&f.originalSize?.width===w&&f.originalSize?.height===h;
  const sizeText=(w:number,h:number)=>`${w}×${h}`;

  const tryBuild=()=>{
   if(!current()||built||imageDone.some(v=>!v))return;
   built=true;
   try{
    this.rig=rig;this.parts=parts;this.loading=false;
    this.stage=uiNode(this.root,'ActorStage',0,0,1000,360);
    const geom=actorArtGeometry(128),y=-100;
    const g=uiNode(this.stage,'Ground',-100,y,720,2).addComponent(Graphics);
    g.strokeColor=new Color(169,170,178,255);g.lineWidth=1;g.moveTo(-360,0);g.lineTo(360,0);g.stroke();

    this.staticNode=this.image(this.stage,'Static',-310,y+(geom.y-geom.footY)*this.scale,geom.size*this.scale,geom.size*this.scale,images[0]);
    this.image(this.stage,'Portrait',350,65,185,277.5,images[2]);
    this.image(this.stage,'Avatar',220,105,70,70,images[1]);

    label(this.stage,'StaticLabel','静态图',-310,-125,200,25,16);
    this.dynamicLabel=label(this.stage,'DynamicLabel',rig?'原动作 / Cutout':'原动作 / Cutout（资源加载中）',0,-125,260,25,16).getComponent(Label)!;
    label(this.stage,'PortraitLabel','立绘及头像',350,-90,200,25,16);

    if(rig){
     try{this.mountDynamic();this.refresh();}
     catch(e){showCutoutUnavailable(`动作挂载失败：${String(e)}`);}
     console.log('DEV1220_ACTOR_READY',a.id,a.parts.length+4,'imageSources',imageSources);
    }else if(cutoutDone){
     showCutoutUnavailable(cutoutError||'未能加载动作骨架');
    }else{
     this.dynamicUnavailable=label(this.stage,'DynamicUnavailable','动作分件加载中…',0,5,440,90,16,ST_DIM);
     this.state.string='静态预览已加载 · 动作分件仍在加载…';
     console.log('DEV1220_ACTOR_STATIC_READY',a.id,'imageSources',imageSources);
    }
   }catch(e){
    this.cleanup();this.state.string='挂载失败：'+String(e);
    console.error('DEV1220_ACTOR_ERROR',a.id,e);
   }
  };

  // Prefer the imported SpriteFrame sub-asset. If it is absent or its metadata
  // dimensions are stale, load the source ImageAsset and build a runtime frame.
  const loadReviewImage=(path:string,w:number,h:number,onReady:(f:Frame,source:string)=>void)=>{
   try{
    resources.load(path+'/spriteFrame',SpriteFrame,(spriteErr,spriteFrame)=>{
     if(!current())return;
     const sf=spriteFrame as Frame|null;
     if(verify(sf,w,h)){
      this.retain(sf!);onReady(sf!,'SpriteFrame');return;
     }

     const spriteReason=spriteErr?String(spriteErr):(sf?`SpriteFrame尺寸 ${sizeText(sf.originalSize.width,sf.originalSize.height)} 不符`:'SpriteFrame 子资源不存在');
     resources.load(path,ImageAsset,(imageErr,imageAsset)=>{
      if(!current())return;
      if(imageErr||!imageAsset){
       fail(`图片 ${path}：SpriteFrame 加载失败（${spriteReason}）；ImageAsset 加载失败（${String(imageErr||'资源为空')}）`);
       return;
      }
      if(imageAsset.width!==w||imageAsset.height!==h){
       fail(`图片 ${path} 尺寸不符：期望 ${sizeText(w,h)}，实际 ${sizeText(imageAsset.width,imageAsset.height)}；SpriteFrame 原因：${spriteReason}`);
       return;
      }
      try{
       const generated=SpriteFrame.createWithImage(imageAsset) as Frame;
       if(!generated||!verify(generated,w,h)){
        fail(`图片 ${path}：ImageAsset 已加载，但动态创建 SpriteFrame 后尺寸校验失败`);
        return;
       }
       this.retain(imageAsset);this.retain(generated);
       onReady(generated,'ImageAsset fallback');
      }catch(e){
       fail(`图片 ${path}：动态创建 SpriteFrame 失败：${String(e)}`);
      }
     });
    });
   }catch(e){fail(`图片 ${path}：资源请求异常：${String(e)}`);}
  };

  const showCutoutUnavailable=(reason:string)=>{
   cutoutError=reason||'动作分件加载失败';
   if(this.dynamicLabel)this.dynamicLabel.string='原动作 / Cutout（资源待修复）';
   if(this.dynamicUnavailable?.isValid){this.dynamicUnavailable.active=false;this.dynamicUnavailable.destroy();}
   if(this.stage)this.dynamicUnavailable=label(this.stage,'DynamicUnavailable','动作分件暂不可用\n'+cutoutError,0,5,470,110,14,ST_DIM);
   this.state.string=`静态预览可用 · 动作资源未加载：${cutoutError}`;
   console.warn('DEV1220_CUTOUT_UNAVAILABLE',a.id,cutoutError);
  };

  const buildCutoutUnavailable=(reason:string)=>{
   if(!current()||cutoutDone)return;
   cutoutDone=true;cutoutError=reason||'动作分件加载失败';
   if(built)showCutoutUnavailable(cutoutError);
   else tryBuild();
  };

  try{
   loadCutout(a.model,REVIEW_MOTIONS.map(m=>m[0]),current,(r,f,why)=>{
    if(!current()||cutoutDone)return;
    if(!r||r.slots.length!==a.parts.length||!f||f.length!==a.parts.length||r.slots.some((s,k)=>s.name!==a.parts[k][0]||!verify(f[k] as Frame,a.parts[k][1],a.parts[k][2]))){
     buildCutoutUnavailable(why||'分件顺序、SpriteFrame 或尺寸不一致');return;
    }
    try{
     for(const frame of f)this.retain(frame as Frame);
     rig=r;parts=f as Frame[];cutoutDone=true;
     if(built){
      this.rig=rig;this.parts=parts;
      if(this.dynamicUnavailable?.isValid){this.dynamicUnavailable.active=false;this.dynamicUnavailable.destroy();this.dynamicUnavailable=null;}
      if(this.dynamicLabel)this.dynamicLabel.string='原动作 / Cutout';
      try{this.mountDynamic();this.refresh();console.log('DEV1220_CUTOUT_LATE_READY',a.id);}
      catch(e){showCutoutUnavailable(`动作挂载失败：${String(e)}`);}
     }else tryBuild();
    }catch(e){buildCutoutUnavailable(String(e));}
   });
  }catch(e){buildCutoutUnavailable(String(e));}

  for(let k=0;k<a.images.length;k++){
   if(!current())break;
   const [path,w,h]=a.images[k];
   loadReviewImage(path,w,h,(frame,source)=>{
    if(!current()||imageDone[k])return;
    images[k]=frame;imageSources[k]=source;imageDone[k]=true;tryBuild();
   });
  }
 }

 private mountDynamic(){
  if(!this.stage||!this.rig)return;
  this.renderer?.dispose();
  if(this.dynamic?.isValid){this.dynamic.active=false;this.dynamic.destroy();}
  this.dynamic=uiNode(this.stage,'Dynamic',0,-100,1,1);
  this.renderer=new CocosBattleCutout(this.dynamic,this.rig,this.parts,this.grounding);
  this.renderer.setAnimation(0,REVIEW_MOTIONS[this.motion][0],this.loop);
  this.applyFacing();this.renderer.seekReviewProgress(this.progress);
 }

 private applyFacing(){this.dynamic?.setScale(this.facing*this.scale,this.scale);this.staticNode?.setScale(this.facing,1);}

 private chooseMotion(i:number){
  if(!this.renderer)return;
  this.motion=i;this.progress=0;this.renderer.setAnimation(0,REVIEW_MOTIONS[i][0],this.loop);this.playing=true;this.refresh();
 }

 private seek(p:number){
  if(!this.renderer)return;
  this.playing=false;this.progress=Math.max(0,Math.min(1,p));this.renderer.seekReviewProgress(this.progress);this.refresh();
 }

 private refresh(){
  if(!this.rig||!this.renderer)return;
  const m=REVIEW_MOTIONS[this.motion];
  this.state.string=`${m[1]} / ${m[0]} · ${Math.round(this.progress*100)}% · ${this.playing?'播放':'暂停'} · ${this.speed}x · ${this.loop?'循环':'单次'} · ${this.facing===1?'右':'左'} · 贴地 ${this.rig.deathStyle==='recoil-dissolve'?'新动作无需贴地':this.grounding?(resolveGroundProfile(this.rig,true)?'候选':'不匹配'):'原版'}`;
 }

 tick(dt:number){
  if(!this.alive||!Number.isFinite(dt)||dt<0)return;
  if(this.loading){
   this.elapsed+=dt;
   if(this.elapsed>=20){this.cleanup();this.state.string='加载超时，请切换角色重试';}
   return;
  }
  if(!this.playing||!this.rig||!this.renderer)return;
  const animation=this.rig.animations[REVIEW_MOTIONS[this.motion][0]];
  if(!animation||!Number.isFinite(animation.duration)||animation.duration<=0){
   this.playing=false;this.state.string='动作数据异常：动画时长无效';return;
  }
  const p=this.progress+Math.min(.25,dt)*this.speed/animation.duration;
  this.progress=this.loop?p%1:Math.min(1,p);
  if(!this.loop&&p>=1)this.playing=false;
  this.renderer.seekReviewProgress(this.progress);this.refresh();
 }

 dispose(){
  if(!this.alive)return;
  this.alive=false;this.cleanup();this.root.active=false;this.root.destroy();
 }
}
