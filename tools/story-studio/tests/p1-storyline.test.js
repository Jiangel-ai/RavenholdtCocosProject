'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const core=require('../core');
const TOOLS=path.resolve(__dirname,'..');
const has=(r,needle)=>r.errors.some(e=>String(e.message).includes(needle));
const check=(catalog,scripts)=>core.checkProject(catalog,scripts,{originalCatalog:core.published().catalog,approvedScenarios:[]});
const node=(cat,i)=>cat.storylines[0].chapters[0].sections[i];

test('P1-A valid data: side storyline container, semantic node IDs and side scripts pass core validation',()=>{
 const p=core.published();
 const r=check(p.catalog,p.scripts);
 assert.equal(r.ok,true,JSON.stringify(r.errors));
 assert.ok(!r.errors.some(e=>String(e.where).startsWith('storylines')));
 assert.ok(r.warnings.some(w=>w.where==='scripts.side.ash-road.1.combatEvents'));
 assert.equal(p.catalog.version,p.scripts.version);
 assert.ok(p.catalog.storylines[0].chapters[0].sections.every(s=>!p.catalog.books.some(b=>b.chapters.some(c=>c.sections.some(x=>x.id===s.id)))));
 for(const good of ['0-1','side.ash-road.1','side.ash-road.10'])assert.equal(core.isNodeId(good),true,good);
 for(const bad of ['side.ash-road','side.ash-road.0','side.Ash-road.1','side..1','line.ash-road','story.side.ash-road.1'])assert.equal(core.isNodeId(bad),false,bad);
});

test('negative: missing storyline script is rejected',()=>{
 const p=core.published();delete p.scripts.scripts['side.ash-road.2'];
 const r=check(p.catalog,p.scripts);
 assert.equal(r.ok,false);
 assert.ok(has(r,'指向不存在的对白脚本'));
 assert.ok(has(r,'纯剧情节点的对白脚本缺少场前台词'));
});

test('negative: line-internal unlock order must follow the previous section',()=>{
 const p=core.published();node(p.catalog,1).unlockConditions=[];
 let r=check(p.catalog,p.scripts);
 assert.equal(r.ok,false);assert.ok(has(r,'支线须按线内顺序解锁：前一节'));
 const p2=core.published();node(p2.catalog,0).unlockConditions=[{kind:'sideQuestCompleted',id:'side.ash-road.2'}];
 r=check(p2.catalog,p2.scripts);
 assert.equal(r.ok,false);assert.ok(has(r,'支线须按线内顺序解锁：前一节'));
});

test('negative: dialogue completionKind is accepted only inside storylines',()=>{
 const p=core.published();p.catalog.books[0].chapters[0].sections[1].completionKind='dialogue';
 const r=check(p.catalog,p.scripts);
 assert.equal(r.ok,false);assert.ok(has(r,'纯剧情节点仅限支线'));
});

test('negative: side node IDs must be side.<lineName>.<n>, unique and glued to their line',()=>{
 for(const bad of ['side.ashroad.1','side.other.1','81-1']){
  const p=core.published();node(p.catalog,0).id=bad;node(p.catalog,0).scriptId=bad;
  const r=check(p.catalog,p.scripts);
  assert.equal(r.ok,false,bad);
  assert.ok(has(r,'支线节点 id 必须为 side.<本线名>.<序号>，且 id 永不复用'),bad+' '+JSON.stringify(r.errors));
 }
 const dup=core.published();node(dup.catalog,1).id='side.ash-road.1';node(dup.catalog,1).scriptId='side.ash-road.1';
 assert.ok(has(check(dup.catalog,dup.scripts),'支线节点 id 必须为 side.<本线名>.<序号>，且 id 永不复用'));
});

test('negative: legacy sideQuests and storylines cannot be mixed or double-bind one node',()=>{
 const p=core.published();p.catalog.sideQuests=[{id:'line.ash-road',title:'混绑',unlockConditions:[]}];
 let r=check(p.catalog,p.scripts);
 assert.equal(r.ok,false);assert.ok(has(r,'支线定义二选一，不得混绑'));
 const p2=core.published();p2.catalog.sideQuests=[{id:'legacy.one',title:'旧支线一',sectionId:'side.ash-road.1',unlockConditions:[]},{id:'legacy.two',title:'旧支线二',sectionId:'side.ash-road.1',unlockConditions:[]}];
 r=check(p2.catalog,p2.scripts);
 assert.equal(r.ok,false);
 assert.ok(r.errors.filter(e=>String(e.message).includes('支线定义二选一，不得混绑')).length>=2);
});

test('negative: dialogue node cannot bind a battle scenario',()=>{
 const p=core.published();node(p.catalog,1).battleScenarioId='scenario.v11-lab';
 const r=check(p.catalog,p.scripts);
 assert.equal(r.ok,false);assert.ok(has(r,'纯剧情节点不得绑定战斗关卡'));
});

test('negative: a storyline script without its node is an orphan and published IDs cannot disappear',()=>{
 const p=core.published();p.catalog.storylines[0].chapters[0].sections.pop();
 const r=check(p.catalog,p.scripts);
 assert.equal(r.ok,false);
 assert.ok(r.errors.some(e=>e.where==='scripts.side.ash-road.2'&&e.message==='脚本没有对应的节'),JSON.stringify(r.errors));
 assert.ok(has(r,'已发布稳定节 ID 不得删除：side.ash-road.2'));
});

test('negative: dialogue node requires a bound script with scene text',()=>{
 const p=core.published();p.scripts.scripts['side.ash-road.2'].phases.scene=[];
 assert.ok(has(check(p.catalog,p.scripts),'纯剧情节点的对白脚本缺少场前台词'));
 const p2=core.published();node(p2.catalog,1).scriptId=null;
 assert.ok(has(check(p2.catalog,p2.scripts),'纯剧情节点必须绑定对白脚本'));
});

