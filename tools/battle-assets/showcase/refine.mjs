// DEV1212: bounded preview-only local offsets. No rig/texture/authority mutation.
import {worldHulls,diagnose} from './visual.mjs';
// Shaft centerline endpoints in normalized texture coordinates (x right, y up),
// manually selected on the actual three axe.png images; blade/head excluded.
export const shafts=Object.freeze({
 greymoor_infantry:[[.035,.245],[.374,-.395]],
 ember_axe_hunter:[[-.418,-.203],[.261,.025]],
 ossuary_sentinel:[[-.190,.192],[-.359,-.371]],
});
export const seams=Object.freeze({marena:'coat_back',crimson_duelist:'coat_back',hector:'coat_l',greymoor:'coat_r'});
const gripMotions=new Set(['attack','attack_heavy','guard']);
const bounds=h=>[Math.min(...h.map(p=>p[0])),Math.min(...h.map(p=>p[1])),Math.max(...h.map(p=>p[0])),Math.max(...h.map(p=>p[1]))];
const gap=(a,b)=>Math.hypot(Math.max(0,a[0]-b[2],b[0]-a[2]),Math.max(0,a[1]-b[3],b[1]-a[3]));
const shift=(b,x,y)=>[b[0]+x,b[1]+y,b[2]+x,b[3]+y];
const axis=(a,b,c,d)=>b<c?c-b:a>d?d-a:0;
function slotPoint(rig,f,i,p){const s=rig.slots[i],k=i*5,c=Math.cos(f[k+2]*Math.PI/180),t=Math.sin(f[k+2]*Math.PI/180),x=p[0]*s.width*f[k+3],y=p[1]*s.height*f[k+4];return [f[k]+c*x-t*y,f[k+1]+t*x+c*y];}
function nearest(p,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],q=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)));return [a[0]+dx*q,a[1]+dy*q];}
export function shaftInfo(rig,f,actor){const points=shafts[actor];if(!points)return null;const i=rig.slots.findIndex(s=>s.name==='axe'),j=rig.slots.findIndex(s=>s.name==='hand_l');if(i<0||j<0)return null;const [a,b]=points.map(p=>slotPoint(rig,f,i,p)),hand=[f[j*5],f[j*5+1]],target=nearest(hand,a,b);return {a,b,hand,target,distance:Math.hypot(target[0]-hand[0],target[1]-hand[1])};}
export function refinePreview(rig,raw,record,actor,motion,enabled){const f=raw.slice(),idx=new Map(rig.slots.map((s,i)=>[s.name,i])),before=shaftInfo(rig,raw,actor);let gripShift=0,seamShift=0,seamBefore=0,seamAfter=0,elbowBefore=0,elbowAfter=0;const coat=seams[actor];
 if(!record||(!before&&!coat))return {frame:f,gripShift,seamShift,before,after:before,seamBefore,seamAfter,elbowBefore,elbowAfter};
 const boxes=worldHulls(rig,raw,record).map(bounds);
 if(before&&gripMotions.has(motion)){const h=idx.get('hand_l'),fore=idx.get('forearm_l'),upper=idx.get('upper_l');if(h!==undefined&&fore!==undefined&&upper!==undefined){elbowBefore=gap(boxes[upper],boxes[fore]);elbowAfter=elbowBefore;const d=before.distance,limit=Math.min(4,rig.slots[h].width*.4),dx=before.target[0]-before.hand[0],dy=before.target[1]-before.hand[1];if(enabled&&d>1e-8){const cap=Math.min(1,limit/d);let lo=0,hi=cap;const allowed=t=>gap(boxes[upper],shift(boxes[fore],dx*t,dy*t))<=elbowBefore+.35; if(allowed(cap))lo=cap;else for(let n=0;n<24;n++){const mid=(lo+hi)/2;if(allowed(mid))lo=mid;else hi=mid;}
 for(const i of [h,fore]){f[i*5]+=dx*lo;f[i*5+1]+=dy*lo;}gripShift=d*lo;elbowAfter=gap(boxes[upper],shift(boxes[fore],dx*lo,dy*lo));}}}
 if(coat){const a=idx.get('torso'),b=idx.get(coat);if(a!==undefined&&b!==undefined){const A=boxes[a],B=boxes[b],dx=axis(B[0],B[2],A[0],A[2]),dy=axis(B[1],B[3],A[1],A[3]);seamBefore=Math.hypot(dx,dy);seamAfter=seamBefore;if(enabled&&seamBefore>1e-8){const q=Math.min(1,4/seamBefore);f[b*5]+=dx*q;f[b*5+1]+=dy*q;seamShift=seamBefore*q;seamAfter=gap(A,shift(B,dx*q,dy*q));}}}
 return {frame:f,gripShift,seamShift,before,after:shaftInfo(rig,f,actor),seamBefore,seamAfter,elbowBefore,elbowAfter};
}
// Fixed padding avoids camera jumps when toggling these offsets (up to four units).
export function refineExtent(e){return {x:e.x+4,low:e.low-4,high:e.high+4};}
