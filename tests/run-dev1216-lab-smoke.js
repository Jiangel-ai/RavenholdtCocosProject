/** Development-only startup checks. Run in staged DEV1216 lab, not release tree. */
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict'), Module=require('node:module');
assert(fs.existsSync('DEV1216_REVIEW_ONLY.txt'),'staged lab only');
const build=path.join(__dirname,'.build-dev1216'), stub=path.join(build,'tests/cc-runtime-stub.js'), original=Module._load;
Module._load=function(n,...a){return original.call(this,n==='cc'?stub:n,...a)};
const load=p=>require(path.join(build,'assets/scripts',p));
const {parseBattleContentPackV11}=load('Battle/Engine/V11/ContentValidator.js'),{TacticalPlaytestControllerV11}=load('Battle/Engine/V11/TacticalPlaytestController.js'),art=load('BattleView/presentation/GothicBattleArt.js');
const p=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/dev1216-review/battle_pack.json','utf8'));
const src=JSON.parse(fs.readFileSync('assets/resources/v11packs/story-dev113-approved.json','utf8'));
const plan=JSON.parse(fs.readFileSync('tools/battle-assets/candidates/DEV1216-lab/role_plan.json','utf8'));
assert.equal(p.contentVersion,'dev1216-review-only'); assert.equal(plan.releaseAllowed,false);
for(const key of ['rules','skills','effects','reactions','sourceEffects','equipment','terrains','ravenholdtProfile','professionSkillGrants'])assert.deepEqual(p[key],src[key],key);
const pack=parseBattleContentPackV11(p); assert.equal(pack.units.length,26);assert.equal(pack.scenarios.length,7);assert.equal(art.NEW_ACTOR_ART_BINDINGS.length,0);
let instances=0;const unique=new Set();
for(const scenario of pack.scenarios){
 const host=new TacticalPlaytestControllerV11(p,scenario.id,'blue');host.startBattle();assert.equal(host.getPhase(),'player');
 assert.equal(scenario.units.length,4);assert.equal(scenario.units.filter(r=>r.teamId==='blue').length,2);
 for(const row of scenario.units){const u=host.getUnit(row.instanceId);assert(u&&u.hp>0);assert.equal(u.templateId.split('__loadout__')[0],row.templateId);
  const b=art.registeredActorArt(u.templateId);assert(b);assert.equal(b.actorId,row.templateId.slice('review.dev1216.'.length));assert.equal(b.initialFacing,row.teamId==='blue'?1:-1);assert.equal(b.visualApproved,undefined);assert.equal(b.deathGroundingApproved,undefined);
  unique.add(b.actorId);instances++;
 }
}
assert.equal(unique.size,26);assert.equal(instances,28);assert.equal(art.registeredActorArt('review.dev1216.serin'),null);assert.equal(art.registeredActorArt('review.dev1216.severin'),null);assert.equal(art.registeredActorArt('rh.lorn'),null);assert.equal(art.unitActorArtId('rh.lorn'),'lorn');assert.equal(art.registeredActorArt('review.dev1216.unknown'),null);
console.log(JSON.stringify({test:'DEV1216_LAB_STARTUP_OK',scenarios:7,uniqueActors:unique.size,instances,formalBindings:art.NEW_ACTOR_ART_BINDINGS.length,method:'V11 parse and startup + staged art lookup; no native rendering'}));
