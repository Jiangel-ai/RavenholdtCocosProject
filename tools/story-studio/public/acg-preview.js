/* Stage 4+5 browser renderer. Owns every animation, timer and temporary node. */
(function(root){
 let generation=0,timers=[],animations=[],overlays=[],restores=[],started=0,waiting=0,pending=false,textSession=null,activeLine=null,typingSkipped=false,pausedAt=null,pausedTotal=0,pausedAnimations=[];
 const clock=()=>performance.now()-pausedTotal-(pausedAt===null?0:performance.now()-pausedAt);
 function clear(keepCarry=false){if(!keepCarry)root.StoryACGCarry?.clear();generation++;for(const t of timers)clearTimeout(t.id);for(const a of animations)a.cancel();for(const n of overlays)n.remove();for(const fn of restores.reverse())fn();timers=[];animations=[];overlays=[];restores=[];waiting=0;pending=false;textSession=null;activeLine=null;typingSkipped=false;pausedAt=null;pausedTotal=0;pausedAnimations=[];}
 function play(line,figureFor,urlFor,onStatus=()=>{},audioEnabled=false,audioFor=urlFor,prior={}){clear(true);const api=root.StoryACG;if(!line?.acgEffects?.length||api.validate(line,k=>!!urlFor(k),k=>!!audioFor(k),prior).length)return false;
  activeLine=line;const epoch=generation;started=clock();waiting=api.waitMs(line);
  const later=(fn,ms)=>{const t={due:clock()+ms,id:null,arm(){if(pausedAt!==null)return;t.id=setTimeout(()=>{timers=timers.filter(x=>x!==t);if(epoch===generation)fn();},Math.max(0,t.due-clock()));}};timers.push(t);t.arm();};
  const animate=(el,frames,duration,hold=false)=>{if(!el||!el.isConnected)return;const a=el.animate(frames,{duration,easing:'ease-in-out',fill:hold?'forwards':'none'});animations.push(a);};
  const base='translate(-50%,-50%)';const tf=(x=0,y=0,s=1)=>`${base} translate(${x}px,${y}px) scale(${s})`;
  const opacity=el=>Number(getComputedStyle(el).opacity)||0;
  const cloneImage=(el,url)=>{const old=el.cloneNode();old.removeAttribute('id');old.removeAttribute('alt');old.setAttribute('aria-hidden','true');old.style.pointerEvents='none';old.src=url;el.parentNode.insertBefore(old,el);overlays.push(old);return old;};
  const clips=[...line.acgEffects].sort((a,b)=>a.startMs-b.startMs||(a.kind==='E10'?-1:b.kind==='E10'?1:0));const preloads=new Map();for(const c of clips){const urls=api.imageKeys(c).map(urlFor);for(const url of urls)if(!preloads.has(url)){const img=new Image();img.src=url;preloads.set(url,img);}}
  const schedule=()=>{if(epoch!==generation)return;pending=false;started=clock();onStatus([...preloads.values()].some(i=>!i.complete||!i.naturalWidth)?'部分图片加载失败，相关效果回退静态':'ACG 静态演出 · 动态模型冻结');
  const ctx={figureFor,animate,later,overlays,restores,preloads,urlFor,now:clock,isPaused:()=>pausedAt!==null};
  textSession=root.StoryACGStage45?.setup(line,{...ctx,urlFor:audioFor,onStatus,alive:()=>epoch===generation,audioEnabled});if(typingSkipped)textSession?.completeText();
  const seen=new Set();
  for(const c of clips){
   if(c.scope)continue;
   if(api.category(c.kind)!=='A'){later(()=>{if(c.kind[0]==='D')root.StoryACGStage45?.environment(c,ctx);else if(c.kind[0]==='E')textSession?.run(c);else root.StoryACGStage3.run(c,ctx);},c.startMs);continue;}
   const el=figureFor(c.target);if(!el)continue;const d=c.durationMs,k=c.strength/100;
   const first=!seen.has(c.target);for(const id of (c.kind==='A04'?api.targets(line):c.kind==='A14'?[c.target,c.otherTarget]:[c.target]))seen.add(id);
   let reveal=null;if(first&&c.startMs>0&&['A01','A02'].includes(c.kind)&&c.mode==='in'){const initial=el.style.opacity;el.style.opacity=String(opacity(el)*(1-k));reveal=()=>{el.style.opacity=initial;};restores.push(reveal);}
   // Preload optional resources without mutating the stage or blocking navigation.
   const urls=api.imageKeys(c).map(urlFor);
   const images=urls.map(url=>preloads.get(url));
   const run=()=>{if(!el.isConnected)return;if(reveal)reveal();const o=opacity(el),t=getComputedStyle(el).transform,from=t==='none'?base:t;
    switch(c.kind){
     case 'A01':animate(el,c.mode==='out'?[{opacity:o},{opacity:o*(1-k)}]:[{opacity:o*(1-k)},{opacity:o}],d,c.mode==='out');break;
     case 'A02':{const center=parseFloat(el.style.left)||0,half=(parseFloat(el.style.width)||0)/2,stageWidth=el.parentNode.clientWidth;const shift=(c.direction==='left'?-(center+half+8):stageWidth-center+half+8)*k;const a={transform:tf(shift),opacity:o*(1-k)},b={transform:base,opacity:o};animate(el,c.mode==='out'?[b,a]:[a,b],d,c.mode==='out');break;}
     case 'A03':{if(!images[0]?.complete||!images[0].naturalWidth)break;const old=cloneImage(el,urls[0]);animate(old,[{opacity:o*k},{opacity:0}],d,true);animate(el,[{opacity:o*(1-k)},{opacity:o}],d);later(()=>old.remove(),d+30);break;}
     case 'A04':for(const id of api.targets(line)){const f=figureFor(id);if(f){const a=opacity(f),b=id===c.target?1:0.5294;animate(f,[{opacity:a},{opacity:a+(b-a)*k}],d,true);}}break;
     case 'A05':animate(el,[{transform:from},{transform:tf(0,-12*k,1+.12*k)}],d,true);break;
     case 'A06':animate(el,[0,-18,18,-13,13,-7,0].map(x=>({transform:tf(x*k)})),d);break;
     case 'A07':animate(el,[{transform:from},{transform:tf(0,-60*k),offset:.42},{transform:base}],d);break;
     case 'A08':animate(el,[{transform:from},{transform:tf(0,15*k,1-.14*k)}],d,true);break;
     case 'A09':animate(el,[{transform:from,opacity:o},{transform:tf(0,120*k),opacity:o*(1-.5*k)}],d,true);break;
     case 'A10':animate(el,[{transform:base},{transform:tf(0,-4*k,1+.025*k)},{transform:base},{transform:tf(0,-4*k,1+.025*k)},{transform:base}],d);break;
     case 'A12':animate(el,[{filter:'brightness(1)'},{filter:`brightness(${1-k})`}],d,true);break;
     case 'A13':animate(el,[{transform:from,transformOrigin:'50% 25%'},{transform:tf(0,0,1+.65*k),transformOrigin:'50% 25%'}],d,true);break;
     case 'A14':{const other=figureFor(c.otherTarget);if(!other)break;const dx=(parseFloat(other.style.left)-parseFloat(el.style.left))*k,dy=(parseFloat(other.style.top)-parseFloat(el.style.top))*k;animate(el,[{transform:from},{transform:tf(dx,dy)}],d,true);animate(other,[{transform:getComputedStyle(other).transform},{transform:tf(-dx,-dy)}],d,true);break;}
     case 'A15':{if(k===0||images.some(i=>!i.complete||!i.naturalWidth))break;const original=el.getAttribute('src');const originalOpacity=el.style.opacity;restores.push(()=>{if(original!==null)el.setAttribute('src',original);el.style.opacity=originalOpacity;});const frameMs=d/urls.length;urls.forEach((url,i)=>later(()=>{if(el.isConnected){el.src=url;el.style.opacity=String(o*k);}},Math.round(i*frameMs)));later(()=>{if(el.isConnected&&original!==null){el.src=original;el.style.opacity=originalOpacity;}},d);break;}
    }
   };
   later(run,c.startMs);
  }};
  if(preloads.size){pending=true;onStatus('正在预载演出图片…');let settled=false;const begin=()=>{if(settled||epoch!==generation)return;if(pausedAt!==null){later(begin,0);return;}settled=true;schedule();};later(begin,1500);Promise.all([...preloads.values()].map(i=>i.decode().catch(()=>{}))).then(begin);}else schedule();
  return true;
 }
 function togglePause(){if(!activeLine&&!root.StoryACGCarry?.active())return false;if(pausedAt===null){pausedAt=performance.now();for(const t of timers)clearTimeout(t.id);pausedAnimations=animations.filter(a=>a.playState==='running'||a.pending);for(const a of pausedAnimations)a.pause();textSession?.pauseAudio();root.StoryACGCarry?.pause();return true;}pausedTotal+=performance.now()-pausedAt;pausedAt=null;for(const a of pausedAnimations)a.play();pausedAnimations=[];for(const t of timers)t.arm();textSession?.resumeAudio();root.StoryACGCarry?.resume();return false;}
 root.StoryACGPreview={clear,play,togglePause,isPaused:()=>pausedAt!==null,completeText:()=>{if(textSession?.completeText()||(!typingSkipped&&pending&&root.StoryACG.typingPlan(activeLine))){typingSkipped=true;waiting=root.StoryACG.waitMs(activeLine,true);return true;}return false;},remainingWait:()=>pending?1500:Math.max(0,waiting-(clock()-started))};
})(globalThis);
