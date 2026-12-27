'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../../..');
const id='victory-1';
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v,null,2)+'\n').digest('hex');
function fixture(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'s37-refs-'));
 const tool=path.join(dir,'tools/story-studio');
 fs.cpSync(path.join(root,'assets/resources'),path.join(dir,'assets/resources'),{recursive:true});
 fs.cpSync(path.join(root,'tools/story-studio'),tool,{recursive:true,filter:f=>!f.includes('__pycache__')});
 const api=require(path.join(tool,'core.js')),source=JSON.parse(fs.readFileSync(path.join(tool,'scenarios/0-2.json'),'utf8'));
 const p=api.published();p.scripts.scripts['0-2'].combatEvents=p.scripts.scripts['0-2'].combatEvents.filter(e=>e.id!==id);
 const draftPath=path.join(api.STATE,'scenario-drafts/0-2.json');
 const save=(value,expectedSource=digest(source))=>{fs.mkdirSync(path.dirname(draftPath),{recursive:true});fs.writeFileSync(draftPath,JSON.stringify({source:value,expectedSource}));};
 return {api,p,source,save,close:()=>fs.rmSync(dir,{recursive:true,force:true})};
}
test('deleted presentation: actual rule reference is an error; detached saved rule draft is pending joint publication',()=>{
 const f=fixture();try{
 let r=f.api.validate(f.p.catalog,f.p.scripts);assert.equal(r.ok,false);assert.ok(r.errors.some(x=>x.message.includes('当前规则源仍引用已缺失演出 '+id)));assert.deepEqual(r.jointNodes,['0-2']);
 const unbound=structuredClone(f.source);delete unbound.events.find(e=>e.presentationId===id).presentationId;
 f.save(unbound);r=f.api.validate(f.p.catalog,f.p.scripts);assert.equal(r.ok,true);assert.ok(r.warnings.some(x=>x.message.includes('已保存规则草稿已无演出 '+id)));assert.deepEqual(r.jointNodes,['0-2']);
 const files=[f.api.CATALOG_FILE,f.api.SCRIPTS_FILE,path.join(f.api.RESOURCES,'v11packs/story-battles.json')];const before=files.map(x=>fs.readFileSync(x));
 f.api.saveDraft(f.p);const result=f.api.publishDraft();assert.equal(result.published,false);assert.ok(result.validation.errors.some(x=>x.message.includes('需要联合发布')));assert.deepEqual(files.map(x=>fs.readFileSync(x)),before);
 f.save(unbound,'stale');r=f.api.validate(f.p.catalog,f.p.scripts);assert.equal(r.ok,false);assert.ok(r.errors.some(x=>x.message.includes('规则草稿基线待确认')));
 f.save(f.source);r=f.api.validate(f.p.catalog,f.p.scripts);assert.equal(r.ok,false);assert.ok(r.errors.some(x=>x.message.includes('已保存规则草稿仍引用')));
 }finally{f.close();}
});
test('unreferenced presentation and unchanged compiled node: no spurious joint requirement; changed compiled dialogue still requires joint publish',()=>{
 const f=fixture();try{
 const p=f.api.published();let r=f.api.validate(p.catalog,p.scripts);assert.equal(r.ok,true);assert.deepEqual(r.jointNodes,[]);
 p.scripts.scripts['0-2'].combatEvents.push({id:'unlinked-test',when:{kind:'battleStart'},lines:[{text:'测试独立演出'}]});r=f.api.validate(p.catalog,p.scripts);assert.equal(r.ok,true);assert.deepEqual(r.jointNodes,['0-2']);
 p.scripts.scripts['0-2'].combatEvents.pop();r=f.api.validate(p.catalog,p.scripts);assert.equal(r.ok,true);assert.deepEqual(r.jointNodes,[]);
 }finally{f.close();}
});
