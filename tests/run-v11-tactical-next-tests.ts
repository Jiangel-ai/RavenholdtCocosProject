import { ActionSchedulerV11, AuthoritativeBattleV11, MovementSchedulerV11,
    TacticalPlaytestControllerV11 } from '../assets/scripts/Battle/Engine/V11';
import { inspectionRangesV11, terrainPathRiskV11 } from '../assets/scripts/BattleView/TacticalInspectionPreviewV11';
import type { BattleContentPackV11, GridTileV11 } from '../assets/scripts/Battle/Engine/V11';
declare function require(name: string): any;
const fs = require('fs');
const base: BattleContentPackV11 = JSON.parse(fs.readFileSync('assets/resources/v11packs/playtest-tactical.json', 'utf8'));
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
let assertions = 0;
function ok(v: unknown, msg: string): void { if (!v) throw Error('FAIL ' + msg); assertions++; }
function eq(a: unknown, b: unknown, msg: string): void {
    ok(JSON.stringify(a) === JSON.stringify(b), msg + ': ' + JSON.stringify(a) + ' != ' + JSON.stringify(b));
}
function testNoMana(): void {
    ok(base.units.every(u => !('mana' in u.resources)), 'tactical heroes have no mana');
    ok(base.skills.every(s => s.initialCosts.length === 0 && s.upkeepCosts.length === 0),
        'active skills have no mana costs');
    ok(base.reactions.every(r => r.costs.length === 0), 'reactions have independent usage, no mana costs');
    const frost = base.skills.find(s => s.id === 'frost_field')!;
    eq(frost.charges?.capacity, 2, 'frost charge capacity');
    eq(frost.maxUsesPerBattle, 5, 'frost use limit');
    const host = new TacticalPlaytestControllerV11(base, 'scenario.v11-lab');
    host.startBattle();
    eq(host.getUnit('mage.1')!.resources, {}, 'runtime mage has no mana');
}
function testFriendTransit(): void {
    const pack = clone(base) as any;
    const scenario = pack.scenarios[0];
    scenario.blocked = [];
    scenario.units.find((u: any) => u.instanceId === 'guardian.1').position = { x: 0, y: 1 };
    scenario.units.find((u: any) => u.instanceId === 'mage.1').position = { x: 1, y: 1 };
    scenario.units.find((u: any) => u.instanceId === 'marauder.1').position = { x: 4, y: 1 };
    scenario.units.find((u: any) => u.instanceId === 'occultist.1').position = { x: 5, y: 3 };
    scenario.interactables = [];
    scenario.deployment.allowedTiles = [{ x: 0, y: 1 }, { x: 1, y: 1 }, { x: 0, y: 2 }, { x: 1, y: 2 }];
    const battle = new AuthoritativeBattleV11(pack, 'scenario.v11-lab');
    const actions = new ActionSchedulerV11(battle);
    const movement = new MovementSchedulerV11(battle);
    actions.beginActivation('guardian.1', 'activate.guardian');
    const reachable = movement.reachable('guardian.1');
    ok(!reachable.some(r => r.destination.x === 1 && r.destination.y === 1),
        'cannot end on friendly occupied tile');
    const through = reachable.find(r => r.destination.x === 2 && r.destination.y === 1);
    ok(!!through, 'can path through friendly unit');
    eq(through!.path, [{ x: 1, y: 1 }, { x: 2, y: 1 }], 'stable transit path');
    const command = { kind: 'move' as const, actionId: 'transit.move', unitId: 'guardian.1',
        destination: { x: 2, y: 1 } };
    const before = battle.snapshot();
    const forecast = movement.preview(command);
    eq(battle.snapshot(), before, 'transit preview has no authority mutation');
    const result = movement.perform(command);
    eq(result, forecast, 'friendly transit preview matches commit');
    eq(battle.getUnit('guardian.1').position, { x: 2, y: 1 }, 'mover arrives beyond friend');
    eq(battle.getUnit('mage.1').position, { x: 1, y: 1 }, 'friend remains in place');
    eq(result.traversed.length, 2, 'two safe tile entries emitted');
    const saved = battle.snapshot();
    eq(AuthoritativeBattleV11.restore(pack, saved).snapshot(), saved, 'transit save roundtrip');
    eq(movement.perform({ ...command, actionId: 'blocked', destination: { x: 4, y: 1 } }).result.status,
        'rejected', 'cannot finish on enemy');
    // A lethal hazard on the friendly transit tile must not leave an occupied overlap.
    const hazardPack = clone(pack) as any;
    hazardPack.scenarios[0].units.find((u: any) => u.instanceId === 'guardian.1').hp = 1;
    hazardPack.scenarios[0].terrainEffects = [{ terrainId: 'terrain.fire',
        position: { x: 1, y: 1 }, sourceUnitId: 'mage.1', sourceTeamId: 'blue' }];
    const lethal = new AuthoritativeBattleV11(hazardPack, 'scenario.v11-lab');
    const lethalMove = new MovementSchedulerV11(lethal);
    new ActionSchedulerV11(lethal).beginActivation('guardian.1', 'lethal.activate');
    const stopped = lethalMove.perform({ ...command, actionId: 'lethal.move' });
    eq(stopped.result.status, 'terminated', 'hazard kills mover during ally transit');
    eq(lethal.getUnit('guardian.1').position, { x: 0, y: 1 },
        'dead mover recovers last unoccupied tile');
    eq(lethal.getUnit('mage.1').position, { x: 1, y: 1 }, 'friendly occupant never displaced');
    eq(AuthoritativeBattleV11.restore(hazardPack, lethal.snapshot()).snapshot(), lethal.snapshot(),
        'lethal transit save has no overlapping living units');
}
function testCharges(): void {
    const pack = clone(base) as any;
    pack.skills.find((s: any) => s.id === 'frost_field').cooldownRounds = 0;
    pack.units.find((u: any) => u.id === 'mage').stats.actionCount = 4;
    const battle = new AuthoritativeBattleV11(pack, 'scenario.v11-lab');
    const actions = new ActionSchedulerV11(battle);
    actions.beginActivation('mage.1', 'charges.activate');
    const cmd = (n: number) => ({ kind: 'cast' as const, actionId: 'charges.' + n,
        unitId: 'mage.1', skillId: 'frost_field',
        target: { kind: 'tile' as const, x: 3, y: 2 } });
    eq(battle.getSkillAvailability('mage.1', 'frost_field').charges, 2, 'charges start full');
    const before = battle.snapshot();
    const forecast = actions.preview(cmd(1));
    eq(battle.snapshot(), before, 'charge forecast does not spend charge');
    eq(forecast.result.status, 'completed', 'first frost preview valid');
    eq(actions.perform(cmd(1)).result.status, 'completed', 'first charge cast');
    eq(battle.getSkillAvailability('mage.1', 'frost_field').charges, 1, 'one charge left');
    eq(actions.perform(cmd(2)).result.status, 'completed', 'second charge cast');
    eq(battle.getSkillAvailability('mage.1', 'frost_field').charges, 0, 'charges depleted');
    eq(actions.perform(cmd(3)).result.reasonCode, 'skill_charges_empty', 'empty charges block cast');
    const saved = battle.snapshot();
    eq(AuthoritativeBattleV11.restore(pack, saved).snapshot(), saved, 'charge save/restore');
    actions.finishActivation('mage.1', 'charges.end');
    actions.finishRound('charges.round.1');
    eq(battle.getSkillAvailability('mage.1', 'frost_field').charges, 0, 'not yet recharged');
    actions.finishRound('charges.round.2');
    eq(battle.getSkillAvailability('mage.1', 'frost_field').charges, 1, 'one charge restored');
    eq(battle.getSkillAvailability('mage.1', 'frost_field').used, 2, 'battle use counter persists');
    const limited = clone(pack) as any;
    limited.skills.find((s: any) => s.id === 'frost_field').maxUsesPerBattle = 1;
    const limitCore = new AuthoritativeBattleV11(limited, 'scenario.v11-lab');
    const limitActions = new ActionSchedulerV11(limitCore);
    limitActions.beginActivation('mage.1', 'limit.activate');
    eq(limitActions.perform(cmd(1)).result.status, 'completed', 'limited skill first cast');
    eq(limitActions.perform(cmd(2)).result.reasonCode, 'skill_uses_exhausted',
        'battle use limit blocks later casts independently of charges');
}
function testRangeAndHazard(): void {
    const pack = clone(base) as any;
    const host = new TacticalPlaytestControllerV11(pack, 'scenario.v11-lab');
    host.startBattle();
    const enemy = host.getUnit('marauder.1')!;
    const tiles = host.getInspectionReachableTiles(enemy.unitId);
    ok(tiles.length > 0, 'enemy movement range can be inspected');
    const attack = host.getSkills(enemy.unitId).find(s => s.id === host.getBasicAttackId(enemy.unitId));
    const ranges = inspectionRangesV11(enemy.position, tiles, attack,
        host.deployment.scenario.width, host.deployment.scenario.height);
    ok(ranges.move.length > 0 && ranges.attack.length > 0, 'enemy move and post-move attack displayed');
    ok(!ranges.attack.some(a => ranges.move.some(m => a.x === m.x && a.y === m.y)),
        'movement overlay has priority over attack range');
    const fire = { instanceId: 'fire', terrainId: 'terrain.fire', position: { x: 2, y: 1 },
        sourceUnitId: 'mage.1', sourceTeamId: 'blue', createdSequence: 1,
        remainingRounds: 2, eligibleFromRoundTick: 2 };
    eq(terrainPathRiskV11({ x: 2, y: 1 }, 'red', [fire], base.terrains!, base.effects),
        'damage', 'fire entry is red hazard');
    const frost = { ...fire, terrainId: 'terrain.frost' };
    eq(terrainPathRiskV11({ x: 2, y: 1 }, 'red', [frost], base.terrains!, base.effects),
        'warning', 'frost slow is amber warning');
    eq(terrainPathRiskV11({ x: 2, y: 1 }, 'blue', [frost], base.terrains!, base.effects),
        'none', 'friendly frost does not warn ally');
    // Immediate terrain damage is resolved at the tile-entry authority boundary.
    const custom = clone(base) as any;
    custom.scenarios[0].terrainEffects = [{ terrainId: 'terrain.fire', position: { x: 2, y: 1 },
        sourceUnitId: 'mage.1', sourceTeamId: 'blue' }];
    const battle = new AuthoritativeBattleV11(custom, 'scenario.v11-lab');
    const scheduler = new ActionSchedulerV11(battle), movement = new MovementSchedulerV11(battle);
    scheduler.beginActivation('guardian.1', 'fire.activate');
    const route = { kind: 'move' as const, actionId: 'fire.move', unitId: 'guardian.1',
        destination: { x: 2, y: 1 } };
    const hp = battle.getUnit('guardian.1').hp;
    const forecast = movement.preview(route);
    ok(forecast.result.status === 'completed', 'fire route reachable');
    const committed = movement.perform(route);
    eq(committed, forecast, 'fire preview/commit deterministic');
    ok(battle.getUnit('guardian.1').hp < hp, 'immediate fire damages on tile entry');
}
testNoMana();testFriendTransit();testCharges();testRangeAndHazard();
console.log('V11_TACTICAL_NEXT_CORE_OK ' + assertions);
