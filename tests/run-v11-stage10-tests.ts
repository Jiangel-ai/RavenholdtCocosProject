import { AuthoritativeBattleV11, ActionSchedulerV11, MovementSchedulerV11,
    TacticalPlaytestControllerV11, areaTilesV11, parseBattleContentPackV11 } from '../assets/scripts/Battle/Engine/V11';
import { areaImpactTilesV11, hpDifferenceV11, terrainDetailV11 } from '../assets/scripts/BattleView/TacticalAreaPresentationV11';
import type { BattleContentPackV11, BattleSnapshotV11, SkillDefinitionV11 } from '../assets/scripts/Battle/Engine/V11';
declare function require(name: string): any;
const fs = require('fs');
const base: BattleContentPackV11 = JSON.parse(fs.readFileSync('assets/resources/v11packs/playtest-tactical.json', 'utf8'));
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
let assertions = 0;
function ok(value: unknown, msg: string): void { if (!value) throw Error('FAIL ' + msg); assertions++; }
function eq(a: unknown, b: unknown, msg: string): void {
    ok(JSON.stringify(a) === JSON.stringify(b), msg + ': expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a));
}
function throws(fn: () => unknown, msg: string): void {
    let failed = false; try { fn(); } catch { failed = true; } ok(failed, msg);
}
const key = (t: { x: number; y: number }) => t.x + ',' + t.y;
function geometry(): void {
    eq(areaTilesV11({ x: 2, y: 2 }, { shape: 'diamond', radius: 1 }, undefined, 6, 5).map(key),
        ['2,1', '1,2', '2,2', '3,2', '2,3'], 'diamond canonical order');
    eq(areaTilesV11({ x: 2, y: 2 }, { shape: 'line', length: 3 }, 'east', 6, 5).map(key),
        ['2,2', '3,2', '4,2'], 'east line');
    eq(areaTilesV11({ x: 2, y: 2 }, { shape: 'line', length: 3 }, 'north', 6, 5).map(key),
        ['2,0', '2,1', '2,2'], 'north line');
    eq(areaTilesV11({ x: 2, y: 2 }, { shape: 'cone', length: 3 }, 'north', 6, 5).length, 9,
        'cone grows 1/3/5 cells');
    eq(areaTilesV11({ x: 0, y: 0 }, { shape: 'diamond', radius: 2 }, undefined, 6, 5).length, 6,
        'edge clipped diamond');
    throws(() => areaTilesV11({ x: 2, y: 2 }, { shape: 'line', length: 2 }, undefined, 6, 5),
        'direction required');
    throws(() => areaTilesV11({ x: 2, y: 2 }, { shape: 'diamond', radius: 9 }, undefined, 6, 5),
        'radius bounded');
    throws(() => areaTilesV11({ x: -1, y: 2 }, { shape: 'diamond', radius: 1 }, undefined, 6, 5),
        'center bounded');
    const diff = hpDifferenceV11(100, 65, 100)!;
    eq(diff.tone, 'damage', 'HP difference attack color');
    eq(diff.startRatio, .65, 'HP difference starts at final value');
    eq(diff.lengthRatio, .35, 'HP difference segment only');
    eq(hpDifferenceV11(40, 70, 100)?.tone, 'heal', 'HP healing color');
    eq(hpDifferenceV11(50, 50, 100), null, 'unchanged HP has no flashing segment');
    eq(hpDifferenceV11(50, 80, 0), null, 'invalid max HP has no overlay');
    const skill = base.skills.find(s => s.id === 'frost_field')!;
    eq(areaImpactTilesV11(skill, null, { x: 3, y: 2 }, null, 6, 4).length, 5,
        'pure presentation uses authority area geometry');
    eq(areaImpactTilesV11(skill, null, null, null, 6, 4).length, 0, 'no aim, no area');
    const current = { instanceId: 'x', terrainId: 'terrain.frost', position: { x: 3, y: 2 },
        sourceUnitId: 'mage.1', sourceTeamId: 'blue', createdSequence: 1,
        remainingRounds: 1, eligibleFromRoundTick: 2 };
    const detail = terrainDetailV11({ x: 3, y: 2 }, base.terrains!, null,
        { x: 3, y: 2, before: null, after: current });
    ok(detail.preview && detail.transition.includes('普通 → 霜冻'), 'forecast terrain before/after');
    eq(terrainDetailV11({ x: 3, y: 2 }, base.terrains!, current).preview, false,
        'committed terrain not marked as preview');
}
function contentValidation(): void {
    const pack = parseBattleContentPackV11(base);
    eq(pack.terrains?.[0].id, 'terrain.frost', 'terrain definition parsed');
    eq(pack.skills.find(s => s.id === 'frost_field')?.area?.shape, 'diamond', 'area parsed');
    const invalid = (change: (p: any) => void, msg: string): void => {
        const p = clone(base); change(p); throws(() => parseBattleContentPackV11(p), msg);
    };
    invalid(p => p.terrains[0].moveRangePenalty = -1, 'negative terrain penalty rejected');
    invalid(p => p.terrains[0].durationRounds = 0, 'zero duration rejected');
    invalid(p => p.terrains[0].affects = 'unknown', 'unknown team scope rejected');
    invalid(p => p.skills.find((s: any) => s.id === 'frost_field').area.radius = 20, 'area radius cap');
    invalid(p => delete p.skills.find((s: any) => s.id === 'frost_field').area, 'missing area rejected');
    invalid(p => p.skills.find((s: any) => s.id === 'frost_field').steps[1].terrainId = 'missing',
        'unknown terrain rejected');
    invalid(p => p.scenarios[0].terrainEffects = [{ terrainId: 'terrain.frost', position: { x: 4, y: 0 } }],
        'initial terrain on blocked tile rejected');
    invalid(p => p.scenarios[0].terrainEffects = [{ terrainId: 'terrain.frost', position: { x: 3, y: 2 } },
        { terrainId: 'terrain.frost', position: { x: 3, y: 2 } }], 'duplicate initial terrain rejected');
}
function tacticalPreview(): void {
    const host = new TacticalPlaytestControllerV11(base, 'scenario.v11-lab');
    host.deployment.equip('mage.1', 'frost_field', 1);
    host.startBattle();
    const before = host.save();
    const input = { skillId: 'frost_field', target: { kind: 'tile' as const, x: 3, y: 2 } };
    const draft = host.plan('mage.1', 'cast', input);
    ok(draft.valid, 'tile area plan is legal');
    eq(draft.forecast?.terrain.length, 5, 'five predicted terrain changes');
    ok(draft.forecast!.hp.some(u => u.unitId === 'marauder.1' && u.after < u.before),
        'AOE predicted enemy HP damage');
    ok(draft.forecast!.reactionIds.length >= 1, 'AOE prediction includes reaction chain');
    eq(host.save(), before, 'planning leaves authority and activation untouched');
    eq(host.plan('mage.1', 'cast', input), draft, 'deterministic area preview');
    ok(host.canControl('guardian.1'), 'other hero still selectable before confirm');
    ok(host.commit(draft), 'confirm executes same skill');
    eq(host.getActiveHeroId(), 'mage.1', 'confirmation locks acting hero');
    eq(host.battle!.getTerrains().length, 5, 'five committed terrain tiles');
    eq(host.battle!.getStats('marauder.1').moveRange,
        base.units.find(u => u.id === 'marauder')!.stats.moveRange - 1, 'enemy standing on frost slowed');
    eq(host.battle!.getStats('mage.1').moveRange,
        base.units.find(u => u.id === 'mage')!.stats.moveRange, 'caster not slowed by enemy-only frost');
    for (const hp of draft.forecast!.hp) eq(host.getUnit(hp.unitId)!.hp, hp.after, 'predicted HP matches commit');
    eq(host.commit(draft), false, 'second stale confirmation rejected');
    const saved = host.save();
    eq(TacticalPlaytestControllerV11.restore(base, saved).save(), saved, 'terrain and hero lock save roundtrip');
    const invalid = clone(saved);
    (invalid.battle!.terrainEffects![0] as { remainingRounds: number }).remainingRounds = 999;
    throws(() => TacticalPlaytestControllerV11.restore(base, invalid), 'corrupt terrain duration rejected');
    const missingTerrain = clone(saved);
    delete (missingTerrain.battle as { terrainEffects?: unknown }).terrainEffects;
    throws(() => TacticalPlaytestControllerV11.restore(base, missingTerrain), 'missing stage10 terrain state rejected');
    const invalidTeam = clone(saved);
    (invalidTeam.battle!.terrainEffects![0] as { sourceTeamId: string }).sourceTeamId = 'red';
    throws(() => TacticalPlaytestControllerV11.restore(base, invalidTeam), 'terrain team forgery rejected');
}
function terrainAuthority(): void {
    const core = new AuthoritativeBattleV11(base, 'scenario.v11-lab');
    const start = core.snapshot();
    throws(() => core.execute('rollback', c => { c.applyTerrain('terrain.frost', { x: 4, y: 2 }, 'mage.1');
        throw Error('forced rollback'); }), 'transaction rollback throws');
    eq(core.snapshot(), start, 'terrain rollback atomic');
    core.execute('apply', c => c.applyTerrain('terrain.frost', { x: 4, y: 2 }, 'mage.1'));
    eq(core.getStats('marauder.1').moveRange, 1, 'terrain affects enemy mobility');
    eq(core.getTerrains()[0].remainingRounds, 1, 'new terrain duration');
    core.execute('refresh', c => c.applyTerrain('terrain.frost', { x: 4, y: 2 }, 'mage.1'));
    eq(core.getTerrains().length, 1, 'refresh does not duplicate tile');
    ok(core.getTerrains()[0].eligibleFromRoundTick === 2, 'refresh resets eligible round clock');
    const snap = core.snapshot();
    eq(AuthoritativeBattleV11.restore(base, snap).snapshot(), snap, 'terrain snapshot roundtrip');
    core.execute('end-1', c => c.finishRound());
    eq(core.getTerrains().length, 1, 'new terrain survives same round end');
    core.execute('end-2', c => c.finishRound());
    eq(core.getTerrains().length, 0, 'terrain expires on next eligible round end');
    eq(core.getStats('marauder.1').moveRange, 2, 'movement restored after terrain expires');
    ok(core.snapshot().events.some(e => e.type === 'terrain.changed' && e.payload.reasonCode === 'expired'),
        'terrain expiration event recorded');
    core.execute('apply-again', c => c.applyTerrain('terrain.frost', { x: 4, y: 2 }, 'mage.1'));
    core.execute('clear', c => c.clearTerrain({ x: 4, y: 2 }));
    eq(core.getTerrains().length, 0, 'terrain.clear removes effect');
    ok(core.snapshot().events.some(e => e.type === 'terrain.changed' && e.payload.reasonCode === 'cleared'),
        'clear event recorded');
}
function multiTargetAndClearSkill(): void {
    const pack = clone(base) as any;
    const second = pack.scenarios[0].units.find((u: any) => u.instanceId === 'occultist.1');
    second.position = { x: 3, y: 3 };
    const host = new TacticalPlaytestControllerV11(pack, 'scenario.v11-lab');
    host.deployment.equip('mage.1', 'frost_field', 1);
    host.startBattle();
    const draft = host.plan('mage.1', 'cast', { skillId: 'frost_field',
        target: { kind: 'tile', x: 3, y: 2 } });
    ok(draft.valid, 'two-target AOE is valid');
    ok(draft.forecast!.hp.some(row => row.unitId === 'marauder.1'), 'first enemy HP affected');
    ok(draft.forecast!.hp.some(row => row.unitId === 'occultist.1'), 'second enemy HP affected');
    const duplicate = host.plan('mage.1', 'cast', { skillId: 'frost_field',
        target: { kind: 'tile', x: 3, y: 2 } });
    eq(duplicate, draft, 'multi-target reaction ordering deterministic');
    ok(host.commit(draft), 'multi-target commit');
    for (const row of draft.forecast!.hp) eq(host.getUnit(row.unitId)!.hp, row.after,
        'multi-target forecast HP matches committed authority');
    const clearPack = clone(base) as any;
    const clear = clone(clearPack.skills.find((s: any) => s.id === 'frost_field'));
    clear.id = 'clear_frost'; clear.steps = [{ id: 'remove', kind: 'terrain.clear',
        timing: 'on_release', target: 'area' }];
    clearPack.skills.push(clear);
    clearPack.units.find((u: any) => u.id === 'mage').skillIds.push('clear_frost');
    const core = new AuthoritativeBattleV11(clearPack, 'scenario.v11-lab');
    core.execute('initial', c => c.applyTerrain('terrain.frost', { x: 3, y: 2 }, 'mage.1'));
    const actions = new ActionSchedulerV11(core);
    actions.beginActivation('mage.1', 'activation');
    const result = actions.perform({ kind: 'cast', actionId: 'clear-action', unitId: 'mage.1',
        skillId: 'clear_frost', target: { kind: 'tile', x: 3, y: 2 } });
    eq(result.result.status, 'completed', 'terrain.clear skill executed');
    eq(core.getTerrains().length, 0, 'terrain.clear skill removes real terrain');
}
function enemyAreaAwareness(): void {
    const pack = clone(base) as any;
    const enemy = pack.units.find((u: any) => u.id === 'occultist');
    enemy.skillIds = ['frost_field'];
    delete enemy.basicAttackSkillId;
    pack.scenarios[0].units.find((u: any) => u.instanceId === 'occultist.1').position = { x: 3, y: 3 };
    const host = new TacticalPlaytestControllerV11(pack, 'scenario.v11-lab');
    host.startBattle();
    ok(host.endHero('guardian.1'), 'player guardian may standby');
    ok(host.endHero('mage.1'), 'player mage may standby and run enemy AI');
    ok(host.battle!.snapshot().events.some(e => e.type === 'terrain.changed' &&
        e.payload.reasonCode === 'applied'), 'enemy tile skill chooses positive forecast instead of skipping');
    ok(host.battle!.getTerrains().length > 0, 'enemy terrain survives current round');
}
function directionalAndEntry(): void {
    const pack = clone(base) as any;
    const frost: SkillDefinitionV11 = pack.skills.find((s: SkillDefinitionV11) => s.id === 'frost_field');
    (frost as { area: unknown }).area = { shape: 'line', length: 2 };
    const host = new TacticalPlaytestControllerV11(pack, 'scenario.v11-lab');
    host.deployment.equip('mage.1', 'frost_field', 1); host.startBattle();
    const noDir = host.plan('mage.1', 'cast', { skillId: 'frost_field',
        target: { kind: 'tile', x: 3, y: 2 } });
    ok(!noDir.valid, 'directional skill rejects missing direction');
    const withDir = host.plan('mage.1', 'cast', { skillId: 'frost_field',
        target: { kind: 'tile', x: 3, y: 2, direction: 'east' } });
    ok(withDir.valid, 'east-facing area accepted');
    eq(withDir.forecast?.terrain.map(t => t.x + ',' + t.y), ['3,2', '4,2'], 'directional tiles match geometry');
    const before = host.save();
    ok(!noDir.valid && host.getActiveHeroId() === null, 'bad aim does not lock hero');
    eq(host.save(), before, 'invalid aim is zero cost');
    const initial = clone(base) as any;
    initial.scenarios[0].terrainEffects = [{ terrainId: 'terrain.frost',
        position: { x: 3, y: 2 }, sourceTeamId: 'blue', sourceUnitId: 'mage.1' }];
    initial.terrains[0].onEnterEffectId = 'poison_effect';
    const core = new AuthoritativeBattleV11(initial, 'scenario.v11-lab');
    const actions = new ActionSchedulerV11(core), moves = new MovementSchedulerV11(core);
    actions.beginActivation('marauder.1', 'activate');
    const move = moves.perform({ kind: 'move', actionId: 'step-into-frost', unitId: 'marauder.1',
        destination: { x: 3, y: 2 } });
    eq(move.result.status, 'completed', 'unit enters initial frost');
    ok(core.getUnit('marauder.1').effects.some(e => e.effectId === 'poison_effect'),
        'terrain entry applies real unit effect');
    eq(core.getStats('marauder.1').moveRange, 1, 'entry updates movement range');
    const roundPack = clone(base) as any;
    roundPack.scenarios[0].terrainEffects = [{ terrainId: 'terrain.frost',
        position: { x: 4, y: 2 }, sourceTeamId: 'blue', sourceUnitId: 'mage.1' }];
    roundPack.terrains[0].onRoundEndEffectId = 'poison_effect';
    const roundCore = new AuthoritativeBattleV11(roundPack, 'scenario.v11-lab');
    roundCore.execute('round-end', c => c.finishRound());
    ok(roundCore.getUnit('marauder.1').effects.some(e => e.effectId === 'poison_effect'),
        'round-end terrain applies real unit effect');
}
geometry(); contentValidation(); tacticalPreview(); terrainAuthority(); multiTargetAndClearSkill(); enemyAreaAwareness(); directionalAndEntry();
console.log('V11_STAGE10_AREA_TERRAIN_TESTS_OK ' + assertions);
