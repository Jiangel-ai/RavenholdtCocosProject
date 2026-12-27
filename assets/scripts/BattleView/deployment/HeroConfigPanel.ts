/** P4: hero details / skill slots / equipment. Presentation only; commands belong to DeploymentController. */
import { Color } from 'cc';
import { C } from '../common/TacticalUITheme';
import type { TacticalFeaturePort } from '../core/TacticalFeaturePort';
import type { TacticalPlaytestControllerV11 } from '../../Battle/Engine/V11/TacticalPlaytestController';
import { title, skillCaption, skillEffectCaption, isDev111 } from '../common/TacticalSharedFormatters';
import { wrapTacticalTextV11 } from '../TacticalUILayoutV11';
export class HeroConfigPanel {
    constructor(private readonly port: TacticalFeaturePort) {}
    renderDeployConfig(host: TacticalPlaytestControllerV11): void {
        const layout = this.port.deployLayout!;
        const c = layout.config;
        this.port.rect(this.port.hud, 'V11DeployConfig', c.x, c.y, c.w, c.h, new Color(20, 28, 40, 246), C.border);
        this.port.label(this.port.hud, 'V11DeployConfigTitle', '英雄配置', c.x, c.y + c.h / 2 - 20, c.w - 20, 22, 13, C.gold);
        const tabs: { id: 'detail' | 'skill' | 'equip'; name: string }[] = [
            { id: 'detail', name: '详情' }, { id: 'skill', name: '技能' }, { id: 'equip', name: '装备' },
        ];
        const tabW = (c.w - 24) / tabs.length;
        tabs.forEach((tab, i) => {
            this.port.button('V11DeployTab_' + tab.id, tab.name,
                c.x - c.w / 2 + 12 + tabW * (i + .5), c.y + c.h / 2 - 54, tabW - 4,
                () => { this.port.deployTab = tab.id; this.port.detailOffset = 0; this.port.render(); },
                true, this.port.deployTab === tab.id ? C.blue : C.panel);
        });
        const heroId = this.port.deploySelectedHeroId;
        if (!heroId) {
            this.port.label(this.port.hud, 'V11DeployConfigHint', '从左侧选择英雄查看配置', c.x,
                c.y + c.h / 2 - 96, c.w - 20, 22, 12, C.muted);
            return;
        }
        const hero = host.deployment.list().find(h => h.instanceId === heroId);
        this.port.label(this.port.hud, 'V11DeployHeroName', host.getName(heroId) + (hero ? '' : ' · 敌方'),
            c.x, c.y + c.h / 2 - 80, c.w - 20, 22, 14, C.gold);
        const top = c.y + c.h / 2 - 100;
        const bottom = c.y - c.h / 2 + 10;
        if (!hero) { this.renderDeployDetails(host, heroId, c, top, bottom); return; }
        if (this.port.deployTab === 'detail') this.renderDeployDetails(host, heroId, c, top, bottom);
        else if (this.port.deployTab === 'skill') this.renderDeploySkills(host, heroId, c, top, bottom);
        else this.renderDeployEquip(c, top);
    }

    renderDeployDetails(host: TacticalPlaytestControllerV11, heroId: string,
        c: { x: number; y: number; w: number; h: number }, top: number, bottom: number): void {
        const lines = this.port.unitDetailLines(heroId, true)
            .flatMap((line: string) => wrapTacticalTextV11(line, c.w - 24, 10));
        const lineHeight = 16;
        const count = Math.max(1, Math.floor((top - bottom - 30) / lineHeight));
        const start = Math.max(0, Math.min(this.port.detailOffset, Math.max(0, lines.length - count)));
        this.port.detailOffset = start;
        lines.slice(start, start + count).forEach((line, i) => {
            this.port.label(this.port.hud, 'V11DeployDetail_' + i, line, c.x,
                top - 10 - i * lineHeight, c.w - 22, 15, 10, i === 0 ? C.gold : C.text);
        });
        const hasPrev = start > 0, hasNext = start + count < lines.length;
        this.port.button('V11DeployDetailPrev', '上页', c.x - c.w / 2 + 40, top + 12, 62,
            () => { this.port.detailOffset = Math.max(0, start - count); this.port.render(); }, hasPrev);
        this.port.button('V11DeployDetailNext', '下页', c.x + c.w / 2 - 40, top + 12, 62,
            () => { this.port.detailOffset = start + count; this.port.render(); }, hasNext);
        this.port.label(this.port.hud, 'V11DeployDetailPage',
            (start + 1) + '-' + Math.min(start + count, lines.length) + '/' + lines.length,
            c.x, top + 12, 100, 20, 10, C.muted);
    }

