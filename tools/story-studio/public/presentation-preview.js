/* Optional browser-only rendering bridge. No SDK or model is bundled. */
(function(root){
 const adapters=new Map(),sessions=new Map();
 const safeModel=(kind,model)=>typeof model==='string'&&model.length<=220&&/^[a-zA-Z0-9_\-\u4e00-\u9fff./]+$/.test(model)&&model.split('/').every(p=>p&&p!=='.'&&p!=='..')&&(kind==='cutout'?/^ravenholdt\/battle-cutout-characters\/[a-z][a-z0-9_]*\/rig\.json$/:kind==='spine'?/\.(json|skel)$/i:/\.model3\.json$/i).test(model);
 function register(kind,adapter){if(!['spine','live2d','cutout'].includes(kind)||typeof adapter?.mount!=='function')throw Error('Invalid story preview adapter');adapters.set(kind,adapter);return ()=>{if(adapters.get(kind)===adapter){adapters.delete(kind);for(const s of [...sessions.values()])if(s.kind===kind)s.dispose();}};}
 function detach(figure){sessions.get(figure)?.dispose();}
 function clear(){for(const s of [...sessions.values()])s.dispose();}
 function sync(figure){const s=sessions.get(figure);if(!s)return;try{for(const key of ['left','top','width','height','transform'])s.host.style[key]=figure.style[key];s.handle?.resize?.(figure.clientWidth||parseFloat(figure.style.width),figure.clientHeight||parseFloat(figure.style.height));}catch(e){s.reason=e?.message||'布局更新失败';s.dispose();}}
 function attach(figure,request,onStatus=()=>{}){
  const adapter=adapters.get(request.kind);if(!figure||!adapter||!safeModel(request.kind,request.model))return;
  sessions.get(figure)?.dispose();const host=figure.ownerDocument.createElement('div');host.className='presentation-dynamic-host';host.style.opacity='0';figure.parentNode.insertBefore(host,figure);const originalOpacity=figure.style.opacity;
  const abort=typeof AbortController==='function'?new AbortController():null;
  const s={kind:request.kind,host,handle:null,alive:true,dispose(){if(!s.alive)return;s.alive=false;abort?.abort();sessions.delete(figure);figure.style.opacity=originalOpacity;try{s.handle?.dispose();}catch{}host.remove();onStatus('fallback',s.reason);}};
  sessions.set(figure,s);sync(figure);if(!s.alive)return;onStatus('loading');
  Promise.resolve().then(()=>s.alive?adapter.mount(host,request,()=>s.alive,reason=>{s.reason=String(reason||'动态渲染失败');s.dispose();},abort?.signal):null).then(handle=>{
   if(!s.alive){try{handle?.dispose();}catch{}return;}
   if(!handle||typeof handle.dispose!=='function')throw Error('Adapter must return disposable handle after first frame');s.handle=handle;sync(figure);if(!s.alive)return;
   host.style.opacity=request.dimmed?'.5294':'1';figure.style.opacity='0';onStatus('ready',handle.warning);
  }).catch(e=>{s.reason=e?.message||String(e);s.dispose();});
 }
 root.StoryPresentationPreview={register,clear,detach,sync,attach,has:kind=>adapters.has(kind)};
})(globalThis);
