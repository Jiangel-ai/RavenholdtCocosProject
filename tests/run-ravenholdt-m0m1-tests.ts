/** M0/M1 regression: user-approved Kai ranger, growth, provenance, formula and alternating host. */
import {
    calculateDamageV11, resolveBareGrowthRH, resolveHeroBuildRH, validateHeroGrowthRH,
    toV11CombatStatsRH, toV11UnitDefinitionRH, AlternatingTurnControllerRH,
    TacticalPlaytestControllerV11, parseBattleContentPackV11,
} from '../assets/scripts/Battle/Engine/V11';
import type { HeroGrowthPackRH, DamageRequestV11, CombatRulesV11, CombatStatsV11 } from '../assets/scripts/Battle/Engine/V11';
declare function require(name: string): any;
const fs = require('fs');
const growth = JSON.parse(fs.readFileSync('assets/resources/ravenholdt/hero-growth-v1.3.json','utf8')) as HeroGrowthPackRH;
const legacyPack = JSON.parse(fs.readFileSync('assets/resources/v11packs/playtest-tactical.json','utf8'));
let assertions = 0;
const assert = (yes: unknown, msg: string) => { if (!yes) throw Error('M0/M1 FAIL: ' + msg); assertions++; };
const equal = (a: unknown, b: unknown, msg: string) =>
    assert(JSON.stringify(a) === JSON.stringify(b), msg + ' (' + JSON.stringify(a) + ' != ' + JSON.stringify(b) + ')');
function throws(fn: () => unknown, text: string): void {
    let caught = false; try { fn(); } catch { caught = true; } assert(caught, text);
}
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

// M0: a newer explicit user decision overrides the incompatible V2.5 migration proposal.
const kai = growth.heroes.find(x => x.id === 'kai')!;
equal([kai.professionId, kai.sourceProfessionId, kai.professionMigration],
    ['ranger', 'ranger', 'stable'], 'Kai is still ranged ranger; not scout');
equal(growth.maxClassTech.ranger, [16,14,8,8], 'ranger technology cap');
equal(resolveBareGrowthRH(growth, 'kai', 6, 65), [55,67,50,54], 'Kai source bare 65');
equal(resolveBareGrowthRH(growth, 'kai', 6, 1), [17,11,8,6], 'Kai source bare 1');
equal(validateHeroGrowthRH(growth), 1536, '24 growth lines / 1536 transitions checked');
for (const [id, expected] of Object.entries({lorn:[61,59,57,49], kai:[55,67,50,54],
    veil:[52,69,49,58], elia:[57,55,53,61]})) {
    equal(resolveBareGrowthRH(growth,id,6,65),expected,'source 65-value '+id);
}
for (const [id, armor, weapon, shield, tech, expected] of [
    ['lorn',[24,0,22,11],[0,23,0,0],[0,0,22,0],[20,8,10,10],[123,90,111,70]],
    ['kai',[24,0,17,16],[0,33,0,0],null,[16,14,8,8],[113,114,75,78]],
    ['veil',[24,0,11,22],[0,33,0,0],null,[16,14,6,10],[110,116,66,90]],
    ['elia',[24,0,16,17],[0,23,0,0],[0,0,22,0],[20,8,10,10],[119,86,101,88]],
] as readonly [string,number[],number[],number[]|null,number[],number[]][]) {
    const build = {heroId:id,level:65,star:6,completedBreakthroughLevels:[10,20,30,40,50,60],
        classTechBonus:tech as [number,number,number,number], acceptProvisionalEquipment:true,
        equipment:[{id:id+'.weapon',slot:shield?'one_hand':'two_hand',stats:weapon as [number,number,number,number],approval:'confirmed'},
            ...(shield?[{id:id+'.shield',slot:'shield',stats:shield as [number,number,number,number],approval:'confirmed'}]:[]),
            {id:id+'.armor',slot:'armor',stats:armor as [number,number,number,number],approval:'provisional'}]};
    const heroBuild = resolveHeroBuildRH(growth, build as any);
    equal(heroBuild.finalStats, expected, 'provisional sample max panel '+id);
    assert(!heroBuild.hasBlockedProfessionMigration, 'Kai and others have no migration gate '+id);
    assert(heroBuild.sources.length >= 9, 'growth/tech/breakthrough/equipment sources visible '+id);
    throws(()=>resolveHeroBuildRH(growth, {...build,acceptProvisionalEquipment:false} as any),
        'unapproved armor allocation cannot silently enter release '+id);
    const unit=toV11UnitDefinitionRH(heroBuild, {moveRange:3,skillIds:[id+'.basic'],reactionIds:[],
        basicAttackSkillId:id+'.basic'});
    equal([unit.professionId,unit.stats.atk,unit.stats.matk,unit.stats.def,unit.stats.mdef],
        [heroBuild.hero.professionId,expected[1],expected[1],expected[2],expected[3]],'4D V11 adapter '+id);
}
throws(()=>resolveBareGrowthRH(growth,'kai',7,1),'invalid star rejected');
throws(()=>resolveHeroBuildRH(growth,{heroId:'kai',star:6,level:10,
    completedBreakthroughLevels:[10,20]}),'future breakthrough cannot be awarded');