test('negative: line-level unlock conditions cannot reference own nodes and line IDs must be semantic',()=>{
 const p=core.published();p.catalog.storylines[0].unlockConditions=[{kind:'sideQuestCompleted',id:'side.ash-road.1'}];
 let r=check(p.catalog,p.scripts);
 assert.equal(r.ok,false);assert.ok(has(r,'线级解锁条件不得引用本线节点'));
 const p2=core.published();p2.catalog.storylines[0].id='ash-road';
 r=check(p2.catalog,p2.scripts);
 assert.equal(r.ok,false);assert.ok(has(r,'支线线 ID 必须为 line.<名称> 且唯一'));
});

test('negative: line-level unlock conditions cannot require the line itself (recursive C7)',()=>{
 const p=core.published();p.catalog.storylines[0].unlockConditions=[{kind:'sideQuestCompleted',id:'line.ash-road'}];
 let r=check(p.catalog,p.scripts);
 assert.equal(r.ok,false);assert.ok(has(r,'线级解锁条件不得引用本线'),JSON.stringify(r.errors));
 const nested=core.published();nested.catalog.storylines[0].unlockConditions=[{kind:'and',conditions:[{kind:'chapterCompleted',id:'I-1'},{kind:'or',conditions:[{kind:'sideQuestCompleted',id:'line.ash-road'}]}]}];
 r=check(nested.catalog,nested.scripts);
 assert.equal(r.ok,false);assert.ok(has(r,'线级解锁条件不得引用本线'),JSON.stringify(r.errors));
 const bare=core.published();bare.catalog.storylines[0].unlockConditions=[{kind:'sideQuestCompleted',id:'side.ash-road'}];
 r=check(bare.catalog,bare.scripts);
 assert.equal(r.ok,false);assert.ok(has(r,'线级解锁条件不得引用本线'),JSON.stringify(r.errors));
 const fine=core.published();fine.catalog.storylines[0].unlockConditions=[{kind:'and',conditions:[{kind:'chapterCompleted',id:'I-1'},{kind:'accountLevel',min:3}]}];
 assert.equal(check(fine.catalog,fine.scripts).ok,true);
});

test('negative: node-level contentReady must be boolean when present (absent means ready)',()=>{
 const p=core.published();node(p.catalog,0).contentReady='yes';
 let r=check(p.catalog,p.scripts);
 assert.equal(r.ok,false);
 assert.ok(r.errors.some(e=>e.where==='storylines[0].chapters[0].sections[0].contentReady'),JSON.stringify(r.errors));
 const ok=core.published();node(ok.catalog,0).contentReady=false;
 const ready=check(ok.catalog,ok.scripts);
 assert.equal(ready.ok,true,JSON.stringify(ready.errors));
 assert.ok(!ready.errors.some(e=>String(e.where).startsWith('storylines')));
 assert.equal(core.published().catalog.storylines[0].chapters[0].sections[0].contentReady,undefined);
});

test('draft battle links accept semantic side node keys and reject malformed keys',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'rh-p1a-draft-'));
 try{
  fs.mkdirSync(path.join(root,'tools/story-studio/public'),{recursive:true});
  fs.copyFileSync(path.join(TOOLS,'core.js'),path.join(root,'tools/story-studio/core.js'));
  fs.copyFileSync(path.join(TOOLS,'public/acg-contract.js'),path.join(root,'tools/story-studio/public/acg-contract.js'));
  const api=require(path.join(root,'tools/story-studio/core.js'));
  const p=core.published(),base=api.fingerprint(p.catalog,p.scripts);
  const good='battle-maps/story-side-ash-road-1/story-side-ash-road-1.tmx';
  api.saveDraft({catalog:p.catalog,scripts:p.scripts,battleLinks:{'side.ash-road.1':good},baseFingerprint:base});
  assert.equal(api.loadDraft().battleLinks['side.ash-road.1'],good);
  for(const bad of ['side.ash-road','side.ash-road.0','line.ash-road','story.side.ash-road.1','side..1']){
   assert.throws(()=>api.saveDraft({catalog:p.catalog,scripts:p.scripts,battleLinks:{[bad]:good},baseFingerprint:base}),/DRAFT_INVALID_BATTLE_LINKS/,bad);
  }
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('server scenario draft path accepts side storyline nodes and rejects malformed node IDs',async()=>{
 const {createServer}=require('../server');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rh-p1a-srv-'));
 const server=createServer({...core,STATE:dir});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const post=async body=>{const res=await fetch('http://127.0.0.1:'+server.address().port+'/api/scenario/draft',{method:'POST',headers:{'content-type':'application/json','x-story-studio':'1'},body:JSON.stringify(body)});return {status:res.status,data:await res.json()};};
 try{
  const ok=await post({source:{nodeId:'side.ash-road.1',events:[]},expectedSource:'sha'});
  assert.equal(ok.status,200,JSON.stringify(ok.data));
  assert.ok(fs.existsSync(path.join(dir,'scenario-drafts','side.ash-road.1.json')));
  const main=await post({source:{nodeId:'0-1',events:[]},expectedSource:'sha'});
  assert.equal(main.status,200,JSON.stringify(main.data));
  for(const bad of ['side.ash-road.0','side.ash-road','story.side.ash-road.1','81']){
   const r=await post({source:{nodeId:bad,events:[]},expectedSource:'sha'});
   assert.equal(r.status,400,bad);assert.equal(r.data.error,'INVALID_NODE',bad);
  }
 }finally{await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});}
});
