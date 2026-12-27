/** RH35 DEV82 phased combat slice: real authoritative engine + scheduler, never production content. */
import { AuthoritativeBattleV11, ActionSchedulerV11, MovementSchedulerV11, TacticalPlaytestControllerV11, calculateDamageV11, parseBattleContentPackV11, selectTargetsRH35, revalidateTargetRH35 } from '../assets/scripts/Battle/Engine/V11';
import { potentialReactionsV11 } from '../assets/scripts/Battle/Engine/V11/ReactionCandidatePreview';
import type { DamageRequestV11, TargetQueryRH35 } from '../assets/scripts/Battle/Engine/V11';
declare function require(name:string):any;
const fs=require('fs');
fs.mkdirSync('tests/.build-reports/rh35',{recursive:true});
const base=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m1-development-battle.json','utf8'));
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
let assertions=0;const ok=(value:unknown,msg:string)=>{if(!value)throw Error('RH35_DEV9_INHERITED83P_INHERITED_DISPLACEMENT_FAIL '+msg);assertions++;};
const eq=(a:unknown,b:unknown,msg:string)=>ok(JSON.stringify(a)===JSON.stringify(b),msg+' actual='+JSON.stringify(a)+' expected='+JSON.stringify(b));
const fail=(f:()=>unknown,msg:string)=>{let failed=false;try{f();}catch{failed=true;}ok(failed,msg);};
const kai='rh.kai.1',enemy='rh.marauder.1',sid='scenario.v11-lab';
function setup(relation='DUEL') {
 const p=clone(base);
 p.contentVersion='rh-v35-dev82-test-only'; p.ravenholdtProfile.id='ravenholdt-v35-dev9';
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
// Push, live preview and persistence. No voluntary move or DOT counter changes.
{
 const p=fixture();addMove(p,'PUSH');const {b,s}=setupBattle(p);const initial=b.snapshot();
 const command={kind:'cast' as const,actionId:'push',unitId:kai,skillId:'test.move',target:{kind:'unit' as const,unitId:enemy}};
 const preview=s.preview(command);eq(b.snapshot(),initial,'preview pure');const r=s.perform(command);eq(r.transaction,preview.transaction,'preview equals commit');eq(r.result.status,'completed','push skill completed');
 eq(pos(b),{x:5,y:2},'two tiles push');eq(pos(b,kai),{x:2,y:2},'caster stationary');eq(displacements(r).length,2,'one event per cell');eq(outcome(r)[0].stepsTaken,2,'two committed entries');eq(outcome(r)[0].reasonCode,'completed','success');
 eq(b.getUnit(enemy).movesUsed,0,'target move commands unaffected');eq(b.getUnit(enemy).movedTilesSinceAction,0,'no DOT distance');eq(b.getUnit(kai).movesUsed,0,'caster move commands unaffected');eq(r.transaction!.emittedEvents.filter(e=>e.type==='unit.enter.tile'||e.type==='combat.primary.completed').length,0,'no voluntary or counter windows');
 const restored=AuthoritativeBattleV11.restore(b.pack,b.snapshot());eq(pos(restored),pos(b),'restore new position');eq(restored.snapshot(),b.snapshot(),'snapshot exact');fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-inherited-push-trace.json',JSON.stringify(r.transaction,null,2));
}
// Obstacles and partial success. No synthetic collision damage.
for(const [mode,expected] of [['wall','blocked_tile'],['unit','occupied'],['edge','map_boundary'],['object','interactable']] as const){
 const p=fixture();if(mode==='wall')p.scenarios[0].blocked.push({x:5,y:2});if(mode==='unit')setPos(p,occ,5,2);if(mode==='object')p.scenarios[0].interactables=[{...clone(base.scenarios[0].interactables[0]),position:{x:5,y:2}}];
 addMove(p,'PUSH',{distance:3});const {b,s}=setupBattle(p),hp=b.getUnit(enemy).hp;const r=cast(s,'push-'+mode,'test.move',enemy);
 eq(pos(b),{x:mode==='edge'?5:4,y:2},mode+' stops at last safe tile');eq(outcome(r)[0].reasonCode,expected,mode+' reason');eq(b.getUnit(enemy).hp,hp,'no collision damage');eq(r.result.status,'completed','partial business success');
}
// Pull towards source, never enters source tile. Diagonal rule explicit.
{
 const p=fixture();setPos(p,enemy,5,2);addMove(p,'PULL',{distance:4});const {b,s}=setupBattle(p);const r=cast(s,'pull','test.move',enemy);eq(pos(b),{x:3,y:2},'pull stops adjacent');eq(outcome(r)[0].stepsTaken,2,'pull length');eq(outcome(r)[0].reasonCode,'occupied','source blocks');
}
for(const policy of ['axis_only','dominant_axis_x_tie']){
 const p=fixture();setPos(p,enemy,3,3);addMove(p,'PUSH',{distance:1,directionPolicy:policy});const {b,s}=setupBattle(p);const r=cast(s,'diagonal','test.move',enemy);
 eq(pos(b),policy==='axis_only'?{x:3,y:3}:{x:4,y:3},'diagonal '+policy);eq(outcome(r)[0].reasonCode,policy==='axis_only'?'direction_unavailable':'completed','explicit diagonal policy');
}
// Forced immunity independent of voluntary root; failure keeps prior effects and consumes cast.
for(const property of ['move.forced','move.voluntary']){
 const p=fixture();immunity(p,property);addMove(p,'PUSH');const {b,s}=setupBattle(p);apply(b,enemy,'test.blockmove');const r=cast(s,'immunity','test.move',enemy);
 eq(pos(b),property==='move.forced'?{x:3,y:2}:{x:5,y:2},'permission distinction');eq(outcome(r)[0].reasonCode,property==='move.forced'?'forced_movement_forbidden':'completed','permission result');eq(b.getUnit(kai).actionOpportunitiesUsed,1,'cast cost retained');
}
// Atomic swap and both participants must be movable.
for(const blocked of [false,true]){
 const p=fixture();immunity(p);addMove(p,'SWAP');const {b,s}=setupBattle(p);if(blocked)apply(b,kai,'test.blockmove');const r=cast(s,'swap','test.move',enemy);
 eq(pos(b,kai),blocked?{x:2,y:2}:{x:3,y:2},'swap caster');eq(pos(b),blocked?{x:3,y:2}:{x:2,y:2},'swap target');eq(displacements(r).length,blocked?0:2,'swap atomic pair');eq(outcome(r)[0].reasonCode,blocked?'forced_movement_forbidden':'completed','swap status');
 if(!blocked){eq(displacements(r).map((e:any)=>e.unitId),[kai,enemy],'stable swap event order');AuthoritativeBattleV11.restore(b.pack,b.snapshot());ok(true,'swap restore');fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-inherited-swap-trace.json',JSON.stringify(r.transaction,null,2));}
}
// Teleport does not traverse wall or intermediate terrain; landing restrictions explicit.
for(const [x,y,reason] of [[5,0,'completed'],[4,0,'blocked_tile'],[3,2,'occupied'],[2,2,'same_tile']] as const){
 const p=fixture();addMove(p,'TELEPORT');const {b,s}=setupBattle(p);const r=tileCast(s,x,y);eq(pos(b,kai),reason==='completed'?{x,y}:{x:2,y:2},'teleport '+reason);eq(outcome(r)[0].reasonCode,reason,'teleport result');eq(b.getUnit(kai).movesUsed,0,'teleport free move command');eq(displacements(r).length,reason==='completed'?1:0,'teleport single landing');
}
// Terrain each actual entry, no evasion consumed, stop when killed.
for(const mode of ['trigger','ignore','lethal']){
 const p=fixture();terrain(p,mode==='lethal'?999:7);addMove(p,'PUSH',{terrainEntry:mode==='ignore'?'ignore':'trigger'});const {b,s}=setupBattle(p);apply(b,enemy,'test.evade');fire(b,{x:4,y:2},{x:5,y:2});const r=cast(s,'firepush','test.move',enemy);
 eq(pos(b),mode==='lethal'?{x:4,y:2}:{x:5,y:2},'terrain death stops push');eq(b.getUnit(enemy).hp,mode==='lethal'?0:mode==='trigger'?86:100,'terrain entry damage');if(mode!=='lethal')eq(b.getUnit(enemy).effects.find(e=>e.effectId==='test.evade')?.charges,2,'terrain cannot consume evasion');else eq(r.transaction!.emittedEvents.filter(e=>e.type==='attack.evaded').length,0,'lethal terrain never evaded');eq(outcome(r)[0].stepsTaken,mode==='lethal'?1:2,'actual terrain movement count');
 if(mode==='trigger'){eq(r.transaction!.emittedEvents.filter(e=>e.type==='damage.applied').length,2,'two terrain events');fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-inherited-terrain-trace.json',JSON.stringify(r.transaction,null,2));}
}
// Query push: stable list, occupancy from earlier targets revalidated; no ordinary reaction.
{
 const p=fixture();setPos(p,occ,4,2);makeSkill(p,'test.move',[move('PUSH',{target:'query',targetQuery:query({sort:[{key:'distance',direction:'desc'}]}),distance:1})]);const {b,s}=setupBattle(p);const r=cast(s,'querypush','test.move');eq(pos(b,occ),{x:5,y:2},'far target moved first');eq(pos(b),{x:4,y:2},'near follows freed cell');eq(displacements(r).map((v:any)=>v.unitId),[occ,enemy],'query stable order');eq(outcome(r).length,2,'each displacement result');fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-inherited-query-trace.json',JSON.stringify(r.transaction,null,2));
}
// DUEL AFTER: ordinary counter already resolved; displacement is not another attack.
{
 const p=fixture();const sk=p.skills.find((x:any)=>x.id==='rh.kai.barrage');sk.attackPlan='PHASED_V1';sk.steps=[{...clone(sk.steps[0]),combatPhase:'PRIMARY'},move('PUSH',{combatPhase:'AFTER',hitGate:'ALWAYS',distance:1})];const {b,s}=setupBattle(p);const r=cast(s,'duelpush',sk.id,enemy);const es=r.transaction!.emittedEvents;
 eq(pos(b),{x:4,y:2},'duel after push');ok(es.findIndex(e=>e.type==='combat.primary.completed')>=0,'counter window');ok(es.findIndex(e=>e.type==='unit.displaced')>es.findIndex(e=>e.type==='combat.primary.completed'),'after window');eq(es.filter(e=>e.type==='combat.primary.completed').length,1,'no additional combat');
}
// Explicit collision failure preserves earlier heal or damage, and transaction exceptions rollback.
{
 const p=fixture();p.scenarios[0].blocked.push({x:4,y:2});makeSkill(p,'test.move',[{id:'heal',kind:'heal',timing:'on_release',target:'self',flat:10,stat:null,coefficientBp:0},move('PUSH')],unitTarget);p.scenarios[0].units.find((x:any)=>x.instanceId===kai).hp=100;const {b,s}=setupBattle(p);const r=cast(s,'blocked','test.move',enemy);eq(b.getUnit(kai).hp,110,'prior heal kept');eq(outcome(r)[0].stepsTaken,0,'blocked zero steps');eq(r.transaction!.emittedEvents.filter(e=>e.type==='skill.step.resolved').map(e=>e.payload.status),['executed','condition_skipped'],'ordinary failure recorded');
}
{
 const p=fixture();addMove(p,'PUSH');p.rules.reaction.maxEventsPerRoot=7;const {b,s}=setupBattle(p);const snap=b.snapshot();fail(()=>cast(s,'budget','test.move',enemy),'event budget exception');eq(b.snapshot(),snap,'transaction rollback includes position');
}
// Defeated remnants block, ordinary defeated units do not.
for(const remain of [false,true]){
 const p=fixture();setPos(p,occ,4,2);p.scenarios[0].units.find((u:any)=>u.instanceId===occ).remainOnDefeat=remain;addMove(p,'PUSH');const {b,s}=setupBattle(p);
 const d=clone(p.skills.find((v:any)=>v.id==='rh.kai.barrage').steps[0].damage);d.scaling.coefficientBp=100000;
 b.execute('kill-remnant',c=>c.damage({...d,sourceUnitId:kai,targetUnitId:occ},{origin:'active'}));eq(b.getUnit(occ).hp,0,'defeated obstacle fixture');const r=cast(s,'remnant','test.move',enemy);
 eq(pos(b),remain?{x:3,y:2}:{x:5,y:2},'presence-sensitive collision');eq(outcome(r)[0].reasonCode,remain?'occupied':'completed','presence-sensitive result');
}
// Terrain can stop later forced steps through a newly acquired movement restriction.
{
 const p=fixture();immunity(p);terrain(p,0);delete p.terrains[0].onEnterDamage;p.terrains[0].onEnterEffectId='test.blockmove';addMove(p,'PUSH',{terrainEntry:'trigger'});const {b,s}=setupBattle(p);fire(b,{x:4,y:2});const r=cast(s,'entry-restrict','test.move',enemy);eq(pos(b),{x:4,y:2},'entry restriction stops next step');eq(outcome(r)[0].reasonCode,'forced_movement_forbidden','permission rechecked');ok(b.getUnit(enemy).effects.some(e=>e.effectId==='test.blockmove'),'entry effect applied');
}
// Pure displacement does not consume damage protections. Teleport triggers only destination terrain.
{
 const p=fixture();addMove(p,'PUSH');const {b,s}=setupBattle(p);for(const e of ['test.evade','test.countshield','test.immune'])apply(b,enemy,e);const r=cast(s,'protected','test.move',enemy);
 eq(pos(b),{x:5,y:2},'protection not displacement immunity');for(const [id,n] of [['test.evade',2],['test.countshield',3],['test.immune',1]] as const)eq(b.getUnit(enemy).effects.find(e=>e.effectId===id)?.charges,n,'unchanged '+id);eq(r.transaction!.emittedEvents.filter(e=>e.type==='hit.validated').length,0,'not a hit');
}
{
 const p=fixture();terrain(p);addMove(p,'TELEPORT',{terrainEntry:'trigger'});const {b,s}=setupBattle(p);fire(b,{x:4,y:2},{x:5,y:2});const hp=b.getUnit(kai).hp;const r=tileCast(s,5,2);eq(pos(b,kai),{x:5,y:2},'teleport landing');eq(b.getUnit(kai).hp,hp-7,'only landing terrain');eq(r.transaction!.emittedEvents.filter(e=>e.type==='damage.applied').length,1,'no intermediate terrain event');
}
// Both positions committed before swap terrain, stable source-then-target order.
{
 const p=fixture();terrain(p);addMove(p,'SWAP',{terrainEntry:'trigger'});const {b,s}=setupBattle(p);fire(b,{x:2,y:2},{x:3,y:2});const r=cast(s,'swapterrain','test.move',enemy);const es=r.transaction!.emittedEvents;
 eq(pos(b,kai),{x:3,y:2},'swap caster final');eq(pos(b),{x:2,y:2},'swap target final');eq(b.getUnit(kai).hp,193,'caster landing damage');eq(b.getUnit(enemy).hp,93,'target landing damage');eq(es.filter(e=>e.type==='damage.applied').map(e=>e.payload.targetUnitId),[kai,enemy],'swap entry stable order');ok(es.findIndex(e=>e.type==='damage.applied')>es.map(e=>e.type).lastIndexOf('unit.displaced'),'both moved before terrain');
}
// Strict schema/content gates, old profiles and invalid surfaces.
{
 const p=fixture();const sk=addMove(p,'PUSH');parseBattleContentPackV11(p);ok(true,'valid push');
 const bad=(msg:string,f:(p:any,sk:any,t:any)=>void)=>{const x=clone(p),s=x.skills.find((v:any)=>v.id===sk.id);f(x,s,s.steps[0]);fail(()=>parseBattleContentPackV11(x),msg);};
 bad('old profile',(p)=>p.ravenholdtProfile.id='ravenholdt-v35-dev81');bad('zero distance',(_,s,t)=>t.distance=0);bad('distance cap',(_,s,t)=>t.distance=33);bad('missing terrain policy',(_,s,t)=>delete t.terrainEntry);bad('random direction',(_,s,t)=>t.directionPolicy='random');bad('collision fields not accepted',(_,s,t)=>t.collisionDamage=10);bad('no relation',(_,s)=>delete s.combatRelation);bad('charge disallowed',(_,s)=>s.timeline={mode:'charge',chargeOpportunities:2});bad('reaction disallowed',(p,s,t)=>p.reactions[0].steps=[t]);bad('wrong lock',(_,s)=>s.targeting.lock='lock_tile');bad('swap query not allowed',(_,s,t)=>{t.operation='SWAP';delete t.distance;delete t.directionPolicy;t.target='query';t.targetQuery=query();});bad('teleport selected target',(_,s,t)=>{t.operation='TELEPORT';delete t.distance;delete t.directionPolicy;});bad('unphased duel',(_,s)=>s.combatRelation='DUEL');
}
console.log(`RH35_DEV9_INHERITED83P_INHERITED_DISPLACEMENT_PASS ${assertions} assertions`);
