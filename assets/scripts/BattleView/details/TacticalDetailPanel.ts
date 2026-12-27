/** P6: combat/deployment inspection view. No authoritative gameplay state is duplicated. */
import { Node, Color } from 'cc';
import type { TacticalFeaturePort } from '../core/TacticalFeaturePort';
import type { TacticalLayoutV11 } from '../TacticalUILayoutV11';
import { tacticalDetailWindowV11, wrapTacticalTextV11 } from '../TacticalUILayoutV11';
import { terrainDetailV11 } from '../TacticalAreaPresentationV11';
import { skillTargetToneV11, effectDisplayNameV11, statusDescriptionV11 } from '../TacticalCombatPresentationV11';
import type { SkillDefinitionV11 } from '../../Battle/Engine/V11/Contracts';
import type { GridTileV11 } from '../../Battle/Engine/V11/GridPathfinder';
import { title, equal, isDev111, skillCaption, skillEffectCaption } from '../common/TacticalSharedFormatters';
import { formatUnitDetailLinesV11, formatBattleReadModelUnitDetailLinesV11 } from './TacticalDetailFormatter';
import { C } from '../common/TacticalUITheme';
import { createDetailViewState, type DetailViewState } from '../core/TacticalViewState';

type TacticalDetailPort = Pick<TacticalFeaturePort,
    'battlefield' | 'host' | 'session' | 'readModel' | 'hud' | 'selectedHeroId' | 'pending' | 'inspectedId' |
    'inspectedObjectId' | 'rangePreviewUnitId' | 'menuTargetId' | 'notice' |
    'terrainInspectTile' | 'button' | 'rect' | 'label' | 'render' | 'local'> & {
    readonly metrics: TacticalLayoutV11 | null;
};

