// Same interpolation and draw order as CocosBattleCutout.ts; no combat logic.
export function validateRig(rig, actor) {
  const fail=()=>{throw Error('资源结构不符合 Cutout 合同: '+actor.actor)};
  if(rig?.version!==1||rig.hero!==actor.actor||!Array.isArray(rig.slots)||rig.slots.length!==actor.parts||rig.slots.length<1||rig.slots.length>32||!rig.animations)fail();
  const names=new Set();for(const s of rig.slots){if(!/^[a-zA-Z0-9_]+$/.test(s.name)||names.has(s.name)||![s.width,s.height].every(v=>Number.isFinite(v)&&v>0&&v<512))fail();names.add(s.name);}
  const motions=Object.values(rig.animations);if(motions.length!==actor.motions||motions.reduce((n,m)=>n+(m.frames?.length||0),0)!==actor.frames)fail();
  for(const a of motions)if(!Number.isFinite(a.duration)||a.duration<=0||a.duration>5||!Array.isArray(a.frames)||a.frames.length<2||a.frames.length>400||a.frames.some(f=>!Array.isArray(f)||f.length!==rig.slots.length*5||f.some(v=>!Number.isFinite(v))))fail();
  return rig;
}
export function poseAt(animation,progress){
  const frames=animation.frames,p=Math.max(0,Math.min(1,progress))*(frames.length-1),i=Math.floor(p),q=p-i,a=frames[i],b=frames[Math.min(i+1,frames.length-1)];
  return a.map((v,k)=>k%5===2?v+(((b[k]-v+540)%360)-180)*q:v+(b[k]-v)*q);
}
// Rotation-invariant conservative bounds, also safe between sampled frames.
export function rigExtent(rig){let x=0,low=0,high=0;for(const a of Object.values(rig.animations))for(const f of a.frames)for(let j=0;j<rig.slots.length;j++){
  const s=rig.slots[j],k=j*5,r=Math.hypot(s.width*f[k+3],s.height*f[k+4])/2;
  x=Math.max(x,Math.abs(f[k])+r);low=Math.min(low,f[k+1]-r);high=Math.max(high,f[k+1]+r);
}return {x,low,high};}
