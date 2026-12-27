/** M2-3 real engine tests: no accuracy/evasion, source-free DOT, passive strength,
 * independent and latest-wins immunity, full HP cleanse, snapshot and loadout.
 * All tests use the authoritative engine, never a UI-only damage calculator. */
import { AuthoritativeBattleV11, ActionSchedulerV11, parseBattleContentPackV11, assembleBattleBuildsRH } from '../assets/scripts/Battle/Engine/V11';
import type { HeroGrowthPackRH } from '../assets/scripts/Battle/Engine/V11/HeroGrowthResolver';
declare function require(name: string): any;
const fs = require('fs');
const base: any = JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m23-development-battle.json', 'utf8'));
const approval: any = JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m23-skill-growth-approval.json', 'utf8'));
const growth: HeroGrowthPackRH = JSON.parse(fs.readFileSync('assets/resources/ravenholdt/hero-growth-v1.3.json', 'utf8'));
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
let checks = 0;
const ok = (value: unknown, message: string): void => { if (!value) throw Error('M23_FAIL ' + message); checks++; };
const eq = (a: unknown, b: unknown, message: string): void => ok(JSON.stringify(a) === JSON.stringify(b),
    message + ' got ' + JSON.stringify(a) + ' expected ' + JSON.stringify(b));
