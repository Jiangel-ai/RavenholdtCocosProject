'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const vm=require('node:vm');
const ROOT=path.resolve(__dirname,'../../..');
const core=require('../core');const {createServer}=require('../server');
// Decision 1: 4 starter characters + approved presentation-only aliases (not formal battle registrations).
const STARTERS=['lorn','kai','veil','elia'];
function approvedActorAliases(){return JSON.parse(fs.readFileSync(path.join(core.RESOURCES,'story','approved_actor_catalog.json'),'utf8')).actors;}
function fixture(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ravenholdt-s2-'));
 const tool=path.join(dir,'tools/story-studio'),res=path.join(dir,'assets/resources');
 fs.mkdirSync(tool,{recursive:true});fs.mkdirSync(path.join(res,'story'),{recursive:true});
 for(const f of ['core.js','character_library.json','approved_scenarios.json'])fs.copyFileSync(path.join(ROOT,'tools/story-studio',f),path.join(tool,f));
 for(const f of ['story_catalog.json','dialogue_scripts.json'])fs.copyFileSync(path.join(ROOT,'assets/resources/story',f),path.join(res,'story',f));
 const keys=new Set(['fortress/art/background/ft_bg_sky_01',...STARTERS.map(id=>'ravenholdt/portraits/'+id)]);
 const library=JSON.parse(fs.readFileSync(path.join(ROOT,'tools/story-studio/character_library.json'),'utf8'));
 for(const ch of library.characters)for(const key of Object.values(ch.expressions||{}))keys.add(key);
 for(const key of keys){
  const rel=key+'.png';fs.mkdirSync(path.dirname(path.join(res,rel)),{recursive:true});fs.copyFileSync(path.join(ROOT,'assets/resources',rel),path.join(res,rel));
 }
 fs.mkdirSync(path.join(tool,'public'),{recursive:true});fs.copyFileSync(path.join(__dirname,'../public/acg-contract.js'),path.join(tool,'public/acg-contract.js'));return {dir,api:require(path.join(tool,'core.js'))};
}
function clean(f){fs.rmSync(f.dir,{recursive:true,force:true});}
function makeCast(){return [
 {characterId:'lorn',expression:'normal',portrait:'ravenholdt/portraits/lorn',position:{x:-.65,y:-.1,scale:.9}},
 {characterId:'kai',expression:'normal',portrait:'ravenholdt/portraits/kai',position:{x:.65,y:-.1,scale:.9}}
];}
test('S2 four starter characters are mapped to real resources, without fabricating expressions',()=>{
 const lib=core.characterLibrary();const r=core.validateCharacterLibrary(lib);
 assert.equal(r.ok,true,JSON.stringify(r.errors));
 const aliases=approvedActorAliases();
 assert.deepEqual(lib.characters.slice(0,STARTERS.length).map(ch=>ch.id),STARTERS);
 assert.deepEqual(lib.characters.slice(STARTERS.length).map(ch=>ch.id).sort(),aliases.map(a=>a.actor).sort());
 assert.equal(lib.characters.length,STARTERS.length+aliases.length);
 assert.equal(new Set(lib.characters.map(ch=>ch.id)).size,lib.characters.length);
 for(const ch of lib.characters){assert.deepEqual(Object.keys(ch.expressions),['normal']);assert.ok(core.assets().some(a=>a.key===ch.expressions.normal&&a.imported));}
});
test('S2 character library: validation, persistence, invalid input and unchanged Cocos story files',()=>{
 const f=fixture();try{
  const original=f.api.published();const lib=f.api.characterLibrary();
  lib.characters[0].name='洛恩（测试）';
  assert.equal(f.api.saveCharacterLibrary(lib).saved,true);
  assert.equal(f.api.characterLibrary().characters[0].name,'洛恩（测试）');
  assert.equal(f.api.published().baseFingerprint,original.baseFingerprint);
  const invalid=structuredClone(lib);invalid.characters[0].expressions.angry='nonexistent.png';
  assert.equal(f.api.saveCharacterLibrary(invalid).saved,false);
  invalid.characters[0].expressions.angry='../secret';assert.equal(f.api.saveCharacterLibrary(invalid).saved,false);
  invalid.characters[0].expressions.angry='ravenholdt/portraits/kai';invalid.characters[1].id='lorn';
  assert.equal(f.api.saveCharacterLibrary(invalid).saved,false);
  assert.equal(f.api.characterLibrary().characters[0].name,'洛恩（测试）');
 }finally{clean(f)}
});
test('S2 multi-character dialogue validates explicit snapshots and retains legacy lines',()=>{
 const f=fixture();try{
  const p=f.api.published(),scripts=structuredClone(p.scripts),line=scripts.scripts['0-1'].phases.scene[0];
  delete line.portrait;line.cast=makeCast();line.speakerCharacterId='lorn';
  assert.equal(f.api.validate(p.catalog,scripts).ok,true,JSON.stringify(f.api.validate(p.catalog,scripts).errors));
  const bad=()=>f.api.validate(p.catalog,scripts);
  line.cast[1].characterId='lorn';assert.equal(bad().ok,false);
  line.cast[1].characterId='kai';line.cast[0].position.x=2;assert.equal(bad().ok,false);
  line.cast[0].position.x=-.65;line.speakerCharacterId='elia';assert.equal(bad().ok,false);
  line.speakerCharacterId='lorn';line.image='ravenholdt/portraits/elia';assert.equal(bad().ok,false);
  delete line.image;line.cast[1].portrait='../secret';assert.equal(bad().ok,false);
  line.cast[1].portrait='ravenholdt/portraits/kai';line.cast.push({...makeCast()[0],characterId:'veil',portrait:'ravenholdt/portraits/veil'});
  line.cast.push({...makeCast()[0],characterId:'elia',portrait:'ravenholdt/portraits/elia'});assert.equal(bad().ok,false);
  assert.deepEqual(f.api.published().scripts,p.scripts,'published JSON untouched');
 }finally{clean(f)}
});
test('S2 asset usage indexes multi-character snapshots and authoring expressions',()=>{
 const p=core.published(),s=structuredClone(p.scripts);
 const old=s.scripts['0-1'].phases.scene[0].cast||[];
 const initial=core.assetUsage(p.scripts,core.characterLibrary());
 s.scripts['0-1'].phases.scene[0].cast=makeCast();
 const u=core.assetUsage(s,core.characterLibrary());
 assert.equal(u.counts['ravenholdt/portraits/lorn'],(initial.counts['ravenholdt/portraits/lorn']||0)-old.filter(c=>c.portrait==='ravenholdt/portraits/lorn').length+1);
 assert.ok(u.where['ravenholdt/portraits/lorn'].some(x=>x.includes('人物表现注册表')));
 assert.ok(u.where['ravenholdt/portraits/kai'].some(x=>x.includes('cast[1]')));
});
test('S2 HTTP exposes library and usage; writes require local authoring header',async()=>{
 const f=fixture(),server=createServer(f.api);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const url='http://127.0.0.1:'+server.address().port;
 try{
  let r=await fetch(url+'/api/characters');assert.equal(r.status,200);assert.equal((await r.json()).characters.characters.length,STARTERS.length+approvedActorAliases().length);
  r=await fetch(url+'/api/asset-usage');assert.equal(r.status,200);assert.ok((await r.json()).counts['ravenholdt/portraits/lorn']);
  const body=JSON.stringify(f.api.characterLibrary());
  r=await fetch(url+'/api/characters/save',{method:'POST',headers:{'content-type':'application/json'},body});assert.equal(r.status,403);
  r=await fetch(url+'/api/characters/save',{method:'POST',headers:{'content-type':'application/json','x-story-studio':'1'},body});assert.equal(r.status,200);
  r=await fetch(url+'/api/characters/save',{method:'POST',headers:{'content-type':'application/json','x-story-studio':'1','origin':'https://evil.example'},body});assert.equal(r.status,403);
 }finally{await new Promise(ok=>server.close(ok));clean(f)}
});
test('S2 browser controller: two characters, expression selection, focus, tablet preview and responsive CSS',async()=>{
 const dom=new Map();
 const node=id=>{if(!dom.has(id))dom.set(id,{id,style:{},dataset:{},value:'',textContent:'',innerHTML:'',hidden:false,checked:false,clientWidth:740,clientHeight:340,
   classList:{add(){},remove(){},toggle(){}},querySelectorAll(){return []},addEventListener(){},setPointerCapture(){}});return dom.get(id)};
 const document={getElementById:node,addEventListener(){},createElement(){return {click(){}}}};
 const p=core.published();const bootstrap={catalog:p.catalog,scripts:p.scripts,characters:core.characterLibrary(),assets:core.assets(),baseFingerprint:p.baseFingerprint,publishedFingerprint:p.baseFingerprint,draftUpdatedAt:null,draftStale:false};
 const context=vm.createContext({document,window:{addEventListener(){}},console,setTimeout,clearTimeout,setInterval,clearInterval,structuredClone,confirm:()=>true,prompt:()=>null,
  fetch:async()=>({ok:true,json:async()=>bootstrap}),ResizeObserver:class{observe(){}},Audio:class{pause(){}play(){return Promise.resolve()}},URL,Blob});
 vm.runInContext(fs.readFileSync(path.join(ROOT,'tools/story-studio/public/story-layout.js'),'utf8'),context);
 vm.runInContext(fs.readFileSync(path.join(ROOT,'tools/story-studio/public/app.js'),'utf8'),context,{filename:'app.js'});
 await new Promise(r=>setTimeout(r,25));
 vm.runInContext('delete currentLine().cast; delete currentLine().speakerCharacterId; addCast();addCast();',context);
 assert.match(node('inspectorContent').innerHTML,/同屏人物/);
 assert.match(node('stageArt').innerHTML,/castFigure0/);assert.match(node('stageArt').innerHTML,/castFigure1/);
 vm.runInContext("state.resolution='2160x1620';state.showGuides=true;renderStage();",context);
 assert.ok(vm.runInContext('state.stageScale',context)>0);
 vm.runInContext("updateCastBind('cast.0.expression','normal');",context);
 assert.equal(vm.runInContext('currentLine().cast.length',context),2);
 vm.runInContext('removeCast(1);',context);
 assert.equal(vm.runInContext('currentLine().cast.length',context),1);
 const html=fs.readFileSync(path.join(ROOT,'tools/story-studio/public/index.html'),'utf8');
 const css=fs.readFileSync(path.join(ROOT,'tools/story-studio/public/style.css'),'utf8');
 assert.match(html,/角色表情库/);assert.match(html,/构图辅助线/);
 assert.match(css,/max-width:720px/);assert.match(css,/character-library/);assert.match(css,/safe-area-inset-top/);
 clearTimeout(vm.runInContext('state.saveTimer',context));
});
