/** Pure detail view-model formatting. No UI Node, input session or state writes. */
import type { TacticalPlaytestControllerV11 } from '../../Battle/Engine/V11/TacticalPlaytestController';
import { title, isDev111, statusLine, skillCaption, skillEffectCaption } from '../common/TacticalSharedFormatters';

export function formatUnitDetailLinesV11(
host: TacticalPlaytestControllerV11, id: string, deployment: boolean
): readonly string[] {
    const hero = host.deployment.list().find(h => h.instanceId === id);
    const unit = host.getUnit(id);
    const scenarioUnit = host.deployment.scenario.units.find(u => u.instanceId === id);
    const templateId = hero?.templateId || unit?.templateId.split('__loadout__')[0] || scenarioUnit?.templateId;
    const template = host.basePack.units.find(t => t.id === templateId);
    if (!template) return [];
    const stats = unit && host.battle ? host.battle.getStats(id) : template.stats;
    const resist = stats.resistances;
    const shield = unit?.shields.reduce((n, s) => n + s.amount, 0) || 0;
    const element = unit && host.battle ? host.battle.getElement(id) : template.baseElement;
    const skills = deployment && hero ? hero.skills.filter(Boolean) as string[] :
        deployment ? [...template.skillIds] : [...host.getSkills(id).map(s => s.id), ...(isDev111(host.basePack)?(unit?.equippedSkillIds??template.equippedSkillIds??[]).filter(s=>host.basePack.skills.find(k=>k.id===s)?.passive):[])];
    const lines = [host.getName(id) + ' · 基础' + (template.baseElement || '无') + '/当前' + (element || '无'),
        '生命 ' + (unit?.hp ?? stats.maxHp) + '/' + stats.maxHp + '  护盾 ' + shield,
        ...(host.basePack.ravenholdtProfile ? [
            '攻击 ' + stats.atk + '  物防 ' + stats.def + '  魔防 ' + stats.mdef,
            isDev111(host.basePack)?'规则：确定性闪避／次数盾，无命中率':'规则：合法施放直接命中，无命中率／闪避',
            ...(unit?.resources.strength !== undefined ? ['凯伊力气 ' + unit.resources.strength + '/3'] : []),
        ] : [
            '物攻 ' + stats.atk + '  物防 ' + stats.def + '  法攻 ' + stats.matk +
                '  法防 ' + stats.mdef + '  暴击 ' + (stats.critBp / 100).toFixed(0) + '%',
            '抗性 物' + resist.physical + ' 圣' + resist.holy + ' 火' + resist.fire,
            '       血' + resist.blood + ' 渊' + resist.abyss + ' 骨' + resist.bone,
        ]),
        '移动距离 ' + stats.moveRange + '  移动次数 ' + stats.moveCount + '  行动 ' + stats.actionCount,
        '技能 ' + (skills.map(s => title(s)).join('、') || '无'),
        '反应 ' + (template.reactionIds.join('、') || '无'),
        '状态 ' + (unit?.effects.map(e => isDev111(host.basePack)?statusLine(host.basePack,e):e.effectId + '×' + e.stacks +
            (e.charges !== undefined ? '（免疫剩余' + e.charges + '）' : '')).join('、') || '无')];
    // Full combat facts stay on the same panel and are paged, never shrunk to unreadable text.
    for (const skill of host.basePack.skills.filter(s => skills.includes(s.id))) {
        const available = unit && host.battle ? host.battle.getSkillAvailability(id, skill.id) : null;
        const charges = skill.charges ? '，充能 ' + (available?.charges ?? skill.charges.capacity) +
            '/' + skill.charges.capacity : '';
        const uses = skill.maxUsesPerBattle ? '，剩余次数 ' +
            (skill.maxUsesPerBattle - (available?.used ?? 0)) + '/' + skill.maxUsesPerBattle : '';
        lines.push('【' + skillCaption(host.basePack,skill) + '】目标 ' + skill.targeting.team +
            '，射程 ' + skill.targeting.minRange + '–' + skill.targeting.maxRange +
            '，冷却 ' + skill.cooldownRounds + ' 回合' + charges + uses +
            '，效果 ' + (isDev111(host.basePack)?skillEffectCaption(skill):skill.timeline.mode+' '+skill.steps.map(s => s.kind).join('、')));
    }
    for (const reaction of host.basePack.reactions.filter(r => template.reactionIds.includes(r.id))) {
        lines.push('【反应 ' + reaction.id + '】优先级 ' + reaction.priority +
            '，触发 ' + reaction.trigger.eventType + '，每轮上限 ' +
            (reaction.usage.maxPerRound ?? '不限'));
    }
    return lines;
}

