'use strict';
/** Local-only Story Studio API. Run: node tools/story-studio/server.js */
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {URL}=require('node:url');
const core=require('./core');
const {inspectModel}=require('./presentation-inspect');
const live2d=require('./live2d-runtime');
const {execFile,spawn}=require('node:child_process');
const crypto=require('node:crypto');
const {promisify}=require('node:util');
const exec=promisify(execFile);
const pythonEnv=()=>({...process.env,PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8:strict'});
const environmentFile=api=>path.join(api.STATE,'environment.json');
function savedPython(api){const file=environmentFile(api);return fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')).python||'':'';}
async function probePython(exe){const prefix=exe==='py'?['-3']:[];const {stdout}=await exec(exe,[...prefix,'-c','import sys,json; print(json.dumps({"path":sys.executable,"version":list(sys.version_info[:3])}))'],{timeout:4000,windowsHide:true,env:pythonEnv()});const v=JSON.parse(stdout);if(v.version[0]!==3||v.version[1]<9)throw Error('需要 Python 3.9+');return {exe,prefix,path:v.path,version:v.version.join('.')};}
async function pythonEnvironment(api,explicit){const saved=explicit===undefined?savedPython(api):explicit;const choices=saved?[saved]:[process.env.STORY_STUDIO_PYTHON,...(process.platform==='win32'?['py','python','python3']:['python3','python'])].filter(Boolean);let errors=[];for(const exe of new Set(choices)){try{return await probePython(exe);}catch(e){errors.push(exe+': '+e.message.split('\n')[0]);}}throw Error('未找到可用 Python 3.9+；请在运行环境中设置解释器。'+errors.join(' | '));}
async function environmentStatus(api,explicit){let python=null,error=null;try{python=await pythonEnvironment(api,explicit);}catch(e){error=e.message;}const local=path.join(api.ROOT,'node_modules/typescript/bin/tsc');let tsc=null;try{if(fs.existsSync(local))tsc=(await exec(process.execPath,[local,'--version'],{timeout:5000,windowsHide:true})).stdout.trim();else if(process.platform!=='win32')tsc=(await exec('tsc',['--version'],{timeout:5000,windowsHide:true})).stdout.trim();}catch{}return {python,error,configured:explicit===undefined?savedPython(api):explicit,node:process.version,nodeSupported:Number(process.versions.node.split('.')[0])>=20,typescript:tsc,localDependency:fs.existsSync(local)};}
async function saveEnvironment(api,body){if(typeof body.python!=='string'||body.python.length>1024)throw Error('INVALID_PYTHON_PATH');const value=body.python.trim();if(value&&(!path.isAbsolute(value)||!/^python(?:[0-9.]*)(?:\.exe)?$/i.test(path.basename(value))))throw Error('INVALID_PYTHON_PATH: 请输入 Python 解释器的绝对路径');const result=await environmentStatus(api,value);if(!result.python)return result;const f=environmentFile(api);fs.mkdirSync(path.dirname(f),{recursive:true});const tmp=f+'.'+crypto.randomBytes(6).toString('hex');try{fs.writeFileSync(tmp,JSON.stringify({python:value},null,2));fs.renameSync(tmp,f);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}return {...result,saved:true};}
async function battlefield(api,file){
 const args=[path.join(__dirname,'battlefield.py'),...(file?['--map',file]:[])];
 try{const python=await pythonEnvironment(api);const {stdout}=await exec(python.exe,[...python.prefix,...args],{timeout:15000,maxBuffer:16*1024*1024,windowsHide:true,env:pythonEnv()});return JSON.parse(stdout);}
 catch(e){if(e.stdout){try{return JSON.parse(e.stdout)}catch{}}return {error:'无法读取 Tiled：'+e.message};}
}
async function scenarioCommand(api,args,payload){const python=await pythonEnvironment(api);return new Promise((resolve,reject)=>{
 const child=spawn(python.exe,[...python.prefix,path.join(__dirname,'compile_scenario.py'),...args],{windowsHide:true,env:pythonEnv()});
 child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
 let out='',err='';const timer=setTimeout(()=>{child.kill();reject(Error('SCENARIO_COMPILE_TIMEOUT'));},90000);
 child.stdout.on('data',b=>{out+=b;if(out.length>8*1024*1024)child.kill();});child.stderr.on('data',b=>{err+=b;});
 child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('close',()=>{clearTimeout(timer);try{resolve(JSON.parse(out));}catch{reject(Error(err||'SCENARIO_COMPILER_FAILED'));}});
 child.stdin.on('error',()=>{});child.stdin.end(payload?Buffer.from(JSON.stringify(payload),'utf8'):undefined);
});}
function scenarioDraftPath(api,node){if(!/^(?:\d+-\d+|side\.[a-z0-9]+(?:-[a-z0-9]+)*\.[1-9]\d*)$/.test(node))throw Error('INVALID_NODE');return path.join(api.STATE,'scenario-drafts',node+'.json');}
function savedScenarioDrafts(api,current){
 const dir=path.join(api.STATE,'scenario-drafts');const result={};
 if(!fs.existsSync(dir))return result;
 for(const file of fs.readdirSync(dir).sort()){
  if(!/^(?:\d+-\d+|side\.[a-z0-9]+(?:-[a-z0-9]+)*\.[1-9]\d*)\.json$/.test(file))continue;
  const node=file.slice(0,-5);if(node===current)continue;
  const row=JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));
  if(row.source?.nodeId!==node||typeof row.expectedSource!=='string')throw Error('INVALID_SCENARIO_SOURCE: '+node);
  result[node]=row;
 }
 return result;
}
function writeScenarioDraft(api,body){const file=scenarioDraftPath(api,body.source?.nodeId);if(typeof body.expectedSource!=='string')throw Error('INVALID_SCENARIO_SOURCE');fs.mkdirSync(path.dirname(file),{recursive:true});const tmp=file+'.'+crypto.randomBytes(6).toString('hex');try{fs.writeFileSync(tmp,JSON.stringify({source:body.source,expectedSource:body.expectedSource},null,2));fs.renameSync(tmp,file);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}return {saved:true};}
const PUBLIC=path.join(__dirname,'public');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.wav':'audio/wav','.mp3':'audio/mpeg','.ogg':'audio/ogg','.svg':'image/svg+xml','.atlas':'text/plain; charset=utf-8','.skel':'application/octet-stream','.moc3':'application/octet-stream'};
function send(res,status,data,headers={}){
 const body=Buffer.isBuffer(data)?data:typeof data==='string'?data:JSON.stringify(data);
 res.writeHead(status,{'Content-Type':typeof data==='object'&&!Buffer.isBuffer(data)?'application/json; charset=utf-8':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers});res.end(body);
}
function fileResponse(res,file){
 const type=MIME[path.extname(file).toLowerCase()];
 if(!type)return send(res,415,{error:'UNSUPPORTED_FILE_TYPE'});
 const stat=fs.statSync(file);if(!stat.isFile())return send(res,404,{error:'NOT_FOUND'});
 res.writeHead(200,{'Content-Type':type,'Content-Length':stat.size,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
 fs.createReadStream(file).pipe(res);
}
function parseBody(req){return new Promise((resolve,reject)=>{
 if(!req.headers['content-type']?.startsWith('application/json'))return reject(Error('JSON_REQUIRED'));
 let size=0;const parts=[];
 req.on('data',chunk=>{size+=chunk.length;if(size>16*1024*1024){reject(Error('BODY_TOO_LARGE'));req.destroy();}else parts.push(chunk);});
 req.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(parts).toString('utf8')))}catch{reject(Error('INVALID_JSON'))}});
 req.on('error',reject);
 });}
