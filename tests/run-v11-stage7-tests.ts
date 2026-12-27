import { DeploymentSessionV11, TacticalPlaytestControllerV11 } from '../assets/scripts/Battle/Engine/V11';
import type { TacticalSaveV11 } from '../assets/scripts/Battle/Engine/V11';
declare function require(id: string): any;
const fs = require('fs');
const pack = JSON.parse(fs.readFileSync('assets/resources/v11packs/playtest-tactical.json', 'utf8'));
// Stage 7 historical fixture: preserve its original 3-unit/4-roster assumptions.
pack.scenarios[0].deployment.maxUnits = 3;
pack.scenarios[0].deployment.allowedTiles = Array.from({length: 11}, (_, i) => ({x:i%3,y:Math.floor(i/3)}));
pack.scenarios[0].deployment.reserve = pack.scenarios[0].deployment.reserve.slice(0, 2);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
let count = 0;
function ok(value: unknown, msg: string): void { if (!value) throw Error('FAIL ' + msg); count++; }
function eq(a: unknown, b: unknown, msg: string): void {
    ok(JSON.stringify(a) === JSON.stringify(b), msg + ': expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a));
}
function throws(fn: () => unknown, msg: string): void {
    let failed = false; try { fn(); } catch { failed = true; } ok(failed, msg);
}
const make = () => new TacticalPlaytestControllerV11(pack, 'scenario.v11-lab');
function testDeployment(): void {
    const session = new DeploymentSessionV11(pack, 'scenario.v11-lab', 'blue');
    eq(session.list().length, 4, 'two field heroes + two reserve heroes');
    eq(session.list().filter(h => h.position).length, 2, 'two initially deployed');
    eq(session.skillSlots, 4, 'four skill slots');
    throws(() => session.place('guardian.reserve', { x: 4, y: 1 }), 'cannot deploy outside area');
    throws(() => session.place('guardian.reserve', { x: 9, y: 9 }), 'cannot deploy outside map');
    session.place('guardian.reserve', { x: 1, y: 1 });
    eq(session.get('guardian.1').position, null, 'reserve dragged onto occupied field benches original');
    eq(session.get('guardian.reserve').position, { x: 1, y: 1 }, 'reserve occupies target');
    session.place('guardian.1', { x: 0, y: 3 });
    eq(session.list().filter(h => h.position).length, 3, 'maximum deployed');
    throws(() => session.place('mage.reserve', { x: 2, y: 2 }), 'capacity enforced');
    session.place('mage.1', { x: 0, y: 3 });
    eq(session.get('guardian.1').position, { x: 0, y: 2 }, 'deployed heroes swap');
    eq(session.get('mage.1').position, { x: 0, y: 3 }, 'swap target occupied');
    session.bench('guardian.reserve');
    eq(session.get('guardian.reserve').position, null, 'dragging back benches');
    const before = session.save();
    throws(() => session.place('mage.reserve', { x: 5, y: 3 }), 'illegal drop does not modify state');
    eq(session.save(), before, 'illegal deployment atomic');
    const original = session.get('guardian.1').skills;
    session.equip('guardian.1', 'ward', 0);
    eq(session.get('guardian.1').skills[0], 'ward', 'skill drag swaps occupied slot');
    eq(session.get('guardian.1').skills[3], original[0], 'original equipped skill swapped');
    session.unequip('guardian.1', 1);
    eq(session.get('guardian.1').skills[1], null, 'drag to library unequips');
    ok(session.getAvailableSkills('guardian.1').some(s => s.id === original[1]), 'unequipped skill returns to library');
    throws(() => session.equip('guardian.1', 'firebolt', 1), 'foreign skill rejected');
    throws(() => session.equip('guardian.1', 'ward', 99), 'invalid slot rejected');
    const saved = session.save();
    eq(new DeploymentSessionV11(pack, 'scenario.v11-lab', 'blue', saved).save(), saved, 'deployment save roundtrip');
    const corrupt = clone(saved) as unknown as { heroes: { skills: (string | null)[] }[] };
    corrupt.heroes[0].skills[0] = 'firebolt';
    throws(() => new DeploymentSessionV11(pack, 'scenario.v11-lab', 'blue', corrupt as unknown as typeof saved), 'invalid skill save rejected');
    const runtime = session.buildBattlePack();
    const hero = runtime.scenarios[0].units.find(u => u.instanceId === 'guardian.1')!;
    const owned = runtime.units.find(u => u.id === hero.templateId)!;
    eq(owned.skillIds, session.get('guardian.1').skills.filter(Boolean), 'authoritative loadout matches equipped slots');
    ok(runtime.units.some(u => u.id === 'guardian'), 'base template retained for enemy/other content');
}
function testFreeSelectionAndLock(): void {
    const host = make();
    eq(host.getPhase(), 'deployment', 'starts in preparation');
    eq(host.save().battle, null, 'prebattle save has no battle snapshot');
    const prep = host.save();
    eq(TacticalPlaytestControllerV11.restore(pack, prep).save(), prep, 'prebattle save roundtrip');
    host.startBattle();
    eq(host.getPhase(), 'player', 'battle begins in player phase');
    eq(host.battle!.getActiveActivationUnitId(), undefined, 'selection does not begin activation');
    eq(host.getStatus('mage.1'), 'ready', 'mage can be first');
    const before = host.battle!.snapshot();
    const mage = host.plan('mage.1', 'cast', { skillId: 'firebolt', target: { kind: 'unit', unitId: 'marauder.1' } });
    ok(mage.valid, 'mage may act first, not bound to scenario order');
    eq(host.battle!.snapshot(), before, 'preview does not mutate state');
    ok(host.canControl('guardian.1'), 'other hero can be selected before commitment');
    ok(host.commit(mage), 'mage action committed');
    eq(host.getActiveHeroId(), 'mage.1', 'mage locked while move budget remains');
    eq(host.getStatus('mage.1'), 'acting', 'mage acting');
    ok(!host.canControl('guardian.1'), 'cannot switch after confirmation');
    ok(!host.plan('guardian.1', 'move', { destination: { x: 1, y: 0 } }).valid,
        'engine rejects another hero action');
    const save = host.save();
    eq(TacticalPlaytestControllerV11.restore(pack, save).save(), save, 'locked hero save/restore');
    ok(host.endHero('mage.1'), 'may voluntarily enter standby with unused budget');
    eq(host.getStatus('mage.1'), 'standby', 'mage standby');
    eq(host.getActiveHeroId(), null, 'lock released');
    ok(!host.canControl('mage.1'), 'standby cannot act');
    ok(host.canControl('guardian.1'), 'guardian now free to act');
    const guardian = host.plan('guardian.1', 'move', { destination: { x: 2, y: 1 } });
    ok(guardian.valid, 'guardian movement preview');
    ok(host.commit(guardian), 'guardian confirms movement');
    eq(host.getActiveHeroId(), 'guardian.1', 'confirm move locks hero');
    eq(host.battle!.getUnit('guardian.1').position, { x: 2, y: 1 }, 'confirmed movement committed');
    ok(host.endHero('guardian.1'), 'guardian standby');
    ok(host.battle!.getRound() >= 2 || host.getOutcome() !== null, 'all standby runs enemy phase then round ends');
}
function testTemporaryMovementAndAutoApproach(): void {
    const host = make(); host.startBattle();
    const before = host.battle!.snapshot();
    const preview = host.plan('guardian.1', 'cast', { skillId: 'slash',
        target: { kind: 'unit', unitId: 'marauder.1' }, autoApproach: true });
    ok(preview.valid, 'auto approach yields legal attack plan');
    ok(!!preview.destination && !!preview.movement, 'auto attack finds shortest firing tile');
    ok(preview.movement!.path.length <= 3, 'move budget respected');
    eq(host.battle!.snapshot(), before, 'movement and attack preview is purely virtual');
    eq(host.getActiveHeroId(), null, 'preview does not lock');
    const position = host.findAttackPosition('guardian.1', 'slash', 'marauder.1')!;
    eq(preview.destination, position, 'attack planner deterministic');
    const second = host.plan('guardian.1', 'cast', { skillId: 'slash',
        target: { kind: 'unit', unitId: 'marauder.1' }, autoApproach: true });
    eq(second, preview, 'same state yields same preview');
    ok(host.commit(preview), 'movement then attack committed');
    ok(host.battle!.getUnit('marauder.1').hp < 120, 'attack damage applied');
    eq(host.battle!.getUnit('guardian.1').position, position, 'movement committed at confirm only');
    ok(host.battle!.getUnit('guardian.1').actionEnds > 0, 'DOT clock advances on action');
    eq(host.commit(preview), false, 'stale/double confirmation rejected');
}
function testReactivation(): void {
    const host = make(); host.startBattle();
    ok(host.endHero('guardian.1'), 'guardian standby');
    eq(host.getStatus('guardian.1'), 'standby', 'standby status');
    ok(!host.canControl('guardian.1'), 'standby blocks action');
    host.reactivateFromEvent('guardian.1', 'test.skill.grants.extra.activation');
    eq(host.getStatus('guardian.1'), 'ready', 'event clears standby');
    eq(host.battle!.getUnit('guardian.1').reactivationCredits, 1, 'authoritative credit granted');
    const draft = host.plan('guardian.1', 'move', { destination: { x: 1, y: 0 } });
    ok(draft.valid, 'woken hero can plan');
    ok(host.commit(draft), 'woken hero reactivates');
    eq(host.battle!.getUnit('guardian.1').reactivationCredits, 0, 'credit consumed on activation');
    throws(() => host.reactivateFromEvent('guardian.1', 'bad'), 'acting hero cannot wake again');
    ok(host.endHero('guardian.1'), 'second standby');
    eq(host.getStatus('guardian.1'), 'standby', 'standby again');
    ok(!host.canControl('guardian.1'), 'no third activation without grant');
}
function testSaveValidationAndLoadout(): void {
    const host = make();
    host.deployment.unequip('guardian.1', 0); // unequip the basic attack
    host.startBattle();
    eq(host.getBasicAttackId('guardian.1'), null, 'no implicit first-slot basic attack');
    const invalid = host.plan('guardian.1', 'cast', { skillId: 'slash', target: { kind: 'unit', unitId: 'marauder.1' } });
    ok(!invalid.valid, 'unequipped skill cannot be cast');
    const save = host.save();
    eq(TacticalPlaytestControllerV11.restore(pack, save).save(), save, 'runtime loadout save roundtrip');
    const corrupted = clone(save) as TacticalSaveV11 & { statuses: Record<string, string> };
    corrupted.statuses['guardian.1'] = 'acting';
    throws(() => TacticalPlaytestControllerV11.restore(pack, corrupted), 'fake active status rejected');
    const changed = clone(save) as { baseContentHash: string };
    changed.baseContentHash = 'invalid';
    throws(() => TacticalPlaytestControllerV11.restore(pack, changed as TacticalSaveV11), 'wrong content hash rejected');
    const newHero = make(); newHero.startBattle();
    const plan = newHero.plan('guardian.1', 'move', { destination: { x: 2, y: 1 } });
    newHero.reactivateFromEvent; // event API remains explicit, not a UI command
    ok(newHero.commit(plan), 'move committed');
    ok(!newHero.commit(plan), 'old preview rejected after revision changed');
    eq(newHero.battle!.getUnit('guardian.1').actionEnds, 0, 'movement does not tick action-end DOT');
}
function testAuthoredReactivationSkill(): void {
    const host = make();
    host.deployment.equip('mage.1', 'rally', 2);
    host.startBattle();
    ok(host.endHero('guardian.1'), 'guardian starts in standby');
    eq(host.getStatus('guardian.1'), 'standby', 'guardian initially standby');
    const preview = host.plan('mage.1', 'cast', { skillId: 'rally',
        target: { kind: 'unit', unitId: 'guardian.1' } });
    ok(preview.valid, 'rally can target standby ally');
    eq(host.getStatus('guardian.1'), 'standby', 'preview does not wake ally');
    ok(host.commit(preview), 'rally committed');
    eq(host.getStatus('guardian.1'), 'ready', 'skill event wakes standby hero');
    eq(host.battle!.getUnit('guardian.1').reactivationCredits, 1, 'skill grants authoritative reactivation');
    ok(!host.canControl('guardian.1'), 'mage still locks action order');
    const save = host.save();
    eq(TacticalPlaytestControllerV11.restore(pack, save).save(), save, 'rally state save roundtrip');
    ok(host.endHero('mage.1'), 'mage standby unlocks guardian');
    ok(host.canControl('guardian.1'), 'woken hero selectable after mage standby');
    const move = host.plan('guardian.1', 'move', { destination: { x: 1, y: 0 } });
    ok(move.valid, 'woken hero may move');
    ok(host.commit(move), 'woken hero commits movement');
    eq(host.battle!.getUnit('guardian.1').reactivationCredits, 0, 'extra activation credit consumed');
}
function testInteractionPreviewAndPersistence(): void {
    const host = make(); host.startBattle();
    eq(host.getInteractables().length, 2, 'object and unit interactions authored');
    const before = host.battle!.snapshot();
    const draft = host.plan('guardian.1', 'interact', { objectId: 'watchtower.1',
        interactionActionId: 'inspect', autoApproach: true });
    ok(draft.valid, 'interaction auto-approach valid');
    ok(!!draft.movement && !!draft.action, 'interaction preview includes movement and action');
    ok(draft.description.includes('记录前线哨塔情报'), 'visible interaction result preview');
    eq(host.battle!.snapshot(), before, 'interaction preview does not mutate battle');
    ok(!host.getInteractables()[0].completed, 'interaction preview does not mark object');
    ok(host.commit(draft), 'interaction commit');
    ok(host.getInteractables()[0].completed, 'object interaction recorded');
    eq(host.battle!.getUnit('guardian.1').actionEnds, 1, 'interaction consumes one action-end opportunity');
    ok(!host.plan('guardian.1', 'interact', { objectId: 'watchtower.1',
        interactionActionId: 'inspect', autoApproach: true }).valid, 'once-only action cannot repeat');
    const save = host.save();
    eq(TacticalPlaytestControllerV11.restore(pack, save).save(), save, 'interaction state save roundtrip');
    throws(() => host.deployment.place('guardian.reserve', { x: 2, y: 3 }), 'cannot deploy on object tile');
    const fresh = make(); fresh.startBattle();
    ok(!fresh.plan('guardian.1', 'move', { destination: { x: 2, y: 3 } }).valid,
        'cannot move into object tile');
}
function testUnitInteraction(): void {
    const host = make(); host.startBattle();
    const target = host.getInteractables().find(o => o.attachedUnitId === 'marauder.1')!;
    eq(target.position, host.getUnit('marauder.1')!.position, 'interaction follows unit position');
    const before = host.battle!.snapshot();
    const plan = host.plan('guardian.1', 'interact', { objectId: target.id,
        interactionActionId: 'parley', autoApproach: true });
    ok(plan.valid, 'unit interaction preview valid');
    ok(plan.description.includes('交涉结果'), 'unit interaction shows authored prediction');
    eq(host.battle!.snapshot(), before, 'unit interaction preview has no side effects');
    ok(host.commit(plan), 'unit interaction committed');
    ok(host.getInteractables().find(o => o.id === target.id)!.completed, 'unit interaction marked complete');
    eq(host.battle!.getUnit('marauder.1').teamId, 'red', 'unit interaction does not fake a faction change');
    ok(!host.plan('guardian.1', 'interact', { objectId: target.id,
        interactionActionId: 'parley', autoApproach: true }).valid, 'one-shot unit interaction cannot repeat');
}
function testActionThenMoveAndCancelInvariant(): void {
    const host = make(); host.startBattle();
    const before = host.battle!.snapshot();
    const first = host.plan('mage.1', 'cast', { skillId: 'firebolt',
        target: { kind: 'unit', unitId: 'marauder.1' } });
    ok(first.valid, 'ranged mage attack valid');
    ok(host.commit(first), 'mage first action committed');
    eq(host.getActiveHeroId(), 'mage.1', 'mage locked after action');
    ok(host.getRemainingMoves('mage.1') > 0, 'movement remains after attacking');
    const origin = host.battle!.getUnit('mage.1').position;
    const move = host.plan('mage.1', 'move', { destination: { x: 1, y: 2 } });
    ok(move.valid, 'post-action movement can be previewed');
    eq(host.battle!.getUnit('mage.1').position, origin, 'post-action preview is temporary');
    ok(host.commit(move), 'post-action movement committed');
    eq(host.battle!.getUnit('mage.1').position, { x: 1, y: 2 }, 'post-action movement updates position');
    ok(!host.canControl('guardian.1'), 'cannot switch heroes while mage has remaining actions');
    ok(host.endHero('mage.1'), 'mage can choose standby');
    ok(host.canControl('guardian.1'), 'guardian can act after mage standby');
    ok(before.revision < host.battle!.snapshot().revision, 'authority revision increments only on commits');
}
function testNextRoundBudget(): void {
    const host = make(); host.startBattle();
    ok(host.endHero('guardian.1'), 'guardian first standby');
    ok(host.endHero('mage.1'), 'mage first standby');
    ok(host.getOutcome() !== 'defeat', 'enemy phase completed without defeating player');
    if (host.getPhase() === 'player') {
        eq(host.getStatus('guardian.1'), 'ready', 'guardian ready next round');
        eq(host.getRemainingMoves('guardian.1'), 1, 'next round movement budget visible before commitment');
        eq(host.getRemainingActions('guardian.1'), 1, 'next round action budget visible before commitment');
        ok(host.getReachableTiles('guardian.1').length > 0, 'next round movement highlights available');
    }
}
testDeployment();
testFreeSelectionAndLock();
testTemporaryMovementAndAutoApproach();
testReactivation();
testSaveValidationAndLoadout();
testAuthoredReactivationSkill();
testInteractionPreviewAndPersistence();
testUnitInteraction();
testActionThenMoveAndCancelInvariant();
testNextRoundBudget();
console.log('V11_STAGE7_TACTICAL_TESTS_OK ' + count);
