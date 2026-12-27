import {JsonAsset,Node,resources,Sprite,UIOpacity,UITransform} from 'cc';
import {CocosBattleCutout,loadCutout,cutoutPath} from '../BattleView/presentation/CocosBattleCutout';
import {PresentationAdapter,PresentationRequest,PresentationSession,resolvePresentation} from './CharacterPresentation';
/** Register only after the corresponding SDK has been initialized. No SDK bundled in S3-4. */
const adapters=new Map<'spine'|'live2d',PresentationAdapter<Node>>();
export function registerCharacterAdapter(kind:'spine'|'live2d',adapter:PresentationAdapter<Node>):()=>void{
 adapters.set(kind,adapter);return ()=>{if(adapters.get(kind)===adapter)adapters.delete(kind);};
}
export function loadPresentationRegistry():Promise<unknown>{
 
 return new Promise(resolve=>{try{resources.load('story/character_presentations',JsonAsset,(err,asset)=>resolve(err||!asset?null:asset.json));}catch{resolve(null);}});
}
/** Attach to an existing static sprite node, preserving its layout, opacity and snapshot path. */
export function attachCharacterPresentation(node:Node,request:PresentationRequest,registry:Promise<unknown>):{dispose():void;resize(w:number,h:number):void;tick(dt:number):void}{
 let alive=true;let session:PresentationSession<Node>|undefined;let size:[number,number]|undefined;
 void registry.then(raw=>{
  if(!alive||!node.isValid)return;
  const resolved=resolvePresentation(raw,request);if(!resolved)return;
  const adapter=resolved.profile.kind==='cutout'?cutoutAdapter:adapters.get(resolved.profile.kind);if(!adapter)return;
  const sprite=node.getComponent(Sprite) as (Sprite & {enabled:boolean})|null;if(!sprite)return;
  const host=new Node('DynamicCharacterPresentation');host.layer=node.layer;node.addChild(host);
  const transform=host.addComponent(UITransform);const opacity=host.addComponent(UIOpacity);opacity.opacity=0;
  session=new PresentationSession(host,visible=>{if(node.isValid)sprite.enabled=!visible;if(host.isValid)opacity.opacity=visible?255:0;},()=>{if(host.isValid)host.destroy();});
  if(size){transform.setContentSize(...size);session.resize(...size);}
  void session.start(adapter,resolved);
 }).catch(()=>{session?.dispose();});
 return {dispose(){alive=false;session?.dispose();},tick(dt){session?.tick(dt);},resize(w,h){size=[w,h];if(session){const host=node.children.find(c=>c.name==='DynamicCharacterPresentation');host?.getComponent(UITransform)?.setContentSize(w,h);session.resize(w,h);}}};
}

/** Approved sampled Cutouts use the battle renderer; no external SDK is needed. */
const cutoutAdapter:PresentationAdapter<Node>={mount(host,request,current){
 return new Promise((resolve,reject)=>{
  const path=cutoutPath(request.profile.model);if(!path){reject(Error('Unknown Cutout'));return;}
  loadCutout(path,['idle','move','attack','attack_heavy','cast','hit','hit_heavy','displaced','guard','reaction','heal','status','death','spawn','withdraw','interact'],()=>current()&&host.isValid,(rig,frames,reason)=>{
   if(!rig){reject(Error(reason||'Cutout load failed'));return;}
   const root=new Node('StoryCutout');root.layer=host.layer;host.addChild(root);
   const retained:typeof frames=[];let actor:CocosBattleCutout|undefined,disposed=false;
   const dispose=()=>{if(disposed)return;disposed=true;actor?.dispose();if(root.isValid)root.destroy();for(const f of retained)try{f.decRef?.();}catch{}};
   try{
    for(const f of frames)if(f.addRef&&f.decRef){f.addRef();retained.push(f);}
    actor=new CocosBattleCutout(root,rig,frames);const motion=actor.findAnimation(request.motionName||'')?request.motionName!:'idle';
    const loop=motion==='idle'||motion==='move';actor.setAnimation(0,motion,loop);let elapsed=0,active=motion;
    // Stable framing based on all authored poses, so a strike never changes the figure scale.
    let x=0,lo=0,hi=0;for(const a of Object.values(rig.animations))for(const f of a.frames)for(let j=0;j<rig.slots.length;j++){
     const s=rig.slots[j],k=j*5;if(f[k+3]<.001)continue;const radius=Math.hypot(s.width*f[k+3],s.height*f[k+4])/2;x=Math.max(x,Math.abs(f[k])+radius);lo=Math.min(lo,f[k+1]-radius);hi=Math.max(hi,f[k+1]+radius);
    }
    resolve({dispose,resize(w,h){const scale=Math.min(w/Math.max(1,2*x),h/Math.max(1,hi-lo));if(Number.isFinite(scale)&&scale>0){root.setScale(scale,scale);root.setPosition(0,-(hi+lo)*scale/2);}},tick(dt){
     if(disposed||!actor||!current())return;const a=rig.animations[active],step=Math.max(0,Math.min(.25,dt))*.5;elapsed+=step;
     if(loop||active==='idle')elapsed%=a.duration;
     else if(elapsed>=a.duration&&active!=='death'&&active!=='withdraw'){active='idle';elapsed=0;actor.setAnimation(0,'idle',true);}
     actor.seekReviewProgress(Math.min(1,elapsed/rig.animations[active].duration));
    }});
   }catch(e){dispose();reject(e);}
  });
 });
}};
