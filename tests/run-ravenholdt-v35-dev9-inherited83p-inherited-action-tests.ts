/** RH35 DEV567 phased combat slice: real authoritative engine + scheduler, never production content. */
import { AuthoritativeBattleV11, ActionSchedulerV11, MovementSchedulerV11, TacticalPlaytestControllerV11, calculateDamageV11, parseBattleContentPackV11 } from '../assets/scripts/Battle/Engine/V11';
import { potentialReactionsV11 } from '../assets/scripts/Battle/Engine/V11/ReactionCandidatePreview';
import type { DamageRequestV11 } from '../assets/scripts/Battle/Engine/V11';
declare function require(name:string):any;
const fs=require('fs');
fs.mkdirSync('tests/.build-reports/rh35',{recursive:true});
const base=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m1-development-battle.json','utf8'));
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
let assertions=0;const ok=(value:unknown,msg:string)=>{if(!value)throw Error('RH35_DEV9_INHERITED83P_INHERITED_ACTION_FAIL '+msg);assertions++;};
const eq=(a:unknown,b:unknown,msg:string)=>ok(JSON.stringify(a)===JSON.stringify(b),msg+' actual='+JSON.stringify(a)+' expected='+JSON.stringify(b));
const fail=(f:()=>unknown,msg:string)=>{let failed=false;try{f();}catch{failed=true;}ok(failed,msg);};
const kai='rh.kai.1',enemy='rh.marauder.1',sid='scenario.v11-lab';
function setup(relation='DUEL') {
 const p=clone(base);
 p.contentVersion='rh-v35-dev567-test-only'; p.ravenholdtProfile.id='ravenholdt-v35-dev9';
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
// Shared quota across different skill definitions and action/round resets; no-op does not charge.
{
 const p=newPack(),group=quota('cooldowns');
 skill(p,'test.reduce',[operation('reduce','REDUCE_COOLDOWN',group,{skillId:'rh.kai.barrage',rounds:2})]);
 skill(p,'test.reset',[operation('reset','RESET_COOLDOWN',group,{skillId:'rh.kai.barrage'})]);
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');
 eq(cast(s,'noop','test.reset').result.status,'completed','no-op cast completed');eq(q(b,'cooldowns'),undefined,'no-op quota untouched');
 b.execute('set-CD',c=>c.setSkillCooldown(kai,'rh.kai.barrage',3));eq(b.getSkillReadyRound(kai,'rh.kai.barrage'),5,'initial CD ready round');
 const cmd={kind:'cast' as const,actionId:'reduce',unitId:kai,skillId:'test.reduce'};const before=b.snapshot();const forecast=s.preview(cmd);eq(b.snapshot(),before,'preview pure');
 const result=s.perform(cmd);eq(result.result.status,'completed','reduce completes');eq(forecast.transaction?.committedChanges,result.transaction?.committedChanges,'preview exact');
 eq(b.getSkillReadyRound(kai,'rh.kai.barrage'),3,'reduce absolute ready round');eq(q(b,'cooldowns'),{scope:'ROUND',stamp:1,used:1},'quota consumed');
 eq(cast(s,'limited','test.reset').result.status,'completed','limited business skip');eq(b.getSkillReadyRound(kai,'rh.kai.barrage'),3,'shared quota across skills');
 eq(AuthoritativeBattleV11.restore(p,b.snapshot()).snapshot(),b.snapshot(),'quota restore exact');
 s.finishActivation(kai,'finish');s.finishRound('round2');s.beginActivation(kai,'activation2');cast(s,'reset2','test.reset');eq(b.getSkillReadyRound(kai,'rh.kai.barrage'),2,'reset round2');eq(q(b,'cooldowns')?.stamp,2,'round scope renews');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-inherited-inherited-inherited-cooldown-trace.json',JSON.stringify(result.transaction,null,2));
}
// Action and battle quota stamp; multiple operations can share a group within one cast.
{
 const p=newPack();const ac=quota('action','ACTION'),bc=quota('battle','BATTLE');
 skill(p,'test.two',[operation('increase','INCREASE_COOLDOWN',ac,{skillId:'rh.kai.barrage',rounds:2}),operation('increase2','INCREASE_COOLDOWN',ac,{skillId:'rh.kai.barrage',rounds:2})]);
 skill(p,'test.battle',[operation('reset','RESET_COOLDOWN',bc,{skillId:'rh.kai.barrage'})]);
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'a');cast(s,'c1','test.two');eq(b.getSkillReadyRound(kai,'rh.kai.barrage'),3,'one action group use');eq(q(b,'action')?.stamp,1,'action stamp');cast(s,'c2','test.two');eq(b.getSkillReadyRound(kai,'rh.kai.barrage'),5,'action renewed');eq(q(b,'action')?.stamp,2,'second action stamp');cast(s,'c3','test.battle');eq(b.getSkillReadyRound(kai,'rh.kai.barrage'),1,'battle reset');
 s.finishActivation(kai,'f');s.finishRound('r2');s.beginActivation(kai,'a2');b.execute('new-CD',c=>c.setSkillCooldown(kai,'rh.kai.barrage',3));cast(s,'c4','test.battle');eq(b.getSkillReadyRound(kai,'rh.kai.barrage'),6,'battle quota persists');
 const snapshot=b.snapshot();const tamper=clone(snapshot) as any;tamper.units.find((u:any)=>u.unitId===kai).actionQuotaUsage['q:battle'].used=2;fail(()=>AuthoritativeBattleV11.restore(p,tamper),'tamper rejected');
}
// Movement range, quota, action separation, preview and save/restore.
{
 const p=newPack();p.units.find((u:any)=>u.id==='rh.kai').stats.actionCount=1;
 skill(p,'test.move',[operation('move','EXTRA_MOVE',quota('move'),{range:1})]);
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b),m=new MovementSchedulerV11(b);s.beginActivation(kai,'a');
 const normal=m.reachable(kai).find(r=>r.destination.x===1&&r.destination.y===2);ok(normal,'normal destination available');eq(m.perform({kind:'move',actionId:'normal',unitId:kai,destination:normal!.destination}).result.status,'completed','normal movement');eq(b.getMovementCommandsLeft(kai),0,'normal exhausted');
 const res=cast(s,'grant','test.move');eq(res.result.status,'completed','move grant');eq(b.getMovementCommandsLeft(kai),1,'extra command available');eq(b.getMovementCommandRange(kai),1,'extra range cap');eq(b.getActionOpportunitiesLeft(kai),0,'no extra action');
 const snap=b.snapshot();const restore=AuthoritativeBattleV11.restore(p,snap);eq(restore.snapshot(),snap,'pending movement persisted');const choices=m.reachable(kai);ok(choices.length>0,'extra destination available');ok(choices.every(x=>Math.abs(x.destination.x-1)+Math.abs(x.destination.y-2)<=1),'range honored');
 const far={kind:'move' as const,actionId:'far',unitId:kai,destination:{x:1,y:0}};eq(m.perform(far).result.status,'rejected','far rejected');eq(b.snapshot(),snap,'rejection no mutation');
 const command={kind:'move' as const,actionId:'extra',unitId:kai,destination:choices[0].destination};const preview=m.preview(command);eq(b.snapshot(),snap,'movement preview pure');const out=m.perform(command);eq(out.result.status,'completed','extra movement');eq(out.traversed,preview.traversed,'movement preview parity');eq(b.getMovementCommandsLeft(kai),0,'extra consumed');eq(b.getUnit(kai).actionEnds,1,'movement does not tick action end');eq(b.getUnit(kai).movedTilesSinceAction,1,'DOT movement tracked');s.finishActivation(kai,'end');eq(b.getUnit(kai).extraMovesGranted,0,'activation clears grant');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-inherited-inherited-inherited-move-trace.json',JSON.stringify([res.transaction,out.transaction],null,2));
}
// Self reactivation bounded per recipient per round and does not reset cooldown/quota.
{
 const p=newPack();const group=quota('again');skill(p,'test.again',[operation('grant','REACTIVATE',group)]);skill(p,'test.again2',[operation('grant2','REACTIVATE',quota('again2'))]);
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'a');const res=cast(s,'grant','test.again');eq(b.getUnit(kai).reactivationCredits,1,'credit granted');eq(q(b,'again')?.used,1,'grant quota consumed');cast(s,'second','test.again2');eq(q(b,'again2'),undefined,'recipient cap no quota consumed');s.finishActivation(kai,'f');s.beginActivation(kai,'again');eq(b.getUnit(kai).reactivationCredits,0,'credit consumed');eq(b.getUnit(kai).actionOpportunitiesUsed,0,'fresh activation opportunity');cast(s,'third','test.again2');eq(b.getUnit(kai).reactivationCredits,0,'recipient cap cannot reset by activation');eq(q(b,'again2'),undefined,'no new quota charge');s.finishActivation(kai,'f2');fail(()=>s.beginActivation(kai,'illegal3'),'third activation rejected');s.finishRound('r2');s.beginActivation(kai,'r2a');cast(s,'r2grant','test.again');eq(b.getUnit(kai).reactivationCredits,1,'round resets');s.finishActivation(kai,'r2f');s.finishRound('r3');eq(b.getUnit(kai).reactivationCredits,0,'unspent credit expires');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-inherited-inherited-inherited-reactivation-trace.json',JSON.stringify(res.transaction,null,2));
}
// Actual alternating host with self reactivation, no enemy reactions to obscure control.
{
 const p=newPack();p.units.find((u:any)=>u.id==='rh.kai').stats.actionCount=1;
 const s=skill(p,'test.again',[operation('grant','REACTIVATE',quota('again'))]);
 // Deployment uses the deployed unit's loadout: explicitly slot the new test skill.
 const host=new TacticalPlaytestControllerV11(p,sid,'blue');
 const entry=host.deployment.list().find(x=>x.instanceId===kai)!;ok(!!entry,'Kai deployed');
 // Equip through deployment API, then use actual host draft and commit.
 host.deployment.equip(kai,s.id,0);host.startBattle();
 const draft=host.plan(kai,'cast',{skillId:s.id});ok(draft.valid,'host self-reactivation preview valid');ok(host.commit(draft),'host cast committed');
 if(host.getStatus(kai)==='acting')ok(host.endHero(kai),'finish self activation');
 eq(host.getStatus(kai),'ready','alternating host reopened ready actor');ok(host.canControl(kai),'can select credited hero');const save=host.save();eq(TacticalPlaytestControllerV11.restore(p,save).save(),save,'host save restore after reactivation');ok(host.endHero(kai),'credited second activation');eq(host.battle!.getUnit(kai).reactivationCredits,0,'host consumed');
}
// Validator rejects old version, unknown quota, inconsistent scopes, unapproved target, forbidden operations.
{
 const p=newPack();skill(p,'test.reduce',[operation('reduce','REDUCE_COOLDOWN',quota('same'),{skillId:'rh.kai.barrage',rounds:1})]);
 const a=clone(p);a.ravenholdtProfile.id='ravenholdt-v35-dev56';fail(()=>parseBattleContentPackV11(a),'old profile rejects new fields');
 const b=clone(p);b.skills.find((x:any)=>x.id==='rh.kai.barrage').cooldownMutable=false;fail(()=>parseBattleContentPackV11(b),'protected cooldown rejected');
 const c=clone(p);skill(c,'test.conflict',[operation('reset','RESET_COOLDOWN',quota('same','BATTLE'),{skillId:'rh.kai.barrage'})]);fail(()=>parseBattleContentPackV11(c),'inconsistent shared group rejected');
 const d=clone(p);skill(d,'test.bad',[operation('bad','REACTIVATE',quota('bad','ACTION'))]);fail(()=>parseBattleContentPackV11(d),'action-scoped reactivation rejected');
 const e=clone(p);skill(e,'test.bad',[operation('bad','EXTRA_MOVE',quota('bad'),{range:1,target:'selected'})]);fail(()=>parseBattleContentPackV11(e),'target extra movement rejected');
 const f=clone(p);f.skills.find((x:any)=>x.id==='test.reduce').steps[0].quota.group='__proto__';fail(()=>parseBattleContentPackV11(f),'unsafe quota key rejected');
}
// Ally reactivation must update completed-set before a mid-activation save, not just the UI label.
{
 const p=newPack();p.units.find((u:any)=>u.id==='rh.kai').stats.actionCount=1;
 const ally='rh.lorn.1';const s=skill(p,'test.ally',[operation('grant','REACTIVATE',quota('ally'),{target:'selected'})],'rh.kai',{mode:'unit',team:'ally',minRange:1,maxRange:5,lock:'lock_unit'});
 const host=new TacticalPlaytestControllerV11(p,sid,'blue');host.deployment.equip(kai,s.id,0);host.startBattle();ok(host.endHero(ally),'ally completed first');eq(host.getStatus(ally),'standby','ally initially standby');
 const draft=host.plan(kai,'cast',{skillId:s.id,target:{kind:'unit',unitId:ally}});ok(draft.valid,'ally reactivation preview valid');ok(host.commit(draft),'ally reactivation commit');eq(host.battle!.getUnit(ally).reactivationCredits,1,'ally credit granted');eq(host.getStatus(ally),'ready','ally reopened immediately');const save=host.save();eq(TacticalPlaytestControllerV11.restore(p,save).save(),save,'mid-activation save consistency');
 if(host.getStatus(kai)==='acting')ok(host.endHero(kai),'finish grant actor');ok(host.canControl(ally),'ally eligible on next picker');ok(host.endHero(ally),'ally reactivated');eq(host.battle!.getUnit(ally).reactivationCredits,0,'ally credit consumed');
}
// Rollback on exception, after an actual valid authored action management step, including quota and CD.
{
 const p=newPack();skill(p,'test.reduce',[operation('reduce','REDUCE_COOLDOWN',quota('rollback'),{skillId:'rh.kai.barrage',rounds:1})]);const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'a');b.execute('set',c=>c.setSkillCooldown(kai,'rh.kai.barrage',3));
 const snap=b.snapshot(),original=b.manageAction.bind(b);b.manageAction=(...args)=>{original(...args);throw Error('test simulated exception');};fail(()=>cast(s,'fault','test.reduce'),'program exception propagated');eq(b.snapshot(),snap,'rollback quota and cooldown exact');
}
console.log('RH35_DEV9_INHERITED83P_INHERITED_ACTION_PASS '+assertions+' assertions');
