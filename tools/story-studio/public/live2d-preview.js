/* S3-5: Optional Pixi 6 + pixi-live2d-display 0.4 Cubism4 browser adapter. No remote scripts. */
(function(root){
 const filenames=['pixi.min.js','live2dcubismcore.min.js','cubism4.min.js'];
 let loading=null,registered=false,occupied=false;
 const deadline=(promise,ms,label,onLate)=>new Promise((resolve,reject)=>{let expired=false;const timer=setTimeout(()=>{expired=true;reject(Error(label+'超时'));},ms);Promise.resolve(promise).then(v=>{clearTimeout(timer);if(expired){try{onLate?.(v);}catch{}}else resolve(v);},e=>{clearTimeout(timer);if(!expired)reject(e);});});
 async function json(url,body){const r=await root.fetch(url,body===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json','X-Story-Studio':'1'},body:JSON.stringify(body)});const data=await r.json();if(!r.ok)throw Error(data.error||'本地请求失败');return data;}
 const status=()=>json('/api/presentations/live2d/runtime');
 function script(name){return new Promise((resolve,reject)=>{const el=root.document.createElement('script');const timer=setTimeout(()=>{el.remove();reject(Error('运行库加载超时：'+name+'，请刷新页面'));},10000);el.src='/live2d-runtime/'+name;el.onload=()=>{clearTimeout(timer);resolve();};el.onerror=()=>{clearTimeout(timer);el.remove();reject(Error('运行库加载失败：'+name));};root.document.head.appendChild(el);});}
 async function enable(){if(registered)return;if(loading)return loading;
  loading=(async()=>{const s=await status();if(!s.installed)throw Error('缺少本地运行库：'+s.files.filter(f=>!f.exists).map(f=>f.name).join('、'));
   if(!root.PIXI)await script(filenames[0]);if(!/^6\./.test(root.PIXI?.VERSION||''))throw Error('需要 PixiJS 6.x，刷新页面后重试');
   if(!root.Live2DCubismCore)await script(filenames[1]);if(!root.Live2DCubismCore)throw Error('Cubism Core 未就绪');
   if(!root.PIXI.live2d?.Live2DModel)await script(filenames[2]);if(typeof root.PIXI.live2d?.Live2DModel?.from!=='function')throw Error('需要 pixi-live2d-display 0.4 Cubism4 UMD');
   root.StoryPresentationPreview.register('live2d',{mount});registered=true;
  })();try{await loading;}finally{loading=null;}
 }
 function resolveMotion(groups,requested){const match=/^(.+)\/(\d+)$/.exec(requested||'');if(match&&Array.isArray(groups[match[1]])&&Number(match[2])<groups[match[1]].length)return [match[1],Number(match[2])];
  if(typeof requested==='string'){const group=Object.keys(groups).find(k=>k.toLowerCase()===requested.toLowerCase());if(group&&groups[group].length)return [group,0];}return null;}
 async function mount(host,request,isCurrent,onFailure=()=>{},signal){
  if(occupied)throw Error('同一页面暂仅允许一个 Live2D 实例（优先说话人物）');occupied=true;
  let model,app,frame=0,disposed=false,last=0,width=0,height=0,warning=[],contextLost;
  function dispose(){if(disposed)return;disposed=true;signal?.removeEventListener('abort',dispose);try{root.cancelAnimationFrame(frame);}catch{}try{app?.view.removeEventListener('webglcontextlost',contextLost);}catch{}try{if(model){app?.stage.removeChild(model);model.destroy({children:true,texture:false,baseTexture:false});}}catch{}try{app?.destroy(true,{children:true,texture:false,baseTexture:false});}catch{}occupied=false;}
  function current(){if(disposed||!isCurrent())throw Error('预览已切换');}
  function resize(w,h){if(disposed||!app||!model)return;w=Math.max(1,Math.min(2048,Math.round(w)||1));h=Math.max(1,Math.min(2048,Math.round(h)||1));if(w===width&&h===height)return;width=w;height=h;app.renderer.resize(w,h);model.scale.set(1);const bounds=model.getLocalBounds();if(!(bounds.width>0&&bounds.height>0))throw Error('模型尺寸无效');const scale=Math.min(w/bounds.width,h/bounds.height);model.scale.set(scale);model.position.set((w-bounds.width*scale)/2-bounds.x*scale,(h-bounds.height*scale)/2-bounds.y*scale);}
  signal?.addEventListener('abort',dispose,{once:true});
  try{current();const data=await deadline(json('/api/presentations/live2d/prepare',{model:request.model}),10000,'模型检查');current();const settings={...data.settings,url:new URL(data.url,root.location.href).href};
   // Disable pointer auto-interaction and shared ticker; drive rendering explicitly to catch errors.
   const loaded=await deadline(root.PIXI.live2d.Live2DModel.from(settings,{autoUpdate:false,autoInteract:false}),20000,'模型加载',m=>m.destroy({children:true,texture:false,baseTexture:false}));if(disposed||!isCurrent()){loaded.destroy({children:true,texture:false,baseTexture:false});throw Error('预览已切换');}model=loaded;current();
   const groups=settings.FileReferences.Motions||{},motion=resolveMotion(groups,request.motionName),idle=resolveMotion(groups,'idle');
   if(request.motionName&&!motion)warning.push('未找到动作 '+request.motionName);if(motion||idle){const [group,index]=motion||idle;const ok=await deadline(model.motion(group,index,3),8000,'动作加载');current();if(ok===false)warning.push('动作未启动');}
   if(request.expressionName){if((settings.FileReferences.Expressions||[]).some(e=>e.Name===request.expressionName)){const ok=await deadline(model.expression(request.expressionName),8000,'表情加载');current();if(ok===false)warning.push('表情未启动');}else warning.push('未找到表情 '+request.expressionName);}
   // Cubism runtime handles eye blink, breathing, and physics if the model supports them.
   // Optional synthetic mouth test only. No claim of voice/lip synchronization.
   if(request.testMouth&&request.speaking){const ids=settings.Groups?.find?.(g=>g?.Name==='LipSync'&&g.Target==='Parameter')?.Ids;const targets=Array.isArray(ids)&&ids.length?ids.filter(x=>typeof x==='string'):['ParamMouthOpenY'];const internal=model.internalModel;const core=internal?.coreModel;
    if(typeof internal?.on==='function'&&typeof core?.setParameterValueById==='function'){internal.on('beforeModelUpdate',()=>{const amount=.15+.6*Math.abs(Math.sin(last/110));for(const id of targets)core.setParameterValueById(id,amount);});}else warning.push('当前模型不支持口型测试接口');}
   app=new root.PIXI.Application({width:1,height:1,backgroundAlpha:0,antialias:true,autoStart:false,sharedTicker:false,resolution:1});app.stop();app.view.style.cssText='display:block;width:100%;height:100%;pointer-events:none';host.appendChild(app.view);app.stage.addChild(model);contextLost=e=>{e.preventDefault();dispose();onFailure('WebGL 上下文丢失');};app.view.addEventListener('webglcontextlost',contextLost);
   resize(parseFloat(host.style.width),parseFloat(host.style.height));model.update(0);app.render();current();
   function tick(now){if(disposed)return;if(!isCurrent()){dispose();return;}try{model.update(last?Math.min(100,now-last):0);last=now;app.render();frame=root.requestAnimationFrame(tick);}catch(e){dispose();onFailure(e.message||'渲染异常');}}
   frame=root.requestAnimationFrame(tick);return {dispose,resize,warning:warning.join('；')};
  }catch(e){dispose();throw e;}
 }
 root.StoryLive2D={enable,status,ready:()=>registered,resolveMotion};
})(globalThis);
