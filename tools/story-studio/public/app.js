/** Ravenholdt Story Studio S3-5. Dependency-free, offline-capable browser client. */
const $=(id)=>document.getElementById(id);
const escapeHtml=(v)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const attr=escapeHtml;
const phases=['scene','preBattle','inBattle','postBattle'];
const phaseLabels={scene:'场景剧情',preBattle:'战前对白',inBattle:'战中对白',postBattle:'战后默认',postVictory:'胜利对白',postDefeat:'失败对白',postDraw:'平局对白',preNotice:'加入提示',events:'战斗事件'};
const state={battleLinks:{},catalog:null,scripts:null,assets:[],characters:{version:'story-characters-s2',characters:[]},characterIndex:0,assetManager:false,assetStatus:'all',assetInspectKey:null,assetReturn:null,showGuides:false,baseFingerprint:'',publishedFingerprint:'',selected:'0-1',phase:'scene',lineIndex:0,eventIndex:0,eventLineIndex:0,previewIndex:0,previewEventIndex:0,resolution:'1560x720',showSafe:true,search:'',collapsed:new Set(),auto:false,autoTimer:null,saveTimer:null,saveQueue:Promise.resolve(),dirty:false,modal:null,assetTarget:null,assetFilter:'',assetCategory:'all',draftStale:false};
const clone=x=>structuredClone(x);
const freshPhases=()=>({scene:[],preBattle:[],inBattle:[],postBattle:[]});
const getBooks=()=>state.catalog?.books||[];
const allSections=()=>getBooks().flatMap(b=>b.chapters.flatMap(c=>c.sections.map(s=>({book:b,chapter:c,section:s}))));
/** Legacy selectors and binders keep using books only; storylines nodes have their own reader. */
const storylineLines=()=>Array.isArray(state.catalog?.storylines)?state.catalog.storylines:[];
const storylineSections=()=>storylineLines().flatMap(l=>(l.chapters||[]).flatMap(c=>(c.sections||[]).map(s=>({book:{id:l.id,title:l.title},chapter:c,section:s,line:l}))));
const selectedEntry=()=>allSections().find(x=>x.section.id===state.selected)||storylineSections().find(x=>x.section.id===state.selected)||null;
const currentScript=()=>state.scripts?.scripts?.[state.selected]||null;
const currentEvent=()=>currentScript()?.combatEvents?.[state.eventIndex]||null;
const resultPhase={postVictory:'victory',postDefeat:'defeat',postDraw:'draw'};
const currentLines=()=>{const s=currentScript();if(!s)return [];if(state.phase==='events')return currentEvent()?.lines||[];if(state.phase==='preNotice')return s.preBattleNotice||[];if(resultPhase[state.phase])return s.postBattleResults?.[resultPhase[state.phase]]||[];return s.phases?.[state.phase]||[];};
const currentLine=()=>currentLines()[state.phase==='events'?state.eventLineIndex:state.lineIndex]||null;
const assetFor=(key)=>state.assets.find(a=>a.key===key)||null;
const assetUrl=(asset)=>asset?'/assets/'+asset.file.split('/').map(encodeURIComponent).join('/'):'';
async function api(route,body){const options=body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Story-Studio':'1'},body:JSON.stringify(body)};const r=await fetch('/api/'+route,options);let data;try{data=await r.json()}catch{throw Error('服务器返回格式无效')}if(!r.ok)throw Error(data.error||data.validation?.errors?.[0]?.message||'请求失败');return data;}
function toast(message,isError=false){const el=$('toast');el.textContent=message;el.classList.toggle('error',isError);el.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('show'),3500);}
function setSaveStatus(text){$('saveStatus').textContent=text;}
function dirty(){state.dirty=true;setSaveStatus('● 未保存');clearTimeout(state.saveTimer);state.saveTimer=setTimeout(()=>saveDraft().catch(e=>toast(e.message,true)),1100);}
async function saveDraft(){clearTimeout(state.saveTimer);if(!state.catalog)return;const payload={catalog:clone(state.catalog),scripts:clone(state.scripts),battleLinks:clone(state.battleLinks),baseFingerprint:state.baseFingerprint};state.dirty=false;setSaveStatus('正在保存…');state.saveQueue=state.saveQueue.catch(()=>{}).then(()=>api('draft',payload));try{await state.saveQueue;if(!state.dirty)setSaveStatus('✓ 草稿已保存');}catch(e){state.dirty=true;setSaveStatus('保存失败');throw e;}}
function createScript(){const e=selectedEntry();if(!e)return;const id=e.section.id;if(!state.scripts.scripts[id])state.scripts.scripts[id]={id,phases:freshPhases(),combatEvents:[]};e.section.scriptId=id;dirty();renderAll();toast('已为 '+id+' 创建空白剧情脚本');}
function renderAll(){renderTree();renderHeader();renderTabs();renderTimeline();renderInspector();renderStage();}
function renderHeader(){const e=selectedEntry();$('currentChapter').textContent=e?`${e.book.title} · ${e.chapter.title}`:'未选择剧情节';$('currentSection').textContent=e?`${e.section.id} ${e.section.title}`:'请选择章节';$('treeCount').textContent=`${allSections().length+storylineSections().length} 节 · ${Object.keys(state.scripts.scripts).length} 份脚本`;}
function renderTree(){const filter=state.search.trim().toLowerCase();const html=[];for(const b of getBooks()){
 const matchedChapters=b.chapters.map(c=>({c,sections:c.sections.filter(s=>!filter||[s.id,s.title,c.title,b.title].some(t=>t.toLowerCase().includes(filter)))})).filter(x=>x.sections.length||!filter);
 if(!matchedChapters.length)continue;
 html.push(`<div class="tree-book"><div class="tree-book-head"><span>✦ ${escapeHtml(b.title)}</span><span><button class="tree-action" title="编辑篇标题" data-action="rename-book" data-book="${attr(b.id)}">✎</button><button class="tree-action" title="添加章" data-action="add-chapter" data-book="${attr(b.id)}">＋</button></span></div>`);
 for(const {c,sections} of matchedChapters){const key=c.id;const closed=state.collapsed.has(key)&&!filter;
 html.push(`<div class="tree-chapter"><div class="tree-chapter-head"><button class="tree-action" data-action="toggle-chapter" data-chapter="${attr(key)}">${closed?'▸':'▾'}</button><span class="tree-title" title="${attr(c.title)}">${escapeHtml(c.title)}</span><button class="tree-action" data-action="rename-chapter" data-chapter="${attr(key)}" title="编辑章标题">✎</button><button class="tree-action" data-action="add-section" data-chapter="${attr(key)}" title="新增节">＋</button></div>`);
 if(!closed)for(const s of sections)html.push(`<button class="tree-section ${state.selected===s.id?'active':''}" data-action="select-section" data-id="${attr(s.id)}"><span class="section-id">${escapeHtml(s.id)}</span><span class="tree-title">${escapeHtml(s.title)}</span>${s.scriptId?'<span class="tree-dot">●</span>':''}</button>`);
 html.push('</div>');}
 html.push('</div>');}
 for(const l of storylineLines()){
  const chapters=(l.chapters||[]).map(c=>({c,sections:(c.sections||[]).filter(s=>!filter||[s.id,s.title,c.title,l.title].some(t=>String(t||'').toLowerCase().includes(filter)))})).filter(x=>x.sections.length||!filter);
  if(!chapters.length)continue;
  html.push(`<div class="tree-book"><div class="tree-book-head"><span>⛓ ${escapeHtml(l.title)}</span><span><button class="tree-action" title="故事线编辑（支线）" data-action="storyline-catalog">✎</button></span></div>`);
  for(const {c,sections} of chapters){const key=c.id;const closed=state.collapsed.has(key)&&!filter;
  html.push(`<div class="tree-chapter"><div class="tree-chapter-head"><button class="tree-action" data-action="toggle-chapter" data-chapter="${attr(key)}">${closed?'▸':'▾'}</button><span class="tree-title" title="${attr(l.id+' · '+c.title)}">${escapeHtml(c.title)}</span></div>`);
  if(!closed)for(const s of sections)html.push(`<button class="tree-section ${state.selected===s.id?'active':''}" data-action="select-section" data-id="${attr(s.id)}"><span class="section-id">${escapeHtml(s.id)}</span><span class="tree-title">${escapeHtml(s.title)}</span>${s.completionKind==='dialogue'?'<span class="tree-dot">◇</span>':''}${s.scriptId?'<span class="tree-dot">●</span>':''}</button>`);
  html.push('</div>');}
  html.push('</div>');
 }
 $('storyTree').innerHTML=html.join('')||'<div class="empty">未找到匹配的章节</div>';
}
function renderTabs(){for(const b of $('phaseTabs').querySelectorAll('[data-phase]'))b.classList.toggle('active',b.dataset.phase===state.phase);$('addLineBtn').textContent=state.phase==='events'?'＋ 添加事件台词':'＋ 添加台词';}
function renderTimeline(){const root=$('timeline'),script=currentScript();if(!script){root.innerHTML='<div class="empty"><strong>这一节还没有对白脚本</strong>可先创建脚本，再添加场景、战前、战中或战后对白。<br/><br/><button class="btn primary" data-action="create-script">＋ 创建剧情脚本</button></div>';return;}
 if(state.phase==='events'){
  const events=script.combatEvents||[];root.innerHTML=`<div class="inspector-buttons" style="margin-bottom:12px"><button class="btn subtle" data-action="add-event">＋ 新增战斗事件</button><span class="hint">本页制作演出对白；S3-2关卡规则中的触发条件才决定正式离线战斗何时播放。</span></div>`+(events.length?events.map((e,i)=>`<div class="line-row ${state.eventIndex===i?'active':''}" data-action="select-event" data-index="${i}"><span class="line-number">${String(i+1).padStart(2,'0')}</span><div class="line-body"><strong>${escapeHtml(e.id)}</strong><p>${escapeHtml(triggerDescription(e.when))} · ${e.lines?.length||0}句台词</p></div><button class="mini-btn" data-action="delete-event" data-index="${i}" title="删除事件">✕</button></div>`).join(''):'<div class="empty">尚无战斗事件。可添加 battleStart、roundAtLeast 或 unitDefeated 事件。</div>');
  const e=currentEvent();if(e){root.innerHTML+=`<h3 style="margin:18px 0 12px">事件对白 · ${escapeHtml(e.id)}</h3>`+lineRows(e.lines||[],true);}
  return;
 }
 const lines=currentLines();root.innerHTML=lines.length?lineRows(lines,false):`<div class="empty"><strong>${phaseLabels[state.phase]}尚无台词</strong>点击右上角「添加台词」开始制作。未绑定战斗的阶段也可以先编辑并预览。</div>`;
}
function lineRows(lines,event){return lines.map((l,i)=>`<div class="line-row ${(event?state.eventLineIndex:state.lineIndex)===i?'active':''}" data-action="select-line" data-index="${i}" draggable="true" data-drag-line="${i}"><span class="line-number">${String(i+1).padStart(2,'0')}</span><div class="line-body"><strong>${escapeHtml(l.speaker||'旁白')}</strong>${l.source==='dev_demo'?'<span class="demo-tag">DEV</span>':''}<p>${escapeHtml(l.text||'（待填写台词）')}</p></div><div class="line-actions"><button class="mini-btn" data-action="move-line" data-index="${i}" data-dir="-1" title="上移">↑</button><button class="mini-btn" data-action="move-line" data-index="${i}" data-dir="1" title="下移">↓</button><button class="mini-btn" data-action="delete-line" data-index="${i}" title="删除">✕</button></div></div>`).join('');}
function triggerDescription(w){if(!w)return '未配置';if(w.kind==='battleStart')return '战斗开始';if(w.kind==='roundAtLeast')return `第 ${w.round} 回合及以后`;return `单位 ${w.unitId||'未填写'} 被击败`;}
function assetField(label,field,value,kind){return `<label class="field"><span>${label}</span><div class="field-actions"><input readonly value="${attr(value??'')}" placeholder="未绑定资源"/><button data-action="pick-asset" data-field="${attr(field)}" data-kind="${kind}">素材库</button>${value?`<button data-action="clear-asset" data-field="${attr(field)}">清除</button>`:''}</div></label>`;}
function textField(label,bind,value,placeholder=''){return `<label class="field"><span>${label}</span><input data-bind="${bind}" value="${attr(value??'')}" placeholder="${attr(placeholder)}"/></label>`;}
function motionField(bind,value,characterId){const line=currentLine();const req=characterId?{characterId}: {fallback:line?.portrait};const d=describePresentation(state.presentations,req);const p=state.presentations?.characters?.find(c=>c.id===d.id)?.slots?.story;const id='motion-'+bind.replace(/[^a-zA-Z0-9]/g,'-');const names=[...new Set([...motionSuggestions,...Object.keys(p?.motions||{}),...(p?.kind==='cutout'?['static']:[])])];return `<label class="field"><span>动作语义（空白为自动，static 为静态）</span><input data-bind="${attr(bind)}" value="${attr(value||'')}" list="${id}" maxlength="128" placeholder="idle / talk / nod"/><datalist id="${id}">${names.map(n=>`<option value="${attr(n)}">`).join('')}</datalist></label>`;}
function renderInspector(){const root=$('inspectorContent'),e=selectedEntry(),script=currentScript(),line=currentLine();if(!e){root.innerHTML='<div class="empty">请选择一个剧情节</div>';return;}
 let out=`<div class="inspector-section"><h3>节信息 <span class="pill">${escapeHtml(e.section.id)}</span></h3>${textField('节标题','section.title',e.section.title)}<p class="hint">稳定 ID 已锁定，避免破坏玩家通关记录。</p>`;
 if(script){out+=assetField('场景背景','script.background',script.background,'background')+`<p class="hint">单张背景，场景及战后自动等比铺满设备画面；边缘可能裁切。战场底图由 Tiled 管理。</p>`;}
 else out+=`<button class="btn primary" data-action="create-script">＋ 创建对白脚本</button>`;
 out+=`<label class="field"><span>正式战斗关卡</span><input readonly value="${attr(e.section.battleScenarioId||'未绑定线上 · 可有离线关卡')}"/></label><p class="hint warn">战斗关卡必须经过 Tiled/V11 与服务端白名单审核后才能绑定。</p><p class="hint">草稿地图：${escapeHtml(state.battleLinks[state.selected]||'未关联')}</p><button class="btn subtle" data-action="battlefield">战场联动 · Tiled 只读</button><button class="btn primary" data-action="scenario-editor">关卡规则与联合编译</button><button class="btn subtle" data-action="account-conditions">开放条件</button><button class="btn subtle" data-action="account-catalog">全局变量 / 支线</button></div>`;
 if(!script){root.innerHTML=out;return;}
 if(state.phase==='events'){
  const ev=currentEvent();if(ev){out+=`<div class="inspector-section"><h3>战斗事件</h3>${textField('事件 ID','event.id',ev.id)}<label class="field"><span>触发类型</span><select data-bind="event.when.kind"><option value="battleStart" ${ev.when.kind==='battleStart'?'selected':''}>battleStart · 战斗开始</option><option value="roundAtLeast" ${ev.when.kind==='roundAtLeast'?'selected':''}>roundAtLeast · 指定回合</option><option value="unitDefeated" ${ev.when.kind==='unitDefeated'?'selected':''}>unitDefeated · 单位死亡</option></select></label>${ev.when.kind==='roundAtLeast'?`<label class="field"><span>触发回合</span><input type="number" min="1" step="1" data-bind="event.when.round" value="${attr(ev.when.round||2)}"/></label>`:''}${ev.when.kind==='unitDefeated'?textField('战斗单位 ID','event.when.unitId',ev.when.unitId,'例如 boss.1'):''}<p class="hint">旧版预览条件；S3-2关卡使用规则编辑器中配置的条件、优先级和次数。</p><div class="inspector-buttons"><button class="btn subtle" data-action="simulate-event">模拟触发</button></div></div>`;}
  else out+='<div class="inspector-section"><p class="hint">请先添加战斗事件。</p></div>';
 }
 if(line){const p=line.position||defaultPosition();out+=`<div class="inspector-section"><h3>${state.phase==='events'?'事件对白':'当前台词'} <span class="pill">${(state.phase==='events'?state.eventLineIndex:state.lineIndex)+1}</span></h3>${textField('说话人物','line.speaker',line.speaker,'例如 洛恩')}<label class="field"><span>对白正文</span><textarea data-bind="line.text" rows="4" placeholder="输入剧情台词">${escapeHtml(line.text)}</textarea></label><label class="toggle" style="margin:8px 0 13px"><input type="checkbox" data-bind="line.source" ${line.source==='dev_demo'?'checked':''}/> 开发示例台词（dev_demo）</label>${!line.cast?.length?`${assetField('人物立绘','line.portrait',line.portrait,'portrait')}${assetField('插图 / 特写','line.image',line.image,'cutin')}<p class="hint">单人物立绘和插图互斥；可切换到下方同屏角色。</p>`:'<p class="hint">当前使用 S2 同屏人物演出，旧单立绘字段已禁用。</p>'}${!line.cast?.length&&line.portrait?motionField('line.motion',line.motion):''}${renderCastInspector(line)}${!line.cast?.length?`<h3 style="margin:14px 0 10px">画面位置与缩放</h3>${positionFields('line.position',p)}`:''}${!line.cast?.length?`<label class="toggle"><input type="checkbox" data-bind="line.dimAll" ${line.dimAll?'checked':''}/> 全部人物变暗（旁白／无高亮）</label>`:''}</div>`;
 out+=`<div class="inspector-section"><h3>音频演出</h3><label class="field"><span>BGM 行为</span><select data-bind="line.musicMode"><option value="inherit" ${line.music===undefined?'selected':''}>继续此前音乐（字段缺省）</option><option value="stop" ${line.music===null?'selected':''}>停止音乐（null）</option><option value="play" ${typeof line.music==='string'?'selected':''}>播放指定音乐</option></select></label>${assetField('音乐资源','line.music',typeof line.music==='string'?line.music:'','music')}${assetField('单次音效','line.sfx',line.sfx,'sfx')}</div>`;
 }
 else out+=`<div class="inspector-section"><p class="hint">当前阶段没有台词。点击「添加台词」开始。</p></div>`;
 if(line&&typeof acgEditor==='function')out+=acgEditor(line);
 root.innerHTML=out;
}
function positionFields(prefix,p){
 const a=p.anchor;const select=(field,value,options)=>`<select data-bind="${prefix}.${field}">${options.map(([v,t])=>`<option value="${v}" ${value===v?'selected':''}>${t}</option>`).join('')}</select>`;
 const num=(field,label,value,min,max,step)=>`<label class="field"><span>${label}</span><input type="number" data-bind="${prefix}.${field}" value="${value}" min="${min}" max="${max}" step="${step}"/></label>`;
 return `<label class="field"><span>定位方式</span>${select('mode',a?'anchor':'absolute',[['absolute','原坐标 X/Y'],['anchor','相对边缘 / 锚点']])}</label>${a?`<div class="field-grid anchor-grid"><label class="field"><span>水平锚点</span>${select('horizontal',a.horizontal,[['left','屏幕左边缘'],['center','水平居中'],['right','屏幕右边缘']])}</label><label class="field"><span>垂直锚点</span>${select('vertical',a.vertical,[['top','屏幕上边缘'],['center','垂直居中'],['bottom','屏幕下边缘'],['dialogueTop','对白框上边缘'],['dialogueBottom','对白框下边缘']])}</label></div><div class="field-grid anchor-grid">${num('offsetX','水平距离',a.offsetX,-2000,2000,1)}${num('offsetY','垂直距离',a.offsetY,-2000,2000,1)}</div><p class="hint">距离为720高逻辑像素；正数向屏幕内或远离对白框，居中时向右／向上。负数反向。按图片实际矩形边缘计算。</p>`:`<div class="field-grid anchor-grid">${num('x','X [-1,1]',p.x,-1,1,.01)}${num('y','Y [-1,1]',p.y,-1,1,.01)}</div>`}<label class="field"><span>缩放方式</span>${select('sizeMode',p.sizeMode||'scale',[['scale','原倍率'],['viewportWidth','按屏幕宽度比例'],['viewportHeight','按屏幕高度比例']])}</label>${p.sizeMode&&p.sizeMode!=='scale'?num('sizeRatio','屏幕比例（0.5 = 50%）',p.sizeRatio??.5,.05,1.5,.01):num('scale','缩放',p.scale??1,.3,2,.05)}<p class="hint">支持直接拖动；锚点模式拖动只修改距离，不改变锚点。</p>`;
}
function setPositionField(p,field,value){
 if(field==='sizeMode'){p.sizeMode=value;if(value!=='scale')p.sizeRatio??=.5;return;}
 if(field==='mode'){if(value==='anchor')p.anchor={horizontal:'center',vertical:'dialogueTop',offsetX:0,offsetY:0};else delete p.anchor;return;}
 if(['horizontal','vertical'].includes(field)&&p.anchor){p.anchor[field]=value;return;}
 const n=Number(value);if(!Number.isFinite(n))return;
 if(field==='sizeRatio')p.sizeRatio=Math.max(.05,Math.min(1.5,n));
 else if(['offsetX','offsetY'].includes(field)&&p.anchor)p.anchor[field]=Math.max(-2000,Math.min(2000,n));
 else if(['x','y','scale'].includes(field))p[field]=field==='scale'?Math.max(.3,Math.min(2,n)):Math.max(-1,Math.min(1,n));
}
function combatPreview(){return state.phase==='inBattle'||state.phase==='events';}
function placeFigure(el,p,legacy=false){const r=StoryLayout.figureRect(state.virtualWidth,combatPreview(),p,el.naturalWidth||330,el.naturalHeight||400,legacy);Object.assign(el.style,{left:state.virtualWidth/2+r.x+'px',top:360-r.y+'px',width:r.width+'px',height:r.height+'px',transform:'translate(-50%,-50%)'});globalThis.StoryPresentationPreview?.sync(el);}
function bindFigure(el,p,legacy,drag){if(!el)return;placeFigure(el,p,legacy);el.addEventListener('load',()=>placeFigure(el,p,legacy));el.addEventListener('pointerdown',drag);}
function defaultPosition(){return state.phase==='inBattle'||state.phase==='events'?{x:-.62,y:.53,scale:1}:{x:.63,y:-.12,scale:1};}
function previewLine(){const lines=currentLines();return lines[Math.min(state.previewIndex,Math.max(0,lines.length-1))]||null;}
function renderStage(){if(!state.catalog)return;if(currentSfx){currentSfx.pause();currentSfx=null;}globalThis.StoryACGPreview?.clear(true);globalThis.StoryPresentationPreview?.clear();
 const viewport=$('stageViewport'),stage=$('stage');const [w,h]=state.resolution.split('x').map(Number);const virtualWidth=720*w/h;
 viewport.style.aspectRatio=`${w}/${h}`;stage.style.width=virtualWidth+'px';stage.style.height='720px';
 const availableWidth=viewport.clientWidth,availableHeight=viewport.clientHeight;
 const scale=Math.min(availableWidth/virtualWidth,availableHeight/720);
 state.stageScale=scale||1;state.virtualWidth=virtualWidth;
 stage.style.transform=`translate(-50%,-50%) scale(${state.stageScale})`;
 $('safeOutline').classList.toggle('hidden',!state.showSafe);$('stageGuides').classList.toggle('visible',!!state.showGuides);
 const script=currentScript(),bg=['scene','postBattle','postVictory','postDefeat','postDraw'].includes(state.phase)?assetFor(script?.background):null;$('stageBackground').style.backgroundImage=bg?`url("${assetUrl(bg)}")`:'';$('stageBackground').classList.toggle('no-image',!bg);
 const line=previewLine(),acg=globalThis.StoryACG,prior=acg?.carryBefore(currentLines(),state.previewIndex,k=>assetFor(k)?.kind==='image',k=>assetFor(k)?.kind==='audio')||{},acgErrors=acg?.validate(line,k=>assetFor(k)?.kind==='image',k=>assetFor(k)?.kind==='audio',prior)||[],carry=acgErrors.length?{}:acg?.carryStart(line,prior)||{};const figure=assetFor(line?.portrait||line?.image);const art=$('stageArt');
 if(line?.cast?.length){
  art.innerHTML=line.cast.map((actor,i)=>{const image=assetFor(actor.portrait);if(!image||image.kind!=='image')return '';return `<img id="castFigure${i}" class="stage-figure cast-figure ${StoryLayout.isDimmed(line,actor.characterId)?'dimmed':'focused'}" draggable="false" alt="${attr(actor.characterId+' '+actor.expression)}" src="${assetUrl(image)}"/>`;}).join('');
  line.cast.forEach((actor,i)=>bindFigure($('castFigure'+i),actor.position||defaultPosition(),false,ev=>startCastDrag(ev,i)));
 }else if(figure&&figure.kind==='image'){
  art.innerHTML=`<img id="dragFigure" class="stage-figure ${StoryLayout.isDimmed(line)?'dimmed':''}" draggable="false" alt="${attr(line.speaker||'剧情立绘')}" src="${assetUrl(figure)}"/>`;
  bindFigure($('dragFigure'),line.position||defaultPosition(),true,startFigureDrag);
 }else art.innerHTML='';
 const dialogue=$('stageDialogue');dialogue.classList.toggle('combat',combatPreview());
 const r=StoryLayout.dialogueRect(virtualWidth,combatPreview());Object.assign(dialogue.style,{left:virtualWidth/2-r.width/2+'px',right:'auto',top:360-r.y-r.height/2+'px',bottom:'auto',width:r.width+'px',height:r.height+'px'});
 $('stageSpeaker').textContent=line?.speaker||'旁白';$('stageText').textContent=line?.text||'当前阶段暂无对白。请在下方添加台词。';
 const summary=$('presentationPreviewSummary');if(summary)summary.innerHTML=presentationSummary(line)||'<span class="hint">当前台词没有人物立绘。</span>';
 const playback=$('presentationPlaybackStatus');if(playback)playback.textContent='当前：静态立绘（未启用或未安装动态预览适配器）';
 if(!line?.acgEffects?.length&&!Object.keys(carry).length&&$('presentationEnableDynamic')?.checked&&globalThis.StoryPresentationPreview){const bridge=globalThis.StoryPresentationPreview,requests=presentationRequests(line),statuses=new Map();const status=()=>{if(playback)playback.textContent='实际预览：'+(statuses.size?[...statuses].map(([id,[s,reason]])=>id+' '+({loading:'加载中（静态保留）',ready:'动态首帧就绪',fallback:'静态回退'}[s]||s)+(reason?'（'+reason+'）':'')).join('；'):'静态立绘（无可用适配器）');};
  requests.sort((a,b)=>Number(!!b.speaking)-Number(!!a.speaking)).forEach((req,i)=>{const d=describePresentation(state.presentations,req),figure=line?.cast?.length?$('castFigure'+line.cast.findIndex(a=>a.characterId===req.characterId)):$('dragFigure');if(figure&&bridge.has(d.kind)){bridge.attach(figure,{...d,slot:'story',testMouth:!!$('presentationMouthTest')?.checked},(s,reason)=>{statuses.set(d.id+'#'+(i+1),[s,reason]);status();});}});status();}

 if((carry.E10||Array.isArray(line?.acgEffects)&&line.acgEffects.some(c=>c?.kind==='E10'))&&currentMusic){currentMusic.pause();currentMusic=null;}
 const acgStatus=$('acgStatus');if(acgStatus)acgStatus.textContent='';const status=t=>{if(playback)playback.textContent=t;if(acgStatus)acgStatus.textContent=t;};const audioFor=k=>{const a=assetFor(k);return a?.kind==='audio'?assetUrl(a):'';};globalThis.StoryACGCarry?.sync(JSON.stringify([state.selected,state.phase,state.phase==='events'?currentEvent()?.id:null]),carry,!!$('acgAudioEnabled')?.checked,audioFor,status,line);if(Object.keys(carry).length)status('持续演出：'+Object.keys(carry).map(k=>acg.definitions[k].name).join('、'));if(line?.acgEffects?.length&&globalThis.StoryACGPreview){const ok=globalThis.StoryACGPreview.play(line,id=>id==='@portrait'?$('dragFigure'):$('castFigure'+(line.cast||[]).findIndex(a=>a.characterId===id)),k=>{const a=assetFor(k);return a?.kind==='image'?assetUrl(a):'';},status,!!$('acgAudioEnabled')?.checked,audioFor,prior);if(!ok)status('ACG 配置未通过校验 · 静态回退');}
 const lines=currentLines();$('playbackCount').textContent=`${lines.length?Math.min(state.previewIndex+1,lines.length):0} / ${lines.length}`;
 $('footerMeta').textContent=`${w}×${h} · 逻辑 ${Math.round(virtualWidth)}×720 · ${w/h<16/9?'平板':'宽屏'}模式`;
}
function startPositionDrag(ev,owner,legacy=false){
 if(ev.button!==0||!owner)return;ev.preventDefault();ev.stopPropagation();const el=ev.currentTarget;el.setPointerCapture(ev.pointerId);el.classList.add('dragging');
 const start=clone(owner.position||defaultPosition()),sx=ev.clientX,sy=ev.clientY;
 const move=e=>{const dx=(e.clientX-sx)/state.stageScale,dy=(e.clientY-sy)/state.stageScale,p=clone(start);
  if(p.anchor){p.anchor.offsetX=Math.max(-2000,Math.min(2000,Math.round(start.anchor.offsetX+dx*(p.anchor.horizontal==='right'?-1:1))));p.anchor.offsetY=Math.max(-2000,Math.min(2000,Math.round(start.anchor.offsetY+dy*(['top','dialogueBottom'].includes(p.anchor.vertical)?1:-1))));}
  else{p.x=+Math.max(-1,Math.min(1,start.x+dx/730)).toFixed(3);p.y=+Math.max(-1,Math.min(1,start.y-dy/310)).toFixed(3);}
  owner.position=p;placeFigure(el,p,legacy);};
 const end=e=>{if(e.type==='pointercancel')owner.position=start;else{move(e);dirty();}el.classList.remove('dragging');el.removeEventListener('pointermove',move);el.removeEventListener('pointerup',end);el.removeEventListener('pointercancel',end);renderInspector();renderStage();};
 el.addEventListener('pointermove',move);el.addEventListener('pointerup',end);el.addEventListener('pointercancel',end);
}
function startFigureDrag(ev){startPositionDrag(ev,previewLine(),true);}
function selectSection(id){stopPreviewAudio();if(!allSections().some(x=>x.section.id===id)&&!storylineSections().some(x=>x.section.id===id))return;state.selected=id;state.phase='scene';state.lineIndex=0;state.eventIndex=0;state.eventLineIndex=0;state.previewIndex=0;stopAuto();renderAll();}
function selectPhase(phase){stopPreviewAudio();state.phase=phase;state.lineIndex=0;state.eventLineIndex=0;state.previewIndex=0;stopAuto();renderTabs();renderTimeline();renderInspector();renderStage();}
function addLine(){const script=currentScript();if(!script)return toast('请先创建剧情脚本',true);if(state.phase==='preNotice')script.preBattleNotice??=[];if(resultPhase[state.phase]){script.postBattleResults??={};script.postBattleResults[resultPhase[state.phase]]??=[];}let lines=currentLines();if(state.phase==='events'&&!currentEvent())return toast('请先添加战斗事件',true);
 const line={speaker:'',text:'（新台词）'};lines.push(line);if(state.phase==='events')state.eventLineIndex=lines.length-1;else state.lineIndex=lines.length-1;state.previewIndex=lines.length-1;dirty();renderTimeline();renderInspector();renderStage();}
