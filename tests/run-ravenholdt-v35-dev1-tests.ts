/** RH35 development slice: real authoritative engine + scheduler, never production content. */
import { AuthoritativeBattleV11, ActionSchedulerV11, calculateDamageV11, parseBattleContentPackV11 } from '../assets/scripts/Battle/Engine/V11';
import type { DamageRequestV11 } from '../assets/scripts/Battle/Engine/V11';
declare function require(name:string):any;
const fs=require('fs');
fs.mkdirSync('tests/.build-reports/rh35',{recursive:true});
const base=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m1-development-battle.json','utf8'));
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
let assertions=0;const ok=(value:unknown,msg:string)=>{if(!value)throw Error('RH35_FAIL '+msg);assertions++;};
const eq=(a:unknown,b:unknown,msg:string)=>ok(JSON.stringify(a)===JSON.stringify(b),msg+' actual='+JSON.stringify(a)+' expected='+JSON.stringify(b));
const fail=(f:()=>unknown,msg:string)=>{let failed=false;try{f();}catch{failed=true;}ok(failed,msg);};
const kai='rh.kai.1',enemy='rh.marauder.1',sid='scenario.v11-lab';
function setup(relation='DUEL') {
 const p=clone(base);
 p.contentVersion='rh-v35-dev1-test-only'; p.ravenholdtProfile.id='ravenholdt-v35-dev1';
 Object.assign(p.rules.damage,{damageSequence:'ravenholdt_v35_defense_before_skill',disadvantageBp:7000});
 const keep=new Set(['rh.basic.lorn','rh.basic.kai','rh.basic.veil','rh.basic.elia','rh.kai.barrage','rh.kai.raven_pierce','slash','staff_strike']);
 p.skills=p.skills.filter((s:any)=>keep.has(s.id));
 for(const s of p.skills){s.combatRelation='DUEL';for(const step of s.steps){const d=step.damage;d.damageClass='attack';d.scaling.flat=0;d.defense.coefficientBp=10000;d.flags.ignoreResistance=true;}}
 const barrage=p.skills.find((s:any)=>s.id==='rh.kai.barrage');barrage.combatRelation=relation;barrage.cooldownRounds=0;
 // Test-only four-segment variant, not a change to Kai's authored skill.
 const four=clone(barrage);four.id='test.four';four.steps.push({...clone(four.steps[2]),id:'test.four.4'});p.skills.push(four);
 const area=clone(barrage);area.id='test.area';area.combatRelation='NON_DUEL';area.targeting={mode:'tile',team:'enemy',minRange:1,maxRange:3,lock:'resolve_area'};area.area={shape:'diamond',radius:1};area.steps=area.steps.slice(0,1);area.steps[0].target='area';p.skills.push(area);
 p.reactions=p.reactions.filter((r:any)=>r.id==='retaliate');
 const r=p.reactions[0];r.trigger.eventType='combat.primary.completed';r.steps[0].damage=clone(p.skills.find((s:any)=>s.id==='slash').steps[0].damage);
 for(const u of p.units){u.skillIds=u.skillIds.filter((s:string)=>keep.has(s));u.reactionIds=u.id==='marauder'?['retaliate']:[];}
 const a=p.units.find((u:any)=>u.id==='rh.kai');a.stats.atk=100;a.stats.matk=100;a.stats.maxHp=200;a.baseElement=null;a.skillIds.push('test.four','test.area');
 const d=p.units.find((u:any)=>u.id==='marauder');d.stats.def=50;d.stats.maxHp=200;d.stats.atk=19;d.stats.matk=19;d.baseElement='blood';
 p.scenarios[0].units=p.scenarios[0].units.map((u:any)=>u.templateId==='rh.veil'?{instanceId:kai,templateId:'rh.kai',teamId:'blue',position:{x:2,y:2}}:u);
 // Deployment tile list only matters before combat. Keep test position legal.
 p.scenarios[0].deployment.allowedTiles.push({x:2,y:2});
 p.effects=p.effects.filter((e:any)=>e.id==='fire_form_effect');
 const model=clone(p.effects[0]); delete model.elementOverride;
 function add(id:string,category:string,priority:number,props:any={}){p.effects.push({...clone(model),id,category,cleansePriority:priority,...props});}
 const independent={mode:'independent',scope:'global',maxStacks:1,refresh:'none'};
 const duration={clock:'round_end',value:2,startPolicy:'next_eligible'};
 add('test.evade','buff',1,{stacking:independent,duration,countedProtection:{kind:'evasion',charges:2,eligibleDamageClasses:['attack'],mergePolicy:'independent'}});
 add('test.countshield','buff',2,{stacking:independent,duration,countedProtection:{kind:'hit_shield',charges:3,eligibleDamageClasses:['attack'],mergePolicy:'independent'}});
 add('test.dotshield','buff',3,{stacking:independent,duration,countedProtection:{kind:'hit_shield',charges:1,eligibleDamageClasses:['dot'],mergePolicy:'independent'}});
 add('test.immune','buff',4,{stacking:independent,duration,damageImmunity:{hitCharges:1}});
 add('test.low','buff',1); add('test.high','buff',999);add('test.debuff','debuff',9999);
 add('test.passive','debuff',1);
 const passive=clone(p.skills.find((s:any)=>s.id==='rh.basic.kai'));passive.id='test.passiveSkill';passive.passive={onHitApplyEffectId:'test.passive'};delete passive.combatRelation;passive.steps=[];p.skills.push(passive);
 // Passive not equipped by default; used by dedicated test.
 p.terrains=[];
 return p;
}
const source={kind:'skill' as const,contentId:'test',casterUnitId:enemy};
const req=(p:any,skill='rh.kai.barrage'):DamageRequestV11=>({...p.skills.find((s:any)=>s.id===skill).steps[0].damage,sourceUnitId:kai,targetUnitId:enemy,skillId:skill,stepId:'test'});
const charges=(b:AuthoritativeBattleV11,id:string)=>b.getUnit(enemy).effects.find(e=>e.effectId===id)?.charges;
const cast=(s:ActionSchedulerV11,skillId:string,id:string,target:any={kind:'unit',unitId:enemy})=>s.perform({kind:'cast',actionId:id,unitId:kai,skillId,target});
function grant(b:AuthoritativeBattleV11,...ids:string[]){b.execute('grant-'+ids.join('-'),core=>{for(const effectId of ids)core.applyEffect({targetUnitId:enemy,effectId,source});});}
// Profile and old formula remain distinct.
{
 const p=setup();const pack=parseBattleContentPackV11(p);const b=new AuthoritativeBattleV11(pack,sid);
 eq(b.getElement(kai),null,'neutral unit accepted and stays neutral');
 const context={attacker:b.getStats(kai),defender:b.getStats(enemy),critical:false,targetEffectiveElement:'blood' as const};
 const attack={...req(p),attackElement:null};
 eq(calculateDamageV11(attack,context,p.rules.damage).finalBeforeShield,30,'100 atk 50 def 0.6 -> 30');
 eq(calculateDamageV11(attack,context,base.rules.damage).finalBeforeShield,10,'legacy formula still 10');
 eq(calculateDamageV11({...attack,attackElement:'abyss'},context,p.rules.damage).elementMultiplierBp,7000,'disadvantage 0.7');
 eq(calculateDamageV11({...attack,attackElement:'holy'},context,p.rules.damage).finalBeforeShield,48,'advantage before defense then multiplier');
 eq(calculateDamageV11({...attack,attackKind:'magic'},context,p.rules.damage).finalBeforeShield,57,'magic uses MDEF');
 const h=b.execute('basic',x=>x.damage(req(p,'rh.basic.kai')));eq(h.result.breakdown.attackElement,null,'basic attack inherits null');
 fail(()=>{const x=clone(p);x.rules.damage.disadvantageBp=8000;parseBattleContentPackV11(x);},'wrong coefficient rejected');
 fail(()=>{const x=clone(p);x.ravenholdtProfile.id='ravenholdt-m1-provisional';parseBattleContentPackV11(x);},'new sequence cannot be used in old pack');
 fail(()=>{const x=clone(p);x.skills[0].steps[0].damage.flags.canCrit=true;parseBattleContentPackV11(x);},'crit rejected');
 fail(()=>{const x=clone(p);x.effects.find((e:any)=>e.id==='test.evade').countedProtection.eligibleDamageClasses=['dot'];parseBattleContentPackV11(x);},'DOT evasion rejected');
 fail(()=>{const x=clone(p);delete x.effects.find((e:any)=>e.id==='test.evade').countedProtection.mergePolicy;parseBattleContentPackV11(x);},'no implicit protection refresh');
 fail(()=>{const x=clone(p);x.reactions[0].trigger.eventType='hp.lost';parseBattleContentPackV11(x);},'old ordinary counter trigger rejected');
}
// Actual 3-segment and 4-segment actions; all protection changes live in authoritative snapshot.
{
 const p=setup();const b=new AuthoritativeBattleV11(p,sid);const s=new ActionSchedulerV11(b);
 grant(b,'test.evade','test.countshield');
 s.beginActivation(kai,'kai-start');
 const cmd={kind:'cast' as const,actionId:'three',unitId:kai,skillId:'rh.kai.barrage',target:{kind:'unit' as const,unitId:enemy}};
 const pre=s.preview(cmd);const before=b.snapshot();const done=s.perform(cmd);
 eq(done.result.status,'completed','three-segment cast completed');
 eq(pre.transaction?.emittedEvents,done.transaction?.emittedEvents,'preview equals actual');
 ok(before.units.find(u=>u.unitId===enemy)!.effects.length===2,'preview did not mutate');
 const events=done.transaction!.emittedEvents;
 eq(events.filter(e=>e.type==='attack.evaded').length,2,'two evaded segments');
 eq(events.filter(e=>e.type==='shield.hit_consumed').length,1,'third segment consumes one count shield');
 eq(events.filter(e=>e.type==='hit.validated'&&e.payload.sourceUnitId===kai).length,1,'only landed segment emits hit');
 eq(events.filter(e=>e.type==='damage.applied'&&e.payload.sourceUnitId===kai).length,1,'no fake damage for evasion');
 eq(events.filter(e=>e.type==='reaction.executed').length,1,'counter after all segments despite zero HP loss');
 ok(events.findIndex(e=>e.type==='reaction.executed')>events.findIndex(e=>e.type==='combat.primary.completed'),'counter after completed primary');
 eq(charges(b,'test.countshield'),2,'two shields remain');eq(b.getUnit(enemy).hp,200,'first cast no HP loss');
 eq(b.getUnit(kai).resources.strength,1,'only counter HP loss grants Kai strength');
 const snap=b.snapshot();eq(AuthoritativeBattleV11.restore(p,snap).snapshot(),snap,'snapshot exact round trip');
 fail(()=>{const bad=clone(snap);(bad.units.find(u=>u.unitId===enemy)!.effects[0] as any).charges=999;AuthoritativeBattleV11.restore(p,bad);},'tampered protection charges rejected');
 fail(()=>b.execute('rollback',x=>{x.damage(req(p));throw Error('forced failure');}),'rollback throws');eq(b.snapshot(),snap,'rollback restores consumed charge and events');
 s.finishActivation(kai,'kai-end');s.finishRound('round1-end');s.beginActivation(kai,'kai-start2');
 const second=cast(s,'test.four','four');const se=second.transaction!.emittedEvents;
 eq(se.filter(e=>e.type==='shield.hit_consumed').length,2,'two remaining shields consumed');
 eq(se.filter(e=>e.type==='damage.applied'&&e.payload.sourceUnitId===kai&&e.payload.hpLost>0).map(e=>e.type==='damage.applied'?e.payload.hpLost:0),[30,30],'last two segments HP loss 30 each');
 eq(b.getUnit(enemy).hp,140,'second cast damage');eq(b.getUnit(kai).resources.strength,3,'Kai max 3 strength');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev1-trace.json',JSON.stringify({first:events,second:se},null,2));
}
// Entirely evaded DUEL still counters; a NON_DUEL single target or AOE never does.
for(const kind of ['DUEL','NON_DUEL']) {
 const p=setup(kind);const b=new AuthoritativeBattleV11(p,sid);const s=new ActionSchedulerV11(b);
 grant(b,'test.evade','test.evade');s.beginActivation(kai,'activate');const result=cast(s,'rh.kai.barrage','all-evaded');
 eq(result.transaction!.emittedEvents.filter(e=>e.type==='attack.evaded').length,3,'all three evaded '+kind);
 eq(result.transaction!.emittedEvents.filter(e=>e.type==='reaction.executed').length,kind==='DUEL'?1:0,'counter relation '+kind);
}
{
 const p=setup();const b=new AuthoritativeBattleV11(p,sid);const s=new ActionSchedulerV11(b);grant(b,'test.evade');s.beginActivation(kai,'activate');
 const result=cast(s,'test.area','area',{kind:'tile',x:3,y:2});
 eq(result.transaction!.emittedEvents.filter(e=>e.type==='attack.evaded').length,1,'AOE ordinary attack evades');
 eq(result.transaction!.emittedEvents.filter(e=>e.type==='reaction.executed').length,0,'AOE with one victim not duel');
}
// Protection ordering, explicit category selection and old immunity behavior.
{
 const p=setup();const b=new AuthoritativeBattleV11(p,sid);
 grant(b,'test.evade','test.immune','test.countshield','test.dotshield');
 b.execute('amount',x=>x.addShield({targetUnitId:enemy,source,amount:70,lifetime:'effect_duration',duration:{clock:'round_end',value:2}}));
 const attack=req(p);const hit=(id:string)=>b.execute(id,x=>x.damage(attack));
 eq(hit('a1').result.evaded,true,'evasion before immunity');eq(charges(b,'test.immune'),1,'immunity unspent');
 eq(hit('a2').result.evaded,true,'second evasion');eq(hit('a3').result.preventedBy,'special_damage_immunity','immune before shields');
 eq(hit('a4').result.shieldAbsorbed,30,'count shield absorbs entire segment');eq(b.getUnit(enemy).shields[0].amount,70,'amount shield unspent');
 eq(charges(b,'test.dotshield'),1,'DOT-only count shield untouched by attack');
 const fixed={...attack,attackKind:'fixed' as const,attackElement:null,damageClass:'dot' as const,scaling:{stat:null,flat:10,coefficientBp:0},defense:{stat:null,coefficientBp:0},flags:{...attack.flags,applyElementRelation:false,ignoreDefense:true}};
 grant(b,'test.evade');const dot=b.execute('dot',x=>x.damage({...fixed,sourceUnitId:enemy},{origin:'dot'}));
 eq(dot.result.evaded,undefined,'DOT not evaded');eq(charges(b,'test.evade'),2,'DOT leaves evasion charges');eq(charges(b,'test.dotshield'),undefined,'DOT-only shield consumed');eq(dot.result.hpLost,0,'DOT shield absorbs');
}
// FIFO uses application sequence and filters categories; old pack retains priority.
{
 const p=setup();const b=new AuthoritativeBattleV11(p,sid);grant(b,'test.low','test.debuff','test.high');
 const low=b.getUnit(enemy).effects.find(e=>e.effectId==='test.low')!;
 b.execute('refresh',x=>x.applyEffect({targetUnitId:enemy,effectId:'test.low',source}));
 eq(b.getUnit(enemy).effects.find(e=>e.effectId==='test.low')?.createdSequence,low.createdSequence,'refresh keeps sequence');
 const result=b.execute('cleanse',x=>x.cleanse(enemy,{category:'buff',maxCount:1}));eq(result.result,[low.instanceId],'FIFO ignores priority');
 ok(b.getUnit(enemy).effects.some(e=>e.effectId==='test.high'),'higher-priority later buff preserved');
}
// Equipped hit passive is skipped on evasion and special immunity, but not counted shield.
for(const blocked of ['test.countshield','test.immune']) {
 const p=setup();p.units.find((u:any)=>u.id==='rh.kai').skillIds.push('test.passiveSkill');
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);
 grant(b,'test.evade',blocked);s.beginActivation(kai,'activate');const result=cast(s,'rh.kai.barrage','hit-passive');
 const e=result.transaction!.emittedEvents;
 eq(e.filter(x=>x.type==='effect.applied'&&x.payload.effectId==='test.passive').length,blocked==='test.countshield'?1:0,'hit-passive after two dodges and '+blocked);
}
// Multiple ordinary counter grants share the unit-round budget, not one budget per grant.
{
 const p=setup();const other=clone(p.reactions[0]);other.id='test.counter2';p.reactions.push(other);
 p.units.find((u:any)=>u.id==='marauder').reactionIds.push(other.id);
 p.scenarios[0].units.find((u:any)=>u.instanceId==='rh.lorn.1').position={x:3,y:1};p.scenarios[0].deployment.allowedTiles.push({x:3,y:1});
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');
 const first=cast(s,'rh.kai.barrage','first');eq(first.transaction!.emittedEvents.filter(e=>e.type==='reaction.executed').length,1,'two grants still only one counter');
 s.finishActivation(kai,'close-kai');s.beginActivation('rh.lorn.1','lorn-start');
 const second=s.perform({kind:'cast',actionId:'lorn-hit',unitId:'rh.lorn.1',skillId:'rh.basic.lorn',target:{kind:'unit',unitId:enemy}});
 eq(second.transaction!.emittedEvents.filter(e=>e.type==='reaction.executed').length,0,'second attacker in same round not countered');
}
// Death in a primary segment cancels remaining segments and ordinary counter.
{
 const p=setup();p.scenarios[0].units.find((u:any)=>u.instanceId===enemy).hp=20;
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');
 const result=cast(s,'rh.kai.barrage','lethal');
 eq(result.transaction!.emittedEvents.filter(e=>e.type==='hit.validated'&&e.payload.sourceUnitId===kai).length,1,'dead target cancels remaining strikes');
 eq(result.transaction!.emittedEvents.filter(e=>e.type==='reaction.executed').length,0,'dead target cannot counter');
}
// Action-end status expiration precedes the terrain window; terrain is not an evadable attack.
{
 const p=setup();p.effects.find((e:any)=>e.id==='test.low').duration.value=1;
 p.terrains.push({id:'test.terrain',name:'test',description:'test',durationRounds:2,reapply:'refresh',affects:'all',moveRangePenalty:0,onActionEndDamage:{channel:'fire',flat:7},onActivationEndDamage:{channel:'fire',flat:3}});
 const b=new AuthoritativeBattleV11(p,sid);
 b.execute('terrain-init',x=>{x.applyTerrain('test.terrain',{x:2,y:2},enemy);x.applyEffect({targetUnitId:kai,effectId:'test.low',source});x.applyEffect({targetUnitId:kai,effectId:'test.evade',source});});
 b.execute('activation',x=>x.beginActivation(kai));
 const action=b.execute('action-end',x=>{x.beginAction(kai);x.finishAction(kai);});
 const events=action.transaction.emittedEvents;
 const removal=events.findIndex(e=>e.type==='effect.removed'&&e.payload.effectId==='test.low');const damage=events.findIndex(e=>e.type==='damage.applied'&&e.payload.origin==='environment');
 ok(removal>=0&&damage>removal,'status expired before terrain damage');
 eq(b.getUnit(kai).hp,193,'action-end terrain fixed damage');eq(b.getUnit(kai).effects.find(e=>e.effectId==='test.evade')!.charges,2,'terrain never consumes evasion');
 eq(b.getUnit(kai).resources.strength,1,'terrain HP loss grants receiver strength');
 b.execute('activation-end',x=>x.finishActivation(kai));eq(b.getUnit(kai).hp,190,'activation-end terrain window distinct');
}
// Legacy cleanse still prioritizes high cleansePriority, not FIFO.
{
 const p=clone(base),e=clone(p.effects.find((x:any)=>x.id==='fire_form_effect'));delete e.elementOverride;
 p.effects.push({...clone(e),id:'test.old.low',cleansePriority:1},{...clone(e),id:'test.old.high',cleansePriority:999});
 const b=new AuthoritativeBattleV11(p,sid);grant(b,'test.old.low','test.old.high');
 const high=b.getUnit(enemy).effects.find(e=>e.effectId==='test.old.high')!;
 const res=b.execute('old-cleanse',x=>x.cleanse(enemy,{category:'buff',maxCount:1}));eq(res.result,[high.instanceId],'legacy priority retained');
}
console.log('RH35_DEV1_PASS '+assertions+' assertions');
