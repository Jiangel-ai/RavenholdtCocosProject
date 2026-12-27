/** RH35 DEV83 phased combat slice: real authoritative engine + scheduler, never production content. */
import { AuthoritativeBattleV11, ActionSchedulerV11, MovementSchedulerV11, TacticalPlaytestControllerV11, calculateDamageV11, parseBattleContentPackV11, selectTargetsRH35, revalidateTargetRH35 } from '../assets/scripts/Battle/Engine/V11';
import { potentialReactionsV11 } from '../assets/scripts/Battle/Engine/V11/ReactionCandidatePreview';
import type { DamageRequestV11, TargetQueryRH35 } from '../assets/scripts/Battle/Engine/V11';
declare function require(name:string):any;
const fs=require('fs');
fs.mkdirSync('tests/.build-reports/rh35',{recursive:true});
const base=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m1-development-battle.json','utf8'));
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
let assertions=0;const ok=(value:unknown,msg:string)=>{if(!value)throw Error('RH35_DEV9_INHERITED83P_FAIL '+msg);assertions++;};
const eq=(a:unknown,b:unknown,msg:string)=>ok(JSON.stringify(a)===JSON.stringify(b),msg+' actual='+JSON.stringify(a)+' expected='+JSON.stringify(b));
const fail=(f:()=>unknown,msg:string)=>{let failed=false;try{f();}catch{failed=true;}ok(failed,msg);};
const kai='rh.kai.1',enemy='rh.marauder.1',sid='scenario.v11-lab';
function setup(relation='DUEL') {
 const p=clone(base);
 p.contentVersion='rh-v35-dev83-test-only'; p.ravenholdtProfile.id='ravenholdt-v35-dev9';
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
const quota=(group:string,scope='ROUND',maxUses=1)=>({group:'q:'+group,scope,maxUses});
const operation=(id:string,operation:string,group:any,fields:any={})=>({id,kind:'action.manage',timing:'on_release',target:'self',operation,quota:group,...fields});
function skill(p:any,id:string,steps:any[],owner='rh.kai',targeting:any={mode:'self',team:'self',minRange:0,maxRange:0,lock:'lock_unit'}){
 const s=clone(p.skills.find((x:any)=>x.id==='rh.kai.barrage'));s.id=id;delete s.combatRelation;s.steps=steps;s.targeting=targeting;s.initialCosts=[];s.upkeepCosts=[];s.cooldownRounds=0;p.skills.push(s);p.units.find((x:any)=>x.id===owner).skillIds.push(id);return s;
}
function newPack(){const p=setup();p.units.find((u:any)=>u.id==='rh.kai').stats.actionCount=5;const b=p.skills.find((s:any)=>s.id==='rh.kai.barrage');b.cooldownMutable=true;return p;}
const cast=(s:ActionSchedulerV11,id:string,skillId:string,target?:string,actor=kai)=>s.perform({kind:'cast',actionId:id,unitId:actor,skillId,...(target?{target:{kind:'unit',unitId:target}}:{})});
const q=(b:AuthoritativeBattleV11,group:string,actor=kai)=>b.getUnit(actor).actionQuotaUsage?.['q:'+group];
const lorn='rh.lorn.1',occ='rh.occultist.1',elia='rh.elia.1',veil='rh.veil.2';
const query=(over:Partial<TargetQueryRH35>={}):TargetQueryRH35=>({anchor:'CASTER',team:'enemy',range:null,sort:[],limit:null,...over});
const qs=(id:string,q:TargetQueryRH35,kind='heal',fields:any={})=>({id,kind,timing:'on_release',target:'query',targetQuery:q,...(kind==='heal'?{flat:10,stat:null,coefficientBp:0}:{}),...fields});
function fixture(){
 const p=newPack(),u=p.scenarios[0].units;p.scenarios[0].interactables=[];p.scenarios[0].deployment.maxUnits=4;
 u.find((x:any)=>x.instanceId===lorn).hp=8;
 u.find((x:any)=>x.instanceId===enemy).hp=100;
 u.find((x:any)=>x.instanceId===occ).hp=51;
 // Same current ratio as marauder but different raw HP; equal ratios are exact.
 p.units.find((x:any)=>x.id==='occultist').stats.maxHp=102;
 u.push({instanceId:elia,templateId:'rh.elia',teamId:'blue',position:{x:2,y:3},hp:5});
 u.push({instanceId:veil,templateId:'rh.veil',teamId:'blue',position:{x:1,y:1},hp:8});
 p.scenarios[0].deployment.allowedTiles.push({x:2,y:3},{x:1,y:1});
 p.effects.find((e:any)=>e.id==='test.debuff').tags=['test_mark'];
 p.effects.find((e:any)=>e.id==='test.high').modifiers=[{propertyId:'stat.atk',operation:'add_flat',value:100}];
 return p;
}
const ids=(b:AuthoritativeBattleV11,q:TargetQueryRH35,bind:any={casterId:kai})=>selectTargetsRH35(b,q,bind).unitIds;
const makeSkill=(p:any,id:string,steps:any[],targeting:any={mode:'self',team:'self',minRange:0,maxRange:0,lock:'lock_unit'})=>{const x=skill(p,id,steps,'rh.kai',targeting);x.combatRelation='NON_DUEL';return x;};
const apply=(b:AuthoritativeBattleV11,targetUnitId:string,effectId:string)=>b.execute('apply-'+targetUnitId+'-'+effectId,c=>c.applyEffect({targetUnitId,effectId,source:{kind:'skill',contentId:'test',casterUnitId:kai}}));

const heal=(id='heal')=>({id,kind:'heal',timing:'on_release',target:'self',flat:5,stat:null,coefficientBp:0});
const trig=(group:any,eventType='holder.action_end',steps:any[]=[heal()],conditions:any[]=[])=>({eventType,conditions,steps,triggerQuota:group});
const effect=(p:any,id:string,triggers:any[])=>{const e=p.effects.find((e:any)=>e.id===id);e.triggers=triggers;e.duration={clock:'round_end',value:5,startPolicy:'next_eligible'};e.modifiers=[];return e;};
const equip=(p:any,unitId:string,triggers:any[])=>{p.sourceEffects.push({kind:'source_effect',id:'test.quota.source',scope:'holder',modifiers:[],triggers,grantReactionIds:[]});p.equipment.push({id:'test.quota.equipment',sourceEffectId:'test.quota.source'});p.scenarios[0].equipment.push({unitId,equipmentId:'test.quota.equipment'});};
const tick=(b:AuthoritativeBattleV11,id=kai)=>b.execute('tick',x=>{x.beginActivation(id);x.beginAction(id);x.finishAction(id);x.finishActivation(id);});
const uses=(r:any,group:string)=>r.transaction.committedChanges.filter((c:any)=>c.kind==='trigger.quota.used'&&c.reasonCode==='q:'+group);
// Status and equipment share one ROUND group by holder. Suppressed trigger still ticks/ages.
{
 const p=fixture();const g=quota('clock');effect(p,'test.low',[trig(g)]);effect(p,'test.high',[trig(g)]);equip(p,kai,[trig(g)]);const b=new AuthoritativeBattleV11(p,sid);
 apply(b,kai,'test.low');apply(b,kai,'test.high');const a=tick(b);eq(uses(a,'clock').length,1,'one status/equipment quota');eq(q(b,'clock'),{scope:'ROUND',stamp:1,used:1},'persisted quota');eq(uses(tick(b),'clock').length,0,'same round suppressed');
 const saved=b.snapshot();eq(AuthoritativeBattleV11.restore(p,saved).snapshot(),saved,'round ledger restores');let tamper:any=clone(saved);tamper.units.find((u:any)=>u.unitId===kai).actionQuotaUsage['q:clock'].used=2;fail(()=>AuthoritativeBattleV11.restore(p,tamper),'over quota rejected');
 b.execute('round',x=>x.finishRound());eq(uses(tick(b),'clock').length,1,'round renews');eq(q(b,'clock')?.stamp,2,'stamp new round');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-clock-trace.json',JSON.stringify(a.transaction,null,2));
}
// ROOT_ACTION limit spans recursive event dispatch and separate instance grants; no persisted root key.
{
 const p=fixture();const g=quota('recursive','ROOT_ACTION');const app={id:'new',kind:'effect.apply',timing:'on_release',target:'self',effectId:'test.high'};effect(p,'test.low',[trig(g,'effect.applied',[app])]);effect(p,'test.high',[trig(g,'effect.applied',[app])]);const b=new AuthoritativeBattleV11(p,sid);
 const a=apply(b,kai,'test.low');eq(uses(a,'recursive').length,1,'recursive event only once');ok(b.getUnit(kai).effects.some(e=>e.effectId==='test.high'),'child applied');eq(q(b,'recursive'),undefined,'root ledger not persisted');const c=apply(b,kai,'test.debuff');eq(uses(c,'recursive').length,1,'root renews on next transaction');eq(AuthoritativeBattleV11.restore(p,b.snapshot()).snapshot(),b.snapshot(),'root absent snapshot');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-recursive-trace.json',JSON.stringify(a.transaction,null,2));
}
// Failed trigger condition does not consume; quota is per holder, not global.
{
 const p=fixture();const g=quota('perholder','BATTLE');effect(p,'test.low',[trig(g,'holder.action_end',[heal()],[{kind:'target.has_effect_tag',tag:'test_mark'}])]);effect(p,'test.high',[trig(g)]);const b=new AuthoritativeBattleV11(p,sid);apply(b,kai,'test.low');eq(uses(tick(b),'perholder').length,0,'condition skip free');apply(b,kai,'test.high');eq(uses(tick(b),'perholder').length,1,'later eligible');apply(b,lorn,'test.high');eq(uses(tick(b,lorn),'perholder').length,1,'different holder separate');b.execute('round',x=>x.finishRound());eq(uses(tick(b),'perholder').length,0,'battle not reset');
}
// Existing action management and equipment trigger share ROUND quota in the same ledger.
{
 const p=fixture();const g=quota('cross');equip(p,kai,[trig(g)]);skill(p,'test.cd',[operation('increase','INCREASE_COOLDOWN',g,{skillId:'rh.kai.barrage',rounds:1})]);const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');const a=cast(s,'cd','test.cd');eq(q(b,'cross')?.used,1,'active charged');eq(uses(a,'cross').length,0,'equipment skipped after active');eq(b.getSkillReadyRound(kai,'rh.kai.barrage'),2,'cooldown committed');
 const snap=b.snapshot();eq(AuthoritativeBattleV11.restore(p,snap).snapshot(),snap,'mixed ledger restore');
}
// Equipped on-hit passive is counted per admitted segment; root quota limits the whole three-hit cast.
{
 const p=fixture();p.units.find((u:any)=>u.id==='rh.kai').skillIds.push('test.passiveSkill');p.skills.find((s:any)=>s.id==='test.passiveSkill').passive.triggerQuota=quota('hit','ROOT_ACTION');p.units.find((u:any)=>u.id==='marauder').reactionIds=[];const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');const cmd={kind:'cast' as const,actionId:'hit',unitId:kai,skillId:'rh.kai.barrage',target:{kind:'unit' as const,unitId:enemy}};const before=b.snapshot();const preview=s.preview(cmd);eq(b.snapshot(),before,'preview pure');const a=s.perform(cmd);eq(a.transaction,preview.transaction,'preview parity');eq(uses(a,'hit').length,1,'three hits one quota');eq(a.transaction!.emittedEvents.filter(e=>e.type==='effect.applied'&&(e.payload as any).effectId==='test.passive').length,1,'one passive status');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-hit-trace.json',JSON.stringify(a.transaction,null,2));
}
// Pre-existing reaction quota and explicit shared round group both apply. A state trigger can block the reaction.
{
 const p=fixture();const g=quota('counter');p.reactions[0].triggerQuota=g;effect(p,'test.low',[trig(g,'unit.damaged')]);const b=new AuthoritativeBattleV11(p,sid);apply(b,enemy,'test.low');const s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');const a=cast(s,'attack','rh.kai.barrage',enemy);eq(uses(a,'counter').length,1,'damage trigger consumes before counter');eq(a.transaction!.emittedEvents.filter(e=>e.type==='reaction.executed').length,0,'counter blocked by shared quota');ok(!b.usedOrdinaryCounterRH35(enemy),'no hard counter allowance spent');ok(!potentialReactionsV11(b,kai,enemy,1,'rh.kai.barrage').some(x=>x.reactionId==='retaliate'),'preview filters exhausted');
}
{
 const p=fixture();p.reactions[0].triggerQuota=quota('counter','BATTLE');const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');const r=cast(s,'attack','rh.kai.barrage',enemy);eq(uses(r,'counter').length,1,'reaction charged');eq(r.transaction!.emittedEvents.filter(e=>e.type==='reaction.executed').length,1,'reaction actually executed');ok(b.usedOrdinaryCounterRH35(enemy),'ordinary counter quota retained');eq(q(b,'counter',enemy)?.used,1,'battle shared ledger');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-counter-trace.json',JSON.stringify(r.transaction,null,2));
}
// Rollback: quota, effects and events all restored. No-op heal still counts as admitted trigger.
{
 const p=fixture();effect(p,'test.low',[trig(quota('rollback'),'effect.applied')]);const b=new AuthoritativeBattleV11(p,sid),snap=b.snapshot();fail(()=>b.execute('fail',x=>{x.applyEffect({targetUnitId:kai,effectId:'test.low',source:{kind:'skill',contentId:'test',casterUnitId:kai}});x.flushTriggers();throw Error('rollback');}),'throw');eq(b.snapshot(),snap,'quota rollback exact');const a=apply(b,kai,'test.low');eq(uses(a,'rollback').length,1,'full hp admitted counts');
}
for(const [name,alter] of [
 ['old profile',(p:any)=>p.ravenholdtProfile.id='ravenholdt-v35-dev82'],
 ['invalid scope',(p:any)=>p.effects.find((e:any)=>e.id==='test.low').triggers[0].triggerQuota.scope='ACTION'],
 ['bad group',(p:any)=>p.effects.find((e:any)=>e.id==='test.low').triggers[0].triggerQuota.group='__proto__'],
 ['conflict',(p:any)=>p.reactions[0].triggerQuota=quota('validate','BATTLE')],
 ['misplaced',(p:any)=>p.skills[0].triggerQuota=quota('bad')],
 ['zero limit',(p:any)=>p.effects.find((e:any)=>e.id==='test.low').triggers[0].triggerQuota.maxUses=0],
] as [string,(p:any)=>void][]){const p=fixture();effect(p,'test.low',[trig(quota('validate'))]);alter(p);fail(()=>parseBattleContentPackV11(p),'reject '+name);}

