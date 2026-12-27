'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../../..');
test('UTF-8 pipe under CP936 and automatic batch publish with two saved rule drafts',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'s37-utf8-'));let server;
 const prior=process.env.PYTHONIOENCODING;process.env.PYTHONIOENCODING='cp936:surrogateescape';
 try{
  for(const name of ['assets','tools'])fs.cpSync(path.join(root,name),path.join(dir,name),{recursive:true,filter:f=>!f.includes('__pycache__')});
  if(fs.existsSync(path.join(root,'node_modules/typescript')))fs.cpSync(path.join(root,'node_modules/typescript'),path.join(dir,'node_modules/typescript'),{recursive:true});
  const tool=path.join(dir,'tools/story-studio'),api=require(path.join(tool,'core.js'));
  server=require(path.join(tool,'server.js')).createServer(api);await new Promise(r=>server.listen(0,'127.0.0.1',r));
  async function req(route,body){const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+route,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Story-Studio':'1'},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};}
  const p=api.published(),rules={};let removedEvent;
  const mapRegistry=path.join(dir,'assets/scripts/BattleView/map/TacticalMapRegistry.ts'),mapRegistryHd=fs.readFileSync(mapRegistry,'utf8').slice(fs.readFileSync(mapRegistry,'utf8').indexOf('/** Visual-only HD map'));
  for(const node of ['0-1','0-2']){
   const get=(await req('scenario?node='+node)).data;const source=get.source;const event=source.events.find(e=>e.presentationId);const id=event.presentationId;
   const dialogue=p.scripts.scripts[node].combatEvents.find(e=>e.id===id);
   if(node==='0-1'){removedEvent=structuredClone(event);source.events=source.events.filter(e=>e!==event);p.scripts.scripts[node].combatEvents=p.scripts.scripts[node].combatEvents.filter(e=>e.id!==id);}else{dialogue.id='fix4-rebound';event.presentationId=dialogue.id;}
   rules[node]={source,expectedSource:get.fingerprint};
   assert.equal((await req('scenario/draft',rules[node])).status,200);
  }
  p.scripts.scripts['0-1'].phases.scene[0].text='鸦巢堡：测试𠮷字与😀';
  const body={...p,...rules['0-2'],includeSavedDrafts:true};
  assert.equal((await req('draft',body)).status,200);
  const formal=[api.CATALOG_FILE,api.SCRIPTS_FILE,path.join(api.RESOURCES,'v11packs/story-battles.json'),...['0-1','0-2'].map(n=>path.join(tool,'scenarios',n+'.json'))];const before=formal.map(f=>fs.readFileSync(f));
  let r=await req('scenario/compile',{...body,includeSavedDrafts:false});assert.equal(r.status,200,JSON.stringify(r.data));assert.deepEqual(r.data.jointNodes,['0-1','0-2']);assert.deepEqual(r.data.ruleInputs.map(x=>x.source),['saved-draft','current-editor']);
  const reverse=await req('scenario/compile',{...p,...rules['0-1'],includeSavedDrafts:false});assert.equal(reverse.status,200,JSON.stringify(reverse.data));assert.deepEqual(reverse.data.jointNodes,['0-1','0-2']);assert.deepEqual(reverse.data.ruleInputs.map(x=>x.source),['current-editor','saved-draft']);
  // A genuinely missing presentation in the saved peer draft must still block either entry.
  const invalid=structuredClone(rules['0-1']);invalid.source.events.push({...removedEvent,presentationId:'fix4-truly-missing'});assert.equal((await req('scenario/draft',invalid)).status,200);
  const missing=await req('scenario/compile',body);assert.equal(missing.status,422);assert.match(missing.data.error,/fix4-truly-missing.*node 0-1.*已保存规则草稿/);
  assert.equal((await req('scenario/draft',rules['0-1'])).status,200);
  const python=(await req('environment')).data.python;
  const registryCode=['import sys','sys.path.insert(0,'+JSON.stringify(tool.replace(/\\/g,'/'))+')','import compile_scenario as c','prev=c.REG.read_text(encoding="utf-8")','out=c.registry_source({"scenario.v11-lab":"battle-maps/v11-lab/v11-lab","story.0-1":"battle-maps/story-0-1/story-0-1","story.1-1":"battle-maps/story-1-1/story-1-1"},prev).decode("utf-8")','assert "battle-maps/story-1-1/story-1-1" in out, "new map missing from SCENARIO_MAPS"','assert out.endswith(prev[prev.index("/** Visual-only HD map"):]), "HD table not preserved verbatim when SCENARIO_MAPS changes"','assert "export const HD_SCENARIO_MAPS" in out and "export const HD_MAP_TILE_SIZE = 128;" in out','fresh=c.registry_source({"scenario.v11-lab":"battle-maps/v11-lab/v11-lab"},None).decode("utf-8")','assert "export const SCENARIO_MAPS" in fresh and "export const HD_SCENARIO_MAPS" in fresh and "export const HD_MAP_TILE_SIZE = 128;" in fresh, "fallback template must still export HD"','print("REGISTRY_HD_OK")'].join('\n');
  const registryUnit=spawnSync(python.exe,[...python.prefix,'-c',registryCode],{encoding:'utf8',timeout:30000});
  assert.equal(registryUnit.status,0,String(registryUnit.stderr||registryUnit.stdout));
  const direct=spawnSync(python.exe,[...python.prefix,path.join(tool,'compile_scenario.py'),'--stdin','--expected',body.expectedSource],{input:Buffer.from(JSON.stringify({source:body.source,story:{catalog:p.catalog,scripts:p.scripts},storyHashes:Object.fromEntries(formal.slice(0,2).map(f=>[path.basename(f),crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')])),additionalDrafts:{'0-1':rules['0-1']}}),'utf8'),env:{...process.env,PYTHONUTF8:'0',PYTHONIOENCODING:'cp936:surrogateescape'},timeout:90000});
  assert.equal(direct.status,0,String(direct.stdout)+String(direct.stderr));const directResult=JSON.parse(direct.stdout);
  r=await req('scenario/compile',body);assert.equal(r.status,200,JSON.stringify(r.data));assert.deepEqual(r.data.jointNodes,['0-1','0-2']);assert.equal(r.data.candidate,directResult.candidate);assert.deepEqual(formal.map(f=>fs.readFileSync(f)),before);
  const publish={...body,confirm:true,candidate:r.data.candidate,confirmedNodes:r.data.jointNodes};
  assert.equal((await req('scenario/publish',{...publish,confirmedNodes:['0-2']})).status,409);
  assert.equal((await req('scenario/publish',{...publish,includeSavedDrafts:false,confirmedNodes:undefined})).status,409);
  const changed=structuredClone(rules['0-1']);changed.source.seed++;assert.equal((await req('scenario/draft',changed)).status,200);
  r=await req('scenario/publish',publish);assert.equal(r.status,422);assert.match(r.data.error,/Preview expired/);assert.deepEqual(formal.map(f=>fs.readFileSync(f)),before);
  assert.equal((await req('scenario/draft',rules['0-1'])).status,200);
  r=await req('scenario/publish',publish);assert.equal(r.status,200,JSON.stringify(r.data));assert.ok(mapRegistryHd.includes('export const HD_SCENARIO_MAPS')&&mapRegistryHd.includes('export const HD_MAP_TILE_SIZE = 128;'),'fixture registry carries HD exports');const mapRegistryAfter=fs.readFileSync(mapRegistry,'utf8');assert.ok(mapRegistryAfter.includes('export const SCENARIO_MAPS'),'publish keeps SCENARIO_MAPS');assert.ok(mapRegistryAfter.endsWith(mapRegistryHd),'publish keeps the published HD map table verbatim');for(const entry of ['"scenario.v11-lab": "battle-maps/v11-lab/v11-lab"','"story.0-1": "battle-maps/story-0-1/story-0-1"','"story.0-2": "battle-maps/story-0-2/story-0-2"'])assert.ok(mapRegistryAfter.includes(entry),'publish keeps existing map entry '+entry);assert.deepEqual(api.published().scripts,p.scripts);assert.equal(api.published().scripts.scripts['0-1'].phases.scene[0].text,'鸦巢堡：测试𠮷字与😀');
  for(const n of ['0-1','0-2']){assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tool,'scenarios',n+'.json'))),rules[n].source);assert.equal(fs.existsSync(path.join(api.STATE,'scenario-drafts',n+'.json')),false);assert.equal(r.data.battleLinks[n],rules[n].source.map);}
 }finally{if(prior===undefined)delete process.env.PYTHONIOENCODING;else process.env.PYTHONIOENCODING=prior;if(server)await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});}
});
