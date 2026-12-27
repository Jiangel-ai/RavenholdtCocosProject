'use strict';
// Internal runner: only server-written roster records / pinned packs, never raw HTTP body.
const fs=require('fs'),path=require('path'),root=path.resolve(__dirname,'../../..');
const build=path.join(root,'tests/.build/assets/scripts');
const {TacticalPlaytestControllerV11:Controller}=require(path.join(build,'Battle/Engine/V11/TacticalPlaytestController.js'));
const {assembleBattleBuildsRH}=require(path.join(build,'Battle/Engine/V11/HeroBattleAssemblerRH.js'));
const {parseBattleContentPackV11}=require(path.join(build,'Battle/Engine/V11/ContentValidator.js'));
const {equipmentTemplateRH,equipmentAllowsHeroRH,equipmentConflictsRH,equipmentGrowthLineRH}=require(path.join(build,'HeroState/EquipmentCatalogRH.js'));
function need(ok){if(!ok)throw Error('invalid');}
function assemble(input){
  const pack=JSON.parse(fs.readFileSync(input.contentPath,'utf8'));
  const growth=JSON.parse(fs.readFileSync(input.growthPath,'utf8'));
  const scenario=pack.scenarios.find(s=>s.id===input.scenarioId);
  need(scenario && input.roster.length>=2 && input.roster.length<=scenario.deployment.maxUnits);
  const occupied=new Set(),ids=new Set();
  const entries=input.roster.map(r=>{
    need(!ids.has(r.instanceId));ids.add(r.instanceId);
    const tile=r.position,k=`${tile.x},${tile.y}`;
    need(!occupied.has(k)&&scenario.deployment.allowedTiles.some(p=>p.x===tile.x&&p.y===tile.y));occupied.add(k);
    need(!scenario.units.some(u=>u.teamId!=='blue'&&u.position.x===tile.x&&u.position.y===tile.y));
    const heroId=r.templateId.slice(3),templates=[];
    const lines=r.equipment.map(e=>{
      const t=equipmentTemplateRH(e.templateId);
      need(e.equippedHeroId===r.instanceId&&equipmentAllowsHeroRH(t,heroId)&&!templates.some(x=>equipmentConflictsRH(x,t)));
      // Unapproved armor/accessory numerical stats remain unavailable online.
      need(t.approvedStats);templates.push(t);return equipmentGrowthLineRH(e);
    });
    // Old resolved-only data cannot silently replace or override catalog instances.
    if(r.legacyEquipment.length)need(JSON.stringify(r.legacyEquipment.map(x=>[x.id,x.slot,x.stats,x.approval]).sort())===JSON.stringify(lines.map(x=>[x.id,x.slot,x.stats,x.approval]).sort()));
    return {instanceId:r.instanceId,build:{heroId,level:r.level,star:r.star,classTechBonus:r.classTechBonus,completedBreakthroughLevels:r.breakthroughs,equipment:lines},equippedSkillIds:r.equippedSkillIds,skillSlotCapacity:r.skillSlots,expeditionInjury:r.injury};
  });
  scenario.units=[...input.roster.map(r=>({instanceId:r.instanceId,templateId:r.templateId,teamId:'blue',position:r.position})),...scenario.units.filter(u=>u.teamId!=='blue')];
  // Keep only the chosen account actors, not the old authored blue roster.
  const assembled=assembleBattleBuildsRH(pack,growth,scenario.id,entries);
  return {pack:assembled.pack,sources:assembled.sourcesByInstance};
}
function run(input){
  need(input && Array.isArray(input.commands)&&input.commands.length<=256);
  const prepared=input.roster?assemble(input):{pack:input.pinnedPack};
  const pack=parseBattleContentPackV11(prepared.pack),host=new Controller(pack,input.scenarioId,'blue');host.startBattle();
  for(const c of input.commands){
    need(!host.getOutcome());
    if(c.type==='endHero')need(host.endHero(c.unitId));
    else if(c.type==='act'){const p=host.plan(c.unitId,c.kind,c.options||{});need(p.valid&&host.commit(p));}
    else throw Error('unsupported training command');
  }
  return {phase:host.getPhase(),outcome:host.getOutcome(),round:host.battle.getRound(),state:host.save(),...(input.roster?{pack:prepared.pack,sources:prepared.sources}:{})};
}
let raw='';process.stdin.setEncoding('utf8');process.stdin.on('data',x=>{raw+=x;if(raw.length>400000)process.exit(2);});process.stdin.on('end',()=>{try{process.stdout.write(JSON.stringify({ok:true,...run(JSON.parse(raw))}));}catch(e){process.stdout.write(JSON.stringify({ok:false}));process.exitCode=2;}});