// Multiple assist windows share one root budget; unrelated unit quotas remain independent.
{
 const p=fixture();const g=quota('assist','ROOT_ACTION');const model=clone(p.reactions[0]);for(const stage of ['before','during','after']){const r=clone(model);r.id='test.assist.'+stage;r.triggerQuota=g;r.requiredCapabilities=['reaction.assist'];r.trigger={window:'after_step',eventType:'combat.assist.'+stage,ownerRelation:'ally',reference:'source',conditions:[],range:{min:1,max:3,reference:'source'}};r.usage={maxPerRound:3,maxPerRootAction:1,maxPerTriggerEvent:1,cooldownRounds:0,allowReactionChain:false};r.steps=stage==='after'?[clone(model.steps[0])]:[{id:'assist.'+stage,timing:'on_release',kind:'effect.apply',target:'selected',effectId:stage==='before'?'test.low':'test.high'}];p.reactions.push(r);}
 p.units.find((u:any)=>u.id==='rh.lorn').reactionIds=['test.assist.before','test.assist.during','test.assist.after'];const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');const a=cast(s,'attack','rh.kai.barrage',enemy);eq(uses(a,'assist').length,1,'one assist across phases');eq(a.transaction!.emittedEvents.filter(e=>e.type==='reaction.executed'&&(e.payload as any).reactionId.startsWith('test.assist')).map(e=>(e.payload as any).reactionId),['test.assist.before'],'before admitted only');
}
// Guard shares a round group with equipment, and an exhausted group cannot redirect a target.
for(const spent of [false,true]){
 const p=fixture();const g=quota('guard');const r=clone(base.reactions.find((x:any)=>x.id==='intercept'));r.triggerQuota=g;r.trigger.range={min:1,max:2,reference:'target'};p.reactions.push(r);p.units.find((u:any)=>u.id==='occultist').reactionIds=['intercept'];p.units.find((u:any)=>u.id==='occultist').stats.maxHp=200;p.scenarios[0].units.find((u:any)=>u.instanceId===occ).position={x:3,y:3};if(spent)equip(p,occ,[trig(g)]);const b=new AuthoritativeBattleV11(p,sid);if(spent)tick(b,occ);const s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');const a=cast(s,'attack','rh.kai.barrage',enemy);eq(a.transaction!.emittedEvents.filter(e=>e.type==='reaction.intercepted').length,spent?0:1,'guard eligibility');eq(uses(a,'guard').length,spent?0:1,'guard admission');
}
// A healing passive group can cap a group heal across selected targets; no-op treatment counts admission.
{
 const p=fixture();const pas=p.skills.find((s:any)=>s.id==='test.passiveSkill');pas.passive={onHealCleanse:{maxCount:1,tagsAny:[]},triggerQuota:quota('heal','ROOT_ACTION')};p.units.find((u:any)=>u.id==='rh.kai').skillIds.push(pas.id);makeSkill(p,'test.heal',[qs('heal-many',query({team:'ally',sort:[{key:'distance',direction:'asc'}],limit:null}),'heal')]);const b=new AuthoritativeBattleV11(p,sid);apply(b,lorn,'test.debuff');apply(b,elia,'test.debuff');const s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');const a=cast(s,'heal','test.heal');eq(uses(a,'heal').length,1,'group healing quota once');ok(b.getUnit(lorn).effects.some(e=>e.effectId==='test.debuff')||b.getUnit(elia).effects.some(e=>e.effectId==='test.debuff'),'at least one debuff remains');
}

