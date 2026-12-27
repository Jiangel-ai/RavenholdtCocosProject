'use strict';
(() => {
 const $=id=>document.getElementById(id), stats=['hp','atk','pdef','mdef'];
 let catalog=null,draft=null;
 const say=s=>{$('status').textContent=s;};
 const safe=fn=>(...args)=>{try{const p=fn(...args);if(p?.catch)return p.catch(e=>say(e.message));return p;}catch(e){say(e.message);}};
 const canon=x=>JSON.stringify(x, null, 2), normalized=x=>Array.isArray(x)?x.map(normalized):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,normalized(x[k])])):x;
 const same=(a,b)=>JSON.stringify(normalized(a))===JSON.stringify(normalized(b));
 const el=(tag,txt)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;return n;};
 const append=(p,...children)=>{p.append(...children);return p;};
 const child=(p,tag)=>{const n=el(tag);p.append(n);return n;};
 const button=(p,title,fn)=>{const b=el('button',title);b.type='button';b.onclick=safe(fn);p.append(b);return b;};
 const label=(p,title,node)=>append(p,append(el('label',title),node));
 const input=(p,title,val,fn,{min,max}={})=>{const i=el('input');i.type=min===undefined?'text':'number';if(min!==undefined){i.min=min;i.max=max;i.step=1;}i.value=val??'';i.oninput=()=>fn(min===undefined?i.value:i.value===''?null:Number(i.value));label(p,title,i);return i;};
 const select=(p,title,val,opts,fn)=>{const s=el('select');for(const [v,t] of opts){const o=el('option',t);o.value=v;s.append(o);}s.value=val;s.onchange=safe(()=>fn(s.value));label(p,title,s);return s;};
 const eqOptions=()=>catalog.equipment.filter(e=>!e.statsImplemented).map(e=>[e.id,e.name+' · '+e.id]);
 const rewardOptions=kind=>kind==='stack'?catalog.items.map(e=>[e.id,e.name]):kind==='fortressResource'?catalog.resources.map(e=>[e.id,e.name]):catalog.equipment.filter(e=>e.implementedQualities.length).map(e=>[e.id,e.name]);
 const qualityOptions=id=>(catalog.equipment.find(e=>e.id===id)?.implementedQualities||[]).map(q=>[q,q]);
 const remove=(parent,list,index)=>button(parent,'删除',()=>{list.splice(index,1);render();});
 const validPair=()=>{if(!catalog||!draft)return false;const {firstClearResources:_,...a}=catalog.joint;const {firstClearResources:__,...b}=draft.jointManifest;return catalog.auditId===draft.auditId&&same(a,b);};
 const compatible=()=>{if(!validPair())throw Error('目录与草稿版本不匹配，禁止编辑与导出');};
 function render(){
  $('editor').disabled=true;if(!catalog||!draft)return;
  compatible();$('binding').textContent=canon({...draft.jointManifest,firstClearResources:undefined});
  const stage=$('stages');stage.replaceChildren();
  for(const [id,g] of Object.entries(draft.jointManifest.firstClearResources)){
   const a=child(stage,'article');a.append(el('h3',id));for(const r of catalog.resources)input(a,r.name,g[r.id]??0,v=>{if(v===0)delete g[r.id];else g[r.id]=v;},{min:0,max:1000000});
  }
  $('equipment-ref').replaceChildren(...catalog.equipment.map(e=>el('p',`${e.name} · ${e.slot} · ${e.professions.join('/')} · ${e.statsImplemented?'现行 '+e.baseStats.join('/')+'（HP/ATK/PDEF/MDEF）':'属性待审核，不开放掉落'}`)));
  $('item-ref').replaceChildren(...catalog.items.map(i=>el('p',`${i.name} · ${canon(catalog.itemEffects[i.id])}`)));
  const eq=$('equipment');eq.replaceChildren();draft.equipmentProposals.forEach((e,i)=>{const a=child(eq,'article');select(a,'装备',e.templateId,eqOptions(),v=>e.templateId=v);for(const k of stats){input(a,k+' 基础',e.baseStats[k],v=>e.baseStats[k]=v,{min:0,max:100000});input(a,k+' 16位掩码',e.growthMask16[k],v=>e.growthMask16[k]=v,{min:0,max:65535});}input(a,'审核说明',e.note,v=>e.note=v);remove(a,draft.equipmentProposals,i);});
  const items=$('items');items.replaceChildren();draft.itemProposals.forEach((e,i)=>{const a=child(items,'article');select(a,'道具',e.templateId,rewardOptions('stack'),v=>{e.templateId=v;e.proposedEffect=JSON.parse(JSON.stringify(catalog.itemEffects[v]));render();});input(a,'候选说明',e.description,v=>e.description=v);if(e.proposedEffect.effect==='heroXp')input(a,'候选经验（非运行值）',e.proposedEffect.amount,v=>e.proposedEffect.amount=v,{min:1,max:1000000});else for(const k of ['3','4','5'])input(a,k+'星升星候选成本',e.proposedEffect.costs[k],v=>e.proposedEffect.costs[k]=v,{min:1,max:1000000});remove(a,draft.itemProposals,i);});
  const tasks=$('tasks');tasks.replaceChildren();draft.tasks.forEach((t,i)=>{const a=child(tasks,'article');input(a,'任务ID',t.id,v=>t.id=v);input(a,'标题',t.title,v=>t.title=v);select(a,'条件',t.trigger.kind,[['firstClear','主线首通'],['hallAtLeast','大厅等级至少']],v=>{t.trigger={kind:v,value:v==='firstClear'?'story.0-1':1};render();});if(t.trigger.kind==='firstClear')select(a,'关卡',t.trigger.value,Object.keys(draft.jointManifest.firstClearResources).map(v=>[v,v]),v=>t.trigger.value=v);else input(a,'大厅等级',t.trigger.value,v=>t.trigger.value=v,{min:1,max:5});input(a,'前置任务ID',t.prerequisites.join(','),v=>t.prerequisites=v.split(',').map(x=>x.trim()).filter(Boolean));
   t.rewards.forEach((r,j)=>{const b=child(a,'article');select(b,'奖励类型',r.kind,[['stack','背包道具'],['fortressResource','要塞资源'],['equipmentGrant','已实现装备']],v=>{r.kind=v;r.templateId=rewardOptions(v)[0][0];delete r.quality;if(v==='equipmentGrant')r.quality=qualityOptions(r.templateId)[0][0];render();});select(b,'奖励',r.templateId,rewardOptions(r.kind),v=>{r.templateId=v;if(r.kind==='equipmentGrant')r.quality=qualityOptions(v)[0][0];render();});if(r.kind==='equipmentGrant')select(b,'品质',r.quality,qualityOptions(r.templateId),v=>r.quality=v);input(b,'数量',r.quantity,v=>r.quantity=v,{min:1,max:r.kind==='equipmentGrant'?100:1000000});remove(b,t.rewards,j);});
   button(a,'新增奖励',()=>{t.rewards.push({kind:'stack',templateId:rewardOptions('stack')[0][0],quantity:1});render();});remove(a,draft.tasks,i);
  });$('editor').disabled=false;say('已载入同一版本候选；导出后仍须权威编译。');
 }
 const read=async e=>{const f=e.target.files[0];if(!f)return null;if(f.size>16*1024*1024)throw Error('文件过大');return JSON.parse(await f.text());};
 $('catalog').onchange=safe(async e=>{const c=await read(e);if(!c)return;if(!c.joint||!c.auditId||!Array.isArray(c.items)||!Array.isArray(c.equipment)||!Array.isArray(c.resources)||!c.itemEffects)throw Error('无效审核目录');catalog=c;render();});
 $('draft').onchange=safe(async e=>{const d=await read(e);if(!d)return;if(d.purpose!=='RH_ECONOMY_REVIEW_DRAFT'||d.productionEnabled!==false||d.mutationEnabled!==false||!d.jointManifest?.firstClearResources||!['equipmentProposals','itemProposals','tasks'].every(k=>Array.isArray(d[k])))throw Error('无效审核草稿');draft=d;render();});
 $('add-equipment').onclick=safe(()=>{compatible();const id=eqOptions().find(([id])=>!draft.equipmentProposals.some(e=>e.templateId===id))?.[0];if(!id)throw Error('所有未实现装备已有提案');draft.equipmentProposals.push({templateId:id,baseStats:Object.fromEntries(stats.map(k=>[k,0])),growthMask16:Object.fromEntries(stats.map(k=>[k,0])),note:''});render();});
 $('add-item').onclick=safe(()=>{compatible();const id=rewardOptions('stack').find(([id])=>!draft.itemProposals.some(e=>e.templateId===id))?.[0];if(!id)throw Error('所有已登记道具已有提案');draft.itemProposals.push({templateId:id,description:'',proposedEffect:JSON.parse(JSON.stringify(catalog.itemEffects[id]))});render();});
 $('add-task').onclick=safe(()=>{compatible();let n=1;while(draft.tasks.some(t=>t.id==='newbie.task_'+n))n++;draft.tasks.push({id:'newbie.task_'+n,title:'',trigger:{kind:'firstClear',value:'story.0-1'},prerequisites:[],rewards:[]});render();});
 $('download').onclick=safe(()=>{compatible();const url=URL.createObjectURL(new Blob([canon(draft)+'\n'],{type:'application/json'}));const a=el('a');a.href=url;a.download='economy-review-draft.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);say('已导出审核草稿，未发布、未发奖。');});
})();
