'use strict';
const ACG=require('./public/acg-contract');
/** Story Studio S1: dependency-free Node core. No player progress / battle authority writes. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ROOT = path.resolve(__dirname, '../..');
const RESOURCES = path.join(ROOT, 'assets', 'resources');
const CATALOG_FILE = path.join(RESOURCES, 'story', 'story_catalog.json');
const SCRIPTS_FILE = path.join(RESOURCES, 'story', 'dialogue_scripts.json');
const STATE = path.join(ROOT, '.story-studio');
const DRAFT_FILE = path.join(STATE, 'draft.json');
const PRESENTATIONS_FILE=path.join(RESOURCES,'story','character_presentations.json');
const CHARACTERS_FILE = path.join(STATE, 'characters.json');
const DEFAULT_CHARACTERS_FILE = path.join(__dirname, 'character_library.json');
const BACKUP_ROOT = path.join(STATE, 'backups');
const PHASES = ['scene', 'preBattle', 'inBattle', 'postBattle'];
const TYPES = new Set(['png','jpg','jpeg','webp','mp3','ogg','wav']);
const AUDIO = new Set(['mp3','ogg','wav']);
const ID_PATTERN = /^\d+-\d+$/;
const SIDE_NODE = /^side\.[a-z0-9]+(?:-[a-z0-9]+)*\.[1-9]\d*$/;
const LINE_ID = /^line\.[a-z0-9]+(?:-[a-z0-9]+)*$/;
const isNodeId = id => ID_PATTERN.test(id) || SIDE_NODE.test(id);
const EVENT_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const CHARACTER_ID = /^[a-z][a-z0-9_-]{0,39}$/;
const EXPRESSION_ID = /^[a-z][a-z0-9_-]{0,31}$/;
const ASSET_PATTERN = /^[a-zA-Z0-9_\-\u4e00-\u9fff./]+$/;
function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function fingerprint(catalog, scripts) { return crypto.createHash('sha256').update(JSON.stringify([catalog, scripts])).digest('hex'); }
function published() { const catalog=readJson(CATALOG_FILE), scripts=readJson(SCRIPTS_FILE); return {catalog,scripts,baseFingerprint:fingerprint(catalog,scripts)}; }
function assetKeyAllowed(key) { return typeof key==='string' && key.length>0 && key.length<=220 && ASSET_PATTERN.test(key) && !key.startsWith('/') && !key.endsWith('/') && !key.split('/').some(s=>s==='..'||s==='.'||!s); }
function safeResourceFile(relative) {
  if(!assetKeyAllowed(relative)) throw Error('INVALID_ASSET_PATH');
  const file=path.resolve(RESOURCES,relative);
  if(!file.startsWith(RESOURCES+path.sep)) throw Error('INVALID_ASSET_PATH');
  // Guard against a symlink inside resources escaping the project root.
  const realRoot=fs.realpathSync(RESOURCES);
  let existing=file;
  while(!fs.existsSync(existing)&&existing!==RESOURCES)existing=path.dirname(existing);
  const realExisting=fs.realpathSync(existing);
  if(realExisting!==realRoot&&!realExisting.startsWith(realRoot+path.sep))throw Error('INVALID_ASSET_PATH');
  return file;
}
function assets() {
  const result=[];
  function walk(folder) {
    for(const entry of fs.readdirSync(folder,{withFileTypes:true})) {
      if(entry.name.startsWith('.')) continue;
      const f=path.join(folder,entry.name);
      if(entry.isDirectory() && !entry.isSymbolicLink()) walk(f);
      else if(entry.isFile()) {
        const ext=path.extname(entry.name).slice(1).toLowerCase();
        if(!TYPES.has(ext)) continue;
        const relative=path.relative(RESOURCES,f).split(path.sep).join('/');
        result.push({key:relative.slice(0,-ext.length-1),file:relative,kind:AUDIO.has(ext)?'audio':'image',extension:ext,bytes:fs.statSync(f).size,imported:fs.existsSync(f+'.meta')});
      }
    }
  }
  walk(RESOURCES);
  return result.sort((a,b)=>a.key.localeCompare(b.key));
}
function checkProject(catalog, scripts, opts={}) {
  const errors=[],warnings=[];
  const error=(where,message)=>errors.push({where,message});
  const warn=(where,message)=>warnings.push({where,message});
  if(!catalog||!scripts||typeof catalog!=='object'||typeof scripts!=='object') {
    error('root','目录和对白必须是 JSON 对象');return {ok:false,errors,warnings};
  }
  if(!catalog.version||typeof catalog.version!=='string'||catalog.version.length>128)error('catalog.version','缺少有效目录版本');
  if(catalog.version!==scripts.version)error('version','剧情目录与对白版本不一致');
  if(!Array.isArray(catalog.books)||!catalog.books.length)error('catalog.books','至少需要一篇');
  if(!scripts.scripts||typeof scripts.scripts!=='object'||Array.isArray(scripts.scripts))error('scripts.scripts','脚本字典无效');
  const variableIds=new Map(),reservedVariables=new Set(['completedStories','completedSideQuests','completedEvents','accountLevel','accountExperience','completedChapters','castleLevel','heroes']);
  const validId=id=>typeof id==='string'&&/^[\w.:-]{1,128}$/.test(id);
  if(catalog.accountVariables!==undefined&&!Array.isArray(catalog.accountVariables))error('catalog.accountVariables','变量注册表必须为数组');
  for(const [i,v] of (Array.isArray(catalog.accountVariables)?catalog.accountVariables:[]).entries()){
   if(!v||!validId(v.id)||reservedVariables.has(v.id)||variableIds.has(v.id)||typeof v.name!=='string'||!v.name.trim()||!['boolean','number'].includes(v.type)||typeof v.defaultValue!==v.type||(v.type==='number'&&!Number.isSafeInteger(v.defaultValue)))error('accountVariables['+i+']','变量ID、类型或默认值非法 / 重复');else variableIds.set(v.id,v.type);
  }
  function checkUnlocks(conditions,where){
   if(!Array.isArray(conditions)){error(where,'解锁条件必须为数组');return;}
   const check=(r,path,depth=0)=>{
    if(depth>12){error(path,'条件组嵌套过深');return;}
    if(r?.kind==='and'||r?.kind==='or'){if(!Array.isArray(r.conditions)||!r.conditions.length)error(path,'条件组不能为空');else r.conditions.forEach((v,i)=>check(v,path+'.conditions['+i+']',depth+1));return;}
    const idOk=validId(r?.id),minOk=Number.isSafeInteger(r?.min)&&r.min>=1;
    const valid=r&&(['storyCompleted','chapterCompleted','eventCompleted','sideQuestCompleted','heroOwned'].includes(r.kind)?idOk:['accountLevel','castleLevel'].includes(r.kind)?minOk:['heroStar','heroLevel'].includes(r.kind)?idOk&&minOk:r.kind==='variableEquals'?idOk&&variableIds.get(r.id)===typeof r.value&&(typeof r.value==='boolean'||Number.isSafeInteger(r.value)):r.kind==='variableAtLeast'&&idOk&&variableIds.get(r.id)==='number'&&Number.isSafeInteger(r.min));
    if(!valid)error(path,'无效账号解锁条件 / 未注册变量');
   };conditions.forEach((r,i)=>check(r,where+'['+i+']'));
  }
  if(catalog.sideQuests!==undefined&&!Array.isArray(catalog.sideQuests))error('catalog.sideQuests','支线必须为数组');
  const sideIds=new Set();for(const [i,q] of (Array.isArray(catalog.sideQuests)?catalog.sideQuests:[]).entries()){
   const where='sideQuests['+i+']';if(!q||!validId(q.id)||sideIds.has(q.id)||typeof q.title!=='string'||!q.title.trim()||(q.contentReady!==undefined&&typeof q.contentReady!=='boolean'))error(where,'支线ID、标题或内容状态非法 / 重复');else{sideIds.add(q.id);checkUnlocks(q.unlockConditions,where+'.unlockConditions');}
  }
  const sections=new Map(),bookIds=new Set(),chapterIds=new Set();
  for(const [bi,b] of (Array.isArray(catalog.books)?catalog.books:[]).entries()) {
    const bp=`books[${bi}]`;
    if(!b||typeof b.id!=='string'||!b.id||bookIds.has(b.id))error(bp,'篇 ID 为空或重复');else bookIds.add(b.id);
    if(typeof b?.title!=='string'||!b.title.trim())error(bp+'.title','篇标题不能为空');
    if(!Array.isArray(b?.chapters)) {error(bp+'.chapters','章节列表无效');continue;}
    for(const [ci,c] of b.chapters.entries()) {
      const cp=`${bp}.chapters[${ci}]`;
      if(!c||typeof c.id!=='string'||!c.id||chapterIds.has(c.id))error(cp,'章 ID 为空或重复');else chapterIds.add(c.id);
      if(!Number.isInteger(c?.index)||c.index<0)error(cp+'.index','章序号必须为非负整数');
      if(typeof c?.title!=='string'||!c.title.trim())error(cp+'.title','章标题不能为空');
      if(!Array.isArray(c?.sections)) {error(cp+'.sections','节列表无效');continue;}
      for(const [si,s] of c.sections.entries()) {
        const sp=`${cp}.sections[${si}]`;
        if(!s||!ID_PATTERN.test(s.id||'')||sections.has(s.id))error(sp+'.id','节 ID 必须是唯一的数字-数字格式');
        else sections.set(s.id,s);
        if(typeof s?.title!=='string'||!s.title.trim())error(sp+'.title','节标题不能为空');
        if(s?.scriptId!==null&&s?.scriptId!==undefined&&s.scriptId!==s.id)error(sp+'.scriptId','运行时按节 ID 查找脚本，scriptId 必须与节 ID 相同');
        if(s?.scriptId&&(!scripts.scripts||!scripts.scripts[s.scriptId]))error(sp+'.scriptId','指向不存在的对白脚本');
        if(!s?.scriptId&&scripts.scripts?.[s?.id])error(sp+'.scriptId','脚本存在但目录未绑定 scriptId，客户端目录会错误显示为无对白');
        if(s?.unlockConditions!==undefined)checkUnlocks(s.unlockConditions,sp+'.unlockConditions');
        if(s?.accountExperience!==undefined&&(!s.accountExperience||!['base','firstClear'].every(k=>Number.isSafeInteger(s.accountExperience[k])&&s.accountExperience[k]>=0&&s.accountExperience[k]<=1000000)))error(sp+'.accountExperience','账号经验须为0至1000000的整数');
        if(s?.globalOnFirstClear!==undefined){const e=s.globalOnFirstClear;if(!e||typeof e!=='object'||Array.isArray(e)||e.events!==undefined&&(!Array.isArray(e.events)||e.events.some(id=>!validId(id)))||e.variables!==undefined&&(!e.variables||typeof e.variables!=='object'||Array.isArray(e.variables)||Object.entries(e.variables).some(([id,v])=>variableIds.get(id)!==typeof v||typeof v!=='boolean'&&!Number.isSafeInteger(v))))error(sp+'.globalOnFirstClear','首次完成写入的事件或全局变量无效');}
        if(s?.battleScenarioId!==null&&s?.battleScenarioId!==undefined) {
          if(typeof s.battleScenarioId!=='string'||!s.battleScenarioId)error(sp+'.battleScenarioId','战斗关卡 ID 无效');
          else if(!(opts.approvedScenarios||[]).includes(s.battleScenarioId))error(sp+'.battleScenarioId','关卡未列入经审核的场景白名单，不允许发布');
        }
        if(s?.completionKind==='dialogue')error(sp+'.completionKind','纯剧情节点仅限支线');
        else if(s?.completionKind!==undefined&&s.completionKind!=='battle')error(sp+'.completionKind','完成类型必须为 battle 或 dialogue');
      }
    }
  }
  const sideSections=new Map(),lineIds=new Set();
  if(catalog.storylines!==undefined&&!Array.isArray(catalog.storylines))error('catalog.storylines','支线故事线必须为数组');
  const conditionIds=(c,out=[])=>{if(Array.isArray(c))for(const r of c)conditionIds(r,out);else if(c&&typeof c==='object'){if(typeof c.id==='string')out.push(c.id);if(Array.isArray(c.conditions))for(const r of c.conditions)conditionIds(r,out);}return out;};
  for(const [li,l] of (Array.isArray(catalog.storylines)?catalog.storylines:[]).entries()){
    const lp='storylines['+li+']';
    const lineId=typeof l?.id==='string'?l.id:'';
    if(!l||!LINE_ID.test(lineId)||lineIds.has(lineId))error(lp+'.id','支线线 ID 必须为 line.<名称> 且唯一');
    else {lineIds.add(lineId);if(sideIds.has(lineId))error(lp+'.id','支线定义二选一，不得混绑');}
    if(typeof l?.title!=='string'||!l.title.trim())error(lp+'.title','支线标题不能为空');
    if(l?.contentReady!==undefined&&typeof l.contentReady!=='boolean')error(lp+'.contentReady','内容状态必须为布尔值');
    checkUnlocks(l?.unlockConditions,lp+'.unlockConditions');
    const lineName=LINE_ID.test(lineId)?lineId.slice(5):null;
    if(lineName&&conditionIds(l?.unlockConditions).some(id=>id.startsWith('side.'+lineName+'.')))error(lp+'.unlockConditions','线级解锁条件不得引用本线节点');
    // C7: a line whose own unlock requires the line (or the bare line node prefix) can never unlock.
    const selfLineRef=c=>Array.isArray(c)?c.some(r=>selfLineRef(r)):!!c&&typeof c==='object'&&(c.kind==='sideQuestCompleted'&&(c.id===lineId||c.id==='side.'+lineName)||Array.isArray(c.conditions)&&selfLineRef(c.conditions));
    if(lineName&&selfLineRef(l?.unlockConditions))error(lp+'.unlockConditions','线级解锁条件不得引用本线（'+lineId+'）');
    if(!Array.isArray(l?.chapters)||!l.chapters.length){error(lp+'.chapters','支线章节列表无效');continue;}
    for(const [ci,c] of l.chapters.entries()){
      const cp=lp+'.chapters['+ci+']';
      if(!c||typeof c.id!=='string'||!c.id||chapterIds.has(c.id))error(cp,'章 ID 为空或重复');else chapterIds.add(c.id);
      if(!Number.isInteger(c?.index)||c.index<0)error(cp+'.index','章序号必须为非负整数');
      if(typeof c?.title!=='string'||!c.title.trim())error(cp+'.title','章标题不能为空');
      if(!Array.isArray(c?.sections)||!c.sections.length){error(cp+'.sections','节列表无效');continue;}
      for(const [si,s] of c.sections.entries()){
        const sp=cp+'.sections['+si+']';
        const sid=typeof s?.id==='string'?s.id:'';
        const nameOk=SIDE_NODE.test(sid)&&lineName!==null&&sid.slice(5,sid.lastIndexOf('.'))===lineName;
        if(!s||!SIDE_NODE.test(sid)||!nameOk||sideSections.has(sid)||sections.has(sid)){error(sp+'.id','支线节点 id 必须为 side.<本线名>.<序号>，且 id 永不复用');continue;}
        sideSections.set(sid,s);
        if(typeof s.title!=='string'||!s.title.trim())error(sp+'.title','节标题不能为空');
        if(s.contentReady!==undefined&&typeof s.contentReady!=='boolean')error(sp+'.contentReady','内容状态必须为布尔值');
        if(s.scriptId!==null&&s.scriptId!==undefined&&s.scriptId!==s.id)error(sp+'.scriptId','运行时按节 ID 查找脚本，scriptId 必须与节 ID 相同');
        if(s.scriptId&&(!scripts.scripts||!scripts.scripts[s.scriptId]))error(sp+'.scriptId','指向不存在的对白脚本');
        if(!s.scriptId&&scripts.scripts?.[s.id])error(sp+'.scriptId','脚本存在但目录未绑定 scriptId，客户端目录会错误显示为无对白');
        if(s.unlockConditions!==undefined)checkUnlocks(s.unlockConditions,sp+'.unlockConditions');
        if(s.accountExperience!==undefined&&(!s.accountExperience||!['base','firstClear'].every(k=>Number.isSafeInteger(s.accountExperience[k])&&s.accountExperience[k]>=0&&s.accountExperience[k]<=1000000)))error(sp+'.accountExperience','账号经验须为0至1000000的整数');
        if(s.globalOnFirstClear!==undefined){const e=s.globalOnFirstClear;if(!e||typeof e!=='object'||Array.isArray(e)||e.events!==undefined&&(!Array.isArray(e.events)||e.events.some(id=>!validId(id)))||e.variables!==undefined&&(!e.variables||typeof e.variables!=='object'||Array.isArray(e.variables)||Object.entries(e.variables).some(([id,v])=>variableIds.get(id)!==typeof v||typeof v!=='boolean'&&!Number.isSafeInteger(v))))error(sp+'.globalOnFirstClear','首次完成写入的事件或全局变量无效');}
        const kind=s.completionKind??'battle';
        if(!['battle','dialogue'].includes(kind))error(sp+'.completionKind','完成类型必须为 battle 或 dialogue');
        if(kind==='dialogue'){
          if(!s.scriptId)error(sp+'.completionKind','纯剧情节点必须绑定对白脚本');
          else if(!Array.isArray(scripts.scripts?.[s.scriptId]?.phases?.scene)||!scripts.scripts[s.scriptId].phases.scene.length)error(sp+'.completionKind','纯剧情节点的对白脚本缺少场前台词');
          if(s.battleScenarioId!==null&&s.battleScenarioId!==undefined)error(sp+'.battleScenarioId','纯剧情节点不得绑定战斗关卡');
        }
        if(s.battleScenarioId!==null&&s.battleScenarioId!==undefined){
          if(typeof s.battleScenarioId!=='string'||!s.battleScenarioId)error(sp+'.battleScenarioId','战斗关卡 ID 无效');
          else if(!(opts.approvedScenarios||[]).includes(s.battleScenarioId))error(sp+'.battleScenarioId','关卡未列入经审核的场景白名单，不允许发布');
        }
      }
    }
    const lineNodes=[...l.chapters].map((c,ci)=>({c,ci})).sort((a,b)=>((Number.isInteger(a.c?.index)?a.c.index:0)-(Number.isInteger(b.c?.index)?b.c.index:0))||(a.ci-b.ci)).flatMap(x=>Array.isArray(x.c?.sections)?x.c.sections:[]).filter(s=>s&&sideSections.has(s.id));
    let prev=null;
    for(const s of lineNodes){
      const sp=lp+'.sections.'+s.id;
      const expected=prev===null?[]:[{kind:'sideQuestCompleted',id:prev}];
      if(!Array.isArray(s.unlockConditions)||s.unlockConditions.length!==expected.length||expected.some((x,i)=>s.unlockConditions[i]?.kind!==x.kind||s.unlockConditions[i]?.id!==x.id))error(sp+'.unlockConditions','支线须按线内顺序解锁：前一节');
      prev=s.id;
    }
  }
  const boundSideSections=new Set();for(const q of Array.isArray(catalog.sideQuests)?catalog.sideQuests:[]){if(q?.sectionId!==undefined){if(sideSections.has(q.sectionId))error('sideQuests.'+q.id+'.sectionId','支线定义二选一，不得混绑');else if(!sections.has(q.sectionId)||['0-1','0-2','1-1'].includes(q.sectionId)||boundSideSections.has(q.sectionId))error('sideQuests.'+q.id+'.sectionId','支线须绑定独立剧情节，不可重复或绑定第零章/1-1');boundSideSections.add(q.sectionId);}}
  if(!sections.has('0-1'))error('catalog','必须保留起始节 0-1');
  if(opts.originalCatalog?.mainlineUnlockPolicy==='LINEAR'&&catalog.mainlineUnlockPolicy!=='LINEAR')error('catalog.mainlineUnlockPolicy','主线线性解锁策略不得移除');
  if(catalog.mainlineUnlockPolicy==='LINEAR'){
    let previous=null;
    for(const [id,s] of sections){if(boundSideSections.has(id))continue;
      const expected=previous===null?[]:[{kind:'storyCompleted',id:previous}];
      if(!Array.isArray(s.unlockConditions)||s.unlockConditions.length!==expected.length||expected.some((x,i)=>s.unlockConditions[i]?.kind!==x.kind||s.unlockConditions[i]?.id!==x.id))error('sections.'+id+'.unlockConditions','主线须按目录顺序完成前一节后解锁');
      previous=id;
    }
  }
  if(opts.originalCatalog) {
    for(const b of opts.originalCatalog.books||[])for(const c of b.chapters||[])for(const s of c.sections||[]) {
      if(!sections.has(s.id))error('catalog','已发布稳定节 ID 不得删除：'+s.id);
    }
    for(const l of Array.isArray(opts.originalCatalog.storylines)?opts.originalCatalog.storylines:[])for(const c of l.chapters||[])for(const s of c.sections||[]) {
      if(!sideSections.has(s.id))error('catalog','已发布稳定节 ID 不得删除：'+s.id);
    }
  }
  const assetRecords=opts.assetRecords||assets();
  const assetSet=opts.assetSet||new Set(assetRecords.map(a=>a.key));
  const assetKind=new Map(assetRecords.map(a=>[a.key,a.kind]));
  const assetImported=new Map(assetRecords.map(a=>[a.key,a.imported]));
  const resource=(value,where)=>{
    if(value===undefined||value===null||value==='')return;
    if(!assetKeyAllowed(value))error(where,'资源路径格式不合法');
    else if(!assetSet.has(value))error(where,'资源不存在：'+value);
    else if((where.endsWith('.music')||where.endsWith('.sfx')||where.endsWith('.audio'))&&assetKind.get(value)!=='audio')error(where,'音乐和音效必须引用音频文件');
    else if((where.endsWith('.background')||where.endsWith('.portrait')||where.endsWith('.image'))&&assetKind.get(value)!=='image')error(where,'背景、立绘和插图必须引用图片文件');
    else if(assetImported.get(value)===false)warn(where,'素材尚无 Cocos .meta，需在编辑器导入后验收：'+value);
  };
  const checkAnchor=(p,where)=>{
    if(p?.sizeMode!==undefined&&!['scale','viewportWidth','viewportHeight'].includes(p.sizeMode))error(where+'.sizeMode','缩放方式无效');
    if(p?.sizeRatio!==undefined&&(!Number.isFinite(p.sizeRatio)||p.sizeRatio<.05||p.sizeRatio>1.5))error(where+'.sizeRatio','屏幕比例必须在0.05～1.5');
    if(['viewportWidth','viewportHeight'].includes(p?.sizeMode)&&p.sizeRatio===undefined)error(where+'.sizeRatio','缺少屏幕比例');
    if(p?.anchor===undefined)return;
    const a=p.anchor;
    if(!a||!['left','center','right'].includes(a.horizontal)||!['top','center','bottom','dialogueTop','dialogueBottom'].includes(a.vertical)||!['offsetX','offsetY'].every(k=>Number.isFinite(a[k])&&Math.abs(a[k])<=2000))error(where+'.anchor','相对定位锚点无效，距离须在 -2000～2000 逻辑像素');
  };
  const checkLines=(lines,where)=>{
    if(!Array.isArray(lines)){error(where,'对白必须是数组');return;}
    if(lines.length>2000)error(where,'单阶段对白超过2000条');
    let acgPrior={};
    for(const [i,l] of lines.entries()) {
      const lp=`${where}[${i}]`;
      if(!l||typeof l.text!=='string'||!l.text.trim())error(lp+'.text','台词不能为空');
      if(l?.speaker!==undefined&&typeof l.speaker!=='string')error(lp+'.speaker','说话人必须是文本');
      if(l?.motion!==undefined&&!presentationName(l.motion))error(lp+'.motion','动作名必须为1～128字符的文本');
      if(l?.dimAll!==undefined&&typeof l.dimAll!=='boolean')error(lp+'.dimAll','全部变暗必须为布尔值');
      if(l?.source!==undefined&&l.source!=='dev_demo')error(lp+'.source','只允许 dev_demo 标记');
      if(l?.portrait&&l?.image)error(lp,'立绘和插图只能二选一');
      if(l?.cast!==undefined) {
        if(!Array.isArray(l.cast)||l.cast.length<1||l.cast.length>3)error(lp+'.cast','同屏人物数量必须为1～3');
        else {
          if(l.portrait||l.image)error(lp+'.cast','多人物演出不能与旧立绘/插图同时使用');
          const castIds=new Set();
          for(const [ci,ch] of l.cast.entries()){
            const cp=lp+'.cast['+ci+']';
            if(!ch||!CHARACTER_ID.test(ch.characterId||'')||castIds.has(ch.characterId))error(cp+'.characterId','人物ID无效或同屏重复');
            else castIds.add(ch.characterId);
            if(!EXPRESSION_ID.test(ch?.expression||''))error(cp+'.expression','表情ID无效');
            if(ch?.motion!==undefined&&!presentationName(ch.motion))error(cp+'.motion','动作名必须为1～128字符的文本');
            resource(ch?.portrait,cp+'.portrait');
            if(typeof ch?.portrait!=='string'||!ch.portrait)error(cp+'.portrait','同屏人物必须有立绘');
            const p=ch?.position;checkAnchor(p,cp+'.position');
            if(!p||!Number.isFinite(p.x)||p.x< -1||p.x>1||!Number.isFinite(p.y)||p.y< -1||p.y>1||
              !Number.isFinite(p.scale)||p.scale<.3||p.scale>2)error(cp+'.position','人物位置 x/y [-1,1]，缩放 0.3～2');
          }
          if(l.speakerCharacterId!==undefined&&!castIds.has(l.speakerCharacterId))error(lp+'.speakerCharacterId','说话人物必须属于当前同屏人物');
        }
      } else if(l?.speakerCharacterId!==undefined)error(lp+'.speakerCharacterId','没有同屏人物时不能指定说话角色');
      resource(l?.portrait,lp+'.portrait');resource(l?.image,lp+'.image');resource(l?.music,lp+'.music');resource(l?.sfx,lp+'.sfx');
      if(l?.position!==undefined) {
        const p=l.position;checkAnchor(p,lp+'.position');
        if(!p||!Number.isFinite(p.x)||p.x< -1||p.x>1||!Number.isFinite(p.y)||p.y< -1||p.y>1||
          (p.scale!==undefined&&(!Number.isFinite(p.scale)||p.scale<.3||p.scale>2)))error(lp+'.position','位置范围 x/y [-1,1]，缩放 0.3～2');
      }
      const acgIssues=ACG.validate(l,k=>assetSet.has(k)&&assetKind.get(k)==='image'&&assetKeyAllowed(k),k=>assetSet.has(k)&&assetKind.get(k)==='audio'&&assetKeyAllowed(k),acgPrior);for(const issue of acgIssues)error(lp+'.acgEffects'+(issue.index<0?'':'['+issue.index+']')+(issue.field?'.'+issue.field:''),issue.message);
      if(!acgIssues.length)acgPrior=ACG.carryEnd(l,acgPrior);
      if(Array.isArray(l?.acgEffects)&&l.acgEffects.length){warn(lp+'.acgEffects','S3-5 Stage 7：已接入Cocos客户端代码，发布前请在Creator及目标设备验收实际效果');for(const [j,c] of l.acgEffects.entries()){if(c?.kind==='A03')resource(c.fromImage,lp+'.acgEffects['+j+'].fromImage');if(c?.kind==='A15'&&Array.isArray(c.frames))c.frames.forEach((k,n)=>resource(k,lp+'.acgEffects['+j+'].frames['+n+']'));if((ACG.category(c?.kind)==='B'||c?.kind==='C14')&&c.image)resource(c.image,lp+'.acgEffects['+j+'].image');for(const k of ACG.audioKeys(c))resource(k,lp+'.acgEffects['+j+'].audio');}}
      if(l?.source==='dev_demo')warn(lp,'开发示例台词，正式上线前需人工确认');
    }
  };
  for(const [key,script] of Object.entries(scripts.scripts||{})) {
    const sp=`scripts.${key}`;
    if(!sections.has(key)&&!sideSections.has(key))error(sp,'脚本没有对应的节');
    if(!script||script.id!==key)error(sp+'.id','脚本 ID 与字典键不一致');
    resource(script?.background,sp+'.background');
    if(!script?.phases||typeof script.phases!=='object')error(sp+'.phases','缺少四阶段对象');
    for(const phase of PHASES)checkLines(script?.phases?.[phase]??[],`${sp}.phases.${phase}`);
    if(script?.preBattleNotice!==undefined)checkLines(script.preBattleNotice,sp+'.preBattleNotice');
    if(script?.postBattleResults!==undefined){if(!script.postBattleResults||typeof script.postBattleResults!=='object'||Array.isArray(script.postBattleResults)||Object.keys(script.postBattleResults).some(k=>!['victory','defeat','draw'].includes(k)))error(sp+'.postBattleResults','战后分支无效');else for(const [k,lines] of Object.entries(script.postBattleResults))checkLines(lines,sp+'.postBattleResults.'+k);}
    if(script?.combatEvents!==undefined&&!Array.isArray(script.combatEvents))error(sp+'.combatEvents','事件必须是数组');
    const eventIds=new Set();
    for(const [i,e] of (Array.isArray(script?.combatEvents)?script.combatEvents:[]).entries()) {
      const ep=`${sp}.combatEvents[${i}]`;
      if(!e||!EVENT_PATTERN.test(e.id||'')||eventIds.has(e.id))error(ep+'.id','事件 ID 无效或重复');
      else eventIds.add(e.id);
      const w=e?.when;
      if(!w||!['battleStart','roundAtLeast','unitDefeated'].includes(w.kind))error(ep+'.when','不支持的触发条件');
      else if(w.kind==='roundAtLeast'&&(!Number.isInteger(w.round)||w.round<1))error(ep+'.when.round','回合必须为正整数');
      else if(w.kind==='unitDefeated'&&(typeof w.unitId!=='string'||!w.unitId.trim()))error(ep+'.when.unitId','必须指定单位 ID');
      checkLines(e?.lines,ep+'.lines');
    }
    if(script?.combatEvents?.length && !(sections.get(key)??sideSections.get(key))?.battleScenarioId)warn(sp+'.combatEvents','未绑定正式战斗关卡，事件仅能预览');
  }
  return {ok:errors.length===0,errors,warnings};
}
/** S2 authoring-only character/expression library. The battle/client never reads this file. */
function validateCharacterLibrary(data, assetRecords=assets()) {
  const errors=[],warnings=[];
  const fail=(where,message)=>errors.push({where,message});
  if(!data||data.version!=='story-characters-s2'||!Array.isArray(data.characters)||data.characters.length>200)
    return {ok:false,errors:[{where:'characters',message:'角色库版本或列表不合法'}],warnings};
  const byKey=new Map(assetRecords.map(a=>[a.key,a]));
  const seen=new Set();
  for(const [i,ch] of data.characters.entries()){
    const where='characters['+i+']';
    if(!ch||!CHARACTER_ID.test(ch.id||'')||seen.has(ch.id)){fail(where+'.id','角色ID无效或重复');continue;}
    seen.add(ch.id);
    if(typeof ch.name!=='string'||!ch.name.trim()||ch.name.length>60)fail(where+'.name','角色名称不能为空且不得超过60字符');
    if(!ch.expressions||typeof ch.expressions!=='object'||Array.isArray(ch.expressions)||Object.keys(ch.expressions).length>24)
      {fail(where+'.expressions','表情字典无效或超过24种');continue;}
    const entries=Object.entries(ch.expressions);
    if(!entries.length)fail(where+'.expressions','每个角色至少需要一种表情');
    if(!EXPRESSION_ID.test(ch.defaultExpression||'')||!ch.expressions[ch.defaultExpression])fail(where+'.defaultExpression','默认表情未绑定');
    for(const [expr,key] of entries){
      if(!EXPRESSION_ID.test(expr))fail(where+'.expressions.'+expr,'表情ID无效');
      if(!assetKeyAllowed(key)||!byKey.has(key)||byKey.get(key).kind!=='image')fail(where+'.expressions.'+expr,'表情必须绑定存在的图片素材');
      else if(!byKey.get(key).imported)warnings.push({where:where+'.expressions.'+expr,message:'素材尚无 Cocos .meta，需要在编辑器中导入'});
    }
  }
  return {ok:errors.length===0,errors,warnings};
}
function characterLibrary(){
 const data=readJson(fs.existsSync(CHARACTERS_FILE)?CHARACTERS_FILE:DEFAULT_CHARACTERS_FILE);
 const file=path.join(RESOURCES,'story','approved_actor_catalog.json');
 if(fs.existsSync(file)&&Array.isArray(data.characters)){
  const defaults=readJson(DEFAULT_CHARACTERS_FILE).characters;
  for(const row of readJson(file).actors){const c=defaults.find(x=>x.id===row.actor);if(c&&!data.characters.some(x=>x.id===c.id))data.characters.push(c);}
 }
 return data;
}
function saveCharacterLibrary(data){
  if(JSON.stringify(data).length>512*1024)throw Error('CHARACTERS_TOO_LARGE');
  const result=validateCharacterLibrary(data);
  if(!result.ok)return {saved:false,validation:result};
  atomicJson(CHARACTERS_FILE,data);
  return {saved:true,validation:result};
}
/** S3-4 independent runtime registry. Saving never modifies story scripts or player data. */
const presentationName=v=>typeof v==='string'&&v.trim().length>0&&v.length<=128&&!/[\x00-\x1f]/.test(v);
function presentationRegistry(){return fs.existsSync(PRESENTATIONS_FILE)?readJson(PRESENTATIONS_FILE):{version:1,characters:[]};}
function validatePresentationRegistry(data,records=assets()){
 const errors=[],warnings=[],fail=(where,message)=>errors.push({where,message}),warn=(where,message)=>warnings.push({where,message});
 if(!data||data.version!==1||!Array.isArray(data.characters)||data.characters.length>200)return {ok:false,errors:[{where:'registry',message:'表现注册表版本或列表无效'}],warnings};
 const ids=new Set(),paths=new Set(),images=new Set(records.filter(a=>a.kind==='image').map(a=>a.key));
 const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
 for(const [i,c] of data.characters.entries()){
  const at='characters['+i+']';
  if(!c||!CHARACTER_ID.test(c.id||'')||ids.has(c.id)){fail(at+'.id','人物ID无效或重复');continue;}ids.add(c.id);
  if(!Array.isArray(c.legacyPortraits)||c.legacyPortraits.length>24)fail(at+'.legacyPortraits','旧立绘映射须为数组，最多24项');
  else for(const k of c.legacyPortraits){if(!assetKeyAllowed(k)||!images.has(k)||paths.has(k))fail(at+'.legacyPortraits','旧立绘路径不存在或映射重复：'+k);else paths.add(k);}
  if(!obj(c.slots)||Object.keys(c.slots).some(k=>!['story','detail','battle'].includes(k))){fail(at+'.slots','使用场景无效');continue;}
  for(const [slot,p] of Object.entries(c.slots)){
   const where=at+'.slots.'+slot;
   if(!obj(p)||!['static','spine','live2d','cutout'].includes(p.kind)){fail(where+'.kind','表现类型无效');continue;}
   if(p.kind!=='static'){
    const ext=p.kind==='cutout'?/^ravenholdt\/battle-cutout-characters\/[a-z][a-z0-9_]*\/rig\.json$/:p.kind==='spine'?/\.(json|skel)$/i:/\.model3\.json$/i;
    if(!assetKeyAllowed(p.model)||!ext.test(p.model))fail(where+'.model','模型入口须为 resources 内相对文件路径及正确扩展名');
    else {try{if(!fs.existsSync(safeResourceFile(p.model)))warn(where+'.model','模型尚未导入；当前继续显示静态立绘');}catch{fail(where+'.model','模型路径越界');}}
    if(p.kind==='cutout'){const catalog=path.join(RESOURCES,'story','approved_actor_catalog.json');if(!fs.existsSync(catalog)||!readJson(catalog).actors.some(a=>a.model===p.model))fail(where+'.model','请选择审核通过的 Cutout 资源');}else warn(where,'S3-4未安装动态SDK，配置仅预留，当前使用静态立绘');
   }
   if(p.defaultMotion!==undefined&&!presentationName(p.defaultMotion))fail(where+'.defaultMotion','默认动作名无效');
   for(const field of ['expressions','motions'])if(p[field]!==undefined&&(!obj(p[field])||Object.keys(p[field]).length>64||Object.entries(p[field]).some(([k,v])=>!presentationName(k)||['__proto__','constructor','prototype'].includes(k)||!presentationName(v))))fail(where+'.'+field,'动作/表情映射须为字符串字典，最多64项');
  }
 }
 return {ok:!errors.length,errors,warnings};
}
function savePresentationRegistry(data){
 if(JSON.stringify(data).length>512*1024)throw Error('PRESENTATIONS_TOO_LARGE');
 const validation=validatePresentationRegistry(data);if(!validation.ok)return {saved:false,validation};
 if(fs.existsSync(PRESENTATIONS_FILE))atomicJson(path.join(STATE,'presentation-backups',Date.now()+'-'+crypto.randomUUID()+'.json'),presentationRegistry());
 atomicJson(PRESENTATIONS_FILE,data);return {saved:true,validation};
}
// Workshop writes only story slot and legacy portrait mapping; preserve other agents' slots.
function saveStoryPresentation(body){
 const {id,legacyPortraits,profile,expected}=body||{};
 if(typeof id!=='string'||!CHARACTER_ID.test(id)||!Array.isArray(legacyPortraits)||!profile||typeof profile!=='object'||Array.isArray(profile)||typeof expected!=='string')throw Error('INVALID_STORY_PRESENTATION');
 const registry=presentationRegistry();let entry=registry.characters.find(c=>c.id===id);
 const snapshot=JSON.stringify(entry?{legacyPortraits:entry.legacyPortraits,story:entry.slots?.story??null}:null);
 if(snapshot!==expected)return {saved:false,conflict:true,error:'剧情表现配置已被其他窗口修改，请重新打开资源库'};
 if(!entry){entry={id,legacyPortraits:[],slots:{}};registry.characters.push(entry);}
 entry.legacyPortraits=legacyPortraits;entry.slots.story=profile;
 const result=savePresentationRegistry(registry);return {...result,registry:result.saved?registry:undefined};
}
function assetUsage(scripts=published().scripts,library=characterLibrary()){
  const counts=Object.create(null),where=Object.create(null);
  const add=(key,ref)=>{if(typeof key!=='string'||!key)return;counts[key]=(counts[key]||0)+1;(where[key]??=[]).push(ref);};
  for(const [id,script] of Object.entries(scripts?.scripts||{})){
    add(script?.background,id+'.background');
    const scan=(lines,phase)=>{for(const [i,line] of (lines||[]).entries()){
      for(const k of ['portrait','image','music','sfx'])add(line?.[k],id+'.'+phase+'['+i+'].'+k);
      for(const [j,ch] of (line?.cast||[]).entries())add(ch?.portrait,id+'.'+phase+'['+i+'].cast['+j+']');
      for(const [j,c] of (Array.isArray(line?.acgEffects)?line.acgEffects:[]).entries()){const ref=id+'.'+phase+'['+i+'].acgEffects['+j+']';if(c?.kind==='A03')add(c.fromImage,ref);if(c?.kind==='A15'&&Array.isArray(c.frames))c.frames.forEach(k=>add(k,ref));if((ACG.category(c?.kind)==='B'||c?.kind==='C14')&&c.image)add(c.image,ref);for(const k of ACG.audioKeys(c))add(k,ref+'.audio');}
    }};
    for(const phase of PHASES)scan(script?.phases?.[phase],phase);
    for(const [i,e] of (script?.combatEvents||[]).entries())scan(e.lines,'event['+i+']');
    scan(script?.preBattleNotice,'preBattleNotice');for(const [k,lines] of Object.entries(script?.postBattleResults||{}))scan(lines,'postBattleResults.'+k);
  }
  for(const ch of library?.characters||[])for(const [expr,key] of Object.entries(ch.expressions||{}))add(key,'角色库/'+ch.id+'/'+expr);
  for(const ch of presentationRegistry().characters||[])for(const key of ch.legacyPortraits||[])add(key,'人物表现注册表/'+ch.id);
  const catalog=path.join(RESOURCES,'story','approved_actor_catalog.json');
  if(fs.existsSync(catalog))for(const a of readJson(catalog).actors){
    const label='正式角色/'+a.actor;
    for(const k of [a.portrait,a.avatar,a.static])add(k.replace(/\.png$/,''),label);
    const rigFile=safeResourceFile(a.model);
    if(fs.existsSync(rigFile))for(const s of readJson(rigFile).slots||[])add(a.model.replace(/rig\.json$/,'')+s.name,label+'/分件');
  }
  return {counts,where};
}
function ensureState(){fs.mkdirSync(BACKUP_ROOT,{recursive:true});}
function atomicJson(file,value) {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const tmp=file+'.'+crypto.randomUUID()+'.tmp';
  try{fs.writeFileSync(tmp,JSON.stringify(value,null,2)+'\n','utf8');fs.renameSync(tmp,file);}catch(e){try{fs.unlinkSync(tmp)}catch{}throw e;}
}
function loadDraft() {
  if(!fs.existsSync(DRAFT_FILE))return null;
  const d=readJson(DRAFT_FILE);
  if(!d||!d.catalog||!d.scripts||typeof d.baseFingerprint!=='string')throw Error('DRAFT_CORRUPT');
  return d;
}
function saveDraft(data) {
  if(!data||!data.catalog||!data.scripts||typeof data.baseFingerprint!=='string')throw Error('DRAFT_INVALID');
  if(JSON.stringify(data).length>8*1024*1024)throw Error('DRAFT_TOO_LARGE');
  ensureState();
  const links=data.battleLinks??{};
  if(!links||typeof links!=='object'||Array.isArray(links)||Object.entries(links).some(([k,v])=>!isNodeId(k)||!assetKeyAllowed(v)||!v.startsWith('battle-maps/')||!v.endsWith('.tmx')))throw Error('DRAFT_INVALID_BATTLE_LINKS');
  const d={catalog:data.catalog,scripts:data.scripts,battleLinks:links,baseFingerprint:data.baseFingerprint,updatedAt:new Date().toISOString()};
  atomicJson(DRAFT_FILE,d);return {updatedAt:d.updatedAt};
}
// A legacy draft contains no original baseline snapshot. Never silently rebase it.
function draftConflict(){
  const p=published(),d=loadDraft();
  if(!d)return {stale:false};
  return {stale:d.baseFingerprint!==p.baseFingerprint,draft:d,published:p,draftToken:crypto.createHash('sha256').update(JSON.stringify(d)).digest('hex')};
}
function resolveDraftConflict(body){
  if(body.confirm!==true||!['draft','published'].includes(body.catalogChoice)||!['draft','published'].includes(body.scriptsChoice))throw Error('INVALID_CONFLICT_CONFIRM');
  const c=draftConflict();
  if(!c.stale||body.draftToken!==c.draftToken||body.publishedFingerprint!==c.published.baseFingerprint)throw Error('DRAFT_CONFLICT_CHANGED_REVIEW');
  const folder=path.join(STATE,'conflict-backups',new Date().toISOString().replace(/[^0-9]/g,'')+'-'+crypto.randomUUID());
  // Archive both sides, including original battleLinks and old fingerprint, before touching draft.
  atomicJson(path.join(folder,'draft.json'),c.draft);
  atomicJson(path.join(folder,'published.json'),c.published);
  const again=draftConflict();
  if(again.draftToken!==c.draftToken||again.published?.baseFingerprint!==c.published.baseFingerprint)throw Error('DRAFT_CONFLICT_CHANGED_REVIEW');
  const data={catalog:c[body.catalogChoice].catalog,scripts:c[body.scriptsChoice].scripts,battleLinks:body.catalogChoice==='draft'?c.draft.battleLinks||{}:{},baseFingerprint:c.published.baseFingerprint};
  // Permit intermediate invalid drafts, exactly like saveDraft; compile/publish still validate.
  saveDraft(data);
  return {resolved:true,baseFingerprint:data.baseFingerprint,backup:path.relative(ROOT,folder).split(path.sep).join('/')};
}
function approvedScenarios() {
  const f=path.join(__dirname,'approved_scenarios.json');
  if(!fs.existsSync(f))return [];
  const data=readJson(f);return Array.isArray(data)?data:[];
}
// Ordinary publishing never writes rule sources or compiled battles. Explain which
// references are in the editable rules versus the previously compiled output.
function editableScenario(node){
  if(!isNodeId(node))return null;
  const sourceFile=path.join(__dirname,'scenarios',node+'.json');
  const draftFile=path.join(STATE,'scenario-drafts',node+'.json');
  try{
    const source=fs.existsSync(sourceFile)?readJson(sourceFile):null;
    const valid=v=>v?.nodeId===node&&Array.isArray(v.events);
    if(fs.existsSync(draftFile)){
      const draft=readJson(draftFile);
      if(!valid(draft.source))return null;
      // Python compiler hashes its indented UTF-8 JSON. A mismatch is treated
      // conservatively; the compiler is always the final authority.
      const hash=crypto.createHash('sha256').update(JSON.stringify(source,null,2)+'\n').digest('hex');
      if(draft.expectedSource!==hash)return {events:null,label:'规则草稿基线待确认'};
      return {events:draft.source.events,label:'已保存规则草稿'};
    }
    return valid(source)?{events:source.events,label:'当前规则源'}:null;
  }catch{return null;}
}
function checkCompiledReferences(result,scripts){
  result.jointNodes=[];
  if(!result.ok)return result;
  const file=path.join(RESOURCES,'v11packs','story-battles.json');if(!fs.existsSync(file))return result;
  const original=published().scripts;
  const mark=node=>{if(!result.jointNodes.includes(node))result.jointNodes.push(node);};
  for(const s of readJson(file).scenarios||[]){
    const node=s.id.replace(/^story\./,'');
    if(JSON.stringify(scripts.scripts?.[node])!==JSON.stringify(original.scripts?.[node])){
      mark(node);result.warnings.push({where:node,message:'已编译关卡的剧情改动须通过关卡联合发布'});
    }
    const ids=new Set((scripts.scripts?.[node]?.combatEvents||[]).map(e=>e.id));
    const current=editableScenario(node);
    const missing=new Map();
    for(const e of current?.events||[])if(e.presentationId&&!ids.has(e.presentationId)){
      const refs=missing.get(e.presentationId)||[];refs.push(e.id);missing.set(e.presentationId,refs);
    }
    for(const [id,refs] of missing){mark(node);result.errors.push({where:node,message:`${current.label}仍引用已缺失演出 ${id}（事件：${refs.join('、')}），请解除绑定或恢复演出，再联合发布`});}
    const seen=new Set();
    for(const e of s.storyRules?.events||[])if(e.presentationId&&!ids.has(e.presentationId)&&!seen.has(e.presentationId)){
      const id=e.presentationId;seen.add(id);mark(node);
      if(missing.has(id))continue;
      if(current?.events)result.warnings.push({where:node,message:`${current.label}已无演出 ${id} 的引用，但旧编译事件仍引用它；待关卡联合发布更新，不可普通发布`});
      else result.errors.push({where:node,message:`旧编译事件缺少演出 ${id}，${current?.label||'无法确认当前规则'}；请检查关卡规则草稿并联合发布`});
    }
  }
  result.ok=result.errors.length===0;return result;
}
function validate(catalog,scripts){return checkCompiledReferences(checkProject(catalog,scripts,{originalCatalog:published().catalog,approvedScenarios:approvedScenarios()}),scripts);}
function backups(){if(!fs.existsSync(BACKUP_ROOT))return [];return fs.readdirSync(BACKUP_ROOT,{withFileTypes:true}).filter(x=>x.isDirectory()&&/^\d{8}T\d{9}Z-[a-f0-9]{6}$/.test(x.name)).map(x=>x.name).sort().reverse();}
function backup() {
  ensureState();
  const now=new Date().toISOString().replace(/[-:.]/g,'').slice(0,15)+'000Z';
  const id=now+'-'+crypto.randomBytes(3).toString('hex');
  const folder=path.join(BACKUP_ROOT,id);fs.mkdirSync(folder,{recursive:true});
  fs.copyFileSync(CATALOG_FILE,path.join(folder,'story_catalog.json'));
  fs.copyFileSync(SCRIPTS_FILE,path.join(folder,'dialogue_scripts.json'));
  return id;
}
function publishDraft() {
  const d=loadDraft();if(!d)throw Error('DRAFT_MISSING');
  const p=published();if(d.baseFingerprint!==p.baseFingerprint)throw Error('PUBLISHED_CHANGED_RELOAD');
  const result=validate(d.catalog,d.scripts);
  for(const node of result.jointNodes||[])result.errors.push({where:node,message:'该关卡需要联合发布；普通发布不会更新已编译事件'});result.ok=result.errors.length===0;
  if(!result.ok)return {published:false,validation:result};
  const backupId=backup();
  try {atomicJson(CATALOG_FILE,d.catalog);atomicJson(SCRIPTS_FILE,d.scripts);}catch(e){
    fs.copyFileSync(path.join(BACKUP_ROOT,backupId,'story_catalog.json'),CATALOG_FILE);
    fs.copyFileSync(path.join(BACKUP_ROOT,backupId,'dialogue_scripts.json'),SCRIPTS_FILE);throw e;
  }
  const newBase=fingerprint(d.catalog,d.scripts);
  saveDraft({...d,baseFingerprint:newBase});
  return {published:true,backupId,baseFingerprint:newBase,validation:result};
}
function restoreBackup(id) {
  if(typeof id!=='string'||!backups().includes(id))throw Error('BACKUP_NOT_FOUND');
  const folder=path.join(BACKUP_ROOT,id);
  const c=readJson(path.join(folder,'story_catalog.json'));
  const s=readJson(path.join(folder,'dialogue_scripts.json'));
  const result=validate(c,s);
  if(result.jointNodes?.length)throw Error('BACKUP_REQUIRES_SCENARIO_RESTORE');
  if(!result.ok)throw Error('BACKUP_INVALID_FOR_CURRENT_CATALOG');
  const currentBackupId=backup();
  try{atomicJson(CATALOG_FILE,c);atomicJson(SCRIPTS_FILE,s);}catch(e){
    fs.copyFileSync(path.join(BACKUP_ROOT,currentBackupId,'story_catalog.json'),CATALOG_FILE);
    fs.copyFileSync(path.join(BACKUP_ROOT,currentBackupId,'dialogue_scripts.json'),SCRIPTS_FILE);throw e;
  }
  const baseFingerprint=fingerprint(c,s);
  saveDraft({catalog:c,scripts:s,baseFingerprint});
  return {restored:true,previousBackupId:currentBackupId,baseFingerprint};
}
function validUploadSignature(ext,buf){
  if(ext==='png')return buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if(['jpg','jpeg'].includes(ext))return buf[0]===255&&buf[1]===216&&buf[2]===255;
  if(ext==='webp')return buf.toString('ascii',0,4)==='RIFF'&&buf.toString('ascii',8,12)==='WEBP';
  if(ext==='wav')return buf.toString('ascii',0,4)==='RIFF'&&buf.toString('ascii',8,12)==='WAVE';
  if(ext==='ogg')return buf.toString('ascii',0,4)==='OggS';
  if(ext==='mp3')return buf.toString('ascii',0,3)==='ID3'||(buf[0]===255&&(buf[1]&0xe0)===0xe0);
  return false;
}
function uploadAsset({category,filename,dataBase64}) {
  const dirs={background:'story/backgrounds',portrait:'story/portraits',cutin:'story/cutins',music:'story/music',sfx:'story/sfx'};
  if(!dirs[category])throw Error('UPLOAD_CATEGORY_INVALID');
  if(typeof filename!=='string'||!/^[\w\u4e00-\u9fff-]+\.(png|jpg|jpeg|webp|mp3|ogg|wav)$/i.test(filename))throw Error('UPLOAD_FILENAME_INVALID');
  const ext=path.extname(filename).slice(1).toLowerCase();
  if((category==='music'||category==='sfx')!==AUDIO.has(ext))throw Error('UPLOAD_TYPE_MISMATCH');
  if(typeof dataBase64!=='string'||dataBase64.length>14*1024*1024)throw Error('UPLOAD_TOO_LARGE');
  const bytes=Buffer.from(dataBase64,'base64');
  if(!bytes.length||bytes.length>10*1024*1024||!validUploadSignature(ext,bytes))throw Error('UPLOAD_CONTENT_INVALID');
  const relative=dirs[category]+'/'+filename;const file=safeResourceFile(relative);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  // wx rejects overwriting: preserve existing asset and .meta/UUID.
  const fd=fs.openSync(file,'wx');
  try{fs.writeFileSync(fd,bytes);}finally{fs.closeSync(fd);}
  return {key:relative.slice(0,-ext.length-1),file:relative,imported:false};
}
module.exports={ROOT,RESOURCES,CATALOG_FILE,SCRIPTS_FILE,CHARACTERS_FILE,STATE,DRAFT_FILE,PHASES,isNodeId,assets,assetKeyAllowed,safeResourceFile,checkProject,validate,published,loadDraft,saveDraft,draftConflict,resolveDraftConflict,publishDraft,restoreBackup,backups,uploadAsset,fingerprint,characterLibrary,saveCharacterLibrary,validateCharacterLibrary,assetUsage,presentationRegistry,validatePresentationRegistry,savePresentationRegistry,saveStoryPresentation};
