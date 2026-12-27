import { ActionSchedulerV11, AuthoritativeBattleV11, TacticalPlaytestControllerV11 } from '../assets/scripts/Battle/Engine/V11';
import { potentialReactionsV11 } from '../assets/scripts/Battle/Engine/V11/ReactionCandidatePreview';
import { createTacticalTagRegistryV11, TagRegistryV11 } from '../assets/scripts/Battle/Engine/V11/TagRegistry';
import { compareSpatialReactionsV11 } from '../assets/scripts/Battle/Engine/V11/ReactionScheduler';
import type { BattleContentPackV11 } from '../assets/scripts/Battle/Engine/V11/Contracts';
declare function require(name: string): any;
const fs = require('fs');
const base: BattleContentPackV11 = JSON.parse(fs.readFileSync('assets/resources/v11packs/playtest-tactical.json','utf8'));
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
let assertions = 0;
function ok(value: unknown, name: string): void { if (!value) throw Error('FAIL ' + name); assertions++; }
function eq(a: unknown, b: unknown, name: string): void {
    ok(JSON.stringify(a) === JSON.stringify(b), name + ': ' + JSON.stringify(a) + ' != ' + JSON.stringify(b));
}
function fixture(): any {
    const p = copy(base) as any;
    const sc = p.scenarios[0];
    sc.blocked = []; sc.terrainEffects = []; sc.interactables = [];
    sc.units.find((u: any) => u.instanceId === 'guardian.1').position = {x:3,y:2};
    sc.units.find((u: any) => u.instanceId === 'marauder.1').position = {x:4,y:2};
    sc.units.find((u: any) => u.instanceId === 'mage.1').position = {x:0,y:0};
    sc.units.find((u: any) => u.instanceId === 'occultist.1').position = {x:4,y:3};
    sc.deployment.allowedTiles = [{x:3,y:2},{x:0,y:0},{x:0,y:1},{x:1,y:0}];
    return p;
}
function cast(pack: any, skillId='triple') {
    const battle = new AuthoritativeBattleV11(pack, 'scenario.v11-lab');
    const scheduler = new ActionSchedulerV11(battle);
    scheduler.beginActivation('guardian.1','activate');
    const action = scheduler.perform({kind:'cast', actionId:'cast', unitId:'guardian.1', skillId,
        target:{kind:'unit',unitId:'marauder.1'}});
    return {battle, action};
}
function testGuardSequence(): void {
    const p = fixture();
    const guard = p.scenarios[0].units.find((u: any) => u.instanceId === 'occultist.1');
    guard.hp = 5;
    p.units.find((u: any) => u.id === 'occultist').reactionIds = ['intercept'];
    const {battle, action} = cast(p);
    eq(action.result.status,'terminated','guard death terminates multi-hit cast');
    eq(action.result.reasonCode,'guard_killed','explicit guard killed reason');
    eq(battle.getUnit('marauder.1').hp,120,'original victim unharmed after guard death');
    eq(battle.getUnit('occultist.1').hp,0,'guard absorbs first hit and dies');
    const damage = action.transaction!.emittedEvents.filter(e => e.type === 'damage.applied');
    eq(damage.filter(e => e.type === 'damage.applied' && e.payload.sourceUnitId === 'guardian.1').length,
        1,'remaining hit segments cancelled');
    ok(!action.transaction!.emittedEvents.some(e => e.type === 'skill.step.resolved' && e.payload.stepId === 'cut2'),
        'second attack segment never resolves');
    eq(AuthoritativeBattleV11.restore(p,battle.snapshot()).snapshot(),battle.snapshot(),
        'guard death snapshot deterministic');
}
function testGuardSearch(): void {
    const p = fixture();
    p.units.find((u: any) => u.id === 'occultist').reactionIds = ['intercept'];
    p.scenarios[0].units.find((u: any) => u.instanceId === 'occultist.1').position = {x:4,y:1}; // north
    p.scenarios[0].units.push({...copy(p.scenarios[0].units.find((u: any) => u.instanceId === 'occultist.1')),
        instanceId:'occultist.2',position:{x:5,y:2}}); // east
    const {battle,action}=cast(p,'slash');
    const activeDamage = action.transaction!.emittedEvents.filter(e => e.type === 'damage.applied' &&
        e.payload.sourceUnitId === 'guardian.1');
    eq(activeDamage.length,1,'single hit committed');
    eq((activeDamage[0] as any).payload.targetUnitId,'occultist.1','north first at equal distance');
    eq(battle.getUnit('occultist.2').hp,104,'second guard not chosen');
    eq(battle.getUnit('marauder.1').hp,120,'original target protected');
    const intercepted = action.transaction!.emittedEvents.filter(e => e.type === 'reaction.intercepted');
    eq(intercepted.length,1,'interception happens once for entire attack');
    eq((intercepted[0] as any).payload.virtualPosition,{x:4,y:2},'guard uses protected tile as virtual combat location');
    eq(battle.getUnit('occultist.1').position,{x:4,y:1},'guard real grid tile is never overwritten');
    ok(compareSpatialReactionsV11({x:4,y:1,id:'north'},{x:5,y:2,id:'east'},
        {x:4,y:2})<0,'north precedes east clockwise');
    ok(compareSpatialReactionsV11({x:5,y:2,id:'east'},{x:4,y:3,id:'south'},
        {x:4,y:2})<0,'east precedes south clockwise');
}
function testAssistChain(): void {
    const p = fixture();
    p.units.find((u: any) => u.id === 'occultist').reactionIds = ['assist_counter'];
    p.scenarios[0].units.find((u: any) => u.instanceId === 'occultist.1').position = {x:4,y:1};
    p.scenarios[0].units.push({...copy(p.scenarios[0].units.find((u: any) => u.instanceId === 'occultist.1')),
        instanceId:'occultist.2',position:{x:5,y:2}});
    const {battle,action}=cast(p,'slash');
    const executed = action.transaction!.emittedEvents.filter(e => e.type === 'reaction.executed')
        .map(e => e.type === 'reaction.executed' ? [e.payload.reactionId,e.payload.ownerUnitId] : []);
    eq(executed,[['retaliate','marauder.1'],['assist_counter','occultist.1'],
        ['assist_counter','occultist.2']],'direct counter then all assists in clockwise order');
    ok(battle.getUnit('guardian.1').hp<145,'assists damage the attacker, not their ally');
    eq(battle.getUnit('marauder.1').hp<120,true,'defender took active damage');
}
function testGuardCounterAndAssists(): void {
    const p = fixture();
    p.units.find((u: any) => u.id === 'occultist').reactionIds = ['intercept','retaliate'];
    const scout = copy(p.units.find((u: any) => u.id === 'occultist'));
    scout.id = 'scout_assist'; scout.reactionIds = ['assist_counter'];
    p.units.push(scout);
    const original = p.scenarios[0].units.find((u: any) => u.instanceId === 'occultist.1');
    p.scenarios[0].units.push({...copy(original),instanceId:'scout.1',templateId:'scout_assist',
        position:{x:4,y:1}});
    p.scenarios[0].units.push({...copy(original),instanceId:'scout.2',templateId:'scout_assist',
        position:{x:5,y:2}});
    const {battle,action}=cast(p,'slash');
    const executed = action.transaction!.emittedEvents.filter(e => e.type === 'reaction.executed')
        .map(e => e.type === 'reaction.executed' ? [e.payload.reactionId,e.payload.ownerUnitId] : []);
    eq(executed,[['intercept','occultist.1'],['retaliate','occultist.1'],
        ['assist_counter','scout.1'],['assist_counter','scout.2']],
        'guard intercept, direct counter, then every eligible ally assist in clockwise order');
    eq(battle.getUnit('marauder.1').hp,120,'guard leaves original target unharmed');
    eq(battle.getUnit('occultist.1').position,{x:4,y:3},'guard returns to authoritative position');
}
function testAttackerDies(): void {
    const p = fixture();
    p.scenarios[0].units.find((u: any) => u.instanceId === 'guardian.1').hp = 1;
    p.units.find((u: any) => u.id === 'marauder').reactionIds = ['thorn_reflect'];
    p.units.find((u: any) => u.id === 'occultist').reactionIds = [];
    const {battle,action}=cast(p);
    eq(action.result.status,'terminated','reflection kills attacker and terminates cast');
    eq(action.result.reasonCode,'caster_dead','attacker death reason');
    eq(battle.getUnit('guardian.1').hp,0,'fixed reflect is lethal');
    const hits = action.transaction!.emittedEvents.filter(e => e.type === 'damage.applied' &&
        e.payload.sourceUnitId === 'guardian.1');
    eq(hits.length,1,'attacker cannot execute second or third hit after death');
    ok(action.transaction!.emittedEvents.some(e => e.type === 'unit.died' && e.payload.targetUnitId === 'guardian.1'),
        'death event is still committed');
    eq(AuthoritativeBattleV11.restore(p,battle.snapshot()).snapshot(),battle.snapshot(),
        'reflected death snapshot stable');
}
function testTerminalEffects(): void {
    const p = fixture();
    p.units.find((u: any) => u.id === 'occultist').reactionIds = ['intercept'];
    p.units.find((u: any) => u.id === 'occultist').terminalEffects = [
        {id:'death_backlash',trigger:'on_death',kind:'damage',amount:200}];
    p.scenarios[0].units.find((u: any) => u.instanceId === 'occultist.1').hp = 2;
    const {battle,action}=cast(p);
    eq(battle.getUnit('guardian.1').hp,0,'guard death backlash kills attacker');
    eq(action.result.reasonCode,'caster_dead','attacker death takes precedence over guard death');
    eq(action.transaction!.emittedEvents.filter(e => e.type === 'damage.applied' &&
        e.payload.sourceUnitId === 'guardian.1').length,1,'terminal backlash never resumes later hits');
    ok(action.transaction!.emittedEvents.some(e => e.type === 'terminal.effect.triggered' &&
        e.payload.effectId === 'death_backlash'),'death-triggered exception executes');
    const healed = fixture();
    healed.units.find((u: any) => u.id === 'occultist').reactionIds = ['intercept'];
    healed.units.find((u: any) => u.id === 'guardian').terminalEffects = [
        {id:'kill_heal',trigger:'on_kill',kind:'heal',amount:20}];
    healed.scenarios[0].units.find((u: any) => u.instanceId === 'occultist.1').hp = 2;
    healed.scenarios[0].units.find((u: any) => u.instanceId === 'guardian.1').hp = 70;
    const outcome=cast(healed);
    eq(outcome.battle.getUnit('guardian.1').hp,90,'kill-triggered healing survives guard termination');
    ok(outcome.action.transaction!.emittedEvents.some(e => e.type === 'terminal.effect.triggered' &&
        e.payload.effectId === 'kill_heal'),'kill-triggered exception executes');
}
function testPotentialCounterspell(): void {
    const p = fixture();
    p.scenarios[0].units.find((u: any) => u.instanceId === 'mage.1').position = {x:3,y:1};
    p.scenarios[0].deployment.allowedTiles[1] = {x:3,y:1};
    p.scenarios[0].units.find((u: any) => u.instanceId === 'occultist.1').position = {x:4,y:1};
    p.units.find((u: any) => u.id === 'occultist').reactionIds = ['counterspell'];
    const battle = new AuthoritativeBattleV11(p,'scenario.v11-lab');
    const spell = potentialReactionsV11(battle,'mage.1','marauder.1',10,'firebolt');
    ok(spell.some(r=>r.reactionId==='counterspell'),'interruptible spell marks counterspell candidate');
    const martial = potentialReactionsV11(battle,'guardian.1','marauder.1',10,'slash');
    ok(!martial.some(r=>r.reactionId==='counterspell'),'counterspell does not mark martial skill');
}
function testPreviewAndTags(): void {
    const p = fixture();
    p.units.find((u: any) => u.id === 'occultist').reactionIds = ['intercept','assist_counter'];
    const host = new TacticalPlaytestControllerV11(p,'scenario.v11-lab');host.startBattle();
    const snapshot = host.battle!.snapshot();
    const candidates = potentialReactionsV11(host.battle!,'guardian.1','marauder.1');
    ok(candidates.some(c => c.unitId === 'occultist.1' && c.label === '护卫'), 'guard candidate shown');
    ok(candidates.some(c => c.unitId === 'occultist.1' && c.label === '协同反击'),
        'assist candidate shown even if guard would intercept');
    ok(candidates.some(c => c.unitId === 'marauder.1' && c.label === '反击'), 'direct counter candidate shown');
    eq(host.battle!.snapshot(),snapshot,'potential reaction scan never mutates live battle');
    const draft = host.plan('guardian.1','cast',{skillId:'triple',target:{kind:'unit',unitId:'marauder.1'}});
    ok(draft.valid && !!draft.forecast?.duel,'unit cast has duel forecast');
    eq(draft.forecast!.duel!.attacker.unitId,'guardian.1','duel includes attacker');
    eq(draft.forecast!.duel!.defender.unitId,'marauder.1','duel includes defender');
    eq(draft.forecast!.duel!.defender.hpAfter<120,true,'base duel damages original target despite guard');
    ok(draft.forecast!.candidates.some(c => c.label === '护卫'), 'draft lists potential guard');
    eq(host.battle!.snapshot(),snapshot,'draft never changes authoritative battle');
    const registry=createTacticalTagRegistryV11();
    eq(registry.listGroups().map(g=>g.id),['profession','gender','element'],'three registered filter groups');
    const mage=base.units.find(u=>u.id==='mage')!;
    ok(registry.matches(mage,{profession:['mage'],gender:['female'],element:['fire']}),
        'AND across tag groups');
    ok(!registry.matches(mage,{profession:['guardian'],gender:['female']}),
        'mismatched profession rejects');
    ok(registry.matches(mage,{profession:['guardian','mage']}),'OR inside a group');
    const custom = new TagRegistryV11().register({id:'role',name:'定位',values:[{id:'ranged',name:'远程'}]},
        u=>u.professionId==='mage'?['ranged']:[]);
    ok(custom.matches(mage,{role:['ranged']}),'custom registered tag group works');
    const fromContent = createTacticalTagRegistryV11([{
        id:'faction',name:'阵营',source:'tags',values:[{id:'raven',name:'鸦巢'}],
    }]);
    ok(fromContent.matches({...mage,tags:['raven']},{faction:['raven']}),
        'content-registered tag group uses unit tags without view code');
    ok(!fromContent.matches(mage,{faction:['raven']}),'unknown tag does not match');
}
testGuardSequence();testGuardSearch();testAssistChain();testGuardCounterAndAssists();testAttackerDies();testTerminalEffects();testPotentialCounterspell();testPreviewAndTags();
console.log('V11_COMBAT_REACTION_UPGRADE_OK',assertions);
