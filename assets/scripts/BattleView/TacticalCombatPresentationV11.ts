/** Screenshot-inspired, map-first combat presentation. Pure functions only: never mutate battle state.
 * Deployment intentionally keeps the separate stage-8 editing layout. */
import type { SkillDefinitionV11, EffectDefinitionV11, EffectInstanceV11 } from '../Battle/Engine/V11/Contracts';
import type { TacticalInsetsV11, TacticalRectV11 } from './TacticalUILayoutV11';

export type TargetToneV11 = 'attack' | 'support' | 'interact';
export interface BattlefieldLayoutV11 {
    readonly left: number; readonly right: number; readonly top: number; readonly bottom: number;
    readonly portrait: boolean;
    readonly map: { readonly cx: number; readonly cy: number; readonly cell: number;
        readonly width: number; readonly height: number };
    readonly detail: TacticalRectV11;
    readonly prediction: TacticalRectV11;
    readonly heroSummary: TacticalRectV11;
    readonly actionBar: TacticalRectV11;
    readonly statusPanel: TacticalRectV11;
    readonly skillAnchor: { readonly x: number; readonly y: number };
    readonly standby: { readonly x: number; readonly y: number };
    readonly confirm: { readonly x: number; readonly y: number; readonly width: number };
}
const clamp = (n: number, low: number, high: number): number => Math.max(low, Math.min(high, n));

/** Layout coordinates are Cocos Canvas-local, anchored at the screen centre. */
export function calculateBattlefieldLayoutV11(width: number, height: number,
    columns: number, rows: number, insets: TacticalInsetsV11 = { left: 0, right: 0, top: 0, bottom: 0 }): BattlefieldLayoutV11 {
    if (![width, height, columns, rows].every(Number.isFinite) ||
        width <= 0 || height <= 0 || columns <= 0 || rows <= 0) throw Error('invalid_battlefield_viewport');
    const left = -width / 2 + clamp(insets.left || 0, 0, width * .2);
    const right = width / 2 - clamp(insets.right || 0, 0, width * .2);
    const top = height / 2 - clamp(insets.top || 0, 0, height * .2);
    const bottom = -height / 2 + clamp(insets.bottom || 0, 0, height * .2);
    const w = right - left, h = top - bottom;
    const wide = w >= 1120;
    const footerH = Math.min(h * .42, wide ? 122 : 158);
    const mapH = Math.max(60, h - footerH - 66);
    const cell = clamp(Math.floor(Math.min((w - 24) / columns, (mapH - 12) / rows)), 18, 106);
    const mapCx = (left + right) / 2;
    const mapCy = bottom + footerH + mapH / 2 + 5;
    const summaryW = Math.min(w * .27, wide ? 270 : 182);
    const footerY = bottom + footerH / 2 + 8;
    const commandLeft = left + summaryW + 20;
    const commandW = Math.max(1, right - commandLeft - 10);
    const detailW = Math.min(410, w * .48);
    const detailH = Math.min(360, Math.max(100, h - footerH - 74));
    const detailY = top - 66 - detailH / 2;
    const previewW = Math.min(310, w * .45);
    const previewH = Math.min(213, Math.max(110, mapH * .48));
    return {
        left, right, top, bottom, portrait: h > w,
        map: { cx: mapCx, cy: mapCy, cell, width: columns, height: rows },
        detail: { x: left + detailW / 2 + 10, y: detailY, w: detailW, h: detailH },
        statusPanel: { x: left + detailW / 2 + 10, y: detailY, w: detailW, h: detailH },
        actionBar: { x: commandLeft + commandW / 2, y: footerY, w: commandW, h: footerH - 38 },
        prediction: { x: right - previewW / 2 - 10, y: top - 66 - previewH / 2, w: previewW, h: previewH },
        heroSummary: { x: left + 10 + summaryW / 2, y: footerY, w: summaryW, h: footerH - 30 },
        skillAnchor: { x: commandLeft + commandW / 2, y: footerY },
        standby: { x: commandLeft + commandW * .75, y: footerY },
        confirm: { x: right - 10 - Math.min(100, commandW * .22) / 2, y: footerY, width: Math.min(100, commandW * .22) },
    };
}

/** The tone depends on actual skill steps, not the actor's element or icon artwork. */
export function skillTargetToneV11(skill: Pick<SkillDefinitionV11, 'steps' | 'targeting'>): TargetToneV11 {
    if (skill.steps.some(s => s.kind === 'damage' || s.kind === 'action.interrupt' || (s.kind==='action.manage'&&s.operation==='INCREASE_COOLDOWN'&&skill.targeting.team==='enemy'))) return 'attack';
    if (skill.steps.some(s => s.kind === 'heal' || s.kind === 'shield.add' ||
        s.kind === 'effect.cleanse' || s.kind === 'effect.manage' || s.kind === 'action.reactivate' || s.kind === 'action.manage')) return 'support';
    return skill.targeting.team === 'enemy' ? 'attack' : 'support';
}

