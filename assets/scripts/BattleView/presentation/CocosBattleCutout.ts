import { JsonAsset, Node, resources, Sprite, SpriteFrame, UITransform, UIOpacity, Graphics, Color } from 'cc';
import { NEW_ACTOR_ART_IDS } from './GothicBattleArt';
import { GROUND_PROFILES, type GroundProfile } from './CocosBattleGroundingData';
import type { BattleSpineSkeleton } from './BattleSpineMotionAdapter';

/** Same authored Spine timelines sampled offline. This renderer uses standard Cocos sprites, not sp.Skeleton. */
export interface CutoutRig {
    version: 1; hero: string;
    slots: {name:string;width:number;height:number}[];
    animations: Record<string,{duration:number;frames:number[][]}>;
    deathStyle?:'recoil-dissolve';
    rangedBowVisual?:boolean;
    bowDrawHand?:{slot:string;x:number;y:number};
    /** Optional source alpha convex hulls in normalized, Y-up part coordinates. */
    flashHulls?:number[][][];
}
export function cutoutPath(model:string):string|null {
    const added=/^(ravenholdt\/battle-cutout-characters\/([a-z][a-z0-9_]*))\/rig\.json$/.exec(model);
    if(added&&NEW_ACTOR_ART_IDS.includes(added[2]))return added[1];
    const enemy=/^(ravenholdt\/battle-cutout-dev1169\/(?:enemy|bandit_leader|archer|pursuer|driver))\/rig\.json$/.exec(model);
    if(enemy)return enemy[1];
    const m=/^ravenholdt\/battle-spine-dev(1163|1164)\/(lorn|elia|kai|veil)\/\2\.json$/.exec(model);
    return m && (m[2]==='lorn')===(m[1]==='1163') ? 'ravenholdt/battle-cutout-dev1168/'+m[2] : null;
}
export function validateCutout(raw:unknown,hero:string,motions:readonly string[]):CutoutRig {
    const r=raw as CutoutRig;
    if(r?.version!==1||r.hero!==hero||!Array.isArray(r.slots)||r.slots.length<1||r.slots.length>32||!r.animations)throw Error('CUTOUT_RIG_INVALID');
    const names=new Set<string>();
    for(const s of r.slots){if(!/^[a-zA-Z0-9_]+$/.test(s.name)||names.has(s.name)||![s.width,s.height].every(n=>Number.isFinite(n)&&n>0&&n<512))throw Error('CUTOUT_SLOT_INVALID');names.add(s.name);}
    for(const name of motions){const a=r.animations[name];if(!a||!Number.isFinite(a.duration)||a.duration<=0||a.duration>5||!Array.isArray(a.frames)||a.frames.length<2||a.frames.length>400||a.frames.some(f=>!Array.isArray(f)||f.length!==r.slots.length*5||f.some(v=>!Number.isFinite(v))))throw Error('CUTOUT_MOTION_INVALID '+name);}
    if(r.bowDrawHand!==undefined&&(!names.has(r.bowDrawHand.slot)||![r.bowDrawHand.x,r.bowDrawHand.y].every(v=>Number.isFinite(v)&&Math.abs(v)<=1)))throw Error('CUTOUT_BOW_HAND_INVALID');
    if(r.deathStyle!==undefined&&r.deathStyle!=='recoil-dissolve')throw Error('CUTOUT_DEATH_STYLE_INVALID');
    if(r.flashHulls!==undefined&&(!Array.isArray(r.flashHulls)||r.flashHulls.length!==r.slots.length||r.flashHulls.some(h=>!Array.isArray(h)||h.length<3||h.length>512||h.some(v=>!Array.isArray(v)||v.length!==2||v.some(n=>!Number.isFinite(n)||Math.abs(n)>.501)))))throw Error('CUTOUT_FLASH_HULL_INVALID');
    return r;
}
/** DEV1213: exact support hulls, only enabled for individually approved new Cutouts.
 * The fingerprint detects stale rig geometry, not tampering. PNG hashes are checked offline.
 * Never changes the actor root, action clock, original frame arrays or battle state. */
