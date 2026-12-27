import { AuthoritativeBattleV11, ActionSchedulerV11, parseBattleContentPackV11 } from '../assets/scripts/Battle/Engine/V11';
import type { BattleContentPackV11, BattleSnapshotV11 } from '../assets/scripts/Battle/Engine/V11/Contracts';
import {validateRuntimeModifiersV11} from '../assets/scripts/Battle/Engine/V11/StatResolver';
declare const require:any, process:any, module:any;
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=()=>process.cwd();
const read=(p:string)=>JSON.parse(fs.readFileSync(path.join(root(),p),'utf8'));
const sha=(v:any)=>crypto.createHash('sha256').update(v).digest('hex');
const clone=<T>(x:T):T=>JSON.parse(JSON.stringify(x));
type Kind='physical'|'magic';type Mode=Kind|'CASTER_ATTACK_KIND'|'EXISTING_EXPLICIT';
export interface StudioPreviewBundle {readonly purpose:'STUDIO_PREVIEW_ONLY';readonly pack:BattleContentPackV11;readonly attackKindModes:Readonly<Record<string,Mode>>;readonly draftSha256:string;readonly publishEnabled:false}
function fail(msg:string):never{throw Error(msg);}
function checked(n:unknown,lo:number,hi:number,name:string):number{if(!Number.isSafeInteger(n)||Number(n)<lo||Number(n)>hi)fail('invalid '+name);return Number(n);}
function nativeKind(pack:BattleContentPackV11,templateId:string):Kind{
 const u=pack.units.find(x=>x.id===templateId);const basic=pack.skills.find(x=>x.id===u?.basicAttackSkillId);
 const kinds=new Set(basic?.steps.filter(x=>x.kind==='damage').map(x=>x.damage.attackKind));const k=[...kinds][0];
 if(kinds.size!==1||(k!=='physical'&&k!=='magic'))fail('ambiguous caster attack kind: '+templateId);return k;
}
/** A separate preview adapter, not the production replay path. It must be used with the sidecar. */
export class StudioBattleV122 extends AuthoritativeBattleV11 {
 constructor(readonly bundle:StudioPreviewBundle){super(bundle.pack,bundle.pack.scenarios[0].id);if(bundle.purpose!=='STUDIO_PREVIEW_ONLY'||bundle.publishEnabled!==false)fail('invalid studio preview bundle');}

}
export function compileStudioDraft(raw:unknown):StudioPreviewBundle{
 const library=require(path.join(root(),'tools/story-studio/skill-library.js'));
 const json=JSON.stringify(raw??null);if(BufferLength(json)>1024*1024)fail('DRAFT_TOO_LARGE');
 const validation=library.validate(raw);if(!validation.ok)fail(validation.errors.map((e:any)=>e.path+': '+e.message).join('\n'));
 const seed=read('reference/RH35_DEV113P_DOCS/studio_seed.dev113p.json');const source=fs.readFileSync(path.join(root(),seed.source.path));if(sha(source)!==seed.source.sha256)fail('DRAFT_SOURCE_CHANGED');
 const data=library.migrate(clone(raw)) as any;const fixture=fs.readFileSync(path.join(root(),'reference/RH35_DEV9_DOCS/original16.dev9.preview.pack.json'));if(sha(fixture)!=='f21527c545186c1cb480a00e3fa9999aa988bf0ae74da697d294fb0201dcbae7')fail('STUDIO_FIXTURE_CHANGED');const pack=JSON.parse(fixture.toString('utf8'));
 // Approved original definitions come from the seed (via draft), training fixture supplies only the existing basic attacks, units and reactions.
 const oldIds=new Set(seed.skills.map((s:any)=>s.id));const modes:Record<string,Mode>=Object.create(null);
 pack.skills=pack.skills.filter((s:any)=>!oldIds.has(s.id));
 const reserved=new Set([...pack.skills,...pack.reactions,...pack.terrains,...pack.sourceEffects,...pack.equipment].map((s:any)=>s.id));
 for(const row of [...data.skills,...data.states])if(reserved.has(row.id))fail('reserved definition ID '+row.id);
 for(const s of data.skills){if(!s.definition.steps.length&&!s.definition.passive)fail('empty skill: '+s.id);modes[s.id]=s.attackKindMode;
  if(s.definition.passive&&s.definition.steps.length)fail('passive may not contain active steps');
  if(s.definition.steps.some((x:any)=>x.kind==='damage')&&!s.definition.combatRelation)fail('damage must explicitly select DUEL or NON_DUEL: '+s.id);
  pack.skills.push(s.definition);
 }
 pack.effects=data.states.map((s:any)=>s.definition);for(const s of pack.effects)validateRuntimeModifiersV11(s.modifiers);
 const grants:any={warrior:[],ranger:[],mage:[],priest:[]};for(const k of Object.keys(grants))grants[k]=data.bindings['PROFESSION:'+k];
 pack.professionSkillGrants=grants;
 for(const u of pack.units){u.skillIds=u.skillIds.filter((id:string)=>!oldIds.has(id));const own=library.boundSkills(data,u.professionId,u.id.replace(/^rh\./,''));u.skillIds=[...new Set([...u.skillIds,...own])];u.equippedSkillIds=u.equippedSkillIds.filter((id:string)=>u.skillIds.includes(id));if(u.strength&&!u.equippedSkillIds.includes(u.strength.enabledBySkillId))delete u.resources.strength;}
 const draftSha256=sha(json);pack.contentVersion='rh-dev122-preview-'+draftSha256;pack.ravenholdtProfile.approval='development_only';
 pack.studioAttackKindModes=modes;const compiled=parseBattleContentPackV11(pack);for(const u of compiled.units)nativeKind(compiled,u.id);
 return {purpose:'STUDIO_PREVIEW_ONLY',pack:compiled,attackKindModes:modes,draftSha256,publishEnabled:false};
}
const BufferLength=(s:string)=>require('node:buffer').Buffer.byteLength(s,'utf8');
export function previewStudio(raw:unknown,config:any){
 const bundle=compileStudioDraft(raw);if(!config||typeof config!=='object'||Object.keys(config).some(k=>!['skillId','actorId','target','passiveSkillId','passiveSkillIds','atk','def','mdef','maxHp','targetHp','strength','targetEffects','actorEffects','roundsAfter','targetActionAfter','targetPosition','counter','targetGuard','aimDirection','actorElement','targetElement','theoreticalCombination','extraAttackTargetId'].includes(k)))fail('invalid preview config');
 for(const k of ['counter','targetGuard','targetActionAfter','theoreticalCombination'])if(config[k]!==undefined&&typeof config[k]!=='boolean')fail('invalid '+k);
 const p:any=clone(bundle.pack);const scenario=p.scenarios[0];delete scenario.deployment;scenario.id='rh.dev122.studio.sandbox';
 const actor=scenario.units.find((u:any)=>u.instanceId===config.actorId);if(!actor)fail('unknown actor');const a=p.units.find((u:any)=>u.id===actor.templateId);
 const skill=p.skills.find((s:any)=>s.id===config.skillId);if(!skill||skill.passive||!a.skillIds.includes(skill.id))fail('active skill not owned by caster');
 const passiveIds=config.passiveSkillIds??(config.passiveSkillId?[config.passiveSkillId]:[]);
 if(!Array.isArray(passiveIds)||new Set(passiveIds).size!==passiveIds.length||passiveIds.some((id:any)=>!a.skillIds.includes(id)||!p.skills.find((s:any)=>s.id===id)?.passive))fail('invalid passive selection');
 if(!config.theoreticalCombination&&passiveIds.length+(skill.id===a.basicAttackSkillId?0:1)>(a.skillSlotCapacity??3))fail('preview exceeds skill slot capacity');
 for(const u of p.units){u.equippedSkillIds=[];u.resources={};u.baseElement=null;u.stats.maxHp=checked(config.maxHp??200,1,100000,'maxHp');u.stats.atk=u.stats.matk=checked(config.atk??100,1,100000,'atk');u.stats.def=checked(config.def??50,0,100000,'def');u.stats.mdef=checked(config.mdef??50,0,100000,'mdef');u.weaponAttackBonus=Math.min(u.weaponAttackBonus??0,u.stats.atk);if(config.counter!==true)u.reactionIds=[];}
 if(config.actorElement!==undefined)a.baseElement=config.actorElement;
 a.equippedSkillIds=[skill.id,...passiveIds].filter((id:string)=>id!==a.basicAttackSkillId);
 if(config.theoreticalCombination){if(passiveIds.length>8)fail('theoretical passive limit 8');if(config.strength)fail('theoretical mode does not simulate strength');delete p.professionSkillGrants;delete a.equippedSkillIds;delete actor.equippedSkillIds;delete a.strength;a.skillIds=[...new Set([a.basicAttackSkillId,skill.id,...passiveIds])];}
 if(config.strength!==undefined){const n=checked(config.strength,0,3,'strength');if(n>0&&(!a.strength||!a.equippedSkillIds.includes(a.strength.enabledBySkillId)))fail('strength spender not equipped');if(n>0)a.resources.strength=n;}
 const positions=[{x:3,y:2},{x:2,y:3},{x:4,y:2},{x:1,y:2},{x:2,y:1}];actor.position={x:2,y:2};let i=0;for(const u of scenario.units)if(u!==actor)u.position=positions[i++];
 let t=config.target;
 if(skill.targeting.mode==='self'){t=undefined;}else if(!t){const candidate=scenario.units.find((u:any)=>u!==actor&&(skill.targeting.team==='enemy'?u.teamId!==actor.teamId:u.teamId===actor.teamId));t=skill.targeting.mode==='unit'?{kind:'unit',unitId:candidate?.instanceId}:{kind:'tile',x:candidate?.position.x??2,y:candidate?.position.y??2};}
 if(t&&(!['unit','tile'].includes(t.kind)||Object.keys(t).some(k=>!(t.kind==='unit'?['kind','unitId']:['kind','x','y','direction']).includes(k))))fail('invalid target');
 if(t?.kind==='tile'){checked(t.x,0,scenario.width-1,'x');checked(t.y,0,scenario.height-1,'y');if(config.aimDirection!==undefined)t={...t,direction:config.aimDirection};}
 const target=t?.kind==='unit'?scenario.units.find((u:any)=>u.instanceId===t.unitId):t?.kind==='tile'?scenario.units.find((u:any)=>u.position.x===t.x&&u.position.y===t.y):actor;
 if(t?.kind==='unit'&&!target)fail('unknown target');if(config.targetPosition!==undefined){if(!target||target===actor||t?.kind!=='unit')fail('target position requires non-self unit');const z=config.targetPosition;if(!z||Object.keys(z).some(k=>!['x','y'].includes(k)))fail('invalid target position');const x=checked(z.x,0,scenario.width-1,'target x'),y=checked(z.y,0,scenario.height-1,'target y');if(actor.position.x===x&&actor.position.y===y)fail('target position occupied by caster');const occupied=scenario.units.find((u:any)=>u!==target&&u.position.x===x&&u.position.y===y);if(occupied)occupied.position=target.position;target.position={x,y};}
 if(target&&config.targetElement!==undefined)p.units.find((u:any)=>u.id===target.templateId).baseElement=config.targetElement;
 if(target&&config.targetHp!==undefined)target.hp=checked(config.targetHp,1,a.stats.maxHp,'targetHp');
 const rounds=checked(config.roundsAfter??0,0,3,'roundsAfter');
 const runBundle={...bundle,pack:parseBattleContentPackV11(p)};
 function execute(){const b=new StudioBattleV122(runBundle),s=new ActionSchedulerV11(b);const seedEffects=(ids:any,unitId:string)=>{if(ids===undefined)return;if(!Array.isArray(ids)||ids.length>8||ids.some(id=>!p.effects.some((e:any)=>e.id===id)))fail('invalid fixture status');b.execute('studio.fixture.'+unitId,x=>{for(const effectId of ids)x.applyEffect({targetUnitId:unitId,effectId,source:{kind:'skill',contentId:'studio.fixture',casterUnitId:actor.instanceId}});x.flushTriggers();});};
  seedEffects(config.actorEffects,actor.instanceId);if(config.targetEffects!==undefined){if(!target)fail('target fixture requires unit');seedEffects(config.targetEffects,target.instanceId);}
  if(config.targetGuard===true&&target){const g=scenario.units.find((u:any)=>u!==target&&u.teamId===target.teamId&&u.templateId==='rh.lorn');if(!g)fail('no legal guard fixture');seedEffects(['rh.effect.lorn.guard'],g.instanceId);}
  s.beginActivation(actor.instanceId,'studio.activate');const before=b.snapshot();const command:any={kind:'cast',actionId:'studio.cast',unitId:actor.instanceId,skillId:skill.id,...(t?{target:t}:{})};
  const effectiveBefore={moveRange:b.getStats(actor.instanceId).moveRange,skillRange:b.effectiveSkillRange(actor.instanceId,skill),selfDisplacement:b.passiveParameter(actor.instanceId,'selfDisplacement'),enemyDisplacement:b.passiveParameter(actor.instanceId,'enemyDisplacement'),enemyDebuffRounds:b.passiveParameter(actor.instanceId,'enemyDebuffRounds')};
  const result=s.perform(command);const followups=[];const afterPrimary=b.snapshot();if(config.extraAttackTargetId!==undefined){if(typeof config.extraAttackTargetId!=='string'||!b.getUnits().some(u=>u.unitId===config.extraAttackTargetId))fail('invalid extra attack target');if(b.getUnit(actor.instanceId).extraAttackPending)followups.push(s.perform({kind:'cast',actionId:'studio.extra.attack',unitId:actor.instanceId,skillId:a.basicAttackSkillId,target:{kind:'unit',unitId:config.extraAttackTargetId}}));}if(result.result.status!=='rejected'&&(rounds||config.targetActionAfter===true)){if(b.getUnit(actor.instanceId).hp>0)followups.push(s.finishActivation(actor.instanceId,'studio.finish'));if(config.targetActionAfter===true&&target&&target!==actor&&b.getUnit(target.instanceId).hp>0){followups.push(s.beginActivation(target.instanceId,'studio.target.activate'));followups.push(s.perform({kind:'wait',actionId:'studio.target.wait',unitId:target.instanceId}));if(b.getUnit(target.instanceId).hp>0)followups.push(s.finishActivation(target.instanceId,'studio.target.finish'));}for(let i=0;i<rounds;i++)followups.push(s.finishRound('studio.round.'+i));}
  return {before,result,afterPrimary,after:b.snapshot(),followups,effectiveBefore};}
 const first=execute(),second=execute();if(JSON.stringify(first)!==JSON.stringify(second))fail('preview not deterministic');
 return {purpose:'STUDIO_PREVIEW_ONLY',draftSha256:bundle.draftSha256,attackKind:nativeKind(runBundle.pack,actor.templateId),theoreticalCombination:config.theoreticalCombination===true,...first,deterministic:true,publishEnabled:false};
}
if(require.main===module){try{const req=JSON.parse(fs.readFileSync(0,'utf8'));const result=req.action==='compile'?compileStudioDraft(req.data):req.action==='preview'?previewStudio(req.data,req.config):fail('unknown action');process.stdout.write(JSON.stringify({ok:true,result}));}catch(e){process.stdout.write(JSON.stringify({ok:false,error:e instanceof Error?e.message:String(e)}));process.exitCode=2;}}