function moveLine(index,delta){const lines=currentLines(),to=index+delta;if(to<0||to>=lines.length)return;[lines[index],lines[to]]=[lines[to],lines[index]];if(state.phase==='events')state.eventLineIndex=to;else state.lineIndex=to;state.previewIndex=to;dirty();renderTimeline();renderInspector();renderStage();}
function deleteLine(index){const lines=currentLines();if(!lines[index]||!confirm('确认删除这句台词？'))return;lines.splice(index,1);state.lineIndex=Math.max(0,Math.min(state.lineIndex,lines.length-1));state.eventLineIndex=Math.max(0,Math.min(state.eventLineIndex,lines.length-1));state.previewIndex=Math.max(0,Math.min(state.previewIndex,lines.length-1));dirty();renderTimeline();renderInspector();renderStage();}
function addEvent(){const script=currentScript();if(!script)return toast('请先创建剧情脚本',true);script.combatEvents??=[];let i=1;while(script.combatEvents.some(e=>e.id==='event-'+i))i++;script.combatEvents.push({id:'event-'+i,when:{kind:'battleStart'},lines:[]});state.eventIndex=script.combatEvents.length-1;state.eventLineIndex=0;state.previewIndex=0;dirty();renderTimeline();renderInspector();renderStage();}
function changeBind(bind,element){const entry=selectedEntry(),script=currentScript(),line=currentLine(),event=currentEvent();if(!entry)return;let value=element.type==='checkbox'?element.checked:element.value;
 if(bind==='section.title'){entry.section.title=value||'未命名剧情节';}
 else if(bind==='script.background'){script.background=value;}
 else if(bind==='line.source'){if(!line)return;if(value)line.source='dev_demo';else delete line.source;}
 else if(bind==='line.musicMode'){if(!line)return;if(value==='inherit')delete line.music;else if(value==='stop')line.music=null;else if(typeof line.music!=='string')line.music=undefined;}
 else if(bind==='line.speakerCharacterId'){if(!line)return;if(value==='__all_dim__'){line.dimAll=true;}else{delete line.dimAll;if(value) {line.speakerCharacterId=value;const ch=state.characters.characters.find(c=>c.id===value);if(ch)line.speaker=ch.name;}else delete line.speakerCharacterId;}}
 else if(bind.startsWith('cast.')){updateCastBind(bind,value);}
 else if(bind.startsWith('line.position.')){if(!line)return;line.position??=defaultPosition();setPositionField(line.position,bind.split('.')[2],value);}
 else if(bind==='line.motion'){if(!line)return;if(value.trim())line.motion=value.trim();else delete line.motion;}
 else if(bind==='line.dimAll'){if(!line)return;if(value)line.dimAll=true;else delete line.dimAll;}
 else if(bind.startsWith('line.')){if(!line)return;line[bind.slice(5)]=value;}
 else if(bind==='event.id'){if(event)event.id=value;}
 else if(bind==='event.when.kind'){if(!event)return;event.when=value==='roundAtLeast'?{kind:value,round:2}:value==='unitDefeated'?{kind:value,unitId:''}:{kind:'battleStart'};}
 else if(bind==='event.when.round'){if(event)event.when.round=Number(value);}
 else if(bind==='event.when.unitId'){if(event)event.when.unitId=value;}
 dirty();renderHeader();renderTree();renderTimeline();renderStage();
 if(['line.musicMode','event.when.kind','line.speakerCharacterId'].includes(bind)||bind.endsWith('.sizeMode')||bind.endsWith('.mode')||bind.endsWith('.horizontal')||bind.endsWith('.vertical')||(bind.startsWith('cast.')&&element.tagName==='SELECT'))renderInspector();
}
async function chooseAsset(field,key){if(field?.startsWith('character.'))return chooseCharacterAsset(field,key);const script=currentScript(),line=currentLine();if(field==='script.background'&&script)script.background=key;
 else if(field.startsWith('line.')&&line){const name=field.slice(5);line[name]=key;if(name==='portrait')delete line.image;if(name==='image')delete line.portrait;}
 dirty();closeModal();renderInspector();renderStage();toast('已绑定资源 '+key);}
