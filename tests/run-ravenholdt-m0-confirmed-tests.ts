/** M0 confirmed decision tests: scenario-first, final floor/min 1, actual HP loss. */
import { AuthoritativeBattleV11, AlternatingTurnControllerRH, calculateDamageV11,
    isEffectiveStrengthDamageRH, parseBattleContentPackV11, toV11CombatStatsRH } from '../assets/scripts/Battle/Engine/V11';
import type { DamageRequestV11, DamageCommitV11 } from '../assets/scripts/Battle/Engine/V11';
declare function require(name:string):any;
const fs=require('fs');
const formal=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m1-development-battle.json','utf8'));
const legacy=JSON.parse(fs.readFileSync('assets/resources/v11packs/playtest-tactical.json','utf8'));
const copy=<T>(x:T):T=>JSON.parse(JSON.stringify(x));
let checks=0;
const ok=(v:unknown,label:string):void=>{if(!v)throw Error('RH_M0_FROZEN_FAIL '+label);checks++;};
const eq=(a:unknown,b:unknown,label:string):void=>ok(JSON.stringify(a)===JSON.stringify(b),label+' '+JSON.stringify(a)+' expected '+JSON.stringify(b));
const fail=(fn:()=>unknown,label:string):void=>{let e=false;try{fn();}catch{e=true;}ok(e,label);};
const rules=formal.rules.damage;
eq([rules.damageSequence,rules.rounding,rules.minDamage],['ravenholdt_element_first','floor_final',1],
    'formal damage rules frozen');
eq([formal.ravenholdtProfile.firstPickerPolicy,formal.ravenholdtProfile.strengthEffectiveDamage],
    ['scenario_config','hp_loss_only'],'formal M0 policy flags frozen');
eq(formal.scenarios[0].firstPicker.defaultTeamId,'blue','demo stage controls opening blue side');
parseBattleContentPackV11(formal);
for(const [edit,label] of [
    [(p:any)=>delete p.scenarios[0].firstPicker,'formal scenario needs explicit opener'],
    [(p:any)=>p.scenarios[0].firstPicker.defaultTeamId='not-a-team','opener team must be fielded'],
    [(p:any)=>p.scenarios[0].firstPicker.roundOverrides={'0':'blue'},'round 0 invalid'],
    [(p:any)=>p.scenarios[0].firstPicker.roundOverrides={'2':'ghost'},'unfielded override rejected'],
    [(p:any)=>p.rules.damage.rounding='floor_each_stage','old stage flooring forbidden in formal'],
    [(p:any)=>p.rules.damage.minDamage=0,'zero minimum forbidden in formal'],
    [(p:any)=>p.ravenholdtProfile.strengthEffectiveDamage='shield_or_hp','shield counted as strength forbidden'],
] as readonly [(p:any)=>void,string][]) {
    const p=copy(formal);edit(p);fail(()=>parseBattleContentPackV11(p),label);
}
// Legacy content remains strict same old math/profile default.
eq(parseBattleContentPackV11(legacy).rules.damage.rounding,'floor_each_stage','legacy intact');
const units=[{unitId:'blue1',teamId:'blue',hp:10},{unitId:'red1',teamId:'red',hp:10}];
const scenarioRule={defaultTeamId:'red',alternateByRound:true,roundOverrides:{'2':'red','3':'blue'}};
const turn=new AlternatingTurnControllerRH('blue','red','scenario_config',1,undefined,scenarioRule);
eq(turn.getExpectedTeamId(),'red','stage may give enemy side the first actor');
for(const [n,opening] of [[2,'red'],[3,'blue'],[4,'blue']] as const){
    const active=turn.getExpectedTeamId()!;
    turn.completeActor(active==='blue'?'blue1':'red1',units);
    turn.completeActor(active==='blue'?'red1':'blue1',units);
    eq(turn.getExpectedTeamId(),null,'current round completed');
    turn.beginNextRound(n,units);
    eq(turn.getExpectedTeamId(),opening,'per-round stage preference '+n);
}
const save=turn.save();
eq(new AlternatingTurnControllerRH('blue','red','scenario_config',4,save,scenarioRule).save(),save,
    'restore under identical level config');