export function resolveGroundProfile(rig:CutoutRig,approved:boolean):GroundProfile|null {
    if(approved!==true||!NEW_ACTOR_ART_IDS.includes(rig.hero)||!Object.prototype.hasOwnProperty.call(GROUND_PROFILES,rig.hero))return null;
    const p=GROUND_PROFILES[rig.hero],death=rig.animations.death;if(!death)return null;
    const text=JSON.stringify([rig.hero,rig.slots.map(s=>[s.name,s.width,s.height]),death.duration,death.frames]);
    let h=2166136261;for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619);
    return (h>>>0).toString(16).padStart(8,'0')===p.fingerprint?p:null;
}
export function deathGroundOffset(rig:CutoutRig,profile:GroundProfile|null,motion:string,progress:number,a:number[],b:number[],q:number):number {
    if(!profile||motion!=='death'||!Number.isFinite(progress)||progress<=.55)return 0;
    const u=Math.max(0,Math.min(1,(progress-.55)/.45));let floor=Infinity;
    const lerp=(k:number)=>a[k]+(b[k]-a[k])*q;
    for(const points of profile.support){
        const j=points[0],k=j*5,s=rig.slots[j];
        const rad=(a[k+2]+(((b[k+2]-a[k+2]+540)%360)-180)*q)*Math.PI/180;
        const x= s.width*lerp(k+3)*Math.sin(rad),y=s.height*lerp(k+4)*Math.cos(rad),cy=lerp(k+1);
        for(let i=1;i<points.length;i+=2)floor=Math.min(floor,cy+x*points[i]+y*points[i+1]);
    }
    return Number.isFinite(floor)?-floor*u*u*(3-2*u):0;
}
/** Recoil peak is baked at ~20%; 0.23 leaves 1–2 display frames of hold
 * at 60 Hz / normal (.5x) speed. All phases are seekable and deterministic. */
