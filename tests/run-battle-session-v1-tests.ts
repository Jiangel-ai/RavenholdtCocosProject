import { TacticalPlaytestControllerV11 } from '../assets/scripts/Battle/Engine/V11/TacticalPlaytestController';
import { TacticalV11SessionAdapter } from '../assets/scripts/Battle/Session/TacticalV11SessionAdapter';
import { BattleEventJournal } from '../assets/scripts/Battle/Session/BattleEventJournal';
import { skillBlockReason } from '../assets/scripts/BattleView/common/TacticalSharedFormatters';
import type { BattleEventV11 } from '../assets/scripts/Battle/Engine/V11/Contracts';
import type { BattleSessionUpdate } from '../assets/scripts/Battle/Session/contracts/BattleSessionTypes';
declare function require(id: string): any;
declare const process: { exitCode?: number };
const fs = require('fs');
const pack = JSON.parse(fs.readFileSync('assets/resources/v11packs/playtest-tactical.json', 'utf8'));
let assertions = 0;
function ok(value: unknown, message: string): void { if (!value) throw Error('FAIL ' + message); assertions++; }
function eq(actual: unknown, expected: unknown, message: string): void {
    ok(JSON.stringify(actual) === JSON.stringify(expected), message + ': expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
}
function make(sessionId: string): { host: TacticalPlaytestControllerV11; session: TacticalV11SessionAdapter } {
    const host = new TacticalPlaytestControllerV11(pack, 'scenario.v11-lab');
    host.deployment.equip('mage.1', 'frost_field', 1);
    return { host, session: new TacticalV11SessionAdapter(host, { sessionId }) };
}
async function run(): Promise<void> {
    const { host, session } = make('test:session:v1');
    const updates: BattleSessionUpdate[] = [];
    const unsubscribe = session.subscribe(update => updates.push(update));
    const started = await session.startBattle();
    eq(started.phase, 'player', 'startBattle publishes player phase');
    eq(started.units.length, 4, 'read model contains all battle units');
    const mageReadModel = started.units.find(unit => unit.unitId === 'mage.1')!;
    ok(mageReadModel.skills.some(skill => skill.skillId === 'frost_field' && typeof skill.blockReason === 'string'),
        'read model projects skill usability without exposing engine permission queries');
    for (const row of mageReadModel.skills) {
        const definition = pack.skills.find((skill: any) => skill.id === row.skillId);
        if (definition) eq(row.blockReason, skillBlockReason(host, 'mage.1', definition),
            'read-model skill availability matches existing V11 UI projection for ' + row.skillId);
    }
    ok(Object.isFrozen(started) && Object.isFrozen(started.units) && Object.isFrozen(started.units[0]),
        'read model is deeply immutable');
    const hpBeforeMutation = host.getUnit('mage.1')!.hp;
    try { (started.units[0] as any).hp = -999; } catch { /* frozen DTO mutation is expected to fail */ }
    eq(host.getUnit('mage.1')!.hp, hpBeforeMutation, 'DTO mutation cannot modify authoritative unit');
    ok(!JSON.stringify(started).includes('AuthoritativeBattleV11') && !JSON.stringify(started).includes('TacticalDraftV11'),
        'read model contains no engine instance or draft');

    const beforePreview = host.save();
    const intent = { kind: 'cast' as const, unitId: 'mage.1', skillId: 'frost_field',
        target: { kind: 'tile' as const, x: 3, y: 2 } };
    const preview1 = await session.preview(intent);
    const preview2 = await session.preview(intent);
    ok(preview1.valid, 'valid V11 preview is accepted by Session');
    ok(preview1.reactionSummary !== undefined && typeof preview1.reactionSummary.evadeCount === 'number',
        'preview exposes detached reaction summary for presentation without leaking transaction events');
    eq(preview1.forecast?.terrain.length, 5, 'forecast projects five terrain changes');
    eq(preview1.forecast?.hp, preview2.forecast?.hp, 'same input has deterministic HP forecast');
    eq(preview1.forecast?.terrain, preview2.forecast?.terrain, 'same input has deterministic terrain forecast');
    eq(host.save(), beforePreview, 'preview does not mutate authoritative save');
    ok(!JSON.stringify(preview1).includes('transaction') && !JSON.stringify(preview1).includes('emittedEvents'),
        'preview DTO does not leak detached transactions or preview events');
    eq(updates.filter(row => row.kind === 'events').length, 1, 'preview does not publish combat events');

    const receipt = await session.commit(preview1.previewId);
    ok(receipt.accepted && receipt.status === 'committed', 'preview token commits once');
    ok(!!receipt.eventBatch, 'commit emits an event batch');
    const batch = receipt.eventBatch!;
    ok(batch.engineEvents.length > 0, 'commit batch contains authoritative V11 events');
    const sequences = batch.engineEvents.map(event => event.sequence);
    eq(sequences, [...sequences].sort((a, b) => a - b), 'engine event order is preserved');
    eq(new Set(batch.engineEvents.map(event => event.eventId)).size, batch.engineEvents.length, 'event IDs are unique');
    eq(receipt.readModel.lastEventSequence, Math.max(...sequences), 'event cursor uses max event sequence');
    ok(receipt.readModel.engineSequence >= receipt.readModel.lastEventSequence,
        'engine global sequence remains separate from event cursor');
    ok(batch.engineEvents.some(event => event.type === 'terrain.changed'), 'terrain event reaches the journal');
    ok(batch.engineEvents.some(event => event.type === 'damage.applied'), 'damage event reaches the journal');
    eq((await session.commit(preview1.previewId)).status, 'stale', 'consumed preview token cannot be reused');
    eq((await session.commit(preview2.previewId)).status, 'stale', 'older preview token becomes stale after commit');

    const replayUpdates: BattleSessionUpdate[] = [];
    const unsubscribeReplay = session.subscribe(update => replayUpdates.push(update), { afterEventSequence: 0 });
    const replay = replayUpdates.find(row => row.kind === 'events' && row.batch.replay);
    ok(!!replay && replay.kind === 'events' && replay.batch.engineEvents.length === batch.engineEvents.length,
        'event cursor subscription can replay committed V11 events');
    unsubscribeReplay();

    const cancel = await session.preview({ kind: 'move', unitId: 'mage.1', destination: { x: 2, y: 2 } });
    session.cancelPreview(cancel.previewId);
    eq((await session.commit(cancel.previewId)).status, 'stale', 'cancelled preview cannot commit');

    const end = await session.endActivation('mage.1');
    ok(end.accepted && end.status === 'committed', 'endActivation delegates to existing V11 endHero flow');
    eq(end.readModel.activeUnitId, null, 'endActivation releases active unit lock');
    ok(updates.some(row => row.kind === 'events'), 'subscribers receive committed event batches');
    ok(updates.some(row => row.kind === 'state'), 'subscribers receive immutable state updates');
    unsubscribe();
    session.dispose();

    // Ravenholdt V35 basic attacks are not stored in equippedSkillIds; they remain available by contract.
    const storyPack = JSON.parse(fs.readFileSync('assets/resources/v11packs/story-battles.json', 'utf8'));
    const storyHost = new TacticalPlaytestControllerV11(storyPack, 'story.0-1');
    const storySession = new TacticalV11SessionAdapter(storyHost, { sessionId: 'test:session:v35-basic' });
    const storyReadModel = await storySession.startBattle();
    const lornReadModel = storyReadModel.units.find(unit => unit.unitId === 'story.0-1.lorn')!;
    ok(lornReadModel.skills.some(skill => skill.skillId === 'rh.basic.lorn' && skill.isBasicAttack && skill.isEquipped),
        'V35 basic attack is projected as equipped even when excluded from equippedSkillIds');
    storySession.dispose();

    let disposedError = false;
    try { session.getReadModel(); } catch { disposedError = true; }
    ok(disposedError, 'disposed session rejects further access');

    const first = make('determinism:first');
    const second = make('determinism:second');
    await first.session.startBattle();
    await second.session.startBattle();
    const p1 = await first.session.preview(intent);
    const p2 = await second.session.preview(intent);
    eq(p1.forecast, p2.forecast, 'independent identical sessions produce identical previews');
    const c1 = await first.session.commit(p1.previewId);
    const c2 = await second.session.commit(p2.previewId);
    ok(c1.accepted && c2.accepted, 'identical sessions both commit');
    eq(first.host.battle!.snapshot(), second.host.battle!.snapshot(), 'identical intent produces identical authoritative result');
    first.session.dispose(); second.session.dispose();

    // V11 sequence is shared by Changes and Events. A Change-only sequence gap must not skip the next event.
    const journal = new BattleEventJournal('journal:cursor');
    const e2: BattleEventV11 = { eventId: 'event-2', sequence: 2, rootActionId: 'root-1', triggerDepth: 0,
        type: 'action.finished', payload: { actionId: 'action-1', status: 'completed' } };
    const e5: BattleEventV11 = { eventId: 'event-5', sequence: 5, rootActionId: 'root-2', triggerDepth: 0,
        type: 'action.finished', payload: { actionId: 'action-2', status: 'completed' } };
    const e8: BattleEventV11 = { eventId: 'event-8', sequence: 8, rootActionId: 'root-3', triggerDepth: 0,
        type: 'action.finished', payload: { actionId: 'action-3', status: 'completed' } };
    const j1 = journal.append([e2], [], 1)!;
    const j2 = journal.append([e2, e5], [], 2)!;
    eq(j1.engineEvents.map(event => event.sequence), [2], 'first journal batch accepts event sequence 2');
    eq(j2.engineEvents.map(event => event.sequence), [5], 'duplicate event is removed and later event sequence 5 is not skipped');
    eq(journal.lastEventSequence, 5, 'journal cursor tracks max event sequence, not global change sequence');
    const lifecycle = journal.append([e2, e5], [{ type: 'battle.started', payload: { scenarioId: 'scenario.v11-lab' } }], 2)!;
    eq(lifecycle.engineEvents.length, 0, 'lifecycle-only batch does not fabricate engine events');
    eq(lifecycle.sessionEvents[0].sequence, 1, 'session lifecycle has its own sequence space');
    eq(journal.lastEventSequence, 5, 'lifecycle sequence does not advance engine event cursor');
    let listenerTwoCalls = 0;
    journal.subscribe(() => { throw Error('intentional listener failure'); });
    journal.subscribe(() => { listenerTwoCalls++; });
    const j3 = journal.append([e8], [], 3)!;
    journal.publish(j3);
    eq(listenerTwoCalls, 1, 'listener exception does not block other subscribers');
    const replayed: number[] = [];
    journal.subscribe(batch => replayed.push(...batch.engineEvents.map(event => event.sequence)), 2);
    eq(replayed, [5, 8], 'journal replay resumes strictly after supplied event cursor');
    journal.dispose();

    console.log('BATTLE_SESSION_V1_OK assertions=' + assertions);
}
run().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