    renderDeploySkills(host: TacticalPlaytestControllerV11, heroId: string,
        c: { x: number; y: number; w: number; h: number }, top: number, bottom: number): void {
        const hero = host.deployment.get(heroId);
        const template=host.basePack.units.find(t=>t.id===hero.templateId);
        const modern=isDev111(host.basePack);
        const slotTop = top - 4;
        const cols = 2, sw = (c.w - 24) / cols, sh = 48;
        this.port.label(this.port.hud, 'V11DeploySlotsTitle', '技能框 · 拖入装备 / 拖出卸下', c.x,
            slotTop + 8, c.w - 20, 18, 11, C.gold);
        this.port.deploySlotRects.length = 0;
        hero.skills.forEach((skillId, slot) => {
            const col = slot % cols, row = Math.floor(slot / cols);
            const sx = c.x - c.w / 2 + 12 + sw * (col + .5);
            const sy = slotTop - 16 - row * (sh + 6) - sh / 2;
            this.port.deploySlotRects.push({ x: sx, y: sy, w: sw - 4, h: sh });
            const locked=modern&&slot>=(template?.skillSlotCapacity??host.deployment.skillSlots);
            const skill=host.basePack.skills.find(s=>s.id===skillId);
            const n = this.port.rect(this.port.hud, 'V11DeploySlot_' + slot, sx, sy, sw - 4, sh,
                skillId ? C.blue : C.tile, skillId ? C.gold : C.border);
            this.port.label(n, 'V11DeploySlotLabel', locked?'锁定':skill?skillCaption(host.basePack,skill):skillId?title(skillId):'空技能框', 0, 0,
                sw - 10, sh - 8, 10, skillId ? C.text : C.muted);
            if (skillId && !locked) this.port.attachDeployDrag(n,
                { kind: 'skill', heroId, skillId, slot, from: 'slot' },
                () => { this.port.notice = title(skillId); this.port.render(); });
        });
        const slotRows = Math.ceil(hero.skills.length / cols);
        const libTop = slotTop - 16 - slotRows * (sh + 6) - 10;
        this.port.label(this.port.hud, 'V11DeployLibraryTitle', '可选技能 · 拖入技能框', c.x,
            libTop, c.w - 20, 18, 11, C.gold);
        this.port.deployLibraryRect.x = c.x;
        this.port.deployLibraryRect.w = c.w - 16;
        this.port.deployLibraryRect.y = (libTop - 10 + bottom) / 2;
        this.port.deployLibraryRect.h = Math.max(40, libTop - 10 - bottom);
        const available = host.deployment.getAvailableSkills(heroId);
        const acols = 2, aw = (c.w - 24) / acols;
        const maxRows = Math.max(1, Math.floor((libTop - 20 - bottom) / 34));
        available.slice(0, acols * maxRows).forEach((skill, i) => {
            const col = i % acols, row = Math.floor(i / acols);
            const ax = c.x - c.w / 2 + 12 + aw * (col + .5);
            const ay = libTop - 14 - row * 34 - 15;
            const n = this.port.rect(this.port.hud, 'V11DeployAvail_' + skill.id, ax, ay, aw - 4, 30, C.tile, C.border);
            this.port.label(n, 'V11DeployAvailLabel', skillCaption(host.basePack,skill), 0, 0, aw - 10, 26, 10);
            this.port.attachDeployDrag(n, { kind: 'skill', heroId, skillId: skill.id, from: 'library' },
                () => { this.port.notice = title(skill.id) + '：'+(modern?skillEffectCaption(skill):'拖到技能框装备'); this.port.render(); });
        });
    }

    renderDeployEquip(c: { x: number; y: number; w: number; h: number }, top: number): void {
        this.port.label(this.port.hud, 'V11DeployEquipHint', '装备系统尚未接入本战术工程', c.x,
            top - 24, c.w - 20, 22, 12, C.muted);
        this.port.label(this.port.hud, 'V11DeployEquipHint2', '（主手 / 副手 / 护甲 / 饰品 四槽预留）', c.x,
            top - 50, c.w - 20, 22, 11, C.muted);
    }

}
