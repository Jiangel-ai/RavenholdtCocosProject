/** DeploymentController: extracted P4/P5 presentation/interaction logic.
 * Depends only on the explicit view port, not on the concrete facade class.
 * Gameplay decisions still use TacticalPlaytestControllerV11 / DeploymentSessionV11. */
import { Node } from 'cc';
import { C } from '../common/TacticalUITheme';
import type { TacticalFeaturePort, DeployDragV11 } from '../core/TacticalFeaturePort';
import type { GridTileV11 } from '../../Battle/Engine/V11/GridPathfinder';
import { title, equal } from '../common/TacticalSharedFormatters';
import { createDeploymentUIState } from '../core/TacticalViewState';

export class DeploymentController {
    /** Phase-local UI preferences; hero positions and skill slots stay authoritative. */
    readonly state = Object.assign(createDeploymentUIState(), { filterGroupIndex: 0 });
    /** The only active deployment drag. Not serialized or shared with battle UI. */
    drag: DeployDragV11 | null = null;
    private benchDropVisual: Node | null = null;
    constructor(private readonly port: TacticalFeaturePort) {}
    /** Rebind starts a fresh deployment editing session; never keep a stale gesture. */
    reset(): void {
        this.port.cancelDeployDrag();
        Object.assign(this.state, createDeploymentUIState(), { filterGroupIndex: 0 });
        this.drag = null;
    }
    attachDeployDrag(n: Node, data: {
        kind: 'hero' | 'skill'; heroId: string; skillId?: string;
        slot?: number; from: 'roster' | 'map' | 'slot' | 'library';
    }, onTap: () => void): void {
        n.on(Node.EventType.TOUCH_START, (event: any) => {
            if ((event?.getAllTouches?.().length || 1) > 1) {
                this.port.cancelDeployDrag(); return;
            }
            const p = this.port.local(event);
            if (!p) return;
            this.port.cancelDeployDrag();
            this.port.cancelMapPan();
            this.port.deployDrag = { ...data, onTap, start: p, last: p, moved: false, ghost: null,
                pointerId: typeof event?.getID === 'function' ? event.getID() : null };
            if (!this.port.captureDrag(event)) {
                // Another gesture owns the pointer; never leave an orphan drag.
                this.port.deployDrag = null;
            }
        }, this.port);
        // Capture source-node movement as well as scene-wide pointer movement: a
        // nested UITransform/Canvas can prevent the global listener from seeing MOVE.
        n.on(Node.EventType.TOUCH_MOVE, (event: any) => this.moveDeployDrag(event), this.port);
        n.on(Node.EventType.TOUCH_END, (event: any) => {
            if (!this.acceptsDragPointer(event)) return;
            this.moveDeployDrag(event); // release may be the only displacement event
            this.port.endDeployDrag(event); // exactly once; subsequent events see null
        }, this.port);
        n.on(Node.EventType.TOUCH_CANCEL, (event: any) => {
            const drag = this.port.deployDrag;
            if (!drag) return;
            if (!event) { this.port.cancelDeployDrag(); return; }
            if (!this.acceptsDragPointer(event)) return;
            // Cocos Creator emits a source-node TOUCH_CANCEL when the pointer is
            // released OUTSIDE the source (a normal roster/map drag-and-drop).
            // Defer this fallback one microtask so global TOUCH_END can commit
            // first, or global TOUCH_CANCEL can cancel a genuine interruption.
            this.moveDeployDrag(event);
            const pending = this.port.deployDrag;
            Promise.resolve().then(() => {
                if (!pending || this.port.deployDrag !== pending) return;
                if (pending.moved) this.port.endDeployDrag(null);
                else this.port.cancelDeployDrag();
            });
        }, this.port);
    }

    private acceptsDragPointer(event: any): boolean {
        const drag = this.port.deployDrag;
        return !!drag && (drag.pointerId == null || typeof event?.getID !== 'function' ||
            event.getID() === drag.pointerId);
    }

