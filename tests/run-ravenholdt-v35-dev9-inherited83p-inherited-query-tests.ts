/** RH35 DEV81 phased combat slice: real authoritative engine + scheduler, never production content. */
import { AuthoritativeBattleV11, ActionSchedulerV11, MovementSchedulerV11, TacticalPlaytestControllerV11, calculateDamageV11, parseBattleContentPackV11, selectTargetsRH35, revalidateTargetRH35 } from '../assets/scripts/Battle/Engine/V11';
import { potentialReactionsV11 } from '../assets/scripts/Battle/Engine/V11/ReactionCandidatePreview';
import type { DamageRequestV11, TargetQueryRH35 } from '../assets/scripts/Battle/Engine/V11';
declare function require(name:string):any;
const fs=require('fs');
fs.mkdirSync('tests/.build-reports/rh35',{recursive:true});
const base=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m1-development-battle.json','utf8'));
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
let assertions=0;const ok=(value:unknown,msg:string)=>{if(!value)throw Error('RH35_DEV9_INHERITED83P_INHERITED_QUERY_FAIL '+msg);assertions++;};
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
// Pure selector: team, self exclusion, Manhattan ring, ratios and exact ties.
{
 const p=fixture(),b=new AuthoritativeBattleV11(p,sid),before=b.snapshot();
 eq(ids(b,query({team:'self'})),[kai],'self only');
 eq(ids(b,query({team:'friendly',range:{min:0,max:1}})),[elia,kai],'diamond excludes diagonal ally');
 eq(ids(b,query({team:'ally',range:{min:2,max:2}})),[lorn,veil],'ring 2 only');
 eq(ids(b,query({team:'enemy',range:{min:0,max:1}})),[enemy],'enemy nearest');
 eq(ids(b,query({team:'any',range:{min:0,max:0}})),[kai],'radius zero');
 eq(ids(b,query({sort:[{key:'hpRatio',direction:'asc'}]})),[enemy,occ],'exact ratio tie stable ID');
 eq(ids(b,query({sort:[{key:'hpRatio',direction:'asc'},{key:'hp',direction:'asc'}]})),[occ,enemy],'secondary sort');
 eq(ids(b,query({hpRatioBp:{min:5000,max:5000}})),[enemy,occ],'ratio inclusive exact boundary');
 eq(ids(b,query({hpRatioBp:{min:5001,max:10000}})),[],'ratio over boundary');
 eq(ids(b,query({sort:[{key:'hp',direction:'desc'}],limit:1})),[enemy],'current HP order');
 eq(ids(b,query({sort:[{key:'maxHp',direction:'asc'}],limit:1})),[occ],'max HP order');
 eq(ids(b,query({sort:[{key:'atk',direction:'desc'}],limit:1})),[enemy],'attack order');
 eq(ids(b,query({sort:[{key:'def',direction:'desc'}],limit:1})),[enemy],'physical defense order');
 const mdefOrder=[enemy,occ].sort((a,c)=>b.getStats(c).mdef-b.getStats(a).mdef||(a<c?-1:1));
 eq(ids(b,query({sort:[{key:'mdef',direction:'desc'}]})),mdefOrder,'magic defense order');
 eq(ids(b,query({sort:[{key:'distance',direction:'desc'}]})),[occ,enemy],'distance order');
 eq(ids(b,query({anchor:'SELECTED_TILE',range:{min:0,max:1}}),{casterId:kai,selectedTile:{x:5,y:2}}),[occ],'tile anchor');
 eq(ids(b,query({anchor:'SELECTED_UNIT',range:{min:0,max:0}}),{casterId:kai,selectedUnitId:enemy}),[enemy],'unit anchor');
 eq(ids(b,query({anchor:'SELECTED_UNIT'})),[],'missing anchor no targets');
 eq(ids(b,query({anchor:'SELECTED_TILE'}),{casterId:kai,selectedTile:{x:99,y:99}}),[],'invalid tile no targets');
 eq(b.snapshot(),before,'query pure snapshot RNG revision unchanged');
 // Stable sort independent of incoming unit order.
 const reader={pack:b.pack,getScenario:()=>b.getScenario(),getStats:(id:string)=>b.getStats(id),getUnits:()=>[...b.getUnits()].reverse()};
 eq(selectTargetsRH35(reader,query({sort:[{key:'hpRatio',direction:'asc'}]}),{casterId:kai}).unitIds,[enemy,occ],'array order independent');
 const offmap={...reader,getUnits:()=>reader.getUnits().map(u=>u.unitId===occ?{...u,storyPresence:'withdrawn' as const}:u)};
 eq(selectTargetsRH35(offmap,query(),{casterId:kai}).unitIds,[enemy],'off-map excluded even positive HP');
}
// Status filters, effective attributes and live revalidation without backfill.
{
 const p=fixture(),b=new AuthoritativeBattleV11(p,sid);
 const q0=query({limit:1,sort:[{key:'hpRatio',direction:'asc'}],effectsNone:['test.debuff']});const chosen=selectTargetsRH35(b,q0,{casterId:kai});
 eq(chosen.unitIds,[enemy],'chosen first');apply(b,enemy,'test.debuff');
 eq(revalidateTargetRH35(b,q0,{casterId:kai},chosen,enemy),false,'new excluded status invalidates');
 eq(revalidateTargetRH35(b,q0,{casterId:kai},chosen,occ),false,'no backfill outside selection');
 eq(ids(b,q0),[occ],'fresh query picks replacement next step');
 eq(ids(b,query({effectsAll:['test.debuff'],tagsAll:['test_mark'],categoriesAll:['debuff']})),[enemy],'status id tag category AND');
 eq(ids(b,query({tagsNone:['test_mark']})),[occ],'tag exclude');
 eq(ids(b,query({effectsAll:['test.low','test.debuff']})),[],'all requested effects required');
 apply(b,occ,'test.high');eq(ids(b,query({sort:[{key:'atk',direction:'desc'}],limit:1})),[occ],'sort uses effective boosted attack');
 const snap=b.snapshot(),restored=AuthoritativeBattleV11.restore(p,snap);eq(ids(restored,q0),ids(b,q0),'restore same query');
}
// Actual heal lowest ratio then query fresh for second step. Original cast cost semantics.
{
 const p=fixture(),q1=query({team:'ally',sort:[{key:'hpRatio',direction:'asc'}],limit:1});
 makeSkill(p,'test.heal-lowest',[qs('heal1',q1),qs('heal2',q1)]);
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'a');
 eq(ids(b,q1),[elia],'lowest HP ratio ally');
 const cmd={kind:'cast' as const,actionId:'heal',unitId:kai,skillId:'test.heal-lowest'};const before=b.snapshot(),preview=s.preview(cmd);eq(b.snapshot(),before,'preview pure');
 const res=s.perform(cmd);eq(res.result.status,'completed','query cast success');eq(res.transaction,preview.transaction,'preview equals commit');
 eq(b.getUnit(elia).hp,15,'first heal target');eq(b.getUnit(lorn).hp,18,'second step recomputes target');eq(b.getUnit(veil).hp,8,'third ally untouched');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-inherited-inherited-query-heal-trace.json',JSON.stringify(res.transaction,null,2));
}
// Query damage AOE classification, actual order, no ordinary counter, strength once.
{
 const p=fixture(),d=clone(p.skills.find((x:any)=>x.id==='rh.kai.barrage').steps[0].damage);
 makeSkill(p,'test.multi',[qs('damage',query({sort:[{key:'hp',direction:'asc'}]}),'damage',{damage:d}),qs('apply',query({team:'enemy',range:null}),'effect.apply',{effectId:'test.debuff'})]);
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'a');
 const result=cast(s,'multi','test.multi');eq(result.result.status,'completed','mixed query nonduel');const events=result.transaction!.emittedEvents;
 eq(events.filter(e=>e.type==='damage.applied').map(e=>e.payload.targetUnitId),[occ,enemy],'damage order exact');
 eq(events.filter(e=>e.type==='combat.primary.completed').length,0,'query does not open counter');
 eq(b.getUnit(kai).resources.strength,1,'declared multi target one strength per cast');
 ok([enemy,occ].every(id=>b.getUnit(id).effects.some(e=>e.effectId==='test.debuff')),'query effect apply all');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-inherited-inherited-query-damage-trace.json',JSON.stringify(result.transaction,null,2));
}
// Before-step reaction makes original chosen target ineligible. No fallback target.
{
 const p=fixture(),d=clone(p.skills.find((x:any)=>x.id==='rh.kai.barrage').steps[0].damage);
 const r=clone(p.reactions[0]);r.id='test.mark-before';r.trigger={window:'before_step',eventType:'skill.step.targeted',ownerRelation:'self',reference:'target',conditions:[]};r.requiredCapabilities=[];r.steps=[{id:'mark',timing:'on_release',target:'self',kind:'effect.apply',effectId:'test.debuff'}];p.reactions.push(r);p.units.find((u:any)=>u.id==='marauder').reactionIds.push(r.id);
 makeSkill(p,'test.recheck',[qs('damage',query({limit:1,sort:[{key:'distance',direction:'asc'}],effectsNone:['test.debuff']}),'damage',{damage:d})]);
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);s.beginActivation(kai,'a');const result=cast(s,'recheck','test.recheck');
 eq(result.result.status,'completed','invalidated target ordinary skip');ok(b.getUnit(enemy).effects.some(e=>e.effectId==='test.debuff'),'before-step reaction applied marker');eq(b.getUnit(enemy).hp,100,'marked target skipped');eq(b.getUnit(occ).hp,51,'no backfill');eq(result.transaction!.emittedEvents.filter(e=>e.type==='damage.applied').length,0,'no damage event');
 eq(result.transaction!.emittedEvents.filter(e=>e.type==='skill.step.resolved').map(e=>e.payload.status),['condition_skipped'],'skip recorded');
 fs.writeFileSync('tests/.build-reports/rh35/rh35-dev9-inherited-inherited-inherited-query-recheck-trace.json',JSON.stringify(result.transaction,null,2));
}
// Selected-unit and tile anchors go through actual cast validation; no candidates still consumes cast.
{
 const p=fixture();makeSkill(p,'test.tile',[qs('shield',query({anchor:'SELECTED_TILE',team:'ally',range:{min:0,max:1}}),'shield.add',{amount:12,lifetime:'effect_duration',duration:{clock:'round_end',value:2}})],{mode:'tile',team:'friendly',minRange:0,maxRange:3,lock:'lock_tile'});
 makeSkill(p,'test.unit',[qs('cleanse',query({anchor:'SELECTED_UNIT',team:'enemy',range:{min:0,max:0}}),'effect.cleanse',{tagsAny:[],category:'debuff',maxCount:1})],{mode:'unit',team:'enemy',minRange:1,maxRange:3,lock:'lock_unit'});
 makeSkill(p,'test.empty',[qs('empty',query({team:'enemy',range:{min:0,max:0}}),'heal')]);
 const b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b);apply(b,enemy,'test.debuff');s.beginActivation(kai,'a');
 const tile=s.perform({kind:'cast',actionId:'tile',unitId:kai,skillId:'test.tile',target:{kind:'tile',x:2,y:3}});eq(tile.result.status,'completed','tile query cast');eq(b.getUnit(elia).shields.length,1,'tile center target');eq(b.getUnit(lorn).shields.length,0,'outside diamond');
 eq(cast(s,'unit','test.unit',enemy).result.status,'completed','selected-unit query cast');eq(b.getUnit(enemy).effects.some(e=>e.effectId==='test.debuff'),false,'unit anchored cleanse');
 const spent=b.getUnit(kai).actionOpportunitiesUsed;const result=cast(s,'empty','test.empty');eq(result.result.status,'completed','empty query business success');eq(b.getUnit(kai).actionOpportunitiesUsed,spent+1,'empty query consumes action');
}
// Real authority target death and movement invalidate prior selections; no backfill.
{
 const p=fixture(),b=new AuthoritativeBattleV11(p,sid),q0=query({team:'enemy',range:{min:0,max:1}}),bind={casterId:kai};
 const chosen=selectTargetsRH35(b,q0,bind);eq(chosen.unitIds,[enemy],'enemy chosen in range');
 const d=clone(p.skills.find((x:any)=>x.id==='rh.kai.barrage').steps[0].damage);d.scaling.coefficientBp=100000;
 b.execute('kill-query-target',c=>c.damage({...d,sourceUnitId:kai,targetUnitId:enemy},{origin:'active'}));
 eq(b.getUnit(enemy).hp,0,'real defeated target');eq(revalidateTargetRH35(b,q0,bind,chosen,enemy),false,'dead candidate rejected');eq(ids(b,query()),[occ],'dead excluded from global query');
}
{
 const p=fixture(),b=new AuthoritativeBattleV11(p,sid),s=new ActionSchedulerV11(b),m=new MovementSchedulerV11(b),bind={casterId:kai},q0=query({team:'enemy',range:{min:0,max:1}});
 const selection=selectTargetsRH35(b,q0,bind);s.beginActivation(enemy,'enemy-move');
 eq(m.perform({kind:'move',actionId:'away',unitId:enemy,destination:{x:3,y:3}}).result.status,'completed','authority moved target out of range');
 eq(revalidateTargetRH35(b,q0,bind,selection,enemy),false,'range revalidated after movement');eq(ids(b,q0),[],'fresh range query empty');
}
// Strict authored data boundaries.
{
 const p=fixture();const s=makeSkill(p,'test.valid',[qs('heal',query({team:'ally'}))]);parseBattleContentPackV11(p);ok(true,'valid pack');
 const bad=(name:string,mut:(p:any,s:any,step:any)=>void)=>{const x=clone(p),sk=x.skills.find((v:any)=>v.id===s.id);mut(x,sk,sk.steps[0]);fail(()=>parseBattleContentPackV11(x),name);};
 bad('old profile gate',(p)=>p.ravenholdtProfile.id='ravenholdt-v35-dev567');bad('duel gate',(_,s)=>s.combatRelation='DUEL');bad('missing query',(_,s,t)=>delete t.targetQuery);bad('misplaced query',(_,s,t)=>t.target='self');bad('unknown query field',(_,s,t)=>t.targetQuery.random=true);bad('invalid range',(_,s,t)=>t.targetQuery.range={min:2,max:1});bad('missing range',(_,s,t)=>delete t.targetQuery.range);bad('invalid ratio',(_,s,t)=>t.targetQuery.hpRatioBp={min:0,max:10001});bad('invalid order',(_,s,t)=>t.targetQuery.sort=[{key:'critBp',direction:'desc'}]);bad('duplicate order',(_,s,t)=>t.targetQuery.sort=[{key:'hp',direction:'asc'},{key:'hp',direction:'desc'}]);bad('bad limit',(_,s,t)=>t.targetQuery.limit=0);bad('missing limit',(_,s,t)=>delete t.targetQuery.limit);bad('unknown effect id',(_,s,t)=>t.targetQuery.effectsAll=['not_real']);bad('contradictory status',(_,s,t)=>{t.targetQuery.effectsAll=['test.low'];t.targetQuery.effectsNone=['test.low'];});bad('invalid anchor',(_,s,t)=>t.targetQuery.anchor='SELECTED_TILE');bad('tile resolve_area missing geometry',(_,s,t)=>{s.targeting={mode:'tile',team:'any',minRange:0,maxRange:3,lock:'resolve_area'};t.targetQuery.anchor='SELECTED_TILE';});bad('reaction query rejected',(p,s,t)=>{p.reactions[0].steps=[t];});bad('charge query rejected',(_,s)=>s.timeline={mode:'charge',chargeOpportunities:2});
}
console.log(`RH35_DEV9_INHERITED83P_INHERITED_QUERY_PASS ${assertions} assertions`);