export function deathVisualAt(progress:number):{opacity:number;flash:number;dust:number} {
    const p=Math.max(0,Math.min(1,progress));
    return {opacity:Math.max(0,Math.min(1,(.73-p)/.42)),
        flash:p>=.23&&p<.31?Math.min(1,(.31-p)/.035):0,
        dust:p>=.73?Math.min(1,(p-.73)/.27):-1};
}
/** No texture or particle-system asset needed; particles stay outside the fading body. */
export function drawDeathDust(g:Graphics,t:number,cx:number,cy:number,size:number):void {
    if(t<0||t>=1)return;
    for(let j=0;j<32;j++){
        const q=((j*37)%101)/100, r=((j*53+17)%103)/102;
        const life=Math.max(0,Math.min(1,(1-t)*(1.2+q*.7)));
        const x=cx+(q-.5)*size*.52+(q-.5)*size*.95*t;
        const y=cy+(r-.5)*size*.83+size*(.12+r*.4)*t;
        g.fillColor=new Color(230+Math.round(q*25),225+Math.round(q*25),218+Math.round(q*25),Math.round(255*life));
        g.circle(x,y,Math.max(.45,size*(.009+q*.012)*(1-.65*t)));g.fill();
    }
}
type Frame=SpriteFrame & {addRef?():unknown;decRef?():unknown};
export class CocosBattleCutout implements BattleSpineSkeleton {
    paused=false; timeScale=1;
    private name='idle'; private loop=true; private elapsed=0;
    private readonly nodes:Node[]=[]; private released=false;
    private deathGraphics:Graphics|null=null;
    private bowGraphics:Graphics|null=null;
    private deathOpacities:UIOpacity[]=[];
    private readonly groundProfile:GroundProfile|null;
    constructor(private readonly root:Node,private readonly rig:CutoutRig,private readonly frames:Frame[],deathGroundingApproved=false){
        this.groundProfile=resolveGroundProfile(rig,deathGroundingApproved);
        for(let i=0;i<rig.slots.length;i++){
            const slot=rig.slots[i],n=new Node('RigPart_'+slot.name);n.layer=root.layer;root.addChild(n);
            const t=n.addComponent(UITransform),s=n.addComponent(Sprite) as Sprite & {trim?:boolean};
            s.sizeMode=Sprite.SizeMode.CUSTOM;s.trim=false;s.spriteFrame=frames[i];t.setContentSize(slot.width,slot.height);this.nodes.push(n);
        }
    }
    findAnimation(name:string):unknown{return Object.prototype.hasOwnProperty.call(this.rig.animations,name)?this.rig.animations[name]:null;}
    setAnimation(_track:number,name:string,loop:boolean):unknown{
        if(!this.findAnimation(name))throw Error('CUTOUT_MOTION_MISSING');this.name=name;this.loop=loop;this.elapsed=0;this.pose(0);return true;
    }
    /** Isolated DEV1220 inspector: seek every motion, including idle, without authority callbacks. */
    seekReviewProgress(progress:number):void{if(Number.isFinite(progress))this.pose(Math.max(0,Math.min(1,progress)));}
    /** Event progress drives action poses; idle uses elapsed time. No animation callback can mutate authority. */
    seekProgress(progress:number):void{if(!this.paused&&this.name!=='idle')this.pose(Math.max(0,Math.min(1,progress)));}
    tick(dt:number):void{if(this.released||this.paused||this.name!=='idle')return;const a=this.rig.animations[this.name];this.elapsed=(this.elapsed+Math.max(0,Math.min(.25,dt))*this.timeScale)%a.duration;this.pose(this.elapsed/a.duration);}
    private resetDeathEffect():void {
        if(this.deathGraphics){
            const n=this.deathGraphics.node;if(n?.isValid){n.active=false;n.destroy();}
            this.deathGraphics=null;
        }
        for(const o of this.deathOpacities)o.opacity=255;
        this.deathOpacities=[];
    }
    private drawDeathEffect(progress:number,a:number[],b:number[],q:number,ground:number):void {
        const v=deathVisualAt(progress);
        if(!this.deathGraphics){
            const n=new Node('DeathFlashAndDust');n.layer=this.root.layer;this.root.addChild(n);n.addComponent(UITransform);this.deathGraphics=n.addComponent(Graphics);
            this.deathOpacities=this.nodes.map(n=>n.getComponent(UIOpacity)??n.addComponent(UIOpacity));
        }
        for(const o of this.deathOpacities)o.opacity=Math.round(v.opacity*255);
        const g=this.deathGraphics;g.clear();
        const lerp=(k:number)=>a[k]+(b[k]-a[k])*q;
        let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
        for(let j=0;j<this.rig.slots.length;j++){
            const s=this.rig.slots[j],k=j*5,x=lerp(k),y=lerp(k+1)+ground;if(lerp(k+3)<.001)continue;
            const angle=(a[k+2]+(((b[k+2]-a[k+2]+540)%360)-180)*q)*Math.PI/180;
            const co=Math.cos(angle),si=Math.sin(angle),w=s.width*lerp(k+3),h=s.height*lerp(k+4);
            if(!/sword|staff|axe|hammer|mace|spear|shield|bow|crossbow|book|weapon|pack|satchel/i.test(s.name)){
                minX=Math.min(minX,x-w*.35);maxX=Math.max(maxX,x+w*.35);minY=Math.min(minY,y-h*.4);maxY=Math.max(maxY,y+h*.4);
            }
            if(v.flash<=0)continue;
            const hull=this.rig.flashHulls?.[j]??Array.from({length:12},(_,i)=>[.48*Math.cos(i*Math.PI/6),.48*Math.sin(i*Math.PI/6)]);
            g.fillColor=new Color(255,255,255,Math.round(255*v.flash));
            hull.forEach(([u,z],i)=>{const px=x+co*u*w-si*z*h,py=y+si*u*w+co*z*h;if(i===0)g.moveTo(px,py);else g.lineTo(px,py);});
            const [u,z]=hull[0];g.lineTo(x+co*u*w-si*z*h,y+si*u*w+co*z*h);g.fill();
        }
        const size=Math.max(60,Number.isFinite(maxY-minY)?maxY-minY:150);
        drawDeathDust(g,v.dust,Number.isFinite(minX+maxX)?(minX+maxX)/2:0,Number.isFinite(minY+maxY)?(minY+maxY)/2:75,size);
    }
    /** Visual-only nocked arrow; the battle director owns the released projectile. */
    private drawBowAim(progress:number,a:number[],b:number[],q:number):void {
        const enabled=this.rig.rangedBowVisual===true&&(this.name==='attack'||this.name==='attack_heavy')&&progress>=.13&&progress<.56;
        if(!enabled){if(this.bowGraphics)this.bowGraphics.clear();return;}
        const j=this.rig.slots.findIndex(s=>s.name==='bow');if(j<0)return;
        if(!this.bowGraphics){const n=new Node('BowNockedArrow');n.layer=this.root.layer;this.root.addChild(n);n.addComponent(UITransform);this.bowGraphics=n.addComponent(Graphics);}
        const g=this.bowGraphics;g.clear();
        const k=j*5,r=(a[k+2]+(((b[k+2]-a[k+2]+540)%360)-180)*q)*Math.PI/180,co=Math.cos(r),si=Math.sin(r);
        const x=a[k]+(b[k]-a[k])*q-.97656*co+6.52695*si,y=a[k+1]+(b[k+1]-a[k+1])*q-.97656*si-6.52695*co;
        const u=Math.max(0,Math.min(1,(progress-.15)/.32)),draw=u*u*(3-2*u),heavy=this.name==='attack_heavy';
        let tail=x-13-(heavy?17:12)*draw,ty=y;
        const hand=this.rig.bowDrawHand;
        if(hand){const j=this.rig.slots.findIndex(s=>s.name===hand.slot);if(j>=0){const k=j*5,slot=this.rig.slots[j],lerp=(i:number)=>a[i]+(b[i]-a[i])*q,rad=(a[k+2]+(((b[k+2]-a[k+2]+540)%360)-180)*q)*Math.PI/180;
            const hx=hand.x*slot.width*lerp(k+3),hy=hand.y*slot.height*lerp(k+4);tail=lerp(k)+hx*Math.cos(rad)-hy*Math.sin(rad);ty=lerp(k+1)+hx*Math.sin(rad)+hy*Math.cos(rad);
        }}
        const angle=Math.atan2(y-ty,x-tail),dx=Math.cos(angle),dy=Math.sin(angle),len=heavy?48:43,alpha=Math.round(255*Math.min(1,(progress-.13)/.07));
        const point=(u:number,v:number):[number,number]=>[tail+u*dx-v*dy,ty+u*dy+v*dx];
        const poly=(points:number[][],color:Color)=>{g.fillColor=color;points.forEach(([u,v],i)=>{const [px,py]=point(u,v);if(i===0)g.moveTo(px,py);else g.lineTo(px,py);});const [px,py]=point(points[0][0],points[0][1]);g.lineTo(px,py);g.fill();};
        if(hand){
            const bs=this.rig.slots[j],cx=a[k]+(b[k]-a[k])*q,cy=a[k+1]+(b[k+1]-a[k+1])*q;
            const stringTip=(u:number,v:number):[number,number]=>[cx+co*u*bs.width-si*v*bs.height,cy+si*u*bs.width+co*v*bs.height];
            const stringSegment=(end:[number,number])=>{const vx=end[0]-tail,vy=end[1]-ty,dist=Math.max(.01,Math.hypot(vx,vy)),nx=-vy/dist*.19,ny=vx/dist*.19;g.fillColor=new Color(184,171,145,alpha);g.moveTo(tail+nx,ty+ny);g.lineTo(end[0]+nx,end[1]+ny);g.lineTo(end[0]-nx,end[1]-ny);g.lineTo(tail-nx,ty-ny);g.lineTo(tail+nx,ty+ny);g.fill();};
            stringSegment(stringTip(.46,.48));stringSegment(stringTip(-.47,-.48));
        }
        // Draw the nocked shaft from the actual right glove, not an approximate offset from the bow.
        poly([[0,-.45],[len-4,-.45],[len-4,.45],[0,.45]],new Color(174,145,106,alpha));
        poly([[len,0],[len-5,1.65],[len-4,0],[len-5,-1.65]],new Color(211,216,216,alpha));
        poly([[0,0],[0,1.5],[5,.6],[5,-.6],[0,-1.5]],new Color(190,178,153,alpha));
    }
    private pose(progress:number):void{
        if(this.released||!this.root.isValid)return;
        const frames=this.rig.animations[this.name].frames,p=progress*(frames.length-1),i=Math.floor(p),q=p-i,a=frames[i],b=frames[Math.min(i+1,frames.length-1)];
        const newDeath=this.name==='death'&&this.rig.deathStyle==='recoil-dissolve';
        const ground=newDeath?0:deathGroundOffset(this.rig,this.groundProfile,this.name,progress,a,b,q);
        for(let j=0;j<this.nodes.length;j++){
            const n=this.nodes[j],k=j*5,lerp=(k:number)=>a[k]+(b[k]-a[k])*q;
            n.setPosition(lerp(k),lerp(k+1)+ground);(n as Node & {angle:number}).angle=a[k+2]+(((b[k+2]-a[k+2]+540)%360)-180)*q;
            n.setScale(lerp(k+3),lerp(k+4));n.active=lerp(k+3)>.001;
        }
        if(newDeath)this.drawDeathEffect(progress,a,b,q,ground);else this.resetDeathEffect();
        this.drawBowAim(progress,a,b,q);
    }
    dispose():void{if(this.released)return;this.resetDeathEffect();if(this.bowGraphics){const n=this.bowGraphics.node;if(n?.isValid){n.active=false;n.destroy();}this.bowGraphics=null;}this.released=true;}
}
/** All parts must be ready before hiding the original sprite. Stale callbacks are ignored. */
export function loadCutout(path:string,motions:readonly string[],isCurrent:()=>boolean,done:(rig:CutoutRig|null,frames:Frame[],reason?:string)=>void):void{
    let settled=false;
    const finish=(rig:CutoutRig|null,frames:Frame[],reason?:string)=>{if(settled||!isCurrent())return;settled=true;done(rig,frames,reason);};
    try{resources.load(path+'/rig',JsonAsset,(err,asset)=>{
        if(settled||!isCurrent())return;
        if(err||!asset){finish(null,[],'rig JSON missing');return;}
        let rig:CutoutRig;try{rig=validateCutout(asset.json,path.split('/').pop()!,motions);}catch(e){finish(null,[],String(e));return;}
        const frames:Frame[]=new Array(rig.slots.length);let left=frames.length;
        for(let i=0;i<rig.slots.length;i++){
            if(settled||!isCurrent())break;
            try{resources.load(path+'/'+rig.slots[i].name+'/spriteFrame',SpriteFrame,(error,frame)=>{
                if(settled||!isCurrent())return;
                if(error||!frame||!frame.originalSize?.width||!frame.originalSize?.height){finish(null,[],'part missing: '+rig.slots[i].name);return;}
                if(frames[i])return;frames[i]=frame;if(--left===0)finish(rig,frames);
            });}catch(e){finish(null,[],String(e));}
        }
    });}catch(e){finish(null,[],String(e));}
}