const fail = (task: () => unknown, message: string): void => { let threw = false; try { task(); } catch { threw = true; } ok(threw, message); };
const src = (caster: string) => ({kind:'skill' as const,contentId:'test:'+caster,casterUnitId:caster,sourceInstanceId:'cast:'+caster});
function battle(placements: { id: string; template: string; team: string; x: number; y: number }[],
    configure?: (pack: any) => void): {b:AuthoritativeBattleV11; p:any; s:ActionSchedulerV11} {
    const p = clone(base);
    for (const u of p.units) { u.stats.maxHp = 150; u.stats.matk = u.stats.atk; }
    p.scenarios[0].width = 10; p.scenarios[0].height = 10;
    p.scenarios[0].blocked = []; p.scenarios[0].interactables = [];
    delete p.scenarios[0].deployment;
    p.scenarios[0].equipment = []; p.scenarios[0].terrainEffects = [];
    p.scenarios[0].units = placements.map(r => ({instanceId:r.id,templateId:r.template,teamId:r.team,
        position:{x:r.x,y:r.y}}));
    if (configure) configure(p);
    for (const u of p.units) u.stats.matk=u.stats.atk;
    parseBattleContentPackV11(p);
    const b = new AuthoritativeBattleV11(p,p.scenarios[0].id);
    return {b,p,s:new ActionSchedulerV11(b)};
}
function attack(b:AuthoritativeBattleV11, attacker:string, target:string, origin:'active'|'passive' = 'active') {
    const req = clone(base.skills.find((s:any) => s.id==='rh.basic.kai').steps[0].damage);
    return b.execute('attack:'+origin+':'+b.getUnit(target).hp, core => core.damage({
        ...req,sourceUnitId:attacker,targetUnitId:target,skillId:'rh.basic.kai',stepId:'test.hit'}, {origin}));
}
const review = approval.skills;
eq(review.length,16,'sixteen skill status rows remain explicit');
ok(review.every((r:any)=>r.developmentOnly && !r.higherLevelApproved),'no invented level>1 progression');
ok(!!parseBattleContentPackV11(base),'M2-3 pack validates');
for (const mutation of [
    (p:any) => {p.units.find((u:any)=>u.id==='rh.kai').stats.hitRateBp=8000;},
    (p:any) => {p.units.find((u:any)=>u.id==='rh.kai').stats.evasionBp=500;},
    (p:any) => {p.skills.find((s:any)=>s.id==='rh.kai.shot').steps[0].damage.hitChanceBp=5000;},
    (p:any) => {p.skills.find((s:any)=>s.id==='rh.kai.shot').steps[0].damage.flags.dodgeBp=200;},
]) { const p=clone(base);mutation(p);fail(()=>parseBattleContentPackV11(p),'no hit/dodge probability fields in RH rules'); }
{
    const {b}=battle([{id:'attacker',template:'rh.kai',team:'blue',x:1,y:1},
        {id:'defender',template:'marauder',team:'red',x:2,y:1}]);
    const hit=attack(b,'attacker','defender');
    ok(hit.result.hpLost>0,'legal RH hit always connects without hit rate RNG');
    eq(hit.transaction.emittedEvents.filter(e=>e.type==='hit.validated').length,1,'one deterministic hit');
}
// DOT: only the debuff instance is stored. Its original caster gets no outgoing
// strength; damage uses holder as technical source with DOT origin, but does not
// persist the original caster in the effect snapshot.
{
    const {b,p}=battle([{id:'caster',template:'rh.kai',team:'blue',x:1,y:1},
        {id:'victim',template:'rh.kai',team:'red',x:5,y:5}]);
    eq(p.effects.find((e:any)=>e.id==='poison_effect').stacking.scope,'global','DOT stack scope does not depend on caster');
    b.execute('poison.add',core=>core.applyEffect({targetUnitId:'victim',effectId:'poison_effect',source:src('caster')}));
    const instance=b.getUnit('victim').effects.find(e=>e.effectId==='poison_effect')!;
    ok(!b.snapshot().events.some(e => e.type==='effect.applied' && e.actorUnitId==='caster'),
        'DOT apply event does not retain original caster as acting owner');
    ok(!Object.prototype.hasOwnProperty.call(instance.source,'casterUnitId'),'DOT has no saved original caster');
    const snap=b.snapshot();
    ok(JSON.stringify(snap.units.find(u=>u.unitId==='victim')!.effects).indexOf('cast:caster')<0,
        'DOT does not persist caster-derived cast ID in effect snapshot');
    eq(AuthoritativeBattleV11.restore(p,snap).snapshot(),snap,'casterless DOT restores deterministically');
    const hp=b.getUnit('victim').hp;
    const tick=b.execute('victim.action.end',core=>{
        core.beginAction('victim');core.finishAction('victim');
    });
    ok(b.getUnit('victim').hp<hp,'DOT tick causes real HP loss');
    eq(b.getUnit('caster').resources.strength,0,'no strength for DOT application caster');
    eq(b.getUnit('victim').resources.strength,1,'victim may gain strength for suffering DOT HP loss');
    const damage=tick.transaction.emittedEvents.filter(e=>e.type==='damage.applied');
    eq(damage.length,1,'one DOT damage commit');
    eq(damage[0].payload.origin,'dot','DOT is explicitly tagged as debuff tick');
    ok(!tick.transaction.emittedEvents.some(e=>e.type==='strength.gained' && e.payload.unitId==='caster'),
        'DOT has no original owner resource event');
}
// Direct passive strike and real counterattack can grant attacker strength.
{
    const {b}=battle([{id:'attacker',template:'rh.kai',team:'blue',x:1,y:1},
        {id:'defender',template:'marauder',team:'red',x:2,y:1}]);
    const r=attack(b,'attacker','defender','passive');
    ok(r.result.hpLost>0,'passive strike deals HP loss');
    eq(b.getUnit('attacker').resources.strength,1,'direct passive damage grants strength');
}
{
    // M3-10: Kai's basic/counter range is 2-3, so a test-only ranged
    // marauder strike at distance 2 is required to trigger the counter.
    const {b,s}=battle([{id:'kai',template:'rh.kai',team:'blue',x:3,y:3},
        {id:'foe',template:'marauder',team:'red',x:5,y:3}],p=>{
        p.units.find((u:any)=>u.id==='marauder').stats.atk=3;
        p.skills.find((skill:any)=>skill.id==='slash').targeting.maxRange=2;
    });
    s.beginActivation('foe','foe.turn');
    const out=s.perform({kind:'cast',actionId:'foe.slash',unitId:'foe',skillId:'slash',
        target:{kind:'unit',unitId:'kai'}});
    eq(out.result.status,'completed','enemy melee strike successfully resolves');
    ok(out.transaction!.emittedEvents.some(e=>e.type==='reaction.executed'),'real Kai counterattack triggers');
    const resourceEvents=out.transaction!.emittedEvents.filter(e=>e.type==='strength.gained' && e.payload.unitId==='kai');
    eq(resourceEvents.length,2,'Kai receives strength once for damage suffered and once for counter damage dealt');
    eq(b.getUnit('kai').resources.strength,2,'counter strength is committed in authority transaction');
}
// A melee hit at distance 1 must NOT cause Kai's out-of-range counter.
{
    const {b,s}=battle([{id:'kai',template:'rh.kai',team:'blue',x:3,y:3},
        {id:'foe',template:'marauder',team:'red',x:4,y:3}],p=>{
        p.units.find((u:any)=>u.id==='marauder').stats.atk=3;
    });
    s.beginActivation('foe','foe.melee');
    const out=s.perform({kind:'cast',actionId:'foe.melee.slash',unitId:'foe',skillId:'slash',
        target:{kind:'unit',unitId:'kai'}});
    eq(out.result.status,'completed','adjacent enemy melee hit still resolves');
    ok(!out.transaction!.emittedEvents.some(e=>e.type==='reaction.executed'),
        'Kai cannot counter at distance 1 after range 2-3 change');
    eq(b.getUnit('kai').resources.strength,1,'Kai gains strength only for HP suffered at melee distance');
}
// Nonstacking immunity: ignore iff BOTH newest fields <= current; otherwise
// replace BOTH fields (including the one that became shorter/weaker).
{
    const {b,p}=battle([{id:'caster',template:'rh.kai',team:'blue',x:1,y:1},
        {id:'victim',template:'marauder',team:'red',x:2,y:1}]);
    const grant=(dur:number,charges:number)=>b.execute('immunity.grant.'+dur+'.'+charges,core=>
        core.applyEffect({targetUnitId:'victim',effectId:'rh.m23.immunity.unique',source:src('caster'),
            durationOverride:dur,hitChargesOverride:charges}));
    eq(grant(3,2).result,'added','initial immunity granted');
    let current=b.getUnit('victim').effects[0];eq([current.remainingDuration,current.charges],[3,2],'initial fields');
    const originalId=current.instanceId;
    eq(grant(2,2).result,'ignored','both weaker/equal must not reset countdown or charges');
    current=b.getUnit('victim').effects[0];eq([current.remainingDuration,current.charges],[3,2],'ignored leaves state identical');
    eq(grant(5,1).result,'refreshed','longer new duration with weaker charges accepted');
    current=b.getUnit('victim').effects[0];eq([current.remainingDuration,current.charges],[5,1],'updates BOTH fields with latest grant');
    eq(current.instanceId,originalId,'nonstack reapply reuses instance identity');
    eq(grant(4,3).result,'refreshed','more charges with shorter duration accepted');
    current=b.getUnit('victim').effects[0];eq([current.remainingDuration,current.charges],[4,3],'newest charges/duration both replace');
    eq(grant(4,2).result,'ignored','newer same duration fewer charges does not replace');
    const h=attack(b,'caster','victim');
    eq(h.result.preventedBy,'special_damage_immunity','immune even if minimum hit1');
    eq(b.getUnit('victim').effects[0].charges,2,'one charge consumed by landed hit');
    const before=b.snapshot();eq(AuthoritativeBattleV11.restore(p,before).snapshot(),before,'refresh survives snapshot roundtrip');
    fail(()=>b.execute('illegal.immunity',core=>core.applyEffect({targetUnitId:'victim',
        effectId:'rh.m23.immunity.unique',source:src('caster'),hitChargesOverride:4})),
      'runtime rejects charge count beyond max');
    eq(b.snapshot(),before,'failed immunity update rolls back completely');
}
// Stackable immunity: distinct instances with independent clocks and charges;
// the oldest valid instance absorbs the next hit.
{
    const {b,p}=battle([{id:'caster',template:'rh.kai',team:'blue',x:1,y:1},
        {id:'victim',template:'marauder',team:'red',x:2,y:1}]);
    b.execute('stack2',core=>{
        core.applyEffect({targetUnitId:'victim',effectId:'rh.m23.immunity.independent',source:src('caster'),
            durationOverride:2,hitChargesOverride:1});
        core.applyEffect({targetUnitId:'victim',effectId:'rh.m23.immunity.independent',source:src('caster'),
            durationOverride:4,hitChargesOverride:3});
    });
    let active=b.getUnit('victim').effects;
    eq(active.length,2,'stackable immunity grants separate effect instances');
    eq(active.map(e=>[e.remainingDuration,e.charges]),[[2,1],[4,3]],'independent counters');
    const snap=b.snapshot();eq(AuthoritativeBattleV11.restore(p,snap).snapshot(),snap,'stacked immunity save/restore');
    const r=attack(b,'caster','victim');
    eq(r.result.preventedBy,'special_damage_immunity','stacked immunity prevents hit');
    active=b.getUnit('victim').effects;
    eq(active.length,1,'oldest one-charge instance consumed without changing second');
    eq([active[0].remainingDuration,active[0].charges],[4,3],'other instance duration/charges unchanged');
    b.execute('round.advance',core=>core.finishRound());
    active=b.getUnit('victim').effects;
    eq(active.length,1,'remaining immunity persists through initial next-eligible clock');
    b.execute('round.advance.2',core=>core.finishRound());
    active=b.getUnit('victim').effects;
    eq(active.length,1,'remaining immunity still active on subsequent clock');
    ok(active[0].remainingDuration!<4,'remaining instance owns independent duration clock');
}
// Full-HP recipient counts as healed for cleansing, independent of HP gain.
{
    const {b,s}=battle([{id:'elia',template:'rh.elia',team:'blue',x:2,y:2},
        {id:'ally',template:'rh.lorn',team:'blue',x:2,y:3},
        {id:'foe',template:'marauder',team:'red',x:6,y:6}],p=>{
        p.units.find((u:any)=>u.id==='rh.elia').equippedSkillIds=['rh.elia.dispel','rh.elia.travel_prayer'];
    });
    b.execute('debuff.full.hp',core=>core.applyEffect({targetUnitId:'ally',
        effectId:'rh.effect.move_reduced',source:src('foe')}));
    const hp=b.getUnit('ally').hp;
    s.beginActivation('elia','elia.begin');
    const result=s.perform({kind:'cast',actionId:'elia.prayer',unitId:'elia',skillId:'rh.elia.travel_prayer',
        target:{kind:'tile',x:2,y:3}});
    eq(result.result.status,'completed','full-HP group treatment works');
    eq(b.getUnit('ally').hp,hp,'full HP stays capped');
    ok(!b.getUnit('ally').effects.some(e=>e.effectId==='rh.effect.move_reduced'),
        'full-HP ally still has its dispellable debuff removed');
}
// Validation guard for authored immunity charges on non-immunity effects.
{
    const p=clone(base); const skill=p.skills.find((s:any)=>s.id==='rh.lorn.guard');
    skill.steps[0].hitChargesOverride=1;
    fail(()=>parseBattleContentPackV11(p),'cannot attach charges to an ordinary guard buff');
}