import type { BattleContentPackV11 } from '../../Battle/Engine/V11/Contracts';
import type { BattleReadModel, BattleUnitReadModel } from '../../Battle/Session/contracts/BattleSessionTypes';

/** Combat detail formatter consumes only the immutable Session projection and static content definitions. */
export function formatBattleReadModelUnitDetailLinesV11(
    model: BattleReadModel, pack: BattleContentPackV11, id: string
): readonly string[] {
    const unit: BattleUnitReadModel | undefined = model.units.find(row => row.unitId === id);
    if (!unit) return [];
    const templateId = unit.templateId.split('__loadout__')[0];
    const template = pack.units.find(row => row.id === templateId);
    if (!template) return [];
    const stats = unit.stats;
    const shield = unit.shields.reduce((sum, row) => sum + row.amount, 0);
    const skills = unit.skills.filter(row => row.isEquipped).map(row => row.skillId);
    const lines = [unit.displayName + ' · 基础' + (unit.baseElement || '无') + '/当前' + (unit.currentElement || '无'),
        '生命 ' + unit.hp + '/' + unit.maxHp + '  护盾 ' + shield,
        ...(pack.ravenholdtProfile ? [
            '攻击 ' + stats.atk + '  物防 ' + stats.def + '  魔防 ' + stats.mdef,
            pack.ravenholdtProfile.id === 'ravenholdt-v35-dev9' ? '规则：确定性闪避／次数盾，无命中率' :
                '规则：合法施放直接命中，无命中率／闪避',
            ...(unit.resources.strength !== undefined ? ['凯伊力气 ' + unit.resources.strength + '/3'] : []),
        ] : [
            '物攻 ' + stats.atk + '  物防 ' + stats.def + '  法攻 ' + stats.matk +
                '  法防 ' + stats.mdef + '  暴击 ' + (stats.critBp / 100).toFixed(0) + '%',
            '抗性 物' + stats.resistances.physical + ' 圣' + stats.resistances.holy + ' 火' + stats.resistances.fire,
            '       血' + stats.resistances.blood + ' 渊' + stats.resistances.abyss + ' 骨' + stats.resistances.bone,
        ]),
        '移动距离 ' + stats.moveRange + '  移动次数 ' + stats.moveCount + '  行动 ' + stats.actionCount,
        '技能 ' + (skills.map(skillId => title(skillId)).join('、') || '无'),
        '反应 ' + (template.reactionIds.join('、') || '无'),
        '状态 ' + (unit.effects.map(effect => effect.effectId + '×' + effect.stacks +
            (effect.charges !== null ? '（剩余' + effect.charges + '次）' : '')).join('、') || '无')];
    for (const skillId of skills) {
        const definition = pack.skills.find(row => row.id === skillId);
        const availability = unit.skills.find(row => row.skillId === skillId);
        if (!definition) continue;
        const charges = definition.charges ? '，充能 ' + (availability?.charges ?? definition.charges.capacity) +
            '/' + definition.charges.capacity : '';
        const uses = definition.maxUsesPerBattle ? '，剩余次数 ' +
            (definition.maxUsesPerBattle - (availability?.used ?? 0)) + '/' + definition.maxUsesPerBattle : '';
        lines.push('【' + skillCaption(pack, definition) + '】目标 ' + definition.targeting.team +
            '，射程 ' + definition.targeting.minRange + '–' + (availability?.targeting.maxRange ?? definition.targeting.maxRange) +
            '，冷却 ' + definition.cooldownRounds + ' 回合' + charges + uses +
            '，效果 ' + (isDev111(pack) ? skillEffectCaption(definition) : definition.timeline.mode + ' ' +
                definition.steps.map(step => step.kind).join('、')));
    }
    for (const reaction of pack.reactions.filter(row => template.reactionIds.includes(row.id))) {
        lines.push('【反应 ' + reaction.id + '】优先级 ' + reaction.priority +
            '，触发 ' + reaction.trigger.eventType + '，每轮上限 ' + (reaction.usage.maxPerRound ?? '不限'));
    }
    return lines;
}
