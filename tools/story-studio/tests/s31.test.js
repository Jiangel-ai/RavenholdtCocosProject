'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vm=require('node:vm');
const core=require('../core'),{createServer}=require('../server');
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
test('S3-1 anchor/size/dim fields are compatible and invalid values rejected',()=>{
 const p=core.published(),s=structuredClone(p.scripts),l=s.scripts['0-1'].phases.scene[0];delete l.cast;delete l.speakerCharacterId;l.portrait='ravenholdt/portraits/lorn';l.position={x:0,y:0,scale:1,anchor:{horizontal:'left',vertical:'dialogueTop',offsetX:30,offsetY:0},sizeMode:'viewportWidth',sizeRatio:.3};l.dimAll=true;
 assert.equal(core.validate(p.catalog,s).ok,true);l.position.anchor.offsetY='0';assert.equal(core.validate(p.catalog,s).ok,false);l.position.anchor.offsetY=0;l.position.sizeRatio=2;assert.equal(core.validate(p.catalog,s).ok,false);l.position.sizeRatio=.3;l.dimAll='true';assert.equal(core.validate(p.catalog,s).ok,false);
});
test('browser layout: real fitted edge, width ratio, dim-all and legacy compatibility',()=>{
 const ctx=vm.createContext({});vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/story-layout.js'),'utf8'),ctx);const l=ctx.StoryLayout;
 for(const w of [960,1280,1560,1720]){const p=l.figureRect(w,false,{x:0,y:0,scale:1,anchor:{horizontal:'left',vertical:'dialogueTop',offsetX:30,offsetY:0},sizeMode:'viewportWidth',sizeRatio:.25},600,1000);assert.ok(Math.abs(p.x-p.width/2+w/2-30)<.001);assert.equal(p.y-p.height/2,-147.5);assert.equal(p.width,w*.25);}
 assert.equal(l.isDimmed({dimAll:true,speakerCharacterId:'lorn'},'lorn'),true);assert.equal(l.isDimmed({speakerCharacterId:'lorn'},'lorn'),false);assert.equal(l.isDimmed({speakerCharacterId:'lorn'},'kai'),true);assert.equal(l.figureRect(960,false,{x:.5,y:0}).x,365);
});
test('TMX API reads real lab and generates unchanged candidate; rejects traversal and writes nothing',async()=>{
 const tmx=path.join(core.RESOURCES,'battle-maps/v11-lab/v11-lab.tmx'),pack=path.join(core.RESOURCES,'v11packs/playtest-tactical.json'),before=[hash(tmx),hash(pack),hash(core.CATALOG_FILE),hash(core.SCRIPTS_FILE)];
 const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 try{let r=await fetch(url+'/api/battlefields');assert.equal(r.status,200);const maps=await r.json();assert.ok(maps.some(m=>m.scenarioId==='scenario.v11-lab'));r=await fetch(url+'/api/battlefield?file='+encodeURIComponent('battle-maps/v11-lab/v11-lab.tmx'));assert.equal(r.status,200);const d=await r.json();assert.deepEqual(d.errors,[]);assert.deepEqual(d.changes,[]);assert.equal(d.candidate.units.length,4);assert.equal(d.layers[0].name,'Background');assert.equal(d.objects.length,6);assert.equal(d.fingerprint.length,64);r=await fetch(url+'/api/battlefield?file='+encodeURIComponent('battle-maps/../../story/story_catalog.json'));assert.equal(r.status,400);assert.deepEqual([hash(tmx),hash(pack),hash(core.CATALOG_FILE),hash(core.SCRIPTS_FILE)],before);}finally{await new Promise(r=>server.close(r));}
});
test('S3-1 preview map association survives isolated draft save and publication without changing official binding',()=>{
 const os=require('node:os'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'rh-s31-'));try{
 const tool=path.join(dir,'tools/story-studio'),story=path.join(dir,'assets/resources/story');fs.mkdirSync(tool,{recursive:true});fs.mkdirSync(story,{recursive:true});
 for(const f of ['core.js','character_library.json','approved_scenarios.json'])fs.copyFileSync(path.join(__dirname,'..',f),path.join(tool,f));
 for(const f of ['story_catalog.json','dialogue_scripts.json'])fs.copyFileSync(path.join(core.RESOURCES,'story',f),path.join(story,f));
 // Baseline story may reference existing images; copy only resource records used by it.
 const p=core.published();for(const a of core.assets()){if(a.kind!=='image')continue;const dst=path.join(dir,'assets/resources',a.file);fs.mkdirSync(path.dirname(dst),{recursive:true});fs.copyFileSync(path.join(core.RESOURCES,a.file),dst);}
 fs.mkdirSync(path.join(tool,'public'),{recursive:true});fs.copyFileSync(path.join(__dirname,'../public/acg-contract.js'),path.join(tool,'public/acg-contract.js'));const c=require(path.join(tool,'core.js'));const original=c.published();const battleLinks={'0-1':'battle-maps/v11-lab/v11-lab.tmx'};c.saveDraft({...original,battleLinks});assert.deepEqual(c.loadDraft().battleLinks,battleLinks);assert.equal(c.publishDraft().published,true);assert.deepEqual(c.loadDraft().battleLinks,battleLinks);assert.deepEqual(c.published().catalog,original.catalog);assert.throws(()=>c.saveDraft({...original,battleLinks:{'0-1':'../outside.tmx'}}),/DRAFT_INVALID_BATTLE_LINKS/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
