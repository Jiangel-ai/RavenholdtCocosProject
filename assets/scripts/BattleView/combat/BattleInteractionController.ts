/** BattleInteractionController: battle commands are expressed only as BattleIntent
 * and submitted through BattleSessionPort. The legacy host is retained solely for
 * deployment/static content metadata while that flow remains on its own API. */
import type { TacticalFeaturePort } from '../core/TacticalFeaturePort';
import type { GridTileV11 } from '../../Battle/Engine/V11/GridPathfinder';
import { skillRangeTilesV11 } from '../TacticalCombatPresentationV11';
import type { SkillDefinitionV11, AreaDirectionV11 } from '../../Battle/Engine/V11/Contracts';
import type { BattleIntent, BattlePreview, BattleTarget } from '../../Battle/Session/contracts/BattleSessionTypes';
import { title, equal } from '../common/TacticalSharedFormatters';
import { createBattleInteractionState } from '../core/TacticalViewState';

export class BattleInteractionController {
    readonly state = createBattleInteractionState();
    private previewGeneration = 0;
    private lastUnitTap: string | null = null;
    private disposed = false;
    constructor(private readonly port: TacticalFeaturePort) {}

    private get model() { return this.port.readModel; }
    private unit(id: string) { return this.model?.units.find(row => row.unitId === id) ?? null; }
    private getName(id: string): string { return this.unit(id)?.displayName ?? id; }
    private canControl(id: string): boolean { return !!this.unit(id)?.canControl; }
    private get activeUnitId(): string | null { return this.model?.activeUnitId ?? null; }
    private get phase() { return this.model?.phase ?? this.port.host?.getPhase() ?? 'deployment'; }
    private getInteractables() { return this.model?.interactables ?? []; }
    private getSkills(unitId: string): SkillDefinitionV11[] {
        const host = this.port.host, unit = this.unit(unitId);
        if (!host || !unit) return [];
        const rows = unit.skills.filter(row => row.isEquipped && !row.isPassive);
        return rows.flatMap(row => {
            const definition = host.basePack.skills.find(skill => skill.id === row.skillId);
            return definition ? [{ ...definition, targeting: { ...definition.targeting, maxRange: row.targeting.maxRange } }] : [];
        });
    }
    private getSkill(unitId: string, skillId: string): SkillDefinitionV11 | null {
        return this.getSkills(unitId).find(skill => skill.id === skillId) ?? null;
    }
    private getReachable(unitId: string) {
        const unit = this.unit(unitId);
        return unit ? (unit.canControl ? unit.reachableTiles : unit.inspectionReachableTiles) : [];
    }
    private intent(kind: 'cast' | 'wait' | 'move' | 'continue' | 'interact', unitId: string,
        options: { destination?: GridTileV11; skillId?: string; target?: BattleTarget;
            autoApproach?: boolean; objectId?: string; interactionActionId?: string }): BattleIntent {
        if (kind === 'cast') return { kind, unitId, skillId: options.skillId || '',
            ...(options.target ? { target: options.target } : {}),
            ...(options.destination ? { destination: options.destination } : {}),
            ...(options.autoApproach ? { autoApproach: true } : {}) };
        if (kind === 'move') return { kind, unitId, destination: options.destination! };
        if (kind === 'interact') return { kind, unitId, objectId: options.objectId || '',
            interactionActionId: options.interactionActionId || '',
            ...(options.destination ? { destination: options.destination } : {}),
            ...(options.autoApproach ? { autoApproach: true } : {}) };
        return { kind, unitId };
    }

    /** A new authority invalidates every provisional target and preview token. */
    reset(): void { this.lastUnitTap = null; this.clearDraft(); Object.assign(this.state, createBattleInteractionState()); }

    private cancelPendingPreview(): void {
        this.previewGeneration++;
        const pending = this.port.pending;
        if (pending) {
            try { this.port.session?.cancelPreview(pending.previewId); } catch { /* session may already be disposed */ }
        }
        this.port.pending = null;
    }