const inheritedAssertions=assertions;
// Same definition, two independent instances, each own lifetime quota.
{
 const p=fixture();const g=quota('instance','INSTANCE');const e=effect(p,'test.low',[trig(g)]);e.stacking={mode:'independent',scope:'global',maxStacks:1,refresh:'none'};
 const b=new AuthoritativeBattleV11(p,sid);apply(b,kai,'test.low');apply(b,kai,'test.low');const a=tick(b);eq(uses(a,'instance').length,2,'two independent quotas');
 const rows=b.getUnit(kai).effects.filter(e=>e.effectId==='test.low');eq(rows.map(e=>e.instanceTriggerUsage),[{'q:instance':1},{'q:instance':1}],'instance ledgers');eq(uses(tick(b),'instance').length,0,'lifetime exhausted');eq(q(b,'instance'),undefined,'not unit ledger');
 const snap=b.snapshot();eq(AuthoritativeBattleV11.restore(p,snap).snapshot(),snap,'instance save restore');const bad:any=clone(snap);bad.units.find((u:any)=>u.unitId===kai).effects[0].instanceTriggerUsage['q:instance']=2;fail(()=>AuthoritativeBattleV11.restore(p,bad),'invalid instance usage rejected');
 b.execute('remove',x=>x.removeEffect(rows[0].instanceId));apply(b,kai,'test.low');eq(uses(tick(b),'instance').length,1,'new instance fresh quota');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-instance-trace.json',JSON.stringify(a.transaction,null,2));
}
// Refresh keeps existing quota; expiration still advances independently of trigger budget.
{
 const p=fixture();const e=effect(p,'test.low',[trig(quota('refresh','INSTANCE'))]);e.stacking={mode:'unique_refresh',scope:'global',maxStacks:1,refresh:'reset'};e.duration={clock:'holder_action_end',value:2,startPolicy:'next_eligible'};
 const b=new AuthoritativeBattleV11(p,sid);apply(b,kai,'test.low');eq(uses(tick(b),'refresh').length,1,'first trigger');const id=b.getUnit(kai).effects[0].instanceId;apply(b,kai,'test.low');eq(b.getUnit(kai).effects[0].instanceId,id,'refresh same id');eq(uses(tick(b),'refresh').length,0,'refresh not reset');tick(b);ok(!b.getUnit(kai).effects.some(e=>e.instanceId===id),'exhausted instance expires');
}
// Success quota: full HP does not consume net use, injured holder does, then suppress.
{
 const p=fixture();const g={...quota('success','INSTANCE'),consumption:'SUCCESS'};effect(p,'test.low',[trig(g)]);const b=new AuthoritativeBattleV11(p,sid);apply(b,kai,'test.low');const a=tick(b);eq(uses(a,'success').length,1,'success reserve');eq(a.transaction!.committedChanges.filter(c=>c.kind==='trigger.quota.refunded').length,1,'no-op refunded');eq(b.getUnit(kai).effects[0].instanceTriggerUsage,undefined,'no net charge');
 // A separate holder begins injured in fixture.
 apply(b,elia,'test.low');const hp=b.getUnit(elia).hp;const c=tick(b,elia);eq(b.getUnit(elia).hp,hp+5,'actual heal');eq(c.transaction!.committedChanges.filter(c=>c.kind==='trigger.quota.refunded').length,0,'no refund on heal');eq(b.getUnit(elia).effects[0].instanceTriggerUsage,{'q:success':1},'success consumed');eq(uses(tick(b,elia),'success').length,0,'success quota exhausted');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-success-trace.json',JSON.stringify({noop:a.transaction,success:c.transaction},null,2));
}
// Heal cleanse success mode can skip an earlier target without removable debuffs.
{
 const p=fixture();const pas=p.skills.find((s:any)=>s.id==='test.passiveSkill');pas.passive={onHealCleanse:{maxCount:2,tagsAny:[]},triggerQuota:{...quota('cleanse-success','ROOT_ACTION'),consumption:'SUCCESS'}};p.units.find((u:any)=>u.id==='rh.kai').skillIds.push(pas.id);makeSkill(p,'test.heal',[heal('heal-self-first'),qs('heal-many',query({team:'ally',sort:[{key:'distance',direction:'asc'}],limit:null}),'heal')]);const b=new AuthoritativeBattleV11(p,sid);apply(b,elia,'test.debuff');const s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');const a=cast(s,'heal-success','test.heal');ok(!b.getUnit(elia).effects.some(e=>e.effectId==='test.debuff'),'later target cleansed after no-op');ok(a.transaction!.committedChanges.some(c=>c.kind==='trigger.quota.refunded'),'no-op cleanse refunded');
}
// Content gates: unsupported success reactions, instance on sources, old profile, manipulation.
for(const [name,alter] of [
 ['old profile',(p:any)=>p.ravenholdtProfile.id='ravenholdt-v35-dev83'],
 ['source instance',(p:any)=>equip(p,kai,[trig(quota('other','INSTANCE'))])],
 ['reaction success',(p:any)=>p.reactions[0].triggerQuota={...quota('r'),consumption:'SUCCESS'}],
 ['instance transfer',(p:any)=>p.effects.find((e:any)=>e.id==='test.low').statusManipulation={operations:['TRANSFER'],maxDuration:5}],
 ['unknown consumption',(p:any)=>p.effects.find((e:any)=>e.id==='test.low').triggers[0].triggerQuota.consumption='OTHER'],
] as [string,(p:any)=>void][]){const p=fixture();effect(p,'test.low',[trig(quota('instance','INSTANCE'))]);alter(p);fail(()=>parseBattleContentPackV11(p),'reject '+name);}
// Profession ownership materialized, not auto-equipped, including a second ranger template.
{
 const p=fixture();const r=p.units.find((u:any)=>u.id==='rh.kai');r.skillSlotCapacity=2;r.equippedSkillIds=['rh.kai.raven_pierce'];r.skillIds=r.skillIds.filter((id:string)=>id!=='rh.kai.barrage');
 const second=clone(r);second.id='test.ranger2';second.equippedSkillIds=[];p.units.push(second);
 p.professionSkillGrants={ranger:['rh.kai.barrage','test.passiveSkill']};const original=clone(p);const parsed=parseBattleContentPackV11(p);eq(p,original,'grant parse pure');
 for(const id of [r.id,second.id]){const u=parsed.units.find(u=>u.id===id)!;ok(u.skillIds.includes('rh.kai.barrage')&&u.skillIds.includes('test.passiveSkill'),'profession owns both');ok(!u.equippedSkillIds!.includes('test.passiveSkill'),'no passive autoequip');}
 const b=new AuthoritativeBattleV11(p,sid);eq(b.equippedPassives(kai).length,0,'owned passive not effective');eq(AuthoritativeBattleV11.restore(p,b.snapshot()).snapshot(),b.snapshot(),'materialized pack fingerprint restore');
 const bad=clone(p);delete bad.units.find((u:any)=>u.id==='rh.kai').equippedSkillIds;fail(()=>parseBattleContentPackV11(bad),'require explicit loadout');
 const wrong=clone(p);wrong.ravenholdtProfile.id='ravenholdt-v35-dev83';fail(()=>parseBattleContentPackV11(wrong),'old profile no grants');
 const unknown=clone(p);unknown.professionSkillGrants.ranger.push('missing');fail(()=>parseBattleContentPackV11(unknown),'unknown grant rejected');
}
console.log('RH35_DEV9_INHERITED83P_PASS '+(assertions-inheritedAssertions)+' new assertions; '+inheritedAssertions+' inherited DEV83 assertions');
