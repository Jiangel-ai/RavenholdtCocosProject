/** Minimal integration smoke; full offline and native acceptance belongs to local reviewer. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),Module=require('node:module');
assert(fs.existsSync('DEV1217_REVIEW_ONLY.txt'),'staged lab only');
const base=path.join(__dirname,'.build-dev1217'),stub=path.join(base,'tests/cc-runtime-stub.js'),cc=require(stub),original=Module._load;
Module._load=function(n,...a){return original.call(this,n==='cc'?stub:n,...a)};
const load=p=>require(path.join(base,'assets/scripts',p));
const {resolveDev1217Motion,DEV1217_STORY_SCENES}=load('BattleView/presentation/Dev1217LabData.js');
const {SkillPresentationRegistry}=load('BattleView/presentation/SkillPresentationRegistry.js');
const {BattlePresentationDirector}=load('BattleView/presentation/BattlePresentationDirector.js');
const {Dev1217StoryLab}=load('BattleView/presentation/Dev1217StoryLab.js');
const art=load('BattleView/presentation/GothicBattleArt.js');
const plan=JSON.parse(fs.readFileSync('tools/battle-assets/candidates/DEV1217-lab/skill_plan.json'));
const reg=new SkillPresentationRegistry();let changed=0;
for(const row of plan.rows){const p=reg.resolve(row.skillId);const next=resolveDev1217Motion(p,row.templateId+'__loadout__test',row.skillId);assert.deepEqual(next,{...p,casterMotion:row.casterMotion});if(next!==p)changed++;assert.equal(resolveDev1217Motion(p,'rh.lorn',row.skillId),p);assert.equal(resolveDev1217Motion(p,row.templateId,'unknown'),p);}
assert.equal(art.NEW_ACTOR_ART_BINDINGS.length,0);
// Actual event director: a heavy basic and a guard/heal cast; preserve source/target and feedback.
const logs=[];const dir=new BattlePresentationDirector('review',0,{begin:c=>logs.push(c),update(){},end(){},setMode(){},dispose(){}},reg);
const model={sessionId:'review',units:[{unitId:'a',templateId:'review.dev1216.greymoor_infantry',position:{x:1,y:1}},{unitId:'b',templateId:'review.dev1216.eli',position:{x:2,y:1}}]};
const event=(sequence,type,payload)=>({sequence,eventId:'e'+sequence,rootActionId:'r1',actorUnitId:'a',type,payload});
dir.consume({sessionId:'review',engineEvents:[event(1,'skill.cast.started',{skillId:'story.bandit.slash'}),event(2,'hit.validated',{skillId:'story.bandit.slash',sourceUnitId:'a',targetUnitId:'b',attackElement:null}),event(3,'damage.applied',{sourceUnitId:'a',targetUnitId:'b',hpLost:7,shieldAbsorbed:0})],sessionEvents:[]},model,model);
for(let i=0;i<40;i++)dir.tick(.25);assert.equal(logs[0].motion,'attack_heavy');assert.equal(logs.find(x=>x.kind==='impact').unitId,'b');assert.equal(logs.find(x=>x.kind==='damage').hpLost,7);dir.dispose();
// Existing StoryDialogueView via actual new component; stub SpriteFrame with real PNG header sizes.
const old=cc.resources.load;const loaded=new Set();cc.resources.load=(p,ctor,cb)=>{if(ctor!==cc.SpriteFrame)return old(p,ctor,cb);const rel=p.replace(/\/spriteFrame$/,'');try{const b=fs.readFileSync('assets/resources/'+rel+'.png');loaded.add(rel);cb(null,new cc.SpriteFrame(b.readUInt32BE(16),b.readUInt32BE(20)));}catch(e){cb(e,null);}};
const root=new cc.Node('root');root.addComponent(cc.UITransform).setContentSize(1280,720);cc.screen.windowSize={width:1280,height:720};
const component=root.addComponent(Dev1217StoryLab);component.start();
const find=(n,name)=>n.name===name?n:n.children.map(c=>find(c,name)).find(Boolean);let lines=0;
for(const s of DEV1217_STORY_SCENES){find(root,'Open_'+s.id).emit(cc.Button.EventType.CLICK);for(const l of s.lines){assert.equal(find(root,'DialogueText').getComponent(cc.Label).string,l.text);l.cast.forEach((actor,i)=>{const n=find(root,'StoryCastCharacter_'+i);assert(n.getComponent(cc.Sprite).spriteFrame);if(l.speakerCharacterId&&actor.characterId!==l.speakerCharacterId)assert.equal(n.getComponent(cc.UIOpacity).opacity,135);});lines++;find(root,'StoryNextCatch').emit(cc.Node.EventType.TOUCH_END,{});}assert(find(root,'DEV1217StoryMenu'));}
component.onDestroy();assert.equal(root.children.length,0);cc.resources.load=old;assert.equal(loaded.size,2);
console.log(JSON.stringify({test:'DEV1217_LAB_SMOKE_OK',skillPairs:plan.rows.length,changedCasterProfiles:changed,dialogueScenes:DEV1217_STORY_SCENES.length,dialogueLines:lines,portraits:loaded.size,formalBindings:art.NEW_ACTOR_ART_BINDINGS.length,method:'compiled JS + Cocos stub, actual PNG sizes; no native rendering'}));