function clearAsset(field){const script=currentScript(),line=currentLine();if(field==='script.background'&&script)delete script.background;else if(field.startsWith('line.')&&line)delete line[field.slice(5)];dirty();renderInspector();renderStage();}
function stopAuto(){state.auto=false;clearInterval(state.autoTimer);$('autoButton').classList.remove('active');}
function advance(n){const len=currentLines().length;if(!len)return;if(n>0&&state.previewIndex>=len-1){stopAuto();return;}state.previewIndex=Math.min(len-1,Math.max(0,state.previewIndex+n));if(state.phase==='events')state.eventLineIndex=state.previewIndex;else state.lineIndex=state.previewIndex;renderTimeline();renderInspector();renderStage();if(n>0)playLineAudio(previewLine());if(state.previewIndex===len-1&&state.auto)stopAuto();}
let currentMusic=null,currentSfx=null;
function stopPreviewAudio(){for(const a of [currentMusic,currentSfx])if(a)a.pause();currentMusic=currentSfx=null;}
function playLineAudio(line){if(!line)return;if(globalThis.StoryACG?.carryStart(line,StoryACG.carryBefore(currentLines(),state.previewIndex,k=>assetFor(k)?.kind==='image',k=>assetFor(k)?.kind==='audio')).E10||Array.isArray(line.acgEffects)&&line.acgEffects.some(c=>c?.kind==='E10')){if(currentMusic)currentMusic.pause();currentMusic=null;}else if(line.music===null&&currentMusic){currentMusic.pause();currentMusic=null;}else if(typeof line.music==='string'){const a=assetFor(line.music);if(a){if(currentMusic)currentMusic.pause();currentMusic=new Audio(assetUrl(a));currentMusic.loop=true;currentMusic.play().catch(()=>{});}}if(line.sfx&&!(Array.isArray(line.acgEffects)&&line.acgEffects.some(c=>c?.kind==='E09'))){const a=assetFor(line.sfx);if(a){if(currentSfx)currentSfx.pause();currentSfx=new Audio(assetUrl(a));currentSfx.play().catch(()=>{});}}}
function toggleAuto(){if(state.auto)return stopAuto();state.auto=true;$('autoButton').classList.add('active');let nextAt=performance.now()+2800;state.autoTimer=setInterval(()=>{if(performance.now()>=nextAt&&!globalThis.StoryACGPreview?.isPaused()&&!(globalThis.StoryACGPreview?.remainingWait()>0)){advance(1);nextAt=performance.now()+2800;}},100);}
let sampleEpoch=0;
function releaseSample(){sampleEpoch++;const figure=$('presentationSampleFigure');if(figure)globalThis.StoryPresentationPreview?.detach(figure);}
function showModal(title,content){releaseSample();state.modal=title;$('modalTitle').textContent=title;$('modalContent').innerHTML=content;$('modalHost').hidden=false;}
function closeModal(){if(state.modal===presentationTitle&&!canLeavePresentation())return;const wasPresentation=state.modal===presentationTitle;releaseSample();presentationDirty=false;presentationGeneration++;state.modal=null;$('modalHost').hidden=true;$('modalContent').innerHTML='';if(wasPresentation&&$('presentationEnableDynamic')?.checked)renderStage();}
function openAssetPicker(field,kind){state.assetManager=false;state.assetTarget=field;state.assetFilter='';state.assetCategory=kind;showModal('剧情素材库',`<div class="asset-toolbar"><select id="assetCategory"><option value="all">全部素材</option><option value="background">背景</option><option value="portrait">立绘</option><option value="cutin">插图</option><option value="music">音乐</option><option value="sfx">音效</option></select><input id="assetSearch" type="search" placeholder="搜索资源名称或路径"/><button class="btn subtle" data-action="upload-asset">＋ 导入素材</button></div><div id="assetGrid" class="asset-grid"></div><p class="hint">选择资源后保存其 Cocos resources 路径。新导入文件需在 Cocos Creator 中完成资源导入。</p>`);$('assetCategory').value=kind;renderAssetGrid();}
function assetCategoryOf(a){const key=a.key;if(key.startsWith('story/backgrounds/')||key.includes('/background/'))return 'background';if(key.startsWith('story/portraits/')||key.includes('/portraits/'))return 'portrait';if(key.startsWith('story/cutins/'))return 'cutin';if(key.startsWith('story/music/'))return 'music';if(key.startsWith('story/sfx/'))return 'sfx';return a.kind==='audio'?'music':'cutin';}
function usageForAssets(){
 const counts=Object.create(null),refs=Object.create(null);
 const add=(key,ref)=>{if(typeof key!=='string'||!key)return;counts[key]=(counts[key]||0)+1;(refs[key]??=[]).push(ref);};
 for(const [id,script] of Object.entries(state.scripts?.scripts||{})){
  add(script.background,id+' 背景');
  const scan=(lines,phase)=>{for(const [i,l] of (lines||[]).entries()){
    for(const k of ['portrait','image','music','sfx'])add(l[k],`${id} ${phase} 第${i+1}句 ${k}`);
    for(const [j,ch] of (l.cast||[]).entries())add(ch.portrait,`${id} ${phase} 第${i+1}句 同屏${j+1}`);
  }};
  for(const p of phases)scan(script.phases?.[p],p);scan(script.preBattleNotice,'preBattleNotice');for(const [k,lines] of Object.entries(script.postBattleResults||{}))scan(lines,'postBattleResults.'+k);
  for(const [i,e] of (script.combatEvents||[]).entries())scan(e.lines,'事件'+i);
 }
 for(const ch of state.characters.characters||[])for(const [expr,key] of Object.entries(ch.expressions||{}))add(key,'角色库 '+ch.name+'/'+expr);
 for(const ch of state.presentations?.characters||[])for(const key of ch.legacyPortraits||[])add(key,'人物表现注册表/'+ch.id);
 return {counts,refs};
}
function renderAssetGrid(){
 const grid=$('assetGrid');if(!grid)return;
 const filter=state.assetFilter.toLowerCase(),usage=usageForAssets();
 const items=state.assets.filter(a=>(state.assetCategory==='all'||assetCategoryOf(a)===state.assetCategory)&&a.key.toLowerCase().includes(filter))
  .filter(a=>!state.assetManager||state.assetStatus==='all'||(state.assetStatus==='used'&&usage.counts[a.key])||(state.assetStatus==='unused'&&!usage.counts[a.key])||(state.assetStatus==='pending'&&!a.imported)).slice(0,250);
 grid.innerHTML=items.length?items.map(a=>`<button class="asset-card" data-action="${state.assetManager?'inspect-asset':'choose-asset'}" data-key="${attr(a.key)}">${a.kind==='image'?`<img loading="lazy" src="${assetUrl(a)}" alt=""/>`:'<div class="audio-icon">♫</div>'}<span>${escapeHtml(a.key)}</span><small>${usage.counts[a.key]||0} 处引用 · ${a.imported?'已导入':'待 Cocos 导入'} · ${formatBytes(a.bytes||0)}</small></button>`).join(''):'<div class="empty">没有符合条件的素材。可点击「导入素材」添加新文件。</div>';
}
function formatBytes(n){return n>=1048576?(n/1048576).toFixed(1)+' MB':n>=1024?Math.ceil(n/1024)+' KB':n+' B';}
function openAssetManager(){state.assetManager=true;state.assetTarget=null;state.assetCategory='all';state.assetFilter='';state.assetStatus='all';showModal('素材管理 · 引用与导入状态',`<div class="asset-toolbar"><select id="assetCategory"><option value="all">全部素材</option><option value="background">背景</option><option value="portrait">立绘</option><option value="cutin">插图</option><option value="music">音乐</option><option value="sfx">音效</option></select><select id="assetStatus"><option value="all">全部状态</option><option value="used">已使用</option><option value="unused">未使用</option><option value="pending">待导入 Cocos</option></select><input id="assetSearch" type="search" placeholder="搜索文件路径"/><button class="btn subtle" data-action="upload-asset">＋ 导入素材</button></div><div id="assetGrid" class="asset-grid"></div><p class="hint">引用统计来自当前草稿与角色表情库；删除素材需在 Cocos 编辑器中检查引用，本工具不直接删除资源或 .meta。</p>`);renderAssetGrid();}
function inspectAsset(key){
 const a=assetFor(key);if(!a)return;
 const refs=usageForAssets().refs[key]||[];
 const preview=a.kind==='image'?`<img class="asset-large-preview" src="${assetUrl(a)}" alt="素材预览"/>`:`<div class="audio-icon" style="font-size:56px">♫</div><button class="btn subtle" data-action="play-asset" data-key="${attr(key)}">▶ 试听</button>`;
 showModal('素材详情',`<div class="asset-detail">${preview}<div><h3>${escapeHtml(a.key)}</h3><p class="hint">文件：${escapeHtml(a.file)}</p><p class="hint">大小：${formatBytes(a.bytes||0)} · ${a.imported?'Cocos 已导入':'尚无 .meta，请在 Cocos 导入'}</p><h3>引用位置（${refs.length}）</h3><div class="asset-ref-list">${refs.map(r=>`<p>${escapeHtml(r)}</p>`).join('')||'<p class="hint">暂无引用</p>'}</div></div></div><div class="modal-actions"><button class="btn subtle" data-action="asset-manager">返回素材管理</button></div>`);
}
let audition=null;
function playAsset(key){const a=assetFor(key);if(!a||a.kind!=='audio')return;if(audition)audition.pause();audition=new Audio(assetUrl(a));audition.play().catch(()=>toast('音频播放失败，请检查浏览器支持的编码',true));}
function openUpload(){showModal('导入剧情素材',`<p class="hint">文件将写入 Cocos 的 assets/resources/story/ 对应分类目录。仅允许图片 PNG/JPG/WebP 和音频 MP3/OGG/WAV，单文件不超过10MB。不会覆盖已有文件或 .meta。</p><label class="field"><span>素材分类</span><select id="uploadCategory"><option value="background">背景图</option><option value="portrait">人物立绘</option><option value="cutin">插图</option><option value="music">音乐</option><option value="sfx">音效</option></select></label><label class="field"><span>本地文件</span><input id="uploadFile" type="file" multiple accept=".png,.jpg,.jpeg,.webp,.mp3,.ogg,.wav"/></label><div class="modal-actions"><button class="btn subtle" data-action="close-modal">取消</button><button class="btn primary" data-action="submit-upload">导入到工程</button></div>`);$('uploadCategory').value=state.assetCategory==='all'?'background':state.assetCategory;}
async function submitUpload(){
 const files=[...($('uploadFile')?.files||[])],category=$('uploadCategory')?.value;
 if(!files.length)return toast('请选择文件',true);
 if(files.length>20)return toast('单次最多导入20个文件',true);
 const errors=[];let completed=0;
 for(const file of files){
  if(file.size>10*1024*1024){errors.push(file.name+' 超过10MB');continue;}
  try{
   const base64=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=reject;r.readAsDataURL(file);});
   await api('upload',{category,filename:file.name,dataBase64:base64});completed++;
  }catch(e){errors.push(file.name+'：'+e.message);}
 }
 state.assets=(await api('assets')).assets;
 if(state.assetManager)openAssetManager();else openAssetPicker(state.assetTarget||'script.background',category);
 toast(`成功导入 ${completed} 个，失败 ${errors.length} 个。${errors.slice(0,2).join('；')}（新素材需 Cocos 导入）`,!!errors.length);
}
let conflictReview=null;
async function showDraftConflict(returnToScenario=false){
 stopAuto();await saveDraft();const c=await api('draft/conflict');
 if(!c.stale){toast('当前草稿基线已一致，请重新预检。');return;}
 state.draftStale=true;setSaveStatus('⚠ 草稿基线已过期');conflictReview={...c,returnToScenario,node:state.selected};
 const part=(key,name)=>{const a=JSON.stringify(c.draft[key],null,2),b=JSON.stringify(c.published[key],null,2);return `<h3>${name} · ${a===b?'内容相同':'内容不同'}</h3><details><summary>查看草稿 JSON</summary><textarea readonly rows="10">${escapeHtml(a)}</textarea></details><details><summary>查看当前正式 JSON</summary><textarea readonly rows="10">${escapeHtml(b)}</textarea></details><label class="field"><span>保留哪一份作为新草稿？</span><select id="conflict-${key}"><option value="">请明确选择</option><option value="draft">保留当前草稿</option><option value="published">采用当前正式版本</option></select></label>`;};
 showModal('剧情草稿版本冲突',`<p class="hint warn">正式剧情已变化，旧草稿不能直接发布。请关闭其他工坊窗口，检查两份内容并明确选择。旧草稿没有原始基线快照，系统不会自动合并。选择草稿意味着正式版本中的其他修改可能不进入新草稿。</p>${part('catalog','剧情目录')}${part('scripts','剧情对白')}<p class="hint">确认后自动备份双方完整 JSON，只更新剧情草稿基线，不写正式资源，不改关卡规则草稿。然后必须重新预检。</p><div class="modal-actions"><button class="btn subtle" data-action="close-modal">暂不处理</button><button class="btn primary" data-action="resolve-draft-conflict">备份并建立新草稿基线</button></div>`);
}
async function resolveDraftConflictUI(){
 const c=conflictReview;if(!c)throw Error('请重新打开版本冲突检查');const catalogChoice=$('conflict-catalog').value,scriptsChoice=$('conflict-scripts').value;
 if(!catalogChoice||!scriptsChoice)throw Error('请分别选择剧情目录和对白的保留版本');
 if(!confirm('确认按所选版本建立新草稿？双方内容会备份，不会发布正式资源。'))return;
 await state.saveQueue;const r=await api('draft/resolve-conflict',{confirm:true,catalogChoice,scriptsChoice,draftToken:c.draftToken,publishedFingerprint:c.published.baseFingerprint});
 conflictReview=null;closeModal();loadBootstrap(await api('bootstrap'));if(allSections().some(x=>x.section.id===c.node)||storylineSections().some(x=>x.section.id===c.node)){state.selected=c.node;renderAll();if(c.returnToScenario)await openScenario();}toast('草稿基线已更新，请重新预检。备份：'+r.backup);
}
function jointActions(r){return (r.jointNodes||[]).map(node=>`<button class="btn subtle" data-action="open-joint-from-report" data-id="${attr(node)}">进入 ${escapeHtml(node)} 关卡联合编译</button>`).join('');}
function reportHtml(r){return `<p style="margin-bottom:12px">${r.ok?(r.jointNodes?.length?'✓ 剧情校验通过 · 待关卡联合发布':'✓ 校验通过'):'✕ 校验未通过'} · ${r.errors.length} 项错误 · ${r.warnings.length} 项提醒</p>`+[...r.errors.map(x=>({...x,type:'error'})),...r.warnings.map(x=>({...x,type:'warning'}))].map(x=>`<div class="report-row ${x.type}"><strong>${x.type==='error'?'错误':'提醒'}：${escapeHtml(x.message)}</strong><small>${escapeHtml(x.where)}</small></div>`).join('')+(r.errors.length+r.warnings.length===0?'<div class="empty">未发现错误或警告</div>':'');}
async function validateDraft(){const r=await api('validate',{catalog:state.catalog,scripts:state.scripts});showModal('剧情数据校验',reportHtml(r)+`<div class="modal-actions">${jointActions(r)}<button class="btn subtle" data-action="close-modal">关闭</button></div>`);return r;}
async function showPublish(){if(state.draftStale)return showDraftConflict();const r=await api('validate',{catalog:state.catalog,scripts:state.scripts});showModal('正式发布审查',reportHtml(r)+`<p class="hint warn">发布会覆盖工程中的两份剧情 JSON，自动备份旧版本。不会修改服务器账号进度、奖励或关卡白名单。</p><div class="modal-actions"><button class="btn subtle" data-action="close-modal">取消</button>${jointActions(r)}<button class="btn primary" data-action="confirm-publish" ${r.ok&&!state.draftStale&&!r.jointNodes?.length?'':'disabled'}>确认备份并发布</button></div>`);}
async function confirmPublish(){await saveDraft();const r=await api('publish',{confirm:true});if(!r.published){showModal('发布失败',reportHtml(r.validation)+`<div class="modal-actions">${jointActions(r.validation)}</div>`);return;}state.baseFingerprint=r.baseFingerprint;state.publishedFingerprint=r.baseFingerprint;state.draftStale=false;closeModal();setSaveStatus('✓ 已发布');toast('发布成功，备份版本：'+r.backupId);}
async function showBackups(){const data=await api('backups');const joint=(data.joint||[]).map(id=>`<div class="report-row"><span>${escapeHtml(id)}</span> <button class="btn subtle" data-action="restore-joint" data-id="${attr(id)}">恢复并重新联合编译</button></div>`).join('');showModal('历史发布备份',`<p class="hint">恢复前自动备份当前正式文件。联合恢复使用当前 Tiled 地图重新校验；不会修改地图，不会写玩家存档。目录草稿将重置，规则草稿可能需要重新加载。</p><h3>联合发布备份</h3>${joint||'<p>暂无联合备份</p>'}<h3>仅对白与目录备份</h3>${data.backups.map(id=>`<div class="report-row"><span>${escapeHtml(id)}</span> <button class="btn subtle" data-action="restore-backup" data-id="${attr(id)}">恢复此版本</button></div>`).join('')||'<p>暂无普通备份</p>'}`);}
async function restoreJoint(id){if(!confirm('恢复联合备份 '+id+'？会重置目录草稿，使用当前地图重新编译。'))return;await state.saveQueue.catch(()=>{});clearTimeout(state.saveTimer);const r=await api('scenario/restore',{confirm:true,backupId:id});closeModal();loadBootstrap(await api('bootstrap'));toast('联合恢复成功；恢复前备份 '+r.backup);}

