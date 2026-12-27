/** P4: hero roster / tag filtering. Presentation only; commands belong to DeploymentController. */
import { Color, Node, Mask, UITransform } from 'cc';
import { C } from '../common/TacticalUITheme';
import type { TacticalFeaturePort } from '../core/TacticalFeaturePort';
import type { TacticalPlaytestControllerV11 } from '../../Battle/Engine/V11/TacticalPlaytestController';
export class HeroRosterPanel {
    private filterScroll = 0;
    constructor(private readonly port: TacticalFeaturePort) {}
    renderDeployRoster(host: TacticalPlaytestControllerV11): void {
        const layout = this.port.deployLayout!, r = layout.roster;
        this.port.deployRosterRect.x = r.x; this.port.deployRosterRect.y = r.y;
        this.port.deployRosterRect.w = r.w; this.port.deployRosterRect.h = r.h;
        const box = this.port.rect(this.port.hud, 'V12Roster', r.x, r.y, r.w, r.h,
            new Color(18, 27, 39, 247), C.border);
        this.port.label(box, 'V12RosterTitle', '候选英雄', -r.w / 2 + 69, r.h / 2 - 24,
            Math.max(110, r.w - 125), 24, 14, C.gold);
        // Exactly one filter entry. No per-group carousel or hero names inside roster.
        this.port.button('V12FilterOpen', '筛选', r.x + r.w / 2 - 44, r.y + r.h / 2 - 23,
            74, () => { this.port.rosterExpanded = !this.port.rosterExpanded;
                this.port.render({ preserveMap: true }); }, true, C.panel);
        const filtered = host.deployment.list().filter(hero => {
            const template = host.basePack.units.find(u => u.id === hero.templateId);
            return !!template && this.port.tagRegistry.matches(template, this.port.rosterFilters);
        });
        const cols = 2, gap = 10;
        const tile = Math.min(86, Math.floor((r.w - 30 - gap) / 2));
        const step = tile + 13;
        const upper = r.y + r.h / 2 - 72, lower = r.y - r.h / 2 + 49;
        const pageRows = Math.max(1, Math.floor((upper - lower + 12) / step));
        const pageSize = Math.max(2, pageRows * cols);
        const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
        this.port.rosterPage = Math.min(this.port.rosterPage, pages - 1);
        filtered.slice(this.port.rosterPage * pageSize, (this.port.rosterPage + 1) * pageSize)
            .forEach((hero, i) => {
                const col = i % cols, row = Math.floor(i / cols);
                const x = r.x + (col ? 1 : -1) * (tile + gap) / 2;
                const y = upper - tile / 2 - row * step;
                const selected = this.port.deploySelectedHeroId === hero.instanceId;
                const card = this.port.rect(this.port.hud, 'V12HeroAvatar_' + hero.instanceId,
                    x, y, tile, tile, selected ? C.blue : C.tile, selected ? C.gold : C.border);
                // No character portrait assets are present in the source bundle yet.
                // This is an explicit class-symbol avatar placeholder, NOT baked hero name/stat text.
                const template = host.basePack.units.find(u => u.id === hero.templateId);
                const glyph = template?.professionId === 'mage' ? '✧' : template?.professionId === 'priest' ? '✚' :
                    template?.professionId === 'guardian' ? '◆' : '⚔';
                this.port.label(card, 'V12AvatarPlaceholder', glyph, 0, 0, tile - 12, tile - 12,
                    Math.max(29, Math.round(tile * .47)), C.text);
                if (hero.position) this.port.label(card, 'V12AvatarDeployedMark', '●', tile / 2 - 11,
                    -tile / 2 + 12, 20, 20, 14, C.green);
                this.port.attachDeployDrag(card, { kind: 'hero', heroId: hero.instanceId, from: 'roster' },
                    () => {
                        this.port.selectDeploymentHero(hero.instanceId);
                        if (layout.compact) {
                            this.port.rosterDrawerOpen = false;
                            this.port.configDrawerOpen = true;
                            this.port.render({ preserveMap: true });
                        }
                    });
            });
        const pageY = r.y - r.h / 2 + 23;
        this.port.button('V12RosterPrev', '◀', r.x - r.w / 2 + 27, pageY, 44,
            () => { this.port.rosterPage = Math.max(0, this.port.rosterPage - 1);
                this.port.render({ preserveMap: true }); }, this.port.rosterPage > 0);
        this.port.label(this.port.hud, 'V12RosterPage', this.port.rosterPage + 1 + ' / ' + pages,
            r.x, pageY, 88, 23, 12, C.muted);
        this.port.button('V12RosterNext', '▶', r.x + r.w / 2 - 27, pageY, 44,
            () => { this.port.rosterPage = Math.min(pages - 1, this.port.rosterPage + 1);
                this.port.render({ preserveMap: true }); }, this.port.rosterPage < pages - 1);
        if (this.port.rosterExpanded) this.renderFilterDrawer(r);
    }

