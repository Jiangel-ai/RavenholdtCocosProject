/** RH35 DEV3 phased combat slice: real authoritative engine + scheduler, never production content. */
import { AuthoritativeBattleV11, ActionSchedulerV11, calculateDamageV11, parseBattleContentPackV11 } from '../assets/scripts/Battle/Engine/V11';
import type { DamageRequestV11 } from '../assets/scripts/Battle/Engine/V11';
declare function require(name:string):any;
const fs=require('fs');
fs.mkdirSync('tests/.build-reports/rh35',{recursive:true});
const base=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m1-development-battle.json','utf8'));
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
let assertions=0;const ok=(value:unknown,msg:string)=>{if(!value)throw Error('RH35_DEV3_FAIL '+msg);assertions++;};
const eq=(a:unknown,b:unknown,msg:string)=>ok(JSON.stringify(a)===JSON.stringify(b),msg+' actual='+JSON.stringify(a)+' expected='+JSON.stringify(b));
const fail=(f:()=>unknown,msg:string)=>{let failed=false;try{f();}catch{failed=true;}ok(failed,msg);};
const kai='rh.kai.1',enemy='rh.marauder.1',sid='scenario.v11-lab';
function setup(relation='DUEL') {
 const p=clone(base);
 p.contentVersion='rh-v35-dev3-test-only'; p.ravenholdtProfile.id='ravenholdt-v35-dev3';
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
// Three primary segments before ordinary retaliation, no FOLLOWUP.
{
 const p=setup();plan(p);const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');
 const cmd={kind:'cast' as const,actionId:'phase',unitId:kai,skillId:'rh.kai.barrage',target:{kind:'unit' as const,unitId:enemy}};
 const snap=b.snapshot(),preview=s.preview(cmd);eq(b.snapshot(),snap,'preview pure');const done=s.perform(cmd);
 eq(preview.transaction?.emittedEvents,done.transaction?.emittedEvents,'preview parity');
 const e=[...done.transaction!.emittedEvents];eq(damageSteps(e),['primary.1','primary.2','primary.3'],'all 3 are main segments');
 ok(eventIndex(e,'reaction.executed')>eventIndex(e,'hit.validated',x=>x.stepId==='primary.3'),'counter after all');
 eq(e.filter(x=>x.type==='reaction.executed').length,1,'one counter');eq(b.getUnit(enemy).hp,110,'3 x 30');
 const bad=setup();plan(bad).steps.find((x:any)=>x.id==='primary.3').combatPhase='FOLLOWUP';fail(()=>parseBattleContentPackV11(bad),'followup rejected');
}
function preempt(p:any){const r=clone(p.reactions[0]);r.id='test.preempt';r.trigger.eventType='combat.preempt';p.reactions.push(r);p.units.find((u:any)=>u.id==='marauder').reactionIds=['test.preempt','retaliate'];}
// Preempt moves normal counter before primary, shares one quota even with two grants.
{
 const p=setup();plan(p);preempt(p);const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');
 const e=[...cast(s,'rh.kai.barrage','preempt').transaction!.emittedEvents];
 const r=e.filter(x=>x.type==='reaction.executed');eq(r.length,1,'preempt consumes shared counter');eq((r[0] as any).payload.reactionId,'test.preempt','preempt chosen');
 ok(eventIndex(e,'reaction.executed')<eventIndex(e,'hit.validated',x=>x.sourceUnitId===kai),'before first segment');
 eq(damageSteps(e).length,3,'survivor all 3 segments');eq(AuthoritativeBattleV11.restore(p,b.snapshot()).snapshot(),b.snapshot(),'preempt restore');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev3-preempt-trace.json',JSON.stringify(e,null,2));
}
{
 const p=setup();preempt(p);p.scenarios[0].units.find((u:any)=>u.instanceId===kai).hp=1;
 p.units.find((u:any)=>u.id==='marauder').stats.atk=1000;p.units.find((u:any)=>u.id==='marauder').stats.matk=1000;
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');const r=cast(s,'rh.kai.barrage','preempt-death');
 eq(r.result.status,'terminated','preempt kills caster');eq(damageSteps([...r.transaction!.emittedEvents]),[],'no main on dead caster');
}
// Explicit allied support before and during, one attack after, no recursive normal counter/assist.
function assists(p:any){
 const reaction=clone(p.reactions[0]);const damage=clone(reaction.steps[0]);
 for(const stage of ['before','during','after']){
  const r=clone(reaction);r.id='test.assist.'+stage;r.requiredCapabilities=['reaction.assist'];r.trigger={window:'after_step',eventType:'combat.assist.'+stage,ownerRelation:'ally',reference:'source',conditions:[],range:{min:1,max:3,reference:'source'}};
  r.usage={maxPerRound:2,maxPerRootAction:1,maxPerTriggerEvent:1,cooldownRounds:0,allowReactionChain:false};
  r.steps=stage==='after'?[damage]:[{id:'assist.'+stage,timing:'on_release',kind:'effect.apply',target:'selected',effectId:stage==='before'?'test.low':'test.high'}];p.reactions.push(r);
 }
 p.units.find((u:any)=>u.id==='rh.lorn').reactionIds=['test.assist.before','test.assist.during','test.assist.after'];
}
{
 const p=setup();plan(p);assists(p);const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');
 const e=[...cast(s,'rh.kai.barrage','assist').transaction!.emittedEvents];
 const ri=(id:string)=>eventIndex(e,'reaction.executed',x=>x.reactionId===id);
 ok(ri('test.assist.before')>=0&&ri('test.assist.before')<ri('test.assist.during')&&ri('test.assist.during')<eventIndex(e,'hit.validated',x=>x.sourceUnitId===kai),'assist before and during entry');
 ok(ri('retaliate')<ri('test.assist.after'),'after assist after counter');
 eq(e.filter(x=>x.type==='reaction.executed').length,4,'no recursive reaction chain');
 ok(e.some(x=>x.type==='damage.applied'&&x.payload.sourceUnitId==='rh.lorn.1'&&x.payload.targetUnitId===enemy),'assist hits defender');
 ok(b.getUnit(kai).effects.some(x=>x.effectId==='test.high'),'during assist on actual attacker');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev3-assist-trace.json',JSON.stringify(e,null,2));
}
// Guard geometry: distance 1 excludes diagonals; radius 2 includes diagonal, excludes (2,1).
function guard(p:any,max:number,position:any){const g=clone(base.reactions.find((r:any)=>r.id==='intercept'));g.trigger.range={min:1,max,reference:'target'};g.usage.maxPerRound=2;p.reactions.push(g);const u=p.units.find((x:any)=>x.id==='occultist');u.reactionIds=['intercept','retaliate'];u.stats.maxHp=200;u.stats.def=50;p.scenarios[0].units.find((x:any)=>x.instanceId==='rh.occultist.1').position=position;}
for(const [max,pos,intercept] of [[1,{x:4,y:3},false],[1,{x:3,y:3},true],[2,{x:4,y:3},true],[2,{x:5,y:3},false]] as [number,any,boolean][]){
 const p=setup();guard(p,max,pos);const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');const e=[...cast(s,'rh.kai.barrage','guard').transaction!.emittedEvents];
 eq(e.filter(x=>x.type==='reaction.intercepted').length,intercept?1:0,'diamond guard '+max+JSON.stringify(pos));
 eq(e.filter(x=>x.type==='damage.applied'&&x.payload.sourceUnitId===kai).map(x=>(x as any).payload.targetUnitId),Array(3).fill(intercept?'rh.occultist.1':enemy),'all main segments locked');
}
{
 const p=setup('NON_DUEL');guard(p,2,{x:3,y:3});const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');const e=cast(s,'rh.kai.barrage','nonduel').transaction!.emittedEvents;
 eq(e.filter(x=>x.type==='reaction.intercepted').length,0,'nonduel cannot guard');eq(e.filter(x=>x.type==='reaction.executed').length,0,'nonduel no counter');
}
// G07 source-free DOT: captured effective ATK, same instance/queue position; three policies and explicit full-stack rule.
function dot(p:any,policy:string,atCap='keep_existing'){
 const m=clone(p.effects.find((x:any)=>x.id==='test.debuff'));const dmg=clone(p.skills[0].steps[0].damage);
 Object.assign(dmg,{damageClass:'dot',attackKind:'fixed',attackElement:null,scaling:{stat:null,coefficientBp:0,flat:0}});Object.assign(dmg.flags,{ignoreDefense:true,applyElementRelation:false,canCrit:false,ignoreShield:false});
 m.id='test.snapshot';m.tags=['dot'];m.stacking={mode:'add_stacks',scope:'global',maxStacks:3,refresh:'reset'};m.duration={clock:'holder_action_end',value:2,startPolicy:'next_eligible'};m.dotSnapshot={policy,coefficientBp:2000,atCap};m.triggers=[{eventType:'holder.action_end',conditions:[],stackScaling:'linear',steps:[{id:'dot.tick',timing:'on_release',kind:'damage',target:'self',damage:dmg}]}];p.effects.push(m);
 // Capturer gets a temporary 50 attack bonus, then removed, then 100 bonus.
 for(const n of [50,100,150]){const e=clone(p.effects.find((x:any)=>x.id==='test.low'));e.id='test.atk'+n;e.modifiers=[{propertyId:'stat.atk',operation:'add_flat',value:n}];p.effects.push(e);}
}
for(const [policy,values,hp] of [['KEEP_FIRST',[100],140],['REPLACE_LATEST',[200],80],['PER_LAYER',[100,150,200],110]] as [string,number[],number][]){
 const p=setup();dot(p,policy);const b=new AuthoritativeBattleV11(p,sid);const src={kind:'skill' as const,contentId:'test.cast',casterUnitId:kai,sourceInstanceId:'secret.cast'};
 const apply=(core:AuthoritativeBattleV11)=>core.applyEffect({targetUnitId:enemy,effectId:'test.snapshot',source:src});
 b.execute('dot-apply1',x=>apply(x));const initial=b.getUnit(enemy).effects.find(e=>e.effectId==='test.snapshot')!;
 b.execute('dot-apply2',x=>{x.applyEffect({targetUnitId:kai,effectId:'test.atk50',source:src});apply(x);});
 b.execute('dot-apply3',x=>{x.removeEffect(x.getUnit(kai).effects.find(e=>e.effectId==='test.atk50')!.instanceId);x.applyEffect({targetUnitId:kai,effectId:'test.atk100',source:src});apply(x);});
 const e=b.getUnit(enemy).effects.find(e=>e.effectId==='test.snapshot')!;eq(e.dotAttackSnapshots,values,'DOT '+policy);eq(e.stacks,3,'stack 3');eq(e.createdSequence,initial.createdSequence,'queue sequence unchanged');
 eq(e.source,{kind:'unit',contentId:'test.snapshot'},'no caster identity');eq(AuthoritativeBattleV11.restore(p,b.snapshot()).snapshot(),b.snapshot(),'restore '+policy);
 const tamper:any=clone(b.snapshot());tamper.units.find((u:any)=>u.unitId===enemy).effects.find((v:any)=>v.effectId==='test.snapshot').dotAttackSnapshots=[-1];fail(()=>AuthoritativeBattleV11.restore(p,tamper),'bad snapshot');
 b.execute('dot-tick',x=>{x.beginActivation(enemy);x.beginAction(enemy);x.finishAction(enemy);});eq(b.getUnit(enemy).hp,hp,'DOT tick '+policy);
 eq(b.getUnit(kai).resources.strength,0,'DOT does not grant caster strength');
}
{
 const p=setup();dot(p,'PER_LAYER','replace_oldest');const b=new AuthoritativeBattleV11(p,sid);const src={kind:'skill' as const,contentId:'test.cast',casterUnitId:kai};
 b.execute('layer-cap',x=>{for(let i=0;i<3;i++)x.applyEffect({targetUnitId:enemy,effectId:'test.snapshot',source:src});x.applyEffect({targetUnitId:kai,effectId:'test.atk150',source:src});x.applyEffect({targetUnitId:enemy,effectId:'test.snapshot',source:src});});
 eq(b.getUnit(enemy).effects.find(e=>e.effectId==='test.snapshot')!.dotAttackSnapshots,[100,100,250],'replace oldest explicit at cap');
 const r=b.execute('cleanse',x=>x.cleanse(enemy,{category:'debuff',maxCount:1}));eq(r.result.length,1,'cleanse whole snapshot instance');eq(b.getUnit(enemy).effects.length,0,'all snapshot layers removed');
}
// New guard sort: closer south (Manhattan 1) beats diagonal northeast (Manhattan 2).
{
 const p=setup();p.scenarios[0].blocked=[];guard(p,2,{x:4,y:1});p.scenarios[0].units.push({instanceId:'south.guard',templateId:'occultist',teamId:'red',position:{x:3,y:3}});
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');const e=cast(s,'rh.kai.barrage','guard-sort').transaction!.emittedEvents;
 eq(e.filter(x=>x.type==='reaction.intercepted').map(x=>(x as any).payload.guardUnitId),['south.guard'],'near diamond first, not square clockwise');
}
{
 const p=setup();p.scenarios[0].blocked=[];guard(p,2,{x:3,y:1});p.scenarios[0].units.push({instanceId:'east.guard',templateId:'occultist',teamId:'red',position:{x:4,y:2}});
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');const e=cast(s,'rh.kai.barrage','guard-north').transaction!.emittedEvents;
 eq(e.filter(x=>x.type==='reaction.intercepted').map(x=>(x as any).payload.guardUnitId),['rh.occultist.1'],'same diamond ring north first');
}
// Preempt condition false permits a separate ordinary grant after primary.
{
 const p=setup();preempt(p);p.reactions.find((r:any)=>r.id==='test.preempt').trigger.conditions=[{kind:'target.has_effect_tag',tag:'preemptive'}];
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');const e=[...cast(s,'rh.kai.barrage','preempt-fallback').transaction!.emittedEvents];
 eq(e.filter(x=>x.type==='reaction.executed').map(x=>(x as any).payload.reactionId),['retaliate'],'preempt not granted by condition');ok(eventIndex(e,'reaction.executed')>eventIndex(e,'hit.validated',x=>x.sourceUnitId===kai),'ordinary fallback timing');
}
// DOT not evadable, applicable count shield protects one aggregate tick, then expires.
{
 const p=setup();dot(p,'PER_LAYER');const b=new AuthoritativeBattleV11(p,sid);const src={kind:'skill' as const,contentId:'test',casterUnitId:enemy};
 b.execute('dot-init',x=>{x.applyEffect({targetUnitId:kai,effectId:'test.snapshot',source:src});x.applyEffect({targetUnitId:kai,effectId:'test.evade',source:src});x.applyEffect({targetUnitId:kai,effectId:'test.dotshield',source:src});});
 b.execute('dot-shield-tick',x=>{x.beginActivation(kai);x.beginAction(kai);x.finishAction(kai);});
 eq(b.getUnit(kai).hp,200,'DOT count shield absorbs');eq(b.getUnit(kai).effects.find(e=>e.effectId==='test.evade')?.charges,2,'DOT never evades');eq(b.getUnit(kai).resources.strength,0,'shield no strength');
 ok(!b.getUnit(kai).effects.some(e=>e.effectId==='test.dotshield'),'count shield depleted');
 // Start next regular round to tick again. Low ATK 19 * 0.2 = 3, compatibility floor.
 b.execute('dot-finish',x=>x.finishActivation(kai));b.execute('dot-round',x=>x.finishRound());
 b.execute('dot-next',x=>{x.beginActivation(kai);x.beginAction(kai);x.finishAction(kai);});
 eq(b.getUnit(kai).hp,197,'DOT second tick');eq(b.getUnit(kai).resources.strength,1,'DOT receiver strength');ok(!b.getUnit(kai).effects.some(e=>e.effectId==='test.snapshot'),'DOT expired');
}
// Missing applying actor rejects atomically; old profiles refuse new mechanisms.
{
 const p=setup();dot(p,'KEEP_FIRST');const b=new AuthoritativeBattleV11(p,sid),before=b.snapshot();
 fail(()=>b.execute('bad-dot',x=>x.applyEffect({targetUnitId:enemy,effectId:'test.snapshot',source:{kind:'unit',contentId:'invalid'}})),'requires applier');eq(b.snapshot(),before,'rollback bad DOT');
 p.ravenholdtProfile.id='ravenholdt-v35-dev2';fail(()=>parseBattleContentPackV11(p),'old pack snapshot config rejected');
}
{
 const p=setup();preempt(p);p.ravenholdtProfile.id='ravenholdt-v35-dev2';fail(()=>parseBattleContentPackV11(p),'old pack preempt event rejected');
}
console.log('RH35_DEV3_PASS '+assertions+' assertions');
