/** BattleHUD: extracted P4/P5 presentation/interaction logic.
 * Depends only on the explicit view port, not on the concrete facade class.
 * Gameplay decisions still use TacticalPlaytestControllerV11 / DeploymentSessionV11. */
import { Node, Color, UITransform, Graphics } from 'cc';
import { BattleArtCache, battleArtPath, heroArtId, registeredActorArt, skillArtPaths } from '../presentation/GothicBattleArt';
import { SkillPresentationRegistry } from '../presentation/SkillPresentationRegistry';
import { C } from '../common/TacticalUITheme';
import type { TacticalFeaturePort } from '../core/TacticalFeaturePort';
import { skillTargetToneV11 } from '../TacticalCombatPresentationV11';
import type { AreaDirectionV11 } from '../../Battle/Engine/V11/Contracts';
import { CARDINAL_DIRECTIONS_V11 } from '../../Battle/Engine/V11/SkillArea';
import type { TacticalPlaytestControllerV11 } from '../../Battle/Engine/V11/TacticalPlaytestController';
import { title } from '../common/TacticalSharedFormatters';
import { battleCommandDockV12 } from '../TacticalViewportV12';

export class BattleHUD {
    /** HUD pagination does not belong to the battle authority. */
    skillPage = 0;
    constructor(private readonly port: TacticalFeaturePort, private readonly art?: BattleArtCache, private readonly registry: () => SkillPresentationRegistry = () => new SkillPresentationRegistry()) {}
    private skillsFor(unitId: string, host: TacticalPlaytestControllerV11): ReturnType<TacticalPlaytestControllerV11['getSkills']> {
        const unit = this.port.readModel?.units.find(row => row.unitId === unitId);
        if (!unit) return [];
        return unit.skills.filter(row => row.isEquipped && !row.isPassive).flatMap(row => {
            const definition = host.basePack.skills.find(skill => skill.id === row.skillId);
            return definition ? [{ ...definition, targeting: { ...definition.targeting, maxRange: row.targeting.maxRange } }] : [];
        });
    }
    renderCombat(host: TacticalPlaytestControllerV11): void {
        const field = this.port.battlefield!;
        const model = this.port.readModel;
        if (!model) return;
        const activeUnit = this.port.selectedHeroId ? model.units.find(unit => unit.unitId === this.port.selectedHeroId) : null;
        const active = activeUnit?.canControl ? activeUnit.unitId : null;
        const focused = activeUnit ? activeUnit.unitId : model.activeUnitId;
        // Slim header: round/phase only. Save/load/restart/graphics live in gear drawer.
        this.port.rect(this.port.hud, 'V12BattleTopBar', (field.left + field.right) / 2,
            field.top - 29, field.right - field.left, 58, new Color(23, 19, 22, 225), C.border);
        if(this.art && field.right-field.left>=900){
            this.art.mount(this.port.hud,'HeaderVaultLeft',battleArtPath('ornament','vault'),field.left+25,field.top-29,38,38);
            this.art.mount(this.port.hud,'HeaderVaultRight',battleArtPath('ornament','vault'),field.left+Math.min(245,(field.right-field.left)*.32)-22,field.top-29,32,32);
        }
        const objectives=model.objective;
        const width=field.right-field.left;
        const leftW=Math.min(245,width*.32);
        const showZoom=width>=700;
        const rightW=showZoom?240:62;
        const roundLeft=field.left+leftW+6,roundRight=field.right-rightW;
        const turnLabel=model.turnMode==='alternating'?'敌我交替':'阵营回合';
        const phaseLabel=model.phase==='finished'?'战斗结束':model.expectedPickerTeamId && model.expectedPickerTeamId!==host.playerTeamId?'敌方行动':model.phase==='player'?'我方行动':'敌方行动';
        this.port.label(this.port.hud,'V12BattleObjective',objectives?.required?'撤离 '+objectives.escaped+'/'+objectives.required:'战斗目标',field.left+leftW/2,field.top-29,leftW-(width>=900?86:10),28,14,C.gold);
        this.port.label(this.port.hud,'V12BattleHeader',(host.basePack.contentVersion==='rh-v35-dev101-story-candidate-1'?'V3.5候选 · 第 ':'第 ')+model.round+(objectives?' / '+objectives.maxRounds:'')+' 回合 · '+phaseLabel+(width>=900?' · '+turnLabel:''),(roundLeft+roundRight)/2,field.top-29,Math.max(40,roundRight-roundLeft-8),28,16,C.text);
        // Compact screens retain pinch/wheel; reserve header room for gear and objectives.
        if(showZoom){
            const zoomY=field.top-29,zx=field.right-104;
            this.port.button('V12ZoomOut','－',zx-113,zoomY,42,()=>this.port.setMapZoom(this.port.mapZoom-.1));
            this.port.label(this.port.hud,'V12MapZoomValue',Math.round(this.port.mapZoom*100)+'%',zx-43,zoomY,76,23,12,C.gold);
            this.port.button('V12ZoomIn','＋',zx+27,zoomY,42,()=>this.port.setMapZoom(this.port.mapZoom+.1));
        }

        const summary = field.heroSummary, action = field.actionBar;
        this.port.rect(this.port.hud, 'V12HeroInfo', summary.x, summary.y, summary.w, summary.h,
            new Color(25, 22, 24, 220), C.border);
        if (focused) {
            const unit = model.units.find(row => row.unitId === focused);
            const stats = unit?.stats ?? null;
            const hero = unit && (registeredActorArt(unit.templateId)?.actorId ?? heroArtId(unit.templateId));
            const portraitW = hero && this.art && summary.w>=135 ? Math.min(66,summary.w*.32,summary.h*.7) : 0;
            const textX=summary.x+portraitW/2, textW=summary.w-portraitW-15;
            if(hero && portraitW && this.art){
                this.port.rect(this.port.hud,'HeroPortraitFrame',summary.x-summary.w/2+portraitW/2+7,summary.y,portraitW+4,portraitW*1.25+4,C.bg,C.gold);
                this.art.mount(this.port.hud,'BattleHeroPortrait','ravenholdt/portraits/'+hero,summary.x-summary.w/2+portraitW/2+7,summary.y,portraitW,portraitW*1.25);
            }
            if(this.art && summary.w>=230)this.art.mount(this.port.hud,'HeroThornCrest',battleArtPath('ornament','thorn'),summary.x+summary.w/2-13,summary.y+summary.h/2-12,22,22);
            this.port.label(this.port.hud, 'V12HeroName', unit?.displayName ?? focused, textX,
                summary.y + summary.h / 2 - 13, textW, 26, 15, C.gold);
            this.port.label(this.port.hud, 'V12HeroHp', unit && stats
                ? '生命 ' + unit.hp + ' / ' + stats.maxHp : '未部署', textX,
                summary.y + summary.h / 2 - 34, textW, 23, 13, C.text);
            this.port.label(this.port.hud, 'V12HeroBudget', active && unit ?
                '剩余移动 ' + unit.remainingMoves + ' · 行动 ' + unit.remainingActions :
                '查看中 · 无法行动', textX, summary.y - 8,
                textW, 24, 12, C.muted);
            const strength = unit?.resources.strength;
            const passiveIds = (unit?.skills ?? []).filter(skill => skill.isPassive && skill.isEquipped).map(skill => skill.skillId);
            const hint = strength !== undefined ? '力气 ' + strength + '/3' :
                passiveIds.length ? '被动已装 ' + passiveIds.length : '点选地图单位切换资料';
            this.port.label(this.port.hud, 'V12HeroHint', hint, textX,
                summary.y - summary.h / 2 + 12, textW, 21, 11, C.muted);
        } else this.port.label(this.port.hud, 'V12NoHero', '点击地图单位查看英雄',
            summary.x, summary.y, summary.w - 15, 30, 13, C.muted);

        const draft = this.port.pending;
        const moveReady = !!(activeUnit && this.port.tempTile && activeUnit.reachableTiles.some(row =>
            row.destination.x === this.port.tempTile!.x && row.destination.y === this.port.tempTile!.y));
        const canConfirm = draft ? draft.valid : (moveReady && !this.port.menuTargetId && !this.port.inspectedObjectId);
        const skills = active ? this.skillsFor(active, host) : [];
        const selectable = skills.filter(skill => skill.id !== activeUnit?.basicAttackSkillId);
        const pages = Math.max(1, Math.ceil(selectable.length / 6));
        this.port.skillPage = Math.max(0, Math.min(this.port.skillPage, pages-1));
        const dock = battleCommandDockV12(action.x, action.y, action.w-12, action.h);
        dock.skills.forEach((slot, i) => {
            const skill = selectable[this.port.skillPage*6+i];
            const availability = skill ? activeUnit?.skills.find(row => row.skillId === skill.id) : null;
            const enabled = !!skill && !!availability && !availability.blockReason && !availability.cooldownRemainingRounds && !this.port.commandBusy;
            const status = availability?.cooldownRemainingRounds ? ` 冷却${availability.cooldownRemainingRounds}轮` : availability?.blockReason ? ' '+availability.blockReason : '';
            const name = skill ? title(skill.id) + status : '—';
            const button=this.port.button(skill ? 'V12Command_Skill_'+skill.id : 'V12EmptySkill_'+i,
                name, slot.x, slot.y, slot.w, () => { if(skill) this.port.tapSkill(skill); }, enabled,
                skill && this.port.selectedSkillId===skill.id ? C.gold : C.panel);
            const tall=slot.h>36;
            if(tall){const t=button.getComponent(UITransform);t?.setContentSize(slot.w,slot.h);const g=button.getComponent(Graphics);if(g){g.clear();g.fillColor=enabled?C.bg:C.blocked;g.rect(-slot.w/2,-slot.h/2,slot.w,slot.h);g.fill();g.strokeColor=skill&&this.port.selectedSkillId===skill.id?C.gold:C.border;g.lineWidth=1.5;g.rect(-slot.w/2,-slot.h/2,slot.w,slot.h);g.stroke();}}
            if(this.art && skill && slot.w>=42){
                const profile=this.registry().resolve(skill.id), paths=skillArtPaths(profile,activeUnit?.currentElement);
                const size=tall?Math.min(slot.w-8,slot.h-23):Math.min(30,slot.w*.4);
                const x=tall?0:-slot.w/2+size/2+3, y=tall?9:0;
                const label=button.children.find(child=>child.name.endsWith('Label'));
                if(label){label.setPosition(tall?0:size/2,tall?-slot.h/2+10:0);label.getComponent(UITransform)?.setContentSize(tall?slot.w-6:slot.w-size-8,tall?19:32);}
                this.art.mount(button,'SkillElementGround',paths.ground,x,y,size,size);
                const glyph=this.port.label(button,'SkillArtFallback',profile.iconGlyph,x,y,size,size,17,C.gold);
                if(paths.motif)this.art.mount(button,'SkillFunctionMotif',paths.motif,x,y,size,size,()=>{glyph.active=false;});
                this.art.mount(button,'SkillCommonFrame',battleArtPath('frame','common'),x,y,size,size);
            }
        });
        const commands = [
            {id:'Standby', label:'待机', enabled:!!active && !this.port.commandBusy && !draft, run:()=>this.port.endHero(), tone:C.panel},
            {id:'Cancel', label:'取消', enabled:!!draft||moveReady||!!this.port.selectedSkillId||!!this.port.menuTargetId,
                run:()=>{this.port.clearDraft();this.port.render();},tone:C.panel},
            {id:'Confirm', label:'确认', enabled:canConfirm&&!this.port.commandBusy,run:()=>this.port.confirm(),tone:new Color(112,85,49)},
        ];
        commands.forEach((entry,i)=>{const slot=dock.controls[i];this.port.button('V12Command_'+entry.id,entry.label,slot.x,slot.y,slot.w,entry.run,entry.enabled,entry.tone);});
        if(this.art && action.w>=780){this.art.mount(this.port.hud,'CommandWing',battleArtPath('ornament','wing'),dock.controls[1].x,action.y+30,44,22);this.art.mount(this.port.hud,'CommandGargoyleLeft',battleArtPath('ornament','gargoyle'),dock.controls[0].x,action.y+30,24,24);this.art.mount(this.port.hud,'CommandGargoyleRight',battleArtPath('ornament','gargoyle'),dock.controls[2].x,action.y+30,24,24);}
        if(pages>1){
            this.port.button('V12SkillPrev','◀',action.x-54,action.y+action.h/2+20,42,()=>{this.port.skillPage--;this.port.render({preserveMap:true});},this.port.skillPage>0);
            this.port.label(this.port.hud,'V12SkillPage',(this.port.skillPage+1)+'/'+pages,action.x,action.y+action.h/2+20,52,22,12,C.gold);
            this.port.button('V12SkillNext','▶',action.x+54,action.y+action.h/2+20,42,()=>{this.port.skillPage++;this.port.render({preserveMap:true});},this.port.skillPage+1<pages);
        }
        if (active && activeUnit?.activeCast) this.port.button('V11TacticalContinue',
            '继续施法', action.x, action.y + action.h / 2 + 18, 120,
            () => this.port.preview('continue'));
        if (active && this.port.aimTile && this.port.selectedSkillId) {
            const selected = skills.find(s => s.id === this.port.selectedSkillId);
            if (selected?.area && selected.area.shape !== 'diamond') {
                const names: Readonly<Record<AreaDirectionV11, string>> = {
                    north: '北', east: '东', south: '南', west: '西',
                };
                CARDINAL_DIRECTIONS_V11.forEach((dir, i) => this.port.button('V11Aim_' + dir,
                    names[dir], action.x + (i - 1.5) * 48,
                    action.y + action.h / 2 + 19, 43, () => this.port.chooseAimDirection(dir),
                    true, this.port.aimDirection === dir ? C.gold : C.panel));
            }
        }
        if (this.port.terrainInspectTile) this.port.renderTerrainDetail(this.port.terrainInspectTile);
        if (active && this.port.selectedSkillId && !this.port.pending) {
            const skill = skills.find(s => s.id === this.port.selectedSkillId);
            if (skill) this.port.renderSkillTooltip(skill);
        }
        if (active && this.port.menuTargetId) this.port.renderTargetMenu(active, this.port.menuTargetId);
        if (active && this.port.inspectedObjectId && !this.port.pending)
            this.port.renderInteractionMenu(this.port.inspectedObjectId);
        if (draft && !this.port.settingsOpen) this.port.renderActionPreview(draft, '行动预测');
        if (this.port.detailUnitId && !model.units.some(unit => unit.unitId === this.port.detailUnitId)) this.port.detailUnitId = null;
        if (this.port.detailDisplayMode !== 'hidden' && this.port.detailUnitId)
            this.port.renderFloatingUnitCard(this.port.detailUnitId);
        else if (this.port.detailDisplayMode !== 'hidden' && this.port.detailObjectId)
            this.port.renderFloatingObjectCard(this.port.detailObjectId);
        if (this.port.detailDisplayMode === 'hidden' || this.port.detailUnitId || this.port.detailObjectId)
            this.port.renderDetailModeButton();
        if (model.phase === 'finished') this.port.label(this.port.hud, 'V11TacticalOutcome',
            '战斗结束：' + model.outcome, 0, 75, Math.min(field.right - field.left - 40, 450), 45, 22, C.gold);
    }

