'use strict';
// DEV12-2 authoring. Draft save is structurally checked; compile is a separate authority.
const rules=require('./rule-catalog.dev122');
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const clone=structuredClone;
const seed=require('../../reference/RH35_DEV113P_DOCS/studio_seed.dev113p.json');
const validId=v=>typeof v==='string'&&/^[a-z][a-z0-9_.-]{0,95}$/.test(v);
const one=(v,a)=>a.includes(v);
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const str=(v,max=200)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const seedSkills=new Set(seed.skills.map(s=>s.id)), seedStates=new Set(seed.states.map(s=>s.id));
const reserved=new Set([...seed.basicAttackDefinitions,...seed.reactionDefinitions].map(s=>s.id));
const sourceFingerprint=hash(JSON.stringify(seed));
const owners=['PROFESSION:warrior','PROFESSION:ranger','PROFESSION:mage','PROFESSION:priest','HERO:lorn','HERO:kai','HERO:veil','HERO:elia'];
function migrate(data){if(!obj(data)||data.bindings||!Array.isArray(data.skills))return data;const d=clone(data);d.bindings=Object.fromEntries(owners.map(k=>[k,[]]));for(const s of d.skills||[]){if(!obj(s))continue;if(s.ownership){const k=s.ownership.type+':'+(s.ownership.professionId||s.ownership.heroId);if(d.bindings[k])d.bindings[k].push(s.id);delete s.ownership;}if(s.attackKindMode==='EXISTING_EXPLICIT')s.attackKindMode='CASTER_ATTACK_KIND';}return d;}
function baseline(){return migrate({schemaVersion:1,purpose:'DRAFT_ONLY',skills:seed.skills.map(s=>({id:s.id,name:s.name,description:'',level:1,ownership:clone(s.ownership),attackKindMode:'CASTER_ATTACK_KIND',definition:clone(s.definition)})),states:seed.states.map(s=>({id:s.id,displayLabel:s.displayLabel,description:'',icon:'',definition:clone(s.definition)}))});}
function boundSkills(data,profession,hero){return [...new Set([...(data.bindings['PROFESSION:'+profession]||[]),...(data.bindings['HERO:'+hero]||[])])];}
function references(data){const out=[];const scan=(v,sourceType,sourceId,p)=>{if(Array.isArray(v)){v.forEach((x,i)=>scan(x,sourceType,sourceId,`${p}[${i}]`));return;}if(!obj(v))return;for(const [k,x] of Object.entries(v)){const q=p?`${p}.${k}`:k;if(['effectId','onHitApplyEffectId','statusId'].includes(k)&&typeof x==='string')out.push({sourceType,sourceId,effectId:x,path:q});else if(['effectsAll','effectsNone','effectIds'].includes(k)&&Array.isArray(x))x.forEach((id,i)=>{if(typeof id==='string')out.push({sourceType,sourceId,effectId:id,path:`${q}[${i}]`});});else if(k==='reverseMap'&&obj(x))for(const [a,b] of Object.entries(x)){out.push({sourceType,sourceId,effectId:a,path:q+'.source'});out.push({sourceType,sourceId,effectId:b,path:q+'.destination'});}else scan(x,sourceType,sourceId,q);}};for(const s of data.skills||[])if(obj(s))scan(s.definition,'skill',s.id,'');for(const s of data.states||[])if(obj(s))scan(s.definition,'state',s.id,'');for(const s of [...seed.reactionDefinitions,...seed.basicAttackDefinitions])scan(s,'baseline_dependency',s.id,'');return out;}
function validate(data){data=migrate(data);const errors=[],warnings=[];const e=(p,m)=>errors.push({path:p,message:m});const check=(b,p,m)=>{if(!b)e(p,m);};
 if(!obj(data)||Object.keys(data).some(k=>!['schemaVersion','purpose','skills','states','bindings'].includes(k))||data.schemaVersion!==1||data.purpose!=='DRAFT_ONLY'||!Array.isArray(data.skills)||!Array.isArray(data.states))return {ok:false,errors:[{path:'root',message:'必须为 DEV121 草稿格式'}],warnings,refs:[]};
 if(data.skills.length>256||data.states.length>256)return {ok:false,errors:[{path:'root',message:'每类最多256条草稿'}],warnings,refs:[]};
 const all=new Set(),states=new Set(),skills=new Set();
 const record=(s,p,set)=>{if(!obj(s)||!obj(s.definition)){e(p,'记录及定义必须为对象');return false;}check(validId(s.id)&&s.id===s.definition.id,p+'.id','ID无效或定义ID不一致');check(!all.has(s.id)&&!reserved.has(s.id),p+'.id','ID重复或被基础定义占用');all.add(s.id);set.add(s.id);return true;};
 function guard(v,p,depth=0){if(depth>32){e(p,'数据层级过深');return;}if(Array.isArray(v)){if(v.length>256)e(p,'数组过长');v.forEach((x,i)=>guard(x,`${p}[${i}]`,depth+1));return;}if(!obj(v))return;for(const [k,x] of Object.entries(v)){if(['__proto__','constructor','prototype','script','code','eval','formation','formationId','skillReplacement','formSwitch','effectDefinition','statusDefinition','inlineEffect'].includes(k)||x==='FOLLOWUP'||x==='followup'||x==='unit_effect'&&!p.endsWith('.definition'))e(p+'.'+k,'冻结、未开放或内嵌定义字段');guard(x,p+'.'+k,depth+1);}}
 guard(data,'root');
 if(errors.length)return {ok:false,errors,warnings,refs:[]};
 const keys=(v,allowed)=>obj(v)&&Object.keys(v).every(k=>allowed.includes(k));
 const tags=v=>Array.isArray(v)&&v.every(t=>str(t,64));
 
 data.skills.forEach((s,i)=>{const p=`skills[${i}]`;if(!record(s,p,skills))return;const d=s.definition,t=d.targeting;
 check(keys(s,['id','name','description','level','attackKindMode','definition'])&&rules.skill(d),p,'存在未开放的技能字段');
 check(tags(d.tags)&&Array.isArray(d.requiredCapabilities),p,'技能标签或能力格式无效');
 check(str(s.name)&&typeof s.description==='string'&&s.description.length<=4000,p,'名称或说明无效');check(s.level===1,p+'.level','当前仅支持等级1草稿');check(one(s.attackKindMode,['EXISTING_EXPLICIT','CASTER_ATTACK_KIND','physical','magic']),p+'.attackKindMode','攻击类型模式无效');

 check(d.kind==='skill'&&int(d.cooldownRounds,0,99),p+'.definition','技能类型或CD无效');
 check(obj(t)&&one(t.mode,['self','unit','tile'])&&one(t.team,['self','enemy','friendly','ally','any'])&&int(t.minRange,0,99)&&int(t.maxRange,t.minRange,99)&&(t.mode!=='self'||t.minRange===0&&t.maxRange===0&&t.team==='self'),p+'.targeting','射程或目标无效');
 check(Array.isArray(d.initialCosts)&&d.initialCosts.length<=1&&d.initialCosts.every(c=>obj(c)&&c.resourceId==='strength'&&int(c.amount,1,3)),p+'.initialCosts','仅支持1～3点力气或无消耗');
 check(Array.isArray(d.steps)&&d.steps.length<=32,p+'.steps','步骤格式或数量无效');const ids=new Set();for(const [j,x] of (Array.isArray(d.steps)?d.steps:[]).entries()){const q=`${p}.steps[${j}]`;if(!obj(x)){e(q,'步骤必须为对象');continue;}check(validId(x.id)&&!ids.has(x.id),q+'.id','步骤ID无效或重复');ids.add(x.id);check(rules.step(x)&&x.timing==='on_release'&&one(x.target,['self','selected','area','query']),q,'未注册的算子或字段');if(x.kind==='effect.apply')check(validId(x.effectId),q,'必须选择状态ID，不能内嵌状态定义');if(x.kind==='damage')check(obj(x.damage)&&obj(x.damage.scaling)&&int(x.damage.scaling.coefficientBp,0,1000000),q+'.damage','倍率须为0～1000000基点');if(x.kind==='heal')check(int(x.coefficientBp,0,1000000),q+'.coefficientBp','治疗倍率无效');if(x.combatPhase!==undefined)check(one(x.combatPhase,['BEFORE','PRIMARY','AFTER']),q+'.combatPhase','阶段无效');if(x.hitGate!==undefined)check(one(x.hitGate,['ALWAYS','LANDED','HP_LOST']),q+'.hitGate','命中条件无效');}
 if(!d.steps?.length&&!d.passive)warnings.push({path:p,message:'空技能草稿，DEV12-2编译前必须补充规则'});
 if(d.passive!==undefined)check(rules.passive(d.passive),p+'.passive','未开放的被动类型');
 if(d.passive?.upgradeReaction)check(['fromReactionId','toReactionId'].every(k=>seed.reactionDefinitions.some(r=>r.id===d.passive.upgradeReaction[k])),p+'.passive','反应升级引用无效');
 if(d.passive?.onHitApplyEffectId!==undefined)check(validId(d.passive.onHitApplyEffectId),p+'.passive','被动状态引用无效');
 if(d.passive?.upgradeReaction?.requiresEquippedSkillId!==undefined)check(validId(d.passive.upgradeReaction.requiresEquippedSkillId),p+'.passive','装备技能依赖无效');
 });
 data.states.forEach((s,i)=>{const p=`states[${i}]`;if(!record(s,p,states))return;const d=s.definition,a=d.stacking,t=d.duration;
 check(keys(s,['id','displayLabel','description','icon','definition'])&&rules.state(d),p,'存在未开放的状态字段');
 check(tags(d.tags)&&Array.isArray(d.triggers)&&d.triggers.length<=16,p,'状态标签无效或高级触发暂未开放');
 check(str(s.displayLabel)&&typeof s.description==='string'&&s.description.length<=4000&&typeof s.icon==='string'&&s.icon.length<=220&&(!s.icon||/^[a-zA-Z0-9_\-\u4e00-\u9fff./]+$/.test(s.icon)&&!s.icon.split('/').some(x=>!x||x==='..'||x==='.')),p,'名称、说明或图标路径无效');
 check(d.kind==='unit_effect'&&one(d.category,['buff','debuff','neutral']),p+'.category','状态类别无效');
 check(obj(d.dispel)&&typeof d.dispel.dispellable==='boolean'&&Array.isArray(d.dispel.tags)&&d.dispel.tags.every(v=>str(v,64)),p+'.dispel','驱散配置无效');
 check(obj(t)&&one(t.clock,['holder_action_end','holder_activation_end','round_end','permanent'])&&t.startPolicy==='next_eligible'&&(t.clock==='permanent'?t.value===null:int(t.value,1,99)),p+'.duration','期限无效');
 check(obj(a)&&one(a.mode,['unique_refresh','add_stacks','independent'])&&one(a.scope,['global','per_caster','per_source'])&&one(a.refresh,['reset','keep_longer','none'])&&int(a.maxStacks,1,99)&&(a.mode==='add_stacks'||a.maxStacks===1),p+'.stacking','叠层配置无效或暂未开放');
 check(Array.isArray(d.modifiers)&&d.modifiers.length<=32&&d.modifiers.every(m=>obj(m)&&typeof m.propertyId==='string'&&one(m.operation,['add_flat','add_percent_bp','override','forbid'])&&int(m.value,-999999,999999)),p+'.modifiers','本阶段仅开放五种固定属性修正');
 check(d.weaponAttackPenalty===undefined||int(d.weaponAttackPenalty,0,999999),p+'.weaponAttackPenalty','武器攻击惩罚无效');
 check(d.grantReactionIds===undefined||Array.isArray(d.grantReactionIds)&&d.grantReactionIds.every(id=>seed.reactionDefinitions.some(r=>r.id===id)),p+'.grantReactionIds','反应引用无效');
 });
 check(obj(data.bindings)&&Object.keys(data.bindings).length===owners.length&&owners.every(k=>Array.isArray(data.bindings[k])&&new Set(data.bindings[k]).size===data.bindings[k].length&&data.bindings[k].every(id=>skills.has(id))),'bindings','绑定列表无效或引用不存在的技能');
 for(const id of seedSkills)check(skills.has(id),'skills','不得删除已批准技能 '+id);for(const id of seedStates)check(states.has(id),'states','不得删除已批准状态 '+id);
 for(const s of data.skills){const id=s?.definition?.passive?.upgradeReaction?.requiresEquippedSkillId;if(id)check(skills.has(id),'skills.'+s.id,'装备依赖不存在 '+id);for(const st of s?.definition?.steps||[])if(st.kind==='action.manage'&&st.skillId)check(st.skillId==='$CURRENT'?s.definition.cooldownMutable===true:skills.has(st.skillId),'skills.'+s.id,'冷却技能不存在 '+st.skillId);}
 const refs=references(data);for(const r of refs)check(states.has(r.effectId),r.sourceId+'.'+r.path,'状态不存在 '+r.effectId);
 return {ok:errors.length===0,errors,warnings,refs};
}
function diff(a,b){a=migrate(a);b=migrate(b);const out=[];for(const k of owners)if(JSON.stringify(a.bindings[k])!==JSON.stringify(b.bindings[k]))out.push({kind:"bindings",id:k,change:"modified",fields:["skillIds"]});for(const key of ['skills','states']){const old=new Map(a[key].map(x=>[x.id,x])),now=new Map(b[key].map(x=>[x.id,x]));for(const id of new Set([...old.keys(),...now.keys()])){const x=old.get(id),y=now.get(id);if(!x||!y||JSON.stringify(x)!==JSON.stringify(y))out.push({kind:key,id,change:!x?'added':!y?'deleted':'modified',fields:x&&y?Object.keys({...x,...y}).filter(k=>JSON.stringify(x[k])!==JSON.stringify(y[k])):[]});}}return out;}
function createLibrary(api){const root=path.join(api.STATE,'skill-library'),file=path.join(root,'draft-history.json');
 function verifySource(){const source=path.join(api.ROOT,seed.source.path);if(hash(fs.readFileSync(source))!==seed.source.sha256)throw Error('DRAFT_SOURCE_CHANGED: 已批准源文件发生变化');}
 function read(){verifySource();if(!fs.existsSync(file))return {sourceFingerprint,revision:0,current:baseline(),history:[]};const s=JSON.parse(fs.readFileSync(file,'utf8'));if(s.sourceFingerprint!==sourceFingerprint)throw Error('DRAFT_SOURCE_CHANGED: 草稿基线变化');if(!int(s.revision,0,Number.MAX_SAFE_INTEGER)||!Array.isArray(s.history)||!validate(s.current).ok)throw Error('DRAFT_CORRUPT');s.current=migrate(s.current);return s;}
 function response(s){return {source:seed.source,sourceFingerprint,revision:s.revision,data:s.current,history:s.history.map(h=>({revision:h.revision,at:h.at})),diff:diff(baseline(),s.current),validation:validate(s.current),protected:{skills:[...seedSkills],states:[...seedStates]},publishEnabled:false};}
 function commit(s,data){data=migrate(data);if(JSON.stringify(data??null).length>1024*1024)return {status:413,body:{error:'DRAFT_TOO_LARGE'}};const validation=validate(data);if(!validation.ok)return {status:422,body:{validation}};const next={sourceFingerprint,revision:s.revision+1,current:clone(data),history:[{revision:s.revision,at:new Date().toISOString(),data:s.current},...s.history].slice(0,20)};fs.mkdirSync(root,{recursive:true});const tmp=file+'.'+crypto.randomBytes(8).toString('hex');try{fs.writeFileSync(tmp,JSON.stringify(next,null,2)+'\n',{flag:'wx'});fs.renameSync(tmp,file);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}return {status:200,body:response(next)};}
 function mutate(action,body){const s=read();if(body?.sourceFingerprint!==sourceFingerprint||body?.expectedRevision!==s.revision)return {status:409,body:{error:'DRAFT_CONFLICT_RELOAD',revision:s.revision}};if(action==='save')return commit(s,body.data);if(action==='restore'){const old=body.revision===0?{data:baseline()}:s.history.find(h=>h.revision===body.revision);return old?commit(s,old.data):{status:404,body:{error:'DRAFT_REVISION_NOT_FOUND'}};}return {status:404,body:{error:'API_NOT_FOUND'}};}
 return {get:()=>response(read()),mutate,validate};}
module.exports={createLibrary,baseline,validate,references,diff,migrate,boundSkills};
