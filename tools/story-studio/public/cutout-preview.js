/* Built-in sampled animation preview; matches battle rendering, no external SDK. */
(function(){
 const bridge=globalThis.StoryPresentationPreview;if(!bridge)return;
 const url=p=>'/assets/'+p.split('/').map(encodeURIComponent).join('/');
 function image(p){return new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('缺失分件 '+p));i.src=url(p);});}
 function poseAt(animation,progress){
  const frames=animation.frames,p=Math.max(0,Math.min(1,progress))*(frames.length-1),i=Math.floor(p),q=p-i,a=frames[i],b=frames[Math.min(i+1,frames.length-1)];
  return a.map((v,k)=>k%5===2?v+(((b[k]-v+540)%360)-180)*q:v+(b[k]-v)*q);
}
// Rotation-invariant conservative bounds, also safe between sampled frames.
function rigExtent(rig){let x=0,low=0,high=0;for(const a of Object.values(rig.animations))for(const f of a.frames)for(let j=0;j<rig.slots.length;j++){
  const s=rig.slots[j],k=j*5,r=Math.hypot(s.width*f[k+3],s.height*f[k+4])/2;
  x=Math.max(x,Math.abs(f[k])+r);low=Math.min(low,f[k+1]-r);high=Math.max(high,f[k+1]+r);
}return {x,low,high};}

 function validate(rig,id){if(rig?.version!==1||rig.hero!==id||!Array.isArray(rig.slots)||rig.slots.length<1||rig.slots.length>32||!rig.animations?.idle)throw Error('无效 Cutout');const names=new Set();for(const s of rig.slots){if(!/^[a-zA-Z0-9_]+$/.test(s.name)||names.has(s.name)||![s.width,s.height].every(n=>Number.isFinite(n)&&n>0&&n<512))throw Error('无效分件');names.add(s.name);}for(const a of Object.values(rig.animations))if(!Number.isFinite(a.duration)||a.duration<=0||a.duration>5||!Array.isArray(a.frames)||a.frames.length<2||a.frames.length>400||a.frames.some(f=>!Array.isArray(f)||f.length!==rig.slots.length*5||f.some(n=>!Number.isFinite(n))))throw Error('无效动作帧');}
 bridge.register('cutout',{async mount(host,request,current,fail,signal){
  const model=request.model,root=model.replace(/rig\.json$/,'');const res=await fetch(url(model),{signal});if(!res.ok)throw Error('模型缺失');const rig=await res.json();validate(rig,root.split('/').at(-2));const images=await Promise.all(rig.slots.map(s=>image(root+s.name+'.png')));if(!current())throw Error('预览已取消');
  const canvas=document.createElement('canvas');canvas.style.cssText='width:100%;height:100%;display:block';host.append(canvas);const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas 不可用');
  function deathVisualAt(p){return {opacity:Math.max(0,Math.min(1,(.73-p)/.42)),flash:p>=.23&&p<.31?Math.min(1,(.31-p)/.035):0,dust:p>=.73?Math.min(1,(p-.73)/.27):-1};}
function deathOverlay(rig,f,fx){
 if(fx.flash>0){ctx.save();ctx.fillStyle='#fff';ctx.globalAlpha=fx.flash;
  for(let j=0;j<rig.slots.length;j++){const s=rig.slots[j],k=j*5,h=rig.flashHulls?.[j];if(!h)continue;
   ctx.save();ctx.translate(f[k],f[k+1]);ctx.rotate(f[k+2]*Math.PI/180);ctx.scale(f[k+3]*s.width,f[k+4]*s.height);ctx.beginPath();ctx.moveTo(...h[0]);for(const v of h.slice(1))ctx.lineTo(...v);ctx.closePath();ctx.fill();ctx.restore();}
  ctx.restore();}
 if(fx.dust>=0&&fx.dust<1){let loX=Infinity,hiX=-Infinity,loY=Infinity,hiY=-Infinity;
  for(let j=0;j<rig.slots.length;j++){const s=rig.slots[j],k=j*5;if(f[k+3]<.001)continue;if(/sword|staff|axe|hammer|mace|spear|shield|bow|crossbow|book|weapon|pack|satchel/i.test(s.name))continue;const w=s.width*f[k+3],h=s.height*f[k+4];loX=Math.min(loX,f[k]-w*.35);hiX=Math.max(hiX,f[k]+w*.35);loY=Math.min(loY,f[k+1]-h*.4);hiY=Math.max(hiY,f[k+1]+h*.4);}
  const size=Math.max(60,Number.isFinite(hiY-loY)?hiY-loY:150),cx=Number.isFinite(loX+hiX)?(loX+hiX)/2:0,cy=Number.isFinite(loY+hiY)?(loY+hiY)/2:75,t=fx.dust;
  ctx.save();for(let j=0;j<32;j++){const q=(j*37%101)/100,r=(j*53+17)%103/102;ctx.globalAlpha=Math.max(0,Math.min(1,(1-t)*(1.2+q*.7)));ctx.fillStyle=`rgb(${230+Math.round(q*25)},${225+Math.round(q*25)},${218+Math.round(q*25)})`;ctx.beginPath();ctx.arc(cx+(q-.5)*size*.52+(q-.5)*size*.95*t,cy+(r-.5)*size*.83+size*(.12+r*.4)*t,Math.max(.45,size*(.009+q*.012)*(1-.65*t)),0,Math.PI*2);ctx.fill();}ctx.restore();}
}
function drawBowAim(rig,f,motion,p){
 if(!rig.rangedBowVisual||!['attack','attack_heavy'].includes(motion)||p<.13||p>=.56)return;
 const j=rig.slots.findIndex(s=>s.name==='bow');if(j<0)return;const k=j*5,r=f[k+2]*Math.PI/180,co=Math.cos(r),si=Math.sin(r),x=f[k]-.97656*co+6.52695*si,y=f[k+1]-.97656*si-6.52695*co;
 const u=Math.max(0,Math.min(1,(p-.15)/.32)),draw=u*u*(3-2*u),heavy=motion==='attack_heavy';let tail=x-13-(heavy?17:12)*draw,ty=y;
 const hand=rig.bowDrawHand;if(hand){const j=rig.slots.findIndex(s=>s.name===hand.slot);if(j>=0){const k=j*5,s=rig.slots[j],r=f[k+2]*Math.PI/180,hx=hand.x*s.width*f[k+3],hy=hand.y*s.height*f[k+4];tail=f[k]+hx*Math.cos(r)-hy*Math.sin(r);ty=f[k+1]+hx*Math.sin(r)+hy*Math.cos(r);}}
 if(hand){const s=rig.slots[j],tip=(u,v)=>[f[k]+co*u*s.width-si*v*s.height,f[k+1]+si*u*s.width+co*v*s.height];ctx.save();ctx.globalAlpha=Math.min(1,(p-.13)/.07);ctx.strokeStyle='#b8ab91';ctx.lineWidth=.38;ctx.beginPath();ctx.moveTo(...tip(.46,.48));ctx.lineTo(tail,ty);ctx.lineTo(...tip(-.47,-.48));ctx.stroke();ctx.restore();}
 const len=heavy?48:43;ctx.save();ctx.translate(tail,ty);ctx.rotate(Math.atan2(y-ty,x-tail));ctx.globalAlpha=Math.min(1,(p-.13)/.07);ctx.strokeStyle='#ae916a';ctx.lineWidth=.9;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(len-4,0);ctx.stroke();ctx.fillStyle='#d3d8d8';ctx.beginPath();ctx.moveTo(len,0);ctx.lineTo(len-5,1.65);ctx.lineTo(len-4,0);ctx.lineTo(len-5,-1.65);ctx.closePath();ctx.fill();ctx.fillStyle='#beb299';ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(0,1.5);ctx.lineTo(5,.6);ctx.lineTo(5,-.6);ctx.lineTo(0,-1.5);ctx.closePath();ctx.fill();ctx.restore();
}

  const extent=rigExtent(rig);let motion=Object.hasOwn(rig.animations,request.motionName)?request.motionName:'idle',elapsed=0,last=0,raf=0,alive=true;
  function draw(){const w=canvas.width,h=canvas.height,p=Math.min(1,elapsed/rig.animations[motion].duration),f=poseAt(rig.animations[motion],p),fx=motion==='death'&&rig.deathStyle==='recoil-dissolve'?deathVisualAt(p):null;
   ctx.clearRect(0,0,w,h);const scale=Math.min(w/Math.max(1,extent.x*2),h/Math.max(1,extent.high-extent.low));ctx.save();ctx.translate(w/2,(h+scale*(extent.high+extent.low))/2);ctx.scale(scale,-scale);
   for(let j=0;j<rig.slots.length;j++){const s=rig.slots[j],k=j*5;if(f[k+3]<.001)continue;ctx.save();if(fx)ctx.globalAlpha=fx.opacity;ctx.translate(f[k],f[k+1]);ctx.rotate(f[k+2]*Math.PI/180);ctx.scale(f[k+3],-f[k+4]);ctx.drawImage(images[j],-s.width/2,-s.height/2,s.width,s.height);ctx.restore();}drawBowAim(rig,f,motion,p);if(fx)deathOverlay(rig,f,fx);ctx.restore();
  }
  function resize(w,h){canvas.width=Math.max(1,Math.min(1024,Math.round((w||240)*Math.min(2,devicePixelRatio||1))));canvas.height=Math.max(1,Math.min(1024,Math.round((h||320)*Math.min(2,devicePixelRatio||1))));draw();}
  function tick(now){if(!alive||!current())return;try{if(last){elapsed+=Math.min(.25,(now-last)/1000)*.5;const a=rig.animations[motion];if(motion==='idle'||motion==='move')elapsed%=a.duration;else if(elapsed>=a.duration&&motion!=='death'&&motion!=='withdraw'){motion='idle';elapsed=0;}}last=now;draw();raf=requestAnimationFrame(tick);}catch(e){fail(e.message);}}
  resize(host.clientWidth,host.clientHeight);raf=requestAnimationFrame(tick);return {resize,dispose(){alive=false;cancelAnimationFrame(raf);canvas.remove();}};
 }});
})();
