/** RH35 DEV2 phased combat slice: real authoritative engine + scheduler, never production content. */
import { AuthoritativeBattleV11, ActionSchedulerV11, calculateDamageV11, parseBattleContentPackV11 } from '../assets/scripts/Battle/Engine/V11';
import type { DamageRequestV11 } from '../assets/scripts/Battle/Engine/V11';
declare function require(name:string):any;
const fs=require('fs');
fs.mkdirSync('tests/.build-reports/rh35',{recursive:true});
const base=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m1-development-battle.json','utf8'));
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
let assertions=0;const ok=(value:unknown,msg:string)=>{if(!value)throw Error('RH35_DEV2_FAIL '+msg);assertions++;};
const eq=(a:unknown,b:unknown,msg:string)=>ok(JSON.stringify(a)===JSON.stringify(b),msg+' actual='+JSON.stringify(a)+' expected='+JSON.stringify(b));
const fail=(f:()=>unknown,msg:string)=>{let failed=false;try{f();}catch{failed=true;}ok(failed,msg);};
const kai='rh.kai.1',enemy='rh.marauder.1',sid='scenario.v11-lab';
function setup(relation='DUEL') {
 const p=clone(base);
 p.contentVersion='rh-v35-dev2-test-only'; p.ravenholdtProfile.id='ravenholdt-v35-dev2';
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
function plan(p:any){
 const skill=p.skills.find((s:any)=>s.id==='rh.kai.barrage');
 const damage=clone(skill.steps[0]);
 const effect=(id:string,phase:string,target:string,effectId:string,hitGate='ALWAYS')=>({id,kind:'effect.apply',timing:'on_release',target,effectId,combatPhase:phase,hitGate});
 skill.attackPlan='PHASED_V1';
 skill.steps=[effect('before','BEFORE','self','test.low'),
  {...clone(damage),id:'primary.1',combatPhase:'PRIMARY'},effect('landed.1','PRIMARY','selected','test.passive','LANDED'),
  {...clone(damage),id:'primary.2',combatPhase:'PRIMARY'},effect('lost.2','PRIMARY','selected','test.debuff','HP_LOST'),
  {...clone(damage),id:'follow.1',combatPhase:'FOLLOWUP'},effect('landed.follow','FOLLOWUP','selected','test.passive','LANDED'),
  {id:'after.heal',kind:'heal',timing:'on_release',target:'self',flat:20,stat:null,coefficientBp:0,combatPhase:'AFTER',hitGate:'ALWAYS'}];
 return skill;
}
const eventIndex=(events:any[],type:string,pred:(p:any)=>boolean=()=>true)=>events.findIndex(e=>e.type===type&&pred(e.payload));
const damageSteps=(events:any[])=>events.filter(e=>e.type==='hit.validated'&&e.payload.sourceUnitId===kai).map(e=>e.payload.stepId);
// Real phased action: pre-buff, 2 independent main segments, 1 ordinary counter, follow-up, self heal.
{
 const p=setup();plan(p);const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);
 s.beginActivation(kai,'activate');const snapshot=b.snapshot();
 const cmd={kind:'cast' as const,actionId:'phase',unitId:kai,skillId:'rh.kai.barrage',target:{kind:'unit' as const,unitId:enemy}};
 const preview=s.preview(cmd);eq(b.snapshot(),snapshot,'preview pure');const done=s.perform(cmd);eq(done.result.status,'completed','mixed plan complete');
 eq(preview.transaction?.emittedEvents,done.transaction?.emittedEvents,'preview event parity');
 const e=[...done.transaction!.emittedEvents];eq(damageSteps(e),['primary.1','primary.2','follow.1'],'primary and follow-up distinct steps');
 const first=eventIndex(e,'hit.validated',x=>x.stepId==='primary.1'), second=eventIndex(e,'hit.validated',x=>x.stepId==='primary.2');
 const pre=eventIndex(e,'effect.applied',x=>x.effectId==='test.low'), complete=eventIndex(e,'combat.primary.completed'), counter=eventIndex(e,'reaction.executed'), follow=eventIndex(e,'hit.validated',x=>x.stepId==='follow.1');
 ok(pre>=0&&pre<first&&first<second&&second<complete&&complete<counter&&counter<follow,'pre->primary1->primary2->counter->followup');
 eq(e.filter(x=>x.type==='combat.primary.completed').length,1,'one primary window');
 eq(e.filter(x=>x.type==='reaction.executed').length,1,'follow-up no ordinary counter');
 eq(e.filter(x=>x.type==='effect.applied'&&x.payload.effectId==='test.debuff').length,1,'HP-loss gate passed');
 ok(eventIndex(e,'skill.step.resolved',x=>x.stepId==='after.heal')>follow,'after support runs last');
 eq(b.getUnit(enemy).hp,110,'three landed 30 damage');
 eq(AuthoritativeBattleV11.restore(p,b.snapshot()).snapshot(),b.snapshot(),'phased cast snapshot roundtrip');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev2-trace.json',JSON.stringify(e,null,2));
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev2-plan-example.json',JSON.stringify(p.skills.find((s:any)=>s.id==='rh.kai.barrage'),null,2));
}
// Evasion blocks per-hit effects, counted shield still permits landed gate, immunity blocks legacy gate.
for(const protection of ['test.evade','test.countshield','test.immune']){
 const p=setup();plan(p);const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);grant(b,protection);s.beginActivation(kai,'activate');
 const e=cast(s,'rh.kai.barrage','protected').transaction!.emittedEvents;
 const gate=(id:string)=>e.find(x=>x.type==='skill.step.resolved'&&x.payload.stepId===id);
 eq((gate('landed.1') as any).payload.status,protection==='test.countshield'?'executed':'condition_skipped','first landed gate '+protection);
 eq((gate('lost.2') as any).payload.status,protection==='test.immune'?'executed':'condition_skipped','second loss gate '+protection);
 eq(e.filter(x=>x.type==='reaction.executed').length,1,'ordinary counter despite protection '+protection);
}
// A counter is not a prerequisite to following up.
{
 const p=setup();plan(p);p.units.find((u:any)=>u.id==='marauder').reactionIds=[];
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');
 const e=cast(s,'rh.kai.barrage','no-counter').transaction!.emittedEvents;
 eq(damageSteps([...e]),['primary.1','primary.2','follow.1'],'follow-up without counter');eq(e.filter(x=>x.type==='reaction.executed').length,0,'no counter grant');
}
// Attacker death in counter cancels follow-up and after effects.
{
 const p=setup();plan(p);p.scenarios[0].units.find((u:any)=>u.instanceId===kai).hp=1;
 p.units.find((u:any)=>u.id==='marauder').stats.atk=1000;p.units.find((u:any)=>u.id==='marauder').stats.matk=1000;
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');
 const result=cast(s,'rh.kai.barrage','death');const e=result.transaction!.emittedEvents;
 eq(result.result.status,'terminated','counter kills caster');eq(damageSteps([...e]),['primary.1','primary.2'],'follow-up cancelled');
 eq(e.filter(x=>x.type==='skill.step.resolved'&&x.payload.stepId==='after.heal').length,0,'no dead caster heal');
}
// Defender death prevents further strikes, counter, but explicit surviving self after effect can resolve.
{
 const p=setup();plan(p);p.scenarios[0].units.find((u:any)=>u.instanceId===enemy).hp=20;
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');
 const e=cast(s,'rh.kai.barrage','target-death').transaction!.emittedEvents;
 eq(damageSteps([...e]),['primary.1'],'dead target cancels subsequent damage');eq(e.filter(x=>x.type==='reaction.executed').length,0,'dead target no counter');
 eq(e.filter(x=>x.type==='skill.step.resolved'&&x.payload.stepId==='after.heal'&&x.payload.status==='executed').length,1,'self after on surviving caster');
}
// Guard interception: main and follow-up use one guard, never the original target.
{
 const p=setup();plan(p);const guard=clone(base.reactions.find((r:any)=>r.id==='intercept'));p.reactions.push(guard);
 const u=p.units.find((x:any)=>x.id==='occultist');u.reactionIds=['intercept','retaliate'];u.stats.maxHp=200;u.stats.def=50;
 p.scenarios[0].units.find((x:any)=>x.instanceId==='rh.occultist.1').position={x:3,y:3};
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');
 const e=cast(s,'rh.kai.barrage','guard').transaction!.emittedEvents;
 eq(e.filter(x=>x.type==='damage.applied'&&x.payload.sourceUnitId===kai).map(x=>(x as any).payload.targetUnitId),['rh.occultist.1','rh.occultist.1','rh.occultist.1'],'guard locked through followup');
 eq(b.getUnit(enemy).hp,200,'original protected target untouched');
 eq(e.filter(x=>x.type==='combat.primary.completed').map(x=>(x as any).payload.targetUnitId),['rh.occultist.1'],'counter window references guard');
}
// Follow-up must not start assist chains, even if the primary was fully evaded.
{
 const p=setup();plan(p);const r=clone(p.reactions[0]);r.id='test.assist';r.requiredCapabilities=['reaction.assist'];r.trigger.eventType='hp.lost';p.reactions.push(r);
 p.units.find((u:any)=>u.id==='marauder').reactionIds=['test.assist'];
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);grant(b,'test.evade');s.beginActivation(kai,'activate');
 const e=cast(s,'rh.kai.barrage','follow-assist').transaction!.emittedEvents;
 eq(e.filter(x=>x.type==='attack.evaded').length,2,'primary fully evaded');
 eq(damageSteps([...e]),['follow.1'],'follow-up still lands');
 eq(e.filter(x=>x.type==='reaction.executed').length,0,'follow-up suppresses assist');
 // Control: the same grant can respond to primary HP loss, so suppression is not a missing grant.
 const control=new AuthoritativeBattleV11(p,sid),cs=new ActionSchedulerV11(control);cs.beginActivation(kai,'control-start');
 const ce=cast(cs,'rh.kai.barrage','control').transaction!.emittedEvents;
 eq(ce.filter(x=>x.type==='reaction.executed').length,1,'primary assist remains available');
}
// Fail closed if wrong profile, misplaced phases, implicit hit gates, or unsupported plan.
for(const [name,change] of [
 ['dev1',(p:any)=>p.ravenholdtProfile.id='ravenholdt-v35-dev1'],
 ['no relation',(p:any)=>p.skills.find((s:any)=>s.id==='rh.kai.barrage').combatRelation='NON_DUEL'],
 ['phase order',(p:any)=>p.skills.find((s:any)=>s.id==='rh.kai.barrage').steps.reverse()],
 ['implicit gate',(p:any)=>delete p.skills.find((s:any)=>s.id==='rh.kai.barrage').steps[0].hitGate],
 ['bad before target',(p:any)=>p.skills.find((s:any)=>s.id==='rh.kai.barrage').steps[0].target='selected'],
 ['phase on reaction',(p:any)=>p.reactions[0].steps[0].combatPhase='PRIMARY'],
 ['snapshot still gated',(p:any)=>p.effects[0].dotSnapshotPolicy='PER_LAYER'],
] as [string,(p:any)=>void][]){const p=setup();plan(p);change(p);fail(()=>parseBattleContentPackV11(p),'reject '+name);}
console.log('RH35_DEV2_PASS '+assertions+' assertions');
