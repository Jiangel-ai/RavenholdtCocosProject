/** M2 real authoritative flow tests. No graphical or fake HP calculator. */
import { AuthoritativeBattleV11, ActionSchedulerV11, calculateDamageV11,
    compareClockwiseGuardRH, parseBattleContentPackV11 } from '../assets/scripts/Battle/Engine/V11';
import type { DamageRequestV11 } from '../assets/scripts/Battle/Engine/V11';
declare function require(name:string):any;
const fs=require('fs');
const base=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m1-development-battle.json','utf8'));
const clone=<T>(a:T):T=>JSON.parse(JSON.stringify(a));
let assertions=0;
const ok=(x:unknown,m:string)=>{if(!x)throw Error('RH_M2_FAIL '+m); assertions++;};
const eq=(x:unknown,y:unknown,m:string)=>ok(JSON.stringify(x)===JSON.stringify(y),m+' actual='+JSON.stringify(x)+' expected='+JSON.stringify(y));
const fail=(f:()=>unknown,m:string)=>{let failed=false;try{f();}catch{failed=true;}ok(failed,m)};
const setup=(withSpender=true)=>{
 const p=clone(base);
 // Isolate HP/strength arithmetic from fixture-specific enemy counterattack reactions.
 for(const u of p.units)u.reactionIds=[];
 for(const e of [...p.effects,...p.sourceEffects])if(e.grantReactionIds)e.grantReactionIds=[];
 const kai=p.units.find((u:any)=>u.id==='rh.kai');
 const enemy=p.units.find((u:any)=>u.id==='marauder');
 enemy.stats.maxHp=200;
 enemy.stats.def=0;
 enemy.stats.mdef=35;
 if(!withSpender)kai.skillIds=kai.skillIds.filter((s:string)=>s!=='rh.kai.raven_pierce');
 p.scenarios[0].units=p.scenarios[0].units.map((u:any)=>u.templateId==='rh.veil'
  ? {instanceId:'rh.kai.1',templateId:'rh.kai',teamId:'blue',position:{x:1,y:2}} : u);
 // extra HP is lawful only with adjusted template max.
 p.scenarios[0].units.find((u:any)=>u.templateId==='marauder').hp=200;
 parseBattleContentPackV11(p);
 return p;
};
const hitReq=(p:any,skill='rh.basic.kai',step=0):DamageRequestV11=>{
 const s=p.skills.find((s:any)=>s.id===skill);
 const row=s.steps[step];
 return {...row.damage,sourceUnitId:'rh.kai.1',targetUnitId:'rh.marauder.1',
  skillId:skill,stepId:row.id};
};
// RH armor chooses defense based exclusively on damage type; element is independent.
{
 const p=setup();const b=new AuthoritativeBattleV11(p,'scenario.v11-lab');
 const physical=hitReq(p);const magic={...physical,attackKind:'magic' as const,channel:'fire' as const};
 const c={attacker:b.getStats('rh.kai.1'),defender:b.getStats('rh.marauder.1'),
  critical:false,targetEffectiveElement:b.getElement('rh.marauder.1')};
 const pd=calculateDamageV11(physical,c,p.rules.damage);
 const md=calculateDamageV11(magic,c,p.rules.damage);
 eq(pd.attackElement,'fire','physical basic attack inherits fire');
 eq(pd.attackKind,'physical','fire physical attack stays physical');
 eq(pd.afterDefense,11,'fire versus blood is neutral while physical still carries fire');
 eq(calculateDamageV11(physical,{...c,targetEffectiveElement:'bone'},p.rules.damage).elementMultiplierBp,13000,
  'fire physical attack obtains advantage against bone');
 ok(md.afterDefense<pd.afterDefense,'magic hit uses higher magic defense');
 const wrong={...physical,attackElement:null};
 const receipt=b.execute('element-attack',x=>x.damage(wrong));
 eq(receipt.result.breakdown.attackElement,'fire','live basic ignores neutral sentinel and resolves hero element');
 ok(receipt.transaction.emittedEvents.some(e=>e.type==='hit.validated' && e.payload.attackElement==='fire'),
  'committed hit exposes effective attacker element');
}
// Hit immunity consumes one charge per landed attack, even when normal final damage is min1.
{
 const p=setup();const eff=clone(p.effects[0]);
 eff.id='rh.m2.special_immunity';eff.category='buff';eff.tags=['special.immunity'];eff.triggers=[];
 eff.modifiers=[];eff.damageImmunity={hitCharges:2};
 eff.duration={clock:'permanent',value:null,startPolicy:'next_eligible'};
 eff.stacking={mode:'unique_refresh',scope:'global',maxStacks:1,refresh:'reset'};
 p.effects.push(eff);
 fail(()=>{const bad=clone(p);bad.effects.find((e:any)=>e.id==='rh.m2.special_immunity').damageImmunity.hitCharges=0;
   parseBattleContentPackV11(bad);},'zero-charge special immunity content rejected');
 const b=new AuthoritativeBattleV11(p,'scenario.v11-lab');
 const source={kind:'skill' as const,contentId:'rh.test.immune',casterUnitId:'rh.marauder.1'};
 const attack={...hitReq(p),scaling:{stat:null,coefficientBp:0,flat:0}};
 const shield={kind:'unit' as const,contentId:'rh.test.shield',casterUnitId:'rh.marauder.1'};
 b.execute('buff-and-shield',x=>{
  x.applyEffect({targetUnitId:'rh.marauder.1',effectId:'rh.m2.special_immunity',source});
  x.addShield({targetUnitId:'rh.marauder.1',amount:1,source:shield,
   lifetime:'effect_duration',duration:{clock:'round_end',value:2}});
 });
 const h1=b.execute('immune-hit-1',x=>x.damage(attack));
 eq(h1.result.breakdown.finalBeforeShield,1,'minimum1 before hit immunity');
 eq(h1.result.preventedBy,'special_damage_immunity','first hit fully prevented');
 eq(h1.result.hpLost,0,'immune hit has zero HP loss');
 eq(h1.result.shieldAbsorbed,0,'immune hit cannot consume shield');
 eq(b.getUnit('rh.marauder.1').effects[0].charges,1,'first landed hit consumes charge');
 eq(h1.transaction.emittedEvents.filter(e=>e.type==='hit.validated').length,1,'one formal hit event');
 eq(h1.transaction.emittedEvents.filter(e=>e.type==='damage.prevented').length,1,'one prevention event');
 const snap=b.snapshot();
 eq(AuthoritativeBattleV11.restore(p,snap).snapshot(),snap,'restore preserves remaining immunity charge');
 fail(()=>{const altered=clone(snap);(altered.units.find((u:any)=>u.unitId==='rh.marauder.1') as any).effects[0].charges=999;
  AuthoritativeBattleV11.restore(p,altered);}, 'snapshot rejects forged immunity charges');
 const h2=b.execute('immune-hit-2',x=>x.damage(attack));
 eq(h2.result.preventedBy,'special_damage_immunity','second hit prevented');
 eq(b.getUnit('rh.marauder.1').effects.length,0,'effect removed at zero charges');
 const h3=b.execute('shield-only',x=>x.damage(attack));
 eq(h3.result.shieldAbsorbed,1,'after immunity depleted shield absorbs minimum1');
 eq(h3.result.hpLost,0,'shield-only hit has zero real HP loss');
 eq(b.getUnit('rh.kai.1').resources.strength,0,'shield-only hit does not award strength');
 const h4=b.execute('after-shield',x=>x.damage(attack));
 eq(h4.result.hpLost,1,'minimum one HP loss after shield consumed');
 eq(b.getUnit('rh.kai.1').resources.strength,1,'actual one HP loss grants strength');
 const expected=['hit.validated','damage.applied','strength.gained'];
 eq(h4.transaction.emittedEvents.filter(e=>expected.includes(e.type)).map(e=>e.type),expected,
   'committed hit followed by damage then strength gain');
 // Failed mutation must revert immunity and resource; actual authoritative rollback.
 const before=b.snapshot();
 fail(()=>b.execute('rollback-test',x=>{x.damage(attack);throw Error('rejected');}),
   'transaction rejects and rolls back');
 eq(b.snapshot(),before,'rollback leaves HP, shield, resources and event sequence intact');
}
// Multi-hit skill uses 3 independent committed segments; preview and commit share result.
{
 const p=setup();const b=new AuthoritativeBattleV11(p,'scenario.v11-lab');
 const s=new ActionSchedulerV11(b);
 eq(b.getUnit('rh.kai.1').resources.strength,0,'meter starts at 0 when spender equipped');
 s.beginActivation('rh.kai.1','kai-activate');
 const cmd={kind:'cast' as const,actionId:'kai-barrage',unitId:'rh.kai.1',
  skillId:'rh.kai.barrage',target:{kind:'unit' as const,unitId:'rh.marauder.1'}};
 const pre=s.preview(cmd);
 eq(pre.result.status,'completed','preview three-hit skill valid');
 eq(b.getUnit('rh.kai.1').resources.strength,0,'preview does not commit resource');
 const done=s.perform(cmd);
 eq(done.transaction?.emittedEvents,pre.transaction?.emittedEvents,
   'preview and commit produce exactly the same event chain');
 eq(done.result.status,'completed','three-hit cast committed');
 eq(done.transaction?.emittedEvents.filter(e=>e.type==='damage.applied').length,3,
   'each of three attacks makes its own damage commit');
 eq(done.transaction?.emittedEvents.filter(e=>e.type==='strength.gained').length,3,
   'each HP-damaging attack gives one charge');
 eq(b.getUnit('rh.kai.1').resources.strength,3,'three successful segments fill cap3');
 fail(()=>{const altered=clone(b.snapshot());(altered.units.find((u:any)=>u.unitId==='rh.kai.1') as any).resources.strength=4;
  AuthoritativeBattleV11.restore(p,altered);},'snapshot rejects strength over cap');
 eq(pre.transaction?.emittedEvents.filter(e=>e.type==='strength.gained').length,3,
   'preview predicts identical strength count');
 s.finishActivation('rh.kai.1','kai-finish');s.finishRound('round-end');
 s.beginActivation('rh.kai.1','kai-activate-next');
 const spend=s.perform({kind:'cast',actionId:'kai-spend',unitId:'rh.kai.1',
  skillId:'rh.kai.raven_pierce',target:{kind:'unit',unitId:'rh.marauder.1'}});
 eq(spend.result.status,'completed','strength spender can be cast after filled');
 eq(b.getUnit('rh.kai.1').resources.strength,0,'spender empties gauge without self-refund');
 ok(spend.transaction!.committedChanges.some(e=>e.kind==='resource.changed' && e.before===3 && e.after===0),
  '3-cost deduction is authoritative and recorded');
 const saved=b.snapshot();eq(AuthoritativeBattleV11.restore(p,saved).snapshot(),saved,
  'strength spending replays through stable saved state');
}
// Partial shield: exactly the HP-loss segments grant strength.
{
 const p=setup();const b=new AuthoritativeBattleV11(p,'scenario.v11-lab');
 b.execute('shield-setup',x=>x.addShield({targetUnitId:'rh.marauder.1',amount:10,
  source:{kind:'unit',contentId:'test.shield'},lifetime:'effect_duration',duration:{clock:'round_end',value:2}}));
 const s=new ActionSchedulerV11(b);s.beginActivation('rh.kai.1','kai-on');
 const result=s.perform({kind:'cast',actionId:'barrage-partial',unitId:'rh.kai.1',
  skillId:'rh.kai.barrage',target:{kind:'unit',unitId:'rh.marauder.1'}});
 const events=result.transaction!.emittedEvents.filter(e=>e.type==='damage.applied');
 eq(events.length,3,'three-hit partial-shield executes three hits');
 eq(events.map(e=>(e.payload as any).hpLost>0),[false,true,true],
   'first hit fully shielded, following two damage HP');
 eq(b.getUnit('rh.kai.1').resources.strength,2,'only two HP-damaging segments award strength');
}
// AOE: one gain for the entire channelled cast, not once per target or pulse.
{
 const p=setup();
 const area=clone(p.skills.find((s:any)=>s.id==='rh.basic.kai'));
 area.id='rh.kai.m2.aoe_channel_probe';
 area.targeting={mode:'tile',team:'enemy',minRange:1,maxRange:3,lock:'resolve_area'};
 area.area={shape:'diamond',radius:1};
 area.timeline={mode:'channel',pulses:2,firstPulseOnStart:true};
 area.steps[0].target='area';
 area.steps[0].timing='on_channel_pulse';
 area.steps[0].damage.scaling={flat:7,stat:null,coefficientBp:0};
 p.skills.push(area);
 p.units.find((u:any)=>u.id==='rh.kai').skillIds.push(area.id);
 const b=new AuthoritativeBattleV11(p,'scenario.v11-lab');
 const s=new ActionSchedulerV11(b);
 s.beginActivation('rh.kai.1','aoe-round1');
 const begin=s.perform({kind:'cast',actionId:'aoe-start',unitId:'rh.kai.1',
  skillId:area.id,target:{kind:'tile',x:3,y:2}});
 eq(begin.result.status,'pending','channelled AOE remains active after first pulse');
 eq(b.getUnit('rh.kai.1').resources.strength,1,'first pulse gives +1 total from all targets');
 const saved=b.snapshot();
 const resumed=AuthoritativeBattleV11.restore(p,saved);
 const resumedScheduler=new ActionSchedulerV11(resumed);
 eq(resumed.snapshot(),saved,'channeled AOE strength marker survives snapshot');
 resumedScheduler.finishActivation('rh.kai.1','aoe-close-round1');
 resumedScheduler.finishRound('aoe-round-end');
 resumedScheduler.beginActivation('rh.kai.1','aoe-round2');
 const resumedEnd=resumedScheduler.perform({kind:'continue',actionId:'aoe-continue',unitId:'rh.kai.1'});
 eq(resumedEnd.result.status,'completed','AOE restores and finishes second pulse');
 eq(resumed.getUnit('rh.kai.1').resources.strength,1,'AOE restored cast only grants once');
 s.finishActivation('rh.kai.1','aoe-close-round1');s.finishRound('aoe-round-end');
 s.beginActivation('rh.kai.1','aoe-round2');
 const finish=s.perform({kind:'continue',actionId:'aoe-continue',unitId:'rh.kai.1'});
 eq(finish.result.status,'completed','second AOE pulse completes cast');
 eq(b.getUnit('rh.kai.1').resources.strength,1,
  'second pulse of same cast cannot farm another strength point');
 eq(resumed.snapshot(),b.snapshot(),'channelled AOE restored and uninterrupted states match');
}
// No equipped strength spender = no resource meter. Incoming HP loss can also grant.
{
 const p=setup(false),b=new AuthoritativeBattleV11(p,'scenario.v11-lab');
 ok(!Object.prototype.hasOwnProperty.call(b.getUnit('rh.kai.1').resources,'strength'),
  'no equipped strength skill means no strength meter');
 b.execute('ordinary-hit-no-meter',x=>x.damage(hitReq(p)));
 ok(!Object.prototype.hasOwnProperty.call(b.getUnit('rh.kai.1').resources,'strength'),
  'ordinary HP damage cannot create invisible gauge');
 const p2=setup();const b2=new AuthoritativeBattleV11(p2,'scenario.v11-lab');
 const outgoing={...hitReq(p2),sourceUnitId:'rh.marauder.1',targetUnitId:'rh.kai.1',
  skillId:undefined,stepId:'monster-hit',attackElement:'blood' as const,attackKind:'physical' as const,
  scaling:{flat:10,stat:null,coefficientBp:0}};
 b2.execute('kai-receives',x=>x.damage(outgoing));
 eq(b2.getUnit('rh.kai.1').resources.strength,1,'Kai HP loss from an enemy grants 1');
}
// True scheduler interception: two equally eligible guards choose north before east.
{
 const p=setup();
 const north=p.units.find((u:any)=>u.id==='occultist');
 north.reactionIds=['intercept'];
 const east=clone(north);east.id='rh.guard.east.template';
 p.units.push(east);
 p.scenarios[0].units.find((u:any)=>u.instanceId==='rh.occultist.1').position={x:3,y:1};
 p.scenarios[0].units.push({instanceId:'rh.guard.east.1',templateId:east.id,
  teamId:'red',position:{x:4,y:2}});
 parseBattleContentPackV11(p);
 const b=new AuthoritativeBattleV11(p,'scenario.v11-lab');
 const s=new ActionSchedulerV11(b);
 s.beginActivation('rh.kai.1','guard-scan-activation');
 const tx=s.perform({kind:'cast',actionId:'guard-scan',unitId:'rh.kai.1',
  skillId:'rh.basic.kai',target:{kind:'unit',unitId:'rh.marauder.1'}}).transaction!;
 const guards=tx.emittedEvents.filter(e=>e.type==='reaction.intercepted');
 eq(guards.length,1,'only one of the two eligible guards intercepts');
 eq((guards[0].payload as any).guardUnitId,'rh.occultist.1',
  'first eligible guard in clockwise scan is directly north');
 const p2=clone(p);
 p2.units.find((u:any)=>u.id==='occultist').reactionIds=[];
 const b2=new AuthoritativeBattleV11(p2,'scenario.v11-lab');
 const s2=new ActionSchedulerV11(b2);
 s2.beginActivation('rh.kai.1','east-activation');
 const tx2=s2.perform({kind:'cast',actionId:'east-guard',unitId:'rh.kai.1',
  skillId:'rh.basic.kai',target:{kind:'unit',unitId:'rh.marauder.1'}}).transaction!;
 eq(tx2.emittedEvents.filter(e=>e.type==='reaction.intercepted').map(e=>(e.payload as any).guardUnitId),
  ['rh.guard.east.1'],'when north is ineligible, east is first eligible');
}
// RH guard picks first eligible around the threatened tile, not nearest Manhattan.
{
 const target={x:2,y:2},n={x:2,y:1,id:'north'},e={x:3,y:2,id:'east'},
  se={x:3,y:3,id:'southeast'},nw={x:1,y:1,id:'northwest'},
  distant={x:2,y:0,id:'outer-north'};
 const ranked=[distant,se,e,nw,n].sort((a,b)=>compareClockwiseGuardRH(a,b,target));
 eq(ranked.map(x=>x.id),['north','east','southeast','northwest','outer-north'],
  'north clockwise and nearest ring first, outer ring second');
}
console.log('RAVENHOLDT_M2_OK '+assertions);
