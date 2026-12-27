'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const pretty = v => JSON.stringify(v,null,2);
  let draft=null, current=null, refs=null, dirty=false;
  const say = s => { $('status').textContent=s; };
  const controls = ['scenario','phase','xp','fixed','pools','costs','apply','save-costs','download'];
  const enable = yes => controls.forEach(k=>$(k).disabled=!yes);
  const check = () => { if(!draft) throw Error('请先导入草稿'); };
  const safe = fn => (...args) => { try { const r=fn(...args); if(r && r.catch)return r.catch(e=>say(String(e.message))); return r; } catch(e){say(String(e.message));} };
  const parseArray = (id) => { const v=JSON.parse($(id).value); if(!Array.isArray(v))throw Error(id+' 必须是数组'); return v; };
  const same = (a,b) => { const normalize=v=>Array.isArray(v)?v.map(normalize):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,normalize(v[k])])):v;return JSON.stringify(normalize(a))===JSON.stringify(normalize(b)); };
  const render = () => {
    current=[$('scenario').value,$('phase').value];
    const p=draft.rules[current[0]]?.[current[1]];
    $('xp').value=p?.heroXpPerParticipant ?? 0;$('fixed').value=pretty(p?.fixed??[]);$('pools').value=pretty(p?.pools??[]);dirty=false;
  };
  const savePhase = () => {
    check();if(!current || !draft.rules[current[0]])throw Error('没有可配置关卡');
    const n=Number($('xp').value);if($('xp').value === '' || !Number.isSafeInteger(n)||n<0||n>1000000)throw Error('经验必须是0至1000000的整数');
    const fixed=parseArray('fixed'),pools=parseArray('pools');draft.rules[current[0]][current[1]]={fixed,pools,heroXpPerParticipant:n};dirty=false;
  };
  const showRefs = () => {
    if(!refs)return;
    if(draft && (refs.auditId!==draft.auditId || !same(refs.binding,draft.binding))) { $('refs').textContent='目录版本与草稿不匹配，禁止作为参考。';return; }
    $('refs').textContent=pretty({items:refs.items,equipment:refs.equipment.map(e=>({id:e.id,name:e.name,qualities:e.implementedQualities})),qualityCaps:refs.qualityCaps});
  };
  $('draft').onchange=safe(async e=>{
    const f=e.target.files[0];if(!f)return;if(f.size>16*1024*1024)throw Error('文件过大');
    const d=JSON.parse(await f.text());if(d?.purpose!=='RH_ECONOMY_DRAFT'||d.productionEnabled!==false||!d.rules||!d.binding||!Array.isArray(d.enhancementCosts))throw Error('不是候选草稿');
    if(!Object.keys(d.rules).length)throw Error('没有可配置关卡');
    draft=d;$('scenario').replaceChildren(...Object.keys(d.rules).map(s=>new Option(s,s)));$('phase').value='first';$('costs').value=pretty(d.enhancementCosts);$('binding').textContent=pretty(d.binding);enable(true);render();showRefs();say('已导入。编辑仅保存在当前页面，导出前请检查。');
  });
  $('catalog').onchange=safe(async e=>{const f=e.target.files[0];if(!f)return;if(f.size>16*1024*1024)throw Error('文件过大');const c=JSON.parse(await f.text());if(!Array.isArray(c.items)||!Array.isArray(c.equipment))throw Error('无效资产目录');refs=c;showRefs();});
  ['xp','fixed','pools'].forEach(k=>$(k).oninput=()=>{dirty=true;});
  ['scenario','phase'].forEach(k=>$(k).onchange=safe(()=>{check();if(dirty){try{savePhase();}catch(e){$('scenario').value=current[0];$('phase').value=current[1];throw e;}}render();}));
  $('apply').onclick=safe(()=>{savePhase();say('当前阶段已保存到内存草稿。');});
  $('save-costs').onclick=safe(()=>{check();draft.enhancementCosts=parseArray('costs');say('成本已保存到内存草稿。');});
  $('download').onclick=safe(()=>{check();savePhase();draft.enhancementCosts=parseArray('costs');const url=URL.createObjectURL(new Blob([pretty(draft)+'\n'],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='economy-draft.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);say('已导出候选草稿；仍需权威编译。');});
  enable(false);
})();
