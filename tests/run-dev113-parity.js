'use strict';
const assert=require('node:assert/strict'),fs=require('fs');
const {TacticalPlaytestControllerV11:H}=require('./.build/assets/scripts/Battle/Engine/V11/TacticalPlaytestController');
const payload=JSON.parse(fs.readFileSync(0,'utf8')),pack=JSON.parse(fs.readFileSync(payload.contentPath,'utf8'));
let n=0;
for(const c of payload.cases){const h=new H(pack,c.scenarioId,'blue');h.startBattle();
 const check=(state)=>{assert.deepEqual(h.save(),state.state);assert.equal(h.getOutcome(),state.outcome);const restored=H.restore(pack,state.state);assert.deepEqual(restored.save(),state.state);n++;};check(c.states[0]);
 for(const [i,cmd] of c.commands.entries()){
  if(cmd.type==='ackStory')h.acknowledgeStoryPresentation(cmd.presentationId);else if(cmd.type==='endHero')assert.ok(h.endHero(cmd.unitId));else {const plan=h.plan(cmd.unitId,cmd.kind,cmd.options);assert.ok(plan.valid);assert.ok(h.commit(plan));}
  check(c.states[i+1]);
 }
 const old=require('../assets/resources/v11packs/story-dev101-candidate.json');assert.throws(()=>H.restore(old,h.save()));
}
console.log(`DEV113_PARITY_PASS ${n} server snapshots, replay and restore`);
