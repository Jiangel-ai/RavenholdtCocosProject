/** Stage 7: phase-local Cocos renderer. All timing uses the dialogue tick, never battle time. */
import {Node,Component,Color,Graphics,Label,Sprite,SpriteFrame,UIOpacity,UITransform,resources} from 'cc';
import * as cc from 'cc';
import {StoryACG as generated} from './StoryACGContract.generated';
import {StoryACGEffect as Clip,StoryLine} from './StoryModel';
import {uiNode,panel,sprite} from './StoryViewUtils';
type Carry=Record<string,{clip:Clip;volume:number}>;
type Plan={letters:string[];times:number[];end:number};
const contract=generated as unknown as {validate(l:StoryLine,i:(s:string)=>boolean,a:(s:string)=>boolean,p:Carry):unknown[];carryStart(l:StoryLine,p:Carry):Carry;carryEnd(l:StoryLine,p:Carry):Carry;typingPlan(l:StoryLine):Plan|null;waitMs(l:StoryLine,skip?:boolean):number;imageKeys(c:Clip):string[];channels(l:StoryLine|null,c:Clip):string[];chars(s:string):string[]};
const key=(s:string)=>typeof s==='string'&&s.length>0&&s.length<=220&&/^[a-zA-Z0-9_\-\u4e00-\u9fff./]+$/.test(s)&&!s.split('/').some(v=>!v||v==='.'||v==='..');
const clamp=(n:number)=>Math.max(0,Math.min(1,n));
const ease=(p:number)=>p*p*(3-2*p);
const mix=(a:number,b:number,p:number)=>a+(b-a)*p;
const pos=(n:Node)=>(n as unknown as {getPosition():{x:number;y:number}}).getPosition();
const scale=(n:Node)=>(n as unknown as {getScale():{x:number;y:number}}).getScale();
const opacity=(n:Node)=>n.getComponent(UIOpacity)??n.addComponent(UIOpacity);
const setOpacity=(n:Node,v:number)=>{opacity(n).opacity=Math.round(255*clamp(v));};
const kill=(n:Node)=>{if(n.isValid){n.active=false;n.destroy();}};
const size=(n:Node)=>n.getComponent(UITransform)!.contentSize;
const tint=(n:Node,color:Color)=>{const s=n.getComponent(Sprite) as (Sprite&{color:Color})|null;if(s)s.color=color;};
const gray=(n:Node,on:boolean)=>{const s=n.getComponent(Sprite) as (Sprite&{grayscale:boolean})|null;if(s)s.grayscale=on;};
const rgba=(s:string,a=255)=>new Color(parseInt(s.slice(1,3),16),parseInt(s.slice(3,5),16),parseInt(s.slice(5,7),16),a);
const safeText=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
interface AudioPort {clip:unknown;loop:boolean;volume:number;play():void;stop():void;pause():void;playing?:boolean;}
const audioLib=cc as unknown as {AudioSource?:new()=>Component;AudioClip?:new()=>object;RichText?:new()=>Component};
/** One source per channel; async callbacks cannot resurrect a released source. */
class Sound {
 readonly node:Node; private source?:AudioPort;private ready=false;private paused=false;private live=true;private started=false;private resumeOnUnpause=false;volume:number;
 constructor(parent:Node,readonly path:string,loop:boolean,volume:number,paused:boolean){this.volume=volume;this.paused=paused;this.node=uiNode(parent,'ACGAudio_'+(loop?'Loop':'Sfx'),0,0,0,0);
  if(!audioLib.AudioSource||!audioLib.AudioClip)return;
  this.source=this.node.addComponent(audioLib.AudioSource) as unknown as AudioPort;const s=this.source;s.loop=loop;s.volume=volume;
  try{resources.load(path,audioLib.AudioClip,(err,asset)=>{if(!this.live||!this.node.isValid||err||!asset)return;s.clip=asset;this.ready=true;s.volume=this.volume;if(!this.paused){s.play();this.started=true;}else this.resumeOnUnpause=true;});}catch{/* missing resource: silent fallback */}
 }
 setVolume(v:number){this.volume=clamp(v);if(this.source)this.source.volume=this.volume;}
 pause(on:boolean){if(this.paused===on)return;this.paused=on;if(!this.ready||!this.source)return;if(on){this.resumeOnUnpause=this.started&&this.source.playing!==false;if(this.resumeOnUnpause)this.source.pause();}else if(this.resumeOnUnpause){this.source.play();this.started=true;this.resumeOnUnpause=false;}}
 dispose(){this.live=false;if(this.node.isValid)this.source?.stop();kill(this.node);}
}
interface Actor {node:Node; base:()=>{x:number;y:number};}
export interface ACGScene {stage:Node; background?:Node; art:Node; effects:Node; flash:Node; dialogue:Node; text:Node; actors:Map<string,Actor>; width:number;}
type Animation={update:(p:number,t:number)=>void;start:number;duration:number;finish?:()=>void};
type Atmosphere={node:Node;tick:(dt:number)=>void;resize:(w:number)=>void;dispose:()=>void};
/** Bounded procedural atmosphere: 30Hz Graphics updates, no per-particle nodes. */
function atmosphere(parent:Node,c:Clip,width:number,persistent:boolean):Atmosphere{
 const n=uiNode(parent,'ACG_'+c.kind,0,0,width,720),g=n.addComponent(Graphics),k=c.strength/100;let w=width,t=0,last=-1;
 const count=Math.round(({D01:80,D02:55,D03:45,D04:9,D05:30,D06:35,D08:70,D10:45} as Record<string,number>)[c.kind]*k)||0;
 let seed=2026+Number(c.kind.slice(1));const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const ps=Array.from({length:count},()=>({x:rand(),y:rand(),r:rand(),phase:rand()*6.283,speed:.5+rand()}));
 const wrap=(x:number,m:number)=>((x%m)+m)%m;
 const draw=()=>{g.clear();if(!k)return;const sec=t/1000,alpha=k*Math.min(1,t/120,persistent?1:Math.max(0,(c.durationMs-t)/180));
  if(c.kind==='D11'){const color=({day:'#ffe7b1',dusk:'#8e4d4b',night:'#142b66',dawn:'#f5a978'} as Record<string,string>)[c.tone??'night'];g.fillColor=rgba(color,Math.round((c.tone==='day'?40:125)*k*clamp(t/c.durationMs)));g.rect(-w/2,-360,w,720);g.fill();return;}
  if(c.kind==='D09'){const a=k*(.65+.22*Math.sin(t/Math.max(500,c.durationMs)*6.283))*(persistent?1:Math.min(1,t/120,Math.max(0,(c.durationMs-t)/180)));for(let i=8;i>0;i--){g.fillColor=rgba('#ffae58',Math.round(a*12));g.circle(-w*.35,0,i*w*.035);g.fill();}return;}
  for(const p of ps){let x=p.x*w,y=p.y*720;const wave=Math.sin(sec*1.8+p.phase);let color='#ffffff',r=1+p.r*3,dx=0,dy=0;
   switch(c.kind){case'D01':x=wrap(x-sec*160*p.speed,w);y=wrap(y-sec*620*p.speed,720);color='#a9c8df';dx=-9;dy=-30-20*p.r;break;
    case'D02':x=wrap(x+wave*22,w);y=wrap(y-sec*40*p.speed,720);color='#e8f2ff';break;
    case'D03':x=wrap(x+wave*18,w);y=wrap(y+sec*65*p.speed,720);color=p.r>.5?'#ffbf63':'#ef6b32';break;
    case'D04':x=wrap(x+sec*22*p.speed,w);y=720*(.1+p.r*.55);color='#b8c8d3';r=70+p.r*100;break;
    case'D05':x=wrap(x+sec*30*p.speed+wave*25,w);y=wrap(y-sec*55*p.speed,720);color=p.r>.5?'#c38a46':'#94613a';r=3+p.r*4;break;
    case'D06':x=wrap(x+wave*12,w);y=wrap(y+sec*35*p.speed,720);color='#ffe5a4';break;
    case'D08':x=wrap(x+sec*230*p.speed,w);y=wrap(y+wave*9,720);color='#d9b986';dx=10+p.r*15;dy=2;break;
    case'D10':x=wrap(x+wave*38,w);y=wrap(y+sec*45*p.speed,720);color=p.r>.5?'#ab7ed5':'#62518c';break;}
   x-=w/2;y-=360;
   if(dx||dy){g.strokeColor=rgba(color,Math.round(alpha*170));g.lineWidth=1+p.r;g.moveTo(x,y);g.lineTo(x+dx,y+dy);g.stroke();}
   else if(c.kind==='D04'){for(let i=4;i>0;i--){g.fillColor=rgba(color,Math.round(alpha*8));g.circle(x,y,r*i/4);g.fill();}}
   else if(c.kind==='D05'){g.fillColor=rgba(color,Math.round(alpha*230));g.rect(x,y,r*1.5,r*.65);g.fill();}
   else{g.fillColor=rgba(color,Math.round(alpha*220));g.circle(x,y,r);g.fill();}
  }
 };
 draw();return {node:n,tick(dt){t+=dt;if(t-last>=33||last<0){last=t;draw();}},resize(v){w=v;n.getComponent(UITransform)?.setContentSize(w,720);draw();},dispose(){kill(n);}};
}
export class StoryACGPlayer {
 private carry:Carry={};private activeCarry:Carry={};private carryFx=new Map<string,{signature:string;fx:Atmosphere}>();private carryAudio=new Map<string,Sound>();
 private lineAudio=new Map<string,Sound>();private localFx:Atmosphere[]=[];private animations:Animation[]=[];private overlays=new Map<string,Node>();private frames=new Map<string,SpriteFrame>();private pending=0;private loadElapsed=0;private epoch=0;private elapsed=0;private line?:StoryLine;private scene?:ACGScene;private clips:Clip[]=[];private index=0;private paused=false;private plan:Plan|null=null;private typingSkipped=false;private visibleText='';private richCache='';private rich?:Node;private textStyles=new Map<string,{c:Clip;p:number}>();private lineNodes:Node[]=[];private restore:Array<()=>void>=[];private currentValid=false;private width:number;
 constructor(private readonly persistent:Node,private readonly audioRoot:Node,width:number){this.width=width;}
 get musicOverride(){return !!this.activeCarry.E10||this.clips.some(c=>c.kind==='E10'&&!c.scope);}
 get waiting(){return this.currentValid&&(this.pending>0&&this.loadElapsed<1500||!!this.line&&this.elapsed<contract.waitMs(this.line,this.typingSkipped));}
 get typing(){return !!this.plan&&!this.typingSkipped&&this.elapsed<this.plan.end;}
 completeText(){if(!this.typing)return false;this.typingSkipped=true;this.updateText();return true;}
 pause(on:boolean){this.paused=on;for(const s of [...this.carryAudio.values(),...this.lineAudio.values()])s.pause(on);}
 private clearLine(){this.epoch++;this.pending=0;for(const s of this.lineAudio.values())s.dispose();this.lineAudio.clear();for(const f of this.localFx)f.dispose();this.localFx=[];for(const n of this.lineNodes)kill(n);this.lineNodes=[];for(const f of this.restore.reverse())f();this.restore=[];this.overlays.clear();this.animations=[];this.frames.clear();this.textStyles.clear();this.rich=undefined;this.richCache='';this.clips=[];this.line=undefined;this.plan=null;this.scene=undefined;this.currentValid=false;}
 private clearCarry(){for(const x of this.carryFx.values())x.fx.dispose();this.carryFx.clear();for(const s of this.carryAudio.values())s.dispose();this.carryAudio.clear();this.activeCarry={};}
 /** Called before old visual nodes are removed. A resize restarts only the line, not carry. */
 leave(advance:boolean){if(advance&&this.line&&this.currentValid)this.carry=contract.carryEnd(this.line,this.carry);this.clearLine();}
 dispose(){this.clearLine();this.clearCarry();this.carry={};}
 resize(w:number){this.width=w;for(const e of this.carryFx.values())e.fx.resize(w);}
 private syncCarry(wanted:Carry,line:StoryLine){this.activeCarry=wanted;
  for(const [id,e] of this.carryFx){const c=wanted[id]?.clip;const sig=c&&JSON.stringify([c.kind,c.strength,c.tone,c.durationMs]);if(sig!==e.signature){e.fx.dispose();this.carryFx.delete(id);}}
  for(const [id,s] of this.carryAudio)if(wanted[id]?.clip.audio!==s.path){s.dispose();this.carryAudio.delete(id);}
  for(const [id,{clip:c,volume}] of Object.entries(wanted)){
   if(id[0]==='D'){if(!this.carryFx.has(id))this.carryFx.set(id,{signature:JSON.stringify([c.kind,c.strength,c.tone,c.durationMs]),fx:atmosphere(this.persistent,c,this.width,true)});}
   else{let s=this.carryAudio.get(id);if(!s&&c.audio){const fadeIn=id==='E10'&&line.acgEffects?.includes(c)&&line.acgEffects.some(f=>f.kind==='E12'&&f.mode==='in'&&f.startMs===0);s=new Sound(this.audioRoot,c.audio,true,fadeIn?0:volume,this.paused);this.carryAudio.set(id,s);}else s?.setVolume(volume);}
  }
 }
 enter(line:StoryLine,scene:ACGScene){this.clearLine();this.line=line;this.scene=scene;this.elapsed=0;this.loadElapsed=0;this.index=0;this.typingSkipped=false;this.visibleText=line.text;
  if(contract.validate(line,key,key,this.carry).length){this.clearCarry();return;}
  this.currentValid=true;this.syncCarry(contract.carryStart(line,this.carry),line);
  this.clips=(line.acgEffects??[]).filter(c=>!c.scope).slice().sort((a,b)=>a.startMs-b.startMs||(a.kind==='E10'?-1:b.kind==='E10'?1:0));this.plan=contract.typingPlan(line);
  const epoch=this.epoch,keys=new Set(this.clips.flatMap(c=>contract.imageKeys(c)));this.pending=keys.size;
  for(const path of keys){const finish=(frame:SpriteFrame|null)=>{if(epoch!==this.epoch)return;if(frame)this.frames.set(path,frame);this.pending--;};try{resources.load(path+'/spriteFrame',SpriteFrame,(err,frame)=>{if(epoch!==this.epoch)return;if(!err&&frame)finish(frame);else resources.load(path,SpriteFrame,(e,f)=>finish(e?null:f));});}catch{finish(null);}}
  // Delayed entry starts hidden, but other effects keep their original static base.
  const seen=new Set<string>();for(const c of this.clips){if(c.kind[0]!=='A')continue;if(!seen.has(c.target)&&c.startMs>0&&['A01','A02'].includes(c.kind)&&c.mode==='in'){const a=scene.actors.get(c.target);if(a){const o=opacity(a.node).opacity;setOpacity(a.node,o/255*(1-c.strength/100));this.restore.push(()=>{if(a.node.isValid)opacity(a.node).opacity=o;});this.entryOpacity.set(c,o/255);}}for(const id of c.kind==='A04'?[...scene.actors.keys()]:c.kind==='A14'?[c.target,c.otherTarget!]:[c.target])seen.add(id);}
  this.updateText();this.tick(0);
 }
 private entryOpacity=new WeakMap<Clip,number>();
 tick(dt:number){if(this.paused)return;const ms=Math.max(0,Math.min(.25,dt))*1000;for(const e of this.carryFx.values())e.fx.tick(ms);if(!this.scene||!this.currentValid)return;
  if(this.pending>0&&this.loadElapsed<1500){this.loadElapsed+=ms;if(this.loadElapsed<1500)return;}
  this.elapsed+=ms;
  while(this.index<this.clips.length&&this.clips[this.index].startMs<=this.elapsed){const c=this.clips[this.index++];this.run(c);}
  for(const a of this.animations.slice()){const p=clamp((this.elapsed-a.start)/a.duration);a.update(ease(p),p);if(p>=1){a.finish?.();const i=this.animations.indexOf(a);if(i>=0)this.animations.splice(i,1);}}
  for(const f of this.localFx)f.tick(ms);this.updateText();
 }
 private animate(c:Clip,update:Animation['update'],finish?:()=>void){const a={start:c.startMs,duration:c.durationMs,update,finish};this.animations.push(a);update(0,0);}
 private own(n:Node){this.lineNodes.push(n);return n;}
 private overlay(c:Clip,color:Color){const s=this.scene!,ch=contract.channels(null,c)[0];const old=this.overlays.get(ch);if(old)kill(old);const n=this.own(panel(ch==='screen:flash'?s.flash:s.effects,'ACG_'+c.kind,0,0,s.width,720,color));this.overlays.set(ch,n);return n;}
 private picture(parent:Node,name:string,frame:SpriteFrame,x:number,y:number,w:number,h:number,fit:'contain'|'cover'|'stretch'='stretch'){const n=this.own(uiNode(parent,name,x,y,w,h));const sp=n.addComponent(Sprite);sp.sizeMode=Sprite.SizeMode.CUSTOM;sp.spriteFrame=frame;(sp as Sprite&{trim:boolean}).trim=false;const z=frame.originalSize;if(fit!=='stretch'&&z?.width&&z.height){const r=(fit==='cover'?Math.max:Math.min)(w/z.width,h/z.height);n.getComponent(UITransform)?.setContentSize(z.width*r,z.height*r);}return n;}
 private run(c:Clip){const s=this.scene!,k=c.strength/100;if(c.kind[0]==='A'){this.actor(c);return;}if(c.kind[0]==='B'){this.emotion(c);return;}if(c.kind[0]==='D'&&c.kind!=='D07'){const f=atmosphere(s.effects,c,s.width,false);this.localFx.push(f);if(c.kind!=='D11')this.animate(c,()=>{},()=>{f.dispose();this.localFx=this.localFx.filter(x=>x!==f);});return;}
  if(c.kind[0]==='E'){this.textAudio(c);return;}if(!k)return;
  switch(c.kind){
   case'C01':case'C02':case'C08':case'D07':{const n=this.overlay(c,c.kind==='C01'?new Color(0,0,0):c.kind==='C08'?rgba('#b3212d'):c.kind==='D07'?rgba('#dce9ff'):new Color(255,255,255));const hold=c.kind==='C01'&&c.mode==='out';this.animate(c,(_p,t)=>{if(n.isValid)setOpacity(n,k*(c.kind==='C01'?(hold?t:1-t):Math.max(0,1-Math.abs(t-.16)/(t<.16?.16:.84))*(c.kind==='D07'?.65:1)));},()=>{if(!hold)kill(n);});break;}
   case'C03':this.animate(c,(_p,t)=>s.stage.setPosition(Math.sin(t*6*Math.PI)*16*k*(1-t),Math.sin(t*8*Math.PI)*5*k*(1-t)),()=>s.stage.setPosition(0,0));break;
   case'C04':case'C05':{const bg=s.background;if(!bg)break;const p0=pos(bg),z=scale(bg),dx=c.kind==='C05'?(c.direction==='left'?-1:c.direction==='right'?1:0)*s.width*.1*k:0,dy=c.kind==='C05'?(c.direction==='up'?1:c.direction==='down'?-1:0)*72*k:0,zoom=1+(c.kind==='C04'?.32:.24)*k;this.animate(c,p=>{bg.setPosition(mix(p0.x,dx,p),mix(p0.y,dy,p));bg.setScale(mix(z.x,zoom,p),mix(z.y,zoom,p),1);});break;}
   case'C06':{const n=this.overlay(c,new Color(0,0,0,0)),g=n.getComponent(Graphics)!;this.animate(c,p=>{if(!n.isValid)return;const h=86.4*k*p;g.clear();g.fillColor=new Color(0,0,0);g.rect(-s.width/2,360-h,s.width,h);g.rect(-s.width/2,-360,s.width,h);g.fill();});break;}
   case'C07':{const n=this.overlay(c,new Color(0,0,0,0)),g=n.getComponent(Graphics)!;for(let i=0;i<12;i++){const w=s.width*.018*(i+1),h=12*(i+1);g.fillColor=new Color(0,0,0,15);g.rect(-s.width/2,-360,w,720);g.rect(s.width/2-w,-360,w,720);g.rect(-s.width/2,360-h,s.width,h);g.rect(-s.width/2,-360,s.width,h);g.fill();}this.animate(c,p=>setOpacity(n,k*p));break;}
   case'C09':{const nodes=[...s.actors.values()].map(a=>a.node);if(s.background)nodes.push(s.background);this.animate(c,p=>{for(const n of nodes)gray(n,k>0&&p>=.5);});this.restore.push(()=>nodes.forEach(n=>{if(n.isValid)gray(n,false);}));break;}
   case'C14':{const f=this.frames.get(c.image!);if(!f)break;const old=this.overlays.get('screen:C14');if(old)kill(old);const n=this.own(uiNode(s.art,'ACG_C14',0,0,s.width,720));this.overlays.set('screen:C14',n);this.picture(n,'ACG_CGImage',f,0,0,s.width,720,c.fit);this.animate(c,p=>setOpacity(n,k*p));break;}
  }
 }
 private actor(c:Clip){const s=this.scene!,a=s.actors.get(c.target);if(!a)return;const n=a.node,k=c.strength/100,o=this.entryOpacity.get(c)??opacity(n).opacity/255,base=a.base,cur=pos(n),z=scale(n),dx0=cur.x-base().x,dy0=cur.y-base().y;
  const move=(x:number,y:number,sc:number)=>{const b=base();n.setPosition(b.x+x,b.y+y);n.setScale(sc,sc,1);};
  switch(c.kind){
   case'A01':this.animate(c,p=>setOpacity(n,o*(c.mode==='out'?1-k*p:1-k*(1-p))));break;
   case'A02':{const b=base(),dx=(c.direction==='left'?-(b.x+s.width/2+size(n).width/2+8):s.width/2-b.x+size(n).width/2+8)*k;this.animate(c,p=>{const q=c.mode==='out'?p:1-p;move(dx*q,0,1);setOpacity(n,o*(1-k*q));});break;}
   case'A03':{const f=this.frames.get(c.fromImage!);if(!f||!n.getComponent(Sprite)?.spriteFrame)break;const old=this.picture(n,'ACG_PreviousExpression',f,0,0,size(n).width,size(n).height);const sp=n.getComponent(Sprite) as (Sprite&{color:Color})|null;this.animate(c,p=>{setOpacity(old,k*(1-p));if(sp)sp.color=new Color(255,255,255,Math.round(255*(1-k*(1-p))));},()=>{kill(old);if(sp)sp.color=new Color(255,255,255);});break;}
   case'A04':{const entries=[...s.actors.entries()].map(([id,a])=>({id,n:a.node,o:opacity(a.node).opacity/255}));this.animate(c,p=>entries.forEach(e=>setOpacity(e.n,mix(e.o,e.id===c.target?1:135/255,p*k))));break;}
   case'A05':case'A08':case'A09':case'A13':{const dy=c.kind==='A05'?12:c.kind==='A08'?-15:c.kind==='A09'?-120:c.kind==='A13'?-size(n).height*.16:0,zoom=c.kind==='A05'?.12:c.kind==='A08'?-.14:c.kind==='A13'?.65:0;this.animate(c,p=>{move(mix(dx0,0,p),mix(dy0,dy*k,p),mix(z.x,1+zoom*k,p));if(c.kind==='A09')setOpacity(n,o*(1-.5*k*p));});break;}
   case'A06':case'A07':case'A10':this.animate(c,(_p,t)=>{const wave=Math.sin(t*Math.PI),breath=(1-Math.cos(t*4*Math.PI))/2;move(c.kind==='A06'?Math.sin(t*6*Math.PI)*18*k*(1-t):0,c.kind==='A07'?60*k*wave:c.kind==='A10'?4*k*breath:0,c.kind==='A10'?1+.025*k*breath:1);});break;
   case'A12':this.animate(c,p=>{const v=Math.round(255*(1-k*p));tint(n,new Color(v,v,v));});break;
   case'A14':{const b=s.actors.get(c.otherTarget!);if(!b)break;const bp=pos(b.node),ap=pos(n);this.animate(c,p=>{n.setPosition(mix(ap.x,bp.x,p*k),mix(ap.y,bp.y,p*k));b.node.setPosition(mix(bp.x,ap.x,p*k),mix(bp.y,ap.y,p*k));});break;}
   case'A15':{const frames=(c.frames??[]).map(f=>this.frames.get(f));const sp=n.getComponent(Sprite);if(!sp?.spriteFrame||frames.some(f=>!f)||!k)break;const orig=sp.spriteFrame;this.animate(c,(_p,t)=>{sp.spriteFrame=frames[Math.min(frames.length-1,Math.floor(t*frames.length))]!;setOpacity(n,o*k);},()=>{sp.spriteFrame=orig;setOpacity(n,o);});break;}
  }
 }
 private emotion(c:Clip){const s=this.scene!,a=s.actors.get(c.target),k=c.strength/100;if(!a||!k)return;const w=82+24*k,frame=c.image&&this.frames.get(c.image);const n=frame?this.picture(s.effects,'ACG_'+c.kind,frame,0,0,w,w,'contain'):this.own(sprite(s.effects,'ACG_'+c.kind,'story/acg-symbols/'+c.kind,0,0,w,w,'contain'));this.animate(c,(_p,t)=>{const p=pos(a.node),z=scale(a.node),b=size(a.node);n.setPosition(Math.max(-s.width/2+w/2,Math.min(s.width/2-w/2,p.x+b.width*z.x/2-w*.12)),Math.max(-360+w/2,Math.min(360-w/2,p.y+b.height*z.y/2+w*.15+20*t)));const fade=Math.min(1,t/.18,(1-t)/.25);setOpacity(n,k*fade);const sc=t<.18?mix(.55,1.12,t/.18):mix(1.12,.95,(t-.18)/.82);n.setScale(sc,sc,1);},()=>kill(n));}
 private textAudio(c:Clip){const s=this.scene!,k=c.strength/100;
  switch(c.kind){case'E01':case'E02':case'E03':break;
   case'E04':case'E06':this.animate(c,p=>{this.textStyles.set(c.kind,{c,p:p*k});});break;
   case'E05':case'E07':{const n=c.kind==='E05'?s.text:s.dialogue,p=pos(n);this.animate(c,(_p,t)=>n.setPosition(p.x+Math.sin(t*6*Math.PI)*(c.kind==='E05'?3:12)*k*(1-t),p.y),()=>n.setPosition(p.x,p.y));break;}
   case'E08':this.animate(c,(_p,t)=>setOpacity(s.dialogue,1-k*Math.min(1,t/.12,(1-t)/.12)));break;
   case'E09':case'E10':case'E11':{if(!c.audio||!k)break;this.lineAudio.get(c.kind)?.dispose();const fadeIn=c.kind==='E10'&&this.clips.some(f=>f.kind==='E12'&&f.mode==='in'&&f.startMs===c.startMs);const a=new Sound(this.audioRoot,c.audio,c.kind!=='E09',fadeIn?0:k,this.paused);this.lineAudio.set(c.kind,a);this.animate(c,()=>{},()=>{if(this.lineAudio.get(c.kind)===a){a.dispose();this.lineAudio.delete(c.kind);}});break;}
   case'E12':{const a=this.lineAudio.get('E10')??this.carryAudio.get('E10');if(!a)break;const from=a.volume,to=c.mode==='out'?0:k;this.animate(c,(_p,t)=>a.setVolume(mix(from,to,t)));break;}
  }
 }
 private updateText(){const s=this.scene;if(!s||!this.line)return;const l=s.text.getComponent(Label);if(!l)return;const text=this.plan&&!this.typingSkipped?this.plan.letters.filter((_,i)=>this.plan!.times[i]<=this.elapsed).join(''):this.line.text;this.visibleText=text;
  if(!this.textStyles.size){if(l.string!==text)l.string=text;return;}
  // RichText is a native Cocos component. Escaping prevents authored dialogue becoming markup.
  if(audioLib.RichText){if(!this.rich){const b=size(s.text);this.rich=this.own(uiNode(s.text,'ACG_RichText',0,0,b.width,b.height));this.rich.addComponent(audioLib.RichText);(l as Label&{enabled:boolean}).enabled=false;}
   const r=this.rich.getComponent(audioLib.RichText) as unknown as {string:string;fontSize:number;lineHeight:number;maxWidth:number;horizontalAlign:number;verticalAlign:number;handleTouchEvent:boolean;};r.handleTouchEvent=false;r.verticalAlign=1;r.fontSize=l.fontSize;r.lineHeight=l.lineHeight;r.maxWidth=size(s.text).width;r.horizontalAlign=1;
   const spans=contract.chars(text);let offset=0;const base=[239,229,211];const groups:{style:string;value:string}[]=[];
   for(const ch of spans){let hex='efe5d3',font=l.fontSize;for(const {c,p} of this.textStyles.values()){const start=c.keyword?this.line!.text.indexOf(c.keyword):0,end=c.keyword?start+c.keyword.length:this.line!.text.length;if(offset<end&&offset+ch.length>start){if(c.kind==='E04'){const target=[1,3,5].map(i=>parseInt(c.color!.slice(i,i+2),16));hex=base.map((v,i)=>Math.round(mix(v,target[i],p)).toString(16).padStart(2,'0')).join('');}else font=Math.round(l.fontSize*(1+(c.sizePercent!/100-1)*p));}}offset+=ch.length;const style=hex+':'+font;const previous=groups[groups.length-1];if(previous?.style===style)previous.value+=ch;else groups.push({style,value:ch});}
   const markup=groups.map(g=>{const [hex,font]=g.style.split(':');return `<color=#${hex}><size=${font}>${safeText(g.value)}</size></color>`;}).join('');if(markup!==this.richCache){r.string=markup;this.richCache=markup;}

  }else{l.string=text;const col=this.textStyles.get('E04');if(col)l.color=rgba(col.c.color!);const z=this.textStyles.get('E06');if(z)l.fontSize=Math.round(26*(1+(z.c.sizePercent!/100-1)*z.p));}
 }
}
