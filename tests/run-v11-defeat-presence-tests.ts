/** v1.2.4: ordinary defeated units leave the tactical map AND release tiles.
 * Persistent units need an explicit template/instance opt-in and keep the tile.
 * Authority keeps every defeated unit in history/snapshot (never delete state). */
import { AuthoritativeBattleV11, MovementSchedulerV11, parseBattleContentPackV11 } from '../assets/scripts/Battle/Engine/V11';
import { isBattlefieldUnitPresentV11 } from '../assets/scripts/Battle/Engine/V11/BattlefieldUnitPresence';
import type { BattleContentPackV11, BattleSnapshotV11 } from '../assets/scripts/Battle/Engine/V11/Contracts';
declare function require(name: string): any;
const fs = require('fs');
const base: BattleContentPackV11 = JSON.parse(fs.readFileSync('assets/resources/v11packs/playtest-tactical.json', 'utf8'));
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
let count = 0;
function ok(value: unknown, msg: string): void { if (!value) throw Error('FAIL: ' + msg); count++; }
function throws(f: () => void, msg: string): void {
    let failed = false; try { f(); } catch { failed = true; }
    ok(failed, msg);
}
function victim(pack: BattleContentPackV11): AuthoritativeBattleV11 {
    return new AuthoritativeBattleV11(pack, 'scenario.v11-lab');
}
function kill(battle: AuthoritativeBattleV11): void {
    const result = battle.execute('lethal', core => core.damage({
        sourceUnitId: 'guardian.1', targetUnitId: 'marauder.1', channel: 'physical',
        scaling: { flat: 10000, stat: null, coefficientBp: 0 },
        defense: { stat: null, coefficientBp: 0 },
        flags: { canCrit: false, applyElementRelation: false,
            ignoreDefense: true, ignoreResistance: true, ignoreShield: true },
    }));
    ok(result.transaction.emittedEvents.some(e => e.type === 'unit.died'), 'authority still emits death event');
    ok(battle.getUnit('marauder.1').hp === 0, 'dead state retains unit with 0 HP');
}
function hasTile(battle: AuthoritativeBattleV11): boolean {
    return new MovementSchedulerV11(battle).reachable('occultist.1')
        .some(row => row.destination.x === 4 && row.destination.y === 2);
}
function validatePack(): void {
    const invalid = (change: (p: any) => void, label: string) => {
        const pack = clone(base); change(pack);
        throws(() => { parseBattleContentPackV11(pack); }, label);
    };
    invalid(p => p.units[0].remainOnDefeat = 'yes', 'template flag must be boolean');
    invalid(p => p.scenarios[0].units[0].remainOnDefeat = 1, 'scenario flag must be boolean');
    const withFlag = clone(base) as any;
    withFlag.units.find((u: any) => u.id === 'marauder').remainOnDefeat = true;
    ok(parseBattleContentPackV11(withFlag).units.some((u: any) => u.remainOnDefeat),
        'boolean template flag accepted');
    withFlag.scenarios[0].units.find((u: any) => u.instanceId === 'marauder.1').remainOnDefeat = false;
    ok(parseBattleContentPackV11(withFlag).scenarios[0].units.some((u: any) => u.remainOnDefeat === false),
        'per-instance override accepted');
}
function testOrdinary(): void {
    const battle = victim(base);
    ok(isBattlefieldUnitPresentV11(battle.pack, battle.scenarioId, battle.getUnit('marauder.1')),
        'living enemy on field');
    ok(!hasTile(battle), 'living friendly unit cannot be destination');
    kill(battle);
    ok(!isBattlefieldUnitPresentV11(battle.pack, battle.scenarioId, battle.getUnit('marauder.1')),
        'ordinary defeated unit no longer rendered');
    ok(hasTile(battle), 'ordinary defeated unit tile is reachable');
    battle.execute('activate-red', b => b.beginActivation('occultist.1'));
    const move = new MovementSchedulerV11(battle).perform({ kind: 'move',
        actionId: 'move-onto-fallen', unitId: 'occultist.1', destination: { x: 4, y: 2 } });
    ok(move.result.status === 'completed', 'opposing surviving unit can enter freed tile');
    ok(battle.getUnit('occultist.1').position.x === 4 && battle.getUnit('occultist.1').position.y === 2,
        'occupant moves into former fallen position');
    ok(battle.getUnit('marauder.1').hp === 0, 'dead unit remains in battle history');
    const saved = battle.snapshot();
    ok(saved.units.some(u => u.unitId === 'marauder.1' && u.hp === 0), 'dead unit retained in save');
    const loaded = AuthoritativeBattleV11.restore(battle.pack, saved);
    ok(loaded.getUnit('occultist.1').position.x === 4, 'save restores unit on vacated tile');
    ok(!isBattlefieldUnitPresentV11(loaded.pack, loaded.scenarioId, loaded.getUnit('marauder.1')),
        'loaded ordinary corpse stays hidden');
}
function testSpecial(): void {
    const pack = clone(base) as any;
    pack.units.find((u: any) => u.id === 'marauder').remainOnDefeat = true;
    const battle = victim(pack); kill(battle);
    ok(isBattlefieldUnitPresentV11(battle.pack, battle.scenarioId, battle.getUnit('marauder.1')),
        'special unit remains on field');
    ok(!hasTile(battle), 'persistent defeated unit remains an obstacle');
    battle.execute('activate-special-red', b => b.beginActivation('occultist.1'));
    const move = new MovementSchedulerV11(battle).perform({kind:'move',actionId:'blocked-corpse',
        unitId:'occultist.1',destination:{x:4,y:2}});
    ok(move.result.status === 'rejected', 'scheduler rejects move onto retained special unit');
    // Even direct low-level entry cannot bypass collision contract.
    throws(() => { battle.execute('force-corpse-entry', b => {
        b.enterTile('occultist.1', {x:5,y:2}); // adjacent, legal first step
        b.enterTile('occultist.1', {x:4,y:2}); // adjacent, blocked ONLY by defeated special unit
    }); }, 'authority denies direct special corpse overlap');
    ok(battle.getUnit('occultist.1').position.x === 5 && battle.getUnit('occultist.1').position.y === 3,
        'failed direct step rolls back all positions');
    const saved = battle.snapshot();
    const loaded = AuthoritativeBattleV11.restore(battle.pack, saved);
    ok(!hasTile(loaded), 'saved special unit keeps obstacle after load');
    const overlap = clone(saved) as any;
    overlap.units.find((u: any) => u.unitId === 'occultist.1').position = {x:4,y:2};
    throws(() => { AuthoritativeBattleV11.restore(battle.pack, overlap); },
        'corrupted save cannot overlap living unit with special remnant');
}
function testInstanceOverrides(): void {
    const withOverride = clone(base) as any;
    withOverride.scenarios[0].units.find((u: any) => u.instanceId === 'marauder.1').remainOnDefeat = true;
    const a = victim(withOverride); kill(a);
    ok(isBattlefieldUnitPresentV11(a.pack,a.scenarioId,a.getUnit('marauder.1')),
        'scenario instance opt-in retains a normal template');
    const optOut = clone(base) as any;
    optOut.units.find((u: any) => u.id === 'marauder').remainOnDefeat = true;
    optOut.scenarios[0].units.find((u: any) => u.instanceId === 'marauder.1').remainOnDefeat = false;
    const b = victim(optOut); kill(b);
    ok(!isBattlefieldUnitPresentV11(b.pack,b.scenarioId,b.getUnit('marauder.1')),
        'scenario opt-out overrides special template');
    ok(hasTile(b),'scenario opt-out frees its tile');
}
function testOpposingTeam(): void {
    const pack = clone(base) as any;
    // Extend move budget only in the test so the dead enemy tile is reachable.
    pack.units.find((u: any) => u.id === 'guardian').stats.moveRange = 8;
    const battle = victim(pack);
    const canReach = (): boolean => new MovementSchedulerV11(battle).reachable('guardian.1')
        .some(t => t.destination.x === 4 && t.destination.y === 2);
    ok(!canReach(), 'living enemy blocks the opposing team');
    kill(battle);
    ok(canReach(), 'defeated ordinary enemy frees tile for opposing team');
    battle.execute('activate-opponent', b => b.beginActivation('guardian.1'));
    const moved = new MovementSchedulerV11(battle).perform({kind:'move',
        actionId:'advance-past-defeated-enemy',unitId:'guardian.1',destination:{x:4,y:2}});
    ok(moved.result.status === 'completed', 'opposing team moves into vacated enemy tile');
    ok(battle.getUnit('guardian.1').position.x === 4 &&
        battle.getUnit('guardian.1').position.y === 2, 'opponent arrives at defeated enemy location');
}
validatePack(); testOrdinary(); testSpecial(); testInstanceOverrides(); testOpposingTeam();
console.log('V11_DEFEAT_PRESENCE_OK',count);