export class TacticalDetailPanel {
    state: DetailViewState = createDetailViewState();
    private detailOwner = '';
    constructor(private readonly port: TacticalDetailPort) {}
    reset(keepMode = true): void {
        const mode = keepMode ? this.state.displayMode : 'dynamic';
        this.state = createDetailViewState();
        this.state.displayMode = mode;
        this.detailOwner = '';
    }
    get detailUnitId(): string | null { return this.state.target?.kind === 'unit' ? this.state.target.id : null; }
    set detailUnitId(id: string | null) {
        if (id || this.detailUnitId !== id) { this.state.statusGroup = null; this.statusIconPage=0; }
        this.state.target = id ? { kind: 'unit', id } : this.state.target?.kind === 'unit' ? null : this.state.target;
    }
    get detailObjectId(): string | null { return this.state.target?.kind === 'object' ? this.state.target.id : null; }
    set detailObjectId(id: string | null) {
        this.state.target = id ? { kind: 'object', id } : this.state.target?.kind === 'object' ? null : this.state.target;
    }
    get detailDisplayMode(): DetailViewState['displayMode'] { return this.state.displayMode; }
    set detailDisplayMode(value: DetailViewState['displayMode']) { this.state.displayMode = value; }
    get statusPopover(): DetailViewState['statusPopover'] { return this.state.statusPopover; }
    set statusPopover(value: DetailViewState['statusPopover']) { this.state.statusPopover = value; }
    setStatusGroup(group: DetailViewState['statusGroup']): void { this.state.statusGroup=group;this.statusIconPage=0; }
    get statusDetailPage(): number { return this.state.statusDetailPage; }
    set statusDetailPage(value: number) { this.state.statusDetailPage = value; }
    get statusIconPage(): number { return this.state.statusIconPage; }
    set statusIconPage(value: number) { this.state.statusIconPage = value; }
    get detailOffset(): number { return this.state.scrollOffset; }
    set detailOffset(value: number) { this.state.scrollOffset = value; }
    /** Only dynamic details close on outside taps. Pinned details keep their last target. */
    dismissContextDetails(): void {
        this.statusPopover = null;
        if (this.detailDisplayMode === 'dynamic') {
            this.detailUnitId = null;
            this.detailObjectId = null;
        }
    }
    cycleDetailDisplayMode(): void {
        this.detailDisplayMode = this.detailDisplayMode === 'dynamic' ? 'pinned' :
            this.detailDisplayMode === 'pinned' ? 'hidden' : 'dynamic';
        if (this.detailDisplayMode === 'hidden' || this.detailDisplayMode === 'dynamic') {
            this.detailUnitId = null;
            this.detailObjectId = null;
            this.statusPopover = null;
        }
        this.port.notice = this.detailDisplayMode === 'pinned' ? '详情常显：持续显示最后查看的目标' :
            this.detailDisplayMode === 'hidden' ? '详情常隐：点击左侧图标恢复动态显示' :
                '详情动态显示：再次点击单位查看，点击空白处关闭';
        this.port.render({ preserveMap: true });
    }
    closeDetailPanel(): void {
        // An explicit close exits pinned mode as well; otherwise the pinned icon
        // would disappear and the user could not change the mode again.
        this.detailDisplayMode = 'dynamic';
        this.detailUnitId = null; this.detailObjectId = null; this.statusPopover = null;
        this.port.render({ preserveMap: true });
    }
    renderDetailModeButton(): void {
        const field = this.port.battlefield!;
        const card = field.detail;
        const hidden = this.detailDisplayMode === 'hidden';
        const x = hidden ? field.left + 26 : card.x - card.w / 2 + 26;
        const y = card.y + card.h / 2 - 22;
        const label = this.detailDisplayMode === 'dynamic' ? '动' :
            this.detailDisplayMode === 'pinned' ? '钉' : '隐';
        this.port.button('V11DetailDisplayMode', label, x, y, 38,
            () => this.cycleDetailDisplayMode(), true,
            this.detailDisplayMode === 'pinned' ? C.gold : C.panel);
    }
    inspect(id: string): void {
        this.port.inspectedId = id; this.port.inspectedObjectId = null; this.port.menuTargetId = null;
        this.detailUnitId = id; this.detailObjectId = null; this.statusPopover = null;
        if ((this.port.readModel?.phase ?? this.port.host?.getPhase()) === 'player') this.port.rangePreviewUnitId = id;
        this.detailOffset = 0; this.port.render();
    }
    /** Contextual top-right terrain detail: current state versus detached authoritative forecast. */
    renderTerrainDetail(tile: GridTileV11): void {
        const host = this.port.host!, field = this.port.battlefield!;
        const live = this.port.readModel?.terrains.find(terrain => equal(terrain.position, tile)) || null;
        const changed = this.port.pending?.valid ? this.port.pending.forecast?.terrain.find(t =>
            t.x === tile.x && t.y === tile.y) : null;
        const detail = terrainDetailV11(tile, host.basePack.terrains || [], live, changed || undefined);
        const w = Math.min(292, (field.right - field.left) * .36), h = 118;
        const x = field.right - w / 2 - 12, y = field.top - 121;
        this.port.rect(this.port.hud, 'V11TerrainDetail', x, y, w, h,
            new Color(19, 29, 38, 238), detail.preview ? C.gold : C.blue);
        this.port.label(this.port.hud, 'V11TerrainDetailTitle', detail.title,
            x, y + 39, w - 14, 23, 15, C.gold);
        this.port.label(this.port.hud, 'V11TerrainDetailTransition', detail.transition,
            x, y + 12, w - 14, 20, 12, C.text);
        this.port.label(this.port.hud, 'V11TerrainDetailDuration', detail.duration,
            x, y - 11, w - 14, 19, 12, C.text);
        this.port.label(this.port.hud, 'V11TerrainDetailDescription', detail.description,
            x, y - 36, w - 14, 20, 11, C.muted);
        this.port.button('V11TerrainDetailClose', '×', x + w / 2 - 23, y + h / 2 - 17,
            31, () => { this.port.terrainInspectTile = null; this.port.render({ preserveMap: true }); }, true, C.gray);
    }
    renderSkillTooltip(skill: SkillDefinitionV11): void {
        const field = this.port.battlefield!;
        const width = Math.min(234, (field.right - field.left) * .33);
        const x = field.right - 294;
        const y = field.bottom + 267;
        const tone = skillTargetToneV11(skill);
        this.port.rect(this.port.hud, 'V11SkillTooltip', x, y, width, 116,
            new Color(19, 32, 44, 233), tone === 'attack' ? C.red : C.blue);
        const availability = this.port.selectedHeroId ? this.port.readModel?.units.find(unit => unit.unitId === this.port.selectedHeroId)?.skills.find(row => row.skillId === skill.id) : null;
        const limits = [availability?.charges !== null && availability?.charges !== undefined
            ? '充能 ' + availability.charges + '/' + availability.maxCharges : '',
            availability?.maxUsesPerBattle !== null && availability?.maxUsesPerBattle !== undefined
                ? '次数 ' + (availability.maxUsesPerBattle - availability.used) + '/' + availability.maxUsesPerBattle : '']
            .filter(Boolean).join(' · ');
        const pack=this.port.host?.basePack;
        const modern=!!pack&&isDev111(pack);
        const lines = [modern?skillCaption(pack!,skill):title(skill.id),
            '射程 ' + skill.targeting.minRange + '–' + skill.targeting.maxRange +
                ' · ' + (tone === 'attack' ? '攻击' : '友好'),
            '冷却 ' + skill.cooldownRounds + ' 回合' + (modern&&skill.initialCosts.length?' · 力气 '+skill.initialCosts.map(c=>c.amount).join('+'):'') + (limits ? ' · ' + limits : ''),
            '效果 ' + (modern?skillEffectCaption(skill):skill.steps.map(step => step.kind).join('、'))];
        lines.forEach((line, i) => this.port.label(this.port.hud, 'V11SkillTooltipLine_' + i,
            line, x, y + 40 - i * 26, width - 14, 24, i === 0 ? 14 : 11,
            i === 0 ? C.gold : C.text));
    }
    renderFloatingUnitCard(id: string): void {
        const host = this.port.host!, field = this.port.battlefield!, card = field.detail;
        const unit = this.port.readModel?.units.find(row => row.unitId === id);
        this.port.rect(this.port.hud, 'V11CombatDetail', card.x, card.y, card.w, card.h,
            new Color(23, 20, 24, 218), C.gold);
        const left = card.x - card.w / 2;
        this.port.label(this.port.hud, 'V11CombatDetailName', unit?.displayName ?? id, left + 117,
            card.y + card.h / 2 - 22, 212, 30, 17, C.gold);
        this.port.button('V11CloseDetail', '关闭', left + card.w - 44,
            card.y + card.h / 2 - 22, 72, () => this.closeDetailPanel());
        const allEffects = unit?.effects || [];
        const effects = this.state.statusGroup ? allEffects.filter(e=>e.category===this.state.statusGroup) : allEffects;
        if(this.state.statusGroup) {
            const group=this.state.statusGroup==='buff'?'增益':this.state.statusGroup==='debuff'?'减益':'中立';
            this.port.button('V11AllStatuses', group+' '+effects.length+' / 全部',card.x,card.y+card.h/2-95,144,()=>{this.setStatusGroup(null);this.statusPopover=null;this.port.render({preserveMap:true});});
        }
        const statusX = left + card.w - 92;
        const statusPages = Math.max(1, Math.ceil(effects.length / 4));
        this.statusIconPage = Math.min(this.statusIconPage, statusPages - 1);
        effects.slice(this.statusIconPage * 4, (this.statusIconPage + 1) * 4).forEach((effect, i) => {
            const chip = this.port.rect(this.port.hud, 'V11StatusIcon_' + i,
                statusX - i * 43, card.y + card.h / 2 - 61, 38, 30,
                this.statusPopover?.instanceId === effect.instanceId ? C.gold : effect.category==='buff'?C.green:effect.category==='debuff'?C.red:C.gray, C.border);
            this.port.label(chip, 'StatusName', effectDisplayNameV11(effect.effectId).slice(0, 3), 0, 0, 35, 27, 10, C.text);
            chip.on(Node.EventType.TOUCH_END, () => {
                this.statusPopover = this.statusPopover?.unitId === id &&
                    this.statusPopover.instanceId === effect.instanceId ? null :
                    { unitId: id, effectId: effect.effectId, instanceId: effect.instanceId };
                this.statusDetailPage = 0; this.port.render({ preserveMap: true });
            }, this);
        });
        if (statusPages > 1) {
            this.port.button('V11StatusIconsPrev', '◀', statusX - 175,
                card.y + card.h / 2 - 61, 32, () => {
                    this.statusIconPage--; this.statusPopover = null; this.port.render({ preserveMap: true });
                }, this.statusIconPage > 0);
            this.port.button('V11StatusIconsNext', '▶', statusX + 55,
                card.y + card.h / 2 - 61, 32, () => {
                    this.statusIconPage++; this.statusPopover = null; this.port.render({ preserveMap: true });
                }, this.statusIconPage + 1 < statusPages);
        }
        if (!effects.length) this.port.label(this.port.hud, 'V11NoStatuses', '无状态', statusX - 65,
            card.y + card.h / 2 - 61, 120, 25, 11, C.muted);
        this.renderFloatingLines('combat-unit:' + id + (this.state.statusGroup||''), this.state.statusGroup ? effects.map(e=>effectDisplayNameV11(e.effectId)+' ×'+e.stacks+' · '+(e.remainingDuration===null?'永久':'剩余 '+e.remainingDuration)) : this.unitDetailLines(id, false), this.state.statusGroup ? {...card,y:card.y-19,h:card.h-38}:card);
        const shown = effects.find(e => this.statusPopover?.instanceId ? e.instanceId === this.statusPopover.instanceId : e.effectId === this.statusPopover?.effectId);
        if (shown && this.statusPopover?.unitId === id) {
            const definition = host.basePack.effects.find(e => e.id === shown.effectId);
            this.renderStatusTooltip(statusDescriptionV11({ effectId: shown.effectId, stacks: shown.stacks,
                charges: shown.charges === null ? undefined : shown.charges, remainingDuration: shown.remainingDuration } as any, definition), card);
        }
    }
    renderFloatingObjectCard(id: string): void {
        const host = this.port.host!, card = this.port.battlefield!.detail;
        const object = this.port.readModel?.interactables.find(o => o.id === id);
        if (!object) return;
        this.port.rect(this.port.hud, 'V11CombatDetail', card.x, card.y, card.w, card.h,
            new Color(23, 20, 24, 218), C.gold);
        this.port.button('V11CloseDetail', '关闭', card.x + card.w / 2 - 44,
            card.y + card.h / 2 - 22, 72, () => {
                this.port.inspectedObjectId = null; this.closeDetailPanel();
            });
        this.renderFloatingLines('combat-object:' + id,
            [object.name, '位置 (' + object.position.x + ',' + object.position.y + ')',
                object.completed ? '状态：已调查' : '状态：可交互',
                ...object.actions.map(a => a.name + ' · 距离 ' + a.range + ' 格 · ' + a.description)], card);
    }
    private renderFloatingLines(owner: string, lines: readonly string[], card: {
        x: number; y: number; w: number; h: number }): void {
        if (owner !== this.detailOwner) { this.detailOwner = owner; this.detailOffset = 0; }
        const left = card.x - card.w / 2;
        const top = card.y + card.h / 2 - 65;
        const bottom = card.y - card.h / 2 + 22;
        const wrapped = lines.flatMap(line => wrapTacticalTextV11(line, card.w - 35, 12));
        const window = tacticalDetailWindowV11(wrapped, this.detailOffset, top, bottom, 19);
        this.detailOffset = window.offset;
        window.lines.forEach((line, i) => {
            const n = this.port.label(this.port.hud, 'V11CombatDetailLine_' + i, line,
                card.x, top - 12 - i * 19, card.w - 35, 18, 12, C.text);
            this.attachDetailSwipe(n);
        });
        if (window.hasPrevious || window.hasNext) {
            this.port.button('V11DetailPrev', '上页', left + 46, card.y - card.h / 2 + 21,
                70, () => this.scrollDetails(-window.count), window.hasPrevious);
            this.port.button('V11DetailNext', '下页', left + card.w - 46, card.y - card.h / 2 + 21,
                70, () => this.scrollDetails(window.count), window.hasNext);
        }
    }
    private renderStatusTooltip(lines: readonly string[], card: { x: number; y: number; w: number; h: number }): void {
        const field = this.port.battlefield!;
        const width = Math.min(340, card.w - 12);
        const wrapped = lines.flatMap(line => wrapTacticalTextV11(line, width - 22, 12));
        const perPage = 6;
        const pages = Math.max(1, Math.ceil(wrapped.length / perPage));
        this.statusDetailPage = Math.min(this.statusDetailPage, pages - 1);
        const page = wrapped.slice(this.statusDetailPage * perPage, (this.statusDetailPage + 1) * perPage);
        const height = 35 + page.length * 20 + (pages > 1 ? 33 : 0);
        const x = Math.min(field.right - width / 2 - 6, card.x + card.w / 2 - width / 2);
        const y = Math.min(field.top - height / 2 - 6, card.y + card.h / 2 + height / 2 + 9);
        this.port.rect(this.port.hud, 'V11StatusTooltip', x, y, width, height,
            new Color(17, 26, 35, 248), C.gold);
        page.forEach((line, i) => this.port.label(this.port.hud,
            'V11StatusTooltipLine_' + i, line, x, y + height / 2 - 20 - i * 20,
            width - 20, 19, 12, i === 0 && this.statusDetailPage === 0 ? C.gold : C.text));
        if (pages > 1) {
            this.port.button('V11StatusPrev', '上一页', x - width / 2 + 55, y - height / 2 + 18,
                90, () => { this.statusDetailPage--; this.port.render({ preserveMap: true }); }, this.statusDetailPage > 0);
            this.port.label(this.port.hud, 'V11StatusPage', (this.statusDetailPage + 1) + '/' + pages,
                x, y - height / 2 + 18, 60, 22, 11, C.muted);
            this.port.button('V11StatusNext', '下一页', x + width / 2 - 55, y - height / 2 + 18,
                90, () => { this.statusDetailPage++; this.port.render({ preserveMap: true }); }, this.statusDetailPage + 1 < pages);
        }
    }
    private scrollDetails(delta: number): void {
        this.detailOffset = Math.max(0, this.detailOffset + delta);
        this.port.render({ preserveMap: true });
    }
    private attachDetailSwipe(n: Node): void {
        let start: { x: number; y: number } | null = null;
        n.on(Node.EventType.TOUCH_START, (event: any) => { start = this.port.local(event); }, this);
        n.on(Node.EventType.TOUCH_CANCEL, () => { start = null; }, this);
        n.on(Node.EventType.TOUCH_END, (event: any) => {
            const end = this.port.local(event);
            if (start && end && Math.abs(end.y - start.y) > 22 &&
                Math.abs(end.y - start.y) > Math.abs(end.x - start.x)) {
                this.scrollDetails(end.y > start.y ? 3 : -3);
            }
            start = null;
        }, this);
    }
    private renderDetails(owner: string, lines: readonly string[], deployment: boolean): void {
        const layout = this.port.metrics!, x = layout.panel.x, w = layout.panel.w;
        const top = layout.detailTop;
        const bottom = deployment ? layout.deployDetailBottom : layout.combatDetailBottom;
        if (owner !== this.detailOwner) { this.detailOwner = owner; this.detailOffset = 0; }
        const expanded = lines.flatMap(line => wrapTacticalTextV11(line, w - 54, 11));
        const overflowing = expanded.length > tacticalDetailWindowV11(expanded, 0, top, bottom, 21).count;
        const contentTop = overflowing ? top - 30 : top;
        const window = tacticalDetailWindowV11(expanded, this.detailOffset, contentTop, bottom, 21);
        this.detailOffset = window.offset;
        const zone = this.port.rect(this.port.hud, 'V11DetailScrollZone', x, (top + bottom) / 2,
            w - 20, Math.max(24, top - bottom), new Color(0, 0, 0, 0));
        this.attachDetailSwipe(zone);
        window.lines.forEach((line, i) => {
            const n = this.port.label(this.port.hud, 'V11Detail_' + i, line, x,
                contentTop - 12 - i * 21, w - 48, 20, 11, this.detailOffset === 0 && i === 0 ? C.gold : C.text);
            this.attachDetailSwipe(n);
        });
        if (window.hasPrevious || window.hasNext) {
            this.port.button('V11DetailPrev', '上页', x - w / 2 + 45, top - 16, 70,
                () => this.scrollDetails(-window.count), window.hasPrevious);
            this.port.button('V11DetailNext', '下页', x + w / 2 - 45, top - 16, 70,
                () => this.scrollDetails(window.count), window.hasNext);
            this.port.label(this.port.hud, 'V11DetailPage', (window.offset + 1) + '–' +
                (window.offset + window.lines.length) + '/' + expanded.length,
                x, top - 16, 100, 20, 11, C.muted);
        }
    }
    private renderObjectInfo(_x: number, _w: number, objectId: string): void {
        const object = this.port.readModel?.interactables.find(o => o.id === objectId) ??
            (this.port.host?.getPhase() === 'deployment' ? this.port.host.getInteractables().find(o => o.id === objectId) : undefined);
        if (!object) return;
        const lines = [object.name, '位置 (' + object.position.x + ',' + object.position.y + ')',
            object.completed ? '状态：已调查' : '状态：可交互',
            ...object.actions.map(a => a.name + ' · 距离 ' + a.range + ' 格'),
            ...object.actions.map(a => a.description)];
        this.renderDetails('object:' + objectId, lines, (this.port.readModel?.phase ?? this.port.host?.getPhase()) === 'deployment');
    }
    unitDetailLines(id: string, deployment: boolean): readonly string[] {
        if (!deployment && this.port.readModel && this.port.host)
            return formatBattleReadModelUnitDetailLinesV11(this.port.readModel, this.port.host.basePack, id);
        return this.port.host ? formatUnitDetailLinesV11(this.port.host, id, deployment) : [];
    }
    private renderInfo(_x: number, _w: number, id: string, deployment: boolean): void {
        this.renderDetails('unit:' + id + ':' + (deployment ? 'deploy' : 'combat'),
            this.unitDetailLines(id, deployment), deployment);
    }
}