throws(()=>resolveHeroBuildRH(growth,{heroId:'kai',star:6,level:65,
    classTechBonus:[17,0,0,0]}),'ranger technology exceeding cap rejected');

// M0 confirmed: two formulas live in distinct versions, and attackKind != element is supported.
const oldRules = clone(legacyPack.rules.damage) as CombatRulesV11['damage'];
const formalRules = {...oldRules,damageSequence:'ravenholdt_element_first',rounding:'floor_final',minDamage:1} as const;
const atk:CombatStatsV11 = toV11CombatStatsRH([110,116,20,20],3);
const def:CombatStatsV11 = toV11CombatStatsRH([120,5,88,88],2);
const ctx = {attacker:atk,defender:def,targetEffectiveElement:'bone' as const,critical:false};
const fireMagic:DamageRequestV11={sourceUnitId:'a',targetUnitId:'b',channel:'fire',
    attackKind:'magic',attackElement:'fire',scaling:{flat:0,stat:'atk',coefficientBp:7000},
    defense:{stat:'mdef',coefficientBp:10000},flags:{canCrit:false,applyElementRelation:true,
    ignoreDefense:false,ignoreResistance:false,ignoreShield:false}};
equal(calculateDamageV11(fireMagic,ctx,formalRules).finalBeforeShield,17,
    'formal 116 x 0.7 x 1.3 - 88 = floor(17.56) = 17');
equal(calculateDamageV11(fireMagic,ctx,oldRules).finalBeforeShield,0,
    'legacy defense-first remains 0 on same explicit damage request');
const physicalFire = {...fireMagic,channel:'physical' as const,attackKind:'physical' as const,
    defense:{stat:'def' as const,coefficientBp:10000}};
equal(calculateDamageV11(physicalFire,ctx,formalRules).finalBeforeShield,17,
    'elemental physical attack uses PDEF and fire-versus-bone relation');
const difference = {...def, def:8};
equal(calculateDamageV11(physicalFire,{...ctx,defender:difference},formalRules).finalBeforeShield,97,
    'physical attack reads PDEF 8, not MDEF 88');
equal(calculateDamageV11({...fireMagic,attackElement:null},ctx,formalRules).finalBeforeShield,1,
    'explicit no-element magic hit is non-advantaged but retains min 1');
const minimumRule={...formalRules,minDamage:1 as const};
equal(calculateDamageV11({...fireMagic,scaling:{flat:0,stat:'atk',coefficientBp:1000}},ctx,minimumRule)
    .finalBeforeShield,1,'minimum 1 is approved after final flooring');

// M1: independent deterministic alternating selector handles uneven teams, death and replay.
const units = [{unitId:'p1',teamId:'p',hp:10},{unitId:'p2',teamId:'p',hp:10},
    {unitId:'e1',teamId:'e',hp:10}];
const turn = new AlternatingTurnControllerRH('p','e','fixed_player');
equal(turn.getExpectedTeamId(),'p','first selector p');
assert(!turn.canChoose('e1',units),'enemy not selectable first');
turn.completeActor('p2',units);
equal(turn.getExpectedTeamId(),'e','enemy after one player');
turn.completeActor('e1',units);
equal(turn.getExpectedTeamId(),'p','unbalanced team receives residual action');
turn.completeActor('p1',units);
equal(turn.getExpectedTeamId(),null,'round complete');
const saved=turn.save();
equal(new AlternatingTurnControllerRH('p','e','fixed_player',1,saved).save(),saved,
    'turn state save roundtrip');
throws(()=>new AlternatingTurnControllerRH('p','e','fixed_player',1,
    {...saved,completedUnitIds:['p1','p1']}),'duplicate completed IDs rejected');
turn.beginNextRound(2,units);
equal(turn.getExpectedTeamId(),'p','fixed first side in round 2');
const alternating=new AlternatingTurnControllerRH('p','e','alternate_round');
alternating.completeActor('p1',units);alternating.completeActor('e1',units);alternating.completeActor('p2',units);
alternating.beginNextRound(2,units);
equal(alternating.getExpectedTeamId(),'e','alternate round policy changes opener');

// Actual controller: opt-in profile from content, not only a detached turn helper.
const m1pack = clone(legacyPack);
m1pack.rules.damage.damageSequence='ravenholdt_element_first';
m1pack.rules.damage.minDamage=1;
m1pack.rules.damage.rounding='floor_final';
for (const scenario of m1pack.scenarios) scenario.firstPicker = {defaultTeamId:'blue',alternateByRound:false};
m1pack.ravenholdtProfile={id:'ravenholdt-m1-provisional',approval:'development_only',
    turnMode:'alternating',firstPickerPolicy:'scenario_config',strengthEffectiveDamage:'hp_loss_only'};