    renderTargetMenu(actorId: string, targetId: string): void {
        const host = this.port.host!, field = this.port.battlefield!;
        const model = this.port.readModel;
        const unit = model?.units.find(row => row.unitId === targetId);
        if (!unit) return;
        const cell = field.map.cell;
        const tx = field.map.cx + (unit.position.x - (field.map.width - 1) / 2) * cell;
        const ty = field.map.cy + ((field.map.height - 1) / 2 - unit.position.y) * cell;
        const interactions = (model?.interactables ?? []).filter(o => o.attachedUnitId === targetId)
            .flatMap(o => o.actions.filter(a => !a.completed).map(a => ({ objectId: o.id, action: a })));
        const attack = this.port.selectedSkillId || model?.units.find(row => row.unitId === actorId)?.basicAttackSkillId || null;
        const entries = (attack ? 1 : 0) + Math.min(2, interactions.length);
        if (!entries) return;
        const menuH = entries * 43 + 12;
        const menuX = Math.max(field.left + 77, Math.min(field.right - 77, tx + cell * .8));
        const menuY = Math.max(field.bottom + menuH / 2 + 8,
            Math.min(field.top - menuH / 2 - 8, ty));
        this.port.rect(this.port.hud, 'V11TargetMenu', menuX, menuY, 140, menuH,
            new Color(24, 35, 47, 236), C.gold);
        let index = 0;
        if (attack) {
            this.port.button('V11MenuAttack', '攻击 / 技能', menuX,
                menuY + menuH / 2 - 28 - index++ * 43, 122,
                () => this.port.preview('cast', { skillId: attack,
                    target: { kind: 'unit', unitId: targetId }, autoApproach: true }), true, C.red);
        }
        interactions.slice(0, 2).forEach(({ objectId, action }) => {
            const item = this.port.button('V11MenuInteract_' + action.id, action.name, menuX,
                menuY + menuH / 2 - 28 - index++ * 43, 122,
                () => this.port.preview('interact', { objectId, interactionActionId: action.id,
                    autoApproach: true }), true, C.orange);
            item.on(Node.EventType.MOUSE_ENTER, () => this.port.hoverInteraction(objectId, action.id), this.port);
            item.on(Node.EventType.TOUCH_MOVE, () => this.port.hoverInteraction(objectId, action.id), this.port);
        });
    }

