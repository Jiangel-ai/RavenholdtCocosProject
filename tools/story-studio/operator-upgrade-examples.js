'use strict';
// Draft-only, deliberately opt-in. Does not touch approved assets or existing drafts.
const {baseline}=require('./skill-library');
function makeExamples(){
 const d=baseline(),copy=structuredClone,model=d.skills.find(x=>x.id==='rh.lorn.bash').definition;
 const targeting={mode:'tile',team:'any',minRange:1,maxRange:2,lock:'lock_tile'};
 const st=(id,kind,extra={})=>({id,kind,timing:'on_release',target:'self',...extra});
 const cond=(stepId,test)=>[{kind:'step.result',stepId,test}];
 const hit=(id,bp,extra={})=>{const damage=copy(model.steps.find(s=>s.kind==='damage').damage);damage.scaling.coefficientBp=bp;damage.attackElement=null;damage.attackElementMode='CASTER_EFFECTIVE';return st(id,'damage',{target:'selected',damage,...extra});};
 const q=(group)=>({group:'q:sample.'+group,scope:'ROUND',maxUses:1});
 function skill(n,name,description,steps,passive,target=targeting){const id='rh.draft.operator.skill'+n,definition={...copy(model),id,targeting:copy(target),steps,initialCosts:[],upkeepCosts:[],cooldownRounds:passive?0:2};delete definition.area;delete definition.attackPlan;delete definition.cooldownMutable;delete definition.maxUsesPerBattle;delete definition.charges;if(passive){delete definition.combatRelation;definition.passive=passive;definition.targeting={mode:'self',team:'self',minRange:0,maxRange:0,lock:'lock_unit'};definition.requiredCapabilities=[];}else{delete definition.passive;definition.combatRelation='NON_DUEL';}const row={id,name,description,level:1,attackKindMode:'CASTER_ATTACK_KIND',definition};d.skills.push(row);d.bindings['PROFESSION:warrior'].push(id);return definition;}
 const stun='rh.draft.operator.stun';d.states.push({id:stun,displayLabel:'眩晕（算子验收）',description:'撞击受阻的回合制控制。',icon:'',definition:{kind:'unit_effect',id:stun,category:'debuff',tags:['debuff','control','control.stun'],dispel:{dispellable:true,tags:['debuff']},cleansePriority:100,stacking:{mode:'unique_refresh',scope:'global',maxStacks:1,refresh:'reset'},duration:{clock:'round_end',value:2,startPolicy:'next_eligible'},modifiers:[],triggers:[],control:{kind:'stun',resistancePropertyId:'control.resist.stun',restrictions:[{kind:'action.restrict',deny:['move.voluntary','attack.weapon','attack.unarmed','skill.spell','skill.martial','item.use','action.wait'],reasonCode:'stunned'}]}}});
 skill(1,'突刺','四方向，3格，首目标100%伤害，击退2格，受阻眩晕2回合。',[st('path','target.path',{distance:3,directions:'CARDINAL_4',collect:'FIRST'}),st('dash','movement.path',{pathRef:'path',terrainEntry:'trigger'}),hit('hit',10000,{targetRef:'path'}),st('push','movement.displace',{target:'selected',targetRef:'path',operation:'PUSH',directionPolicy:'axis_only',distance:2,terrainEntry:'trigger'}),st('stun','effect.apply',{target:'selected',targetRef:'path',effectId:stun,durationOverride:2,conditions:cond('push','collision')})]);
 skill(2,'穿刺','八方向，3格，路径敌方110%伤害，停在最远目标另一侧。',[st('path','target.path',{distance:3,directions:'OCTAGONAL_8',collect:'ALL'}),hit('hit',11000,{targetRef:'path'}),st('move','movement.path',{pathRef:'path',terrainEntry:'trigger'})]);
 skill(3,'自身位移强化','自身技能位移距离+1。',[],{modifiers:[{parameter:'selfDisplacement',value:1}]});
 skill(4,'有害状态强化','对敌施加整轮减益持续+1。',[],{modifiers:[{parameter:'enemyDebuffRounds',value:1}]});
 skill(5,'敌方位移强化','对敌推拉距离+1。',[],{modifiers:[{parameter:'enemyDisplacement',value:1}]});
 skill(6,'跳跃攻击','移动力范围内跳至空地，周围八格30%伤害，击杀一次减CD1，额外普攻前禁止移动。',[st('jump','movement.displace',{operation:'TELEPORT',terrainEntry:'trigger'}),hit('hit',3000,{target:'query',targetQuery:{anchor:'CASTER',team:'enemy',range:{min:1,max:1},distanceMetric:'CHEBYSHEV',sort:[],limit:null},conditions:cond('jump','completed')}),st('cd','action.manage',{operation:'REDUCE_COOLDOWN',skillId:'$CURRENT',rounds:1,quota:q('cd'),conditions:cond('hit','killed')}),st('attack','action.manage',{operation:'EXTRA_ATTACK',quota:q('attack'),conditions:cond('jump','completed')})],undefined,{...targeting,maxRange:4,maxRangeSource:'moveRange'}).cooldownMutable=true;
 skill(7,'移动力强化','移动力+2。',[],{statModifiers:[{propertyId:'stat.moveRange',operation:'add_flat',value:2}]});
 return d;
}
module.exports={makeExamples};
if(require.main===module)process.stdout.write(JSON.stringify(makeExamples(),null,2)+'\n');
