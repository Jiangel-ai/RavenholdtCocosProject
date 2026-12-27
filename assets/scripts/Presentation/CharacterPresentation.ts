/** S3-4: rendering-only contract. No account, battle, or dialogue progression writes. */
export type PresentationKind='static'|'spine'|'live2d'|'cutout';
export type PresentationSlot='story'|'detail'|'battle';
export interface PresentationProfile {
 kind:PresentationKind;
 /** resources-relative source file, not an external URL. Adapter resolves its dependencies. */
 model?:string;
 defaultMotion?:string;
 expressions?:Record<string,string>;
 motions?:Record<string,string>;
}
export interface CharacterPresentationEntry {
 id:string;
 /** Exact legacy portrait paths; never guess identity from a display name. */
 legacyPortraits:string[];
 slots:Partial<Record<PresentationSlot,PresentationProfile>>;
}
export interface PresentationRegistry {version:1;characters:CharacterPresentationEntry[];}
export interface PresentationRequest {
 characterId?:string;slot:PresentationSlot;fallback:string;
 expression?:string;motion?:string;speaking?:boolean;dimmed?:boolean;
}
export interface DynamicRequest extends PresentationRequest {
 characterId:string;profile:PresentationProfile & {kind:'spine'|'live2d'|'cutout';model:string};
 expressionName?:string;motionName?:string;
}
export interface PresentationHandle {dispose():void;resize?(width:number,height:number):void;tick?(dt:number):void;}
export interface PresentationAdapter<Host> {
 /** Resolve only after first frame is ready. On failure clean up any non-node resources. */
 mount(host:Host,request:DynamicRequest,isCurrent:()=>boolean):PresentationHandle|Promise<PresentationHandle>;
}
const own=(o:object,k:string)=>Object.prototype.hasOwnProperty.call(o,k);
const key=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<=220&&/^[a-zA-Z0-9_\-\u4e00-\u9fff./]+$/.test(s)&&s.split('/').every(p=>p&&p!=='.'&&p!=='..');
const name=(s:unknown):s is string=>typeof s==='string'&&s.trim().length>0&&s.length<=128&&!/[\x00-\x1f]/.test(s);
const mapped=(map:Record<string,string>|undefined,id:string|undefined)=>id&&map&&own(map,id)&&name(map[id])?map[id]:id;
export function resolvePresentation(registry:unknown,request:PresentationRequest):DynamicRequest|null {
 const r=registry as Partial<PresentationRegistry>|null;
 if(r?.version!==1||!Array.isArray(r.characters))return null;
 const entries=r.characters.filter(c=>c&&typeof c.id==='string'&&(request.characterId?c.id===request.characterId:Array.isArray(c.legacyPortraits)&&c.legacyPortraits.includes(request.fallback)));
 if(entries.length!==1)return null;
 const c=entries[0],p=c.slots&&own(c.slots,request.slot)?c.slots[request.slot]:undefined;
 if(!p||(p.kind!=='spine'&&p.kind!=='live2d'&&p.kind!=='cutout')||!key(p.model))return null;
 if(p.kind==='cutout'&&!/^ravenholdt\/battle-cutout-characters\/[a-z][a-z0-9_]*\/rig\.json$/.test(p.model))return null;
 if(p.kind==='spine'&&!/\.(json|skel)$/i.test(p.model)||p.kind==='live2d'&&!/\.model3\.json$/i.test(p.model))return null;
 if(p.kind==='cutout'&&request.motion==='static')return null;
 const motion=request.motion||(request.speaking?'talk':undefined)||p.defaultMotion||'idle';
 return {...request,characterId:c.id,profile:{...p,kind:p.kind,model:p.model},expressionName:mapped(p.expressions,request.expression),motionName:mapped(p.motions,motion)};
}
/** Owns a single dynamic mount; stale asynchronous completions are disposed, never shown. */
export class PresentationSession<Host> {
 private alive=true;private started=false;private handle?:PresentationHandle;private size?:[number,number];
 constructor(private readonly host:Host,private readonly showDynamic:(visible:boolean)=>void,private readonly removeHost:()=>void){}
 async start(adapter:PresentationAdapter<Host>,request:DynamicRequest):Promise<boolean>{
  if(!this.alive||this.started)return false;this.started=true;
  try{
   const h=await adapter.mount(this.host,request,()=>this.alive);
   if(!this.alive){try{h.dispose();}catch{}return false;}
   this.handle=h;
   if(this.size)h.resize?.(...this.size);
   this.showDynamic(true);return true;
  }catch{this.dispose();return false;}
 }
 resize(w:number,h:number):void{this.size=[w,h];try{this.handle?.resize?.(w,h);}catch{this.dispose();}}
 tick(dt:number):void{if(this.alive){try{this.handle?.tick?.(dt);}catch{this.dispose();}}}
 dispose():void{if(!this.alive)return;this.alive=false;try{this.showDynamic(false);}catch{}try{this.handle?.dispose();}catch{}this.handle=undefined;try{this.removeHost();}catch{}}
}