    private async requestPreview(kind: 'cast' | 'wait' | 'move' | 'continue' | 'interact', options: {
        destination?: GridTileV11; skillId?: string;
        target?: BattleTarget; autoApproach?: boolean; objectId?: string; interactionActionId?: string;
    } = {}): Promise<BattlePreview | null> {
        const unitId = this.port.selectedHeroId;
        const session = this.port.session;
        if (!unitId || !session) {
            this.port.notice = '战斗会话尚未就绪'; this.port.render(); return null;
        }
        this.cancelPendingPreview();
        const requestId = this.previewGeneration;
        this.port.setCommandBusy(true);
        try {
            const preview = await session.preview(this.intent(kind, unitId, {
                ...options, destination: options.destination || this.port.tempTile || undefined,
            }));
            if (this.disposed || requestId !== this.previewGeneration) {
                session.cancelPreview(preview.previewId);
                return null;
            }
            this.port.setCommandBusy(false);
            this.port.pending = preview;
            this.port.menuTargetId = null;
            if (this.port.detailUnitId !== this.lastUnitTap || !this.lastUnitTap) this.port.dismissContextDetails();
            this.port.selectedInteractionActionId = kind === 'interact' ? options.interactionActionId || null : null;
            if (preview.valid && preview.destination) this.port.tempTile = { ...preview.destination };
            this.port.notice = preview.description + (preview.valid ? '；右侧确认执行，再次点击单位查看详情' : '');
            this.port.render();
            return preview;
        } catch (error) {
            if (requestId === this.previewGeneration) {
                this.port.setCommandBusy(false);
                this.port.notice = '预演失败：' + String(error);
                this.port.render();
            }
            return null;
        }
    }

    tapArmedTarget(id: string): boolean {
        const actorId = this.port.selectedHeroId;
        const actor = actorId ? this.unit(actorId) : null;
        const unit = this.unit(id);
        if (!actorId || !actor?.canControl || !unit) return false;
        if (this.port.selectedInteractionActionId) {
            const object = this.getInteractables().find(row => row.attachedUnitId === id &&
                row.actions.some(action => action.id === this.port.selectedInteractionActionId && !action.completed));
            if (object) {
                if (this.port.pending?.valid && this.port.pending.kind === 'interact' &&
                    this.port.pending.objectId === object.id &&
                    this.port.pending.interactionActionId === this.port.selectedInteractionActionId) {
                    this.openUnitDetails(id); return true;
                }
                this.port.preview('interact', { objectId: object.id,
                    interactionActionId: this.port.selectedInteractionActionId, autoApproach: true });
            } else {
                this.port.notice = '当前交互不能作用于此目标，请选择对应目标或重新选择操作';
                this.port.render();
            }
            return true;
        }
        const skillId = this.port.selectedSkillId ||
            (this.port.pending?.kind === 'cast' ? this.port.pending.skillId : null);
        const skill = skillId ? this.getSkill(actorId, skillId) : null;
        if (!skill) return false;
        if (skill.targeting.mode === 'tile') { this.port.tapTile(unit.position); return true; }
        const sameTeam = actor.teamId === unit.teamId;
        const allowed = skill.targeting.team === 'any' ||
            (skill.targeting.team === 'enemy' && !sameTeam) ||
            ((skill.targeting.team === 'ally' || skill.targeting.team === 'friendly') && sameTeam) ||
            (skill.targeting.team === 'self' && actor.unitId === id);
        if (!allowed || (skill.targeting.mode === 'self' && actor.unitId !== id)) {
            this.port.notice = '目标不符合「' + title(skill.id) + '」的释放条件';
            this.port.render(); return true;
        }
        const samePreview = this.port.pending?.valid && this.port.pending.kind === 'cast' &&
            this.port.pending.skillId === skill.id &&
            (skill.targeting.mode === 'self' ? !this.port.pending.target :
                this.port.pending.target?.kind === 'unit' && this.port.pending.target.unitId === id);
        if (samePreview) { this.openUnitDetails(id); return true; }
        this.port.inspectedId = id;
        this.port.preview('cast', { skillId: skill.id,
            ...(skill.targeting.mode === 'self' ? {} :
                { target: { kind: 'unit' as const, unitId: id }, autoApproach: true }) });
        return true;
    }