    private renderFilterDrawer(r: { x: number; y: number; w: number; h: number }): void {
        const width = Math.min(362, this.port.deployLayout!.right - (r.x - r.w / 2) - 16);
        const left = r.x - r.w / 2, x = left + width / 2;
        const drawer = this.port.rect(this.port.hud, 'V12FilterDrawer', x, r.y,
            width, r.h, new Color(15, 23, 34, 250), C.gold);
        // Drawer starts exactly at candidate area's upper-left anchor.
        this.port.label(drawer, 'V12FilterTitle', '英雄筛选', 0, r.h / 2 - 27,
            width - 22, 26, 17, C.gold);
        this.port.button('V12FilterClose', '隐藏筛选', x + width / 2 - 64,
            r.y + r.h / 2 - 61, 113,
            () => { this.port.rosterExpanded = false; this.port.render({ preserveMap: true }); });
        this.port.button('V12FilterClear', '清除全部筛选', x - width / 2 + 84,
            r.y + r.h / 2 - 61, 137, () => {
                Object.keys(this.port.rosterFilters).forEach(key => delete this.port.rosterFilters[key]);
                this.port.rosterPage = 0; this.port.render({ preserveMap: true });
            });
        const vh = Math.max(120, r.h - 115), vw = width - 29;
        const clip = this.port.node('V12FilterScrollClip', drawer, vw, vh);
        clip.setPosition(-5, -35);
        const mask = clip.addComponent(Mask); mask.type = Mask.Type.RECT;
        const rows: { title: string; chips: { id: string; label: string }[]; id: string }[] =
            this.port.tagRegistry.listGroups().map(group => ({
                title: group.name, id: group.id, chips: group.values.map(value => ({ id: value.id, label: value.name })) }));
        const chipW = Math.min(92, (vw - 22) / 3), gap = 5, lineH = 33;
        const heights = rows.map(group => 31 + Math.ceil(group.chips.length / 3) * lineH + 12);
        const totalH = heights.reduce((a, b) => a + b, 0) + 20;
        const maxOffset = Math.max(0, totalH - vh);
        this.filterScroll = Math.max(0, Math.min(maxOffset, this.filterScroll));
        const content = this.port.node('V12FilterScrollContent', clip, vw - 10, totalH);
        const position = (): void => content.setPosition(0, (totalH - vh) / 2 - this.filterScroll);
        position();
        let top = totalH / 2 - 10;
        rows.forEach((group, gi) => {
            this.port.label(content, 'V12FilterGroup_' + group.id, group.title,
                -vw / 2 + 75, top - 14, 137, 24, 13, C.gold);
            group.chips.forEach((chip, i) => {
                const selected = (this.port.rosterFilters[group.id] || []).includes(chip.id);
                const bx = -vw / 2 + 12 + (i % 3) * (chipW + gap) + chipW / 2;
                const by = top - 44 - Math.floor(i / 3) * lineH;
                this.port.panelButton(content, 'V12FilterChip_' + group.id + '_' + chip.id,
                    (selected ? '✓' : '') + chip.label, bx, by, chipW, () => {
                        const old = this.port.rosterFilters[group.id] || [];
                        this.port.rosterFilters[group.id] = selected ? old.filter(id => id !== chip.id) : [...old, chip.id];
                        this.port.rosterPage = 0;
                        this.port.render({ preserveMap: true });
                    }, true, selected ? C.blue : C.panel);
            });
            top -= heights[gi];
        });
        // Native touch drag and wheel scroll; update content node, not whole UI during a gesture.
        let prevY: number | null = null;
        clip.on(Node.EventType.TOUCH_START, (e: any) => { prevY = e?.getUILocation?.().y ?? null; }, this);
        clip.on(Node.EventType.TOUCH_MOVE, (e: any) => {
            const y = e?.getUILocation?.().y;
            if (y === undefined || prevY === null) return;
            this.filterScroll = Math.max(0, Math.min(maxOffset, this.filterScroll - (y - prevY)));
            prevY = y; position();
        }, this);
        clip.on(Node.EventType.TOUCH_END, () => { prevY = null; }, this);
        clip.on(Node.EventType.TOUCH_CANCEL, () => { prevY = null; }, this);
        clip.on(Node.EventType.MOUSE_WHEEL, (e: any) => {
            this.filterScroll = Math.max(0, Math.min(maxOffset,
                this.filterScroll + (e?.getScrollY?.() || 0) * -.35)); position();
        }, this);
        if (maxOffset > 0) {
            const scrollbar = this.port.rect(drawer, 'V12FilterScrollbar', width / 2 - 12, -35,
                6, vh, C.blocked, C.border);
            const thumbH = Math.max(32, vh * vh / totalH);
            const thumb = this.port.rect(drawer, 'V12FilterScrollThumb', width / 2 - 12,
                -35 + vh / 2 - thumbH / 2 - this.filterScroll / maxOffset * (vh - thumbH),
                6, thumbH, C.gold);
            // Focused scroll controls also work with mouse-only input.
            for (const [direction, yy] of [[-1, r.y + r.h / 2 - 97], [1, r.y - r.h / 2 + 18]] as const) {
                this.port.button('V12FilterScroll_' + direction, direction < 0 ? '▲' : '▼',
                    x + width / 2 - 26, yy, 40, () => {
                        this.filterScroll = Math.max(0, Math.min(maxOffset,
                            this.filterScroll + direction * 106));
                        this.port.render({ preserveMap: true });
                    });
            }
            void scrollbar; void thumb;
        }
    }
}
