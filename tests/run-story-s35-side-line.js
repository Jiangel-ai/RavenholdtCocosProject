'use strict';
/**
 * S3-5 P1 多故事线（方案 A / D7 语义化 ID）客户端运行时用例。
 * 依赖已落盘的数据（story_catalog.json 含 storylines.line.ash-road、dialogue_scripts.json 含 side.ash-road.1/2 脚本）；
 * 数据未就位时直接断言失败，不伪造数据、不跳过断言。
 */
const assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module');
const base=path.join(__dirname,'.build-view-run'),stubPath=path.join(base,'tests/cc-runtime-stub.js'),old=Module._load;
Module._load=function(name,parent,isMain){return old.call(this,name==='cc'?stubPath:name,parent,isMain)};
const cc=require(stubPath);
const StoryModel=require(path.join(base,'assets/scripts/Story/StoryModel.js'));
const Stage=require(path.join(base,'assets/scripts/Story/StoryStageController.js'));
const {AccountStoryState,meetsAccountConditions}=require(path.join(base,'assets/scripts/Story/AccountStoryState.js'));
const catalog=require('../assets/resources/story/story_catalog.json');
const scripts=require('../assets/resources/story/dialogue_scripts.json');
const KEY='ravenholdt.dev.accountStory.v1';
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(v,m)=>{assert.ok(v,m);n++};const throws=(fn,re,m)=>{assert.throws(fn,re,m);n++};
const find=(root,name)=>root.name===name?root:root.children.map(c=>find(c,name)).find(Boolean);
const labels=root=>{const out=[];const walk=x=>{const l=x.getComponent&&x.getComponent(cc.Label);if(l)out.push(String(l.string));for(const c of x.children||[])walk(c);};walk(root);return out;};
const click=(root,name)=>{const node=find(root,name);ok(!!node,'node '+name);node.emit(cc.Button.EventType.CLICK,{});};
const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
(async()=>{
 // 0) 数据前置（设计 §7 P1：storylines 容器 + 示例线 line.ash-road）
 ok(catalog.version===scripts.version,'catalog/scripts version aligned');
 const authoredLine=(catalog.storylines||[]).find(l=>l.id==='line.ash-road');
 ok(!!authoredLine,'line.ash-road in shipped catalog');
 const authoredNodes=authoredLine.chapters.flatMap(c=>c.sections);
 eq(authoredNodes.map(s=>s.id),['side.ash-road.1','side.ash-road.2']);
 eq(authoredNodes.map(s=>s.completionKind||'battle'),['battle','dialogue']);
 ok(!!scripts.scripts['side.ash-road.1']&&!!scripts.scripts['side.ash-road.2'],'side scripts present');

 // 1) 条件文案（describeConditions）与 ID 判定
 eq(StoryModel.describeConditions([{kind:'chapterCompleted',id:'I-1'}]),'通关主线章节 I-1');
 eq(StoryModel.describeConditions([{kind:'sideQuestCompleted',id:'side.ash-road.1'},{kind:'accountLevel',min:5}]),'已完成支线 side.ash-road.1 且 账号等级达到 5 级');
 eq(StoryModel.describeConditions([{kind:'or',conditions:[{kind:'storyCompleted',id:'1-1'},{kind:'castleLevel',min:3}]}]),'（通关主线 1-1 或 城堡等级达到 3 级）');
 eq(StoryModel.describeConditions([]),'');
 ok(StoryModel.isStoryNodeId('0-1')&&StoryModel.isStoryNodeId('side.ash-road.1')&&StoryModel.isStoryNodeId('side.ash-road.10'),'isStoryNodeId accepts main + semantic side ids');
 ok(!StoryModel.isStoryNodeId('side.ash-road.0')&&!StoryModel.isStoryNodeId('side.ashroad')&&!StoryModel.isStoryNodeId('side.ash-road.1.x')&&!StoryModel.isStoryNodeId('side.97'),'isStoryNodeId rejects malformed side ids');

 // 2) normalizeStorylines 宽松自检：非法节点/坏线被跳过，不整屏抛错（线名一致性由 core.js 校验）
 eq(StoryModel.normalizeStorylines({}).length,0);
 eq(StoryModel.normalizeStorylines({storylines:[{id:'line.no-title',chapters:[]}]}).length,0);
 const lax=StoryModel.normalizeStorylines({storylines:[{id:'line.bad',title:'坏线',unlockConditions:[],chapters:[{id:'c',index:0,title:'ch',sections:[
  {id:'81-1',title:'x'},{id:'side.bad.0',title:'x'},{id:'side.bad.1.2',title:'x'},{id:'side.bad.1',title:'ok',scriptId:'side.bad.1'},{id:'side.bad.1',title:'dup'},{id:'side.bad.2',title:''},null]}]}]});
 eq(lax.length,1);eq(lax[0].chapters[0].sections.map(s=>s.id),['side.bad.1']);
 eq(lax[0].chapters[0].sections[0].completionKind,'battle');eq(lax[0].chapters[0].sections[0].unlockConditions,[]);
 eq(StoryModel.normalizeStorylines(catalog).map(l=>l.id).includes('line.ash-road'),true);

 // 3) 本地选关：未完成 1-1/1-2/1-3 时 line.ash-road locked（仍显示、章不可点）+ 条件文案（D4=A）
 cc.sys.localStorage.clear();StoryModel.clearStorySelection();
 const root=new cc.Node('root');let chosen=0;
 let ui=await Stage.showStorySelection(root,()=>{},()=>chosen++);
 ok(!!find(root,'Book_I')&&!!find(root,'Section_0-1'),'mainline book/section intact');
 ok(!find(root,'LineLock'),'mainline book shows no line lock label');
 ok(!!find(root,'Book_line:line.ash-road'),'line book displayed while locked');
 const lockedBook=ui.catalog.books.find(b=>b.id==='line:line.ash-road');
 eq(lockedBook.lineState,'locked');
 eq(lockedBook.chapters[0].sections.map(s=>s.status),['locked','locked']);
 click(root,'Book_line:line.ash-road');
 const lock=find(root,'LineLock');ok(!!lock,'locked line shows its unlock condition');
 eq(lock.getComponent(cc.Label).string,'未开启 · 条件：通关主线章节 I-1');
 ok(labels(root).some(t=>t.includes('通关主线章节 I-1')),'condition wording rendered');
 eq(find(root,'Chapter_SL-ash-0').getComponent(cc.Button).interactable,false);
 eq(find(root,'Section_side.ash-road.1').getComponent(cc.Button).interactable,false);
 eq(find(root,'Section_side.ash-road.2').getComponent(cc.Button).interactable,false);
 ui.destroy();

 // 4) 内存注入 completedStories 含 1-1/1-2/1-3（reconcileChapters 顺带补齐 I-1）→ 线 available、side.ash-road.1 current、side.ash-road.2 locked
 cc.sys.localStorage.setItem(KEY,JSON.stringify({version:1,completedStories:['0-1','0-2','1-1','1-2','1-3'],completedEvents:[]}));
 ui=await Stage.showStorySelection(root,()=>{},()=>chosen++);
 // 硬约束：主线推进游标只按 books 计算，不被支线篇污染
 eq(ui.catalog.activeNodeId,'2-1','activeNodeId stays on mainline cursor');
 const openBook=ui.catalog.books.find(b=>b.id==='line:line.ash-road');
 eq(openBook.lineState,'available');
 eq(openBook.chapters[0].sections.map(s=>s.status),['current','locked']);
 eq(openBook.chapters[0].sections.map(s=>s.completionKind),['battle','dialogue']);
 click(root,'Book_line:line.ash-road');
 ok(!find(root,'LineLock'),'no lock label once line is open');
 eq(find(root,'Section_side.ash-road.1').getComponent(cc.Button).interactable,true);
 eq(find(root,'Section_side.ash-road.2').getComponent(cc.Button).interactable,false);
 ok(find(root,'Section_side.ash-road.2Label').getComponent(cc.Label).string.includes('（需先完成 断桥上的货郎）'),'locked inner node names the prerequisite node title');
 ui.destroy();

 // 5) setStorySelection 接受语义化支线节点（§6.9-F 回归点）且读回一致；主线/锁定/非法 id 行为不变
 StoryModel.setStorySelection({nodeId:'side.ash-road.1',scenarioId:'story.side.ash-road.1',status:'current',catalogVersion:catalog.version});
 eq(StoryModel.getStorySelection(),{nodeId:'side.ash-road.1',scenarioId:'story.side.ash-road.1',status:'current',catalogVersion:catalog.version,completionKind:'battle'});
 throws(()=>StoryModel.setStorySelection({nodeId:'side.ash-road.1',scenarioId:null,status:'locked',catalogVersion:catalog.version}),/STORY_INVALID_SELECTION/);
 throws(()=>StoryModel.setStorySelection({nodeId:'side.ashroad',scenarioId:null,status:'current',catalogVersion:catalog.version}),/STORY_INVALID_SELECTION/);
 throws(()=>StoryModel.setStorySelection({nodeId:'side.ash-road.0',scenarioId:null,status:'current',catalogVersion:catalog.version}),/STORY_INVALID_SELECTION/);
 StoryModel.setStorySelection({nodeId:'1-1',scenarioId:'story.1-1',status:'current',catalogVersion:catalog.version});
 eq(StoryModel.getStorySelection().nodeId,'1-1');eq(StoryModel.getStorySelection().completionKind,'battle');
 StoryModel.clearStorySelection();

 // 6) side.ash-road.1 战斗胜利：节点 id 进 completedSideQuests；completedStories 不含 side.*；completedChapters 不变
 const state=Stage.localAccountStoryState();
 const before=state.snapshot();
 eq(before.completedStories,['0-1','0-2','1-1','1-2','1-3']);
 eq(before.completedChapters,['I-0','I-1']);
 await Stage.settleLocalStoryBattle('side.ash-road.1',state.beginBattle(),'victory');
 const afterBattle=state.snapshot();
 eq(afterBattle.completedSideQuests,['side.ash-road.1']);
 eq(afterBattle.completedStories,before.completedStories);
 ok(afterBattle.completedStories.every(id=>!id.startsWith('side.')),'no side node in completedStories');
 eq(afterBattle.completedChapters,before.completedChapters);
 eq(afterBattle.settlements.length,1);
 eq(afterBattle.settlements[0].nodeId,'side.ash-road.1');eq(afterBattle.settlements[0].sideQuestId,'side.ash-road.1');
 // C8：战斗节点的 globalOnFirstClear 全局变量写入快照（ash.road.bridge=true）且条件 API 可读
 eq(afterBattle.variables['ash.road.bridge'],true,'C8: ash.road.bridge written on first clear');
 eq(meetsAccountConditions([{kind:'variableEquals',id:'ash.road.bridge',value:true}],afterBattle,{heroes:[]},catalog.accountVariables),true);

 // 7) 战后选关：side.ash-road.2 变 current；纯剧情节点不显示「战斗待开发」
 ui=await Stage.showStorySelection(root,()=>{},()=>chosen++);
 click(root,'Book_line:line.ash-road');
 eq(find(root,'Section_side.ash-road.1').getComponent(cc.Button).interactable,true);
 eq(find(root,'Section_side.ash-road.2').getComponent(cc.Button).interactable,true);
 const cap2=find(root,'Section_side.ash-road.2Label').getComponent(cc.Label).string;
 ok(cap2.includes('★ 最新开放'),'dialogue node is current');
 ok(!cap2.includes('战斗待开发'),'dialogue node never shows battle-not-ready hint');
 ok(find(root,'Book_line:line.ash-roadLabel').getComponent(cc.Label).string.includes('1/2'),'line progress suffix 1/2');
 // 点纯剧情节 → 选择带 completionKind=dialogue、无战斗场景
 click(root,'Section_side.ash-road.2');await flush();
 eq(chosen,1);
 const sel=StoryModel.getStorySelection();
 eq(sel.nodeId,'side.ash-road.2');eq(sel.completionKind,'dialogue');eq(sel.status,'current');eq(sel.scenarioId,null,'dialogue node has no battle scenario');
 ui.destroy();

 // C10（headless 可覆盖部分）：纯剧情节选中态满足 GameLauncher.afterStoryScene 的 dialogue 分支前置（completionKind=dialogue、scenarioId=null）；
 // 完成后重进选关可重新渲染且线变 completed（见上一步）；GameLauncher 私有方法与场景切换不在本文件覆盖（见报告）。
 ok(sel.completionKind==='dialogue'&&sel.scenarioId===null,'C10: dialogue selection hits afterStoryScene dialogue branch precondition');
 // 8) 纯剧情节点本地完成：整线补写 line.ash-road；不发经验、不写结算单、不动 completedStories/completedChapters
 const beforeDialogue=state.snapshot(),xpBeforeDialogue=state.accountExperience();
 await Stage.completeLocalDialogueNode('side.ash-road.2');
 const done=state.snapshot();
 eq(done.completedSideQuests,['side.ash-road.1','side.ash-road.2','line.ash-road']);
 eq(done.completedStories,beforeDialogue.completedStories);
 eq(done.completedChapters,beforeDialogue.completedChapters);
 eq(done.accountLevel,beforeDialogue.accountLevel);eq(done.accountExperience,beforeDialogue.accountExperience);
 eq(state.accountExperience(),xpBeforeDialogue);
 eq(done.settlements,beforeDialogue.settlements);
 eq(done.settlements.length,1,'no settlement written by dialogue node');
 await Stage.completeLocalDialogueNode('side.ash-road.2');
 eq(state.snapshot().completedSideQuests,['side.ash-road.1','side.ash-road.2','line.ash-road']);
 eq(state.accountExperience(),xpBeforeDialogue);
 await assert.rejects(()=>Stage.completeLocalDialogueNode('side.ash-road.1'),/STORY_NOT_DIALOGUE_NODE/);n++;
 await assert.rejects(()=>Stage.completeLocalDialogueNode('1-1'),/STORY_SECTION_MISSING/);n++;
 await assert.rejects(()=>Stage.completeLocalDialogueNode('side.ash-road.99'),/STORY_SECTION_MISSING/);n++;

 // 完成后 UI：整线 completed、双节 cleared
 ui=await Stage.showStorySelection(root,()=>{},()=>chosen++);
 const doneBook=ui.catalog.books.find(b=>b.id==='line:line.ash-road');
 eq(doneBook.lineState,'completed');
 eq(doneBook.chapters[0].sections.map(s=>s.status),['cleared','cleared']);
 eq(ui.catalog.activeNodeId,'2-1');
 ok(find(root,'Book_line:line.ash-roadLabel').getComponent(cc.Label).string.includes('2/2'),'line progress suffix 2/2');
 ui.destroy();

 // 9) 存档兼容（无需迁移）：老存档 / 旧语义 ['test.side'] / 新语义 ['side.ash-road.1'] 均通过 snapshot()
 const mem=new Map(),memStore={read:k=>mem.get(k)??null,write:(k,v)=>mem.set(k,v)};
 mem.set('old',JSON.stringify({version:1,completedStories:['0-1'],completedEvents:[]}));
 const oldState=new AccountStoryState(memStore,'old');
 eq(oldState.snapshot(),{version:1,completedStories:['0-1'],completedEvents:[]});
 eq(oldState.accountExperience(),{level:1,experience:0,required:100});
 mem.set('legacy',JSON.stringify({version:1,completedStories:[],completedEvents:[],completedSideQuests:['test.side']}));
 eq(new AccountStoryState(memStore,'legacy').snapshot().completedSideQuests,['test.side']);
 mem.set('new',JSON.stringify({version:1,completedStories:[],completedEvents:[],completedSideQuests:['side.ash-road.1']}));
 eq(new AccountStoryState(memStore,'new').snapshot().completedSideQuests,['side.ash-road.1']);
 mem.set('broken',JSON.stringify({version:1,completedStories:[],completedEvents:[],completedSideQuests:['bad id!']}));
 throws(()=>new AccountStoryState(memStore,'broken').snapshot(),/INVALID_SIDE_QUEST_STATE/);

 // 10) AccountStoryState 新方法单测：sideLines 第 8 参 / reconcileSideLines 补写 / completeDialogueNode 不发经验
 const unit=new AccountStoryState(memStore,'unit');
 const lineRef=[{id:'line.unit-test',sectionIds:['side.unit-test.1','side.unit-test.2']}];
 const a1=unit.beginBattle();
 unit.settleBattle(a1,'side.unit-test.1','victory',undefined,'side.unit-test.1',[],undefined,[{id:'bad id!',sectionIds:['side.unit-test.1']},...lineRef]);
 eq(unit.snapshot().completedSideQuests,['side.unit-test.1'],'dirty sideLines entry tolerated, line id not yet written');
 const a2=unit.beginBattle();
 unit.settleBattle(a2,'side.unit-test.2','victory',undefined,'side.unit-test.2',[],undefined,lineRef);
 eq(unit.snapshot().completedSideQuests,['side.unit-test.1','side.unit-test.2','line.unit-test']);
 ok(!unit.snapshot().completedStories.includes('side.unit-test.1')&&unit.snapshot().completedChapters===undefined);
 mem.set('heal',JSON.stringify({version:1,completedStories:[],completedEvents:[],completedSideQuests:['side.unit-test.1','side.unit-test.2']}));
 const heal=new AccountStoryState(memStore,'heal');
 heal.reconcileSideLines(lineRef);heal.reconcileSideLines(lineRef);
 eq(heal.snapshot().completedSideQuests,['side.unit-test.1','side.unit-test.2','line.unit-test']);
 mem.set('dlg',JSON.stringify({version:1,completedStories:[],completedEvents:[],completedSideQuests:['side.unit-test.1'],accountLevel:3,accountExperience:42,settlements:[{attempt:1,nodeId:'0-1',outcome:'victory',experience:20,firstClear:true}],nextBattleAttempt:2}));
 const dlg=new AccountStoryState(memStore,'dlg');
 dlg.completeDialogueNode('side.unit-test.2','line.unit-test',lineRef);
 eq(dlg.snapshot().completedSideQuests,['side.unit-test.1','side.unit-test.2','line.unit-test']);
 eq(dlg.snapshot().accountLevel,3);eq(dlg.snapshot().accountExperience,42);eq(dlg.snapshot().settlements.length,1);
 eq(dlg.snapshot().completedStories,[]);

 // 11) 旧存档（version:1，无支线字段）走完整 UI 不抛
 cc.sys.localStorage.setItem(KEY,JSON.stringify({version:1,completedStories:['0-1'],completedEvents:[]}));
 ui=await Stage.showStorySelection(root,()=>{},()=>chosen++);
 ok(!!find(root,'Book_I')&&!!find(root,'Book_line:line.ash-road'),'old save still renders main + locked side line');
 ui.destroy();

 // 12) §5.3 节级/线级 contentReady（内存目录副本注入，不改数据文件）
 const realLoad=cc.resources.load;
 const useCatalog=cat=>{cc.resources.load=(key,type,cb)=>{if(key==='story/story_catalog'){const a=new cc.JsonAsset();a.json=cat;cb(null,a);}else realLoad(key,type,cb);};};
 // 12a) 节级 contentReady=false 且未完成 → locked；文案「🔒 内容制作中」；不结算
 const paused=structuredClone(catalog);paused.storylines[0].chapters[0].sections[1].contentReady=false;
 cc.sys.localStorage.clear();
 cc.sys.localStorage.setItem(KEY,JSON.stringify({version:1,completedStories:['0-1','0-2','1-1','1-2','1-3'],completedEvents:[],completedSideQuests:['side.ash-road.1']}));
 useCatalog(paused);
 ui=await Stage.showStorySelection(root,()=>{},()=>chosen++);
 click(root,'Book_line:line.ash-road');
 eq(find(root,'Section_side.ash-road.1').getComponent(cc.Button).interactable,true);
 eq(find(root,'Section_side.ash-road.2').getComponent(cc.Button).interactable,false);
 const capPaused=find(root,'Section_side.ash-road.2Label').getComponent(cc.Label).string;
 ok(capPaused.includes('🔒 内容制作中'),'paused node shows content-in-production state');
 ok(!capPaused.includes('战斗待开发')&&!capPaused.includes('需先完成'),'paused node shows no battle/condition hint');
 eq(ui.catalog.books.find(b=>b.id==='line:line.ash-road').chapters[0].sections.map(s=>s.status),['cleared','locked']);
 await assert.rejects(()=>Stage.completeLocalDialogueNode('side.ash-road.2'),/STORY_CONTENT_NOT_READY/);n++;
 ui.destroy();
 // 12b) 已完成节点即使 contentReady=false 仍 cleared（完成状态单调）
 cc.sys.localStorage.setItem(KEY,JSON.stringify({version:1,completedStories:['0-1','0-2','1-1','1-2','1-3'],completedEvents:[],completedSideQuests:['side.ash-road.1','side.ash-road.2']}));
 useCatalog(paused);
 ui=await Stage.showStorySelection(root,()=>{},()=>chosen++);
 eq(ui.catalog.books.find(b=>b.id==='line:line.ash-road').chapters[0].sections.map(s=>s.status),['cleared','cleared']);
 ui.destroy();
 // 12c) 线级 contentReady=false → 整线不进篇列表（对玩家不可见）
 const hidden=structuredClone(catalog);hidden.storylines[0].contentReady=false;
 cc.sys.localStorage.clear();
 useCatalog(hidden);
 ui=await Stage.showStorySelection(root,()=>{},()=>chosen++);
 ok(!ui.catalog.books.some(b=>b.id.startsWith('line:')),'line contentReady=false hidden from catalog');
 ok(!find(root,'Book_line:line.ash-road'),'hidden line renders no book button');
 ui.destroy();
 // 12d) 未完成的 contentReady=false 战斗节点不结算、不发奖（不写 completedSideQuests/settlements）
 const pausedBattle=structuredClone(catalog);pausedBattle.storylines[0].chapters[0].sections[0].contentReady=false;
 useCatalog(pausedBattle);
 const state2=Stage.localAccountStoryState();
 await assert.rejects(()=>Stage.settleLocalStoryBattle('side.ash-road.1',state2.beginBattle(),'victory'),/STORY_CONTENT_NOT_READY/);n++;
 eq(state2.snapshot().completedSideQuests,undefined,'paused battle node not settled');
 eq(state2.snapshot().settlements,undefined,'paused battle node writes no settlement');
 cc.resources.load=realLoad;

 console.log('S35_SIDE_LINE_OK '+n);
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
