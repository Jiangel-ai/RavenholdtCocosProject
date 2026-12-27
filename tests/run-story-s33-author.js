const assert=require('node:assert/strict');
const core=require('../tools/story-studio/core');
const {catalog,scripts}=core.published();
const sec=catalog.books.flatMap(b=>b.chapters.flatMap(c=>c.sections)).find(s=>s.id==='0-2');
for(const [rule,ok] of [
 [{kind:'or',conditions:[{kind:'heroLevel',id:'lorn',min:5},{kind:'and',conditions:[{kind:'storyCompleted',id:'0-1'}]}]},true],
 [{kind:'or',conditions:[]},false],
 [{kind:'or',conditions:[{kind:'heroLevel',id:'lorn',min:0}]},false]
]){sec.unlockConditions=[rule];assert.equal(!core.checkProject(catalog,scripts).errors.some(e=>e.where.includes('unlockConditions')),ok);}
console.log('S3-3 author validation: 3 assertions passed');
