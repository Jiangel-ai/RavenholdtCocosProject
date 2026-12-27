/* Stage 6 phase-local atmosphere and looping audio. Independent of single-line renderer. */
(function(root){
 const entries=new Map();let phase=null,paused=false,pausedAt=0,pausedTotal=0;
 const clock=()=>performance.now()-pausedTotal-(paused?performance.now()-pausedAt:0);
 const signature=c=>JSON.stringify(c.kind[0]==='E'?[c.kind,c.audio]:[c.kind,c.strength,c.tone,c.durationMs]);
 function release(e){if(e.fade)cancelAnimationFrame(e.fade);for(const a of e.animations)a.cancel();for(const f of e.restores.reverse())f();for(const n of e.overlays)n.remove();if(e.audio){e.audio.pause();e.audio.removeAttribute('src');e.audio.load();}}
 function clear(){for(const e of entries.values())release(e);entries.clear();phase=null;paused=false;pausedTotal=0;}
 function pause(){if(paused)return;paused=true;pausedAt=performance.now();for(const e of entries.values()){for(const a of e.animations)if(a.playState==='running'||a.pending){a.pause();e.pausedAnimations.add(a);}if(e.audio&&!e.audio.paused){e.resumeAudio=true;e.audio.pause();}}}
 function resume(){if(!paused)return;pausedTotal+=performance.now()-pausedAt;paused=false;for(const e of entries.values()){for(const a of e.pausedAnimations)a.play();e.pausedAnimations.clear();if(e.resumeAudio){e.resumeAudio=false;e.audio?.play().catch(()=>{});}}}
 function sync(key,wanted,audioEnabled,audioFor,status=()=>{},line=null){if(key!==phase){clear();phase=key;}resume();for(const [kind,e] of entries){if(!wanted[kind]||signature(wanted[kind].clip)!==e.signature||(kind[0]==='E'&&(!audioEnabled||audioFor(wanted[kind].clip.audio)!==e.url))){release(e);entries.delete(kind);}}
  for(const [kind,{clip:c,volume}] of Object.entries(wanted)){let e=entries.get(kind);if(e){if(e.fade){cancelAnimationFrame(e.fade);e.fade=0;}if(e.audio)e.audio.volume=volume;continue;}
   if(kind[0]==='E'&&!audioEnabled)continue;
   e={signature:signature(c),animations:[],overlays:[],restores:[],pausedAnimations:new Set(),fade:0};entries.set(kind,e);
   if(kind[0]==='D'){root.StoryACGStage45.environment(c,{persistent:true,now:clock,isPaused:()=>paused,overlays:e.overlays,restores:e.restores,later:()=>{},animate:(el,frames,duration,hold,iterations=1)=>{e.animations.push(el.animate(frames,{duration,iterations,easing:'ease-in-out',fill:hold?'forwards':'none'}));}});for(const n of e.overlays)n.dataset.acgCarry='phase';}
   else{const url=audioFor(c.audio);if(!url){entries.delete(kind);status('持续音频素材不可用');continue;}const a=new Audio();e.audio=a;e.url=url;a.loop=true;a.preload='auto';a.volume=kind==='E10'&&line?.acgEffects?.some(f=>f.kind==='E12'&&f.mode==='in'&&f.startMs===0)&&line.acgEffects.some(f=>f===c)?0:volume;a.src=url;a.addEventListener('error',()=>{if(entries.get(kind)===e)status('持续音频加载失败');},{once:true});a.play().catch(()=>{if(entries.get(kind)===e&&!paused)status('持续音频播放受限，请启用音频后重播');});}
  }
 }
 function fade(c){const e=entries.get('E10');if(!e?.audio)return;if(e.fade)cancelAnimationFrame(e.fade);const from=e.audio.volume,to=c.mode==='out'?0:c.strength/100,start=clock();function tick(){if(entries.get('E10')!==e)return;const t=Math.max(0,Math.min(1,(clock()-start)/c.durationMs));e.audio.volume=from+(to-from)*t;e.fade=t<1?requestAnimationFrame(tick):0;}e.fade=requestAnimationFrame(tick);}
 root.StoryACGCarry={sync,clear,pause,resume,fade,active:()=>entries.size>0};
})(globalThis);