async function restoreBackup(id){if(!confirm('确认恢复 '+id+'？当前正式数据会先备份。'))return;const r=await api('restore',{confirm:true,backupId:id});closeModal();const b=await api('bootstrap');loadBootstrap(b);toast('已恢复历史版本；此前版本备份：'+r.previousBackupId);}
function exportJson(kind){const file=kind==='catalog'?'story_catalog.json':'dialogue_scripts.json';const value=kind==='catalog'?state.catalog:state.scripts;const blob=new Blob([JSON.stringify(value,null,2)+'\n'],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=file;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function importJson(kind){const input=document.createElement('input');input.type='file';input.accept='.json,application/json';input.onchange=async()=>{const file=input.files?.[0];if(!file)return;try{const data=JSON.parse(await file.text());if(kind==='catalog')state.catalog=data;else state.scripts=data;dirty();renderAll();toast('已导入草稿，请运行校验后发布');}catch(e){toast('导入失败：'+e.message,true);}};input.click();}
function openTransferMenu(type){showModal(type==='import'?'导入 JSON 到草稿':'导出当前 JSON',`<p class="hint">${type==='import'?'导入只修改编辑中的草稿，不直接覆盖游戏资源。':'导出包含当前未发布修改的完整 JSON 文件。'}</p><div class="modal-actions"><button class="btn subtle" data-action="${type}-catalog">story_catalog.json</button><button class="btn subtle" data-action="${type}-scripts">dialogue_scripts.json</button></div>`);}
function promptName(message,defaultValue){const result=prompt(message,defaultValue);return result===null?null:result.trim().slice(0,100);}
function addBook(){const title=promptName('新篇名称','新篇');if(!title)return;let i=1;while(getBooks().some(b=>b.id==='BOOK-'+i))i++;state.catalog.books.push({id:'BOOK-'+i,title,chapters:[]});dirty();renderAll();}
function addChapter(bookId){const b=getBooks().find(b=>b.id===bookId);if(!b)return;const title=promptName('新章标题','新章节');if(!title)return;const used=new Set(getBooks().flatMap(b=>b.chapters.map(c=>c.index)));let i=0;while(used.has(i))i++;const id=b.id+'-'+i;b.chapters.push({id,index:i,title,sections:[]});dirty();renderAll();}
function addSection(chapterId){const c=getBooks().flatMap(b=>b.chapters).find(c=>c.id===chapterId);if(!c)return;const title=promptName('新节标题','新剧情节');if(!title)return;const used=new Set(allSections().map(x=>x.section.id));let i=1;while(used.has(c.index+'-'+i))i++;const id=c.index+'-'+i;c.sections.push({id,title,scriptId:id,battleScenarioId:null});state.scripts.scripts[id]={id,phases:freshPhases(),combatEvents:[]};state.selected=id;state.phase='scene';state.lineIndex=0;state.previewIndex=0;dirty();renderAll();}
function renameBook(id){const b=getBooks().find(b=>b.id===id);if(!b)return;const title=promptName('篇标题',b.title);if(!title)return;b.title=title;dirty();renderAll();}
function renameChapter(id){const c=getBooks().flatMap(b=>b.chapters).find(c=>c.id===id);if(!c)return;const title=promptName('章标题',c.title);if(!title)return;c.title=title;dirty();renderAll();}
function simulateEvent(){const e=currentEvent();if(!e)return;showModal('战斗事件模拟',`<p class="hint">输入战斗权威系统可能上报的事件。这里只预览是否匹配，不修改战斗状态。</p><label class="field"><span>当前回合</span><input id="simulateRound" type="number" min="1" value="2"/></label><label class="field"><span>本次已击败单位 ID（逗号分隔）</span><input id="simulateUnits" placeholder="例如 enemy.1,boss.1"/></label><div class="modal-actions"><button class="btn primary" data-action="run-simulation">执行模拟</button></div>`);}
function runSimulation(){const e=currentEvent();if(!e)return;const round=Number($('simulateRound').value),ids=$('simulateUnits').value.split(',').map(s=>s.trim());const w=e.when;const matched=w.kind==='battleStart'||(w.kind==='roundAtLeast'&&round>=w.round)||(w.kind==='unitDefeated'&&ids.includes(w.unitId));showModal('事件模拟结果',`<div class="report-row ${matched?'':'warning'}"><strong>${matched?'✓ 触发条件成立':'未触发'}</strong><small>${escapeHtml(triggerDescription(w))}</small></div><p class="hint">${matched?'可在战斗事件阶段播放该事件的对白。':'调整回合或被击败单位后重试。'}</p>`);}
/** S2 authoring metadata and explicit multi-character snapshot editor. */
function characterById(id){return (state.characters.characters||[]).find(c=>c.id===id)||null;}
function renderCastInspector(line){
 const cast=line.cast||[];
 const options=(state.characters.characters||[]).map(c=>`<option value="${attr(c.id)}">${escapeHtml(c.name)}</option>`).join('');
 let html=`<div class="cast-inspector"><div class="cast-heading"><h3>同屏人物 <span class="pill">${cast.length}/3</span></h3><button class="btn subtle" data-action="add-cast" ${cast.length>=3?'disabled':''}>＋ 加入人物</button></div><div class="inspector-buttons"><button class="btn subtle" data-action="copy-cast-previous">沿用上一句画面</button><button class="btn subtle" data-action="copy-cast-next" ${!cast.length?'disabled':''}>复制到下一句</button></div>`;
 if(!cast.length)html+='<p class="hint">选择角色库中的人物和表情，可同时显示最多3人；每句保存独立站位与立绘快照。</p>';
 else{
  html+=`<label class="field"><span>当前说话人物（其他人变暗）</span><select data-bind="line.speakerCharacterId"><option value="" ${!line.dimAll&&!line.speakerCharacterId?'selected':''}>全部正常显示</option><option value="__all_dim__" ${line.dimAll?'selected':''}>全部人物变暗</option>${cast.map(c=>`<option value="${attr(c.characterId)}" ${!line.dimAll&&line.speakerCharacterId===c.characterId?'selected':''}>${escapeHtml(characterById(c.characterId)?.name||c.characterId)}</option>`).join('')}</select></label>`;
  cast.forEach((actor,i)=>{
   const character=characterById(actor.characterId),image=assetFor(actor.portrait),expressionOptions=Object.keys(character?.expressions||{});
   const stale=!!character&&!!character.expressions[actor.expression]&&character.expressions[actor.expression]!==actor.portrait;
   html+=`<div class="cast-card"><div class="cast-card-head"><strong>人物 ${i+1}</strong><button class="mini-btn" data-action="remove-cast" data-index="${i}" title="移除人物">✕</button></div>${stale?`<p class="hint warn">角色库中的表情素材已变更。本句仍使用旧快照。<button class="btn subtle" data-action="refresh-cast" data-index="${i}">同步当前表情</button></p>`:''}<div class="cast-character-row">${image?`<img src="${assetUrl(image)}" alt=""/>`:'<div class="empty-thumb">无图</div>'}<div class="cast-character-fields"><label class="field"><span>角色</span><select data-bind="cast.${i}.characterId">${(state.characters.characters||[]).map(c=>`<option value="${attr(c.id)}" ${actor.characterId===c.id?'selected':''}>${escapeHtml(c.name)}</option>`).join('')}</select></label><label class="field"><span>表情</span><select data-bind="cast.${i}.expression">${expressionOptions.map(e=>`<option value="${attr(e)}" ${actor.expression===e?'selected':''}>${escapeHtml(e)}</option>`).join('')}</select></label></div></div>${motionField('cast.'+i+'.motion',actor.motion,actor.characterId)}${positionFields('cast.'+i,actor.position||defaultPosition())}</div>`;
  });
 }
 return html+'</div>';
}
function addCast(){
 const line=currentLine();if(!line)return;
 if((line.cast||[]).length>=3)return toast('同屏最多3人',true);
 if(!state.characters.characters.length)return toast('请先在角色表情库创建人物',true);
 if(!line.cast?.length&&(line.portrait||line.image)&&!confirm('切换同屏演出将清除本句旧单立绘/插图，继续吗？'))return;
 const used=new Set((line.cast||[]).map(c=>c.characterId));
 const ch=state.characters.characters.find(c=>!used.has(c.id));if(!ch)return toast('没有可添加的不同角色',true);
 const n=(line.cast||[]).length;
 line.cast??=[];delete line.portrait;delete line.image;
 line.cast.push({characterId:ch.id,expression:ch.defaultExpression,portrait:ch.expressions[ch.defaultExpression],position:{x:[-.64,0,.64][n],y:-.12,scale:.9}});
 if(line.cast.length===1){line.speakerCharacterId=ch.id;line.speaker=ch.name;}
 dirty();renderInspector();renderStage();
}
function removeCast(index){const line=currentLine();if(!line?.cast?.[index])return;const [removed]=line.cast.splice(index,1);if(line.speakerCharacterId===removed.characterId)delete line.speakerCharacterId;if(!line.cast.length)delete line.cast;dirty();renderInspector();renderStage();}
function copyCastFromPrevious(){
 const lines=currentLines(),i=state.phase==='events'?state.eventLineIndex:state.lineIndex;
 const previous=lines[i-1],current=lines[i];
 if(!current||!previous?.cast?.length)return toast('上一句没有同屏人物画面',true);
 if((current.cast?.length||current.portrait||current.image)&&!confirm('将上一句的画面覆盖当前句的立绘/插图吗？'))return;
 current.cast=clone(previous.cast);delete current.portrait;delete current.image;
 const match=current.cast.find(a=>characterById(a.characterId)?.name===current.speaker);
 if(match)current.speakerCharacterId=match.characterId;else delete current.speakerCharacterId;
 dirty();renderInspector();renderStage();
}
function copyCastToNext(){
 const lines=currentLines(),i=state.phase==='events'?state.eventLineIndex:state.lineIndex;
 const current=lines[i],next=lines[i+1];
 if(!next)return toast('下一句不存在',true);
 if(!current?.cast?.length)return toast('本句没有同屏人物画面',true);
 if((next.cast?.length||next.portrait||next.image)&&!confirm('覆盖下一句已有的画面吗？'))return;
 next.cast=clone(current.cast);delete next.portrait;delete next.image;
 const match=next.cast.find(a=>characterById(a.characterId)?.name===next.speaker);
 if(match)next.speakerCharacterId=match.characterId;else delete next.speakerCharacterId;
 dirty();toast('已复制同屏人物和站位到下一句');
}
function updateCastBind(bind,value){
 const line=currentLine();if(!line)return;
 const [,indexRaw,field]=bind.split('.'),i=Number(indexRaw),actor=line.cast?.[i];if(!actor)return;
 if(field==='characterId'){
  if(line.cast.some((a,j)=>j!==i&&a.characterId===value))return toast('同一人物不能重复加入同屏',true);
  const ch=characterById(value);if(!ch)return;
  const old=actor.characterId;actor.characterId=ch.id;actor.expression=ch.defaultExpression;actor.portrait=ch.expressions[ch.defaultExpression];
  if(line.speakerCharacterId===old){line.speakerCharacterId=ch.id;line.speaker=ch.name;}
  delete actor.motion;
 }else if(field==='motion'){if(value.trim())actor.motion=value.trim();else delete actor.motion;
 }else if(field==='expression'){
  const ch=characterById(actor.characterId);if(!ch?.expressions[value])return;
  actor.expression=value;actor.portrait=ch.expressions[value];
 }else{actor.position??={x:0,y:0,scale:1};setPositionField(actor.position,field,value);}
}
function startCastDrag(ev,index){startPositionDrag(ev,previewLine()?.cast?.[index]);}
function openCharacterLibrary(){
 const list=state.characters.characters||[];state.characterIndex=Math.min(state.characterIndex,Math.max(0,list.length-1));const selected=list[state.characterIndex];
 const listHtml=list.map((c,i)=>`<button class="character-choice ${state.characterIndex===i?'active':''}" data-action="select-character" data-index="${i}">${escapeHtml(c.name)} <small>${escapeHtml(c.id)}</small></button>`).join('');
 let editor='<div class="empty">暂无人物。点击「新增角色」并选择默认立绘。</div>';
 if(selected){const rows=Object.entries(selected.expressions).map(([expr,key])=>{
  const a=assetFor(key);return `<div class="expression-row">${a?`<img src="${assetUrl(a)}" alt=""/>`:'<div class="empty-thumb">无图</div>'}<div class="expression-text"><strong>${escapeHtml(expr)} ${selected.defaultExpression===expr?'· 默认':''}</strong><small>${escapeHtml(key)}</small></div><div class="expression-actions"><button class="mini-btn" data-action="default-expression" data-expression="${attr(expr)}" title="设为默认">★</button><button class="mini-btn" data-action="change-expression-asset" data-expression="${attr(expr)}" title="更换立绘">图</button><button class="mini-btn" data-action="delete-expression" data-expression="${attr(expr)}" title="删除表情">✕</button></div></div>`;
 }).join('');
 editor=`<div><label class="field"><span>角色ID（不可修改）</span><input readonly value="${attr(selected.id)}"/></label><label class="field"><span>显示名称</span><input id="characterName" value="${attr(selected.name)}" maxlength="60"/></label><button class="btn subtle" data-action="save-character-name">保存名称</button><h3 style="margin-top:18px">表情与立绘</h3>${rows}<button class="btn subtle" data-action="add-expression">＋ 添加表情</button></div>`;
 }
 showModal('人物表现资源库 · 静态表情',`<p class="hint">静态表情库仍用于编辑，正式剧情 JSON 保存每句的实际立绘路径和站位。动态表现配置独立管理，不修改旧对白。</p><div class="character-library"><div class="character-list">${listHtml}<button class="btn primary" data-action="add-character">＋ 新增角色</button></div><div class="character-editor">${editor}</div></div><div class="modal-actions"><button class="btn primary" data-action="presentation-library">剧情动态表现配置</button><button class="btn subtle" data-action="import-characters">导入角色库</button><button class="btn subtle" data-action="export-characters">导出角色库</button><button class="btn subtle" data-action="close-modal">完成</button></div>`);
}
let presentationDraft=null,presentationId='',presentationReport=null,presentationDirty=false,presentationBusy=false,presentationGeneration=0;
const presentationTitle='人物表现资源库 · 剧情演出';
const motionSuggestions=['idle','talk','nod','shake_head','pray','surprise','sad','angry'];
const presentationEntry=()=>presentationDraft?.characters.find(c=>c.id===presentationId);
const presentationSnapshot=c=>JSON.stringify(c?{legacyPortraits:c.legacyPortraits,story:c.slots?.story??null}:null);
function canLeavePresentation(){return !presentationBusy&&(!presentationDirty||confirm('剧情表现配置尚未保存，放弃本页修改？'));}
async function openPresentationLibrary(){
 presentationDraft=(await api('presentations')).registry;state.presentations=clone(presentationDraft);presentationId=state.characters.characters[0]?.id||presentationDraft.characters[0]?.id||'';presentationReport=null;presentationDirty=false;renderPresentationLibrary();
}
function mappingRows(field,map){return Object.entries(map||{}).map(([k,v])=>mappingRow(field,k,v)).join('');}
function mappingRow(field,k='',v=''){return `<div class="presentation-map-row" data-presentation-row="${field}"><input aria-label="${field==='motions'?'动作':'表情'}语义" data-map-key maxlength="128" value="${attr(k)}" list="${field==='motions'?'presentationSemanticMotions':'presentationSemanticExpressions'}" placeholder="语义"/><input aria-label="模型名称" data-map-value maxlength="128" value="${attr(v)}" list="${field==='motions'?'presentationModelMotions':'presentationModelExpressions'}" placeholder="模型名称"/><button class="mini-btn" data-action="presentation-remove-map" title="删除映射">✕</button></div>`;}
function renderPresentationLibrary(){
 const ids=[...new Set([...state.characters.characters.map(c=>c.id),...presentationDraft.characters.map(c=>c.id)])];
 const c=presentationEntry(),ch=characterById(presentationId),p=c?.slots?.story||{kind:'static'};
 const options=(values,current)=>values.map(([id,label])=>`<option value="${attr(id)}" ${id===current?'selected':''}>${escapeHtml(label)}</option>`).join('');
 showModal(presentationTitle,`<p class="hint warn">仅编辑剧情立绘。战场与人物详情由其他模块维护，本页不修改。正式 Cutout 资源已支持浏览器与游戏端动态表现；其他 Spine / Live2D 资源仍需对应适配器。</p>
 <div class="presentation-grid"><div><label class="field"><span>人物</span><select id="presentationCharacter">${options(ids.map(id=>[id,characterById(id)?.name||id]),presentationId)}</select></label>
 <label class="field"><span>表现类型</span><select id="presentationKind">${options([['static','静态图片'],['spine','Spine（预留）'],['live2d','Live2D（可选浏览器预览）'],['cutout','正式角色动画（Cutout）']],p.kind)}</select></label>
 <label class="field"><span>旧单立绘识别路径（每行一个，不含扩展名）</span><textarea id="presentationPortraits" rows="3">${escapeHtml((c?.legacyPortraits||Object.values(ch?.expressions||{})).join('\n'))}</textarea></label>
 <div id="presentationDynamic" ${p.kind==='static'?'hidden':''}>
 <label class="field"><span>模型入口（resources 相对文件路径，包含扩展名）</span><input id="presentationModel" value="${attr(p.model||'')}" placeholder="story/characters/elia/elia.model3.json"/></label>
 <button class="btn subtle" data-action="presentation-inspect">检查模型与依赖</button><div id="presentationReport" class="presentation-report" aria-live="polite"></div>
 <label class="field"><span>默认动作语义</span><input id="presentationMotion" value="${attr(p.defaultMotion||'')}" list="presentationSemanticMotions" placeholder="idle" maxlength="128"/></label>
 <h3>表情映射</h3><p class="hint">剧情表情 → 模型表情名</p><div id="presentationMapExpressions">${mappingRows('expressions',p.expressions)}</div><button class="btn subtle" data-action="presentation-add-map" data-field="expressions">＋ 表情映射</button>
 <h3>动作映射</h3><p class="hint">剧情动作 → 模型动作名</p><div id="presentationMapMotions">${mappingRows('motions',p.motions)}</div><button class="btn subtle" data-action="presentation-add-map" data-field="motions">＋ 动作映射</button>
 </div></div><div class="presentation-sample"><h3>剧情表现预演</h3><p class="hint">使用当前未保存配置；正式 Cutout 直接预览，也支持可选 Live2D，不修改对白。</p>
 <label class="field"><span>表情</span><select id="presentationSampleExpression">${options(Object.keys(ch?.expressions||{}).map(e=>[e,e]),ch?.defaultExpression)}</select></label>
 <label class="field"><span>动作语义（空白为自动）</span><input id="presentationSampleMotion" list="presentationSemanticMotions" maxlength="128"/></label>
 <label class="toggle"><input id="presentationSampleSpeaking" type="checkbox" checked/> 说话中</label><label class="toggle"><input id="presentationSampleDim" type="checkbox"/> 变暗</label>
 <button class="btn subtle" data-action="presentation-sample">预演当前配置</button><button class="btn subtle" data-action="live2d-sample">Live2D 动态预演</button><label class="toggle"><input id="presentationSampleMouth" type="checkbox"/> 测试口型（非语音同步）</label><p class="hint" id="presentationSampleRuntime"></p><div id="presentationSampleResult" aria-live="polite"></div></div></div>
 <datalist id="presentationSemanticMotions">${motionSuggestions.map(x=>`<option value="${x}">`).join('')}</datalist><datalist id="presentationSemanticExpressions">${Object.keys(ch?.expressions||{}).map(x=>`<option value="${attr(x)}">`).join('')}</datalist><datalist id="presentationModelMotions"></datalist><datalist id="presentationModelExpressions"></datalist>
 <p class="hint">旧单立绘按精确路径匹配，同屏按角色 ID。静态立绘仍使用每句的快照。保存独立注册表，不需要联合编译；动作台词仍走剧情草稿发布。</p><div class="modal-actions"><button class="btn subtle" data-action="character-library">返回静态表情库</button><button class="btn primary" data-action="presentation-save" ${!presentationId?'disabled':''}>保存本页配置</button></div>`);
 renderPresentationReport();renderPresentationSample();
}
function readPresentationMap(field){
 const container=$(field==='motions'?'presentationMapMotions':'presentationMapExpressions'),map=Object.create(null);
 for(const row of container.querySelectorAll('[data-presentation-row]')){const k=row.querySelector('[data-map-key]').value.trim(),v=row.querySelector('[data-map-value]').value.trim();if(!k&&!v)continue;if(!k||!v||['__proto__','constructor','prototype'].includes(k)||Object.hasOwn(map,k))throw Error('映射须填写唯一且有效的语义及模型名称');map[k]=v;}
 return map;
}
function readPresentationProfile(){const kind=$('presentationKind').value,p={kind};if(kind!=='static'){p.model=$('presentationModel').value.trim();const motion=$('presentationMotion').value.trim();if(motion)p.defaultMotion=motion;p.expressions=readPresentationMap('expressions');p.motions=readPresentationMap('motions');}return p;}
function renderPresentationReport(){
 const el=$('presentationReport');if(!el)return;const r=presentationReport;
 el.innerHTML=r?`<p>${r.exists?'入口存在':'入口缺失'} · ${escapeHtml(r.version||'版本未知')} · ${r.motions.length} 个动作 / ${r.expressions.length} 个表情</p>${r.dependencies.map(d=>`<div class="hint ${d.exists?'':'warn'}">${d.exists?'✓':'缺失'} ${escapeHtml(d.type)}：${escapeHtml(d.path)}</div>`).join('')}${r.warnings.map(w=>`<p class="hint warn">${escapeHtml(w)}</p>`).join('')}`:'<p class="hint">检查本地模型入口、依赖和可读取的动作/表情名称。</p>';
 for(const [id,values] of [['presentationModelMotions',r?.motions||[]],['presentationModelExpressions',r?.expressions||[]]])$(id).innerHTML=values.map(v=>`<option value="${attr(v)}">`).join('');
}
async function inspectPresentationPage(){
 const kind=$('presentationKind').value,model=$('presentationModel').value.trim(),generation=++presentationGeneration;
 if(kind==='static')return;const report=await api('presentations/inspect',{kind,model});
 if(state.modal!==presentationTitle||generation!==presentationGeneration||$('presentationKind').value!==kind||$('presentationModel').value.trim()!==model)return;
 presentationReport=report;renderPresentationReport();renderPresentationSample();
}
function describePresentation(registry,request){
 const entries=registry?.version===1?(registry.characters||[]).filter(c=>request.characterId?c.id===request.characterId:c.legacyPortraits?.includes(request.fallback)):[];
 const c=entries.length===1?entries[0]:null,p=c?.slots?.story;const motion=request.motion||(request.speaking?'talk':undefined)||p?.defaultMotion||'idle';
 const mapped=(m,k)=>k&&m&&Object.hasOwn(m,k)?m[k]:k;
 const dynamic=p&&['spine','live2d','cutout'].includes(p.kind)&&p.model&&!(p.kind==='cutout'&&request.motion==='static');
 return {id:c?.id||request.characterId||'未匹配',kind:dynamic?p.kind:'static',model:dynamic?p.model:'',motion,expression:request.expression,motionName:mapped(p?.motions,motion),expressionName:mapped(p?.expressions,request.expression),speaking:!!request.speaking,dimmed:!!request.dimmed,fallback:request.fallback,status:dynamic?(p.kind==='cutout'?'正式 Cutout · 可动态预览':'动态配置 · 默认静态回退'):entries.length===1?'静态立绘':'未匹配注册表 · 静态回退'};
}
function presentationRequests(line){if(!line)return [];if(line.cast?.length)return line.cast.filter(a=>a.portrait).map(a=>({characterId:a.characterId,fallback:a.portrait,expression:a.expression,motion:a.motion,speaking:line.speakerCharacterId===a.characterId,dimmed:StoryLayout.isDimmed(line,a.characterId)}));return line.portrait?[{fallback:line.portrait,motion:line.motion,dimmed:StoryLayout.isDimmed(line)}]:[];}
function presentationSummary(line){return presentationRequests(line).map(req=>{const d=describePresentation(state.presentations,req);return `<div class="presentation-summary-row"><strong>${escapeHtml(characterById(d.id)?.name||d.id)}</strong> · ${escapeHtml(d.status)} · 动作 ${escapeHtml(d.motion)}${d.motionName!==d.motion?' → '+escapeHtml(d.motionName):''}${d.expression?' · 表情 '+escapeHtml(d.expression)+(d.expressionName!==d.expression?' → '+escapeHtml(d.expressionName):''):''}${d.dimmed?' · 变暗':''}</div>`;}).join('');}
function renderPresentationSample(){
 const el=$('presentationSampleResult');if(!el)return;releaseSample();const runtime=$('presentationSampleRuntime');if(runtime)runtime.textContent='静态预演';
 try{const profile=readPresentationProfile(),ch=characterById(presentationId),expression=$('presentationSampleExpression').value, fallback=ch?.expressions?.[expression]||$('presentationPortraits').value.split(/\r?\n/).map(s=>s.trim()).find(Boolean)||'';
 const d=describePresentation({version:1,characters:[{id:presentationId,slots:{story:profile}}]},{characterId:presentationId,fallback,expression,motion:$('presentationSampleMotion').value.trim(),speaking:$('presentationSampleSpeaking').checked,dimmed:$('presentationSampleDim').checked});const image=assetFor(fallback);
 el.innerHTML=`${image?`<div class="live2d-sample-frame"><img id="presentationSampleFigure" class="presentation-sample-image ${d.dimmed?'dimmed':''}" style="position:absolute;left:50%;top:50%;width:180px;height:220px;transform:translate(-50%,-50%);object-fit:contain" src="${assetUrl(image)}" alt="静态回退立绘"/></div>`:'<p class="hint warn">没有可用静态回退图</p>'}<p>${escapeHtml(d.status)}</p><p>动作：${escapeHtml(d.motion)} → ${escapeHtml(d.motionName)}</p><p>表情：${escapeHtml(d.expression||'未指定')} → ${escapeHtml(d.expressionName||'未指定')}</p>${d.model?`<p class="hint">${escapeHtml(d.model)}</p>`:''}${presentationReport?.exists&&d.kind!=='static'&&presentationReport.motions.length&&!presentationReport.motions.includes(d.motionName)?'<p class="hint warn">当前映射动作不在已读取候选中，请检查名称。</p>':''}`;
 if(d.kind==='cutout'&&$('presentationSampleFigure'))globalThis.StoryPresentationPreview?.attach($('presentationSampleFigure'),{...d,slot:'story'},(status,reason)=>{if(runtime)runtime.textContent=({loading:'加载中',ready:'正式动画首帧就绪',fallback:'静态回退'}[status]||status)+(reason?'：'+reason:'');});
 return d;
 }catch(e){el.textContent=e.message;return null;}
}
async function enableLive2DPreview(){const el=$('live2dRuntimeStatus');try{await globalThis.StoryLive2D.enable();el.textContent='Live2D 运行库已加载；真实模型须逐个预览验证。';$('presentationEnableDynamic').checked=true;renderStage();}catch(e){el.textContent=e.message+'；继续使用静态图。';}}
async function sampleLive2D(){const d=renderPresentationSample(),el=$('presentationSampleRuntime'),figure=$('presentationSampleFigure'),epoch=sampleEpoch;if(!d||d.kind!=='live2d'||!figure){el.textContent='请选择 Live2D 并保留有效静态立绘。';return;}try{await globalThis.StoryLive2D.enable();if(state.modal!==presentationTitle||$('presentationSampleFigure')!==figure||epoch!==sampleEpoch)return;globalThis.StoryPresentationPreview.clear();globalThis.StoryPresentationPreview.attach(figure,{...d,slot:'story',testMouth:!!$('presentationSampleMouth')?.checked},(status,reason)=>{if($('presentationSampleFigure')===figure&&epoch===sampleEpoch)el.textContent=({loading:'加载中，静态保留',ready:'动态首帧就绪',fallback:'静态回退'}[status]||status)+(reason?'：'+reason:'');});}catch(e){if($('presentationSampleFigure')===figure&&epoch===sampleEpoch)el.textContent=e.message+'；继续使用静态图。';}}
async function savePresentationPage(){
 if(!presentationId||presentationBusy)return;
 const id=presentationId,profile=readPresentationProfile(),legacyPortraits=$('presentationPortraits').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 if(profile.kind==='static'&&presentationEntry()?.slots?.story?.kind!=='static'&&presentationEntry()?.slots?.story&&!confirm('切换静态将清除本角色剧情动态配置，继续？'))return;
 presentationBusy=true;const controls=$('modalContent').querySelectorAll('input,textarea,select,button');controls.forEach(el=>el.disabled=true);
 try{const result=await api('presentations/story/save',{id,legacyPortraits,profile,expected:presentationSnapshot(presentationEntry())});if(!result.saved)throw Error('保存失败');presentationDraft=result.registry;state.presentations=clone(result.registry);presentationDirty=false;toast('剧情表现配置已保存；游戏端仍使用静态图片');renderPresentationLibrary();renderStage();}
 finally{presentationBusy=false;controls.forEach(el=>el.disabled=false);}
}
async function persistCharacters(next){
 const result=await api('characters/save',next);
 if(!result.saved)throw Error(result.validation?.errors?.[0]?.message||'角色库保存失败');
 state.characters=next;toast('角色表情库已保存');openCharacterLibrary();
}
function validKey(s){return /^[a-z][a-z0-9_-]{0,39}$/.test(s);}
function addCharacter(){
 const id=promptName('输入角色ID（小写英文、数字、下划线，例如 guard_1）','npc_1');if(id===null)return;
 if(!validKey(id)||characterById(id))return toast('角色ID无效或已存在',true);
 const name=promptName('输入角色显示名称','新角色');if(!name)return;
 openAssetPicker('character.new|'+id+'|'+name,'portrait');
}
function addExpression(){
 const ch=state.characters.characters[state.characterIndex];if(!ch)return;
 const id=promptName('输入表情ID（小写英文，例如 angry、hurt）','angry');if(id===null)return;
 if(!/^[a-z][a-z0-9_-]{0,31}$/.test(id)||ch.expressions[id])return toast('表情ID无效或已存在',true);
 openAssetPicker('character.expression|'+ch.id+'|'+id,'portrait');
}
async function chooseCharacterAsset(field,key){
 const a=assetFor(key);if(!a||a.kind!=='image')return toast('角色立绘必须是图片',true);
 const [,operation,id,exprOrName]=field.split('|');const next=clone(state.characters);
 if(operation==='new'){
  next.characters.push({id,name:exprOrName,defaultExpression:'normal',expressions:{normal:key}});
  state.characterIndex=next.characters.length-1;
 }else if(operation==='expression'){
  const ch=next.characters.find(c=>c.id===id);if(!ch)return toast('角色不存在',true);
  ch.expressions[exprOrName]=key;
 }else return;
 try{await persistCharacters(next);}catch(e){toast('角色库保存失败：'+e.message,true);}
}
function exportCharacters(){
 const blob=new Blob([JSON.stringify(state.characters,null,2)+'\n'],{type:'application/json'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='ravenholdt_character_library.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function importCharacters(){
 const input=document.createElement('input');input.type='file';input.accept='.json,application/json';
 input.onchange=async()=>{const file=input.files?.[0];if(!file)return;
  if(file.size>512*1024)return toast('角色库文件超过512KB',true);
  try{const data=JSON.parse(await file.text());if(!confirm('导入将替换当前角色表情库，不修改已发布剧情。确定继续？'))return;await persistCharacters(data);}
  catch(e){toast('导入角色库失败：'+e.message,true);}
 };input.click();
}
function refreshCast(index){const actor=currentLine()?.cast?.[index],ch=characterById(actor?.characterId);if(!actor||!ch?.expressions[actor.expression])return;
 actor.portrait=ch.expressions[actor.expression];dirty();renderInspector();renderStage();}
async function saveCharacterName(){const ch=state.characters.characters[state.characterIndex];if(!ch)return;
 const name=$('characterName')?.value.trim();if(!name||name.length>60)return toast('名称长度需为1～60字符',true);
 const next=clone(state.characters);next.characters[state.characterIndex].name=name;await persistCharacters(next);
}
async function setDefaultExpression(expr){const next=clone(state.characters);const ch=next.characters[state.characterIndex];if(!ch?.expressions[expr])return;ch.defaultExpression=expr;await persistCharacters(next);}
async function deleteExpression(expr){const next=clone(state.characters);const ch=next.characters[state.characterIndex];if(!ch?.expressions[expr])return;
 if(Object.keys(ch.expressions).length===1)return toast('至少保留一种表情',true);
 if(!confirm('删除表情映射不会修改已发布台词中的立绘快照。确定删除 '+expr+'？'))return;
 delete ch.expressions[expr];if(ch.defaultExpression===expr)ch.defaultExpression=Object.keys(ch.expressions)[0];await persistCharacters(next);
}
// Account conditions are edited against the catalog draft only; never write player data.
const accountConditionNames={storyCompleted:'已完成主线',chapterCompleted:'已完成章节',sideQuestCompleted:'已完成支线',eventCompleted:'已完成事件',accountLevel:'账号等级',castleLevel:'城堡等级',heroOwned:'拥有正式人物',heroLevel:'人物等级',heroStar:'人物星级',variableEquals:'全局变量等于',variableAtLeast:'全局数值至少',and:'AND 全部满足',or:'OR 任意满足'};
let accountEditor=null;
function accountDefault(kind){if(kind==='and'||kind==='or')return {kind,conditions:[{kind:'storyCompleted',id:'0-1'}]};if(kind==='variableEquals'||kind==='variableAtLeast'){const v=(state.catalog.accountVariables||[]).find(v=>kind==='variableEquals'||v.type==='number');return kind==='variableEquals'?{kind,id:v?.id||'',value:v?.defaultValue??false}:{kind,id:v?.id||'',min:0};}return {kind,...(['storyCompleted','chapterCompleted','sideQuestCompleted','eventCompleted','heroOwned','heroLevel','heroStar'].includes(kind)?{id:kind==='storyCompleted'?'0-1':''}:{}),...(['accountLevel','castleLevel','heroLevel','heroStar'].includes(kind)?{min:1}:{})};}
function accountRules(){return accountEditor.rules;}
function accountNode(path){return path.split('.').reduce((v,k)=>v[k],accountRules());}
function accountRulesHtml(rules,path='',depth=0){if(depth>12)return '<p>条件组嵌套过深</p>';const field=(p,k,val,type='text')=>`<input data-account-field="${k}" data-account-path="${attr(p)}" type="${type}" value="${attr(val)}"/>`;const opts=(values,selected)=>values.map(([k,v])=>`<option value="${attr(k)}" ${k===selected?'selected':''}>${escapeHtml(v)}</option>`).join('');return rules.map((r,i)=>{const p=path+i;const group=r.kind==='and'||r.kind==='or';const def=(state.catalog.accountVariables||[]).find(v=>v.id===r.id);return `<div class="s32-card"><div class="s32-fields"><label class="field"><span>条件</span><select data-account-field="kind" data-account-path="${p}">${opts(Object.entries(accountConditionNames),r.kind)}</select></label>${'id'in r?`<label class="field"><span>稳定 ID</span>${r.kind.startsWith('variable')?`<select data-account-field="id" data-account-path="${p}">${opts([['','请选择'],...(state.catalog.accountVariables||[]).filter(v=>r.kind!=='variableAtLeast'||v.type==='number').map(v=>[v.id,v.name+' · '+v.id])],r.id)}</select>`:field(p,'id',r.id)}</label>`:''}${'min'in r?`<label class="field"><span>最低数值</span>${field(p,'min',r.min,'number')}</label>`:''}${r.kind==='variableEquals'?`<label class="field"><span>等于</span>${def?.type==='number'?field(p,'value',r.value,'number'):`<select data-account-field="value" data-account-path="${p}">${opts([['true','是'],['false','否']],String(r.value))}</select>`}</label>`:''}<button class="btn subtle" data-action="account-rule-remove" data-path="${p}">删除条件</button></div>${group?`<div style="margin-left:12px">${accountRulesHtml(r.conditions,p+'.conditions.',depth+1)}<button class="btn subtle" data-action="account-rule-add" data-path="${p}">＋ 添加子条件</button></div>`:''}</div>`;}).join('');}
function s35RewardFields(section){const r=section.accountExperience||{base:20,firstClear:80};return `<h3>单机账号经验</h3><div class="s32-fields"><label class="field"><span>每次战斗结束经验</span><input id="accountXpBase" type="number" min="0" max="1000000" value="${r.base}"/></label><label class="field"><span>首次胜利额外经验</span><input id="accountXpFirst" type="number" min="0" max="1000000" value="${r.firstClear}"/></label><label class="field"><span>首次完成的全局事件ID（逗号分隔）</span><input id="accountClearEvents" value="${attr((section.globalOnFirstClear?.events||[]).join(','))}"/></label></div><h3>首次完成写入的全局变量</h3>${(state.catalog.accountVariables||[]).map((v,i)=>`<label class="field"><span>${escapeHtml(v.name)} (${escapeHtml(v.id)}) · 留空不写入</span><input data-clear-var="${attr(v.id)}" data-var-type="${v.type}" value="${attr(section.globalOnFirstClear?.variables?.[v.id]??'')}" placeholder="${v.type==='boolean'?'true / false':'整数'}"/></label>`).join('')}`;}
function readS35Reward(section){const vals=['accountXpBase','accountXpFirst'].map(id=>{const raw=$(id).value;if(!raw.trim()||!Number.isSafeInteger(Number(raw))||Number(raw)<0||Number(raw)>1000000)throw Error('经验值必须是0至1000000的整数');return Number(raw);});const events=$('accountClearEvents').value.split(',').map(x=>x.trim()).filter(Boolean);if(events.some(id=>!/^\w[\w.:-]{0,127}$/.test(id)))throw Error('事件ID格式错误');const variables={};$('modalContent').querySelectorAll('[data-clear-var]').forEach(el=>{const raw=el.value.trim();if(!raw)return;if(el.dataset.varType==='boolean'){if(!['true','false'].includes(raw))throw Error('布尔变量只允许true/false');variables[el.dataset.clearVar]=raw==='true';}else{if(!Number.isSafeInteger(Number(raw)))throw Error('数值变量必须为整数');variables[el.dataset.clearVar]=Number(raw);}});section.accountExperience={base:vals[0],firstClear:vals[1]};section.globalOnFirstClear={events,variables};}
function openAccountConditions(q=null,line=null){const section=selectedEntry()?.section;if(!q&&!line&&!section)throw Error('请先选择剧情节');accountEditor={q,line,section,rewardDraft:section&&!line?clone(section):null,rules:clone(q?q.unlockConditions||[]:line?line.unlockConditions||[]:section.unlockConditions||[]),configured:q||line?true:section.unlockConditions!==undefined};renderAccountConditions();}
function renderAccountConditions(){const a=accountEditor,only=a.q||a.line||null;showModal('开放条件 · '+escapeHtml(only?.title||a.section?.title||''),`<p class="hint">顶层全部满足。空数组 = 无前置条件；主线未配置 = 默认锁定。仅保存目录草稿，不修改正式玩家数据。</p>${a.line?'<p class="hint warn">线级条件不得引用本线或本线节点，否则校验会拦截。</p>':''}${only?'':`<label><input id="accountConfigured" type="checkbox" ${a.configured?'checked':''}/> 启用本地开放配置</label>`}${accountRulesHtml(a.rules)}${only?'':s35RewardFields(a.rewardDraft)}<button class="btn subtle" data-action="account-rule-add" data-path="">＋ 添加条件</button><div class="modal-actions">${a.line?'<button class="btn subtle" data-action="storyline-catalog">返回故事线</button>':''}<button class="btn primary" data-action="account-rule-save">保存开放条件到草稿</button></div>`);$('accountConfigured')?.addEventListener('change',e=>{a.configured=e.target.checked;});$('modalContent').querySelectorAll('[data-account-field]').forEach(el=>el.addEventListener('change',()=>{if(!only)readS35Reward(a.rewardDraft);const path=el.dataset.accountPath,k=el.dataset.accountField,r=accountNode(path);if(k==='kind'){const parts=path.split('.'),i=Number(parts.pop()),parent=parts.reduce((v,k)=>v[k],a.rules);parent[i]=accountDefault(el.value);}else if(k==='value')r.value=el.type==='number'?Number(el.value):el.value==='true';else if(k==='min')r.min=Number(el.value);else{r.id=el.value;if(r.kind==='variableEquals')r.value=(state.catalog.accountVariables||[]).find(v=>v.id===r.id)?.defaultValue??false;}renderAccountConditions();}));}
function accountCatalogModal(){const vars=state.catalog.accountVariables||[],quests=state.catalog.sideQuests||[];showModal('全局变量注册表与支线任务',`<p class="hint">内置只读来源：主线/支线/事件完成集合、账号及城堡等级、正式人物等级和星级。此处仅配置变量定义及支线目录，不直接修改玩家数据。</p><div class="inspector-buttons"><button class="btn primary" data-action="storyline-catalog">多故事线（支线）</button></div><h3>自定义变量定义</h3>${vars.map((v,i)=>`<div class="s32-card"><strong>${escapeHtml(v.name)} · ${escapeHtml(v.id)}</strong><p>${escapeHtml(v.type)} · 默认 ${escapeHtml(v.defaultValue)} · ${escapeHtml(v.description||'')}</p><button class="btn subtle" data-action="account-variable-remove" data-index="${i}">删除定义</button></div>`).join('')}<div class="s32-fields"><label class="field"><span>变量ID</span><input id="variableId"/></label><label class="field"><span>中文名称</span><input id="variableName"/></label><label class="field"><span>类型</span><select id="variableType"><option value="boolean">布尔</option><option value="number">数值</option></select></label><label class="field"><span>默认值（true / false 或整数）</span><input id="variableDefault" value="false"/></label></div><button class="btn subtle" data-action="account-variable-add">＋ 新增定义</button><h3>支线目录（本版不制作具体支线内容）</h3>${quests.map((q,i)=>`<div class="s32-card"><strong>${escapeHtml(q.title)} · ${escapeHtml(q.id)}</strong><p>条件 ${q.unlockConditions.length} 项 · ${q.contentReady?'已配置内容标记':'内容待开发'}</p><button class="btn subtle" data-action="account-side-conditions" data-index="${i}">编辑开放条件</button><label class="field"><span>绑定独立剧情节（使用同一套对白、地图及经验配置）</span><select id="sideSection${i}"><option value="">未绑定</option>${allSections().filter(x=>!['0-1','0-2','1-1'].includes(x.section.id)&&!quests.some(other=>other!==q&&other.sectionId===x.section.id)).map(x=>`<option value="${attr(x.section.id)}" ${q.sectionId===x.section.id?'selected':''}>${escapeHtml(x.section.id+' '+x.section.title)}</option>`).join('')}</select></label><label><input id="sideReady${i}" type="checkbox" ${q.contentReady?'checked':''}/> 内容已准备好</label><button class="btn subtle" data-action="account-side-bind" data-index="${i}">保存绑定</button><button class="btn subtle" data-action="account-side-remove" data-index="${i}">删除草稿条目</button></div>`).join('')}<div class="s32-fields"><label class="field"><span>支线稳定ID</span><input id="sideId"/></label><label class="field"><span>支线名称</span><input id="sideTitle"/></label></div><button class="btn subtle" data-action="account-side-add">＋ 新建支线定义</button>`);}
async function accountAction(el){const act=el.dataset.action,i=Number(el.dataset.index),cat=state.catalog;if(act==='account-conditions')return openAccountConditions();if(act==='account-catalog')return accountCatalogModal();if(act==='account-side-conditions')return openAccountConditions(cat.sideQuests[i]);if(act==='account-rule-add'){const a=accountEditor,only=a.q||a.line;if(!only)readS35Reward(a.rewardDraft);const p=el.dataset.path;p?accountNode(p).conditions.push(accountDefault('storyCompleted')):a.rules.push(accountDefault('storyCompleted'));return renderAccountConditions();}if(act==='account-rule-remove'){if(!(accountEditor.q||accountEditor.line))readS35Reward(accountEditor.rewardDraft);const parts=el.dataset.path.split('.'),index=Number(parts.pop()),parent=parts.reduce((v,k)=>v[k],accountRules());if(parts.length&&parent.length===1)throw Error('条件组至少保留一个子条件');parent.splice(index,1);return renderAccountConditions();}if(act==='account-rule-save'){const a=accountEditor,only=a.q||a.line;if(!only)readS35Reward(a.section);if(only)only.unlockConditions=a.rules;else if(a.configured)a.section.unlockConditions=a.rules;else delete a.section.unlockConditions;dirty();await saveDraft();if(a.line){storylineCatalogModal();return;}closeModal();renderAll();return;}if(act==='account-variable-add'){const id=$('variableId').value.trim(),name=$('variableName').value.trim(),type=$('variableType').value,raw=$('variableDefault').value.trim();const reserved=['completedStories','completedSideQuests','completedEvents','accountLevel','accountExperience','completedChapters','castleLevel','heroes'];if(!/^[\w.:-]{1,128}$/.test(id)||!name||reserved.includes(id)||(cat.accountVariables||[]).some(v=>v.id===id)||type==='boolean'&&!['true','false'].includes(raw)||type==='number'&&(!raw||!Number.isSafeInteger(Number(raw))))throw Error('变量ID、名称或默认值非法');(cat.accountVariables??=[]).push({id,name,type,defaultValue:type==='boolean'?raw==='true':Number(raw)});}else if(act==='account-variable-remove'){const id=cat.accountVariables[i].id;const references=r=>r.some(v=>v.id===id&&v.kind.startsWith('variable')||v.conditions&&references(v.conditions));if(allSections().some(e=>references(e.section.unlockConditions||[])||Object.prototype.hasOwnProperty.call(e.section.globalOnFirstClear?.variables||{},id))||(cat.sideQuests||[]).some(q=>references(q.unlockConditions)))throw Error('仍有条件引用变量，不能删除');if(!confirm('删除变量定义？正式玩家保存值不会被修改。'))return;cat.accountVariables.splice(i,1);}else if(act==='account-side-add'){const id=$('sideId').value.trim(),title=$('sideTitle').value.trim();if(!/^[\w.:-]{1,128}$/.test(id)||!title||(cat.sideQuests||[]).some(q=>q.id===id))throw Error('支线ID或标题非法');(cat.sideQuests??=[]).push({id,title,contentReady:false,unlockConditions:[]});}else if(act==='account-side-bind'){const q=cat.sideQuests[i],id=$('sideSection'+i).value;if(id)q.sectionId=id;else delete q.sectionId;q.contentReady=!!id&&$('sideReady'+i).checked;}else if(act==='account-side-remove'){const id=cat.sideQuests[i].id;const refs=r=>r.some(v=>v.kind==='sideQuestCompleted'&&v.id===id||v.conditions&&refs(v.conditions));if(allSections().some(e=>refs(e.section.unlockConditions||[]))||cat.sideQuests.some(q=>refs(q.unlockConditions)))throw Error('仍有条件引用该支线');if(!confirm('删除支线草稿定义？'))return;cat.sideQuests.splice(i,1);}dirty();await saveDraft();accountCatalogModal();}
// P2 multi-storyline editor (line -> chapters -> nodes). Edits the catalog draft only; never publishes or writes player data.
const storylineKebab=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
function storylineLineName(line){const id=typeof line?.id==='string'?line.id:'';const name=id.startsWith('line.')?id.slice(5):'';return storylineKebab.test(name)?name:null;}
function storylineOrderedChapters(line){return [...(line?.chapters||[])].map((c,i)=>({c,i})).sort((a,b)=>((Number.isInteger(a.c?.index)?a.c.index:0)-(Number.isInteger(b.c?.index)?b.c.index:0))||(a.i-b.i)).map(x=>x.c);}
function storylineNodes(line){return storylineOrderedChapters(line).flatMap(c=>(Array.isArray(c?.sections)?c.sections:[]).map(section=>({chapter:c,section})));}
function storylineNodeFind(line,id){return storylineNodes(line).find(n=>n.section.id===id)||null;}
function storylineScriptHasContent(script){return !!script&&(phases.some(p=>(script.phases?.[p]||[]).length>0)||(script.combatEvents||[]).length>0||(script.preBattleNotice||[]).length>0||Object.values(script.postBattleResults||{}).some(v=>Array.isArray(v)&&v.length>0));}
function storylineNextNumber(line,name){
 const used=[...storylineNodes(line).map(n=>n.section.id),...Object.keys(state.scripts?.scripts||{})];
 let max=0;for(const id of used){const m=/^side\.(.+)\.(\d+)$/.exec(String(id));if(m&&m[1]===name)max=Math.max(max,Number(m[2]));}
 return max+1;
}
function storylineCatalogModal(){
 const lines=storylineLines();
 const cards=lines.map((l,i)=>{
  const chapters=storylineOrderedChapters(l);
  const chaptersHtml=chapters.map(c=>{const sections=Array.isArray(c.sections)?c.sections:[];return `<div class="s32-card"><strong>${escapeHtml(c.id)}</strong> · 第 ${Number.isInteger(c.index)?c.index+1:'?'} 章 · ${escapeHtml(c.title)}<p class="hint">${sections.length} 节</p>${sections.map(s=>`<div class="line-row"><div class="line-body"><strong>${escapeHtml(s.id)}</strong><p>${escapeHtml(s.title)} · 完成 ${escapeHtml(s.completionKind||'battle')} · 内容 ${s.contentReady===false?'隐藏（false）':s.contentReady===undefined?'默认（未设置）':'可见（true）'} · 解锁条件 ${(s.unlockConditions||[]).length} 项</p></div><div class="line-actions"><button class="mini-btn" data-action="storyline-toggle-kind" data-index="${i}" data-node="${attr(s.id)}" title="切换完成类型 battle / dialogue">⇄</button><button class="mini-btn" data-action="storyline-toggle-ready" data-index="${i}" data-node="${attr(s.id)}" title="切换内容可见 contentReady">◐</button></div></div>`).join('')||'<p class="hint warn">该章尚无节点；发布校验要求每章至少一节，请先添加节点。</p>'}</div>`;}).join('');
  return `<div class="s32-card"><div class="s32-fields"><label class="field"><span>线 ID（不可修改）</span><input readonly value="${attr(l.id)}"/></label><label class="field"><span>线标题</span><input id="lineTitle${i}" value="${attr(l.title)}" maxlength="100"/></label><button class="btn subtle" data-action="storyline-save-title" data-index="${i}">保存标题</button></div><label class="toggle"><input type="checkbox" data-sl="ready" data-index="${i}" ${l.contentReady?'checked':''}/> 线内容已准备好（未勾选则对玩家不可见）</label><p class="hint">线级解锁条件 ${(l.unlockConditions||[]).length} 项 · 节点 ${storylineNodes(l).length} 个 · 当前${l.contentReady?'对玩家可见':'对玩家隐藏'}</p><div class="inspector-buttons"><button class="btn subtle" data-action="storyline-conditions" data-index="${i}">编辑开放条件</button><button class="btn subtle" data-action="storyline-add-node" data-index="${i}">＋ 添加节点</button><button class="btn subtle" data-action="storyline-remove-last-node" data-index="${i}">删除最后一个节点</button><button class="btn subtle" data-action="storyline-add-chapter" data-index="${i}">＋ 添加章</button><button class="btn subtle" data-action="storyline-remove" data-index="${i}">删除整条线</button></div>${chaptersHtml||'<p class="hint warn">该故事线尚无章节。</p>'}</div>`;
 }).join('');
 showModal('多故事线（支线）编辑',`<p class="hint">编辑目录草稿中的 storylines（线 → 章 → 节点）。节点 ID 形态 side.&lt;线名&gt;.&lt;序号&gt;，自动分配且不复用；线内按节点顺序串联解锁。仅保存工坊草稿，不发布正式资源、不改玩家数据。</p><div class="inspector-buttons"><button class="btn primary" data-action="storyline-add">＋ 新建故事线</button><button class="btn subtle" data-action="account-catalog">返回全局变量与支线</button></div>${cards||'<div class="empty">尚未配置故事线。</div>'}<p class="hint">旧式 sideQuests 目录仍在「全局变量 / 支线」中维护；同一 ID 不得在 storylines 与 sideQuests 中混绑。</p>`);
}
async function storylineChange(el){const line=storylineLines()[Number(el.dataset.index)];if(!line||el.dataset.sl!=='ready')return;line.contentReady=!!el.checked;dirty();await saveDraft();storylineCatalogModal();}
async function storylineAction(el){
 const act=el.dataset.action,lines=storylineLines(),i=Number(el.dataset.index),line=lines[i];
 if(act==='storyline-catalog')return storylineCatalogModal();
 const flush=async()=>{if(state.selected&&!selectedEntry())state.selected=allSections()[0]?.section.id||'0-1';dirty();await saveDraft();renderAll();storylineCatalogModal();};
 if(act==='storyline-add'){
  const name=promptName('新故事线名称（kebab，例如 ash-road）','new-line');if(name===null)return;
  if(!storylineKebab.test(name))throw Error('故事线名称必须为 kebab 形式（小写字母、数字、连字符）');
  const id='line.'+name;
  if(lines.some(l=>l?.id===id))throw Error('已存在同名故事线：'+id);
  if((state.catalog.sideQuests||[]).some(q=>q.id===id))throw Error('旧式支线已占用该 ID，不得混绑：'+id);
  const title=promptName('故事线标题','新故事线');if(!title)return;
  (state.catalog.storylines??=[]).push({id,title,contentReady:false,unlockConditions:[],chapters:[{id:'SL-'+name+'-0',index:0,title:'第一章',sections:[]}]});
  return flush();
 }
 if(!line)throw Error('未找到故事线');
 const name=storylineLineName(line);
 if(act==='storyline-save-title'){const title=$('lineTitle'+i)?.value.trim();if(!title)throw Error('线标题不能为空');line.title=title;return flush();}
 if(act==='storyline-conditions')return openAccountConditions(null,line);
 if(act==='storyline-add-chapter'){
  if(!name)throw Error('故事线 ID 必须为 line.<kebab>，无法分配章节');
  const used=new Set([...allSections().map(x=>x.chapter.id),...lines.flatMap(l=>(l.chapters||[]).map(c=>c.id))]);
  let k=0;while(used.has('SL-'+name+'-'+k))k++;
  const title=promptName('新章标题','第'+(k+1)+'章');if(!title)return;
  (line.chapters??=[]).push({id:'SL-'+name+'-'+k,index:k,title,sections:[]});
  return flush();
 }
 if(act==='storyline-add-node'){
  if(!name)throw Error('故事线 ID 必须为 line.<kebab>，无法分配节点');
  const chapters=storylineOrderedChapters(line);if(!chapters.length)throw Error('请先为该故事线添加章');
  const n=storylineNextNumber(line,name),id='side.'+name+'.'+n;
  const title=promptName('新节点标题','新节点 '+n);if(!title)return;
  const previous=storylineNodes(line).map(x=>x.section.id).pop()||null;
  const target=chapters[chapters.length-1];if(!Array.isArray(target.sections))target.sections=[];
  target.sections.push({id,title,scriptId:id,battleScenarioId:null,completionKind:'battle',unlockConditions:previous?[{kind:'sideQuestCompleted',id:previous}]:[]});
  if(!state.scripts.scripts[id])state.scripts.scripts[id]={id,phases:freshPhases(),combatEvents:[]};
  state.selected=id;state.phase='scene';state.lineIndex=0;state.eventIndex=0;state.eventLineIndex=0;state.previewIndex=0;
  return flush();
 }
 if(act==='storyline-remove-last-node'){
  const nodes=storylineNodes(line);if(!nodes.length)throw Error('该故事线没有节点');
  const last=nodes[nodes.length-1],id=last.section.id,script=state.scripts.scripts[id];
  if(storylineScriptHasContent(script))throw Error('节点 '+id+' 的对白脚本已有内容，请先清理脚本后再删除节点');
  if(!confirm('删除最后一个节点 '+id+'？其空白脚本将一并移除。'))return;
  last.chapter.sections.splice(last.chapter.sections.indexOf(last.section),1);
  if(script)delete state.scripts.scripts[id];
  if(Array.isArray(line.chapters)&&line.chapters.length>1&&!last.chapter.sections.length)line.chapters.splice(line.chapters.indexOf(last.chapter),1);
  return flush();
 }
 if(act==='storyline-toggle-kind'){
  const node=storylineNodeFind(line,el.dataset.node);if(!node)throw Error('未找到节点');
  const next=(node.section.completionKind||'battle')==='battle'?'dialogue':'battle';
  node.section.completionKind=next;if(next==='dialogue')node.section.battleScenarioId=null;
  dirty();await saveDraft();renderAll();storylineCatalogModal();
  toast('节点 '+node.section.id+' 完成类型：'+next+(next==='dialogue'?'（需绑定含场前台词的对白脚本）':''));return;
 }
 if(act==='storyline-toggle-ready'){
  const node=storylineNodeFind(line,el.dataset.node);if(!node)throw Error('未找到节点');
  node.section.contentReady=node.section.contentReady===false;
  dirty();await saveDraft();renderAll();return storylineCatalogModal();
 }
 if(act==='storyline-remove'){
  const refs=c=>Array.isArray(c)?c.some(r=>refs(r)):!!c&&typeof c==='object'&&(c.kind==='sideQuestCompleted'&&c.id===line.id||Array.isArray(c.conditions)&&refs(c.conditions));
  const used=allSections().some(e=>refs(e.section.unlockConditions))||(state.catalog.sideQuests||[]).some(q=>refs(q.unlockConditions))||lines.some(l=>refs(l.unlockConditions)||storylineNodes(l).some(n=>refs(n.section.unlockConditions)));
  if(used)throw Error('仍有条件引用该故事线，不能删除：'+line.id);
  const nodes=storylineNodes(line);
  if(nodes.some(n=>storylineScriptHasContent(state.scripts.scripts[n.section.id])))throw Error('该故事线仍有带内容的对白脚本，请先清理脚本后再删除整条线');
  if(!confirm('删除整条故事线 '+line.id+'？空白的节点脚本将一并移除；已发布的节点 ID 删除后无法通过发布校验。'))return;
  for(const n of nodes)if(state.scripts.scripts[n.section.id])delete state.scripts.scripts[n.section.id];
  lines.splice(i,1);
  return flush();
 }
 throw Error('未知故事线操作：'+act);
}
function environmentModal(data){showModal('运行环境 · 本机设置',`<p class="hint">此配置只保存在本工程 .story-studio/environment.json，不随正式游戏资源发布。留空自动检测（兼容 STORY_STUDIO_PYTHON）。</p><label class="field"><span>Python 解释器绝对路径</span><input id="pythonPath" value="${attr(data.configured)}" placeholder="C:\\Python312\\python.exe"/></label><p>Python：${escapeHtml(data.python?data.python.version+' · '+data.python.path:data.error)}</p><p>Node.js：${escapeHtml(data.node)} ${data.nodeSupported?'（通过）':'（建议 20+）'}</p><p>TypeScript：${escapeHtml(data.typescript||'未检测到，请在工程根目录运行 npm ci')} ${data.localDependency?'（项目依赖）':''}</p><div class="modal-actions"><button class="btn subtle" data-action="environment">检测当前设置</button><button class="btn primary" data-action="environment-save">测试并保存输入路径</button></div>`);}
async function handleAction(el){const action=el.dataset.action;try{
 if(action==='resolve-draft-conflict')await resolveDraftConflictUI();
 else if(action.startsWith('acg-'))acgAction(el);
 else if(action.startsWith('account-'))await accountAction(el);
 else if(action.startsWith('storyline-'))await storylineAction(el);
 else if(action.startsWith('scenario-'))await scenarioAction(el);
 else if(action==='battlefield'||action.startsWith('battle-'))await battleAction(el);
 else if(action==='character-library'){if(state.modal===presentationTitle&&!canLeavePresentation())return;presentationDirty=false;presentationGeneration++;openCharacterLibrary();}
 else if(action==='presentation-library')await openPresentationLibrary();
 else if(action==='presentation-save')await savePresentationPage();
 else if(action==='presentation-inspect')await inspectPresentationPage();
 else if(action==='presentation-sample')renderPresentationSample();
 else if(action==='live2d-enable')await enableLive2DPreview();
 else if(action==='live2d-sample')await sampleLive2D();
 else if(action==='presentation-add-map'){const field=el.dataset.field,container=$(field==='motions'?'presentationMapMotions':'presentationMapExpressions');if(container.querySelectorAll('[data-presentation-row]').length>=64)throw Error('最多64项映射');container.insertAdjacentHTML('beforeend',mappingRow(field));presentationDirty=true;}
 else if(action==='presentation-remove-map'){el.closest('[data-presentation-row]').remove();presentationDirty=true;renderPresentationSample();}
 else if(action==='environment')environmentModal(await api('environment'));
 else if(action==='environment-save'){const r=await api('environment',{python:$('pythonPath').value});environmentModal(r);toast('运行环境已保存');}
 else if(action==='asset-manager')openAssetManager();
 else if(action==='inspect-asset')inspectAsset(el.dataset.key);
 else if(action==='play-asset')playAsset(el.dataset.key);
 else if(action==='select-character'){state.characterIndex=Number(el.dataset.index);openCharacterLibrary();}
 else if(action==='add-character')addCharacter();
 else if(action==='add-expression')addExpression();
 else if(action==='save-character-name')await saveCharacterName();
 else if(action==='default-expression')await setDefaultExpression(el.dataset.expression);
 else if(action==='delete-expression')await deleteExpression(el.dataset.expression);
 else if(action==='change-expression-asset'){const ch=state.characters.characters[state.characterIndex];if(ch)openAssetPicker('character.expression|'+ch.id+'|'+el.dataset.expression,'portrait');}
 else if(action==='export-characters')exportCharacters();
 else if(action==='import-characters')importCharacters();
 else if(action==='refresh-cast')refreshCast(Number(el.dataset.index));
 else if(action==='copy-cast-previous')copyCastFromPrevious();
 else if(action==='copy-cast-next')copyCastToNext();
 else if(action==='add-cast')addCast();
 else if(action==='remove-cast')removeCast(Number(el.dataset.index));
 else if(action==='select-section')selectSection(el.dataset.id);
 else if(action==='toggle-chapter'){const id=el.dataset.chapter;state.collapsed.has(id)?state.collapsed.delete(id):state.collapsed.add(id);renderTree();}
 else if(action==='add-book')addBook();
 else if(action==='add-chapter')addChapter(el.dataset.book);
 else if(action==='add-section')addSection(el.dataset.chapter);
 else if(action==='rename-book')renameBook(el.dataset.book);
 else if(action==='rename-chapter')renameChapter(el.dataset.chapter);
 else if(action==='create-script')createScript();
 else if(action==='add-line')addLine();
 else if(action==='select-line'){const i=Number(el.dataset.index);if(state.phase==='events')state.eventLineIndex=i;else state.lineIndex=i;state.previewIndex=i;renderTimeline();renderInspector();renderStage();}
 else if(action==='move-line')moveLine(Number(el.dataset.index),Number(el.dataset.dir));
 else if(action==='delete-line')deleteLine(Number(el.dataset.index));
 else if(action==='add-event')addEvent();
 else if(action==='select-event'){state.eventIndex=Number(el.dataset.index);state.eventLineIndex=0;state.previewIndex=0;renderTimeline();renderInspector();renderStage();}
 else if(action==='delete-event'){if(!confirm('确认删除此战斗事件？'))return;currentScript().combatEvents.splice(Number(el.dataset.index),1);state.eventIndex=Math.min(state.eventIndex,Math.max(0,currentScript().combatEvents.length-1));state.eventLineIndex=0;state.previewIndex=0;dirty();renderTimeline();renderInspector();renderStage();}
 else if(action==='prev')advance(-1);
 else if(action==='next'){if(!globalThis.StoryACGPreview?.completeText())advance(1);}
 else if(action==='reset-preview'){globalThis.StoryACGCarry?.clear();state.previewIndex=0;advance(0);playLineAudio(previewLine());}
 else if(action==='auto')toggleAuto();
 else if(action==='save'){await saveDraft();toast('草稿已保存');}
 else if(action==='open-joint-from-report'){selectSection(el.dataset.id);await openScenario();}
 else if(action==='validate')await validateDraft();
 else if(action==='publish')await showPublish();
 else if(action==='confirm-publish')await confirmPublish();
 else if(action==='backups')await showBackups();
 else if(action==='restore-backup')await restoreBackup(el.dataset.id);
 else if(action==='restore-joint')await restoreJoint(el.dataset.id);
 else if(action==='close-modal')closeModal();
 else if(action==='pick-asset')openAssetPicker(el.dataset.field,el.dataset.kind);
 else if(action==='choose-asset')chooseAsset(state.assetTarget,el.dataset.key);
 else if(action==='clear-asset')clearAsset(el.dataset.field);
 else if(action==='upload-asset')openUpload();
 else if(action==='submit-upload')await submitUpload();
 else if(action==='import-menu')openTransferMenu('import');
 else if(action==='export-menu')openTransferMenu('export');
 else if(action==='import-catalog'||action==='import-scripts'){closeModal();importJson(action.slice(7));}
 else if(action==='export-catalog'||action==='export-scripts'){closeModal();exportJson(action.slice(7));}
 else if(action==='simulate-event')simulateEvent();
 else if(action==='run-simulation')runSimulation();
 }catch(e){if(e.message==='PUBLISHED_CHANGED_RELOAD'){try{await showDraftConflict(action.startsWith('scenario-'));return;}catch(recovery){e=recovery;}}toast('操作失败：'+e.message,true);console.error(e);}}
function loadBootstrap(b){state.presentations=b.presentations||{version:1,characters:[]};state.battleLinks=b.battleLinks||{};state.characters=b.characters||{version:'story-characters-s2',characters:[]};state.catalog=b.catalog;state.scripts=b.scripts;state.assets=b.assets;state.baseFingerprint=b.baseFingerprint;state.publishedFingerprint=b.publishedFingerprint;state.draftStale=b.draftStale;state.dirty=false;state.selected=allSections().some(x=>x.section.id==='0-1')?'0-1':allSections()[0]?.section.id;state.phase='scene';state.previewIndex=0;state.lineIndex=0;state.eventIndex=0;state.eventLineIndex=0;setSaveStatus(b.draftStale?'⚠ 草稿基线已过期':b.draftUpdatedAt?'✓ 已恢复草稿':'✓ 已载入工程');renderAll();if(b.draftStale)toast('检测到工程 JSON 在草稿创建后发生变化，发布前请先处理版本冲突',true);}
function bindEvents(){
 document.addEventListener('click',e=>{const btn=e.target.closest('[data-action]');if(btn){e.preventDefault();e.stopPropagation();handleAction(btn);return;}const phase=e.target.closest('[data-phase]');if(phase){e.preventDefault();selectPhase(phase.dataset.phase);}});
 document.addEventListener('input',e=>{const el=e.target;if(state.modal===presentationTitle&&(el.id?.startsWith('presentation')||el.closest?.('[data-presentation-row]'))){releaseSample();const runtime=$('presentationSampleRuntime');if(runtime)runtime.textContent='配置已变化，请重新预演';if(!el.id?.startsWith('presentationSample')&&el.id!=='presentationCharacter'){presentationDirty=true;if(el.id==='presentationModel'){presentationReport=null;presentationGeneration++;renderPresentationReport();}}return;}if(el.id==='chapterSearch'){state.search=el.value;renderTree();return;}if(el.id==='assetSearch'){state.assetFilter=el.value;renderAssetGrid();return;}if(el.dataset.bind&&el.tagName!=='SELECT')changeBind(el.dataset.bind,el);});
 document.addEventListener('change',e=>{const el=e.target;if(el.dataset.acgField){acgChange(el);return;}if(el.dataset.sl){storylineChange(el).catch(e=>toast('操作失败：'+e.message,true));return;}if(el.id==='presentationCharacter'){if(!canLeavePresentation()){el.value=presentationId;return;}presentationId=el.value;presentationReport=null;presentationDirty=false;presentationGeneration++;renderPresentationLibrary();return;}if(el.id==='presentationKind'){presentationDirty=true;presentationReport=null;presentationGeneration++;$('presentationDynamic').hidden=el.value==='static';renderPresentationReport();renderPresentationSample();return;}if(el.id==='presentationEnableDynamic'||el.id==='presentationMouthTest'){renderStage();return;}if(el.id==='acgAudioEnabled'){renderStage();return;}if(el.id==='resolution'){state.resolution=el.value;renderStage();return;}if(el.id==='showSafe'){state.showSafe=el.checked;renderStage();return;}if(el.id==='assetCategory'){state.assetCategory=el.value;renderAssetGrid();return;}if(el.id==='assetStatus'){state.assetStatus=el.value;renderAssetGrid();return;}if(el.id==='showGuides'){state.showGuides=el.checked;renderStage();return;}if(el.dataset.bind&&el.tagName==='SELECT')changeBind(el.dataset.bind,el);});
 let dragFrom=null;
 document.addEventListener('dragstart',e=>{const row=e.target.closest('[data-drag-line]');if(!row)return;dragFrom=Number(row.dataset.dragLine);e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(dragFrom));});
 document.addEventListener('dragover',e=>{if(dragFrom!==null&&e.target.closest('[data-drag-line]'))e.preventDefault();});
 document.addEventListener('drop',e=>{const row=e.target.closest('[data-drag-line]');if(!row||dragFrom===null)return;e.preventDefault();const to=Number(row.dataset.dragLine),lines=currentLines();if(lines[dragFrom]&&lines[to]){const [item]=lines.splice(dragFrom,1);lines.splice(to,0,item);if(state.phase==='events')state.eventLineIndex=to;else state.lineIndex=to;state.previewIndex=to;dirty();renderTimeline();renderInspector();renderStage();}dragFrom=null;});
 document.addEventListener('dragend',()=>{dragFrom=null;});
 document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();saveDraft().catch(err=>toast(err.message,true));}if(e.key==='Escape'&&state.modal)closeModal();});
 window.addEventListener('beforeunload',e=>{if(state.dirty||presentationDirty||presentationBusy){e.preventDefault();e.returnValue='';}});
 window.addEventListener('pagehide',()=>{globalThis.StoryPresentationPreview?.clear();globalThis.StoryACGPreview?.clear();stopPreviewAudio();audition?.pause();});
 window.addEventListener('resize',()=>{if(state.catalog&&state.modal!==presentationTitle)renderStage();});
 if('ResizeObserver' in window)new ResizeObserver(()=>{if(state.catalog&&state.modal!==presentationTitle)renderStage();}).observe($('stageViewport'));
}
async function init(){bindEvents();try{loadBootstrap(await api('bootstrap'));}catch(e){console.error(e);$('storyTree').innerHTML='<div class="empty"><strong>连接失败</strong>请确认已通过 node tools/story-studio/server.js 启动本地服务。</div>';setSaveStatus('无法连接');toast('无法载入工程：'+e.message,true);}}
init();
