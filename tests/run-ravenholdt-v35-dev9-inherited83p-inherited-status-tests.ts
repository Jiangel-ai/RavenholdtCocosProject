/** RH35 DEV56 phased combat slice: real authoritative engine + scheduler, never production content. */
import { AuthoritativeBattleV11, ActionSchedulerV11, MovementSchedulerV11, calculateDamageV11, parseBattleContentPackV11 } from '../assets/scripts/Battle/Engine/V11';
import { potentialReactionsV11 } from '../assets/scripts/Battle/Engine/V11/ReactionCandidatePreview';
import type { DamageRequestV11 } from '../assets/scripts/Battle/Engine/V11';
declare function require(name:string):any;
const fs=require('fs');
fs.mkdirSync('tests/.build-reports/rh35',{recursive:true});
const base=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m1-development-battle.json','utf8'));
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
let assertions=0;const ok=(value:unknown,msg:string)=>{if(!value)throw Error('RH35_DEV9_INHERITED83P_INHERITED_STATUS_FAIL '+msg);assertions++;};
const eq=(a:unknown,b:unknown,msg:string)=>ok(JSON.stringify(a)===JSON.stringify(b),msg+' actual='+JSON.stringify(a)+' expected='+JSON.stringify(b));
const fail=(f:()=>unknown,msg:string)=>{let failed=false;try{f();}catch{failed=true;}ok(failed,msg);};
const kai='rh.kai.1',enemy='rh.marauder.1',sid='scenario.v11-lab';
function setup(relation='DUEL') {
 const p=clone(base);
 p.contentVersion='rh-v35-dev567-inherited-test-only'; p.ravenholdtProfile.id='ravenholdt-v35-dev9';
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
const src={kind:'skill' as const,contentId:'test.cast',casterUnitId:kai,sourceInstanceId:'test.source'};
const op=(operation:any,category:any,extra:any={})=>({operation,category,tagsAny:[],maxCount:1,...extra});
const get=(b:AuthoritativeBattleV11,u:string,id:string)=>b.getUnit(u).effects.find(e=>e.effectId===id);
function managed(p:any){
 for(const id of ['test.low','test.high','test.debuff']){
  const e=p.effects.find((v:any)=>v.id===id);Object.assign(e,{tags:[e.category],dispel:{dispellable:true,tags:[e.category]},stacking:{mode:'add_stacks',scope:'global',maxStacks:3,refresh:'reset'},duration:{clock:'holder_action_end',value:2,startPolicy:'next_eligible'},modifiers:[],triggers:[],statusManipulation:{operations:['REVERSE','STEAL','TRANSFER','REDUCE_STACKS','EXTEND_DURATION','REDUCE_DURATION'],maxDuration:5}});
 }
 const low=p.effects.find((v:any)=>v.id==='test.low'); low.modifiers=[{propertyId:'stat.atk',operation:'add_flat',value:10}];
 const deb=p.effects.find((v:any)=>v.id==='test.debuff'); deb.modifiers=[{propertyId:'stat.atk',operation:'add_flat',value:-10}];
 return p;
}
function apply(b:AuthoritativeBattleV11,u:string,id:string,n=1){b.execute('apply-'+u+id+n,x=>{for(let i=0;i<n;i++)x.applyEffect({targetUnitId:u,effectId:id,source:src});});}
function act(b:AuthoritativeBattleV11,name:string,options:any,selected=enemy){return b.execute(name,x=>x.manageStatus(kai,selected,options));}
// FIFO steal preserves stacks/duration and adds to destination queue, never prioritizes high-priority buff.
{
 const p=managed(setup());const b=new AuthoritativeBattleV11(p,sid);
 apply(b,enemy,'test.low',2);apply(b,enemy,'test.high');apply(b,kai,'test.high');
 const old=get(b,enemy,'test.low')!;const last=get(b,kai,'test.high')!;
 const r=act(b,'steal',op('STEAL','buff',{onConflict:'skip'}));eq(r.result,[old.instanceId],'FIFO steal');
 ok(!get(b,enemy,'test.low'),'source removed');ok(!!get(b,enemy,'test.high'),'later buff remains');
 const stolen=get(b,kai,'test.low')!;eq(stolen.stacks,2,'stacks preserved');eq(stolen.remainingDuration,2,'duration preserved');ok(stolen.createdSequence>last.createdSequence,'new queue tail');ok(stolen.instanceId!==old.instanceId,'new instance identity');eq(b.getStats(kai).atk,120,'derived stats updated');
 eq(AuthoritativeBattleV11.restore(p,b.snapshot()).snapshot(),b.snapshot(),'steal restore');
 const again=act(b,'conflict',op('STEAL','buff',{onConflict:'skip'}));eq(again.result,[],'duplicate skip');ok(!!get(b,enemy,'test.high'),'conflict preserves source');
 const trans=act(b,'transfer',op('TRANSFER','buff',{onConflict:'skip',tagsAny:['buff'],maxCount:2}));eq(trans.result,[stolen.instanceId],'transfer only eligible non-conflict');ok(!!get(b,enemy,'test.low'),'transfer returned');ok(!get(b,kai,'test.low'),'transfer removed source');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-inherited-inherited-inherited-inherited-status-trace.json',JSON.stringify(r.transaction.emittedEvents,null,2));
}
// Reversal explicit mapping, preserves duration/stacks, adjusts attributes, creates tail.
{
 const p=managed(setup());const b=new AuthoritativeBattleV11(p,sid);apply(b,enemy,'test.low',2);apply(b,enemy,'test.high');
 const before=get(b,enemy,'test.low')!;
 const r=act(b,'reverse',op('REVERSE','buff',{onConflict:'skip',reverseMap:{'test.low':'test.debuff'}}));eq(r.result,[before.instanceId],'reverse mapping selected');ok(!get(b,enemy,'test.low'),'old buff removed');const d=get(b,enemy,'test.debuff')!;eq(d.stacks,2,'reverse stacks');eq(d.remainingDuration,2,'reverse duration');ok(d.createdSequence>get(b,enemy,'test.high')!.createdSequence,'reverse tail');eq(b.getStats(enemy).atk,0,'reverse derived attack clamped');
 const ext=act(b,'extend',op('EXTEND_DURATION','debuff',{amount:9}));eq(ext.result,[d.instanceId],'extended');eq(get(b,enemy,'test.debuff')!.remainingDuration,5,'duration cap');
 eq(get(b,enemy,'test.debuff')!.createdSequence,d.createdSequence,'extend queue unchanged');
 act(b,'reduce-stack',op('REDUCE_STACKS','debuff',{amount:1,layerOrder:'newest'}));eq(get(b,enemy,'test.debuff')!.stacks,1,'reduce stack');eq(get(b,enemy,'test.debuff')!.createdSequence,d.createdSequence,'reduce queue unchanged');
 act(b,'reduce-time',op('REDUCE_DURATION','debuff',{amount:5}));ok(!get(b,enemy,'test.debuff'),'duration zero removes');
}
// Target immunity or not opted in must not consume selected instance.
{
 const p=managed(setup());const e=p.effects.find((x:any)=>x.id==='test.passive');e.immunities=[{kind:'effect.immunity',onGain:'block_new',match:{effectIds:['test.low']}}];
 const b=new AuthoritativeBattleV11(p,sid);apply(b,kai,'test.passive');apply(b,enemy,'test.low');apply(b,enemy,'test.countshield');
 eq(act(b,'immune',op('STEAL','buff',{onConflict:'skip',maxCount:3})).result,[],'immune/uncategorized excluded');ok(!!get(b,enemy,'test.low'),'immune preserves source');eq(get(b,enemy,'test.countshield')!.charges,3,'countshield unmodified');
 const snap=b.snapshot();fail(()=>b.execute('rollback',x=>{x.manageStatus(kai,enemy,op('REDUCE_STACKS','buff',{amount:1,layerOrder:'oldest'}));throw Error('test rollback');}),'transaction rollback');eq(b.snapshot(),snap,'rollback exact');
}
// Real cast step with pure preview + exact authoritative replay.
{
 const p=managed(setup());const s=clone(p.skills.find((v:any)=>v.id==='rh.kai.barrage'));s.id='test.steal';delete s.combatRelation;s.steps=[{kind:'effect.manage',id:'steal',timing:'on_release',target:'selected',...op('STEAL','buff',{onConflict:'skip'})}];p.skills.push(s);p.units.find((u:any)=>u.id==='rh.kai').skillIds.push(s.id);
 const b=new AuthoritativeBattleV11(p,sid);apply(b,enemy,'test.low');const sched=new ActionSchedulerV11(b);sched.beginActivation(kai,'activate');const cmd={kind:'cast' as const,actionId:'steal-skill',unitId:kai,skillId:s.id,target:{kind:'unit' as const,unitId:enemy}};const snap=b.snapshot();const preview=sched.preview(cmd);eq(b.snapshot(),snap,'preview pure');const result=sched.perform(cmd);eq(result.result.status,'completed','actual cast completed');eq(preview.transaction?.emittedEvents,result.transaction?.emittedEvents,'preview parity');ok(!!get(b,kai,'test.low'),'cast steal applied');
 const bad=clone(p);bad.ravenholdtProfile.id='ravenholdt-v35-dev4';fail(()=>parseBattleContentPackV11(bad),'old profile rejects status management');
 const bad2=clone(p);delete bad2.skills.find((v:any)=>v.id==='test.steal').steps[0].onConflict;fail(()=>parseBattleContentPackV11(bad2),'explicit conflict required');
}
function dot(p:any,tickMode='aggregate',movePenaltyBp=0,holderMaxHpBp=0){
 const m=clone(p.effects.find((x:any)=>x.id==='test.debuff'));const dmg=clone(p.skills[0].steps[0].damage);
 Object.assign(dmg,{damageClass:'dot',attackKind:'fixed',attackElement:null,scaling:{stat:null,coefficientBp:0,flat:0}});Object.assign(dmg.flags,{ignoreDefense:true,applyElementRelation:false,canCrit:false,ignoreShield:false});
 Object.assign(m,{id:'test.snapshot',category:'debuff',tags:['dot'],dispel:{dispellable:true,tags:['debuff']},stacking:{mode:'add_stacks',scope:'global',maxStacks:3,refresh:'reset'},duration:{clock:'holder_action_end',value:2,startPolicy:'next_eligible'},dotSnapshot:{policy:'PER_LAYER',coefficientBp:2000,atCap:'keep_existing',dynamic:{tickMode,movePenaltyBp,holderMaxHpBp}},statusManipulation:{operations:['TRANSFER','REDUCE_STACKS','EXTEND_DURATION','REDUCE_DURATION'],maxDuration:5},modifiers:[],triggers:[{eventType:'holder.action_end',conditions:[],stackScaling:'linear',steps:[{id:'dot.tick',timing:'on_release',kind:'damage',target:'self',damage:dmg}]}]});p.effects.push(m);
 const atk=clone(p.effects.find((x:any)=>x.id==='test.low'));atk.id='test.atk50';atk.modifiers=[{propertyId:'stat.atk',operation:'add_flat',value:50}];delete atk.statusManipulation;p.effects.push(atk);
}
function tick(b:AuthoritativeBattleV11,id=enemy){return b.execute('tick',x=>{x.beginActivation(id);x.beginAction(id);x.finishAction(id);});}
// DOT uses per-layer values and one packet per layer if explicitly configured.
for(const mode of ['aggregate','per_layer']){
 const p=managed(setup());dot(p,mode,0,500);const b=new AuthoritativeBattleV11(p,sid);
 apply(b,enemy,'test.snapshot');apply(b,kai,'test.atk50');apply(b,enemy,'test.snapshot');apply(b,enemy,'test.dotshield');apply(b,enemy,'test.evade');
 const d=get(b,enemy,'test.snapshot')!;eq(d.dotAttackSnapshots,[100,150],'snapshot values');eq(d.source,{kind:'unit',contentId:'test.snapshot'},'source free');
 const r=tick(b);eq(b.getUnit(enemy).hp,mode==='aggregate'?200:160,'per layer vs aggregate shield');eq(get(b,enemy,'test.evade')!.charges,2,'DOT does not consume evade');ok(!get(b,enemy,'test.dotshield'),'shield consumed');eq(b.getUnit(kai).resources.strength,0,'no caster strength');eq(AuthoritativeBattleV11.restore(p,b.snapshot()).snapshot(),b.snapshot(),'DOT restore');
 if(mode==='per_layer')fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-inherited-inherited-inherited-inherited-dot-trace.json',JSON.stringify(r.transaction.emittedEvents,null,2));
}
// Remove oldest/newest snapshot aligned with layer count, duration refresh unchanged.
for(const order of ['oldest','newest']){
 const p=managed(setup());dot(p);const b=new AuthoritativeBattleV11(p,sid);apply(b,enemy,'test.snapshot');apply(b,kai,'test.atk50');apply(b,enemy,'test.snapshot');const old=get(b,enemy,'test.snapshot')!;
 act(b,'reduce-dot',op('REDUCE_STACKS','debuff',{amount:1,layerOrder:order,tagsAny:['debuff']}));const d=get(b,enemy,'test.snapshot')!;eq(d.dotAttackSnapshots,order==='oldest'?[150]:[100],'layer order '+order);eq(d.stacks,1,'snapshot layer aligned');eq(d.createdSequence,old.createdSequence,'snapshot queue retained');tick(b);eq(b.getUnit(enemy).hp,order==='oldest'?170:180,'remaining layer damage');
}
// Movement dynamic term uses actual tile entries since last action, persists in saves.
{
 const p=managed(setup());dot(p,'aggregate',500,0);const b=new AuthoritativeBattleV11(p,sid);apply(b,enemy,'test.snapshot');
 b.execute('activate-move',x=>x.beginActivation(enemy));const m=new MovementSchedulerV11(b).perform({kind:'move',actionId:'move',unitId:enemy,destination:{x:5,y:2}});eq(m.result.status,'completed','movement scheduler completed');eq(m.traversed.length,2,'two committed entries');eq(b.getUnit(enemy).movedTilesSinceAction,2,'actual tile entries');
 const restored=AuthoritativeBattleV11.restore(p,b.snapshot());eq(restored.getUnit(enemy).movedTilesSinceAction,2,'movement restore');restored.execute('tick',x=>{x.beginAction(enemy);x.finishAction(enemy);});eq(restored.getUnit(enemy).hp,190,'100 * (0.2-2*0.05)');eq(restored.getUnit(enemy).movedTilesSinceAction,0,'action resets movement');
 const tamper=clone(b.snapshot()) as any;tamper.units.find((u:any)=>u.unitId===enemy).movedTilesSinceAction=-1;fail(()=>AuthoritativeBattleV11.restore(p,tamper),'bad movement snapshot');
 const invalid=clone(p);invalid.ravenholdtProfile.id='ravenholdt-v35-dev4';fail(()=>parseBattleContentPackV11(invalid),'old profile rejects dynamic DOT');
}
// Transfer a source-free snapshot from caster to selected: never recapture from new owner.
{
 const p=managed(setup());dot(p);const b=new AuthoritativeBattleV11(p,sid);apply(b,kai,'test.snapshot');apply(b,kai,'test.atk50');apply(b,kai,'test.snapshot');const d=get(b,kai,'test.snapshot')!;
 const r=act(b,'transfer-dot',op('TRANSFER','debuff',{onConflict:'skip',tagsAny:['debuff']}));eq(r.result,[d.instanceId],'transfer DOT');ok(!get(b,kai,'test.snapshot'),'source DOT removed');const moved=get(b,enemy,'test.snapshot')!;eq(moved.dotAttackSnapshots,[100,150],'transfer preserves captured numbers');eq(moved.source,{kind:'unit',contentId:'test.snapshot'},'transfer source free');eq(moved.remainingDuration,d.remainingDuration,'remaining duration transferred');
 const snapshot=b.snapshot();eq(AuthoritativeBattleV11.restore(p,snapshot).snapshot(),snapshot,'transfer restore');tick(b);eq(b.getUnit(enemy).hp,150,'transfer snapshot damage');
}
// Reverse only explicitly mapped statuses; occupied destination and immunity do not remove source.
{
 const p=managed(setup());const b=new AuthoritativeBattleV11(p,sid);apply(b,enemy,'test.low');apply(b,enemy,'test.debuff');
 eq(act(b,'reverse-conflict',op('REVERSE','buff',{onConflict:'skip',reverseMap:{'test.low':'test.debuff'}})).result,[],'reversal conflict skips');ok(!!get(b,enemy,'test.low'),'source preserved');
 const snapshot=b.snapshot();fail(()=>b.execute('duration-cap',x=>x.applyEffect({targetUnitId:enemy,effectId:'test.low',source:src,durationOverride:6})),'duration cap rejects invalid apply');eq(b.snapshot(),snapshot,'duration cap rollback');
 const bad=clone(p);bad.effects.find((e:any)=>e.id==='test.countshield').statusManipulation={operations:['TRANSFER'],maxDuration:5};fail(()=>parseBattleContentPackV11(bad),'count shield management rejected');
}
// DEV56 mixed combat continues to use original phased execution; LANDED gate can run management.
{
 const p=managed(setup());const s=p.skills.find((v:any)=>v.id==='rh.kai.barrage');s.attackPlan='PHASED_V1';s.steps=s.steps.map((step:any)=>({...step,combatPhase:'PRIMARY'}));s.steps.splice(1,0,{kind:'effect.manage',id:'steal-on-hit',timing:'on_release',target:'selected',combatPhase:'PRIMARY',hitGate:'LANDED',...op('STEAL','buff',{onConflict:'skip'})});
 const b=new AuthoritativeBattleV11(p,sid);apply(b,enemy,'test.low');const sched=new ActionSchedulerV11(b);sched.beginActivation(kai,'activate');const r=sched.perform({kind:'cast',actionId:'phased-steal',unitId:kai,skillId:s.id,target:{kind:'unit',unitId:enemy}});eq(r.result.status,'completed','mixed cast complete');ok(!!get(b,kai,'test.low'),'landed gate steals');eq(r.transaction!.emittedEvents.filter(e=>e.type==='reaction.executed').length,1,'one ordinary counter after all main');
}
// Independent layer clocks: new layer does not extend an older layer's lifetime.
function independentDot(p:any){dot(p,'per_layer');const d=p.effects.find((v:any)=>v.id==='test.snapshot');d.dotSnapshot.dynamic.layerDuration='independent';d.stacking.refresh='none';return d;}
function completeTick(b:AuthoritativeBattleV11,id=enemy){return b.execute('complete-tick',x=>{x.beginActivation(id);x.beginAction(id);x.finishAction(id);x.finishActivation(id);});}
{
 const p=managed(setup());independentDot(p);const b=new AuthoritativeBattleV11(p,sid);apply(b,enemy,'test.snapshot');const original=get(b,enemy,'test.snapshot')!;
 completeTick(b);eq(b.getUnit(enemy).hp,180,'first old layer tick');eq(get(b,enemy,'test.snapshot')!.dotLayerTimers,[{remaining:1,eligibleTick:1}],'first old timer');
 apply(b,kai,'test.atk50');apply(b,enemy,'test.snapshot');const both=get(b,enemy,'test.snapshot')!;eq(both.dotAttackSnapshots,[100,150],'both snapshots');eq(both.dotLayerTimers,[{remaining:1,eligibleTick:1},{remaining:2,eligibleTick:2}],'separate timers');eq(both.createdSequence,original.createdSequence,'independent layer keeps queue');
 const snap=b.snapshot();eq(AuthoritativeBattleV11.restore(p,snap).snapshot(),snap,'timers save restore');
 const bad=clone(snap) as any;bad.units.find((u:any)=>u.unitId===enemy).effects.find((e:any)=>e.effectId==='test.snapshot').dotLayerTimers[0].remaining=0;fail(()=>AuthoritativeBattleV11.restore(p,bad),'timer tamper rejected');
 const t2=completeTick(b);eq(b.getUnit(enemy).hp,130,'two layers tick');const left=get(b,enemy,'test.snapshot')!;eq(left.dotAttackSnapshots,[150],'expired oldest snapshot removed');eq(left.dotLayerTimers,[{remaining:1,eligibleTick:2}],'latest layer remaining');eq(left.stacks,1,'layer expiry decrements stack');eq(left.createdSequence,original.createdSequence,'partial expiry preserves queue');ok(t2.transaction.committedChanges.some(c=>c.kind==='effect.dot_layers.changed'),'layer timer mutation audited');
 completeTick(b);eq(b.getUnit(enemy).hp,100,'last layer ticks');ok(!get(b,enemy,'test.snapshot'),'last layer expired');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-inherited-inherited-inherited-inherited-layer-expiry-trace.json',JSON.stringify(t2.transaction,null,2));
}
// Applying a new layer within its holder's action does not trigger it on the same action end.
{
 const p=managed(setup());independentDot(p);const b=new AuthoritativeBattleV11(p,sid);apply(b,enemy,'test.snapshot');
 b.execute('apply-in-action',x=>{x.beginActivation(enemy);x.beginAction(enemy);x.applyEffect({targetUnitId:enemy,effectId:'test.snapshot',source:src});x.finishAction(enemy);x.finishActivation(enemy);});
 eq(b.getUnit(enemy).hp,180,'new layer not ticked same action');eq(get(b,enemy,'test.snapshot')!.dotLayerTimers,[{remaining:1,eligibleTick:1},{remaining:2,eligibleTick:2}],'new layer not decremented same action');
 act(b,'reduce-old',op('REDUCE_STACKS','debuff',{amount:1,layerOrder:'oldest'}));const d=get(b,enemy,'test.snapshot')!;eq(d.dotLayerTimers,[{remaining:2,eligibleTick:2}],'reduce layer keeps matched timer');eq(d.eligibleFromClockTick,2,'clock projection updated');
 act(b,'extend-layers',op('EXTEND_DURATION','debuff',{amount:10}));eq(get(b,enemy,'test.snapshot')!.remainingDuration,5,'extend timer cap');
 act(b,'reduce-layers',op('REDUCE_DURATION','debuff',{amount:4}));eq(get(b,enemy,'test.snapshot')!.dotLayerTimers,[{remaining:1,eligibleTick:2}],'shorten layer duration');
 completeTick(b);eq(b.getUnit(enemy).hp,160,'remaining new layer ticks');ok(!get(b,enemy,'test.snapshot'),'expiry after shorten');
}
{
 const p=managed(setup());const d=independentDot(p);d.stacking.refresh='reset';fail(()=>parseBattleContentPackV11(p),'ambiguous independent timer refresh rejected');
}
console.log('RH35_DEV9_INHERITED83P_INHERITED_STATUS_PASS '+assertions+' assertions');
