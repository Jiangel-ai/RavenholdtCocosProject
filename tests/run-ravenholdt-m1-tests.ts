/** M0/M1 integration: deterministic four-stat growth, per-source snapshots,
 * damage-profile opt-in, alternating actor ownership and save/restore. */
import { AlternatingTurnControllerRH, TacticalPlaytestControllerV11,
    calculateDamageV11, resolveBareGrowthRH, resolveHeroBuildRH, toV11UnitDefinitionRH,
    toV11CombatStatsRH, validateHeroGrowthRH, parseBattleContentPackV11 } from '../assets/scripts/Battle/Engine/V11';
import type { HeroGrowthPackRH } from '../assets/scripts/Battle/Engine/V11/HeroGrowthResolver';
import type { BattleContentPackV11, DamageRequestV11 } from '../assets/scripts/Battle/Engine/V11/Contracts';
declare function require(id: string): any;
const fs = require('fs');
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const growth: HeroGrowthPackRH = JSON.parse(fs.readFileSync('assets/resources/ravenholdt/hero-growth-v1.3.json', 'utf8'));
const legacy: BattleContentPackV11 = JSON.parse(fs.readFileSync('assets/resources/v11packs/playtest-tactical.json', 'utf8'));
const formal: BattleContentPackV11 = JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m1-development-battle.json', 'utf8'));
let count = 0;
const assert = (ok: unknown, label: string): void => { if (!ok) throw Error('RH_M1_FAIL ' + label); count++; };
const eq = (actual: unknown, expected: unknown, label: string): void => assert(JSON.stringify(actual) === JSON.stringify(expected),
    label + ': expected=' + JSON.stringify(expected) + ', actual=' + JSON.stringify(actual));
