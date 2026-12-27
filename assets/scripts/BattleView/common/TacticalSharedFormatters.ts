import type { GridTileV11 } from '../../Battle/Engine/V11/GridPathfinder';

/** Pure, shared map and skill captions. */
export const equal = (a: GridTileV11, b: GridTileV11): boolean => a.x === b.x && a.y === b.y;
export const title = (id: string): string => ({
    'rh.lorn.guard':'护卫','rh.lorn.bash':'猛击','rh.lorn.road_sunder':'断路重斩','rh.lorn.guard_oath':'守路誓言',
    'rh.kai.shot':'射击','rh.kai.barrage':'连珠射击','rh.kai.block_arrow':'截路箭','rh.kai.raven_pierce':'暮鸦穿心',
    'rh.veil.energy_blast':'能量冲击','rh.veil.rust_weapon':'锈武','rh.veil.ember_fan':'余烬扇流','rh.veil.ash_melt':'灰烬熔解',
    'rh.elia.heal':'治疗','rh.elia.dispel':'驱散','rh.elia.travel_prayer':'行旅祝祷','rh.elia.candle_reflection':'圣烛照影',
    'rh.basic.lorn':'普攻','rh.basic.kai':'普攻','rh.basic.veil':'普攻','rh.basic.elia':'普攻',
    'story.bandit.slash':'山贼斩击','story.s33.arrow':'箭击', slash: '普攻·斩击', staff_strike: '普攻·杖击',
    triple: '三连斩', holy_charge: '圣光蓄力', ward: '圣光护盾', firebolt: '火球术',
    channel_fire: '烈焰引导', heal: '治疗', cleanse: '净化', fire_form: '元素转化',
    poison_strike: '毒刃', bone_blast: '白骨冲击', rally: '号令再起', frost_field: '霜冻冲击' } as Record<string, string>)[id] || id;


import type { BattleContentPackV11, SkillDefinitionV11, UnitRuntimeV11 } from '../../Battle/Engine/V11/Contracts';
import type { TacticalPlaytestControllerV11 } from '../../Battle/Engine/V11/TacticalPlaytestController';
export const isDev111 = (pack: BattleContentPackV11): boolean => pack.ravenholdtProfile?.id === 'ravenholdt-v35-dev9';
export function skillOwnership(pack: BattleContentPackV11, id: string): string {
    if (pack.units.some(u=>u.basicAttackSkillId===id)) return '普攻';
    if (Object.values(pack.professionSkillGrants??{}).some(ids=>ids.includes(id))) return '职业';
    return /^rh\.(lorn|kai|veil|elia)\./.test(id) ? '固有' : '技能';
}
export function skillCaption(pack: BattleContentPackV11, skill: SkillDefinitionV11): string {
    return title(skill.id) + (isDev111(pack) ? '·'+skillOwnership(pack,skill.id)+(skill.passive?'·被动':'') : '');
}
export function effectName(id:string):string {return ({'rh.effect.lorn.guard':'护卫','rh.effect.move_reduced':'移动力降低','rh.effect.veil.rusted':'锈武','rh.effect.elia.prayer_atk':'攻击提升'} as Record<string,string>)[id]??id;}
export function statusLine(pack: BattleContentPackV11, e: UnitRuntimeV11['effects'][number]):string {
    const d=pack.effects.find(x=>x.id===e.effectId);
    const protection=d?.countedProtection?.kind==='evasion'?'闪避':d?.countedProtection?.kind==='hit_shield'?'次数盾':d?.damageImmunity?'免疫':'次数';
    const clock=({'holder_action_end':'行动','holder_activation_end':'激活','round_end':'整轮','permanent':'永久'} as Record<string,string>)[d?.duration.clock??'']??'';
    return effectName(e.effectId)+' ×'+e.stacks+' · '+(e.remainingDuration===null?'永久':e.remainingDuration+clock)+(e.charges!==undefined?' · '+protection+' '+e.charges+'次':'');
}
export function skillBlockReason(host:TacticalPlaytestControllerV11,id:string,skill:SkillDefinitionV11):string {
    const b=host.battle;if(!b||!host.canControl(id))return '不可行动';
    if(skill.passive||!host.getSkills(id).some(x=>x.id===skill.id))return '未装备';
    const a=b.getSkillAvailability(id,skill.id);const cd=Math.max(0,a.readyRound-b.getRound());
    if(cd)return '冷'+cd;
    if((a.maxUses!==null&&a.used>=a.maxUses)||(a.charges!==null&&a.charges<=0))return '次数不足';
    if(!b.checkPermission(id,skill.requiredCapabilities).allowed)return '受限';
    if(b.getActiveCast(id)||host.getRemainingActions(id)<=0)return '无行动';
    const costs=skill.timeline.mode==='channel'&&skill.timeline.firstPulseOnStart?[...skill.initialCosts,...skill.upkeepCosts]:skill.initialCosts;
    if(!b.canPayCosts(id,costs))return '资源不足';
    return '';
}
export function skillEffectCaption(skill:SkillDefinitionV11):string {
    if(skill.passive){const p=skill.passive;return p.onHealCleanse?'治疗后驱散'+p.onHealCleanse.maxCount+'个减益':p.onHitApplyEffectId?'命中：'+effectName(p.onHitApplyEffectId):p.upgradeReaction?'强化护卫（需装备护卫）':'被动';}
    return skill.steps.map(s=>s.kind==='damage'?(s.damage.scaling.coefficientBp/100)+'%'+(s.damage.attackKind==='magic'?'魔法':'物理'):
        s.kind==='heal'?(s.coefficientBp/100)+'%治疗':s.kind==='effect.apply'?effectName(s.effectId):s.kind).join(' + ');
}
