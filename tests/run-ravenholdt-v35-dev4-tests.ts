/** RH35 DEV4 phased combat slice: real authoritative engine + scheduler, never production content. */
import { AuthoritativeBattleV11, ActionSchedulerV11, calculateDamageV11, parseBattleContentPackV11 } from '../assets/scripts/Battle/Engine/V11';
import { potentialReactionsV11 } from '../assets/scripts/Battle/Engine/V11/ReactionCandidatePreview';
import type { DamageRequestV11 } from '../assets/scripts/Battle/Engine/V11';
declare function require(name:string):any;
const fs=require('fs');
const base=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m1-development-battle.json','utf8'));
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
let assertions=0;const ok=(value:unknown,msg:string)=>{if(!value)throw Error('RH35_DEV4_FAIL '+msg);assertions++;};
const eq=(a:unknown,b:unknown,msg:string)=>ok(JSON.stringify(a)===JSON.stringify(b),msg+' actual='+JSON.stringify(a)+' expected='+JSON.stringify(b));
const fail=(f:()=>unknown,msg:string)=>{let failed=false;try{f();}catch{failed=true;}ok(failed,msg);};
const kai='rh.kai.1',enemy='rh.marauder.1',sid='scenario.v11-lab';
function setup(relation='DUEL') {
 const p=clone(base);
 p.contentVersion='rh-v35-dev4-test-only'; p.ravenholdtProfile.id='ravenholdt-v35-dev4';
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
  {...clone(damage),id:'primary.3',combatPhase:'PRIMARY'},effect('landed.3','PRIMARY','selected','test.passive','LANDED'),
  {id:'after.heal',kind:'heal',timing:'on_release',target:'self',flat:20,stat:null,coefficientBp:0,combatPhase:'AFTER',hitGate:'ALWAYS'}];
 return skill;
}
const eventIndex=(events:any[],type:string,pred:(p:any)=>boolean=()=>true)=>events.findIndex(e=>e.type===type&&pred(e.payload));
const damageSteps=(events:any[])=>events.filter(e=>e.type==='hit.validated'&&e.payload.sourceUnitId===kai).map(e=>e.payload.stepId);
function preempt(p:any){const r=clone(p.reactions[0]);r.id='test.preempt';r.trigger.eventType='combat.preempt';p.reactions.push(r);p.units.find((u:any)=>u.id==='marauder').reactionIds=['test.preempt','retaliate'];}

