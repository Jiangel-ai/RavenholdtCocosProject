/* Stage 4+5: bounded canvas atmosphere, dialogue and local HTMLAudio. No SDK. */
(function(root){
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 function environment(c,ctx){const stage=document.getElementById('stage');if(!stage||!c.strength)return;const {animate,later,overlays,restores,now:clock,isPaused}=ctx,k=c.strength/100,d=c.durationMs,persistent=!!ctx.persistent;
  const layer=document.createElement('div');layer.className='acg-fx acg-environment';layer.dataset.acgKind=c.kind;layer.setAttribute('aria-hidden','true');layer.style.zIndex=c.kind==='D07'?5:2;stage.append(layer);overlays.push(layer);
  if(c.kind==='D07'){for(const n of overlays)if(n!==layer&&n.dataset.acgChannel==='screen:flash')n.remove();layer.dataset.acgChannel='screen:flash';layer.style.background='#dce9ff';animate(layer,[{opacity:0},{opacity:.65*k,offset:.16},{opacity:0}],d,true);later(()=>layer.remove(),d+20);return;}
  if(c.kind==='D11'){for(const n of overlays)if(n!==layer&&n.dataset.acgKind==='D11')n.remove();layer.style.background={day:'rgba(255,231,177,.16)',dusk:'linear-gradient(180deg,#8e4d4b99,#4d234a77)',night:'linear-gradient(180deg,#142b6677,#08152dbb)',dawn:'linear-gradient(180deg,#f5a97866,#635d9366)'}[c.tone];animate(layer,[{opacity:0},{opacity:k}],d,true);return;}
  if(c.kind==='D09'){layer.style.background='radial-gradient(ellipse at 15% 55%,#ffc36b88, #ff8c322b 28%, transparent 60%)';if(persistent){animate(layer,[{opacity:.55*k},{opacity:.9*k},{opacity:.55*k}],Math.max(500,d),false,Infinity);return;}animate(layer,[{opacity:0},{opacity:.8*k,offset:.12},{opacity:.48*k,offset:.35},{opacity:.9*k,offset:.57},{opacity:.55*k,offset:.8},{opacity:0}],d,true);later(()=>layer.remove(),d+20);return;}
  const canvas=document.createElement('canvas');canvas.width=Math.min(960,Math.max(1,stage.clientWidth));canvas.height=Math.max(1,Math.round(canvas.width*stage.clientHeight/stage.clientWidth));layer.append(canvas);const g=canvas.getContext('2d');if(!g){layer.remove();return;}const w=canvas.width,h=canvas.height;
  const n=Math.max(1,Math.round(({D01:80,D02:55,D03:45,D04:9,D05:30,D06:35,D08:70,D10:45}[c.kind]||30)*k));let seed=2026+Number(c.kind.slice(1));const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);const particles=Array.from({length:n},()=>({x:rand()*w,y:rand()*h,r:rand(),phase:rand()*Math.PI*2,speed:.5+rand()}));layer.dataset.particles=String(n);
  const wrap=(v,max)=>((v%max)+max)%max;let raf=0,done=false,last=-Infinity;const start=clock();const stop=()=>{done=true;cancelAnimationFrame(raf);layer.remove();};restores.push(stop);
  function draw(now){if(done||!layer.isConnected)return;const elapsed=clock()-start;if(!persistent&&elapsed>=d){stop();return;}raf=requestAnimationFrame(draw);if(isPaused()||now-last<32)return;last=now;const t=elapsed/1000;g.clearRect(0,0,w,h);g.globalAlpha=k*Math.min(1,elapsed/120,persistent?1:(d-elapsed)/180);g.lineCap='round';
   for(const p of particles){let x=p.x,y=p.y;const wave=Math.sin(t*1.8+p.phase);switch(c.kind){
    case'D01':x=wrap(x-t*160*p.speed,w);y=wrap(y+t*620*p.speed,h);g.strokeStyle='#a9c8dfb0';g.lineWidth=.8+p.r;g.beginPath();g.moveTo(x,y);g.lineTo(x-9,y+30+20*p.r);g.stroke();break;
    case'D02':x=wrap(x+wave*22,w);y=wrap(y+t*40*p.speed,h);g.fillStyle='#e8f2ffcc';g.beginPath();g.arc(x,y,1+p.r*3,0,Math.PI*2);g.fill();break;
    case'D03':x=wrap(x+wave*18,w);y=wrap(y-t*65*p.speed,h);g.fillStyle=p.r>.5?'#ffbf63':'#ef6b32';g.beginPath();g.arc(x,y,1+p.r*2,0,Math.PI*2);g.fill();break;
    case'D04':x=wrap(x+t*22*p.speed,w);y=h*(.35+p.r*.55);{const r=90+p.r*140,grad=g.createRadialGradient(x,y,0,x,y,r);grad.addColorStop(0,'#b8c8d333');grad.addColorStop(1,'#b8c8d300');g.fillStyle=grad;g.fillRect(x-r,y-r,r*2,r*2);}break;
    case'D05':x=wrap(x+t*30*p.speed+wave*25,w);y=wrap(y+t*55*p.speed,h);g.save();g.translate(x,y);g.rotate(t*p.speed+p.phase);g.fillStyle=p.r>.5?'#c38a46':'#94613a';g.beginPath();g.ellipse(0,0,4+p.r*4,2+p.r*2,0,0,Math.PI*2);g.fill();g.restore();break;
    case'D06':x=wrap(x+wave*12,w);y=wrap(y-t*35*p.speed,h);g.fillStyle='#ffe5a4';g.beginPath();g.arc(x,y,1+p.r*3,0,Math.PI*2);g.fill();g.fillStyle='#fff0b422';g.beginPath();g.arc(x,y,4+p.r*6,0,Math.PI*2);g.fill();break;
    case'D08':x=wrap(x+t*230*p.speed,w);y=wrap(y+wave*9,h);g.strokeStyle='#d9b98677';g.lineWidth=1+p.r;g.beginPath();g.moveTo(x,y);g.lineTo(x+10+p.r*15,y-2);g.stroke();break;
    case'D10':x=wrap(x+wave*38,w);y=wrap(y-t*45*p.speed,h);g.fillStyle=p.r>.5?'#ab7ed5':'#62518c';g.beginPath();g.arc(x,y,1+p.r*4,0,Math.PI*2);g.fill();g.strokeStyle='#c6a3ef44';g.stroke();break;
   }}
  }raf=requestAnimationFrame(draw);if(!persistent)later(stop,d+30);
 }
 function setup(line,ctx){const {later,animate,restores,urlFor,onStatus,alive,audioEnabled,now:clock,isPaused}=ctx,api=root.StoryACG;const text=document.getElementById('stageText'),dialogue=document.getElementById('stageDialogue'),list=line.acgEffects||[],plan=api.typingPlan(line);let spans=[],offsets=[],typing=false,typingRAF=0,typingDone=false,typingStart=clock();const sounds=new Map(),pausedSounds=new Set();
  if(text&&list.some(c=>['E01','E02','E03','E04','E05','E06'].includes(c.kind))){const original=text.textContent;const oldStyle=text.style.whiteSpace;text.style.whiteSpace='pre-wrap';let offset=0;const frag=document.createDocumentFragment();for(const letter of api.chars(original)){const n=document.createElement('span');n.textContent=letter;offsets.push([offset,offset+letter.length]);offset+=letter.length;spans.push(n);frag.append(n);}text.replaceChildren(frag);restores.push(()=>{cancelAnimationFrame(typingRAF);text.textContent=original;text.style.whiteSpace=oldStyle;});
   if(plan&&spans.length){typing=true;for(const n of spans)n.style.visibility='hidden';let shown=0;const tick=now=>{if(typingDone||!alive())return;const elapsed=clock()-typingStart;while(shown<spans.length&&elapsed>=plan.times[shown])spans[shown++].style.visibility='visible';if(shown===spans.length){typing=false;typingDone=true;return;}typingRAF=requestAnimationFrame(tick);};typingRAF=requestAnimationFrame(tick);}
  }
  function completeText(){if(!typing)return false;typing=false;typingDone=true;cancelAnimationFrame(typingRAF);for(const n of spans)n.style.visibility='visible';return true;}
  function select(c){if(!c.keyword)return spans;const start=String(line.text??'').indexOf(c.keyword),end=start+c.keyword.length;return spans.filter((_,i)=>offsets[i][1]>start&&offsets[i][0]<end);}
  function stopSound(a){pausedSounds.delete(a);a.pause();a.removeAttribute('src');a.load();}
  restores.push(()=>{for(const a of sounds.values())stopSound(a);sounds.clear();pausedSounds.clear();});
  function run(c){const k=c.strength/100,d=c.durationMs;if(!k&&!['E01','E02','E03','E12'].includes(c.kind))return;
   switch(c.kind){
    case'E01':case'E02':case'E03':break; // shared typing plan, not independent timers
    case'E04':for(const n of select(c))animate(n,[{color:getComputedStyle(n).color},{color:`color-mix(in srgb, ${c.color} ${c.strength}%, ${getComputedStyle(n).color})`}],d,true);break;
    case'E05':for(const n of select(c)){n.style.display='inline-block';animate(n,[0,-3,3,-2,2,0].map((x,i)=>({transform:`translate(${x*k}px,${i%2?2*k:0}px)`})),d);later(()=>{n.style.display='';},d+10);}break;
    case'E06':for(const n of select(c)){const base=parseFloat(getComputedStyle(text).fontSize);animate(n,[{fontSize:getComputedStyle(n).fontSize},{fontSize:`${base*(1+(c.sizePercent/100-1)*k)}px`}],d,true);}break;
    case'E07':animate(dialogue,[0,-12,10,-8,5,0].map(x=>({translate:`${x*k}px 0px`})),d);break;
    case'E08':animate(dialogue,[{opacity:1},{opacity:1-k,offset:.12},{opacity:1-k,offset:.88},{opacity:1}],d);break;
    case'E09':case'E10':case'E11':{if(!audioEnabled)return;const url=urlFor(c.audio);if(!url){onStatus('音频资源不可用，继续静态演出');return;}const old=sounds.get(c.kind);if(old)stopSound(old);const a=new Audio();a.preload='auto';a.loop=c.kind!=='E09';a.volume=k;if(c.kind==='E10'&&list.some(f=>f.kind==='E12'&&f.mode==='in'&&f.startMs===c.startMs))a.volume=0;a.src=url;sounds.set(c.kind,a);a.addEventListener('error',()=>{if(alive()&&sounds.get(c.kind)===a)onStatus('音频加载失败 · 已跳过');},{once:true});a.play().catch(()=>{if(alive()&&!isPaused()&&sounds.get(c.kind)===a)onStatus('音频播放受限或解码失败 · 请启用音频后重播');});later(()=>{if(sounds.get(c.kind)===a){sounds.delete(c.kind);stopSound(a);}},d);break;}
    case'E12':{const a=sounds.get('E10');if(!a){root.StoryACGCarry?.fade(c);return;}const from=a.volume,to=c.mode==='out'?0:k,start=clock();let raf=0,done=false;const stop=()=>{done=true;cancelAnimationFrame(raf);};restores.push(stop);const tick=now=>{if(done||!alive()||sounds.get('E10')!==a)return;const t=clamp((clock()-start)/d,0,1);a.volume=clamp(from+(to-from)*t,0,1);if(t<1)raf=requestAnimationFrame(tick);};raf=requestAnimationFrame(tick);break;}
   }
  }
  function pauseAudio(){for(const a of sounds.values())if(!a.ended&&!a.paused){pausedSounds.add(a);a.pause();}}
  function resumeAudio(){for(const a of pausedSounds)if(!a.ended)a.play().catch(()=>{if(alive())onStatus('音频继续播放失败 · 已跳过');});pausedSounds.clear();}
  return {run,completeText,pauseAudio,resumeAudio};
 }
 root.StoryACGStage45=Object.freeze({environment,setup});
})(globalThis);
