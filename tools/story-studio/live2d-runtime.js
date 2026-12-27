'use strict';
// S3-5: local, explicitly installed browser runtime only. Never download or execute model data on Node.
const fs=require('node:fs'),path=require('node:path');
const files=['pixi.min.js','live2dcubismcore.min.js','cubism4.min.js'];
const folder=api=>path.join(api.STATE,'live2d-runtime');
function runtimeFile(api,name){
 if(!files.includes(name))return null;
 const dir=folder(api),file=path.join(dir,name);
 try{if(!fs.lstatSync(dir).isDirectory()||!fs.lstatSync(file).isFile()||fs.statSync(file).size===0)return null;
  if(path.dirname(fs.realpathSync(file))!==fs.realpathSync(dir))return null;return file;
 }catch{return null;}
}
function runtimeStatus(api){const entries=files.map(name=>({name,exists:!!runtimeFile(api,name)}));return {directory:'.story-studio/live2d-runtime/',files:entries,installed:entries.every(e=>e.exists),playable:false};}
function prepareModel(api,model){
 if(!api.assetKeyAllowed(model)||!model.endsWith('.model3.json'))throw Error('INVALID_LIVE2D_MODEL');
 const file=api.safeResourceFile(model);
 if(!fs.existsSync(file)||!fs.statSync(file).isFile()||fs.statSync(file).size>2*1024*1024)throw Error('INVALID_LIVE2D_MODEL: 模型入口缺失或过大');
 let src;try{src=JSON.parse(fs.readFileSync(file,'utf8'));}catch{throw Error('INVALID_LIVE2D_MODEL: JSON 解析失败');}const refs=src?.FileReferences;
 if(src?.Version!==3||!refs||!Array.isArray(refs.Textures)||!refs.Textures.length)throw Error('INVALID_LIVE2D_MODEL: 需要 Version 3 及纹理');
 let count=0;const ref=(value,ext)=>{
  if(++count>256||!api.assetKeyAllowed(value)||!ext.test(value))throw Error('INVALID_LIVE2D_DEPENDENCY: '+String(value).slice(0,160));
  const key=path.posix.join(path.posix.dirname(model),value),f=api.safeResourceFile(key);
  if(!fs.existsSync(f)||!fs.statSync(f).isFile())throw Error('INVALID_LIVE2D_DEPENDENCY: 缺失 '+key);
  return value;
 };
 const out={Moc:ref(refs.Moc,/\.moc3$/i),Textures:refs.Textures.map(v=>ref(v,/\.(png|jpg|jpeg|webp)$/i))};
 for(const [key,ext] of Object.entries({Physics:/\.physics3\.json$/i,Pose:/\.pose3\.json$/i,UserData:/\.userdata3\.json$/i,DisplayInfo:/\.cdi3\.json$/i}))if(refs[key])out[key]=ref(refs[key],ext);
 if(refs.Expressions!==undefined){if(!Array.isArray(refs.Expressions))throw Error('INVALID_LIVE2D_EXPRESSIONS');out.Expressions=refs.Expressions.map(e=>{if(typeof e?.Name!=='string'||!e.Name)throw Error('INVALID_LIVE2D_EXPRESSION');return {Name:e.Name,File:ref(e.File,/\.exp3\.json$/i)};});}
 // Explicitly omit model motion Sound: audio belongs to the existing story system.
 if(refs.Motions!==undefined){if(!refs.Motions||typeof refs.Motions!=='object'||Array.isArray(refs.Motions))throw Error('INVALID_LIVE2D_MOTIONS');out.Motions=Object.create(null);for(const [group,list] of Object.entries(refs.Motions)){if(!group||['__proto__','constructor','prototype'].includes(group)||!Array.isArray(list))throw Error('INVALID_LIVE2D_MOTIONS');out.Motions[group]=list.map(m=>({File:ref(m?.File,/\.motion3\.json$/i),...(Number.isFinite(m.FadeInTime)?{FadeInTime:m.FadeInTime}:{}),...(Number.isFinite(m.FadeOutTime)?{FadeOutTime:m.FadeOutTime}:{})}));}}
 // Only known non-resource settings are forwarded. No external URLs from arbitrary metadata.
 const settings={Version:3,FileReferences:out};for(const key of ['Groups','HitAreas','Layout'])if(src[key]!==undefined)settings[key]=src[key];
 return {settings,url:'/assets/'+model.split('/').map(encodeURIComponent).join('/'),dependencies:count};
}
module.exports={runtimeFile,runtimeStatus,prepareModel};