for(const unit of m1pack.units) unit.stats.matk=unit.stats.atk;
// Formal RH DOT is a casterless debuff, unlike this legacy benchmark's per-caster poison.
for(const effect of m1pack.effects) if(effect.category==='debuff' && effect.tags.includes('dot'))
    effect.stacking.scope='global';
const classify=(node:any):void=>{
    if (!node||typeof node!=='object') return;
    if (Array.isArray(node)){ node.forEach(classify); return; }
    if (node.kind==='damage'&&node.damage) {
        node.damage.attackKind=node.damage.channel==='physical'?'physical':'magic';
        node.damage.attackElement=node.damage.channel==='physical'?null:node.damage.channel;
    }
    Object.values(node).forEach(classify);
};
[classify(m1pack.skills),classify(m1pack.reactions),classify(m1pack.effects),classify(m1pack.terrains)];
parseBattleContentPackV11(m1pack);
const badPack=clone(m1pack);
delete badPack.skills[0].steps.find((step:any)=>step.kind==='damage')?.damage.attackKind;
throws(()=>parseBattleContentPackV11(badPack), 'formal pack rejects untyped attack kind');
const badStats=clone(m1pack);
badStats.units[0].stats.matk=99;
throws(()=>parseBattleContentPackV11(badStats), 'formal pack rejects independent magic attack');
throws(()=>new TacticalPlaytestControllerV11(m1pack,'scenario.v11-lab','blue',undefined,{turnMode:'legacy'}),
    'profile turn mode cannot be silently overridden');
const host=new TacticalPlaytestControllerV11(m1pack,'scenario.v11-lab');
equal(host.getTurnMode(),'alternating','content profile enables alternating controller');
host.startBattle();
equal(host.getExpectedPickerTeamId(),'blue','blue chooses first');
assert(host.canControl('guardian.1'), 'guardian is entitled to start');
assert(!host.canControl('marauder.1'), 'red cannot act through player UI');
assert(host.endHero('guardian.1'),'player waits to end activation');
equal(host.getExpectedPickerTeamId(),'blue','red AI got exactly one action then player picks');
assert(host.canControl('mage.1'), 'blue remaining mage now entitled to act');
assert(!host.canControl('guardian.1'), 'completed hero cannot act twice');
const snap=host.save();
equal(TacticalPlaytestControllerV11.restore(m1pack,snap).save(),snap,'alternating full battle save/restore');
assert(host.endHero('mage.1'),'second player hero waits');
assert(host.getOutcome()!==null || host.battle!.getRound()===2,'second red action and round advances');
// Real preview/commit through authoritative scheduler must agree under the new profile.
const combatHost=new TacticalPlaytestControllerV11(m1pack,'scenario.v11-lab');
combatHost.startBattle();
const beforeCommit = combatHost.battle!.getUnit('marauder.1').hp;
const castDraft = combatHost.plan('mage.1','cast',{skillId:'firebolt',
    target:{kind:'unit',unitId:'marauder.1'}});
assert(castDraft.valid && !!castDraft.forecast, 'formal attack produces an authoritative forecast');
assert(combatHost.commit(castDraft), 'formal attack executes through authoritative scheduler');
const predicted = castDraft.forecast!.hp.find(x=>x.unitId==='marauder.1');
assert(!!predicted && predicted.before === beforeCommit, 'preview covers the correct target');
equal(combatHost.battle!.getUnit('marauder.1').hp,predicted!.after,
    'formal hit preview equals committed authoritative HP');
// The shipped M1 development-only battle content (four story SRs + test enemies) must load.
const rhDevPack=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m1-development-battle.json','utf8'));
parseBattleContentPackV11(rhDevPack);
const rangerUnit=rhDevPack.units.find((x:any)=>x.id==='rh.kai');
assert(rangerUnit?.professionId==='ranger', 'shipped M1 Kai unit is a ranger');
assert(rhDevPack.skills.find((x:any)=>x.id==='rh.basic.kai')?.targeting.maxRange===3,
    'shipped M1 Kai basic shot is ranged 3');
const devHost=new TacticalPlaytestControllerV11(rhDevPack,'scenario.v11-lab');
devHost.startBattle();
equal([devHost.getTurnMode(),devHost.getExpectedPickerTeamId()],['alternating','blue'],
    'M1 development battle profile starts under alternating rules');
// Old unprofiled pack is still whole-team V11 mode.
const oldHost=new TacticalPlaytestControllerV11(legacyPack,'scenario.v11-lab');
equal(oldHost.getTurnMode(),'legacy','old content remains legacy');

console.log('RAVENHOLDT_M0_M1_TESTS_OK '+assertions);
