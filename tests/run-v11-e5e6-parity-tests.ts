/** E5/E6 immutable golden-master comparison, recorded with UNMODIFIED E0-E4 engine. */
import { ActionSchedulerV11, AuthoritativeBattleV11, MovementSchedulerV11 } from '../assets/scripts/Battle/Engine/V11';
import type { BattleContentPackV11 } from '../assets/scripts/Battle/Engine/V11';
declare function require(id: string): any;
declare const process: { argv: string[] };
const fs = require('fs');
const crypto = require('crypto');
const base: BattleContentPackV11 = JSON.parse(fs.readFileSync('assets/resources/v11packs/playtest-tactical.json', 'utf8'));
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const sha = (v: unknown): string => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const goldenPath = 'tests/fixtures/v11-e5e6-combat-golden.json';
let assertions = 0;
function assertEqual(actual: unknown, expected: unknown, message: string): void {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw Error(message + ': ' +
        JSON.stringify(actual) + ' vs ' + JSON.stringify(expected));
    assertions++;
}
function reactionPack(): any {
    const p = copy(base) as any;
    const sc = p.scenarios[0];
    sc.blocked = []; sc.terrainEffects = []; sc.interactables = [];
    sc.units.find((u: any) => u.instanceId === 'guardian.1').position = { x: 3, y: 2 };
    sc.units.find((u: any) => u.instanceId === 'marauder.1').position = { x: 4, y: 2 };
    sc.units.find((u: any) => u.instanceId === 'mage.1').position = { x: 0, y: 0 };
    sc.units.find((u: any) => u.instanceId === 'occultist.1').position = { x: 4, y: 3 };
    sc.deployment.allowedTiles = [{ x: 3, y: 2 }, { x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 0 }];
    return p;
}
function terminalScenario(backlash: boolean): unknown {
    const p = reactionPack();
    p.units.find((u: any) => u.id === 'occultist').reactionIds = ['intercept'];
    p.units.find((u: any) => u.id === 'occultist').terminalEffects = backlash ?
        [{ id: 'terminal.backlash', trigger: 'on_death', kind: 'damage', amount: 200 }] : [];
    p.units.find((u: any) => u.id === 'guardian').terminalEffects =
        [{ id: 'terminal.killheal', trigger: 'on_kill', kind: 'heal', amount: 20 }];
    p.scenarios[0].units.find((u: any) => u.instanceId === 'occultist.1').hp = 2;
    p.scenarios[0].units.find((u: any) => u.instanceId === 'guardian.1').hp = 70;
    const battle = new AuthoritativeBattleV11(p, 'scenario.v11-lab');
    const scheduler = new ActionSchedulerV11(battle);
    scheduler.beginActivation('guardian.1', 'e5e6:activate');
    const action = scheduler.perform({ kind: 'cast', actionId: 'e5e6:cast',
        unitId: 'guardian.1', skillId: 'triple', target: { kind: 'unit', unitId: 'marauder.1' } });
    const before = battle.snapshot();
    assertEqual(AuthoritativeBattleV11.restore(p, before).snapshot(), before, 'terminal restore');
    return { status: action.result.status, reason: action.result.reasonCode,
        snapshotSha256: sha(before), events: action.transaction!.emittedEvents.map(e => e.type),
        guardianHp: battle.getUnit('guardian.1').hp, guardHp: battle.getUnit('occultist.1').hp };
}
function terrainScenario(): unknown {
    const p = copy(base) as any;
    p.scenarios[0].terrainEffects = [{ terrainId: 'terrain.frost',
        position: { x: 3, y: 2 }, sourceTeamId: 'blue', sourceUnitId: 'mage.1' }];
    const def = p.terrains.find((t: any) => t.id === 'terrain.frost');
    def.onEnterEffectId = 'poison_effect';
    def.onEnterDamage = { channel: 'physical', flat: 9 };
    const battle = new AuthoritativeBattleV11(p, 'scenario.v11-lab');
    const scheduler = new ActionSchedulerV11(battle);
    scheduler.beginActivation('marauder.1', 'e5e6:mover:start');
    const move = new MovementSchedulerV11(battle).perform({ kind: 'move',
        actionId: 'e5e6:mover:move', unitId: 'marauder.1', destination: { x: 3, y: 2 } });
    const afterMove = battle.snapshot();
    assertEqual(AuthoritativeBattleV11.restore(p, afterMove).snapshot(), afterMove, 'terrain move restore');
    // New terrain instance on a separate tile: expiry path also participates in the result.
    battle.execute('e5e6:apply:another', b => b.applyTerrain('terrain.frost', { x: 4, y: 2 }, 'mage.1'));
    scheduler.finishActivation('marauder.1', 'e5e6:mover:standby');
    scheduler.finishRound('e5e6:round:one');
    scheduler.finishRound('e5e6:round:two');
    const after = battle.snapshot();
    return { moveStatus: move.result.status, afterMoveSha256: sha(afterMove),
        finalSha256: sha(after), events: after.events.map(e => e.type),
        terrainCount: battle.getTerrains().length, hp: battle.getUnit('marauder.1').hp };
}
function reactionScenario(): unknown {
    const p = reactionPack();
    p.units.find((u: any) => u.id === 'occultist').reactionIds = ['assist_counter'];
    p.scenarios[0].units.find((u: any) => u.instanceId === 'occultist.1').position = { x: 4, y: 1 };
    p.scenarios[0].units.push({ ...copy(p.scenarios[0].units.find((u: any) => u.instanceId === 'occultist.1')),
        instanceId: 'occultist.2', position: { x: 5, y: 2 } });
    const battle = new AuthoritativeBattleV11(p, 'scenario.v11-lab');
    const scheduler = new ActionSchedulerV11(battle);
    scheduler.beginActivation('guardian.1', 'e5e6:reaction:activate');
    const action = scheduler.perform({ kind: 'cast', actionId: 'e5e6:reaction:cast',
        unitId: 'guardian.1', skillId: 'slash', target: { kind: 'unit', unitId: 'marauder.1' } });
    const after = battle.snapshot();
    return { status: action.result.status, snapshotSha256: sha(after),
        events: action.transaction!.emittedEvents.map(e => e.type),
        reactionIds: action.transaction!.emittedEvents.filter(e => e.type === 'reaction.executed')
            .map(e => (e as Extract<typeof e, { type: 'reaction.executed' }>).payload.reactionId) };
}
const current = { reaction: reactionScenario(), backlash: terminalScenario(true),
    killHeal: terminalScenario(false), terrain: terrainScenario() };
if (process.argv.includes('--record-golden')) {
    fs.writeFileSync(goldenPath, JSON.stringify(current, null, 2) + '\n');
    console.log('E5_E6_BASELINE_RECORDED');
} else {
    const golden = JSON.parse(fs.readFileSync(goldenPath, 'utf8'));
    for (const name of Object.keys(current) as (keyof typeof current)[]) {
        assertEqual(current[name], golden[name], name + ' unchanged versus E0-E4');
    }
    console.log('V11_E5_E6_GOLDEN_OK ' + assertions);
}