/** Manhattan tiles only. This is a visual overlay; actual target legality comes from the authority planner. */
export function skillRangeTilesV11(origin: { x: number; y: number },
    skill: Pick<SkillDefinitionV11, 'targeting'> & Partial<Pick<SkillDefinitionV11,'steps'>>, width: number, height: number): readonly { x: number; y: number }[] {
    const tiles: { x: number; y: number }[] = [];
    if (skill.targeting.mode === 'self') return [{ x: origin.x, y: origin.y }];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const dx=Math.abs(x-origin.x),dy=Math.abs(y-origin.y);
        const path=skill.steps?.find(s=>s.kind==='target.path');
        if(path&&((!dx&&!dy)||(dx&&dy&&(path.directions==='CARDINAL_4'||dx!==dy))))continue;
        const distance = dx+dy;
        if (distance >= skill.targeting.minRange && distance <= skill.targeting.maxRange) tiles.push({ x, y });
    }
    return tiles;
}

/** Presentation-only Chinese labels for bundled playtest effects. Unknown content IDs remain visible. */
export function effectDisplayNameV11(effectId: string): string {
    const names: Readonly<Record<string, string>> = {
        poison_effect: '中毒', fire_form_effect: '火焰形态',
        'rh.effect.lorn.guard':'护卫','rh.effect.move_reduced':'移动力降低','rh.effect.veil.rusted':'锈武','rh.effect.elia.prayer_atk':'攻击提升',
    };
    return names[effectId] || effectId;
}
const effectClockLabels: Readonly<Record<EffectDefinitionV11['duration']['clock'], string>> = {
    holder_action_end: '行动结束', holder_activation_end: '激活结束',
    round_end: '回合结束', permanent: '永久',
};
/** Status popover text uses authored protocol facts; no invented names or effects. */
export function statusDescriptionV11(effect: EffectInstanceV11,
    definition?: EffectDefinitionV11): readonly string[] {
    const duration = effect.remainingDuration === null ? '永久' : String(effect.remainingDuration);
    if (!definition) return [effectDisplayNameV11(effect.effectId) + '（' + effect.effectId + '）',
        '层数 ' + effect.stacks + ' · 剩余 ' + duration];
    const modifiers = definition.modifiers.map(m => m.propertyId + ' ' + m.operation + ' ' + m.value);
    const triggers = definition.triggers.map(t => t.eventType + ' → ' + t.steps.map(s => s.kind).join('、'));
    const category = { buff: '增益', debuff: '减益', neutral: '中立' }[definition.category];
    return [effectDisplayNameV11(definition.id) + '（' + definition.id + '） · ' + category,
        '层数 ' + effect.stacks + ' · 剩余 ' + duration + ' · ' + effectClockLabels[definition.duration.clock],
        ...(definition.damageImmunity ? ['特殊免疫剩余次数：' +
            (definition.damageImmunity.hitCharges === null ? '无限' : effect.charges ?? 0)] : []),
        ...(definition.countedProtection ? [(definition.countedProtection.kind==='evasion'?'闪避':'次数盾')+'剩余次数：'+(effect.charges??0)] : []),
        ...(definition.control ? ['控制：' + definition.control.kind] : []),
        ...(definition.tags.length ? ['标签：' + definition.tags.join('、')] : []),
        ...modifiers, ...triggers];
}

/** Display priority only; engine event order is never changed. */
export interface StatusChipEffectV11 { readonly instanceId: string; readonly effectId: string; readonly category: 'buff'|'debuff'|'neutral'; readonly stacks: number; readonly remainingDuration: number|null; readonly tags: readonly string[] }
export type StatusChipV11<T extends StatusChipEffectV11> = {kind:'effect';effect:T}|{kind:'overflow';category:T['category'];count:number};
export function battleStatusChipsV11<T extends StatusChipEffectV11>(effects: readonly T[], definitions: readonly EffectDefinitionV11[]): StatusChipV11<T>[] {
    const rank = (e:T) => {
        const d=definitions.find(row=>row.id===e.effectId);
        return d?.control ? 0 : d?.countedProtection || d?.damageImmunity || e.tags.some(t=>/guard|reaction|counter/i.test(t)) ? 1 : d?.triggers.length ? 2 : 3;
    };
    const sort=(a:T,b:T)=>rank(a)-rank(b)||(a.remainingDuration??Infinity)-(b.remainingDuration??Infinity)||a.instanceId.localeCompare(b.instanceId);
    const result: StatusChipV11<T>[]=[];
    for(const category of ['buff','debuff','neutral'] as const){
        const group=effects.filter(e=>e.category===category).sort(sort);
        const remaining=4-result.length;
        if(!group.length||!remaining)continue;
        if(category==='neutral' && effects.some(e=>e.category!=='neutral')) {
            result.push({kind:'overflow',category,count:group.length}); continue;
        }
        result.push({kind:'effect',effect:group[0]});
        if(group.length>1 && result.length<4)result.push({kind:'overflow',category,count:group.length-1});
    }
    return result.slice(0,4);
}