// Actual fielded hero instances: convert four growable stats + explicit breakthrough,
// technology and approved weapons to authoritative unit templates, without
// altering other deployed instances or inventing skill progression coefficients.
{
    const builds = assembleBattleBuildsRH(base, growth, base.scenarios[0].id, [
        {instanceId:'rh.lorn.1',build:{heroId:'lorn',star:6,level:65,
            completedBreakthroughLevels:[10,20],classTechBonus:[20,8,10,10],
            equipment:[
                {id:'approved.onehand18',slot:'one_hand',stats:[0,23,0,0],approval:'confirmed'},
                {id:'approved.shield18',slot:'shield',stats:[0,0,22,0],approval:'confirmed'},
            ]}, skillLevels:{'rh.lorn.guard':1}},
        {instanceId:'rh.veil.1',build:{heroId:'veil',star:6,level:1}},
    ]);
    const scenario=builds.pack.scenarios.find(s=>s.id===base.scenarios[0].id)!;
    const lornRef=scenario.units.find(u=>u.instanceId==='rh.lorn.1')!;
    const veilRef=scenario.units.find(u=>u.instanceId==='rh.veil.1')!;
    ok(lornRef.templateId!=='rh.lorn' && veilRef.templateId!=='rh.veil',
        'each real deployed hero uses its own calculated unit template');
    const lorn=builds.pack.units.find(u=>u.id===lornRef.templateId)!;
    eq([lorn.stats.maxHp,lorn.stats.atk,lorn.stats.def,lorn.stats.mdef],[85,90,89,59],
        'growth+earned breakthrough+real class tech+approved equipment reach authoritative stats');
    eq([lorn.stats.matk,lorn.weaponAttackBonus],[90,23],
        'magic attack is alias and rusted weapon attack is an independent source');
    const veil=builds.pack.units.find(u=>u.id===veilRef.templateId)!;
    eq([veil.stats.maxHp,veil.stats.atk,veil.stats.def,veil.stats.mdef],[16,11,7,8],
        'another hero remains independently level-one');
    eq(builds.sourcesByInstance['rh.lorn.1'].filter(s=>s.category==='technology').length,1,
        'technology source remains auditable per fielded unit');
    eq(builds.pack.units.find(u=>u.id==='rh.lorn')!.stats.maxHp,19,
        'original hero template unchanged for other scenarios or instances');
    const live=new AuthoritativeBattleV11(builds.pack,base.scenarios[0].id);
    eq([live.getUnit('rh.lorn.1').hp,live.getUnit('rh.veil.1').hp],[85,16],
        'real authoritative battle starts with the calculated maxHP');
    fail(()=>assembleBattleBuildsRH(base,growth,base.scenarios[0].id,[
        {instanceId:'rh.lorn.1',build:{heroId:'lorn',star:6,level:65},skillLevels:{'rh.lorn.guard':2}}
    ]),'skill level 2 without approved progression rejected');
    fail(()=>assembleBattleBuildsRH(base,growth,base.scenarios[0].id,[
        {instanceId:'rh.lorn.1',build:{heroId:'kai',star:6,level:65}}
    ]),'wrong hero bound to existing battlefield instance rejected');
    fail(()=>assembleBattleBuildsRH(base,growth,base.scenarios[0].id,[
        {instanceId:'rh.lorn.1',build:{heroId:'lorn',star:6,level:65,
            equipment:[{id:'unapproved.armor',slot:'armor',stats:[24,0,22,11],approval:'provisional'}]}}
    ]),'provisional armor double-defense split rejected');
    fail(()=>assembleBattleBuildsRH(base,growth,base.scenarios[0].id,[
        {instanceId:'rh.lorn.1',build:{heroId:'lorn',star:6,level:65}},
        {instanceId:'rh.lorn.1',build:{heroId:'lorn',star:6,level:65}}
    ]),'same instance cannot have two different builds');
}
// DOT must not even retain cast-instance provenance that could reveal an
// original caster. Scope per-source would violate no-caster stacking.
{
    const p=clone(base);
    p.effects.find((e:any)=>e.id==='poison_effect').stacking.scope='per_source';
    fail(()=>parseBattleContentPackV11(p),'source-keyed RH DOT is rejected');
}

console.log('RAVENHOLDT_M23_OK '+checks);