    moveDeployDrag(event: any): void {
        const drag = this.port.deployDrag;
        if (!drag || !this.acceptsDragPointer(event)) return;
        if ((event?.getAllTouches?.().length || 1) > 1) {
            this.port.cancelDeployDrag(); return;
        }
        const p = this.port.local(event);
        if (!p) return;
        drag.last = p;
        if (!drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) >= 12) {
            drag.moved = true;
            const ghost = this.port.rect(this.port.hud, 'V11DeployGhost', p.x, p.y, 108, 40, C.gold, C.text);
            this.port.label(ghost, 'V11DeployGhostLabel',
                drag.kind === 'hero' ? this.port.host!.getName(drag.heroId) : title(drag.skillId || ''),
                0, 0, 102, 34, 12, C.bg);
            drag.ghost = ghost;
        }
        drag.ghost?.setPosition(p.x, p.y);
        // Compact: a dragged deployed hero exposes a temporary full-rect bench target.
        // Do not rerender while the pointer is captured: one release still means one commit.
        if (drag.kind === 'hero' && drag.from === 'map' && this.port.deployLayout?.compact &&
            !this.port.rosterDrawerOpen && drag.moved && !this.benchDropVisual) {
            const l = this.port.deployLayout, r = l.roster;
            this.port.deployRosterRect.x = r.x; this.port.deployRosterRect.y = r.y;
            this.port.deployRosterRect.w = r.w; this.port.deployRosterRect.h = r.h;
            this.benchDropVisual = this.port.rect(this.port.hud, 'V12AutoBenchDrop',
                r.x, r.y, r.w, r.h, C.panel, C.gold);
            this.port.label(this.benchDropVisual, 'V12AutoBenchHint', '拖入此处撤下英雄', 0, 0,
                r.w - 20, 40, 14, C.gold);
            // Ensure temporary target never steals the dragged pointer's release.
            this.benchDropVisual.active = true;
        }
    }

    endDeployDrag(event: any): void {
        const drag = this.port.deployDrag;
        if (!drag || (event && !this.acceptsDragPointer(event))) return;
        const p = this.port.local(event) || drag.last;
        // A release over another node can skip the final MOVE event entirely.
        if (!drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) >= 12)
            drag.moved = true;
        const wasMoved = drag.moved;
        const onTap = drag.onTap;
        drag.ghost?.destroy();
        this.benchDropVisual?.destroy(); this.benchDropVisual = null;
        this.port.deployDrag = null;
        if (!this.port.panController.isActive) this.port.releaseDragCapture();
        if (!wasMoved) { onTap(); return; }
        this.port.dropDeploy(drag, p);
    }

    cancelDeployDrag(): void {
        this.port.deployDrag?.ghost?.destroy();
        this.benchDropVisual?.destroy(); this.benchDropVisual = null;
        this.port.deployDrag = null;
        if (!this.port.panController.isActive) this.port.releaseDragCapture();
    }

    dropDeploy(drag: DeployDragV11, p: { x: number; y: number }): void {
        const host = this.port.host!;
        const tile = this.port.gridAt(p);
        try {
            if (drag.kind === 'hero') {
                const overRoster = this.port.inside(p, this.port.deployRosterRect);
                const allowed = !!tile && host.deployment.allowedTiles.some(t => equal(t, tile));
                if (drag.from === 'roster') {
                    if (allowed) {
                        host.deployment.place(drag.heroId, tile!);
                        this.port.deploySelectedHeroId = drag.heroId;
                        this.port.notice = '已上阵 ' + host.getName(drag.heroId);
                    } else if (overRoster) {
                        this.port.notice = host.getName(drag.heroId) + ' 仍在候选栏';
                    } else this.port.notice = '请拖到蓝色布阵格（或拖回候选栏）';
                } else {
                    if (overRoster) {
                        host.deployment.bench(drag.heroId);
                        this.port.notice = '已撤下 ' + host.getName(drag.heroId);
                    } else if (allowed) {
                        host.deployment.place(drag.heroId, tile!);
                        this.port.notice = '已移动 ' + host.getName(drag.heroId);
                    } else this.port.notice = '请拖到布阵格或候选栏';
                }
            } else {
                const slot = this.port.deploySlotRects.findIndex(r => this.port.inside(p, r));
                const overLibrary = this.port.inside(p, this.port.deployLibraryRect);
                if (drag.from === 'library') {
                    if (slot >= 0) {
                        host.deployment.equip(drag.heroId, drag.skillId!, slot);
                        this.port.notice = '已装备 ' + title(drag.skillId!);
                    } else this.port.notice = '请拖到技能框';
                } else if (overLibrary) {
                    host.deployment.unequip(drag.heroId, drag.slot!);
                    this.port.notice = '已卸下技能';
                } else if (slot >= 0) {
                    host.deployment.equip(drag.heroId, drag.skillId!, slot);
                    this.port.notice = '已交换技能';
                } else this.port.notice = '请拖到技能框或可选技能区';
            }
        } catch (error) {
            this.port.notice = String(error).includes('deployment_capacity')
                ? '最多上阵 ' + host.deployment.maxUnits + ' 人：请先撤下一人'
                : '未修改：' + String(error);
        }
        this.port.render();
    }

    tapDeploymentTile(tile: GridTileV11): void {
        const host = this.port.host!;
        // Tap only selects an existing occupant. Never call place()/bench() here:
        // deployment, swap and withdrawal require a real drag ending on release.
        const occupant = host.deployment.list().find(h => h.position && equal(h.position, tile));
        if (occupant) { this.port.selectDeploymentHero(occupant.instanceId); return; }
        this.port.notice = '按住候选英雄头像拖进蓝色格上阵；拖动地图英雄换位，拖回候选区撤下';
        this.port.render();
    }

    selectDeploymentHero(id: string): void {
        const host = this.port.host!;
        this.port.deploySelectedHeroId = id;
        const hero = host.deployment.list().find(h => h.instanceId === id);
        this.port.notice = hero
            ? (hero.position ? '已选中 ' : '已选中候选 ') + host.getName(id) + '：点击查看配置，按住头像拖入蓝色格上阵'
            : host.getName(id) + '：敌方单位信息';
        this.port.render();
    }

    equipDeploySkill(heroId: string, skillId: string): void {
        const host = this.port.host!;
        const hero = host.deployment.get(heroId);
        const slot = hero.skills.findIndex(s => s === null);
        if (slot < 0) { this.port.notice = '技能框已满：先点已装备技能卸下'; this.port.render(); return; }
        try { host.deployment.equip(heroId, skillId, slot); this.port.notice = '已装备 ' + title(skillId); }
        catch (error) { this.port.notice = '未修改：' + String(error); }
        this.port.render();
    }

    unequipDeploySkill(heroId: string, slot: number): void {
        try { this.port.host!.deployment.unequip(heroId, slot); this.port.notice = '已卸下技能'; }
        catch (error) { this.port.notice = '未修改：' + String(error); }
        this.port.render();
    }

    benchDeployHero(heroId: string): void {
        try {
            this.port.host!.deployment.bench(heroId);
            this.port.notice = '已撤下 ' + this.port.host!.getName(heroId);
        } catch (error) { this.port.notice = '未修改：' + String(error); }
        this.port.render();
    }

    startDeploymentBattle(): void {
        const host = this.port.host!;
        const session = this.port.session;
        if (session) {
            void session.startBattle().then(() => {
                this.port.deploySelectedHeroId = null;
                this.port.notice = '战斗开始：可自由选择未待机英灵';
                this.port.render();
            }).catch(error => { this.port.notice = String(error); this.port.render(); });
            return;
        }
        try {
            host.startBattle();
            this.port.deploySelectedHeroId = null;
            this.port.notice = '战斗开始：可自由选择未待机英灵';
        } catch (error) { this.port.notice = String(error); }
        this.port.render();
    }
}
