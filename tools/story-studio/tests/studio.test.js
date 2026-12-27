'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const ROOT=path.resolve(__dirname,'../../..');
const actual=require('../core');const {createServer}=require('../server');
function fixture(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ravenholdt-story-studio-'));
 const tool=path.join(dir,'tools','story-studio');const story=path.join(dir,'assets','resources','story');
 fs.mkdirSync(tool,{recursive:true});fs.mkdirSync(story,{recursive:true});
 fs.copyFileSync(path.join(ROOT,'tools/story-studio/core.js'),path.join(tool,'core.js'));
 fs.copyFileSync(path.join(ROOT,'tools/story-studio/character_library.json'),path.join(tool,'character_library.json'));
 fs.writeFileSync(path.join(tool,'approved_scenarios.json'),'[]\n');
 for(const file of ['story_catalog.json','dialogue_scripts.json'])fs.copyFileSync(path.join(ROOT,'assets/resources/story',file),path.join(story,file));
 const rel='fortress/art/background/ft_bg_sky_01.png';fs.mkdirSync(path.dirname(path.join(dir,'assets/resources',rel)),{recursive:true});
 fs.copyFileSync(path.join(ROOT,'assets/resources',rel),path.join(dir,'assets/resources',rel));
 for(const name of ['lorn','kai','veil','elia']){const p='ravenholdt/portraits/'+name+'.png';fs.mkdirSync(path.dirname(path.join(dir,'assets/resources',p)),{recursive:true});fs.copyFileSync(path.join(ROOT,'assets/resources',p),path.join(dir,'assets/resources',p));}
 fs.mkdirSync(path.join(tool,'public'),{recursive:true});fs.copyFileSync(path.join(__dirname,'../public/acg-contract.js'),path.join(tool,'public/acg-contract.js'));return {dir,api:require(path.join(tool,'core.js'))};
}
function cleanup(f){fs.rmSync(f.dir,{recursive:true,force:true});}
test('real P2-B baseline: 42 sections, versions match, dev_demo preserved',()=>{
 const p=actual.published();const r=actual.validate(p.catalog,p.scripts);
 assert.equal(p.catalog.books[0].chapters.length,8);
 assert.equal(p.catalog.books[0].chapters.flatMap(c=>c.sections).length,42);
 assert.equal(r.ok,true,JSON.stringify(r.errors));
 assert.ok(r.warnings.some(w=>w.message.includes('dev_demo')||w.message.includes('开发示例')));
 assert.equal(p.scripts.scripts['0-1'].phases.scene[0].text,'太好了！你们是来帮忙的吗？');
});
test('schema: stable IDs, missing assets, version and event kinds are blocked',()=>{
 const f=fixture();try{
 const p=f.api.published();let c=structuredClone(p.catalog),s=structuredClone(p.scripts);
 c.books[0].chapters[0].sections.shift();assert.equal(f.api.validate(c,s).ok,false);
 c=structuredClone(p.catalog);s.scripts['0-1'].background='../secret';assert.equal(f.api.validate(c,s).ok,false);
 s=structuredClone(p.scripts);s.version='different';assert.equal(f.api.validate(c,s).ok,false);
 s=structuredClone(p.scripts);s.scripts['0-1'].combatEvents[0].when={kind:'heroHpBelow',percent:10};assert.equal(f.api.validate(c,s).ok,false);
 c.books[0].chapters[0].sections[0].battleScenarioId='scenario.v11-lab';assert.equal(f.api.validate(c,s).ok,false);
 }finally{cleanup(f)}
});
test('draft is isolated; publish backs up both JSON; restore does not change player state',()=>{
 const f=fixture();try{
 const before=f.api.published();const c=structuredClone(before.catalog),s=structuredClone(before.scripts);
 s.scripts['0-1'].phases.scene[0].text='测试编辑：驿道求援';
 f.api.saveDraft({catalog:c,scripts:s,baseFingerprint:before.baseFingerprint});
 assert.equal(f.api.published().scripts.scripts['0-1'].phases.scene[0].text,'太好了！你们是来帮忙的吗？');
 const r=f.api.publishDraft();assert.equal(r.published,true,JSON.stringify(r.validation));
 assert.equal(f.api.published().scripts.scripts['0-1'].phases.scene[0].text,'测试编辑：驿道求援');
 assert.equal(f.api.backups().length,1);
 assert.equal(f.api.restoreBackup(r.backupId).restored,true);
 assert.equal(f.api.published().scripts.scripts['0-1'].phases.scene[0].text,'太好了！你们是来帮忙的吗？');
 assert.equal(f.api.backups().length,2);
 assert.ok(!fs.existsSync(path.join(f.dir,'server')),'server player state is not touched');
 }finally{cleanup(f)}
});
test('stale draft cannot overwrite externally modified published files',()=>{
 const f=fixture();try{
 const p=f.api.published();f.api.saveDraft(p);
 const file=f.api.SCRIPTS_FILE;const edited=JSON.parse(fs.readFileSync(file,'utf8'));edited.scripts['0-1'].phases.scene[0].text='other editor';fs.writeFileSync(file,JSON.stringify(edited));
 assert.throws(()=>f.api.publishDraft(),/PUBLISHED_CHANGED_RELOAD/);
 }finally{cleanup(f)}
});
test('upload validates path, content signature, and never overwrites existing files',()=>{
 const f=fixture();try{
 assert.throws(()=>f.api.safeResourceFile('../private'),/INVALID_ASSET_PATH/);
 assert.throws(()=>f.api.uploadAsset({category:'portrait',filename:'x.html',dataBase64:'abc'}),/UPLOAD_FILENAME_INVALID/);
 const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/hpcAAAAASUVORK5CYII=';
 const r=f.api.uploadAsset({category:'portrait',filename:'test.png',dataBase64:png});
 assert.equal(r.key,'story/portraits/test');
 assert.throws(()=>f.api.uploadAsset({category:'portrait',filename:'test.png',dataBase64:png}),/EEXIST/);
 assert.ok(f.api.assets().some(a=>a.key===r.key));
 }finally{cleanup(f)}
});
test('HTTP: local bootstrap, static UI, and write protection',async()=>{
 const f=fixture();const server=createServer(f.api);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port;
 try{
  let r=await fetch(url+'/');assert.equal(r.status,200);assert.match(await r.text(),/鸦巢堡/);
  r=await fetch(url+'/api/bootstrap');assert.equal(r.status,200);const data=await r.json();assert.equal(data.catalog.books[0].chapters.length,8);
  const starters=['lorn','kai','veil','elia'],aliases=JSON.parse(fs.readFileSync(path.join(ROOT,'assets/resources/story/approved_actor_catalog.json'),'utf8')).actors;
  assert.deepEqual(data.characters.characters.slice(0,starters.length).map(c=>c.id),starters);
  assert.deepEqual(data.characters.characters.slice(starters.length).map(c=>c.id).sort(),aliases.map(a=>a.actor).sort());
  assert.equal(data.characters.characters.length,starters.length+aliases.length);
  r=await fetch(url+'/api/draft',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});assert.equal(r.status,403);
  r=await fetch(url+'/api/draft',{method:'POST',headers:{'content-type':'application/json','x-story-studio':'1'},body:JSON.stringify({catalog:data.catalog,scripts:data.scripts,baseFingerprint:data.baseFingerprint})});assert.equal(r.status,200);
  r=await fetch(url+'/assets/../../server/secret.txt');assert.notEqual(r.status,200);
 }finally{await new Promise(resolve=>server.close(resolve));cleanup(f)}
});
test('responsive frontend contains seven resolution presets and accessible editing surfaces',()=>{
 const html=fs.readFileSync(path.join(ROOT,'tools/story-studio/public/index.html'),'utf8');
 const css=fs.readFileSync(path.join(ROOT,'tools/story-studio/public/style.css'),'utf8');
 const app=fs.readFileSync(path.join(ROOT,'tools/story-studio/public/app.js'),'utf8');
 for(const r of ['1280x720','1560x720','1920x1080','1920x1200','2360x1640','2160x1620','3440x1440'])assert.ok(html.includes(r));
 for(const w of ['max-width:1380px','max-width:1060px','max-width:720px','max-width:390px'])assert.ok(css.includes(w));
 assert.match(css,/safe-area-inset-top/);assert.match(app,/ResizeObserver/);assert.match(app,/startFigureDrag/);assert.match(app,/assetCategory/);
});
test('browser controller smoke: bootstrap, phase switch, new line, asset binding and tablet preview',async()=>{
 const vm=require('node:vm');
 const dom=new Map();
 const node=(id)=>{if(!dom.has(id))dom.set(id,{id,style:{},dataset:{},value:'',textContent:'',innerHTML:'',hidden:false,checked:false,clientWidth:740,clientHeight:340,
   classList:{add(){},remove(){},toggle(){}},querySelectorAll(){return []},addEventListener(){},setPointerCapture(){}});return dom.get(id);};
 const document={getElementById:node,addEventListener(){},createElement(){return {click(){},set type(x){},set accept(x){}}}};
 const window={addEventListener(){}};
 const p=actual.published();const bootstrap={catalog:p.catalog,scripts:p.scripts,assets:actual.assets(),baseFingerprint:p.baseFingerprint,publishedFingerprint:p.baseFingerprint,draftUpdatedAt:null,draftStale:false};
 const context=vm.createContext({document,window,console,setTimeout,clearTimeout,setInterval,clearInterval,structuredClone,confirm:()=>true,prompt:()=>null,
   fetch:async()=>({ok:true,json:async()=>bootstrap}),ResizeObserver:class{observe(){}},Audio:class{pause(){}play(){return Promise.resolve()}},URL,Blob});
 const code=fs.readFileSync(path.join(ROOT,'tools/story-studio/public/app.js'),'utf8');
 vm.runInContext(fs.readFileSync(path.join(ROOT,'tools/story-studio/public/story-layout.js'),'utf8'),context);
 vm.runInContext(code,context,{filename:'app.js'});
 await new Promise(r=>setTimeout(r,25));
 assert.match(node('storyTree').innerHTML,/旧驿道的求救/);
 assert.match(node('inspectorContent').innerHTML,/背景/);
 vm.runInContext("selectPhase('postBattle');",context);
 assert.match(node('timeline').innerHTML,/城堡连自己的人都快养不活|那个人刚才拿着刀要砍你/);
 for(const [w,h] of [[1280,720],[1560,720],[1920,1080],[1920,1200],[2360,1640],[2160,1620],[3440,1440]]){
  vm.runInContext(`state.resolution='${w}x${h}';renderStage();`,context);
  assert.ok(Math.abs(vm.runInContext('state.virtualWidth',context)-720*w/h)<.01,`logical width ${w}x${h}`);
  assert.ok(vm.runInContext('state.stageScale',context)>0,'preview scale positive');
 }
 vm.runInContext("state.resolution='2160x1620';renderStage();",context);
 assert.match(node('footerMeta').textContent,/平板模式/);
 vm.runInContext("addLine();",context);
 assert.match(node('timeline').innerHTML,/新台词/);
 vm.runInContext("chooseAsset('line.portrait','ravenholdt/portraits/lorn');",context);
 assert.match(node('stageArt').innerHTML,/lorn.png/);
 clearTimeout(vm.runInContext('state.saveTimer',context));
});