    private openUnitDetails(id: string): void {
        this.port.detailUnitId = id; this.port.detailObjectId = null;
        this.port.detailDisplayMode = 'dynamic'; this.port.detailOffset = 0; this.port.statusPopover = null;
        this.port.notice = '已展开 ' + this.getName(id) + ' 的完整属性；确认按钮执行预演';
        this.port.render({ preserveMap: true });
    }
    tapUnit(id: string): void {
        if (this.phase === 'deployment') { this.port.selectDeploymentHero(id); return; }
        const unit = this.unit(id);
        if (!unit) return;
        const repeated = this.lastUnitTap === id;
        this.lastUnitTap = id;
        if (repeated) { this.openUnitDetails(id); return; }
        if (this.port.tapArmedTarget(id)) return;
        if (unit.teamId === (this.port.host?.playerTeamId ?? 'player')) {
            this.port.rangePreviewUnitId = id;
            const sameHero = this.port.selectedHeroId === id;
            this.port.inspectedId = id; this.port.inspectedObjectId = null;
            if (unit.canControl) {
                if (!sameHero) {
                    this.port.clearDraft(); this.port.dismissContextDetails();
                    this.port.selectedHeroId = id; this.lastUnitTap = id;
                    this.port.notice = '已选中 ' + this.getName(id) + '：点击可达格临时移动，再次点击查看详情';
                } else this.port.notice = '已选中 ' + this.getName(id) + '：再次点击查看详情';
            } else {
                this.port.notice = '当前英雄不可行动；再次点击查看属性';
            }
            this.port.render(); return;
        }
        if (!this.port.selectedHeroId || !this.canControl(this.port.selectedHeroId)) { this.port.inspectedId=id; this.port.notice="再次点击查看敌方详情"; this.port.render(); return; }
        this.port.rangePreviewUnitId = this.port.selectedHeroId;
        this.port.inspectedId = id; this.port.inspectedObjectId = null; this.port.dismissContextDetails();
        const interactions = this.getInteractables().filter(o => o.attachedUnitId === id &&
            o.actions.some(a => !a.completed));
        if (interactions.length) {
            this.port.menuTargetId = id; this.cancelPendingPreview();
            this.port.menuOriginTile = this.port.tempTile ? { ...this.port.tempTile } : null;
            this.port.hoveredInteractionKey = null;
            this.port.notice = '选择「攻击」或「交互」，然后查看预测'; this.port.render(); return;
        }
        const skillId = this.unit(this.port.selectedHeroId)?.basicAttackSkillId;
        if (!skillId) { this.port.notice = '未装备普攻，请先选择可用技能'; this.port.render(); return; }
        this.port.menuTargetId = null;
        this.port.preview('cast', { skillId, target: { kind: 'unit', unitId: id }, autoApproach: true });
    }

    tapObject(objectId: string): void {
        this.lastUnitTap = null;
        const object = this.getInteractables().find(row => row.id === objectId);
        if (!object) return;
        if (this.phase === 'deployment' || !this.port.selectedHeroId || !this.canControl(this.port.selectedHeroId)) {
            this.port.inspectedObjectId = objectId; this.port.inspectedId = null; this.port.menuTargetId = null;
            this.port.detailObjectId = objectId; this.port.detailUnitId = null; this.port.statusPopover = null;
            this.port.notice = object.name + '：点击可查看交互信息'; this.port.render(); return;
        }
        this.port.dismissContextDetails();
        this.port.inspectedObjectId = objectId; this.port.inspectedId = null; this.port.menuTargetId = null;
        this.port.menuOriginTile = this.port.tempTile ? { ...this.port.tempTile } : null;
        this.port.hoveredInteractionKey = null;
        const armedSkillId = this.port.selectedSkillId ||
            (this.port.pending?.kind === 'cast' ? this.port.pending.skillId : null);
        if (armedSkillId) {
            this.port.inspectedObjectId = null;
            const armed = this.getSkill(this.port.selectedHeroId, armedSkillId);
            if (armed?.targeting.mode === 'tile') { this.port.tapTile(object.position); return; }
            this.port.notice = '已选择「' + title(armedSkillId) + '」，此对象不是合法技能目标';
            this.port.render(); return;
        }
        if (this.port.selectedInteractionActionId) {
            const action = object.actions.find(row => row.id === this.port.selectedInteractionActionId && !row.completed);
            if (!action) {
                this.port.inspectedObjectId = null;
                this.port.notice = '当前交互不能作用于此对象'; this.port.render(); return;
            }
            if (this.port.pending?.valid && this.port.pending.kind === 'interact' &&
                this.port.pending.objectId === objectId && this.port.pending.interactionActionId === action.id) {
                this.port.confirm(); return;
            }
            this.port.preview('interact', { objectId, interactionActionId: action.id, autoApproach: true });
            return;
        }
        if (this.port.pending?.valid && this.port.pending.kind === 'interact' && this.port.pending.objectId === objectId) {
            this.port.confirm(); return;
        }
        const available = object.actions.filter(action => !action.completed);
        if (available.length === 1) {
            this.port.preview('interact', { objectId, interactionActionId: available[0].id, autoApproach: true });
        } else { this.port.notice = available.length ? '选择交互操作' : '交互已完成'; this.port.render(); }
    }