fail(()=>new AlternatingTurnControllerRH('blue','red','scenario_config',4,save,
    {...scenarioRule,defaultTeamId:'blue'}),'restore rejects changed scenario opener rule');
fail(()=>new AlternatingTurnControllerRH('blue','red','scenario_config'),
    'scenario policy may not silently fall back to player-first');
const attacker=toV11CombatStatsRH([110,116,33,33],3);
const defender=toV11CombatStatsRH([110,10,30,88],3);
const hit:DamageRequestV11={sourceUnitId:'rh.veil.1',targetUnitId:'rh.marauder.1',
    channel:'fire',attackKind:'magic',attackElement:'fire',
    scaling:{flat:0,stat:'atk',coefficientBp:7000},
    defense:{stat:'mdef',coefficientBp:10000},
    flags:{canCrit:false,applyElementRelation:true,ignoreDefense:false,ignoreResistance:true,ignoreShield:false}};
const ctx={attacker,defender,targetEffectiveElement:'bone' as const,critical:false,
    outgoingMultiplierBp:12000,incomingMultiplierBp:10000};
eq(calculateDamageV11(hit,ctx,rules).finalBeforeShield,21,
    'floor ONLY after 116*.7*1.3-88=17.56, then *1.2=21.072');
eq(calculateDamageV11(hit,{...ctx,outgoingMultiplierBp:10000},rules).finalBeforeShield,17,
    'unmodified formal example floor 17');
eq(calculateDamageV11({...hit,scaling:{...hit.scaling,coefficientBp:1000}},ctx,rules).finalBeforeShield,1,
    'defense suppresses damage but committed hit min 1');
eq(calculateDamageV11(hit,ctx,legacy.rules.damage).finalBeforeShield,0,
    'legacy defense-first remains unchanged on identical attack');
// Fractional defense (31*.5=15.5) must also not be rounded until the end.
eq(calculateDamageV11({...hit,scaling:{...hit.scaling,coefficientBp:5000},
    defense:{stat:'mdef',coefficientBp:5000}},
    {...ctx,defender:toV11CombatStatsRH([100,2,10,31],1),outgoingMultiplierBp:11500},rules).finalBeforeShield,68,
    'fractional defense and outgoing modifier retain full precision');
const battle=new AuthoritativeBattleV11(formal,'scenario.v11-lab');
let shieldOnly:DamageCommitV11|undefined;
let hpHit:DamageCommitV11|undefined;
const src={kind:'unit' as const, contentId:'m0.test.shield',casterUnitId:'rh.veil.1',sourceInstanceId:'m0'};
battle.execute('m0:shield:hp-only',b=>{
    b.addShield({targetUnitId:'rh.marauder.1',amount:1000,source:src,
        lifetime:'effect_duration',duration:{clock:'round_end',value:2}});
    shieldOnly=b.damage({...hit,scaling:{flat:80,stat:null,coefficientBp:0}});
    hpHit=b.damage({...hit,scaling:{flat:30,stat:null,coefficientBp:0},
        flags:{...hit.flags,ignoreShield:true}});
});
ok(!!shieldOnly && shieldOnly.shieldAbsorbed>0 && shieldOnly.hpLost===0,
    'shield-only hit has 0 real HP lost');
ok(!isEffectiveStrengthDamageRH(shieldOnly!), 'Kai gains 0 strength from shield-only damage');
ok(!!hpHit && hpHit.hpLost>0 && hpHit.shieldAbsorbed===0,
    'ignored shield causes real HP loss');
ok(isEffectiveStrengthDamageRH(hpHit!), 'each real HP-damaging segment qualifies for +1 strength');
fail(()=>isEffectiveStrengthDamageRH({shieldAbsorbed:1,hpLost:-1}),
    'negative HP loss is rejected');
console.log('RAVENHOLDT_M0_CONFIRMED_OK '+checks);
