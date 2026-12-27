'use strict';
// Metadata only: no SDK, model execution, network access or writes.
const fs=require('node:fs'),path=require('node:path').posix;
function inspectModel(api,kind,model){
 if(!['spine','live2d','cutout'].includes(kind)||!api.assetKeyAllowed(model)||!(kind==='cutout'?/^ravenholdt\/battle-cutout-characters\/[a-z][a-z0-9_]*\/rig\.json$/:kind==='spine'?/\.(json|skel)$/i:/\.model3\.json$/i).test(model))throw Error('INVALID_MODEL_PATH');
 const warnings=[],dependencies=[],motions=[],expressions=[];let version=null;
 const file=api.safeResourceFile(model);
 const exists=f=>fs.existsSync(f)&&fs.statSync(f).isFile();
 const read=(f,limit=8*1024*1024)=>{if(!exists(f)||fs.statSync(f).size>limit)throw Error('文件不存在或超过读取上限');return fs.readFileSync(f,'utf8');};
 const dependency=(relative,type,base=model)=>{
  if(typeof relative!=='string'||!api.assetKeyAllowed(relative)){warnings.push('不支持的依赖路径：'+String(relative).slice(0,220));return null;}
  const key=path.join(path.dirname(base),relative);let ok=false;
  try{ok=exists(api.safeResourceFile(key));}catch{warnings.push('依赖路径越界：'+key);}
  if(!dependencies.some(d=>d.path===key)){if(dependencies.length>=256)throw Error('依赖数量超过256');dependencies.push({type,path:key,exists:ok});}
  return ok?key:null;
 };
 const result=()=>({kind,model,exists:exists(file),version,motions:[...new Set(motions)].slice(0,512),expressions:[...new Set(expressions)].slice(0,512),dependencies,warnings,playable:false});
 if(!exists(file)){warnings.push('模型未导入；仍可保存预留配置。');return result();}
 try{
  if(kind==='cutout'){
   const data=JSON.parse(read(file));if(data.version!==1||!Array.isArray(data.slots)||!data.animations||data.hero!==path.basename(path.dirname(model)))throw Error('无效 Cutout');
   version='Cutout v1';motions.push(...Object.keys(data.animations));for(const s of data.slots){if(!/^[a-zA-Z0-9_]+$/.test(s.name))throw Error('无效分件');dependency(s.name+'.png','分件');}
  }else if(kind==='live2d'){
   const data=JSON.parse(read(file)),refs=data.FileReferences;
   if(!refs||typeof refs!=='object'||typeof refs.Moc!=='string'||!Array.isArray(refs.Textures))throw Error('缺少 Cubism FileReferences/Moc/Textures');
   version=String(data.Version??'未知');dependency(refs.Moc,'Moc');for(const t of refs.Textures)dependency(t,'Texture');
   for(const k of ['Physics','Pose','UserData','DisplayInfo'])if(refs[k])dependency(refs[k],k);
   for(const e of refs.Expressions||[]){if(typeof e.Name==='string')expressions.push(e.Name);dependency(e.File,'Expression');}
   for(const [group,items] of Object.entries(refs.Motions||{})){if(!Array.isArray(items))continue;items.forEach((m,i)=>{motions.push(group+'/'+i);dependency(m.File,'Motion');if(m.Sound)dependency(m.Sound,'Sound');});}
   warnings.push('Live2D 动作候选采用组名/序号；最终由 SDK 适配器解释。');
  }else{
   if(/\.json$/i.test(model)){const data=JSON.parse(read(file));if(!data.skeleton&&!data.bones)throw Error('不是可识别的 Spine JSON');version=String(data.skeleton?.spine??'未知');motions.push(...Object.keys(data.animations||{}));}
   else warnings.push('二进制 .skel 不解析动画名或版本；请手工登记，或使用同版本 JSON 导出检查。');
   const atlas=dependency(path.basename(model).replace(/\.(json|skel)$/i,'.atlas'),'Atlas');
   if(atlas){const text=read(api.safeResourceFile(atlas),2*1024*1024);for(const block of text.trim().split(/\r?\n\s*\r?\n/)){const lines=block.split(/\r?\n/);const first=lines[0]?.trim();if(first&&/\.(png|jpg|jpeg|webp)$/i.test(first))dependency(first,'Atlas texture',atlas);}}
   warnings.push('Spine 依赖检查按同名 .atlas 约定；非标准图集命名须由适配器处理。');
  }
 }catch(e){warnings.push('元数据读取不完整：'+e.message);}
 if(dependencies.some(d=>!d.exists))warnings.push('存在缺失依赖。');
 warnings.push('仅检查文件及元数据，不代表模型可播放或版本兼容。');return result();
}
module.exports={inspectModel};
