/** DEV9 original-16 compiler. Offline, deterministic, no executable authoring expressions. */
import { parseBattleContentPackV11 } from '../assets/scripts/Battle/Engine/V11/ContentValidator';
import type { BattleContentPackV11 } from '../assets/scripts/Battle/Engine/V11/Contracts';
declare const require:any, module:any, process:any;
type Row=Record<string,any>;
const copy=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const check=(v:unknown,msg:string):void=>{if(!v)throw Error('DEV9: '+msg);};
function obj(v:unknown,keys:string[],required:string[]=keys):Row {check(v!==null&&typeof v==='object'&&!Array.isArray(v),'object expected');const r=v as Row;check(Object.keys(r).every(k=>keys.includes(k))&&required.every(k=>Object.prototype.hasOwnProperty.call(r,k)),'unknown/missing fields '+Object.keys(r).join(','));return r;}
function int(v:unknown,min:number,max:number,label:string):number{check(Number.isSafeInteger(v)&&Number(v)>=min&&Number(v)<=max,'invalid '+label);return Number(v);}
function one(v:unknown,values:unknown[],label:string):void{check(values.includes(v),'invalid '+label);}
const grants:Record<string,string[]>={warrior:['rh.lorn.guard','rh.lorn.bash'],ranger:['rh.kai.shot','rh.kai.barrage'],mage:['rh.veil.energy_blast','rh.veil.rust_weapon'],priest:['rh.elia.heal','rh.elia.dispel']};
const unique:Record<string,string[]>={lorn:['rh.lorn.road_sunder','rh.lorn.guard_oath'],kai:['rh.kai.block_arrow','rh.kai.raven_pierce'],veil:['rh.veil.ember_fan','rh.veil.ash_melt'],elia:['rh.elia.travel_prayer','rh.elia.candle_reflection']};
const expected=[...Object.values(grants).flat(),...Object.values(unique).flat()];
const sourceHash='303900519402f7f4d1e881d0d09c1ff18560a0ab95ef72a9e7b37bc99d24d298';
const statusIds:Record<string,string>={GUARD:'rh.effect.lorn.guard',SLOW_NEXT_ACTION:'rh.effect.move_reduced',PRAYER_ATK:'rh.effect.elia.prayer_atk'};
const passiveIds:Record<string,string>={'rh.lorn.guard_oath':'GUARD_UPGRADE','rh.veil.rust_weapon':'RUST_ON_HIT','rh.elia.dispel':'HEAL_CLEANSE'};
const effectsExpected:Record<string,string[]>={guard:['APPLY_STATUS'],bash:['DAMAGE'],road_sunder:['DAMAGE','APPLY_STATUS'],shot:['DAMAGE'],barrage:['DAMAGE','DAMAGE','DAMAGE'],block_arrow:['DAMAGE','APPLY_STATUS'],raven_pierce:['DAMAGE'],energy_blast:['DAMAGE'],ember_fan:['DAMAGE'],ash_melt:['DAMAGE'],heal:['HEAL'],travel_prayer:['HEAL','APPLY_STATUS'],candle_reflection:['DAMAGE']};
const elements=['holy','fire','blood','bone','abyss'];
const stepBase=(id:string,target:string)=>({id,timing:'on_release',target});
function damage(d:Row):Row{return {damageClass:'attack',channel:d.channel,attackKind:d.attackKind,attackElement:d.element,...(d.elementMode==='CASTER_EFFECTIVE'?{attackElementMode:'CASTER_EFFECTIVE'}:{}),scaling:{flat:0,stat:'atk',coefficientBp:d.coefficientBp},defense:{stat:d.attackKind==='physical'?'def':'mdef',coefficientBp:10000},flags:{canCrit:false,applyElementRelation:true,ignoreDefense:false,ignoreResistance:true,ignoreShield:false}};}
function compileSkill(r:Row):Row {
 const id=r.id as string, short=id.split('.').pop()!, t=obj(r.targeting,['mode','team','minRange','maxRange','lock']);
 one(t.mode,['self','unit','tile'],'targeting.mode');one(t.team,['self','enemy','friendly'],'targeting.team');int(t.minRange,0,20,'minRange');int(t.maxRange,t.minRange,20,'maxRange');one(t.lock,['lock_unit','resolve_area'],'lock');int(r.cooldown,0,99,'cooldown');one(r.capability,[null,'attack.weapon','skill.spell'],'capability');
 const isPassive=!!passiveIds[id];check(Array.isArray(r.effects),'effects array');check(isPassive===Object.prototype.hasOwnProperty.call(r,'passive'),'passive mismatch '+id);
 check(JSON.stringify(r.effects.map((e:Row)=>e.op))===JSON.stringify(isPassive?[]:effectsExpected[short]),'effect sequence mismatch '+id);
 check((t.mode==='tile')===(r.areaRadius!==undefined),'explicit area radius');if(r.areaRadius!==undefined)int(r.areaRadius,1,10,'area radius');
 check((t.mode==='tile'&&t.lock==='resolve_area')||(t.mode!=='tile'&&t.lock==='lock_unit'),'target lock mismatch');
 check(t.mode!=='self'||(t.team==='self'&&t.minRange===0&&t.maxRange===0),'self target mismatch');
 check((id==='rh.kai.raven_pierce')===(r.strengthCost!==undefined),'strength cost placement');if(r.strengthCost!==undefined)int(r.strengthCost,3,3,'strength cost');
 check((id==='rh.elia.dispel')===(r.maxCleanse!==undefined),'cleanse count placement');
 const s:Row={kind:'skill',id,tags:[isPassive?'passive':r.capability==='skill.spell'?'skill.spell':'martial'],requiredCapabilities:r.capability?[r.capability]:[],targeting:copy(t),timeline:{mode:'instant'},interrupt:{allowed:true,allowedPhases:['resolving']},initialCosts:r.strengthCost?[{resourceId:'strength',amount:r.strengthCost}]:[],upkeepCosts:[],cooldownRounds:r.cooldown,cooldownStart:'on_commit',steps:[]};
 if(r.areaRadius!==undefined)s.area={shape:'diamond',radius:r.areaRadius};
 if(isPassive){one(r.passive,[passiveIds[id]],'passive');check(t.mode==='self'&&r.capability===null&&r.cooldown===0,'passive target/cost');
  s.passive=r.passive==='GUARD_UPGRADE'?{upgradeReaction:{fromReactionId:'rh.react.lorn.guard2',toReactionId:'rh.react.lorn.guard3',requiresEquippedSkillId:'rh.lorn.guard'}}:r.passive==='RUST_ON_HIT'?{onHitApplyEffectId:'rh.effect.veil.rusted'}:{onHealCleanse:{maxCount:int(r.maxCleanse,1,99,'maxCleanse'),tagsAny:[]}};return s;}
 const harmful=r.effects.some((x:Row)=>x.op==='DAMAGE');if(harmful){check(t.team==='enemy'&&t.mode!=='self','damage requires enemy');s.combatRelation=t.mode==='tile'?'NON_DUEL':'DUEL';if(r.effects.some((x:Row)=>x.op!=='DAMAGE'))s.attackPlan='PHASED_V1';}
 r.effects.forEach((entry:unknown,i:number)=>{
  const q=entry as Row, target=t.mode==='self'?'self':t.mode==='tile'?'area':'selected';one(q.target,[target],'step target');const b=stepBase(id+'.'+(i+1),target);
  if(q.op==='DAMAGE') {obj(q,['op','target','attackKind','channel','element','elementMode','coefficientBp']);one(q.attackKind,['physical','magic'],'attackKind');one(q.channel,['physical',...elements],'channel');check((q.attackKind==='physical')===(q.channel==='physical'),'channel kind mismatch');one(q.element,[null,...elements],'element');one(q.elementMode,['EXPLICIT','CASTER_EFFECTIVE'],'elementMode');check(q.elementMode!=='CASTER_EFFECTIVE'||q.element===null,'dynamic element placeholder');int(q.coefficientBp,1,100000,'damage coefficient');s.steps.push({...b,kind:'damage',damage:damage(q),...(s.attackPlan?{combatPhase:'PRIMARY'}:{})});}
  else if(q.op==='HEAL'){obj(q,['op','target','coefficientBp']);int(q.coefficientBp,1,100000,'heal coefficient');check(t.team==='friendly','heal team');s.steps.push({...b,kind:'heal',flat:0,stat:'atk',coefficientBp:q.coefficientBp});}
  else if(q.op==='APPLY_STATUS'){obj(q,['op','target','status']);check(Object.prototype.hasOwnProperty.call(statusIds,q.status),'status id');const expectedStatus=short==='guard'?'GUARD':short==='travel_prayer'?'PRAYER_ATK':'SLOW_NEXT_ACTION';one(q.status,[expectedStatus],'status mapping');s.steps.push({...b,kind:'effect.apply',effectId:statusIds[q.status],...(s.attackPlan?{combatPhase:'PRIMARY',hitGate:'LANDED'}:{})});}
  else throw Error('DEV9 unsupported op');
 });return s;
}
export function compileOriginal16RH9(raw:unknown,base:unknown,mode:'PREVIEW'|'RELEASE'='RELEASE'): {pack:BattleContentPackV11; audit:Row[]} {
 check(mode==='PREVIEW','release blocked: level-1 development only; no formal authorization');
 const a=obj(raw,['schemaVersion','approval','sourceSha256','skills','constants']);one(a.schemaVersion,['RH_DEV9_1'],'schemaVersion');one(a.approval,['development_only'],'approval');one(a.sourceSha256,[sourceHash],'sourceSha256');check(Array.isArray(a.skills)&&a.skills.length===16,'exactly 16 skills required');
 const seen=new Set<string>(),audit:Row[]=[],defs:Row[]=[];
 for(const x of a.skills){const r=obj(x,['id','name','ownership','sourceRow','reviewStatus','reviewNotes','cooldown','targeting','capability','effects','passive','maxCleanse','strengthCost','areaRadius'],['id','name','ownership','sourceRow','reviewStatus','reviewNotes','cooldown','targeting','capability','effects']);
  check(expected.includes(r.id)&&!seen.has(r.id),'unknown/duplicate skill '+r.id);seen.add(r.id);check(typeof r.name==='string'&&r.name.trim().length>0,'skill name');int(r.sourceRow,2,17,'source row');one(r.reviewStatus,['REVIEW_REQUIRED','SOURCE_DEFINED_DEVELOPMENT_ONLY'],'review status');check(Array.isArray(r.reviewNotes)&&r.reviewNotes.every((n:unknown)=>typeof n==='string'&&n.length>0),'review notes');check((r.reviewStatus==='REVIEW_REQUIRED')===(r.reviewNotes.length>0),'review gate consistency');
  const own=obj(r.ownership,['type','professionId','heroId'],['type']);const prof=Object.keys(grants).find(k=>grants[k].includes(r.id));const hero=Object.keys(unique).find(k=>unique[k].includes(r.id));check(prof?own.type==='PROFESSION'&&own.professionId===prof&&own.heroId===undefined:own.type==='HERO'&&own.heroId===hero&&own.professionId===undefined,'ownership mismatch '+r.id);defs.push(compileSkill(r));audit.push({id:r.id,name:r.name,sourceRow:r.sourceRow,ownership:r.ownership,status:r.reviewStatus,reviewNotes:r.reviewNotes,runtimeStatus:'COMPILED_PREVIEW_ONLY'});
 }
 check(new Set(a.skills.map((r:Row)=>r.sourceRow)).size===16,'duplicate source rows');
 const c=obj(a.constants,['guardRadius','guardDuration','guardUses','oathGuardUses','slowAmount','slowActions','rustPenalty','rustDuration','prayerAtk','prayerDuration']);for(const key of Object.keys(c))int(c[key],1,99,key);check(c.oathGuardUses>c.guardUses,'oath must increase guard capacity');
 const p=copy(base) as Row;check(p.projectId==='ravenholdt'&&p.schemaVersion===11&&p.ravenholdtProfile?.id==='ravenholdt-m1-provisional','expected original M34 base');
 p.contentVersion='rh-v35-dev9-original16-preview-1';p.ravenholdtProfile.id='ravenholdt-v35-dev9';p.ravenholdtProfile.approval='development_only';Object.assign(p.rules.damage,{damageSequence:'ravenholdt_v35_defense_before_skill',advantageBp:13000,disadvantageBp:7000});
 // Keep only four original heroes and original training enemies; no reference skill in compiled pack.
 const scenario=p.scenarios.find((s:Row)=>s.id==='rh.training.equipment');check(!!scenario,'missing base scenario');p.scenarios=[scenario];scenario.id='rh.dev9.original16.preview';const templates=new Set(scenario.units.map((u:Row)=>u.templateId));p.units=p.units.filter((u:Row)=>templates.has(u.id));
 const baseSkills=p.skills as Row[];const baseIds=new Set(p.units.map((u:Row)=>u.basicAttackSkillId));
 const basics=[...baseIds].map(id=>{const old=baseSkills.find(s=>s.id===id);check(!!old,'missing basic '+id);const s=copy(old!);const oldD=s.steps[0].damage;const kind=oldD.attackKind==='magic'?'magic':'physical';s.combatRelation='DUEL';s.steps=[{...stepBase(s.id+'.hit','selected'),kind:'damage',damage:damage({attackKind:kind,channel:kind==='physical'?'physical':oldD.channel,element:oldD.attackElement??null,elementMode:'EXPLICIT',coefficientBp:10000})}];return s;});
 p.skills=[...basics,...defs];p.professionSkillGrants=copy(grants);p.equipment=[];p.sourceEffects=[];p.terrains=[];
 for(const u of p.units){const hero=String(u.id).split('.')[1];u.skillIds=[u.basicAttackSkillId,...(unique[hero]??[])];u.equippedSkillIds=(u.equippedSkillIds??[]).filter((id:string)=>expected.includes(id));u.skillSlotCapacity=u.skillSlotCapacity??2;if(hero==='kai'){u.strength={resourceId:'strength',capacity:3,enabledBySkillId:'rh.kai.raven_pierce'};}else{delete u.strength;delete u.resources.strength;}u.reactionIds=u.reactionIds.filter((id:string)=>id.startsWith('rh.react.counter.'));}
 const neededReactions=new Set(p.units.flatMap((u:Row)=>u.reactionIds));neededReactions.add('rh.react.lorn.guard2');neededReactions.add('rh.react.lorn.guard3');p.reactions=p.reactions.filter((r:Row)=>neededReactions.has(r.id));
 for(const r of p.reactions){if(r.id.startsWith('rh.react.counter.')){r.trigger.eventType='combat.primary.completed';r.steps[0].damage.damageClass='attack';r.steps[0].damage.flags.ignoreResistance=true;}else{r.trigger.range.max=c.guardRadius;r.usage.maxPerRound=r.id.endsWith('guard3')?c.oathGuardUses:c.guardUses;r.usage.maxPerRootAction=r.usage.maxPerRound;}}
 p.effects=p.effects.filter((e:Row)=>[...Object.values(statusIds),'rh.effect.veil.rusted'].includes(e.id));
 for(const e of p.effects){if(e.id===statusIds.GUARD)e.duration.value=c.guardDuration;else if(e.id===statusIds.SLOW_NEXT_ACTION){e.duration.clock='holder_action_end';e.duration.value=c.slowActions;e.modifiers[0].value=-c.slowAmount;}else if(e.id===statusIds.PRAYER_ATK){e.duration.value=c.prayerDuration;e.modifiers[0].value=c.prayerAtk;}else{e.duration.value=c.rustDuration;e.weaponAttackPenalty=c.rustPenalty;}}
 check(p.effects.length===4&&p.reactions.length===neededReactions.size&&p.units.length===6,'baseline dependencies missing');
 // Parsing validates concrete engine contracts; keep materialized owned skills in output for downstream callers.
 const pack=parseBattleContentPackV11(p);return {pack,audit};
}
if(require.main===module){const fs=require('fs');try{check(process.argv.length===3&&process.argv[2]==='--preview','explicit --preview required; release disabled');const read=(p:string)=>JSON.parse(fs.readFileSync(p,'utf8'));const r=compileOriginal16RH9(read('reference/RH35_DEV9_DOCS/original16.dev9.authoring.json'),read('assets/resources/ravenholdt/m34-training-battle.json'),'PREVIEW');fs.writeFileSync('reference/RH35_DEV9_DOCS/original16.dev9.preview.pack.json',JSON.stringify(r.pack,null,2)+'\n');fs.writeFileSync('reference/RH35_DEV9_DOCS/original16.dev9.audit.json',JSON.stringify(r.audit,null,2)+'\n');console.log('DEV9 compiled '+r.audit.length+' original skills, PREVIEW ONLY');}catch(e){console.error(String(e));process.exitCode=1;}}