    tapTile(tile: GridTileV11): void {
        this.lastUnitTap = null;
        if (this.phase === 'deployment') { this.port.tapDeploymentTile(tile); return; }
        this.port.dismissContextDetails();
        const unit = this.port.selectedHeroId ? this.unit(this.port.selectedHeroId) : null;
        const skill = this.port.selectedHeroId && this.port.selectedSkillId
            ? this.getSkill(this.port.selectedHeroId, this.port.selectedSkillId) : null;
        if (skill?.targeting.mode === 'tile' && this.port.selectedHeroId && unit?.canControl) {
            const map = this.model?.map;
            const origin = this.port.tempTile || unit.position;
            const legal = !!map && skillRangeTilesV11(origin, skill, map.width, map.height)
                .some(candidate => equal(candidate, tile));
            if (legal) {
                if (this.port.pending?.valid && this.port.pending.skillId === skill.id &&
                    this.port.pending.target?.kind === 'tile' && this.port.pending.target.x === tile.x &&
                    this.port.pending.target.y === tile.y &&
                    (!skill.area || skill.area.shape === 'diamond' ||
                        this.port.pending.target.direction === this.port.aimDirection)) {
                    this.port.confirm(); return;
                }
                const changed = !this.port.aimTile || !equal(this.port.aimTile, tile);
                this.port.aimTile = { ...tile }; this.port.terrainInspectTile = null;
                if (changed) this.port.aimDirection = null;
                if (skill.area && skill.area.shape !== 'diamond' && !this.port.aimDirection) {
                    this.cancelPendingPreview();
                    this.port.notice = '释放位置已选：请选择北/东/南/西方向，随后查看完整预测';
                    this.port.render(); return;
                }
                this.port.preview('cast', { skillId: skill.id,
                    target: { kind: 'tile', x: tile.x, y: tile.y,
                        ...(this.port.aimDirection ? { direction: this.port.aimDirection } : {}) } });
                return;
            }
        }
        if (this.port.selectedHeroId && unit?.canControl &&
            unit.reachableTiles.some(row => equal(row.destination, tile))) {
            this.port.tempTile = { ...tile }; this.cancelPendingPreview();
            this.port.selectedSkillId = null; this.port.selectedInteractionActionId = null;
            this.port.menuTargetId = null; this.port.inspectedObjectId = null; this.port.inspectedId = null;
            this.port.aimTile = null; this.port.aimDirection = null; this.port.terrainInspectTile = null;
            this.port.menuOriginTile = null; this.port.hoveredInteractionKey = null;
            this.port.notice = '临时移动至 (' + tile.x + ',' + tile.y + ')：已取消原技能/互动选择，尚未提交';
        } else if (this.port.selectedHeroId && (skill?.targeting.mode !== 'tile' &&
            (!!this.port.selectedSkillId || this.port.pending?.kind === 'cast' ||
                !!this.port.selectedInteractionActionId || !!this.port.menuTargetId))) {
            this.port.clearDraft(); this.port.selectedHeroId = this.activeUnitId;
            this.port.inspectedId = null; this.port.inspectedObjectId = null; this.port.terrainInspectTile = null;
            this.port.rangePreviewUnitId = this.port.selectedHeroId;
            this.port.notice = '已取消技能/交互选择与临时移动，零消耗';
        } else if ((!this.port.selectedHeroId && !this.activeUnitId) ||
            this.model?.terrains.some(terrain => equal(terrain.position, tile)) ||
            this.port.pending?.forecast?.terrain.some(change => change.x === tile.x && change.y === tile.y)) {
            this.port.terrainInspectTile = { ...tile };
            this.port.notice = '地形详情已在右上角显示；点击其他目标继续规划';
        } else {
            this.port.clearDraft(); this.port.selectedHeroId = this.activeUnitId;
            this.port.inspectedId = null; this.port.inspectedObjectId = null; this.port.terrainInspectTile = null;
            this.port.rangePreviewUnitId = this.port.selectedHeroId;
            this.port.notice = '已取消临时移动及选择，零消耗';
        }
        this.port.render();
    }

