/** M2-2 real authority tests: roster slots, guard/counter, cross AOE, heal/cleanse, passive rust. */
import { AuthoritativeBattleV11, ActionSchedulerV11, parseBattleContentPackV11,
    compareClockwiseGuardRH, DeploymentSessionV11 } from '../assets/scripts/Battle/Engine/V11';
declare function require(name:string):any;
const fs=require('fs');
const source:any=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m22-development-battle.json','utf8'));
const statuses:any=JSON.parse(fs.readFileSync('assets/resources/ravenholdt/m22-skill-approval-status.json','utf8'));
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
let checked=0;
const ok=(test:unknown,label:string)=>{if(!test)throw Error('M22_FAIL '+label);checked++;};
const eq=(a:unknown,b:unknown,label:string)=>ok(JSON.stringify(a)===JSON.stringify(b),label+' actual='+JSON.stringify(a)+' wanted='+JSON.stringify(b));
const fail=(work:()=>unknown,label:string)=>{let rejected=false;try{work();}catch{rejected=true;}ok(rejected,label);};
const parsed=parseBattleContentPackV11(source);
ok(!!parsed.ravenholdtProfile,'M22 fixture formal RH only');
eq(source.skills.filter((s:any)=>/^rh\.(lorn|kai|veil|elia)\./.test(s.id)).length,16,'sixteen skills included');
eq(Object.values(statuses.skills).flat().length,16,'all sixteen source approval statuses preserved');
eq(source.units.find((u:any)=>u.id==='rh.kai').professionId,'ranger','Kai is still a ranger');
eq(source.units.find((u:any)=>u.id==='rh.kai').equippedSkillIds,['rh.kai.barrage','rh.kai.raven_pierce'],'two-slot Kai loadout');
// Negative validation: explicit loadout is authoritative and cannot overfill, forge or occupy the basic attack slot.
for(const mutation of [
 (p:any)=>{p.units.find((u:any)=>u.id==='rh.lorn').equippedSkillIds.push('rh.lorn.road_sunder');},
 (p:any)=>{p.units.find((u:any)=>u.id==='rh.lorn').equippedSkillIds=['rh.basic.lorn'];},
 (p:any)=>{p.units.find((u:any)=>u.id==='rh.lorn').equippedSkillIds=['rh.elia.heal'];},
 (p:any)=>{p.units.find((u:any)=>u.id==='rh.lorn').skillSlotCapacity=4;},
 ]){const p=clone(source);mutation(p);fail(()=>parseBattleContentPackV11(p),'illegal slot allocation rejected');}
{
 const p=clone(source);p.units.find((u:any)=>u.id==='rh.kai').equippedSkillIds=['rh.kai.shot','rh.kai.barrage'];
 const b=new AuthoritativeBattleV11(p,p.scenarios[0].id);
 ok(b.getUnits().every(u=>u.resources.strength===undefined),'no strength meter when spender is not equipped');
}
// M2-1 near-ring scan remains authoritative (square ring then clockwise).
{
 const center={x:3,y:3};const options=[
  {id:'inner-east',x:4,y:3},{id:'outer-north',x:3,y:1},{id:'inner-northwest',x:2,y:2},
  {id:'inner-north',x:3,y:2}];
 const order=options.sort((a,b)=>compareClockwiseGuardRH(a,b,center)).map(v=>v.id);
 eq(order,['inner-north','inner-east','inner-northwest','outer-north'],'near ring always before outer ring, north clockwise');
}
function battle(placement:{template:string;id:string;team:string;x:number;y:number;hp?:number}[],
 configure?:(p:any)=>void):{p:any;b:AuthoritativeBattleV11;s:ActionSchedulerV11}{
 const p:any=clone(source);const scene=p.scenarios[0];
 scene.width=10;scene.height=10;scene.blocked=[];scene.interactables=[];delete scene.deployment;
 scene.terrainEffects=[];scene.equipment=[];
 scene.units=placement.map(({template,id,team,x,y,hp})=>({instanceId:id,templateId:template,teamId:team,
    position:{x,y},...(hp!==undefined?{hp}:{})}));
 if(new Set(scene.units.map((u:any)=>u.teamId)).size===1)scene.units.push({instanceId:'test.far.enemy',templateId:'marauder',teamId:'red',position:{x:9,y:9}});
 if(configure)configure(p);
 for(const unit of p.units)unit.stats.matk=unit.stats.atk;
 parseBattleContentPackV11(p);
 const b=new AuthoritativeBattleV11(p,scene.id);
 return {p,b,s:new ActionSchedulerV11(b)};
}
function cast(s:ActionSchedulerV11,unit:string,skill:string,target?:any,action?:string){
 const aid=action||'cast:'+unit+':'+skill;
 s.beginActivation(unit,'begin:'+aid);
 const receipt=s.perform({kind:'cast',actionId:aid,unitId:unit,skillId:skill,...(target?{target}:{})});
 if(receipt.result.status!=='rejected')s.finishActivation(unit,'end:'+aid);
 return receipt;
}
const effectSource={kind:'skill' as const,contentId:'test.source',casterUnitId:'elia'};
// Guards are granted only by a live (non-dispellable) effect and require direct single-target step.
{
 const {b,s}=battle([
  {template:'rh.lorn',id:'north',team:'blue',x:3,y:2},
  {template:'rh.lorn',id:'east',team:'blue',x:4,y:3},
  {template:'rh.elia',id:'protected',team:'blue',x:3,y:3},
  {template:'rh.kai',id:'attacker',team:'red',x:3,y:6},
 ]);
 eq(cast(s,'north','rh.lorn.guard').result.status,'completed','north guard stance activated');
 eq(cast(s,'east','rh.lorn.guard').result.status,'completed','east guard stance activated');
 const a=cast(s,'attacker','rh.basic.kai',{kind:'unit',unitId:'protected'},'first-hit');
 const redirect=a.transaction!.emittedEvents.filter(e=>e.type==='reaction.intercepted');
 eq(redirect.length,1,'one and only one interceptor');
 eq((redirect[0] as any).payload.guardUnitId,'north','first eligible north guard redirects same-ring tie');
 eq(b.getUnit('protected').hp,b.getStats('protected').maxHp,'protected unit has no HP loss');
}
// Guard Oath changes MAX usage on same guard effect grant, not by granting a second independent reaction.
{
 const {b,s}=battle([{template:'rh.lorn',id:'guard',team:'blue',x:2,y:2},
  {template:'rh.elia',id:'friend',team:'blue',x:2,y:3},
  {template:'rh.kai',id:'enemy',team:'red',x:2,y:6}],p=>{
    const l=p.units.find((u:any)=>u.id==='rh.lorn');l.equippedSkillIds=['rh.lorn.guard','rh.lorn.guard_oath'];
  });
 cast(s,'guard','rh.lorn.guard');
 const grant=b.getReactionGrants('guard').find(g=>g.reactionId==='rh.react.lorn.guard3');
 ok(!!grant,'guard oath upgrades same grant to max3');
 eq(b.getReactionGrants('guard').filter(g=>g.reactionId.startsWith('rh.react.lorn.guard')).length,1,
  'no double stacked guard usage');
 const result=cast(s,'enemy','rh.basic.kai',{kind:'unit',unitId:'friend'});
 ok(result.transaction!.emittedEvents.some(e=>e.type==='reaction.intercepted'),'oath upgraded guard still intercepts');
}
// Counterattack range references original attacker, not the damaged holder. Each unit counters once per round.
{
 const {b,s}=battle([{template:'rh.lorn',id:'defender',team:'blue',x:2,y:2},
  {template:'marauder',id:'enemy',team:'red',x:3,y:2}],p=>{
    const l=p.units.find((u:any)=>u.id==='rh.lorn');l.stats.maxHp=100;
    const e=p.units.find((u:any)=>u.id==='marauder');e.stats.atk=4;e.stats.maxHp=100;
  });
 const before=b.getUnit('enemy').hp;
 const result=cast(s,'enemy','slash',{kind:'unit',unitId:'defender'});
 ok(result.transaction!.emittedEvents.some(e=>e.type==='reaction.executed'), 'adjacent attacker receives counterattack');
 ok(b.getUnit('enemy').hp<before,'counter deals real HP damage');
}
{
 const {b,s}=battle([{template:'rh.lorn',id:'defender',team:'blue',x:2,y:2},
  {template:'rh.kai',id:'enemy',team:'red',x:2,y:5}],p=>{
    p.units.find((u:any)=>u.id==='rh.lorn').stats.maxHp=100;
  });
 const r=cast(s,'enemy','rh.basic.kai',{kind:'unit',unitId:'defender'});
 eq(r.transaction!.emittedEvents.filter(e=>e.type==='reaction.executed').length,0,
  'out-of-range melee counter does not fire at ranged attacker');
}
// Group healing treats every friendly unit in the cross, cleanses up to two per target if passive equipped.
{
 const {b,s}=battle([
  {template:'rh.elia',id:'elia',team:'blue',x:2,y:2},
  {template:'rh.lorn',id:'lorn',team:'blue',x:2,y:1,hp:5},
  {template:'rh.veil',id:'veil',team:'blue',x:3,y:2,hp:5},
  {template:'rh.kai',id:'enemy',team:'red',x:5,y:5}],p=>{
    p.units.find((u:any)=>u.id==='rh.elia').equippedSkillIds=['rh.elia.dispel','rh.elia.travel_prayer'];
  });
 b.execute('apply-two-debuffs',core=>{
  for(const id of ['elia','lorn','veil']){
   core.applyEffect({targetUnitId:id,effectId:'poison_effect',source:effectSource});
   core.applyEffect({targetUnitId:id,effectId:'rh.effect.move_reduced',source:effectSource});
  }
 });
 const receipt=cast(s,'elia','rh.elia.travel_prayer',{kind:'tile',x:2,y:2});
 eq(receipt.result.status,'completed','cross area cast succeeds');
 for(const id of ['elia','lorn','veil']){
  eq(b.getUnit(id).effects.filter(x=>['poison_effect','rh.effect.move_reduced'].includes(x.effectId)).length,0,
    'per-target 2 debuffs removed including full HP: '+id);
  ok(b.getUnit(id).effects.some(x=>x.effectId==='rh.effect.elia.prayer_atk'), 'each friendly receives atk buff '+id);
 }
 ok(b.getUnit('lorn').hp>5 && b.getUnit('veil').hp>5,'injured allies are healed independently');
 eq(b.getUnit('enemy').effects.length,0,'AOE heal never targets enemies');
 const snap=b.snapshot();eq(AuthoritativeBattleV11.restore(b.pack,snap).snapshot(),snap,
  'M22 full state snapshot restores identically');
}
// No cleanse without passive, even if the unit knows the ability but left it unequipped.
{
 const {b,s}=battle([{template:'rh.elia',id:'elia',team:'blue',x:2,y:2},
  {template:'rh.lorn',id:'ally',team:'blue',x:2,y:1}],p=>{
    p.units.find((u:any)=>u.id==='rh.elia').equippedSkillIds=['rh.elia.heal','rh.elia.travel_prayer'];
  });
 b.execute('debuff',core=>core.applyEffect({targetUnitId:'ally',effectId:'rh.effect.move_reduced',source:effectSource}));
 cast(s,'elia','rh.elia.travel_prayer',{kind:'tile',x:2,y:2});
 ok(b.getUnit('ally').effects.some(x=>x.effectId==='rh.effect.move_reduced'),'un-equipped cleanse passive has no effect');
}
// AOE bypasses single target guard: no interception even when guarded target takes an AOE hit.
{
 const {b,s}=battle([{template:'rh.veil',id:'caster',team:'blue',x:0,y:2},
  {template:'rh.lorn',id:'guard',team:'red',x:2,y:1},
  {template:'marauder',id:'target',team:'red',x:2,y:2}],p=>{
   p.units.find((u:any)=>u.id==='rh.veil').stats.atk=50;
   p.units.find((u:any)=>u.id==='marauder').stats.maxHp=100;
   p.units.find((u:any)=>u.id==='rh.lorn').stats.maxHp=100;
  });
 cast(s,'guard','rh.lorn.guard');
 const receipt=cast(s,'caster','rh.veil.ember_fan',{kind:'tile',x:2,y:2});
 eq(receipt.result.status,'completed','cross-area fire skill completes');
 eq(receipt.transaction!.emittedEvents.filter(e=>e.type==='reaction.intercepted').length,0,
  'area attack does not allow single-target interception');
 eq(receipt.transaction!.emittedEvents.filter(e=>e.type==='damage.applied' && e.payload.origin==='active').length,2,
  'each enemy in cross has independent damage event');
}
// Rust Weapon only reduces the modeled weapon contribution (and refreshes, never stacks).
{
 const {b,s}=battle([{template:'rh.veil',id:'caster',team:'blue',x:2,y:2},
  {template:'marauder',id:'target',team:'red',x:3,y:2}],p=>{
   p.units.find((u:any)=>u.id==='rh.veil').equippedSkillIds=['rh.veil.energy_blast','rh.veil.rust_weapon'];
   const enemy=p.units.find((u:any)=>u.id==='marauder');enemy.stats.maxHp=100;enemy.stats.atk=20;
   enemy.weaponAttackBonus=3;
  });
 eq(b.getStats('target').atk,20,'target initially has 20 including 3 equipment points');
 const receipt=cast(s,'caster','rh.veil.energy_blast',{kind:'unit',unitId:'target'});
 eq(receipt.result.status,'completed',"rust caster active hit succeeds");
 eq(b.getStats('target').atk,17,'rust reduces equipment attack by at most 3, never base');
 eq(b.getUnit('target').effects.filter(x=>x.effectId==='rh.effect.veil.rusted').length,1,'rust nonstacking');
}
// Basic attacks are always castable without taking an active slot, passive itself cannot be cast.
{
 const {b,s}=battle([{template:'rh.elia',id:'elia',team:'blue',x:2,y:2},
  {template:'rh.lorn',id:'ally',team:'blue',x:2,y:1},
  {template:'marauder',id:'enemy',team:'red',x:3,y:2}],p=>{
   p.units.find((u:any)=>u.id==='rh.elia').equippedSkillIds=['rh.elia.dispel','rh.elia.travel_prayer'];
  });
 s.beginActivation('elia','slot-begin');
 eq(s.perform({kind:'cast',actionId:'passive-illegal',unitId:'elia',skillId:'rh.elia.dispel'}).result.reasonCode,
   'passive_cannot_cast','passive skills cannot be directly cast');
 eq(s.perform({kind:'cast',actionId:'un-equipped-illegal',unitId:'elia',skillId:'rh.elia.heal',
  target:{kind:'unit',unitId:'ally'}}).result.reasonCode,'skill_not_equipped',
   'owned but unequipped active skill cannot be cast');
 const legal=s.perform({kind:'cast',actionId:'free-basic',unitId:'elia',skillId:'rh.basic.elia',
  target:{kind:'unit',unitId:'enemy'}});
 eq(legal.result.status,'completed','elemental basic attack castable without a slot');
}

