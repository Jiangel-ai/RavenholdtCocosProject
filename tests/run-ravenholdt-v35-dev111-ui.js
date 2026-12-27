'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),Module=require('node:module');
const build=path.join(__dirname,'.build-view-run'),stub=path.join(build,'tests/cc-runtime-stub.js'),old=Module._load;
Module._load=function(name,parent,isMain){return old.call(this,name==='cc'?stub:name,parent,isMain)};
const cc=require(stub),load=p=>require(path.join(build,'assets/scripts',p));
const {GameLauncher}=load('Entry/GameLauncher.js'),{TacticalPlaytestControllerV11:H}=load('Battle/Engine/V11/TacticalPlaytestController.js');
const {V11TacticalBattleView}=load('BattleView/V11TacticalBattleView.js'),fmt=load('BattleView/common/TacticalSharedFormatters.js');
const {formatUnitDetailLinesV11}=load('BattleView/details/TacticalDetailFormatter.js');
const {setStorySelection}=load('Story/StoryModel.js');const {requireOnlineFortressSession}=load('Fortress/Online/OnlineFortressGateway.js');
// Match Cocos parent assignment, without changing the shared test stub for old suites.
const parents=new WeakMap();Object.defineProperty(cc.Node.prototype,'parent',{configurable:true,get(){return parents.get(this)??null},set(p){const prev=parents.get(this);if(prev===p)return;if(prev){const i=prev.children.indexOf(this);if(i>=0)prev.children.splice(i,1);}parents.set(this,p);if(p&&!p.children.includes(this))p.children.push(this);}});cc.Node.prototype.addChild=function(c){if(c.parent===this){const i=this.children.indexOf(c);if(i>=0)this.children.splice(i,1);this.children.push(c);}else c.parent=this;};cc.Node.prototype.removeFromParent=function(){this.parent=null;};
cc.ResolutionPolicy={FIXED_HEIGHT:1,SHOW_ALL:2};cc.Widget.prototype.updateAlignment=function(){};cc.view.getFrameSize=()=>({width:1560,height:720});
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++},ok=(v,m)=>{assert.ok(v,m);n++};
const find=(r,name)=>r.name===name?r:r.children.map(c=>find(c,name)).find(Boolean);
const text=(r,name)=>{const x=find(r,name);return x?.getComponent(cc.Label)?.string??''};
const allText=r=>[r.getComponent(cc.Label)?.string??'',...r.children.flatMap(allText)];
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve()};
const freshScene=()=>cc.director.__setScene(new cc.Node('Scene'));
const candidate=require('../assets/resources/v11packs/story-dev101-candidate.json');const oldStory=require('../assets/resources/v11packs/story-battles.json');
const training=require('../reference/RH35_DEV9_DOCS/original16.dev9.preview.pack.json');
const clone=x=>JSON.parse(JSON.stringify(x));
const flag='ravenholdt.dev.v35.storyPreview',handoff='ravenholdt.v11.battle.handoff',save='ravenholdt.v11.tactical';
const selection=()=>setStorySelection({nodeId:'0-1',scenarioId:'story.0-1',status:'current',catalogVersion:require('../assets/resources/story/story_catalog.json').version});
const newLauncher=role=>{freshScene();const l=new GameLauncher();l.sceneRole=role;l.node=new cc.Node('Launcher');cc.director.getScene().addChild(l.node);return l;};
const closeModal=l=>{l.storyDialogueView?.destroy();l.storyDialogueView=null;l.view?.setStoryModalOpen(false);};
(async()=>{
 eq(candidate,require('../reference/RH35_DEV101_DOCS/story.dev101.candidate.pack.json'),'candidate copied unchanged');
 const classIds=Object.values(candidate.professionSkillGrants).flat();eq(classIds.length,8,'8 profession skills');
 for(const id of classIds){eq(fmt.skillOwnership(candidate,id),'职业','profession '+id);ok(fmt.title(id)!==id,'Chinese skill '+id);}
 for(const skill of candidate.skills.filter(s=>s.id.startsWith('rh.')&&!s.id.startsWith('rh.basic.')&&!classIds.includes(s.id))){eq(fmt.skillOwnership(candidate,skill.id),'固有','innate');ok(fmt.title(skill.id)!==skill.id,'Chinese innate');}
 // Real launcher: explicit flag, no account projection, separate save and handoff.
 cc.sys.localStorage.clear();cc.sys.localStorage.setItem(flag,'1');cc.sys.localStorage.setItem(handoff,'legacy-sentinel');cc.sys.localStorage.setItem(save+'.story.0-1','legacy-save-sentinel');selection();
 let l=newLauncher('preparation');await l.startBattle();await flush();closeModal(l);
 ok(l.host,'candidate loaded');eq(l.host.basePack.contentVersion,candidate.contentVersion,'candidate exact');eq(l.host.getStoryAttempt(),undefined,'no account attempt');eq(l.host.getPhase(),'deployment','deployment');ok(text(l.view.root,'V11DeployTitle').includes('不发奖励'),'warning shown');
 l.save();ok(cc.sys.localStorage.getItem(save+'.dev111.story.0-1'),'separate save');eq(cc.sys.localStorage.getItem(save+'.story.0-1'),'legacy-save-sentinel','legacy save untouched');
 l.load();eq(l.host.getStoryAttempt(),undefined,'loaded preview has no attempt');l.host.startBattle();const snap=l.host.save();
 l.openFinalScene=()=>{};l.update(0);ok(cc.sys.localStorage.getItem(handoff+'.dev111'),'separate handoff');eq(cc.sys.localStorage.getItem(handoff),'legacy-sentinel','old handoff untouched');l.onDestroy();
 selection();l=newLauncher('battle');await l.startBattle();await flush();closeModal(l);ok(l.host,'battle handoff loaded');eq(l.host.save(),snap,'exact battle handoff');eq(l.host.getStoryAttempt(),undefined,'handoff no attempt');ok(text(l.view.root,'V12BattleHeader').includes('V3.5候选'),'battle warning');eq(cc.sys.localStorage.getItem(handoff+'.dev111'),null,'consumed handoff');
 // Preview and formal storage remain independent. Execute real candidate's player turn.
 while(l.host.peekStoryPresentation())l.host.acknowledgeStoryPresentation(l.host.peekStoryPresentation().id);
 const actor='story.0-1.lorn',foe=l.host.battle.getUnits().find(u=>u.teamId!=='blue'&&u.hp>0).unitId;
 const p=l.host.plan(actor,'cast',{skillId:'rh.lorn.bash',target:{kind:'unit',unitId:foe},autoApproach:true});ok(p.valid,'candidate plan');ok(p.forecast.fullReactionChain,'full action preview');
 const pp=await l.view.session.preview({kind:'cast',unitId:actor,skillId:'rh.lorn.bash',target:{kind:'unit',unitId:foe},autoApproach:true});ok(pp.valid&&pp.forecast.fullReactionChain,'session candidate preview');l.view.pending=pp;l.view.selectedHeroId=actor;l.view.render();ok(find(l.view.root,'V11FullReactionPreview'),'new prediction panel');ok(allText(l.view.root).some(x=>x.includes('变化摘要')),'prediction visible');ok((await l.view.session.commit(pp.previewId)).accepted,'candidate command committed');l.save();ok(cc.sys.localStorage.getItem(save+'.dev111.story.0-1'),'battle save');
 const storyKey='ravenholdt.dev.accountStory.v1',accountBefore=cc.sys.localStorage.getItem(storyKey);eq(accountBefore,null,'candidate never allocated account attempt');
 for(let step=0;step<20&&!l.host.getOutcome();step++){
  while(l.host.peekStoryPresentation())l.host.acknowledgeStoryPresentation(l.host.peekStoryPresentation().id);
  const u=l.host.battle.getUnits().find(u=>l.host.canControl(u.unitId));if(!u)break;let done=false;
  for(const t of l.host.battle.getUnits().filter(v=>v.hp>0&&v.teamId!==u.teamId)){
   for(const skill of [ ...l.host.getSkills(u.unitId).filter(s=>s.id==='rh.lorn.bash').map(s=>s.id),l.host.getBasicAttackId(u.unitId)].filter(Boolean)){
    const draft=l.host.plan(u.unitId,'cast',{skillId:skill,target:{kind:'unit',unitId:t.unitId},autoApproach:true});if(draft.valid&&l.host.commit(draft)){done=true;break;}
   }if(done)break;
  }
  if(!done){const tile=l.host.getReachableTiles(u.unitId).find(t=>t.distance>0);if(tile){const draft=l.host.plan(u.unitId,'move',{destination:tile.destination});done=draft.valid&&l.host.commit(draft);}}
  if(!done)l.host.endHero(u.unitId);
 }
 eq(l.host.getOutcome(),'victory','real candidate 0-1 finished');let exit=null;l.openFinalScene=name=>{exit=name;};await l.startStoryBattleOverlay('postBattle');await flush();if(l.storyDialogueView)l.storyDialogueView.finish();await flush();eq(exit,'StorySelect','candidate post battle returns');eq(cc.sys.localStorage.getItem(storyKey),accountBefore,'candidate victory no story rewards');eq(cc.sys.localStorage.getItem(save+'.story.0-1'),'legacy-save-sentinel','legacy save stays untouched after victory');l.onDestroy();
 // Flag off must load old pack; no leaked candidate.
 cc.sys.localStorage.removeItem(flag);selection();l=newLauncher('preparation');await l.startBattle();await flush();closeModal(l);ok(l.host,'legacy host');eq(l.host.basePack.contentVersion,oldStory.contentVersion,'legacy resource default');ok(!text(l.view.root,'V11DeployTitle').includes('V3.5候选'),'legacy caption');l.onDestroy();
 // Online-required entry blocked, even with flag.
 cc.sys.localStorage.setItem(flag,'1');requireOnlineFortressSession(true);selection();l=newLauncher('preparation');await l.startBattle();await flush();eq(l.host,null,'online blocked');requireOnlineFortressSession(false);l.onDestroy();
 // Actual controlled training fixture for guard preview, protection and UI skill availability.
 const pack=clone(training),sid=pack.scenarios[0].id;delete pack.scenarios[0].deployment;
 const positions={'rh.lorn.1':{x:1,y:1},'rh.kai.reserve':{x:0,y:0},'rh.veil.1':{x:0,y:3},'rh.elia.reserve':{x:1,y:4},'rh.training.marauder.1':{x:2,y:1},'rh.training.occultist.1':{x:2,y:2}};
 for(const u of pack.scenarios[0].units)u.position=positions[u.instanceId];
 for(const u of pack.units){u.stats.maxHp=200;u.stats.atk=100;u.stats.matk=100;u.stats.def=50;u.stats.mdef=50;u.baseElement=null;u.reactionIds=[];}
 const L='rh.lorn.1',M='rh.training.marauder.1',G='rh.training.occultist.1',K='rh.kai.reserve';
 pack.units.find(x=>x.id==='rh.lorn').equippedSkillIds=['rh.lorn.bash','rh.lorn.guard'];
 pack.units.find(x=>x.id==='rh.kai').equippedSkillIds=['rh.kai.barrage','rh.kai.raven_pierce'];
 // Guard receiver is a different red unit; use existing guard state, not custom executor.
 const h=new H(pack,sid);h.startBattle();h.battle.execute('dev111.fixture.guard',b=>b.applyEffect({targetUnitId:G,effectId:'rh.effect.lorn.guard',source:{kind:'skill',contentId:'rh.lorn.guard',casterUnitId:G}}));
 const before=h.save(),plan=h.plan(L,'cast',{skillId:'rh.lorn.bash',target:{kind:'unit',unitId:M}});
 ok(plan.valid,'guard preview valid');eq(h.save(),before,'preview pure');ok(plan.action.transaction.emittedEvents.some(e=>e.type==='reaction.intercepted'),'guard preview actually executed');ok(plan.forecast.hp.some(e=>e.unitId===G),'forecast includes guard');ok(!plan.forecast.hp.some(e=>e.unitId===M),'protected target not hurt');eq(fmt.skillBlockReason(h,K,h.getSkills(K).find(s=>s.id==='rh.kai.raven_pierce')),'资源不足','strength gate');
 freshScene();const view=new V11TacticalBattleView(()=>{},()=>{},()=>{});view.bind(h);view.selectedHeroId=L;view.combatSkillsOpen=true;view.render();
 const bashButton=find(view.root,'V12Command_Skill_rh.lorn.bash');ok(bashButton?.getComponent(cc.Button).interactable,'real skill button enabled');ok(text(bashButton,'V12Command_Skill_rh.lorn.bashLabel').includes('猛击'),'skill button Chinese caption');bashButton.emit(cc.Button.EventType.CLICK);eq(view.selectedSkillId,'rh.lorn.bash','skill button arms correct skill');
 const overlay=load('BattleView/map/TacticalMapOverlay.js').buildTacticalMapOverlay(h,'player',{selectedHeroId:L,rangePreviewUnitId:L,selectedSkillId:view.selectedSkillId,tempTile:null,pending:null,aimTile:null,aimDirection:null},view.session.getReadModel());eq([...overlay.skillArea].sort(),['0,1','1,0','1,2','2,1'],'diamond highlight for selected bash');
 const guardPreview=await view.session.preview({kind:'cast',unitId:L,skillId:'rh.lorn.bash',target:{kind:'unit',unitId:M}});ok(guardPreview.valid,'guard session preview valid');view.pending=guardPreview;view.render();ok(allText(view.root).some(x=>x.includes('护卫')),'guard visible');
 ok((await view.session.commit(guardPreview.previewId)).accepted,'guard actual commit');for(const row of plan.forecast.hp)eq(h.getUnit(row.unitId).hp,row.after,'actual HP equals forecast '+row.unitId);eq(h.getUnit(M).hp,200,'protected actual HP');
 ok(formatUnitDetailLinesV11(h,L,false).some(x=>x.includes('猛击·职业')),'detail ownership');ok(formatUnitDetailLinesV11(h,G,false).some(x=>x.includes('护卫')),'state detail');view.destroy();
 // Deployment UI with mixed slot caps: visible locked third slot, basic excluded.
 const mixed=clone(training);mixed.scenarios[0].deployment.skillSlots=3;mixed.units.find(x=>x.id==='rh.lorn').skillSlotCapacity=2;
 const d=new H(mixed,sid);freshScene();const dv=new V11TacticalBattleView(()=>{},()=>{},()=>{});dv.bind(d);dv.deploySelectedHeroId='rh.lorn.1';dv.deployTab='skill';dv.configDrawerOpen=true;dv.render();
 ok(allText(dv.root).includes('锁定'),'third slot locked in UI');ok(allText(dv.root).some(x=>x.includes('猛击·职业')),'deployment ownership');assert.throws(()=>d.deployment.equip('rh.lorn.1','rh.lorn.bash',2));n++;dv.destroy();
 console.log('RH35_DEV111_UI_PASS '+n+' assertions');
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