    clearDraft(): void {
        this.lastUnitTap = null;
        this.cancelPendingPreview();
        this.port.tempTile = null; this.port.selectedSkillId = null;
        this.port.selectedInteractionActionId = null;
        this.port.menuTargetId = null; this.port.aimTile = null; this.port.aimDirection = null;
        this.port.menuOriginTile = null; this.port.hoveredInteractionKey = null;
    }

    preview(kind: 'cast' | 'wait' | 'move' | 'continue' | 'interact', options: {
        destination?: GridTileV11; skillId?: string;
        target?: { kind: 'unit'; unitId: string } | { kind: 'tile'; x: number; y: number; direction?: AreaDirectionV11 };
        autoApproach?: boolean; objectId?: string; interactionActionId?: string;
    } = {}): void {
        void this.requestPreview(kind, options);
    }

    tapSkill(skill: SkillDefinitionV11): void {
        this.lastUnitTap = null;
        if (!this.port.selectedHeroId) return;
        if (this.port.selectedSkillId === skill.id && !this.port.pending) {
            this.port.selectedSkillId = null; this.port.aimTile = null; this.port.aimDirection = null;
            this.port.notice = '已收起技能范围'; this.port.render(); return;
        }
        this.port.selectedSkillId = skill.id; this.port.selectedInteractionActionId = null;
        this.port.menuTargetId = null; this.port.inspectedObjectId = null; this.cancelPendingPreview();
        this.port.aimTile = null; this.port.menuOriginTile = null; this.port.hoveredInteractionKey = null;
        this.port.aimDirection = null; this.port.terrainInspectTile = null;
        this.port.dismissContextDetails();
        if (skill.targeting.mode === 'self') this.port.preview('cast', { skillId: skill.id });
        else { this.port.notice = '已选 ' + title(skill.id) + '：范围已显示，点击合法目标查看预测'; this.port.render(); }
    }

    chooseAimDirection(direction: AreaDirectionV11): void {
        if (!this.port.aimTile || !this.port.selectedSkillId) return;
        this.port.aimDirection = direction;
        this.port.preview('cast', { skillId: this.port.selectedSkillId,
            target: { kind: 'tile', ...this.port.aimTile, direction } });
    }

    private async commitPreview(preview: BattlePreview): Promise<void> {
        const session = this.port.session;
        if (!session || this.port.commandBusy) return;
        if (!preview.valid) { this.port.notice = '无法确认：' + preview.description; this.port.render(); return; }
        this.port.setCommandBusy(true);
        try {
            if (this.port.onlineIntent) {
                const options = { destination: preview.destination, skillId: preview.skillId,
                    target: preview.target, objectId: preview.objectId, interactionActionId: preview.interactionActionId };
                this.port.clearDraft(); this.port.dismissContextDetails();
                this.port.onlineIntent({ type: 'act', unitId: preview.unitId, kind: preview.kind, options });
                this.port.setCommandBusy(false); return;
            }
            const receipt = await session.commit(preview.previewId);
            this.port.setCommandBusy(false);
            this.port.pending = null;
            this.port.notice = receipt.accepted ? '已提交：' + preview.description :
                (receipt.status === 'stale' ? '战斗状态已变化，请重新规划' : '行动未提交：' + (receipt.reasonCode || preview.description));
            this.port.clearDraft(); this.port.dismissContextDetails();
            const next = receipt.readModel;
            const selected = next.activeUnitId || (next.units.find(unit => unit.unitId === preview.unitId && unit.activationStatus === 'ready')?.unitId ?? null);
            this.port.selectedHeroId = selected;
            this.port.rangePreviewUnitId = selected;
            this.port.render();
        } catch (error) {
            this.port.setCommandBusy(false);
            this.port.notice = '提交失败：' + String(error);
            this.port.render();
        }
    }