function assists(p:any){
 const reaction=clone(p.reactions[0]);const damage=clone(reaction.steps[0]);
 for(const stage of ['before','during','after']){
  const r=clone(reaction);r.id='test.assist.'+stage;r.requiredCapabilities=['reaction.assist'];r.trigger={window:'after_step',eventType:'combat.assist.'+stage,ownerRelation:'ally',reference:'source',conditions:[],range:{min:1,max:3,reference:'source'}};
  r.usage={maxPerRound:2,maxPerRootAction:1,maxPerTriggerEvent:1,cooldownRounds:0,allowReactionChain:false};
  r.steps=stage==='after'?[damage]:[{id:'assist.'+stage,timing:'on_release',kind:'effect.apply',target:'selected',effectId:stage==='before'?'test.low':'test.high'}];p.reactions.push(r);
 }
 p.units.find((u:any)=>u.id==='rh.lorn').reactionIds=['test.assist.before','test.assist.during','test.assist.after'];
}
function guard(p:any,max:number,position:any){const g=clone(base.reactions.find((r:any)=>r.id==='intercept'));g.trigger.range={min:1,max,reference:'target'};g.usage.maxPerRound=2;p.reactions.push(g);const u=p.units.find((x:any)=>x.id==='occultist');u.reactionIds=['intercept','retaliate'];u.stats.maxHp=200;u.stats.def=50;p.scenarios[0].units.find((x:any)=>x.instanceId==='rh.occultist.1').position=position;}
const pol=(kind:string,scope:string,decision:string)=>({kind,scope,decision});
const reactions=(events:readonly any[])=>events.filter(e=>e.type==='reaction.executed').map(e=>e.payload.reactionId);
const attach=(p:any,id:string,policies:any[])=>{p.effects.find((e:any)=>e.id===id).reactionPolicies=policies;};
function scenario(p:any,ids:string[]=[]){const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);if(ids.length)grant(b,...ids);s.beginActivation(kai,'activate');const snapshot=b.snapshot();const cmd={kind:'cast' as const,actionId:'policy',unitId:kai,skillId:'rh.kai.barrage',target:{kind:'unit' as const,unitId:enemy}};const candidates=potentialReactionsV11(b,kai,enemy,1,cmd.skillId).map(x=>x.reactionId);eq(b.snapshot(),snapshot,'candidate query pure');const preview=s.preview(cmd);eq(b.snapshot(),snapshot,'action preview pure');const result=s.perform(cmd);eq(result.transaction?.emittedEvents,preview.transaction?.emittedEvents,'authority preview parity');eq(AuthoritativeBattleV11.restore(p,b.snapshot()).snapshot(),b.snapshot(),'restore parity');return {b,candidates,events:result.transaction!.emittedEvents};}
// Active skill forbids all counter windows (including preempt); no quota is spent.
{
 const p=setup();preempt(p);plan(p).reactionPolicies=[pol('COUNTER','ENEMY','DENY')];const r=scenario(p);eq(reactions(r.events),[],'deny counter and preempt');eq(r.candidates,[],'denied candidate hidden');ok(!r.b.usedOrdinaryCounterRH35(enemy),'blocked counter spends no quota');eq(damageSteps([...r.events]).length,3,'all primary segments remain');
}
// PREEMPT-only suppression allows normal fallback, but not earlier attack.
{
 const p=setup();preempt(p);plan(p).reactionPolicies=[pol('PREEMPT','ENEMY','DENY')];const r=scenario(p);eq(reactions(r.events),['retaliate'],'preempt suppressed, ordinary fallback');ok(!r.candidates.includes('test.preempt')&&r.candidates.includes('retaliate'),'preview preempt filtered');ok(eventIndex([...r.events],'reaction.executed')>eventIndex([...r.events],'hit.validated',x=>x.stepId==='primary.3'),'fallback after all segments');
}
for(const [decisions,expect] of [[['ALLOW'],false],[['IGNORE_DENY'],true],[['IGNORE_DENY','CANCEL_IGNORE'],false]] as [string[],boolean][]){
 const p=setup();preempt(p);plan(p).reactionPolicies=[pol('COUNTER','ENEMY','DENY')];attach(p,'test.low',decisions.map(d=>pol('COUNTER','SELF',d)));const r=scenario(p,['test.low']);eq(reactions(r.events),expect?['test.preempt']:[],'policy '+decisions.join('/'));eq(r.candidates.includes('test.preempt'),expect,'preview '+decisions.join('/'));
}
// Ignore cannot grant an absent reaction or bypass hard permission or range.
{
 const p=setup();preempt(p);plan(p).reactionPolicies=[pol('COUNTER','ENEMY','DENY')];attach(p,'test.low',[pol('COUNTER','SELF','IGNORE_DENY')]);p.effects.find((e:any)=>e.id==='test.low').modifiers=[{propertyId:'capability.reaction.counterattack',operation:'forbid',value:1}];const r=scenario(p,['test.low']);eq(reactions(r.events),[],'hard permission remains');
}
{
 const p=setup();plan(p).reactionPolicies=[pol('COUNTER','ENEMY','ALLOW')];p.units.find((u:any)=>u.id==='marauder').reactionIds=[];const r=scenario(p);eq(reactions(r.events),[],'allow does not grant');
}
// Guard denial only blocks guard; defender can still retaliate.
{
 const p=setup();guard(p,2,{x:3,y:3});plan(p).reactionPolicies=[pol('GUARD','ENEMY','DENY')];const r=scenario(p);eq(r.events.filter(e=>e.type==='reaction.intercepted').length,0,'guard denied');ok(!r.candidates.includes('intercept'),'guard preview denied');eq(reactions(r.events),['retaliate'],'ordinary counter unaffected');
}
{
 const p=setup();guard(p,2,{x:3,y:3});plan(p).reactionPolicies=[pol('GUARD','ENEMY','DENY')];attach(p,'test.low',[pol('GUARD','SELF','IGNORE_DENY')]);const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);b.execute('guard-policy',x=>x.applyEffect({targetUnitId:'rh.occultist.1',effectId:'test.low',source}));s.beginActivation(kai,'activate');const ev=cast(s,'rh.kai.barrage','guard-ignore').transaction!.emittedEvents;eq(ev.filter(e=>e.type==='reaction.intercepted').length,1,'guard ignore restores eligibility');
}
// Assist suppression scoped to allies; normal counter remains.
{
 const p=setup();assists(p);plan(p).reactionPolicies=[pol('ASSIST','ALLY','DENY')];const r=scenario(p);eq(reactions(r.events),['retaliate'],'all 3 assist windows denied');ok(r.candidates.every(x=>!x.startsWith('test.assist')),'assist preview filtered');
}
// A mid-combat status affects the later counter window, not a prior phase.
{
 const p=setup();const skill=plan(p);attach(p,'test.passive',[pol('COUNTER','SELF','DENY')]);const r=scenario(p);eq(reactions(r.events),[],'landed status suppresses later counter');ok(r.candidates.includes('retaliate'),'initial potential scan does not speculate future status');
}
// Equipment source grants are read through existing source contexts.
{
 const p=setup();plan(p).reactionPolicies=[pol('COUNTER','ENEMY','DENY')];p.sourceEffects.push({kind:'source_effect',id:'test.policy.source',scope:'holder',modifiers:[],triggers:[],grantReactionIds:[],reactionPolicies:[pol('COUNTER','SELF','IGNORE_DENY')]});p.equipment.push({id:'test.policy.equipment',sourceEffectId:'test.policy.source'});p.scenarios[0].equipment.push({unitId:enemy,equipmentId:'test.policy.equipment'});const r=scenario(p);eq(reactions(r.events),['retaliate'],'equipment ignore policy');
}
for(const [name,alter] of [['old profile',(p:any)=>p.ravenholdtProfile.id='ravenholdt-v35-dev3'],['unknown decision',(p:any)=>p.skills.find((s:any)=>s.id==='rh.kai.barrage').reactionPolicies[0].decision='BOGUS'],['duplicate',(p:any)=>p.skills.find((s:any)=>s.id==='rh.kai.barrage').reactionPolicies.push(pol('COUNTER','ENEMY','DENY'))],['nonduel',(p:any)=>p.skills.find((s:any)=>s.id==='rh.kai.barrage').combatRelation='NON_DUEL']] as [string,(p:any)=>void][]){const p=setup();plan(p).reactionPolicies=[pol('COUNTER','ENEMY','DENY')];alter(p);fail(()=>parseBattleContentPackV11(p),'reject '+name);}
console.log('RH35_DEV4_PASS '+assertions+' assertions');
