/** RH35 DEV82 phased combat slice: real authoritative engine + scheduler, never production content. */
import { AuthoritativeBattleV11, ActionSchedulerV11, MovementSchedulerV11, TacticalPlaytestControllerV11, calculateDamageV11, parseBattleContentPackV11, selectTargetsRH35, revalidateTargetRH35 } from '../assets/scripts/Battle/Engine/V11';
import { potentialReactionsV11 } from '../assets/scripts/Battle/Engine/V11/ReactionCandidatePreview';
import type { DamageRequestV11, TargetQueryRH35 } from '../assets/scripts/Battle/Engine/V11';
declare function require(name:string):any;
const fs=require('fs');
import {cloneFixture as clone,loadDevelopmentFixture} from './rh35-fixture-utils';
const base=loadDevelopmentFixture();
let assertions=0;const ok=(value:unknown,msg:string)=>{if(!value)throw Error('OPERATOR_UPGRADE_FAIL '+msg);assertions++;};
const eq=(a:unknown,b:unknown,msg:string)=>ok(JSON.stringify(a)===JSON.stringify(b),msg+' actual='+JSON.stringify(a)+' expected='+JSON.stringify(b));
const fail=(f:()=>unknown,msg:string)=>{let failed=false;try{f();}catch{failed=true;}ok(failed,msg);};
const kai='rh.kai.1',enemy='rh.marauder.1',sid='scenario.v11-lab';
function setup(relation='DUEL') {
 const p=clone(base);
 p.contentVersion='rh-v35-dev82-test-only'; p.ravenholdtProfile.id='ravenholdt-v35-dev82';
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

const pos=(b:AuthoritativeBattleV11,id=enemy)=>b.getUnit(id).position;
const unitTarget={mode:'unit',team:'any',minRange:1,maxRange:8,lock:'lock_unit'};
const tileTarget={mode:'tile',team:'any',minRange:0,maxRange:6,lock:'lock_tile'};
const move=(operation:string,fields:any={})=>({id:'displace',kind:'movement.displace',timing:'on_release',target:operation==='TELEPORT'?'self':'selected',operation,terrainEntry:'ignore',...(['PUSH','PULL'].includes(operation)?{distance:2,directionPolicy:'axis_only'}:{}),...fields});
const addMove=(p:any,operation:string,fields:any={},targeting:any=operation==='TELEPORT'?tileTarget:unitTarget)=>makeSkill(p,'test.move',[move(operation,fields)],targeting);
const setupBattle=(p:any)=>{const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'activate');return {b,s};};
const outcome=(r:any)=>r.transaction.emittedEvents.filter((e:any)=>e.type==='unit.displacement.resolved').map((e:any)=>e.payload);
const displacements=(r:any)=>r.transaction.emittedEvents.filter((e:any)=>e.type==='unit.displaced').map((e:any)=>e.payload);
const setPos=(p:any,id:string,x:number,y:number)=>{p.scenarios[0].units.find((u:any)=>u.instanceId===id).position={x,y};};
const tileCast=(s:ActionSchedulerV11,x:number,y:number)=>s.perform({kind:'cast',actionId:'teleport',unitId:kai,skillId:'test.move',target:{kind:'tile',x,y}});
function terrain(p:any,damage=7){p.terrains.push({id:'test.fire',name:'fire',description:'test',durationRounds:2,reapply:'refresh',affects:'all',moveRangePenalty:0,onEnterDamage:{channel:'fire',flat:damage}});}
function fire(b:AuthoritativeBattleV11,...tiles:{x:number;y:number}[]){b.execute('terrain',c=>{for(const t of tiles)c.applyTerrain('test.fire',t,kai);});}
function immunity(p:any,property='move.forced'){const e=clone(p.effects.find((v:any)=>v.id==='test.low'));e.id='test.blockmove';e.modifiers=[{propertyId:'capability.'+property,operation:'forbid',value:1}];p.effects.push(e);}

