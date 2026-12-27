'use strict';
// A02 candidate. Only a trusted server selects the archive, pack and scenario.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../../..');
const build=path.join(root,'tests/.build/assets/scripts/Battle/Engine/V11');
const {TacticalPlaytestControllerV11:H}=require(path.join(build,'TacticalPlaytestController.js'));
const {parseBattleContentPackV11:parse}=require(path.join(build,'ContentValidator.js'));
function need(ok){if(!ok)throw Error('invalid intent');}
function endFaction(h){
  need(h.getTurnMode()==='faction' && h.getPhase()==='player' && h.getExpectedPickerTeamId()==='blue' && !h.getOutcome());
  const round=h.battle.getRound();let n=0;
  // Never start the next round or acknowledge a story modal on the player's behalf.
  while(!h.getOutcome() && h.battle.getRound()===round && h.getExpectedPickerTeamId()==='blue'){
    const id=h.getActiveHeroId() || h.battle.getUnits().map(u=>u.unitId).sort().find(id=>h.canControl(id));
    if(!id || !h.canControl(id))break;
    need(++n<=256 && h.endHero(id));
  }
  need(n>0);
}
function replay(input){
  need(input && Array.isArray(input.commands)&&input.commands.length<=256 && typeof input.contentPath==='string' && typeof input.scenarioId==='string');
  const pack=parse(JSON.parse(fs.readFileSync(input.contentPath,'utf8')));
  const h=new H(pack,input.scenarioId,'blue');h.startBattle();
  for(const c of input.commands){
    need(c && typeof c==='object' && !Array.isArray(c) && !h.getOutcome());
    if(c.type==='ackStory'){
      need(typeof c.presentationId==='string' && h.peekStoryPresentation()?.id===c.presentationId);
      h.acknowledgeStoryPresentation(c.presentationId);
    }else if(c.type==='endHero'){
      need(typeof c.unitId==='string' && h.endHero(c.unitId));
    }else if(c.type==='endFaction'){
      need(Object.keys(c).length===1);endFaction(h);
    }else if(c.type==='act'){
      need(typeof c.unitId==='string' && ['move','cast','wait','continue','interact'].includes(c.kind));
      const p=h.plan(c.unitId,c.kind,c.options||{});need(p.valid&&h.commit(p));
    }else throw Error('unsupported intent');
  }
  return {phase:h.getPhase(),outcome:h.getOutcome(),round:h.battle.getRound(),state:h.save(),turnMode:h.getTurnMode(),expectedTeam:h.getExpectedPickerTeamId(),pendingStory:h.peekStoryPresentation()?.id??null,controllable:h.battle.getUnits().map(u=>u.unitId).filter(id=>h.canControl(id)).sort()};
}
let input='';process.stdin.setEncoding('utf8');process.stdin.on('data',c=>{input+=c;if(input.length>400000)process.exit(2);});
process.stdin.on('end',()=>{try{process.stdout.write(JSON.stringify({ok:true,...replay(JSON.parse(input))}));}catch(_){process.stdout.write(JSON.stringify({ok:false}));process.exitCode=2;}});
