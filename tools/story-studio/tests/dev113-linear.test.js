'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const core=require('../core');
test('DEV113 published mainline has 42 ordered prerequisites; broken chain and policy removal rejected',()=>{
 const p=core.published(); const all=p.catalog.books.flatMap(b=>b.chapters.flatMap(c=>c.sections));
 const side=new Set((p.catalog.sideQuests||[]).map(q=>q.sectionId));const main=all.filter(s=>!side.has(s.id));
 assert.equal(main.length,42);assert.equal(p.catalog.mainlineUnlockPolicy,'LINEAR');
 main.forEach((s,i)=>assert.deepEqual(s.unlockConditions,i?[{kind:'storyCompleted',id:main[i-1].id}]:[]));
 const original=core.validate(p.catalog,p.scripts);assert.ok(!original.errors.some(e=>String(e.path).includes('unlockConditions')||String(e.path).includes('mainlineUnlockPolicy')),JSON.stringify(original.errors));
 const broken=structuredClone(p.catalog);broken.books[0].chapters[0].sections[1].unlockConditions=[];
 const r=core.validate(broken,p.scripts);assert.equal(r.ok,false);assert.ok(r.errors.some(e=>JSON.stringify(e).includes('主线须按目录顺序')));
 delete broken.mainlineUnlockPolicy;const r2=core.validate(broken,p.scripts);assert.equal(r2.ok,false);assert.ok(r2.errors.some(e=>JSON.stringify(e).includes('主线线性解锁策略不得移除')));
});
