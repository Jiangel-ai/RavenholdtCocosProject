/** Phase 4A: real reviewed catalog + compiled runtime; no Cocos GPU or authority changes. */
const assert = require('assert/strict');
const path = require('path');
const base = path.join(__dirname, '.build-view-run/assets/scripts/BattleView/presentation');
const {SkillPresentationRegistry, GENERIC_SKILL_PRESENTATION} = require(path.join(base,'SkillPresentationRegistry.js'));
const {BUNDLED_SKILL_PRESENTATION_CATALOG} = require(path.join(base,'GeneratedSkillPresentationCatalog.js'));
const {BattlePresentationDirector} = require(path.join(base,'BattlePresentationDirector.js'));
const catalog = require('../assets/resources/ravenholdt/battle-skill-presentations.json');
const approved = require('../reference/RH35_DEV113_DOCS/review.dev113.approved.json');
const defs = require('../reference/approved-definitions.json');
const pack = require('../assets/resources/v11packs/story-dev113-approved.json');
const copy = x=>JSON.parse(JSON.stringify(x));
let checks=0; const eq=(a,b,msg)=>{assert.deepEqual(a,b,msg);checks++;}; const ok=(v,msg)=>{assert.ok(v,msg);checks++;};
const keys=Object.keys(catalog.profiles).sort(), reg=new SkillPresentationRegistry();
eq(keys.length,16,'16 bindings');eq(keys,approved.skills.filter(x=>x.formalApproval==='APPROVED_AS_PROPOSED').map(x=>x.id).sort(),'exact formal approval coverage');
eq(keys,defs.approvedSkills.map(x=>x.definition.id).sort(),'canonical approval definition coverage');
eq(catalog,BUNDLED_SKILL_PRESENTATION_CATALOG,'bundled mirror matches editable JSON');eq(reg.size,16,'default registry synchronous');
for(const id of keys){const profile=reg.resolve(id);const row=approved.skills.find(x=>x.id===id);const def=pack.skills.find(x=>x.id===id);ok(def,'approved engine skill exists');eq(profile.label,row.name,'label from approval');eq(profile.kind,def.kind==='passive'||def.passive?'passive':'active','active/passive not inferred from visual');ok(Object.isFrozen(profile),'profile immutable');ok(profile.iconAsset && require('fs').existsSync(path.join(__dirname,'../assets/resources',profile.iconAsset+'.png')),'real motif resource exists');}
eq(keys.filter(id=>reg.resolve(id).kind==='passive').length,3,'3 passive profiles');eq(reg.resolve('unknown'),GENERIC_SKILL_PRESENTATION,'unmapped basic/other skills retain fallback');
const id='rh.lorn.road_sunder', original=reg.resolve(id);
for(const bad of [null,[],{schemaVersion:2,profiles:catalog.profiles},{schemaVersion:1,profiles:{}},...[
 {casterMotion:'INVALID'}, {castSeconds:Infinity},{impactSeconds:0},{palette:['fire']},{kind:['active']},{iconGlyph:'12345'},{iconAsset:'../missing'},{damage:300},{impactStyle:'invalid'}
].map(changes=>{const data=copy(catalog);Object.assign(data.profiles[id],changes);return data;})]){eq(reg.replaceCatalog(bad),false,'reject malformed or partial catalog');eq(reg.resolve(id),original,'atomic fallback preserves previous profile');}
const next=copy(catalog);next.profiles[id].label='测试重斩';next.profiles['future.new.skill']={...next.profiles[id],id:'skill.future.v1'};ok(reg.replaceCatalog(next),'valid extension accepted');eq(reg.size,17,'future skill requires data only');next.profiles[id].label='外部变更';eq(reg.resolve(id).label,'测试重斩','no mutable source alias');eq(original.label,'断路重斩','already queued profile immutable');
const cueLog=[];const dir=new BattlePresentationDirector('s',0,{begin:c=>cueLog.push(c),update(){},end(){},setMode(){},dispose(){}},reg);
const model={sessionId:'s',units:[{unitId:'a',position:{x:1,y:1}},{unitId:'b',position:{x:2,y:1}}]};
let seq=0;const evt=(type,payload,actorUnitId='a')=>({type,payload,actorUnitId,sequence:++seq,eventId:'e'+seq});
const events=[evt('skill.cast.started',{skillId:'rh.kai.barrage'}), ...['holy','abyss',null].map(element=>evt('hit.validated',{skillId:'rh.kai.barrage',targetUnitId:'b',attackElement:element})), evt('hit.validated',{skillId:id,targetUnitId:'b',attackElement:'fire'}),evt('damage.applied',{targetUnitId:'b',hpLost:7,shieldAbsorbed:2,critical:true})];
const batch={sessionId:'s',replay:false,engineEvents:events};dir.consume(batch,model,model);dir.consume(batch,model,model);for(let i=0;i<40;i++)dir.tick(.25);
eq(cueLog.length,6,'3 actual segments, no duplicate or synthetic hits');eq(cueLog.slice(1,4).map(x=>x.visualElement),['holy','abyss',null],'dynamic palette reads validated event element');eq(cueLog[0].visualElement,null,'dynamic cast does not guess element');eq(cueLog[4].visualElement,'blood','explicit authored art palette');eq(cueLog[5].hpLost,7,'committed HP loss unchanged');eq(cueLog[5].shieldAbsorbed,2,'committed shield unchanged');eq(dir.pendingCount,0,'queue drained');dir.dispose();
console.log('BATTLE_PRESENTATION_PHASE4A_OK assertions='+checks+' approved=16 active=13 passive=3');
