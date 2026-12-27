// Run after: tsc -p tests/tsconfig.view-run.json
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const root=path.join(__dirname,'.build-view-run/assets/scripts/Battle/Engine/V11');
const {TacticalPlaytestControllerV11:H}=require(path.join(root,'TacticalPlaytestController'));
const {AlternatingTurnControllerRH:T}=require(path.join(root,'AlternatingTurnController'));
const {parseBattleContentPackV11:parse}=require(path.join(root,'ContentValidator'));
const pack=require('../assets/resources/v11packs/story-battles.json');
let checks=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);checks++;};
const ok=(x,m)=>{assert.ok(x,m);checks++;};
const sid='story.0-2';
const selected=p=>p.scenarios.find(s=>s.id===sid);
const blue=['story.0-2.lorn','story.0-2.elia'];
const cnt=h=>h.battle.getUnits().filter(u=>u.teamId==='red').reduce((n,u)=>n+u.activationEnds,0);
function restore(p,h){const save=h.save();const next=H.restore(p,save);eq(next.save(),save,'save round trip');return next;}
function drain(h){let n=0;while(h.peekStoryPresentation()){ok(n++<20,'modal loop');h.acknowledgeStoryPresentation(h.peekStoryPresentation().id);}return n;}
// Actual story pack, isolated changes to test objective and remove damage/movement in AI.
function fixture(mode,first){const p=structuredClone(pack),s=selected(p);s.turnMode=mode;s.firstPicker.defaultTeamId=first;
 const r=s.storyRules;r.events=[{id:'start',when:{kind:'battleStart'},presentationId:'test-start',mode:'modal'},{id:'r2',when:{kind:'roundAtLeast',round:2},presentationId:'test-r2',mode:'modal'}];
 r.victory=[{kind:'surviveRounds',round:2}];r.defeat=[];r.maxRounds=4;
 r.enemyAI=Object.fromEntries(s.units.filter(u=>u.teamId==='red').map(u=>[u.instanceId,{kind:'guard',alertRange:1,chaseRange:0}]));
 return p;}
for(const mode of ['faction','alternating'])for(const first of ['blue','red']){
 const p=fixture(mode,first);parse(p);let h=new H(p,sid);eq(h.getTurnMode(),mode);h=restore(p,h);h.startBattle();eq(cnt(h),0,'start modal before actions');ok(!h.canControl(blue[0]));h=restore(p,h);eq(drain(h),1);const enemies=h.battle.getUnits().filter(u=>u.teamId==='red').length;const opening=first==='red'?(mode==='faction'?enemies:1):0;eq(cnt(h),opening,'opening enemy count');
 ok(h.canControl(blue[1]));ok(h.endHero(blue[1]));eq(cnt(h),opening+(mode==='alternating'?1:0),'enemy count after one player actor');ok(!h.canControl(blue[1]));ok(h.canControl(blue[0]));h=restore(p,h);ok(h.endHero(blue[0]));eq(h.battle.getRound(),2);eq(cnt(h),enemies,'every enemy exactly once');ok(!h.canControl(blue[0]),'round modal blocks input');h=restore(p,h);eq(drain(h),1);eq(cnt(h),enemies+opening);ok(h.endHero(blue[0]));ok(h.endHero(blue[1]));eq(h.getOutcome(),'victory');eq(h.battle.getRound(),3);eq(cnt(h),enemies*2);h=restore(p,h);
}
// Pure scheduler: unequal forces, defeated units, reinforcements and round reset.
for(const mode of ['faction','alternating']){
 const t=new T('blue','red','fixed_player',1,undefined,undefined,mode==='faction');
 const live=[{unitId:'b1',teamId:'blue',hp:1},{unitId:'b2',teamId:'blue',hp:1},{unitId:'b3',teamId:'blue',hp:1},{unitId:'r1',teamId:'red',hp:1},{unitId:'r2',teamId:'red',hp:1}];
 t.completeActor('b1',live);eq(t.getExpectedTeamId(),mode==='faction'?'blue':'red');live[4].hp=0; // dead before its activation
 if(mode==='alternating')t.completeActor('r1',live);
 t.completeActor('b2',live);eq(t.getExpectedTeamId(),'blue');live.push({unitId:'r3',teamId:'red',hp:1});t.completeActor('b3',live);eq(t.getExpectedTeamId(),'red');
 if(mode==='faction')t.completeActor('r1',live);t.completeActor('r3',live);eq(t.getExpectedTeamId(),null);t.beginNextRound(2,live);eq(t.getExpectedTeamId(),'blue');ok(t.canChoose('b1',live));ok(!t.readyUnits('red',live).includes('r2'));
}
// Real story NPC and dormant reinforcement: spawn at round two, no activation before spawn.
for(const mode of ['faction','alternating']){
 const p=structuredClone(pack),s=p.scenarios.find(s=>s.id==='story.0-1'),r=s.storyRules;
 s.turnMode=mode;s.firstPicker.defaultTeamId='blue';r.events=[{id:'reinforce',when:{kind:'roundAtLeast',round:2},actions:[{kind:'spawn',unitId:'bandit.reinforcement.1',spawnId:'spawn.north.01',policy:'cancel',maxWaitRounds:0}]}];
 r.victory=[{kind:'surviveRounds',round:2}];r.defeat=[];r.enemyAI=Object.fromEntries(s.units.filter(u=>u.teamId==='red').map(u=>[u.instanceId,{kind:'guard',alertRange:1,chaseRange:0}]));
 let h=new H(p,s.id);h.startBattle();ok(!h.canControl('story.0-1.driver'));eq(h.getUnit('bandit.reinforcement.1').storyPresence,'dormant');
 for(const id of ['story.0-1.lorn','story.0-1.elia'])ok(h.endHero(id));
 eq(h.battle.getRound(),2);eq(h.getUnit('bandit.reinforcement.1').activationEnds,0);ok(h.getUnit('bandit.reinforcement.1').hp>0);eq(h.getUnit('story.0-1.driver').activationEnds,0);h=restore(p,h);
 for(const id of ['story.0-1.lorn','story.0-1.elia'])ok(h.endHero(id));
 eq(h.getOutcome(),'victory');eq(h.getUnit('bandit.reinforcement.1').activationEnds,1);eq(h.getUnit('story.0-1.driver').activationEnds,0);restore(p,h);
}
const invalid=fixture('speed','blue');assert.throws(()=>parse(invalid));checks++;
const old=new H(pack,sid);eq(old.getTurnMode(),pack.ravenholdtProfile.turnMode);old.startBattle();drain(old);ok(old.canControl(blue[0]));
console.log('STORY_TURN_MODES_OK',checks);
