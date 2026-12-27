// Lightweight DOM stub, not a real browser screenshot or interaction test.
const assert=require('assert'),fs=require('fs'),vm=require('vm'),path=require('path');
const root=path.resolve(__dirname,'../..');const read=n=>fs.readFileSync(path.join(root,'server/src/battle/architecture/economy-studio',n),'utf8');
const ids=['draft','catalog','refs','scenario','phase','xp','fixed','pools','costs','apply','save-costs','download','status','binding'];
const elements=Object.fromEntries(ids.map(id=>[id,{value:'',textContent:'',disabled:false,replaceChildren(...options){this.options=options;this.value=options[0]?.value||'';}}]));
let blob,clicked=false;
const ctx={document:{getElementById:id=>elements[id],createElement:()=>({click(){clicked=true;}})},Option:function(label,value){this.label=label;this.value=value;},Blob,URL:{createObjectURL:b=>{blob=b;return 'blob:test';},revokeObjectURL(){}},setTimeout:fn=>fn()};
vm.runInNewContext(fs.readFileSync(path.join(root,'tools/story-studio/public/economy-studio.js'),'utf8'),ctx);
(async()=>{
 assert(elements.download.disabled);
 await elements.draft.onchange({target:{files:[new Blob([read('empty-draft.json')])]}});
 assert(!elements.download.disabled);assert.equal(elements.scenario.value,'story.0-1');
 await elements.catalog.onchange({target:{files:[new Blob([read('catalog.json')])]}});assert(elements.refs.textContent.includes('rh.equipment.sword_1h'));
 elements.xp.value='150';elements.xp.oninput();elements.fixed.value='[{"kind":"stack","templateId":"rh.consumable.ember_soul_essence_large","quantity":2}]';elements.fixed.oninput();
 elements.phase.value='repeat';elements.phase.onchange();assert.equal(elements.xp.value,0);
 elements.pools.value='invalid';elements.pools.oninput();elements.phase.value='first';elements.phase.onchange();assert.equal(elements.phase.value,'repeat');
 elements.pools.value='[]';elements.phase.value='first';elements.phase.onchange();assert.equal(elements.xp.value,150);
 elements.costs.value='[]';elements.download.onclick();assert(clicked);const d=JSON.parse(await blob.text());assert.equal(d.rules['story.0-1'].first.heroXpPerParticipant,150);assert.equal(d.rules['story.0-1'].first.fixed[0].quantity,2);assert.strictEqual(d.productionEnabled,false);
 console.log('editor stub: import, read catalog, edit, phase switch, invalid draft block, export passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
