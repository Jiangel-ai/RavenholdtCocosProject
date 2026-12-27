/** E5/E6 module boundaries and live-state invariants. No Cocos dependency. */
import { AuthoritativeBattleV11 } from '../assets/scripts/Battle/Engine/V11';
import type { BattleContentPackV11, ReactionDefinitionV11 } from '../assets/scripts/Battle/Engine/V11';
import { ReactionTriggerIndexV11 } from '../assets/scripts/Battle/Engine/V11/reactions/ReactionTriggerIndex';
import { compareReactionExecutionV11, reactionStepTargetV11 } from '../assets/scripts/Battle/Engine/V11/reactions/ReactionExecutionPolicy';
import { collectReactionCandidatesV11 } from '../assets/scripts/Battle/Engine/V11/reactions/ReactionTriggerResolver';
import { terminalDefinitionsAtV11 } from '../assets/scripts/Battle/Engine/V11/terminal/TerminalEffectResolver';
import { terrainAffectsV11, advanceTerrainRoundDurationV11 } from '../assets/scripts/Battle/Engine/V11/terrain/TerrainEffectResolver';
declare function require(id: string): any;
const fs = require('fs');
const base: BattleContentPackV11 = JSON.parse(fs.readFileSync('assets/resources/v11packs/playtest-tactical.json', 'utf8'));
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
let count = 0;
function ok(v: unknown, description: string): void { if (!v) throw Error('E5/E6 FAIL: ' + description); count++; }
function eq(actual: unknown, expected: unknown, description: string): void {
    ok(JSON.stringify(actual) === JSON.stringify(expected), description + ': ' +
        JSON.stringify(actual) + ' != ' + JSON.stringify(expected));
}
// Index is declaration-only: it must never own mutable grants or snapshots.
const index = new ReactionTriggerIndexV11(base.reactions);
for (const def of base.reactions) {
    eq(index.get(def.id)?.id, def.id, 'reaction definition keyed by stable ID');
    ok(index.matches(def.id, def.trigger.window, def.trigger.eventType), 'matching declared trigger point');
}
ok(!index.matches('not-existing', 'after_step', 'hp.lost'), 'unknown definition absent');
const defender = base.reactions.find(r => r.id === 'retaliate')!;
const pack: any = copy(base);
pack.units.forEach((unit: any) => { unit.reactionIds = unit.id === 'guardian' ? ['retaliate'] : []; });
const battle = new AuthoritativeBattleV11(pack, 'scenario.v11-lab');
ok(index.hasActiveListener(battle, defender.trigger.window, defender.trigger.eventType),
    'live grant makes reaction point active');
const w = { window: defender.trigger.window, eventType: defender.trigger.eventType,
    sourceUnitId: 'marauder.1', targetUnitId: 'guardian.1', originReactionId: undefined,
    hpLost: 1, redirected: false, triggerEventId: 'test:reaction:trigger' };
const candidates = battle.execute('e5e6:candidate:scan', b =>
    collectReactionCandidatesV11(b, index, 'all', w, id => b.getUnit(id).position)).result;
ok(candidates.some(c => c.ownerUnitId === 'guardian.1' && c.definition.id === 'retaliate'),
    'candidate lookup sees current live grant');
const before = battle.snapshot();
const restored = AuthoritativeBattleV11.restore(pack, before);
eq(restored.execute('e5e6:candidate:restore', b =>
    collectReactionCandidatesV11(b, index, 'all', w, id => b.getUnit(id).position)).result
        .map(c => c.grantInstanceId),
    candidates.map(c => c.grantInstanceId), 'restore rebuilds active grant lookup without listeners');
// Death makes the grant inactive without any unsubscribe callback.
battle.execute('e5e6:kill-owner', b => b.damage({
    sourceUnitId: 'marauder.1', targetUnitId: 'guardian.1', channel: 'physical',
    scaling: { flat: 9999, stat: null, coefficientBp: 0 },
    defense: { stat: null, coefficientBp: 0 },
    flags: { canCrit: false, applyElementRelation: false, ignoreDefense: true,
        ignoreResistance: true, ignoreShield: true },
}));
ok(!index.hasActiveListener(battle, defender.trigger.window, defender.trigger.eventType),
    'dead reaction owner no longer contributes despite static index');
eq(battle.execute('e5e6:candidate:dead', b =>
    collectReactionCandidatesV11(b, index, 'all', w, id => b.getUnit(id).position)).result.length,
    0, 'dead owner cannot be a reaction candidate');
const t = (defender.steps.find(s => s.kind === 'damage') ?? defender.steps[0]);
eq(reactionStepTargetV11(t, 'guardian.1', 'marauder.1', 'guardian.1', 'after_step'),
    t.target === 'self' ? 'guardian.1' : 'marauder.1', 'after-hit reaction target policy');
const def: ReactionDefinitionV11 = defender;
const sample = candidates[0];
if (sample) {
    const guard = { ...sample, definition: { ...def, steps: [{ id: 'redirect', kind: 'attack.redirect' as const,
        timing: 'on_release' as const, target: 'self' as const }] } };
    ok(compareReactionExecutionV11(guard, sample, 'marauder.1', 'guardian.1',
        id => restored.getUnit(id).position) < 0, 'redirect always precedes normal reaction');
}
const template: any = { terminalEffects: [
    { id: 'death', trigger: 'on_death', kind: 'damage', amount: 5 },
    { id: 'kill', trigger: 'on_kill', kind: 'heal', amount: 2 },
] };
eq(terminalDefinitionsAtV11(template, 'unit.death').map(t => t.id), ['death'], 'death timing only');
eq(terminalDefinitionsAtV11(template, 'unit.kill').map(t => t.id), ['kill'], 'kill timing only');
const terrainDef = base.terrains!.find(d => d.id === 'terrain.frost')!;
const ground: any = { instanceId: 'effect-1', terrainId: terrainDef.id, position: { x: 1, y: 1 },
    sourceTeamId: 'blue', sourceUnitId: 'mage.1', remainingRounds: 2, eligibleFromRoundTick: 2 };
const original = copy(ground);
ok(terrainAffectsV11(terrainDef, ground, 'red'), 'frost affects enemies');
ok(!terrainAffectsV11(terrainDef, ground, 'blue'), 'frost excludes allies');
const changes: string[] = [];
const hooks = { onDurationChanged: (_: unknown, n: number) => { changes.push('duration:' + n); },
    onExpired: () => { changes.push('expired'); } };
eq(advanceTerrainRoundDurationV11([ground], 1, hooks)[0], ground,
    'new terrain cannot decrement before eligibility');
eq(changes, [], 'ineligible tick emits no changes');
eq(advanceTerrainRoundDurationV11([ground], 2, hooks)[0].remainingRounds, 1,
    'eligible round decrements duration');
eq(changes, ['duration:1'], 'duration event fires during step');
eq(advanceTerrainRoundDurationV11([{ ...ground, remainingRounds: 1 }], 3, hooks).length, 0,
    'expiry removes terrain');
eq(changes, ['duration:1', 'expired'], 'expiration event follows duration event');
eq(ground, original, 'pure terrain duration scheduler never mutates input');
console.log('V11_E5_E6_UNIT_TESTS_OK ' + count);