    confirm(): void {
        this.lastUnitTap = null;
        if (this.port.commandBusy) return;
        const pending = this.port.pending;
        if (pending?.valid) { void this.commitPreview(pending); return; }
        const unitId = this.port.selectedHeroId;
        if (!unitId || !this.port.tempTile || !this.port.session) {
            this.port.notice = '没有可确认的行动'; this.port.render(); return;
        }
        // A direct movement confirmation is still previewed by V11 first, then committed
        // with the exact opaque token returned by SessionPort.
        void this.requestPreview('move', { destination: this.port.tempTile }).then(preview => {
            if (preview?.valid) void this.commitPreview(preview);
        });
    }

    endHero(): void {
        const unitId = this.port.selectedHeroId;
        const unit = unitId ? this.unit(unitId) : null;
        if (!unitId || !unit || this.port.commandBusy) return;
        if (this.port.tempTile) {
            if (unit.remainingActions > 0) {
                if (this.port.pending?.kind !== 'wait') { this.port.preview('wait'); return; }
                this.port.confirm(); return;
            }
            if (this.port.pending?.kind !== 'move') { this.port.preview('move'); return; }
            this.port.confirm(); return;
        }
        if (this.activeUnitId === unitId || unit.activationStatus === 'ready') {
            if (this.port.onlineIntent) {
                this.port.onlineIntent({ type: 'endHero', unitId });
                this.port.clearDraft(); this.port.selectedHeroId = null; this.port.rangePreviewUnitId = null;
                return;
            }
            const session = this.port.session;
            if (!session) return;
            this.port.setCommandBusy(true);
            void session.endActivation(unitId).then(receipt => {
                this.port.setCommandBusy(false);
                this.port.notice = receipt.accepted ? '英雄进入待机；技能/事件可重新激活待机英雄' :
                    '待机操作未提交：' + (receipt.reasonCode || '状态已变化');
                this.port.clearDraft(); this.port.selectedHeroId = null; this.port.rangePreviewUnitId = null;
                this.port.dismissContextDetails(); this.port.render();
            }).catch(error => {
                this.port.setCommandBusy(false); this.port.notice = '待机失败：' + String(error); this.port.render();
            });
        }
        this.port.render();
    }

    hoverInteraction(objectId: string, actionId: string): void {
        const host = this.port.host, heroId = this.port.selectedHeroId;
        if (!host || !heroId || !this.canControl(heroId) || !this.port.session) return;
        const key = objectId + ':' + actionId;
        if (this.port.hoveredInteractionKey === key) return;
        this.port.hoveredInteractionKey = key;
        const generation = ++this.previewGeneration;
        const intent = this.intent('interact', heroId, { objectId, interactionActionId: actionId,
            autoApproach: true, destination: this.port.menuOriginTile || undefined });
        void this.port.session.preview(intent).then(preview => {
            this.port.session?.cancelPreview(preview.previewId);
            if (generation !== this.previewGeneration) return;
            if (!preview.valid) {
                this.port.notice = '当前位置及可移动范围内无法执行该交互';
            } else {
                const committed = this.unit(heroId)?.position;
                const next = preview.destination && committed && equal(preview.destination, committed)
                    ? null : preview.destination ? { ...preview.destination } : null;
                this.port.tempTile = next;
                this.port.pending = null;
                this.port.notice = next ? '预览「' + actionId + '」的互动站位，尚未提交' :
                    '当前位置即可执行「' + actionId + '」，无需移动';
            }
            this.port.render();
        }).catch(error => {
            if (generation === this.previewGeneration) { this.port.notice = String(error); this.port.render(); }
        });
    }
}
