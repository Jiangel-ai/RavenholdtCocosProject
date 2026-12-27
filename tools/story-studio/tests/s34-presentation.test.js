'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const core=require('../core'),{createServer}=require('../server');
const registry=core.presentationRegistry();
// Decision 1: 4 starter characters + approved presentation-only aliases (not formal battle registrations).
const STARTERS=['lorn','kai','veil','elia'];
function approvedActorAliases(){return JSON.parse(fs.readFileSync(path.join(core.RESOURCES,'story','approved_actor_catalog.json'),'utf8')).actors.map(a=>a.actor);}
const configured=()=>{const r=structuredClone(registry);r.characters[0].slots.story={kind:'spine',model:'story/characters/lorn/lorn.skel',defaultMotion:'idle',motions:{talk:'speak'}};return r;};
test('S3-4 registry validates static, dynamic placeholders, duplicates and unsafe paths',()=>{
 assert.equal(core.validatePresentationRegistry(registry).ok,true);
 assert.deepEqual(registry.characters.slice(0,STARTERS.length).map(c=>c.id),STARTERS);
 assert.deepEqual(registry.characters.slice(STARTERS.length).map(c=>c.id).sort(),approvedActorAliases().sort());
 assert.equal(registry.characters.length,STARTERS.length+approvedActorAliases().length);
 const r=configured();let v=core.validatePresentationRegistry(r);assert.equal(v.ok,true);assert.ok(v.warnings.length>=2);
 for(const model of ['../outside.skel','/absolute.skel','https://bad/x.skel','story/x.png']){r.characters[0].slots.story.model=model;assert.equal(core.validatePresentationRegistry(r).ok,false);}
 r.characters[0].slots.story={kind:'live2d',model:'story/characters/lorn/lorn.model3.json'};assert.equal(core.validatePresentationRegistry(r).ok,true);
 r.characters[1].legacyPortraits=r.characters[0].legacyPortraits;assert.equal(core.validatePresentationRegistry(r).ok,false);
});
test('S3-4 motion metadata optional, valid and rejected when malformed',()=>{
 const p=core.published(),s=structuredClone(p.scripts),line=s.scripts['0-1'].phases.scene[0];line.motion='nod';assert.equal(core.validate(p.catalog,s).ok,true);line.motion=42;assert.equal(core.validate(p.catalog,s).ok,false);
});
test('S3-4 registry HTTP saves independently, validates, backs up and rejects external writes',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'s34-registry-'));let server;
 try{const tool=path.join(dir,'tools/story-studio'),res=path.join(dir,'assets/resources');fs.mkdirSync(tool,{recursive:true});fs.mkdirSync(path.join(res,'story'),{recursive:true});
  for(const f of ['core.js','character_library.json'])fs.copyFileSync(path.join(__dirname,'..',f),path.join(tool,f));
  for(const f of ['story_catalog.json','dialogue_scripts.json','character_presentations.json','approved_actor_catalog.json'])fs.copyFileSync(path.join(core.RESOURCES,'story',f),path.join(res,'story',f));
  for(const c of registry.characters)for(const k of c.legacyPortraits){const dst=path.join(res,k+'.png');fs.mkdirSync(path.dirname(dst),{recursive:true});fs.copyFileSync(path.join(core.RESOURCES,k+'.png'),dst);}
  fs.mkdirSync(path.join(tool,'public'),{recursive:true});fs.copyFileSync(path.join(__dirname,'../public/acg-contract.js'),path.join(tool,'public/acg-contract.js'));const api=require(path.join(tool,'core.js')),before=api.published().baseFingerprint;server=createServer(api);await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
  const get=async()=>await (await fetch(url+'/api/presentations')).json();assert.deepEqual((await get()).registry,registry);
  const post=(data,headers={})=>fetch(url+'/api/presentations/save',{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(data)});
  const r=configured();assert.equal((await post(r)).status,403);assert.equal((await post(r,{'x-story-studio':'1',origin:'https://evil.example'})).status,403);
  assert.equal((await post(r,{'x-story-studio':'1'})).status,200);assert.deepEqual((await get()).registry,r);assert.equal(api.published().baseFingerprint,before);
  assert.equal(fs.readdirSync(path.join(api.STATE,'presentation-backups')).length,1);r.characters[0].slots.story.model='../outside.skel';assert.equal((await post(r,{'x-story-studio':'1'})).status,422);assert.notEqual((await get()).registry.characters[0].slots.story.model,'../outside.skel');
 }finally{if(server)await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});}
});
test('S3-4 simulated browser registry editor saves configuration and keeps dialogue snapshots',async()=>{
 const dom=new Map(),node=id=>{if(!dom.has(id))dom.set(id,{id,style:{},dataset:{},value:'',textContent:'',innerHTML:'',hidden:false,checked:false,clientWidth:740,clientHeight:340,classList:{add(){},remove(){},toggle(){}},querySelectorAll(){return []},addEventListener(){}});return dom.get(id)};
 const p=core.published(),bootstrap={...p,publishedFingerprint:p.baseFingerprint,characters:core.characterLibrary(),assets:core.assets(),presentations:registry};let saved;
 const ctx=vm.createContext({document:{getElementById:node,addEventListener(){},createElement(){return {click(){}}}},window:{addEventListener(){}},console,setTimeout,clearTimeout,setInterval,clearInterval,structuredClone,confirm:()=>true,prompt:()=>null,fetch:async(url,opts)=>({ok:true,json:async()=>url.endsWith('/presentations/story/save')?(saved=JSON.parse(opts.body),{saved:true,registry:{...registry,characters:registry.characters.map(c=>c.id===saved.id?{...c,legacyPortraits:saved.legacyPortraits,slots:{...c.slots,story:saved.profile}}:c)}}):url.endsWith('/presentations')?{registry}:bootstrap}),ResizeObserver:class{observe(){}},Audio:class{pause(){}play(){return Promise.resolve()}},URL,Blob});
 for(const f of ['story-layout.js','app.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../public',f),'utf8'),ctx);
 await new Promise(r=>setTimeout(r,20));await vm.runInContext('openPresentationLibrary()',ctx);
 assert.match(node('modalContent').innerHTML,/仅编辑剧情立绘/);assert.doesNotMatch(node('modalContent').innerHTML,/id="presentationSlot"/);node('presentationKind').value='spine';node('presentationModel').value='story/characters/lorn/lorn.skel';node('presentationPortraits').value='ravenholdt/portraits/lorn';node('presentationMotion').value='idle';node('presentationMapMotions').querySelectorAll=()=>[{querySelector:s=>({value:s==='[data-map-key]'?'talk':'speak'})}];
 await vm.runInContext('savePresentationPage()',ctx);assert.equal(saved.profile.kind,'spine');assert.equal(saved.profile.motions.talk,'speak');assert.equal(vm.runInContext('JSON.stringify(state.scripts)',ctx),JSON.stringify(p.scripts));
 clearTimeout(vm.runInContext('toast.timer',ctx));
});