// Authoritative deployment: basic attacks never consume skills slots; passives do.
{
 const d=new DeploymentSessionV11(source,source.scenarios[0].id,'blue');
 const original=d.get('rh.lorn.1');
 eq(original.skills,['rh.lorn.guard','rh.lorn.bash'],'deployment loads two equipped active skills');
 ok(d.getAvailableSkills('rh.lorn.1').some(x=>x.id==='rh.lorn.guard_oath'), 'passive can be equipped in deployment');
 ok(!d.getAvailableSkills('rh.lorn.1').some(x=>x.id==='rh.basic.lorn'), 'basic attack is excluded from skill slot options');
 d.equip('rh.lorn.1','rh.lorn.guard_oath',1);
 eq(d.get('rh.lorn.1').skills,['rh.lorn.guard','rh.lorn.guard_oath'],'equip replaces selected slot');
 fail(()=>d.equip('rh.lorn.1','rh.basic.lorn',1),'basic attack cannot be assigned to slot');
 const saved=d.save();
 const restored=new DeploymentSessionV11(source,source.scenarios[0].id,'blue',saved);
 eq(restored.save(),saved,'deployment skill loadout restored');
 const battlePack=restored.buildBattlePack();
 const row=battlePack.scenarios.find(x=>x.id===source.scenarios[0].id)!.units.find(u=>u.instanceId==='rh.lorn.1')!;
 eq(row.equippedSkillIds,['rh.lorn.guard','rh.lorn.guard_oath'],'instance loadout committed to authority pack');
 const template=battlePack.units.find(x=>x.id===row.templateId)!;
 ok(template.skillIds.includes('rh.basic.lorn') && template.skillIds.includes('rh.lorn.bash'),
   'basic and unequipped skills remain available in unlocked catalog');
 const actual=new AuthoritativeBattleV11(battlePack,source.scenarios[0].id);
 ok(actual.equippedPassives('rh.lorn.1').some(s=>s.upgradeReaction?.toReactionId==='rh.react.lorn.guard3'), 'equipped passive survives deployment to battle');
 const snapshot=actual.snapshot();
 const tampered:any=clone(snapshot);tampered.units.find((u:any)=>u.unitId==='rh.lorn.1').equippedSkillIds=['rh.lorn.guard','rh.lorn.bash'];
 fail(()=>AuthoritativeBattleV11.restore(battlePack,tampered),'client cannot forge equipped skills in snapshot');
}
// The third slot only becomes usable when progression marks capacity=3.
{
 const p:any=clone(source);
 p.scenarios[0].deployment.skillSlots=3;
 for(const u of p.units)if(u.id.startsWith('rh.'))u.skillSlotCapacity=3;
 const deployment=new DeploymentSessionV11(p,p.scenarios[0].id,'blue');
 eq(deployment.get('rh.lorn.1').skills,['rh.lorn.guard','rh.lorn.bash',null],
  'three-slot progression exposes one empty slot without auto-equipping a skill');
 deployment.equip('rh.lorn.1','rh.lorn.guard_oath',2);
 const published=deployment.buildBattlePack();
 const loadout=published.scenarios[0].units.find(u=>u.instanceId==='rh.lorn.1')!;
 eq(loadout.equippedSkillIds,['rh.lorn.guard','rh.lorn.bash','rh.lorn.guard_oath'],
  'progression third slot writes authoritative loadout');
 const inst=new AuthoritativeBattleV11(published,p.scenarios[0].id);
 eq(inst.equippedPassives('rh.lorn.1').length,1,
  'third-slot passive is effective in live authority');
 const invalid=clone(p);
 invalid.units.find((u:any)=>u.id==='rh.lorn').skillSlotCapacity=2;
 const locked=new DeploymentSessionV11(invalid,invalid.scenarios[0].id,'blue');
 fail(()=>locked.equip('rh.lorn.1','rh.lorn.guard_oath',2),
  'locked third slot cannot receive skill when character cap is 2');
}
// Instance overrides on identical templates are independently authoritative.
{
 const {b}=battle([{template:'rh.lorn',id:'guard-first',team:'blue',x:2,y:2},
   {template:'rh.lorn',id:'guard-second',team:'blue',x:2,y:3},
   {template:'marauder',id:'enemy',team:'red',x:6,y:6}],p=>{
    p.scenarios[0].units.find((u:any)=>u.instanceId==='guard-first').equippedSkillIds=['rh.lorn.guard','rh.lorn.guard_oath'];
    p.scenarios[0].units.find((u:any)=>u.instanceId==='guard-second').equippedSkillIds=['rh.lorn.guard','rh.lorn.bash'];
   });
 eq(b.equippedPassives('guard-first').map(s=>s.upgradeReaction?.toReactionId),['rh.react.lorn.guard3'],'instance 1 obtains oath passive');
 eq(b.equippedPassives('guard-second').length,0,'instance 2 has independent no-passive loadout');
}
// Source says rust needs a damaging *skill*; normal attack is never a damage-skill trigger.
{
 const {b,s}=battle([{template:'rh.veil',id:'caster',team:'blue',x:2,y:2},
  {template:'marauder',id:'target',team:'red',x:3,y:2}],p=>{
  p.units.find((u:any)=>u.id==='rh.veil').equippedSkillIds=['rh.veil.energy_blast','rh.veil.rust_weapon'];
  p.units.find((u:any)=>u.id==='marauder').stats.maxHp=100;
  p.units.find((u:any)=>u.id==='marauder').weaponAttackBonus=8;
 });
 const x=cast(s,'caster','rh.basic.veil',{kind:'unit',unitId:'target'},'basic-no-rust');
 eq(x.result.status,'completed','elemental basic still succeeds with rust passive equipped');
 ok(!b.getUnit('target').effects.some(x=>x.effectId==='rh.effect.veil.rusted'),
   'passive rust does not trigger from basic attack');
}