    renderInteractionMenu(objectId: string): void {
        const field = this.port.battlefield!, object = this.port.readModel?.interactables.find(o => o.id === objectId);
        if (!object) return;
        const cell = field.map.cell;
        const entries = object.actions.filter(a => !a.completed).slice(0, 3);
        if (!entries.length) return;
        const menuH = entries.length * 43 + 12;
        const x = Math.max(field.left + 75, Math.min(field.right - 75,
            field.map.cx + (object.position.x - (field.map.width - 1) / 2) * cell + cell * .7));
        const y = Math.max(field.bottom + menuH / 2 + 8,
            Math.min(field.top - menuH / 2 - 8,
                field.map.cy + ((field.map.height - 1) / 2 - object.position.y) * cell));
        this.port.rect(this.port.hud, 'V11InteractionMenu', x, y, 140, menuH,
            new Color(24, 35, 47, 236), C.gold);
        entries.forEach((action, i) => {
            const item = this.port.button('V11Interact_' + action.id,
                action.name, x, y + menuH / 2 - 28 - i * 43, 122,
                () => this.port.preview('interact', { objectId, interactionActionId: action.id,
                    autoApproach: true }), true, C.orange);
            item.on(Node.EventType.MOUSE_ENTER, () => this.port.hoverInteraction(objectId, action.id), this.port);
            item.on(Node.EventType.TOUCH_MOVE, () => this.port.hoverInteraction(objectId, action.id), this.port);
        });
    }
}
