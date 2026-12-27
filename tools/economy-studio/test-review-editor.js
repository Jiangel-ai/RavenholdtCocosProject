// DOM/event stub; not a real-browser test. Inputs use generated authoritative fixtures.
const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const root=path.resolve(__dirname,'../..'),dir=path.resolve(process.argv[2]||path.join(__dirname,'review-v1/data'));
const read=n=>JSON.parse(fs.readFileSync(path.join(dir,n),'utf8'));
class Node {constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.value='';this.disabled=false;}append(...n){this.children.push(...n);}replaceChildren(...n){this.children=n;}click(){this.onclick?.();}}
const ids=['catalog','draft','binding','editor','stages','equipment-ref','equipment','item-ref','items','tasks','add-equipment','add-item','add-task','download','status'];
const elements=Object.fromEntries(ids.map(id=>[id,new Node('div')]));let blob,clicked=false;
const ctx={document:{getElementById:id=>elements[id],createElement:t=>{const n=new Node(t);if(t==='a')n.click=()=>{clicked=true;};return n;}},Blob,URL:{createObjectURL:b=>{blob=b;return'blob:test';},revokeObjectURL(){}},setTimeout:f=>f()};
const flatten=n=>[n,...n.children.flatMap(flatten)];const field=(n,title)=>flatten(n).find(x=>x.tag==='label'&&x.textContent===title).children[0];
const set=(n,title,value,event='oninput')=>{const f=field(n,title);f.value=value;f[event]();};
const press=(n,title)=>flatten(n).find(x=>x.tag==='button'&&x.textContent===title).click();
const file=v=>({target:{files:[new Blob([JSON.stringify(v)])]}});
vm.runInNewContext(fs.readFileSync(path.join(root,'tools/story-studio/public/economy-review.js'),'utf8'),ctx);
(async()=>{const c=read('catalog.json'),d=read('example-draft.json');await elements.catalog.onchange(file(c));await elements.draft.onchange(file(d));assert(!elements.editor.disabled);assert.equal(elements.tasks.children.length,4);
 set(elements.stages.children[1],'金币','1525');elements['add-equipment'].click();let e=elements.equipment.children[0];set(e,'hp 基础','5');set(e,'hp 16位掩码','32769');set(e,'审核说明','仅测试');
 elements['add-item'].click();let item=elements.items.children[0];set(item,'候选说明','仅测试');set(item,'候选经验（非运行值）','150');
 elements['add-task'].click();let t=()=>elements.tasks.children.at(-1);set(t(),'标题','测试任务');set(t(),'条件','hallAtLeast','onchange');set(t(),'大厅等级','3');set(t(),'前置任务ID','newbie.hall_two');press(t(),'新增奖励');set(t(),'奖励类型','fortressResource','onchange');set(t(),'奖励','gold','onchange');set(t(),'数量','100');
 elements.download.click();assert(clicked);let out=JSON.parse(await blob.text());assert.equal(out.jointManifest.firstClearResources['story.0-2'].gold,1525);assert.equal(out.equipmentProposals[0].baseStats.hp,5);assert.equal(out.equipmentProposals[0].growthMask16.hp,32769);assert.equal(out.itemProposals[0].proposedEffect.amount,150);assert.equal(out.tasks.at(-1).rewards[0].quantity,100);assert.strictEqual(out.productionEnabled,false);assert.strictEqual(out.mutationEnabled,false);
 const wrong=JSON.parse(JSON.stringify(c));wrong.joint.region='global';await elements.catalog.onchange(file(wrong));assert(elements.editor.disabled);clicked=false;elements.download.click();assert(!clicked);await elements.catalog.onchange(file(c));assert(!elements.editor.disabled);assert.equal(field(elements.stages.children[1],'金币').value,1525);
 if(process.argv[3])fs.writeFileSync(process.argv[3],JSON.stringify(out));console.log('PASS: DOM stub stage/equipment/item/task editing, export, version mismatch and preserved draft recovery');
})().catch(e=>{console.error(e);process.exitCode=1;});
