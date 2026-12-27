/* S3-1 read-only map canvas. No spatial editing, no pack writes. */
const battleView={maps:[],data:null,zoom:1,selected:null,cell:null,serial:0,flags:{art:true,logic:true,objects:true,grid:true}};
const mapUrl=file=>'/assets/'+file.split('/').map(encodeURIComponent).join('/');
async function openBattlefield(){
 stopAuto();mapImageCache.clear();battleView.maps=await api('battlefields');
 const link=state.battleLinks[state.selected];
 const chosen=battleView.maps.find(m=>m.file===link)||battleView.maps.find(m=>m.scenarioId==='story.'+state.selected)||battleView.maps.find(m=>m.scenarioId===selectedEntry()?.section.battleScenarioId)||battleView.maps[0];
 if(!chosen){showModal('战场联动','<p>未找到 TMX。请在 Tiled 中创建地图并放入 assets/resources/battle-maps。</p>');return;}
 await selectBattlefield(chosen.file);
}
async function selectBattlefield(file){
 const serial=++battleView.serial;const data=await api('battlefield?file='+encodeURIComponent(file));if(serial!==battleView.serial)return;
 battleView.data=data;battleView.selected=null;battleView.cell=null;battleView.zoom=1;renderBattlefield();
}
function renderBattlefield(){
 const d=battleView.data;if(!d)return;
 const units=d.candidate?.units||d.scenario?.units||[];
 const linked=state.battleLinks[state.selected]===d.file;
 const unresolved=linked?(currentScript()?.combatEvents||[]).filter(e=>e.when?.kind==='unitDefeated'&&!units.some(u=>u.instanceId===e.when.unitId)):[];
 showModal('战场联动 · Tiled 只读',`<div class="battle-toolbar"><label class="field"><span>TMX 地图 / Scenario</span><select id="battleMapSelect">${battleView.maps.map(m=>`<option value="${attr(m.file)}" ${m.file===d.file?'selected':''}>${escapeHtml(m.scenarioId||m.file)} · ${m.width||'?'}×${m.height||'?'}</option>`).join('')}</select></label><button class="btn subtle" data-action="battle-reload">重新读取 Tiled</button><button class="btn ${linked?'subtle':'primary'}" data-action="battle-link">${linked?'取消草稿关联':'关联本节草稿'}</button></div><p class="hint">${escapeHtml(d.file)} · ${d.width}×${d.height} 格 · ${d.tileWidth}×${d.tileHeight}px/格。仅预览关联，不修改正式 battleScenarioId、TMX 或服务器白名单。</p><div class="battle-toolbar">${Object.entries({art:'美术',logic:'逻辑格',objects:'对象',grid:'网格'}).map(([k,v])=>`<label class="toggle"><input type="checkbox" data-battle-flag="${k}" ${battleView.flags[k]?'checked':''}/> ${v}</label>`).join('')}<button class="btn subtle" data-action="battle-zoom" data-dir="-1">−</button><span id="battleZoom">100%</span><button class="btn subtle" data-action="battle-zoom" data-dir="1">＋</button><span id="battleCell">点击地图拾取坐标</span></div><div class="battle-work"><div class="battle-map-scroll" id="battleMapScroll"><canvas id="battleCanvas" aria-label="Tiled 战场预览"></canvas></div><div class="battle-object-list"><h3>地图对象（${d.objects.length}）</h3>${d.objects.map((o,i)=>`<button class="battle-object" data-action="battle-object" data-index="${i}">${escapeHtml(o.id||'未命名')}<small>${escapeHtml(o.layer)} · (${o.cell.x},${o.cell.y})</small></button>`).join('')}<div id="battleObjectDetail"></div></div></div><h3>Scenario 单位与编译预检</h3><p class="hint">${d.candidate?'已调用现有 V11 导出器生成内存候选配置':'无法生成候选配置'} · ${d.changes.length?'待同步字段：'+escapeHtml(d.changes.join(', ')):'无地图字段差异'} · 指纹 ${escapeHtml(d.fingerprint.slice(0,12))}</p><div class="battle-units">${units.map(u=>`<div><strong>${escapeHtml(u.instanceId)}</strong><small>${escapeHtml(u.templateId)} · ${escapeHtml(u.teamId)} · (${u.position.x},${u.position.y})</small><button class="btn subtle" data-action="battle-use-unit" data-unit="${attr(u.instanceId)}" ${!linked||d.errors.length||state.phase!=='events'||currentEvent()?.when.kind!=='unitDefeated'?'disabled':''}>引用到当前死亡事件</button></div>`).join('')}</div><div class="battle-report">${unresolved.map(e=>`<p class="hint warn">未解析的死亡事件：${escapeHtml(e.id)} → ${escapeHtml(e.when.unitId||'未选择单位')}</p>`).join('')}${d.errors.map(e=>`<p class="hint warn">错误：${escapeHtml(e)}</p>`).join('')}${d.warnings.map(e=>`<p class="hint warn">提示：${escapeHtml(e)}</p>`).join('')}${!d.errors.length?'<p class="hint">地图预检通过（不代表正式关卡已发布）。</p>':''}</div><p class="hint">空间编辑请在 Tiled 中完成。S3-2关卡规则引用稳定ID，空间修改仍在 Tiled 完成。</p>`);
 $('battleMapSelect').addEventListener('change',e=>selectBattlefield(e.target.value).catch(e=>toast(e.message,true)));
 $('modalContent').querySelectorAll('[data-battle-flag]').forEach(el=>el.addEventListener('change',()=>{battleView.flags[el.dataset.battleFlag]=el.checked;drawBattlefield();}));
 $('battleCanvas').addEventListener('click',e=>{const r=e.currentTarget.getBoundingClientRect();const x=Math.min(d.width-1,Math.max(0,Math.floor((e.clientX-r.left)/r.width*d.width))),y=Math.min(d.height-1,Math.max(0,Math.floor((e.clientY-r.top)/r.height*d.height)));battleView.cell={x,y};$('battleCell').textContent=`格 (${x}, ${y})`;drawBattlefield();});
 drawBattlefield();
}
const mapImageCache=new Map();
function mapImage(file){if(!mapImageCache.has(file))mapImageCache.set(file,new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(Error('图片读取失败 '+file));im.src=mapUrl(file);}));return mapImageCache.get(file);}
let drawSerial=0;
async function drawBattlefield(){
 const d=battleView.data,c=$('battleCanvas');if(!d||!c)return;const serial=++drawSerial;
 try{
 const files=[...new Set([...d.tilesets.map(t=>t.file),...d.layers.filter(l=>l.file).map(l=>l.file)])];const images=new Map(await Promise.all(files.map(async f=>[f,await mapImage(f)])));if(serial!==drawSerial||c!==$('battleCanvas'))return;
 const w=d.width,h=d.height,tw=d.tileWidth,th=d.tileHeight,cell=Math.min(64,Math.max(8,Math.floor(1600/Math.max(w,h))));c.width=w*cell;c.height=h*cell;c.style.width=Math.max(240,Math.min(900,$('battleMapScroll').clientWidth||600))*battleView.zoom+'px';c.style.height='auto';$('battleZoom').textContent=Math.round(battleView.zoom*100)+'%';const ctx=c.getContext('2d');ctx.fillStyle='#26343b';ctx.fillRect(0,0,c.width,c.height);ctx.imageSmoothingEnabled=false;
 for(const l of d.layers){if(!l.logic&&!l.visible)continue;if(l.logic&&!battleView.flags.logic||!l.logic&&!battleView.flags.art)continue;ctx.globalAlpha=l.opacity??1;
  if(l.kind==='imagelayer'){const im=images.get(l.file);ctx.drawImage(im,0,0,im.naturalWidth/tw*cell,im.naturalHeight/th*cell);}
  else if(l.kind==='layer')l.gids.forEach((gid,i)=>{if(!gid)return;const x=i%w*cell,y=Math.floor(i/w)*cell;if(l.logic){ctx.fillStyle=l.name==='Collision'?'#c44949a0':l.name==='DeploymentBlue'?'#398dd5a0':'#d2b14b80';ctx.fillRect(x,y,cell,cell);return;}const t=d.tilesets.find(t=>gid>=t.first&&gid<t.first+t.count);if(!t)return;const j=gid-t.first;ctx.drawImage(images.get(t.file),t.margin+j%t.columns*(t.tileWidth+t.spacing),t.margin+Math.floor(j/t.columns)*(t.tileHeight+t.spacing),t.tileWidth,t.tileHeight,x,y,cell,cell);});
 }ctx.globalAlpha=1;
 if(battleView.flags.grid){ctx.strokeStyle='#ffffff40';ctx.lineWidth=1;ctx.beginPath();for(let x=0;x<=w;x++){ctx.moveTo(x*cell,0);ctx.lineTo(x*cell,h*cell);}for(let y=0;y<=h;y++){ctx.moveTo(0,y*cell);ctx.lineTo(w*cell,y*cell);}ctx.stroke();}
 if(battleView.flags.objects)d.objects.forEach((o,i)=>{const x=o.x/tw*cell,y=o.y/th*cell;ctx.strokeStyle=i===battleView.selected?'#fff3a5':'#f2d6a0';ctx.lineWidth=i===battleView.selected?3:1;ctx.fillStyle=o.properties.teamId==='red'?'#ba4b4b':o.properties.teamId==='blue'?'#397ac2':'#b38c43';if(o.width&&o.height){ctx.strokeRect(x,y,o.width/tw*cell,o.height/th*cell);}else{ctx.beginPath();ctx.arc(x,y,Math.max(3,cell*.19),0,Math.PI*2);ctx.fill();ctx.stroke();}});
 if(battleView.cell){ctx.strokeStyle='#ffe09a';ctx.lineWidth=3;ctx.strokeRect(battleView.cell.x*cell+1,battleView.cell.y*cell+1,cell-2,cell-2);}
 }catch(e){toast(e.message,true);}
}
async function battleAction(el){const action=el.dataset.action,d=battleView.data;
 if(action==='battlefield')return openBattlefield();
 if(!d)return;
 if(action==='battle-reload'){mapImageCache.clear();battleView.maps=await api('battlefields');return selectBattlefield(d.file);}
 if(action==='battle-link'){if(state.battleLinks[state.selected]===d.file)delete state.battleLinks[state.selected];else state.battleLinks[state.selected]=d.file;dirty();renderInspector();renderBattlefield();return;}
 if(action==='battle-zoom'){battleView.zoom=Math.max(.5,Math.min(3,battleView.zoom+Number(el.dataset.dir)*.25));return drawBattlefield();}
 if(action==='battle-object'){const i=Number(el.dataset.index),o=d.objects[i];if(!o)return;battleView.selected=i;battleView.cell=o.cell;$('battleObjectDetail').innerHTML=`<p><strong>${escapeHtml(o.id)}</strong></p><pre>${escapeHtml(JSON.stringify(o.properties,null,2))}</pre>`;$('battleCell').textContent=`格 (${o.cell.x}, ${o.cell.y})`;return drawBattlefield();}
 if(action==='battle-use-unit'){if(state.battleLinks[state.selected]!==d.file||d.errors.length||state.phase!=='events'||currentEvent()?.when.kind!=='unitDefeated'||!(d.candidate?.units||[]).some(u=>u.instanceId===el.dataset.unit))return;currentEvent().when.unitId=el.dataset.unit;dirty();closeModal();renderAll();toast('已引用 Scenario 单位 '+el.dataset.unit);}
}
