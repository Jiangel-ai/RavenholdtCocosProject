/** E0 golden-master fixtures + E1-E4 invariants. Runs under Node without Cocos. */
import { ActionSchedulerV11, AuthoritativeBattleV11 } from '../assets/scripts/Battle/Engine/V11';
import type { BattleContentPackV11, BattleEventV11 } from '../assets/scripts/Battle/Engine/V11/Contracts';
import { evaluateBattleConditionsV11 } from '../assets/scripts/Battle/Engine/V11/conditions/ConditionEvaluator';
import { CombatTimingRegistryV11 } from '../assets/scripts/Battle/Engine/V11/triggers/CombatTimingRegistry';
import { TriggerDefinitionIndexV11 } from '../assets/scripts/Battle/Engine/V11/triggers/TriggerDefinitionIndex';
import { EffectTriggerResolverV11 } from '../assets/scripts/Battle/Engine/V11/triggers/EffectTriggerResolver';
declare function require(id: string): any;
declare const process: { argv: string[] };
const fs = require('fs');
const crypto = require('crypto');
const base: BattleContentPackV11 = JSON.parse(fs.readFileSync('assets/resources/v11packs/playtest-tactical.json', 'utf8'));
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
let checks = 0;
function assert(value: unknown, label: string): void { if (!value) throw Error('E0-E4 FAIL: ' + label); checks++; }
function eq(a: unknown, b: unknown, label: string): void {
    assert(JSON.stringify(a) === JSON.stringify(b), label + '\nactual ' + JSON.stringify(a) + '\nexpected ' + JSON.stringify(b));
}
function fixture(): any {
    const p = clone(base) as any;
    const scenario = p.scenarios[0];
    scenario.blocked = []; scenario.interactables = []; scenario.terrainEffects = [];
    scenario.units.find((u: any) => u.instanceId === 'guardian.1').position = { x: 3, y: 2 };
    scenario.units.find((u: any) => u.instanceId === 'marauder.1').position = { x: 4, y: 2 };
    scenario.units.find((u: any) => u.instanceId === 'mage.1').position = { x: 0, y: 0 };
    scenario.units.find((u: any) => u.instanceId === 'occultist.1').position = { x: 4, y: 3 };
    scenario.deployment.allowedTiles = [{ x: 3, y: 2 }, { x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 0 }];
    return p;
}
function sha(value: unknown): string { return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
function summaries(events: readonly BattleEventV11[]): string[] {
    return events.map(e => e.type); // include every event, including passive, reaction, and expiry
}
function goldenScenarios(): Record<string, unknown> {
    const p = fixture();
    // Three real, independent, correctly typed status definitions, on one holder.
    for (const [id, channel, amount] of [
        ['e0.poison', 'blood', 8], ['e0.burn', 'fire', 12], ['e0.bleed', 'physical', 5],
    ] as const) {
        const effect = clone(p.effects.find((e: any) => e.id === 'poison_effect'));
        effect.id = id;
        effect.triggers[0].steps[0].damage.channel = channel;
        effect.triggers[0].steps[0].damage.scaling.flat = amount;
        p.effects.push(effect);
    }
    const battle = new AuthoritativeBattleV11(p, 'scenario.v11-lab');
    const scheduler = new ActionSchedulerV11(battle);
    const source = { kind: 'unit' as const, contentId: 'e0.fixture', casterUnitId: 'occultist.1', sourceInstanceId: 'fixture' };
    const applications = battle.execute('e0:apply', b => {
        for (const effectId of ['e0.poison', 'e0.burn', 'e0.bleed']) {
            b.applyEffect({ targetUnitId: 'guardian.1', effectId, source });
        }
    });
    const before = battle.snapshot();
    scheduler.beginActivation('guardian.1', 'e0:begin');
    const action = scheduler.perform({ kind: 'cast', actionId: 'e0:slash', unitId: 'guardian.1',
        skillId: 'slash', target: { kind: 'unit', unitId: 'marauder.1' } });
    const afterAction = battle.snapshot();
    const activation = scheduler.finishActivation('guardian.1', 'e0:standby');
    const afterActivation = battle.snapshot();
    battle.execute('e0:round', b => b.finishRound());
    const final = battle.snapshot();
    eq(AuthoritativeBattleV11.restore(p, final).snapshot(), final, 'E0 end-state restoration matches');
    const p2 = fixture();
    const guard = p2.scenarios[0].units.find((u: any) => u.instanceId === 'occultist.1');
    guard.hp = 5;
    p2.units.find((u: any) => u.id === 'occultist').reactionIds = ['intercept'];
    const b2 = new AuthoritativeBattleV11(p2, 'scenario.v11-lab');
    const s2 = new ActionSchedulerV11(b2);
    s2.beginActivation('guardian.1', 'e0:guard:begin');
    const guardAction = s2.perform({ kind: 'cast', actionId: 'e0:guard:triple', unitId: 'guardian.1',
        skillId: 'triple', target: { kind: 'unit', unitId: 'marauder.1' } });
    const guardSnapshot = b2.snapshot();
    return {
        triple_status: {
            applicationEvents: summaries(applications.transaction.emittedEvents),
            before: sha(before),
            actionStatus: action.result,
            actionEvents: summaries(action.transaction!.emittedEvents),
            afterAction: sha(afterAction),
            activationEvents: summaries(activation.emittedEvents),
            afterActivation: sha(afterActivation),
            final: sha(final),
            remaining: battle.getUnit('guardian.1').effects.map(e => [e.effectId, e.remainingDuration]),
        },
        guarded_multi_hit: {
            actionStatus: guardAction.result,
            actionEvents: summaries(guardAction.transaction!.emittedEvents),
            snapshot: sha(guardSnapshot),
            hp: b2.getUnits().map(u => [u.unitId, u.hp]),
        },
    };
}

function conditionsAndRegistry(): void {
    const core = new AuthoritativeBattleV11(base, 'scenario.v11-lab');
    assert(evaluateBattleConditionsV11(core, [{ kind: 'unit.element', identity: 'base', element: 'holy' }],
        'guardian.1', 0), 'shared elemental condition');
    assert(evaluateBattleConditionsV11(core, [{ kind: 'damage.hp_lost', minAmount: 7 }],
        'guardian.1', 7), 'shared damage threshold passes equal');
    assert(!evaluateBattleConditionsV11(core, [{ kind: 'damage.hp_lost', minAmount: 7 }],
        'guardian.1', 6), 'shared damage threshold fails below');
    assert(!evaluateBattleConditionsV11(core, [{ kind: 'target.has_effect_tag', tag: 'poison' }],
        'guardian.1', 0), 'tag condition absent before application');
    const tag = base.effects.find(e => e.id === 'poison_effect')!.tags[0];
    core.execute('e0:tag', b => b.applyEffect({ targetUnitId: 'guardian.1', effectId: 'poison_effect',
        source: { kind: 'unit', contentId: 'e0', casterUnitId: 'occultist.1', sourceInstanceId: 'e0' } }));
    assert(evaluateBattleConditionsV11(core, [{ kind: 'target.has_effect_tag', tag }],
        'guardian.1', 0), 'tag condition true with live effect');
    const registry = new CombatTimingRegistryV11();
    eq(registry.list().map(t => t.id), ['holder.action_end', 'holder.activation_end', 'round.end',
        'unit.damaged', 'effect.applied', 'effect.removed'], 'six built-in timings stable');
    const extended = registry.withTiming({ id: 'movement.before_leave', scope: 'tile', phase: 'before',
        ordering: 'rule_specific', deathPolicy: 'stop' });
    assert(extended.has('movement.before_leave') && !registry.has('movement.before_leave'),
        'new timing is opt-in and cannot mutate existing catalog');
    let error = false;
    try { extended.withTiming({ id: 'movement.before_leave', scope: 'tile', phase: 'before',
        ordering: 'rule_specific', deathPolicy: 'stop' }); } catch { error = true; }
    assert(error, 'duplicate timing rejected');
    const index = new TriggerDefinitionIndexV11(base.effects, base.sourceEffects);
    assert(index.hasEffect('poison_effect', 'holder.action_end'), 'poison indexed for holder action end');
    assert(!index.hasEffect('poison_effect', 'round.end'), 'poison absent from unrelated clock');
    const resolver = new EffectTriggerResolverV11(index);
    let count = 0;
    let valid = true;
    resolver.effect('poison_effect', 'holder.action_end', {
        conditionsMet: () => true,
        execute: () => { count++; valid = false; },
        stillValid: () => valid,
    });
    eq(count, 1, 'index resolves active definition without attaching JS event listeners');
    resolver.effect('poison_effect', 'round.end', { conditionsMet: () => true,
        execute: () => count++ });
    eq(count, 1, 'unrelated timing never dispatches');
    const state = core.snapshot();
    error = false;
    try { core.execute('e0:rollback', b => { b.applyEffect({ targetUnitId: 'mage.1', effectId: 'poison_effect',
        source: { kind: 'unit', contentId: 'e0', casterUnitId: 'occultist.1', sourceInstanceId: 'e0.rollback' } });
        throw Error('test forced rollback'); }); } catch { error = true; }
    assert(error && JSON.stringify(core.snapshot()) === JSON.stringify(state),
        'authoritative rollback includes instances and event history, derived index remains static');
    eq(AuthoritativeBattleV11.restore(base, core.snapshot()).snapshot(), core.snapshot(),
        'restore rebuilds definition index independently of save protocol');
}

function clockOrderingAndDeath(): void {
    const p = fixture();
    const poison = clone(p.effects.find((effect: any) => effect.id === 'poison_effect')) as any;
    poison.id = 'e0.duration.short';
    poison.duration.value = 1;
    const next = clone(poison);
    next.id = 'e0.duration.second';
    p.effects.push(poison, next);
    const core = new AuthoritativeBattleV11(p, 'scenario.v11-lab');
    const source = { kind: 'unit' as const, contentId: 'e0', casterUnitId: 'occultist.1', sourceInstanceId: 'clock' };
    core.execute('e0:apply-two', b => {
        b.applyEffect({ targetUnitId: 'guardian.1', effectId: 'e0.duration.short', source });
        b.applyEffect({ targetUnitId: 'guardian.1', effectId: 'e0.duration.second', source });
    });
    const tx = core.execute('e0:clock-two', b => {
        b.beginAction('guardian.1');
        b.finishAction('guardian.1');
    }).transaction;
    const events = tx.emittedEvents.map(e => e.type);
    const damage1 = events.indexOf('damage.applied');
    const expire1 = events.indexOf('effect.removed');
    const damage2 = events.indexOf('damage.applied', damage1 + 1);
    assert(damage1 >= 0 && expire1 > damage1 && damage2 > expire1,
        'first effect expiry and triggered children settle before next status trigger');
    eq(core.getUnit('guardian.1').effects.length, 0, 'both one-tick statuses expired');
    const beforeActivation = core.snapshot();
    core.execute('e0:activate-only', b => { b.beginActivation('guardian.1'); b.finishActivation('guardian.1'); });
    eq(core.getUnit('guardian.1').actionEnds, 1, 'standby alone does not create a holder action end');
    assert(core.snapshot().revision > beforeActivation.revision, 'activation is a distinct transaction');

    // Status created by a status trigger never joins the currently enumerated clock snapshot.
    const p2 = fixture();
    const spawn = clone(p2.effects.find((effect: any) => effect.id === 'poison_effect')) as any;
    spawn.id = 'e0.spawn.poison';
    spawn.triggers = [{ eventType: 'holder.action_end', conditions: [], steps: [{
        id: 'e0.spawn.poison.step', kind: 'effect.apply', timing: 'on_release', target: 'self', effectId: 'poison_effect',
    }] }];
    p2.effects.push(spawn);
    const b2 = new AuthoritativeBattleV11(p2, 'scenario.v11-lab');
    b2.execute('e0:spawn-apply', b => b.applyEffect({ targetUnitId: 'guardian.1',
        effectId: 'e0.spawn.poison', source }));
    const hpBefore = b2.getUnit('guardian.1').hp;
    b2.execute('e0:spawn-clock', b => { b.beginAction('guardian.1'); b.finishAction('guardian.1'); });
    eq(b2.getUnit('guardian.1').hp, hpBefore, 'newly applied poison does not tick in same action end');
    assert(b2.getUnit('guardian.1').effects.some(e => e.effectId === 'poison_effect'),
        'new effect is present after spawn trigger');

    const p3 = fixture();
    p3.scenarios[0].units.find((u: any) => u.instanceId === 'guardian.1').hp = 15;
    for (const [id, amount] of [['e0.lethal.first', 8], ['e0.lethal.second', 12],
        ['e0.lethal.third', 5]] as const) {
        const effect = clone(p3.effects.find((e: any) => e.id === 'poison_effect')) as any;
        effect.id = id;
        effect.triggers[0].steps[0].id = id + '.tick';
        effect.triggers[0].steps[0].damage.scaling.flat = amount;
        effect.triggers[0].steps[0].damage.flags.ignoreResistance = true;
        effect.triggers[0].steps[0].damage.flags.ignoreShield = true;
        p3.effects.push(effect);
    }
    const b3 = new AuthoritativeBattleV11(p3, 'scenario.v11-lab');
    b3.execute('e0:death-seed', b => {
        for (const effectId of ['e0.lethal.first', 'e0.lethal.second', 'e0.lethal.third'])
            b.applyEffect({ targetUnitId: 'guardian.1', effectId, source });
    });
    const outcome = b3.execute('e0:death-clock', b => { b.beginAction('guardian.1'); b.finishAction('guardian.1'); });
    const hits = outcome.transaction.emittedEvents.filter(e => e.type === 'damage.applied');
    eq(hits.length, 2, 'third independent DOT does not execute after second DOT kills holder');
    eq(b3.getUnit('guardian.1').hp, 0, 'lethal second DOT clamps holder HP to zero');
    eq(outcome.transaction.emittedEvents.filter(e => e.type === 'unit.died').length, 1,
        'single death event despite three pending DOT instances');
    eq(b3.getUnit('guardian.1').effects.length, 0, 'death removes all remaining effect instances');

    const p4 = fixture();
    const activation = clone(p4.effects.find((e: any) => e.id === 'poison_effect')) as any;
    activation.id = 'e0.activation.heal';
    activation.duration.clock = 'holder_activation_end';
    activation.triggers = [{ eventType: 'holder.activation_end', conditions: [], steps: [{
        id: 'activation.heal', timing: 'on_release', target: 'self', kind: 'heal',
        flat: 6, stat: null, coefficientBp: 0,
    }] }];
    p4.effects.push(activation);
    p4.scenarios[0].units.find((u: any) => u.instanceId === 'guardian.1').hp = 60;
    const b4 = new AuthoritativeBattleV11(p4, 'scenario.v11-lab');
    b4.execute('e0:activation-apply', b => b.applyEffect({ targetUnitId: 'guardian.1',
        effectId: activation.id, source }));
    b4.execute('e0:action-only', b => { b.beginAction('guardian.1'); b.finishAction('guardian.1'); });
    eq(b4.getUnit('guardian.1').hp, 60, 'action end does not trigger activation-only healing');
    b4.execute('e0:activation-end', b => { b.beginActivation('guardian.1'); b.finishActivation('guardian.1'); });
    eq(b4.getUnit('guardian.1').hp, 66, 'activation end triggers its own status effect');
    eq(b4.getUnit('guardian.1').effects.length, 1, 'next_eligible defers first duration decrement');
    b4.execute('e0:activation-end-again', b => { b.beginActivation('guardian.1'); b.finishActivation('guardian.1'); });
    eq(b4.getUnit('guardian.1').hp, 72, 'second activation heals again');
    eq(b4.getUnit('guardian.1').effects.length, 0, 'activation-duration effect expires at next eligible clock');

}

conditionsAndRegistry();
clockOrderingAndDeath();

const actual = goldenScenarios();
const path = 'tests/fixtures/v11-e0-combat-golden.json';
if (process.argv.includes('--record-golden')) {
    fs.mkdirSync('tests/fixtures', { recursive: true });
    fs.writeFileSync(path, JSON.stringify(actual, null, 2) + '\n');
    console.log('V11_E0_GOLDEN_RECORDED', path);
} else {
    const expected = JSON.parse(fs.readFileSync(path, 'utf8'));
    eq(actual, expected, 'E0 deterministic golden master, events, rolls, snapshot and guard termination');
    console.log('V11_E0_E4_TESTS_OK', checks);
}