const fail = (fn: () => unknown, label: string): void => {
    let threw = false; try { fn(); } catch { threw = true; } assert(threw, label);
};
function testGrowth(): void {
    eq(validateHeroGrowthRH(growth), 1536, '4 heroes * 6 stars * 64 transitions');
    for (const [hero, expected] of [['lorn',[61,59,57,49]], ['kai',[55,67,50,54]],
        ['veil',[52,69,49,58]],['elia',[57,55,53,61]]] as const) {
        eq(resolveBareGrowthRH(growth, hero, 6, 65), expected, hero + ' published level65 bare panel');
        eq(resolveBareGrowthRH(growth, hero, 6, 33), expected.map((x, i) =>
            (x + growth.heroes.find(h => h.id === hero)!.stars['6'].initial[i]) / 2), 'level33 midpoint mask ' + hero);
    }
    const lorn = resolveHeroBuildRH(growth, { heroId:'lorn',star:6,level:65,
        completedBreakthroughLevels:[10,20,30,40,50,60], classTechBonus:[20,8,10,10],
        equipment:[
            { id:'approved:onehand18', slot:'one_hand', stats:[0,23,0,0],approval:'confirmed' },
            { id:'approved:shield18', slot:'shield', stats:[0,0,22,0],approval:'confirmed' },
            { id:'example:armor',slot:'armor',stats:[24,0,22,11],approval:'provisional' },
        ],acceptProvisionalEquipment:true });
    eq(lorn.bareStats,[61,59,57,49],'loadout keeps unchanged naked growth');
    eq(lorn.finalStats,[123,90,111,70],'Lorn published provisional example max-geared panel');
    eq(lorn.sources.length,11,'every source visible in snapshot');
    eq(lorn.sources.filter(x=>x.category==='breakthrough').length,6,'breakthrough source provenance');
    eq(resolveHeroBuildRH(growth,{ heroId:'lorn',star:6,level:65 }).finalStats,
        [61,59,57,49], 'no equipment technology or milestone automatically granted');
    fail(()=> resolveHeroBuildRH(growth,{heroId:'lorn',star:6,level:65,
        equipment:[{id:'unapproved',slot:'armor',stats:[24,0,22,11],approval:'provisional'}]}), 'unapproved armor is blocked');
    fail(()=> resolveHeroBuildRH(growth,{heroId:'lorn',star:6,level:20,
        completedBreakthroughLevels:[30]}), 'future breakthrough is blocked');
    fail(()=> resolveHeroBuildRH(growth,{heroId:'lorn',star:6,level:65,
        classTechBonus:[21,8,10,10]}), 'over-cap technology is blocked');
    const kai = resolveHeroBuildRH(growth, {heroId:'kai',star:6,level:65});
    assert(!kai.hasBlockedProfessionMigration, 'Kai ranger no longer requires migration');
    eq(kai.hero.professionId,'ranger', 'Kai is a ranged ranger under latest user decision');
    eq(resolveHeroBuildRH(growth,{heroId:'kai',star:6,level:65,classTechBonus:[16,14,8,8]}).finalStats,
        [71,81,58,62], 'approved ranger technology can be assigned to Kai');
    eq(toV11UnitDefinitionRH(kai,{ moveRange:3, skillIds:['basic'], basicAttackSkillId:'basic',reactionIds:[]}).professionId,
        'ranger', 'Kai ranger unit can be exported without scout migration');
    const stats = toV11CombatStatsRH([52,69,49,58],3);
    eq([stats.atk,stats.matk,stats.def,stats.mdef], [69,69,49,58], 'unified ATK compatibility alias');
}
function request(overrides: Partial<DamageRequestV11> = {}): DamageRequestV11 {
    return { sourceUnitId:'attacker', targetUnitId:'target', channel:'fire',
        scaling:{flat:0,stat:'atk',coefficientBp:7000},
        defense:{stat:'mdef',coefficientBp:10000},
        flags:{canCrit:false,applyElementRelation:true,ignoreDefense:false,ignoreResistance:true,ignoreShield:false},
        ...overrides };
}
function testDamage(): void {
    const attacker = toV11CombatStatsRH([110,116,66,90],3);
    const defender = toV11CombatStatsRH([100,50,30,88],3);
    const context = {attacker,defender,targetEffectiveElement:'bone' as const,critical:false};
    const old = calculateDamageV11(request(), context, legacy.rules.damage);
    eq(old.finalBeforeShield,0,'legacy defense-first remains zero for test case');
    const rules = { ...legacy.rules.damage,damageSequence:'ravenholdt_element_first' as const,rounding:'floor_final' as const,minDamage:1 as const };
    const now = calculateDamageV11(request({attackKind:'magic', attackElement:'fire'}),context,rules);
    eq(now.finalBeforeShield,17,'116 * .7 * 1.3 - 88 = 17.56 floored only at combined scale');
    eq(now.afterElement,105,'combined 116*.7*1.3=105.56 before subtracting defense');
    eq(now.afterDefense,17,'correct full 88 MDEF');
    const physical = calculateDamageV11(request({channel:'physical',attackKind:'physical',attackElement:'fire',
        defense:{stat:'def',coefficientBp:10000}}),context,rules);
    eq(physical.elementMultiplierBp,13000,'element-attuned physical hit can be fire vs bone');
    eq(physical.afterDefense,75,'fire-attuned physical hit uses PDEF 30 not MDEF 88');
    const neutral = calculateDamageV11(request({channel:'physical',attackKind:'physical',attackElement:null,
        defense:{stat:'def',coefficientBp:10000}}),context,rules);
    eq(neutral.elementMultiplierBp,10000,'explicit non-element physical attack neutral');
    const inverse = calculateDamageV11(request({attackKind:'magic',attackElement:'bone'}),
        {...context, targetEffectiveElement:'fire'},rules);
    eq(inverse.elementMultiplierBp,8000,'inverse counter relation is .8');
    const originalChannel = calculateDamageV11(request({channel:'physical'}),context,legacy.rules.damage);
    eq(originalChannel.elementMultiplierBp,10000,'physical legacy never gets element multiplier');
}
function testPicker(): void {
    const units = [ {unitId:'a1',teamId:'a',hp:10},{unitId:'a2',teamId:'a',hp:10},
        {unitId:'b1',teamId:'b',hp:10},{unitId:'b2',teamId:'b',hp:10} ];
    const selector = new AlternatingTurnControllerRH('a','b','alternate_round');
    assert(selector.canChoose('a2',units), 'arbitrary live player actor can be picked');
    assert(!selector.canChoose('b1',units), 'enemy cannot pick during player entitlement');
    eq(selector.completeActor('a2',units),'b','first player -> enemy');
    eq(selector.completeActor('b1',units),'a','first enemy -> player');
    eq(selector.completeActor('a1',units),'b','second player -> remaining enemy');
    eq(selector.completeActor('b2',units),null,'both sides spent round');
    const saved = selector.save();
    const restored = new AlternatingTurnControllerRH('a','b','alternate_round',1,saved);
    eq(restored.save(),saved,'picker save/restore exact');
    restored.beginNextRound(2,units);
    eq(restored.getExpectedTeamId(),'b','alternate round first pick switches to enemy');
    const death = units.map(u => u.unitId === 'b1' ? {...u,hp:0} : u);
    eq(restored.readyUnits('b',death),['b2'],'dead enemy skipped');
    eq(restored.completeActor('b2',death),'a','no enemy left: player selection continues');
    eq(restored.completeActor('a1',death),'a','remaining player gets next selection');
    eq(restored.completeActor('a2',death),null,'round ends after last surviving actor');
    fail(()=>restored.completeActor('a2',death),'actor cannot consume twice');
}
function testTactical(): void {
    parseBattleContentPackV11(formal);
    const broken = clone(formal) as any;
    broken.rules.damage.damageSequence = 'legacy_defense_first';
    fail(()=>parseBattleContentPackV11(broken),'formal profile cannot accidentally use old damage sequence');
    const bad = clone(formal) as any;
    bad.units[0].stats.matk += 1;
    fail(()=>parseBattleContentPackV11(bad),'formal pack cannot invent a magic attack attribute');
    const host = new TacticalPlaytestControllerV11(formal,'scenario.v11-lab');
    eq(host.getTurnMode(),'alternating','new pack activates alternation without UI override');
    host.startBattle();
    eq(host.getExpectedPickerTeamId(),'blue','this developer-only stage explicitly configures blue as first picker');
    eq(host.getStatus('rh.marauder.1'),'ready','enemy also has actor state');
    assert(host.endHero('rh.veil.1'), 'first player can pass freely');
    // Real 1-level SRs have low HP; the enemy may KO the other blue hero on its
    // first activation. In that case the remaining enemy legally finishes round 1.
    const afterRound = host.battle!.getRound();
    assert(afterRound === 1 || afterRound === 2, 'AI advanced at most one whole round');
    if (afterRound === 1) {
        eq(host.getStatus('rh.veil.1'),'standby','first player marked spent before full round ends');
        eq(host.getStatus('rh.marauder.1'),'standby','first enemy acted');
        eq(host.getStatus('rh.occultist.1'),'ready','second enemy has not acted');
        eq(host.getExpectedPickerTeamId(),'blue','selection returns to surviving blue actor');
    } else {
        eq(host.getStatus('rh.lorn.1'),'standby','defeated remaining blue cannot take a turn');
        eq(host.getStatus('rh.veil.1'),'ready','round 2 refreshes living blue actor');
        eq(host.getExpectedPickerTeamId(),'blue','round 2 starts blue under this scenario configuration');
    }
    const snap = host.save();
    eq(snap.version,3,'alternating save bumps tactical schema');
    eq(TacticalPlaytestControllerV11.restore(formal,snap).save(),snap,'M1 tactical snapshot restore parity');
    if (afterRound === 1 && !host.getOutcome()) {
        assert(host.canControl('rh.lorn.1'),'remaining living blue hero can be chosen');
        assert(host.endHero('rh.lorn.1'),'second hero completes activation');
        assert(host.getOutcome() !== null || host.battle!.getRound() === 2,
            'remaining enemy finishes and round advances');
    }
    eq(parseBattleContentPackV11(legacy).rules.damage.damageSequence,undefined,
        'legacy authored pack remains unmodified');
    const legacyHost = new TacticalPlaytestControllerV11(legacy,'scenario.v11-lab');
    eq(legacyHost.getTurnMode(),'legacy','legacy host keeps whole-enemy-phase behavior');
}

testGrowth();testDamage();testPicker();testTactical();
console.log('RAVENHOLDT_M0_M1_OK ' + count);