function createServer(api=core){
 let compiling=false;
 let library,joint;
 const skillLibrary=()=>library||(library=require('./skill-library').createLibrary(api));
 const jointRelease=()=>joint||(joint=require('./joint-release.dev123').createJointRelease(api,skillLibrary,payload=>scenarioCommand(api,['--stdin','--bundle'],payload)));
 return http.createServer(async(req,res)=>{
  try{
   const u=new URL(req.url,'http://127.0.0.1');const pathname=decodeURIComponent(u.pathname);
   if(req.method==='GET'&&pathname==='/api/joint-release')return send(res,200,jointRelease().status());
   if(req.method==='GET'&&pathname==='/api/skill-library/rules')return send(res,200,require('./rule-catalog.dev122').catalog);
   if(req.method==='GET'&&pathname==='/api/skill-library')return send(res,200,skillLibrary().get());
   if(req.method==='GET'&&pathname==='/api/bootstrap'){
    const p=api.published();const d=api.loadDraft();
    return send(res,200,{catalog:d?.catalog||p.catalog,scripts:d?.scripts||p.scripts,baseFingerprint:d?.baseFingerprint||p.baseFingerprint,
      publishedFingerprint:p.baseFingerprint,draftUpdatedAt:d?.updatedAt||null,draftStale:!!d&&d.baseFingerprint!==p.baseFingerprint,
      battleLinks:d?.battleLinks||{},assets:api.assets(),characters:api.characterLibrary(),presentations:api.presentationRegistry(),backups:api.backups(),validation:api.validate(d?.catalog||p.catalog,d?.scripts||p.scripts)});
   }
   if(req.method==='GET'&&pathname==='/api/draft/conflict')return send(res,200,api.draftConflict());
   if(req.method==='GET'&&pathname==='/api/environment')return send(res,200,await environmentStatus(api));
   if(req.method==='GET'&&pathname==='/api/scenario'){const node=u.searchParams.get('node');const file=scenarioDraftPath(api,node);const data=await scenarioCommand(api,['--get',node]);const templates=JSON.parse(fs.readFileSync(path.join(api.RESOURCES,'ravenholdt','m34-training-battle.json'),'utf8')).units.map(u=>({id:u.id,name:u.name,skillIds:u.skillIds}));return send(res,data.error?422:200,{...data,templates,approvedActors:fs.existsSync(path.join(api.RESOURCES,'story','approved_actor_catalog.json'))?JSON.parse(fs.readFileSync(path.join(api.RESOURCES,'story','approved_actor_catalog.json'),'utf8')).actors:[],draft:fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null});}
   if(req.method==='GET'&&pathname==='/api/battlefields'){const data=await battlefield(api);return send(res,data.error?422:200,data);}
   if(req.method==='GET'&&pathname==='/api/battlefield'){const file=u.searchParams.get('file');if(!file||!api.assetKeyAllowed(file)||!file.startsWith('battle-maps/')||!file.endsWith('.tmx'))return send(res,400,{error:'INVALID_MAP_PATH'});const data=await battlefield(api,file);return send(res,data.error?422:200,data);}
   if(req.method==='GET'&&pathname==='/api/assets')return send(res,200,{assets:api.assets()});
   if(req.method==='GET'&&pathname==='/api/presentations/live2d/runtime')return send(res,200,live2d.runtimeStatus(api));
   if(req.method==='GET'&&pathname.startsWith('/live2d-runtime/')){const file=live2d.runtimeFile(api,pathname.slice('/live2d-runtime/'.length));return file?fileResponse(res,file):send(res,404,{error:'RUNTIME_FILE_NOT_FOUND'});}
   if(req.method==='GET'&&pathname==='/api/presentations')return send(res,200,{registry:api.presentationRegistry()});
   if(req.method==='GET'&&pathname==='/api/characters')return send(res,200,{characters:api.characterLibrary()});
   if(req.method==='GET'&&pathname==='/api/asset-usage')return send(res,200,api.assetUsage());
   if(req.method==='GET'&&pathname==='/api/backups'){const dir=path.join(api.STATE,'scenario-backups');const joint=fs.existsSync(dir)?fs.readdirSync(dir,{withFileTypes:true}).filter(e=>e.isDirectory()&&/^\d{10,25}$/.test(e.name)&&fs.existsSync(path.join(dir,e.name,'manifest.json'))).map(e=>e.name).sort().reverse():[];return send(res,200,{backups:api.backups(),joint});}
   if(req.method==='POST'&&pathname.startsWith('/api/')){
    const origin=req.headers.origin;
    if(req.headers['x-story-studio']!=='1'||(origin&&!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)))
      return send(res,403,{error:'LOCAL_WRITE_DENIED'});
    const body=await parseBody(req);
    if(['/api/joint-release/compile','/api/joint-release/publish','/api/joint-release/restore','/api/joint-release/replay'].includes(pathname)){
      if(compiling)return send(res,409,{error:'SCENARIO_COMPILE_BUSY'});
      compiling=true;try{const result=await jointRelease()[pathname.split('/').pop()](body);return send(res,200,result);}catch(e){return send(res,/CHANGED|STALE|CONFLICT/.test(e.message)?409:422,{error:e.message});}finally{compiling=false;}
    }
    if(['/api/skill-library/compile','/api/skill-library/preview'].includes(pathname)){skillLibrary().get();const r=await require('./skill-preview.dev122').run(pathname.split('/').pop(),body.data,body.config);return send(res,r.ok?200:422,r);}
    if(pathname==='/api/skill-library/validate')return send(res,200,skillLibrary().validate(body.data));
    if(['/api/skill-library/save','/api/skill-library/restore'].includes(pathname)){const result=skillLibrary().mutate(pathname.split('/').pop(),body);return send(res,result.status,result.body);}
    if(pathname==='/api/environment'){if(compiling)return send(res,409,{error:'SCENARIO_COMPILE_BUSY'});const r=await saveEnvironment(api,body);return send(res,r.saved?200:422,r);}
    if(pathname==='/api/scenario/restore'){if(compiling)return send(res,409,{error:'SCENARIO_COMPILE_BUSY'});if(body.confirm!==true||typeof body.backupId!=='string'||!/^\d{10,25}$/.test(body.backupId))return send(res,400,{error:'RESTORE_CONFIRM_REQUIRED'});compiling=true;try{const data=await scenarioCommand(api,['--restore',body.backupId]);if(data.ok){const p=api.published();api.saveDraft({catalog:p.catalog,scripts:p.scripts,baseFingerprint:p.baseFingerprint});data.baseFingerprint=p.baseFingerprint;}return send(res,data.ok?200:422,data);}finally{compiling=false;}}
    if(pathname==='/api/draft/resolve-conflict'){if(compiling)return send(res,409,{error:'SCENARIO_COMPILE_BUSY'});const result=api.resolveDraftConflict(body);return send(res,200,result);}
    if(pathname==='/api/scenario/draft'){if(compiling)return send(res,409,{error:'SCENARIO_COMPILE_BUSY'});return send(res,200,writeScenarioDraft(api,body));}
    if(pathname==='/api/scenario/compile'||pathname==='/api/scenario/publish'){
      if(compiling)return send(res,409,{error:'SCENARIO_COMPILE_BUSY'});
      const publish=pathname.endsWith('/publish');if(publish&&(body.confirm!==true||typeof body.candidate!=='string'))return send(res,400,{error:'PUBLISH_CONFIRM_REQUIRED'});
      scenarioDraftPath(api,body.source?.nodeId);if(typeof body.expectedSource!=='string')return send(res,400,{error:'INVALID_SCENARIO_SOURCE'});
      const p=api.published();if(body.baseFingerprint!==p.baseFingerprint)return send(res,409,{error:'PUBLISHED_CHANGED_RELOAD'});
      const approved=JSON.parse(fs.readFileSync(path.join(__dirname,'approved_scenarios.json'),'utf8'));
      const validation=api.checkProject(body.catalog,body.scripts,{originalCatalog:p.catalog,approvedScenarios:approved});
      if(!validation.ok)return send(res,422,{error:validation.errors[0]?.message,validation});
      const storyHashes=Object.fromEntries([api.CATALOG_FILE,api.SCRIPTS_FILE].map(f=>[path.basename(f),crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')]));
      // All dialogue drafts are compiled together: always use all saved rule drafts.
      const additionalDrafts=savedScenarioDrafts(api,body.source.nodeId);
      const nodes=[body.source.nodeId,...Object.keys(additionalDrafts)].sort();
      if(publish&&(nodes.length>1||body.confirmedNodes!==undefined)&&JSON.stringify(body.confirmedNodes)!==JSON.stringify(nodes))return send(res,409,{error:'待发布关卡草稿列表已改变，请重新校验'});
      compiling=true;
      try{const data=await scenarioCommand(api,['--stdin','--expected',body.expectedSource,...(publish?['--publish','--candidate',body.candidate]:[])],{source:body.source,story:{catalog:body.catalog,scripts:body.scripts},storyHashes,additionalDrafts});
        data.jointNodes=nodes;
        data.ruleInputs=nodes.map(node=>({node,source:node===body.source.nodeId?'current-editor':'saved-draft',eventCount:(node===body.source.nodeId?body.source:additionalDrafts[node].source).events?.length??0}));
        if(data.ok&&publish){const base=api.published().baseFingerprint;api.saveDraft({catalog:body.catalog,scripts:body.scripts,battleLinks:{...(body.battleLinks||{}),[body.source.nodeId]:body.source.map,...Object.fromEntries(Object.entries(additionalDrafts).map(([node,row])=>[node,row.source.map]))},baseFingerprint:base});for(const node of nodes){const file=scenarioDraftPath(api,node);if(fs.existsSync(file))fs.unlinkSync(file);}data.baseFingerprint=base;data.battleLinks=api.loadDraft().battleLinks;}
        data.acgWarnings=validation.warnings.filter(w=>w.where?.includes('.acgEffects'));
        return send(res,data.ok?200:422,data);
      }finally{compiling=false;}
    }
    if(compiling&&['/api/publish','/api/restore'].includes(pathname))return send(res,409,{error:'SCENARIO_COMPILE_BUSY'});
    if(pathname==='/api/draft')return send(res,200,{saved:true,...api.saveDraft(body)});
    if(pathname==='/api/validate')return send(res,200,api.validate(body.catalog,body.scripts));
    if(pathname==='/api/publish'){
      if(body.confirm!==true)return send(res,400,{error:'PUBLISH_CONFIRM_REQUIRED'});
      const result=api.publishDraft();return send(res,result.published?200:422,result);
    }
    if(pathname==='/api/restore'){
      if(body.confirm!==true)return send(res,400,{error:'RESTORE_CONFIRM_REQUIRED'});
      return send(res,200,api.restoreBackup(body.backupId));
    }
    if(pathname==='/api/upload')return send(res,200,{uploaded:true,asset:api.uploadAsset(body)});
    if(pathname==='/api/presentations/live2d/prepare')return send(res,200,live2d.prepareModel(api,body.model));
    if(pathname==='/api/presentations/inspect')return send(res,200,inspectModel(api,body.kind,body.model));
    if(pathname==='/api/presentations/story/save'){const result=api.saveStoryPresentation(body);return send(res,result.saved?200:result.conflict?409:422,result);}
    if(pathname==='/api/presentations/save'){const result=api.savePresentationRegistry(body);return send(res,result.saved?200:422,result);}
    if(pathname==='/api/characters/save'){const result=api.saveCharacterLibrary(body);return send(res,result.saved?200:422,result);}
    return send(res,404,{error:'API_NOT_FOUND'});
   }
   if(req.method!=='GET')return send(res,405,{error:'METHOD_NOT_ALLOWED'});
   if(pathname.startsWith('/assets/')){
     const relative=pathname.slice('/assets/'.length);
     const file=api.safeResourceFile(relative);
     if(!fs.existsSync(file))return send(res,404,{error:'ASSET_NOT_FOUND'});
     return fileResponse(res,file);
   }
   const relative=pathname==='/'?'index.html':pathname.slice(1);
   if(!/^[a-zA-Z0-9_./-]+$/.test(relative)||relative.split('/').includes('..'))return send(res,403,{error:'INVALID_PATH'});
   const file=path.resolve(PUBLIC,relative);
   if(!file.startsWith(PUBLIC+path.sep)||!fs.existsSync(file))return send(res,404,{error:'NOT_FOUND'});
   return fileResponse(res,file);
  }catch(e){
   const message=e instanceof Error?e.message:String(e);
   const status=/^(INVALID_|UPLOAD_|DRAFT_|BACKUP_|BODY_|JSON_|PUBLISHED_CHANGED|PUBLISH_CONFIRM|RESTORE_CONFIRM|LOCAL_)/.test(message)?400:500;
   console.error('[story-studio]',message);return send(res,status,{error:message});
  }
 });
}
if(require.main===module){
 const port=Number(process.env.STORY_STUDIO_PORT||4173);
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('INVALID_PORT');
 createServer().listen(port,'127.0.0.1',()=>{
   console.log('\n  鸦巢堡 · 剧情工坊 S3-5 · ACG Stage 2');
   console.log('  本地地址：http://127.0.0.1:'+port);
   console.log('  工程目录：'+core.ROOT);
   console.log('  仅监听本机；Ctrl+C 退出。\n');
 });
}
module.exports={createServer};
