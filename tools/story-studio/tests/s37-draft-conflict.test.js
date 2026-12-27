'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=path.resolve(__dirname,'../../..');
test('HTTP stale story draft recovery preserves rules and deleted presentation; requires explicit choice and fresh review',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'s37-conflict-'));let server;
 try{
  for(const name of ['assets','tools'])fs.cpSync(path.join(root,name),path.join(dir,name),{recursive:true,filter:f=>!f.includes('__pycache__')});
  if(fs.existsSync(path.join(root,'node_modules/typescript')))fs.cpSync(path.join(root,'node_modules/typescript'),path.join(dir,'node_modules/typescript'),{recursive:true});
  const tool=path.join(dir,'tools/story-studio'),api=require(path.join(tool,'core.js'));
  server=require(path.join(tool,'server.js')).createServer(api);await new Promise(r=>server.listen(0,'127.0.0.1',r));
  async function req(route,body){const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+route,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Story-Studio':'1'},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};}
  const p=api.published(),get=(await req('scenario?node=0-2')).data,source=get.source;
  const id='victory-1';delete source.events.find(e=>e.presentationId===id).presentationId;
  p.scripts.scripts['0-2'].combatEvents=p.scripts.scripts['0-2'].combatEvents.filter(e=>e.id!==id);
  const payload={...p,source,expectedSource:get.fingerprint,battleLinks:{'0-2':source.map}};
  assert.equal((await req('draft',payload)).status,200);
  // Simulate another editor changing the published file after draft creation.
  const external=api.published().scripts;external.scripts['0-1'].phases.scene[0].text='外部修改';fs.writeFileSync(api.SCRIPTS_FILE,JSON.stringify(external));
  assert.equal((await req('scenario/draft',payload)).status,200);
  const ruleFile=path.join(api.STATE,'scenario-drafts/0-2.json'),ruleBefore=fs.readFileSync(ruleFile);
  const formal=[api.CATALOG_FILE,api.SCRIPTS_FILE,path.join(api.RESOURCES,'v11packs/story-battles.json')],before=formal.map(f=>fs.readFileSync(f));
  let r=await req('scenario/compile',payload);assert.equal(r.status,409);assert.equal(r.data.error,'PUBLISHED_CHANGED_RELOAD');
  assert.equal((await req('bootstrap')).data.draftStale,true);
  let c=(await req('draft/conflict')).data;assert.equal(c.stale,true);assert.equal(c.draft.scripts.scripts['0-2'].combatEvents.some(e=>e.id===id),false);
  const choices={confirm:true,catalogChoice:'draft',scriptsChoice:'draft',draftToken:c.draftToken,publishedFingerprint:c.published.baseFingerprint};
  assert.equal((await req('draft/resolve-conflict',{...choices,confirm:false})).status,400);
  assert.equal((await req('draft/resolve-conflict',{...choices,draftToken:'invalid'})).status,400);
  assert.equal((await req('draft/resolve-conflict',{...choices,publishedFingerprint:'invalid'})).status,400);
  r=await req('draft/resolve-conflict',choices);assert.equal(r.status,200,JSON.stringify(r.data));
  assert.deepEqual(formal.map(f=>fs.readFileSync(f)),before);assert.deepEqual(fs.readFileSync(ruleFile),ruleBefore);
  const backup=path.join(dir,r.data.backup);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(backup,'draft.json'))),c.draft);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(backup,'published.json'))),c.published);
  const b=(await req('bootstrap')).data;assert.equal(b.draftStale,false);assert.deepEqual(b.scripts,p.scripts);assert.deepEqual(b.battleLinks,payload.battleLinks);
  assert.equal((await req('draft/resolve-conflict',choices)).status,400);
  const body={...payload,catalog:b.catalog,scripts:b.scripts,baseFingerprint:b.baseFingerprint};
  r=await req('scenario/compile',body);assert.equal(r.status,200,JSON.stringify(r.data));assert.deepEqual(formal.map(f=>fs.readFileSync(f)),before);
  r=await req('scenario/publish',{...body,confirm:true,candidate:r.data.candidate});assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.published,true);
  assert.equal(api.published().scripts.scripts['0-2'].combatEvents.some(e=>e.id===id),false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(tool,'scenarios/0-2.json'))).events.some(e=>e.presentationId===id),false);
  assert.equal(fs.existsSync(ruleFile),false);
  // Also verify choosing published data is explicit and keeps a backup of discarded edits.
  const fresh=api.published();const edited=structuredClone(fresh);edited.scripts.scripts['0-1'].phases.scene[0].text='草稿独有';api.saveDraft(edited);
  const changed=structuredClone(fresh.scripts);changed.scripts['0-1'].phases.scene[0].text='正式独有';fs.writeFileSync(api.SCRIPTS_FILE,JSON.stringify(changed));
  c=api.draftConflict();const restore=api.resolveDraftConflict({confirm:true,catalogChoice:'published',scriptsChoice:'published',draftToken:c.draftToken,publishedFingerprint:c.published.baseFingerprint});
  assert.equal(api.loadDraft().scripts.scripts['0-1'].phases.scene[0].text,'正式独有');assert.equal(JSON.parse(fs.readFileSync(path.join(dir,restore.backup,'draft.json'))).scripts.scripts['0-1'].phases.scene[0].text,'草稿独有');
 }finally{if(server)await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});}
});
