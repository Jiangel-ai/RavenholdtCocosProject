const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),Module=require('node:module');
assert(fs.existsSync('DEV1219_REVIEW_ONLY.txt'));
const base=path.join(__dirname,'.build-dev1217'),stub=path.join(base,'tests/cc-runtime-stub.js'),original=Module._load;
Module._load=function(n,...a){return original.call(this,n==='cc'?stub:n,...a)};
const load=p=>require(path.join(base,'assets/scripts',p));
const {parseBattleContentPackV11}=load('Battle/Engine/V11/ContentValidator.js'),{TacticalPlaytestControllerV11}=load('Battle/Engine/V11/TacticalPlaytestController.js'),art=load('BattleView/presentation/GothicBattleArt.js');
const {resolveDev1217Motion,DEV1217_STORY_SCENES}=load('BattleView/presentation/Dev1217LabData.js');
const {SkillPresentationRegistry}=load('BattleView/presentation/SkillPresentationRegistry.js');
const p=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/dev1216-review/battle_pack.json'));
const r=JSON.parse(fs.readFileSync('tools/battle-assets/candidates/DEV1219-roster/roster.json'));
const src=JSON.parse(fs.readFileSync('assets/resources/v11packs/story-dev113-approved.json'));
for(const k of ['rules','skills','effects','reactions','sourceEffects','equipment','terrains','ravenholdtProfile','professionSkillGrants'])assert.deepEqual(p[k],src[k],k);
const pack=parseBattleContentPackV11(p);assert.equal(pack.units.length,26);assert.equal(pack.scenarios.length,7);assert.equal(art.NEW_ACTOR_ART_BINDINGS.length,0);
let instances=0,pairs=0;const unique=new Set(),reg=new SkillPresentationRegistry();
for(const s of pack.scenarios){const host=new TacticalPlaytestControllerV11(p,s.id,'blue');host.startBattle();assert.equal(host.getPhase(),'player');for(const row of s.units){const u=host.getUnit(row.instanceId);assert(u&&u.hp>0);const b=art.registeredActorArt(u.templateId);assert(b);assert.equal(b.actorId,row.templateId.slice('rh.actor.'.length));assert.equal(b.visualApproved,undefined);unique.add(b.actorId);instances++;}}
for(const row of r.actors){if(!row.proposedTemplateId)continue;assert.equal(art.registeredActorArt(row.previousReviewTemplateId),null);for(const [skill,motion] of Object.entries(row.skillMotions)){const p=reg.resolve(skill);assert.equal(resolveDev1217Motion(p,row.proposedTemplateId+'__loadout__test',skill).casterMotion,motion);assert.equal(resolveDev1217Motion(p,'rh.lorn',skill),p);pairs++;}}
assert.equal(unique.size,26);assert.equal(instances,28);assert.equal(pairs,78);assert.equal(DEV1217_STORY_SCENES.length,3);assert.equal(art.registeredActorArt('rh.actor.serin'),null);assert.equal(art.registeredActorArt('rh.actor.severin'),null);
console.log(JSON.stringify({scenarios:7,unique:unique.size,instances,pairs,storyScenes:3,formalBindings:0}));