// Isolated test-only loadout: no production slot rules are changed. Every mask is a separate pack.
const modelDamage=(p:any,bp:number)=>{const d=clone(p.skills.find((x:any)=>x.id==='rh.kai.barrage').steps[0].damage);d.scaling.coefficientBp=bp;d.flags.canCrit=false;d.flags.ignoreDefense=false;return d;};
const st=(id:string,kind:string,fields:any={})=>({id,kind,target:'self',timing:'on_release',...fields});
const result=(stepId:string,test:string)=>[{kind:'step.result',stepId,test}];
const passiveDefs=[{modifiers:[{parameter:'selfDisplacement',value:1}]},{modifiers:[{parameter:'enemyDebuffRounds',value:1}]},{modifiers:[{parameter:'enemyDisplacement',value:1}]},{statModifiers:[{propertyId:'stat.moveRange',operation:'add_flat',value:2}]}];
function sample(active:number,mask:number){
 const p=fixture(),a=p.units.find((u:any)=>u.id==='rh.kai'),sc=p.scenarios[0];
 a.stats.moveRange=4;a.stats.actionCount=1;a.stats.atk=100;a.stats.matk=100;
 // Keep only explicit participants, and use the legacy fixture's no-slot simulation mode.
 delete a.equippedSkillIds;delete a.strength;delete a.resources.strength;
 sc.units=sc.units.filter((u:any)=>[kai,enemy,occ].includes(u.instanceId));delete sc.deployment;sc.width=12;sc.height=12;sc.blocked=[];
 setPos(p,kai,2,2);setPos(p,enemy,5,2);setPos(p,occ,8,8);
 sc.units.find((u:any)=>u.instanceId===enemy).hp=200;
 const d=p.units.find((u:any)=>u.id==='marauder');d.stats.maxHp=200;d.baseElement=null;d.reactionIds=[];
 p.units.find((u:any)=>u.id==='occultist').reactionIds=[];
 for(let i=0;i<4;i++)if(mask&(1<<i)){const pass=clone(p.skills.find((x:any)=>x.id==='test.passiveSkill'));pass.id='test.mod.'+i;pass.passive=passiveDefs[i];p.skills.push(pass);a.skillIds.push(pass.id);}
 p.effects.find((e:any)=>e.id==='test.debuff').duration={clock:'round_end',value:2,startPolicy:'next_eligible'};
 const targeting={mode:'tile',team:'any',minRange:1,maxRange:2,lock:'lock_tile'};
 let s:any;
 if(active===1){sc.blocked=[{x:8,y:2}];s=makeSkill(p,'test.combo',[
 st('path','target.path',{distance:3,directions:'CARDINAL_4',collect:'FIRST'}),st('dash','movement.path',{pathRef:'path',terrainEntry:'trigger'}),
 st('hit','damage',{target:'selected',targetRef:'path',damage:modelDamage(p,10000)}),st('push','movement.displace',{target:'selected',targetRef:'path',operation:'PUSH',directionPolicy:'axis_only',distance:2,terrainEntry:'ignore'}),
 st('stun','effect.apply',{target:'selected',targetRef:'path',effectId:'test.debuff',durationOverride:2,conditions:result('push','collision')})],targeting);}
 else if(active===2){setPos(p,enemy,3,3);setPos(p,occ,5,5);s=makeSkill(p,'test.combo',[
 st('path','target.path',{distance:3,directions:'OCTAGONAL_8',collect:'ALL'}),st('hit','damage',{target:'selected',targetRef:'path',damage:modelDamage(p,11000)}),st('pierce','movement.path',{pathRef:'path',terrainEntry:'trigger'})],targeting);}
 else {setPos(p,enemy,6,3);setPos(p,occ,6,1);sc.units.find((u:any)=>u.instanceId===enemy).hp=1;sc.units.find((u:any)=>u.instanceId===occ).hp=1;s=makeSkill(p,'test.combo',[
 st('jump','movement.displace',{operation:'TELEPORT',terrainEntry:'trigger'}),st('hit','damage',{target:'query',targetQuery:query({distanceMetric:'CHEBYSHEV',range:{min:1,max:1}}),damage:modelDamage(p,3000),conditions:result('jump','completed')}),
 st('reduce','action.manage',{operation:'REDUCE_COOLDOWN',skillId:'$CURRENT',rounds:1,quota:quota('combo.cd'),conditions:result('hit','killed')}),st('extra','action.manage',{operation:'EXTRA_ATTACK',quota:quota('combo.attack'),conditions:result('jump','completed')})],{...targeting,maxRange:4,maxRangeSource:'moveRange'});s.cooldownMutable=true;}
 s.cooldownRounds=2;return {p,s};
}
for(const active of [1,2,6])for(let mask=0;mask<16;mask++){
 const {p,s:skill}=sample(active,mask),{b,s}=setupBattle(p);const plus=!!(mask&1),long=!!(mask&2),push=!!(mask&4),speed=!!(mask&8);
 eq(b.getStats(kai).moveRange,4+(speed?2:0),'move stat');
 const target=active===1?{x:3,y:2}:active===2?{x:3,y:3}:{x:6,y:2};
 const cmd={kind:'cast' as const,actionId:'combo',unitId:kai,skillId:skill.id,target:{kind:'tile' as const,...target}};
 const preview=s.preview(cmd),r=s.perform(cmd);eq(r.transaction,preview.transaction,'detached exact');eq(r.result.status,'completed','cast '+active+' mask '+mask);
 if(active===1){eq(pos(b,kai),{x:4,y:2},'first target stop');eq(pos(b),{x:7,y:2},'push actual');const e=b.getUnit(enemy).effects.find(e=>e.effectId==='test.debuff');eq(!!e,push,'only extended push collides');if(push)eq(e!.remainingDuration,2+(long?1:0),'duration bonus');}
 else if(active===2){eq(pos(b,kai),{x:6,y:6},'diagonal farthest landing');ok(b.getUnit(enemy).hp<200,'first hit');ok(b.getUnit(occ).hp<51,'second hit');}
 else {eq(b.effectiveSkillRange(kai,skill),4+(speed?2:0)+(plus?1:0),'dynamic jump');eq(pos(b,kai),{x:6,y:2},'jump landed');eq(b.getUnit(enemy).hp,0,'diagonal hit kill');eq(b.getUnit(occ).hp,0,'other kill');eq(b.getSkillReadyRound(kai,skill.id),b.getRound()+2,'once per cast cooldown');eq(b.getActionOpportunitiesLeft(kai),1,'extra attack');eq(b.getMovementCommandsLeft(kai),0,'movement locked');const restored=AuthoritativeBattleV11.restore(b.pack,b.snapshot());eq(restored.getUnit(kai).extraAttackPending,true,'credit restored');eq(s.perform({...cmd,actionId:'repeat'}).result.reasonCode,'extra_attack_only','only basic');eq(s.perform({kind:'wait',actionId:'skip',unitId:kai}).result.status,'completed','skip allowed');eq(b.getActionOpportunitiesLeft(kai),0,'consumed');}
}
// Boundary verification beyond the 48 masks: range extension actually reaches a new target.
for(const mask of [0,1]){
 const {p,s:skill}=sample(1,mask);setPos(p,enemy,6,2);const {b,s}=setupBattle(p);const r=s.perform({kind:'cast',actionId:'edge',unitId:kai,skillId:skill.id,target:{kind:'tile',x:3,y:2}});eq(r.result.status,'completed','range edge');eq(b.getUnit(enemy).hp<200,!!mask,'extended path reaches fourth tile');
}
// Jump to occupied tile is rejected without spending the cast. A living target can receive the extra basic attack.
{
 const {p,s:skill}=sample(6,0);setPos(p,enemy,7,3);setPos(p,occ,5,2);p.scenarios[0].units.find((u:any)=>u.instanceId===enemy).hp=200;const {b,s}=setupBattle(p);
 const cmd={kind:'cast' as const,actionId:'jump',unitId:kai,skillId:skill.id,target:{kind:'tile' as const,x:6,y:2}};
 const bad=s.perform({...cmd,actionId:'occupied',target:{kind:'tile',x:5,y:2}});eq(bad.result.status,'rejected','occupied landing');eq(b.getActionOpportunitiesLeft(kai),1,'rejection costless');
 const r=s.perform(cmd);eq(r.result.status,'completed','jump for basic attack');eq(b.getMovementCommandsLeft(kai),0,'movement locked until actual attack');
 const basic=p.units.find((u:any)=>u.id==='rh.kai').basicAttackSkillId;const next=s.perform({kind:'cast',actionId:'extra',unitId:kai,skillId:basic,target:{kind:'unit',unitId:enemy}});eq(next.result.status,'completed','actual extra basic attack '+next.result.reasonCode);eq(b.getUnit(kai).extraAttackPending,undefined,'credit consumed');eq(b.getActionOpportunitiesLeft(kai),0,'no duplicate attack');ok(b.getMovementCommandsLeft(kai)>0,'remaining move permission restored');
}
console.log('OPERATOR_UPGRADE_PASS 48 combinations '+assertions+' assertions');
