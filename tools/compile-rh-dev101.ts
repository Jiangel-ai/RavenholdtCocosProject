/** DEV10-1: offline, opt-in story migration candidate. Never writes live resources. */
import {compileOriginal16RH9} from './compile-rh-dev9';
import {parseBattleContentPackV11} from '../assets/scripts/Battle/Engine/V11/ContentValidator';
import type {BattleContentPackV11} from '../assets/scripts/Battle/Engine/V11/Contracts';
declare const require:any, module:any, process:any;
type Row=Record<string,any>;
const cp=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
function check(v:unknown,msg:string):asserts v {if(!v)throw Error('DEV101: '+msg);}
const heroIds=['rh.lorn','rh.kai','rh.veil','rh.elia'];
const npcBasics=['story.bandit.slash','story.s33.arrow'];
export function compileStoryCandidateRH101(authoring:unknown,training:unknown,story:unknown,mode:'CANDIDATE'|'RELEASE'='RELEASE') {
 check(mode==='CANDIDATE','formal release blocked; pending design and campaign approval');
 const old=parseBattleContentPackV11(story); const {pack:compiled,audit}=compileOriginal16RH9(authoring,training,'PREVIEW');
 check(old.projectId==='ravenholdt'&&old.ravenholdtProfile?.id==='ravenholdt-m1-provisional','expected legacy story pack');
 check(old.scenarios.length>0&&old.scenarios.every(s=>/^story\.(?:\d+-\d+|side\.[a-z0-9]+(?:-[a-z0-9]+)*\.[1-9]\d*)$/.test(s.id)),'only current two story chapters supported');
 const p=cp(compiled) as Row;
 p.contentVersion='rh-v35-dev101-story-candidate-1';
 p.scenarios=cp(old.scenarios);
 // Keep every original hero template, all fixed actors and reserves, including story-specific clones.
 const needed=new Set([...heroIds,...old.scenarios.flatMap(s=>[...s.units.map(u=>u.templateId),...(s.deployment?.reserve??[]).map(u=>u.templateId)])]);
 p.units=old.units.filter(u=>needed.has(u.id)).map(u=>{
  const hero=heroIds.find(h=>u.id===h||u.id.startsWith(h+'__story__'));
  if(hero){const n=compiled.units.find(x=>x.id===hero)!;
   // Preserve the legacy story stats, fixed loadout, presentation, movement and resource values.
   check(u.basicAttackSkillId===n.basicAttackSkillId&&u.professionId===n.professionId,'hero template mismatch '+u.id);
   return {...cp(u),skillIds:cp(n.skillIds),reactionIds:cp(n.reactionIds),equippedSkillIds:cp(u.equippedSkillIds??[]),...(n.strength?{strength:cp(n.strength)}:{})};
  }
  check(u.basicAttackSkillId&&npcBasics.includes(u.basicAttackSkillId)&&u.skillIds.length===1&&u.skillIds[0]===u.basicAttackSkillId&&u.reactionIds.length===0,'unreviewed NPC skill/reaction '+u.id);
  // Occupation entitlement applies to NPC too. Their authored basic-only AI loadout stays basic-only.
  return {...cp(u),skillSlotCapacity:2,equippedSkillIds:[]};
 });
 check(p.units.length===needed.size,'missing story template');
 // NPC normal attacks must meet RH35 ordinary-hit contract. Keep their old targeting and coefficient.
 const npcAudit:Row[]=[];
 for(const id of npcBasics){const skill=cp(old.skills.find(s=>s.id===id)) as Row;check(skill&&skill.steps.length===1&&skill.steps[0].kind==='damage','unreviewed NPC attack '+id);const d=skill.steps[0].damage;
  check(d.attackKind==='physical'&&d.scaling.stat==='atk'&&d.scaling.flat===1&&d.defense.stat==='def'&&d.defense.coefficientBp===5000,'NPC old formula changed '+id);
  npcAudit.push({id,status:'REVIEW_REQUIRED',before:cp(d),after:null,reason:'candidate only: ordinary RH35 formula, no balance adjustment'});
  d.scaling.flat=0;d.defense.coefficientBp=10000;d.damageClass='attack';d.flags.ignoreResistance=true;skill.combatRelation='DUEL';npcAudit[npcAudit.length-1].after=cp(d);p.skills.push(skill);
 }
 const retainedBasics=new Set(p.units.map((u:Row)=>u.basicAttackSkillId));
 p.skills=p.skills.filter((s:Row)=>audit.some(a=>a.id===s.id)||retainedBasics.has(s.id));
 // Preserve authored terrains; do not generate any new dynamic terrain or change map geometry.
 p.terrains=cp(old.terrains);
 check(old.equipment.length===0&&old.sourceEffects.length===0,'unreviewed story equipment/source effects');
 const pack=parseBattleContentPackV11(p);
 return {pack,audit:{status:'DEVELOPMENT_CANDIDATE_ONLY',formalApprovalCount:0,originalSkills:audit,npcAttacks:npcAudit,scenarioIds:pack.scenarios.map(s=>s.id),preserved:['scenario geometry','fixed and dormant actors','story events/objectives','AI rules','fixed stats and levels','NPC basic-only loadouts'],reviewRequired:['J01-J06 remain pending','NPC normal attack migration','campaign difficulty and escape timing','formal release and account/online routing']}};
}
if(require.main===module){const fs=require('fs'),crypto=require('crypto'),path=require('path');try{
 check(process.argv.length===3&&process.argv[2]==='--candidate','explicit --candidate required');
 const inputs=['reference/RH35_DEV9_DOCS/original16.dev9.authoring.json','assets/resources/ravenholdt/m34-training-battle.json','assets/resources/v11packs/story-battles.json'];
 const bytes=inputs.map(x=>fs.readFileSync(x));const parsed=bytes.map(x=>JSON.parse(x.toString('utf8')));const result=compileStoryCandidateRH101(parsed[0],parsed[1],parsed[2],'CANDIDATE');
 const dir='reference/RH35_DEV101_DOCS';fs.mkdirSync(dir,{recursive:true});const sha=(b:any)=>crypto.createHash('sha256').update(b).digest('hex');const json=(v:any)=>JSON.stringify(v,null,2)+'\n';
 const pack=json(result.pack);const audit=json(result.audit);const manifest=json({status:'DEVELOPMENT_CANDIDATE_ONLY',runtimeProfile:result.pack.ravenholdtProfile?.id,contentVersion:result.pack.contentVersion,inputs:inputs.map((file,i)=>({file,sha256:sha(bytes[i])})),artifacts:{'story.dev101.candidate.pack.json':sha(pack),'story.dev101.audit.json':sha(audit)},releaseEnabled:false});
 for(const [file,body] of [['story.dev101.candidate.pack.json',pack],['story.dev101.audit.json',audit],['story.dev101.manifest.json',manifest]]){const dest=path.join(dir,file);fs.writeFileSync(dest+'.tmp',body);fs.renameSync(dest+'.tmp',dest);}
 console.log('DEV101 candidate compiled: '+result.pack.scenarios.length+' story scenarios; release disabled');
 }catch(e){console.error(String(e));process.exitCode=1;}}
