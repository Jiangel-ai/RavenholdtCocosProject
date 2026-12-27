/** One-background VN and modal battlefield dialogue share an interpreter, not input routing.
 * During battlefield dialogue, the Cocos BlockInputEvents layer + tactical view guard
 * reject ALL map, unit, UI, wheel and drag input. A battlefield tap means NEXT only.
 */
import {Node,Component,UITransform,Label,Mask} from 'cc';
import {StoryACGPlayer,ACGScene} from './StoryACGPlayer';
import {readPhysicalViewportRH} from '../Layout/CocosScreenLayoutRH';
import {dialogueRect,figureRect,isDimmed,StoryPosition} from './StoryLayout';
import * as ccNamespace from 'cc';
import {attachCharacterPresentation,loadPresentationRegistry} from '../Presentation/CocosCharacterPresentation';
import type {PresentationRequest} from '../Presentation/CharacterPresentation';
import {StoryDialogueFlow,StoryLine,StoryPhase} from './StoryModel';
import {button,label,panel,sprite,swallow,uiNode,ST_BG,ST_DIM,ST_GOLD,ST_INK} from './StoryViewUtils';

type AudioPort={clip:unknown;loop:boolean;play():void;stop():void;pause?():void;playing?:boolean};
export class StoryDialogueView {
 private root:Node;
 private readonly presentationRegistry=loadPresentationRegistry();
 private figures:Array<{dispose():void;tick(dt:number):void}>=[];
 private clearFigures():void{for(const figure of this.figures)figure.dispose();this.figures=[];}
 private width=1560;
 private background?:string;
 private stage:Node;
 private carryLayer:Node;
 private backgroundLayer:Node;
 private backgroundNode?:Node;
 private backgroundWidth=0;
 private lineLayer:Node|null=null;
 private controls:Node|null=null;
 private acg:StoryACGPlayer;
 private paused=false;
 private audioEpoch=new Map<Node,number>();
 private legacyPlaying=new Set<Node>();
 private legacyResume=new Set<Node>();
 private audioPaused=false;
 private legacyMusicSuppressed=false;
 private renderedLine:StoryLine|null=null;
 private flow:StoryDialogueFlow;
 private logOpen=false;
 private auto=false;
 private autoElapsed=0;
 private closed=false;
 private musicPath:string|null=null;
 private readonly sound:Node;
 private readonly music:Node;
 private readonly phase:StoryPhase;
 constructor(parent:Node,lines:ReadonlyArray<StoryLine>,phase:StoryPhase,private readonly done:()=>void,
     background?:string){
   this.background=background;this.width=this.readWidth();this.phase=phase;this.flow=new StoryDialogueFlow(lines);
   this.root=uiNode(parent,'StoryDialogueModal',0,0,this.width,720);
   // Blocking component is mandatory in Cocos; test shim has no such engine type.
   const blocker=(ccNamespace as unknown as {BlockInputEvents?:typeof Component}).BlockInputEvents;
   if(blocker)this.root.addComponent(blocker);
   this.root.on(Node.EventType.TOUCH_START,swallow);
   this.root.on(Node.EventType.TOUCH_MOVE,swallow);
   this.root.on(Node.EventType.TOUCH_END,swallow);
   this.root.on(Node.EventType.TOUCH_CANCEL,swallow);
   this.stage=uiNode(this.root,'StoryACGStage',0,0,this.width,720);
   this.stage.addComponent(Mask); // Creator default is a rectangular mask.
   this.backgroundLayer=uiNode(this.stage,'StoryBackgroundLayer',0,0,this.width,720);
   this.carryLayer=uiNode(this.stage,'StoryACGCarry',0,0,this.width,720);
   this.music=uiNode(this.root,'StoryMusic',0,0,0,0);
   this.sound=uiNode(this.root,'StorySfx',0,0,0,0);
   this.acg=new StoryACGPlayer(this.carryLayer,this.root,this.width);
   this.show();
 }
 get current():StoryLine|null{return this.flow.current;}
 get completed():boolean{return this.closed;}
 get historyCount():number{return this.flow.history.length;}
 private audio(node:Node,path:string,loop:boolean):void{
  const lib=ccNamespace as unknown as {AudioSource?:typeof Component;AudioClip?:new()=>object;resources?:{load:(path:string,cls:unknown,cb:(e:unknown,a:unknown)=>void)=>void}};
  if(!lib.AudioSource||!lib.AudioClip||!lib.resources)return;
  let source=node.getComponent(lib.AudioSource) as unknown as AudioPort|null;
  if(!source)source=node.addComponent(lib.AudioSource) as unknown as AudioPort;
  const out=source;const epoch=(this.audioEpoch.get(node)??0)+1;this.audioEpoch.set(node,epoch);
  lib.resources.load(path,lib.AudioClip, (err,asset)=>{
   if(!this.closed && node.isValid && this.audioEpoch.get(node)===epoch && !err && asset){out.stop();out.clip=asset;out.loop=loop;this.legacyPlaying.add(node);if(!this.audioPaused)out.play();else this.legacyResume.add(node);}
  });
 }
 private stopAudio(node:Node):void{
   this.audioEpoch.set(node,(this.audioEpoch.get(node)??0)+1);this.legacyPlaying.delete(node);this.legacyResume.delete(node);
   const cls=(ccNamespace as unknown as {AudioSource?:typeof Component}).AudioSource;
   if(cls&&node.isValid)(node.getComponent(cls) as unknown as AudioPort|null)?.stop();
 }
 private applyPause():void{
   const on=this.paused||this.logOpen;this.acg.pause(on);if(on===this.audioPaused)return;this.audioPaused=on;
   const cls=(ccNamespace as unknown as {AudioSource?:typeof Component}).AudioSource;
   if(cls){if(on){for(const n of this.legacyPlaying){const a=n.getComponent(cls) as unknown as AudioPort|null;if(a&&a.playing!==false){a.pause?.();this.legacyResume.add(n);}}}else{for(const n of this.legacyResume)(n.getComponent(cls) as unknown as AudioPort|null)?.play();this.legacyResume.clear();}}
 }
 private readWidth():number {const p=readPhysicalViewportRH();return 720*p.width/p.height;}
 tick(dt:number):void{
  if(this.closed)return;
  if(!this.root.isValid){this.closed=true;this.acg.dispose();this.stopAudio(this.music);this.stopAudio(this.sound);this.clearFigures();return;}
  const w=this.readWidth();if(Math.abs(w-this.width)>.5){this.width=w;this.root.getComponent(UITransform)?.setContentSize(w,720);this.stage.getComponent(UITransform)?.setContentSize(w,720);this.acg.resize(w);this.show();}
  if(this.logOpen||this.paused)return;
  for(const figure of this.figures)figure.tick(dt);
  this.acg.tick(dt);
  if(!this.auto)return;
  this.autoElapsed+=Math.min(Math.max(0,dt),.25);
  if(this.autoElapsed>=2.8&&!this.acg.waiting){this.autoElapsed=0;this.next();}
 }
 private next():void{
   if(this.logOpen||this.closed||this.paused)return;
   if(this.acg.completeText())return;
   this.acg.leave(true);this.flow.next();this.autoElapsed=0;
   if(this.flow.finished){this.finish();return;}
   this.show();
 }
 private finish():void{if(this.closed)return;this.destroy();this.done();}
 destroy():void{if(this.closed)return;this.closed=true;this.acg.dispose();this.stopAudio(this.music);this.stopAudio(this.sound);this.clearFigures();this.root.destroy();}
 private show():void{
   if(this.closed)return;
   this.acg.leave(false);this.clearFigures();
   if(this.lineLayer){this.lineLayer.active=false;this.lineLayer.destroy();}
   if(this.controls){this.controls.active=false;this.controls.destroy();}
   this.stage.setPosition(0,0);
   const line=this.flow.current;if(!line){this.finish();return;}
   const newLine=this.renderedLine!==line;this.renderedLine=line;
   if(newLine&&line.music!==undefined)this.musicPath=line.music??null;
   if(newLine){this.stopAudio(this.sound);if(line.sfx)this.audio(this.sound,line.sfx,false);}
   // Keep the background resource instance across ordinary lines; reset only its local transform.
   if(this.backgroundWidth!==this.width){
      this.backgroundWidth=this.width;this.backgroundLayer.getComponent(UITransform)?.setContentSize(this.width,720);
      for(const child of this.backgroundLayer.children.slice()){child.active=false;child.destroy();}
      this.backgroundNode=undefined;
      if(this.phase==='scene'||this.phase==='postBattle'){
        panel(this.backgroundLayer,'StoryBlackboard',0,0,this.width,720,ST_BG);
        if(this.background)this.backgroundNode=sprite(this.backgroundLayer,'StorySingleBackground',this.background,0,0,this.width,720,'cover');
      }
   }
   const backgroundNode=this.backgroundNode;
   if(backgroundNode){backgroundNode.setPosition(0,0);backgroundNode.setScale(1,1,1);}
   const layer=this.lineLayer=uiNode(this.stage,'StoryACGLine',0,0,this.width,720);
   const art=uiNode(layer,'StoryACGArt',0,0,this.width,720);
   const actors:ACGScene['actors']=new Map();
   const effects=uiNode(layer,'StoryACGEffects',0,0,this.width,720);
   this.controls=uiNode(this.root,'StoryControls',0,0,this.width,720);
   const catcher=uiNode(this.controls,'StoryNextCatch',0,0,this.width,720);
   catcher.on(Node.EventType.TOUCH_END,(e:any)=>{swallow(e);this.next();});
   // Battlefield text floats above battle at top, so it does not hide unit positions.
   const combat=this.phase==='inBattle';
   const boxRect=dialogueRect(this.width,combat);
   const renderFigure=(id:string,name:string,path:string,pos:StoryPosition,dim:boolean,legacy=false,request?:PresentationRequest)=>{
       const w=this.width;
       const initial=figureRect(w,combat,pos,330,400,legacy);
       let n:Node|null=null;
       let presentation:ReturnType<typeof attachCharacterPresentation>|undefined;
       // The async load resolves the actual fitted edges (not the 330x400 bounding box).
       let loaded:{width:number;height:number}|null=null;let base={x:initial.x,y:initial.y};
       const apply=()=>{if(n&&loaded){const r=figureRect(w,combat,pos,loaded.width,loaded.height,legacy);const p=(n as Node&{getPosition():{x:number;y:number}}).getPosition();n.setPosition(r.x+p.x-base.x,r.y+p.y-base.y);base={x:r.x,y:r.y};n.getComponent(UITransform)?.setContentSize(r.width,r.height);presentation?.resize(r.width,r.height);}};
       n=sprite(art,name,path,initial.x,initial.y,initial.width,initial.height,legacy&&!pos.anchor&&(!pos.sizeMode||pos.sizeMode==='scale')?'stretch':'contain',(width,height)=>{loaded={width,height};apply();});apply();
       if(request){presentation=attachCharacterPresentation(n,request,this.presentationRegistry);this.figures.push(presentation);apply();if(!loaded)presentation.resize(initial.width,initial.height);}
       const opacity=(ccNamespace as unknown as {UIOpacity?:typeof Component}).UIOpacity;
       if(dim&&opacity)(n.addComponent(opacity) as unknown as {opacity:number}).opacity=135;
       actors.set(id,{node:n,base:()=>base});
   };
   if(Array.isArray(line.cast)&&line.cast.length){
       for(const [index,actor] of line.cast.slice(0,3).entries()){
           if(actor?.portrait&&actor.position)renderFigure(actor.characterId,'StoryCastCharacter_'+index,actor.portrait,actor.position,isDimmed(line,actor.characterId),false,{characterId:actor.characterId,slot:'story',fallback:actor.portrait,expression:actor.expression,motion:actor.motion,speaking:line.speakerCharacterId===actor.characterId,dimmed:isDimmed(line,actor.characterId)});
       }
   }else{
       const img=line.portrait??line.image;
       if(img)renderFigure('@portrait','StoryCharacterOrImage',img,line.position??{x:combat?-.62:.63,y:combat?.53:-.12,scale:1},isDimmed(line),true,line.portrait?{slot:'story',fallback:line.portrait,motion:line.motion,dimmed:isDimmed(line)}:undefined);
   }
   const box=panel(layer,'StoryTextBackdrop',0,boxRect.y,boxRect.width,boxRect.height,new (ccNamespace.Color)(9,11,17,235));
   const nameW=Math.min(360,boxRect.width*.55);
   label(box,'SpeakerName',line.speaker??'',-boxRect.width/2+nameW/2+20,combat?37:63,nameW,48,24,ST_GOLD);
   const textNode=label(box,'DialogueText',line.text,0,combat?-7:-15,Math.max(1,boxRect.width-60),combat?94:112,combat?21:26,ST_INK);
   const flash=uiNode(layer,'StoryACGFlash',0,0,this.width,720);
   label(this.controls,'NextHint','▼ 点击继续',this.width/2-120,combat?187:-331,210,37,16,ST_DIM);
   const btnW=Math.min(132,(this.width-48)/4);
   button(this.controls,'StoryLog','日志',-this.width/2+btnW/2+12,325,btnW,43,()=>this.toggleLog());
   const autoBtn=button(this.controls,'StoryAuto',this.auto?'自动:开':'自动:关',this.width/2-btnW*2.5-28,325,btnW,43,()=>{this.auto=!this.auto;this.autoElapsed=0;const l=autoBtn.children[0]?.getComponent(Label);if(l)l.string=this.auto?'自动:开':'自动:关';});
   const pauseBtn=button(this.controls,'StoryPause',this.paused?'继续':'暂停',this.width/2-btnW*1.5-20,325,btnW,43,()=>{this.paused=!this.paused;this.applyPause();const l=pauseBtn.children[0]?.getComponent(Label);if(l)l.string=this.paused?'继续':'暂停';});
   button(this.controls,'StorySkip','跳过',this.width/2-btnW/2-12,325,btnW,43,()=>{this.flow.skip();this.finish();});
   this.acg.enter(line,{stage:this.stage,background:backgroundNode,art,effects,flash,dialogue:box,text:textNode,actors,width:this.width});
   const suppress=this.acg.musicOverride;
   if(suppress){if(!this.legacyMusicSuppressed)this.stopAudio(this.music);}
   else if(this.legacyMusicSuppressed||(newLine&&line.music!==undefined)){this.stopAudio(this.music);if(this.musicPath)this.audio(this.music,this.musicPath,true);}
   this.legacyMusicSuppressed=suppress;
   if(this.logOpen)this.renderLog();
 }
 private toggleLog():void{
   this.logOpen=!this.logOpen;this.autoElapsed=0;this.applyPause();
   if(this.logOpen)this.renderLog();else for(const n of this.controls?.children.slice()??[])if(['StoryDialogueHistory','StoryLogClose'].includes(n.name)){n.active=false;n.destroy();}
 }
 private renderLog():void{
   const logW=Math.min(1310,this.width-24);
   const log=panel(this.controls!,'StoryDialogueHistory',0,-10,logW,520,new (ccNamespace.Color)(12,15,20,250));
   const visible=[...this.flow.history,...(this.flow.current?[this.flow.current]:[])];
   const lines=visible.slice(-7);
   label(log,'HistoryHeading','本场景对话历史（仅显示已播放内容）',0,218,logW-30,40,23,ST_GOLD);
   lines.forEach((row,i)=>label(log,'History_'+i,`${row.speaker??'旁白'}：${row.text}`,
        0,156-i*57,logW-30,52,21,ST_INK));
   button(this.controls!,'StoryLogClose','关闭日志',Math.min(575,this.width/2-100),-300,165,45,()=>this.toggleLog());
 }
}