// Smoke-run every active hero skill except the strength spender, which requires
// a separate accumulation/consumption sequence tested in M2-1.
for(const [hero,skill,targetKind] of [
 ['lorn','rh.lorn.guard','self'],['lorn','rh.lorn.bash','enemy'],
 ['lorn','rh.lorn.road_sunder','enemy'],['kai','rh.kai.shot','enemy'],
 ['kai','rh.kai.barrage','enemy'],['kai','rh.kai.block_arrow','enemy'],
 ['veil','rh.veil.energy_blast','enemy'],['veil','rh.veil.ember_fan','enemy-area'],
 ['veil','rh.veil.ash_melt','enemy'],['elia','rh.elia.heal','ally'],
 ['elia','rh.elia.travel_prayer','ally-area'],['elia','rh.elia.candle_reflection','enemy']
] as const){
 const {s}=battle([{template:'rh.'+hero,id:'caster',team:'blue',x:2,y:2},
  {template:'rh.lorn',id:'ally',team:'blue',x:2,y:3,hp:5},
  {template:'marauder',id:'enemy',team:'red',x:3,y:2}],p=>{
   p.units.find((u:any)=>u.id==='rh.'+hero).equippedSkillIds=[skill];
   p.units.find((u:any)=>u.id==='marauder').stats.maxHp=1000;
 });
 const t=targetKind==='self'?undefined:targetKind==='ally'?{kind:'unit',unitId:'ally'}:
  targetKind==='ally-area'?{kind:'tile',x:2,y:2}:
  targetKind==='enemy-area'?{kind:'tile',x:3,y:2}:{kind:'unit',unitId:'enemy'};
 const result=cast(s,'caster',skill,t,'catalog:'+skill);
 eq(result.result.status,'completed','active catalog skill executes: '+skill);
}
console.log('RAVENHOLDT_M22_OK '+checked);
