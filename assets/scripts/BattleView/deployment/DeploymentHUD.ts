/** DeploymentHUD: extracted P4/P5 presentation/interaction logic.
 * Depends only on the explicit view port, not on the concrete facade class.
 * Gameplay decisions still use TacticalPlaytestControllerV11 / DeploymentSessionV11. */
import { isDev111 } from '../common/TacticalSharedFormatters';
import { Color } from 'cc';
import { C } from '../common/TacticalUITheme';
import type { TacticalFeaturePort } from '../core/TacticalFeaturePort';
import { HeroRosterPanel } from './HeroRosterPanel';
import { HeroConfigPanel } from './HeroConfigPanel';
import type { TacticalPlaytestControllerV11 } from '../../Battle/Engine/V11/TacticalPlaytestController';
import { createTacticalTagRegistryV11 } from '../../Battle/Engine/V11/TagRegistry';

export class DeploymentHUD {
    /** Hit areas are owned by the visible panels; drop handlers query them live. */
    readonly slotRects: { x: number; y: number; w: number; h: number }[] = [];
    readonly libraryRect = { x: 0, y: 0, w: 0, h: 0 };
    readonly rosterRect = { x: 0, y: 0, w: 0, h: 0 };
    tagRegistry = createTacticalTagRegistryV11();
    private readonly roster: HeroRosterPanel;
    private readonly config: HeroConfigPanel;
    constructor(private readonly port: TacticalFeaturePort) {
        this.roster = new HeroRosterPanel(port);
        this.config = new HeroConfigPanel(port);
    }
    renderDeploymentOverlay(host: TacticalPlaytestControllerV11): void {
        const layout = this.port.deployLayout!;
        const deployed = host.deployment.list().filter(h => h.position);
        const mapTop = layout.map.cy + layout.map.height * layout.map.cell / 2;
        const mapBottom = layout.map.cy - layout.map.height * layout.map.cell / 2;
        // Top bar
        this.port.rect(this.port.hud, 'V11DeployTopBar', layout.topBar.x, layout.topBar.y,
            layout.topBar.w, layout.topBar.h, new Color(14, 20, 30, 246), C.border);
        this.port.label(this.port.hud, 'V11DeployTitle', (isDev111(host.basePack)?'V3.5候选 · 不发奖励':'鸦巢堡 · 战前布阵'), layout.left + 116,
            layout.topBar.y, 220, 24, 16, C.gold);
        this.port.label(this.port.hud, 'V11DeployHint', this.port.notice, layout.topBar.x, layout.topBar.y,
            Math.max(160, layout.topBar.w * .45), 22, 11, C.muted);
        this.port.label(this.port.hud, 'V11DeploySummary', '已上阵 ' + deployed.length + ' / ' + host.deployment.maxUnits,
            layout.right - 68, layout.topBar.y, 130, 22, 13, C.gold);
        // Bottom bar: only primary actions; save/load/restart/quality are in the gear drawer.
        this.port.rect(this.port.hud, 'V12DeployBottomBar', layout.bottomBar.x, layout.bottomBar.y,
            layout.bottomBar.w, layout.bottomBar.h, new Color(14, 20, 30, 246), C.border);
        this.port.label(this.port.hud, 'V12DeployMinHint',
            host.hasStoryRules()?'账号 '+deployed.length+' / '+host.deployment.maxUnits+' · 剧情 '+host.deployment.fixedCombatantCount:'上阵 ' + deployed.length + ' / ' + host.deployment.maxUnits + ' · 至少 2 人',
            layout.bottomBar.x, layout.bottomBar.y, 230, 22, 12, C.muted);
        this.port.button('V11DeployStart', '开始战斗', layout.right - 96, layout.bottomBar.y, 165,
            () => this.port.startDeploymentBattle(), host.deployment.canStart(), C.green);
        // Map chrome
        this.port.button('V11PanReset', '居中', layout.map.cx, layout.bottomBar.y + 20, 56,
            () => this.port.resetMapPan());
        this.port.label(this.port.hud, 'V11DeployMapTitle',
            '战术部署地图 · ' + host.deployment.scenario.width + ' × ' + host.deployment.scenario.height,
            layout.map.cx, mapTop + 16, 300, 22, 14, C.gold);
        this.port.button('V12DeployZoomOut', '－', layout.map.cx - 90, layout.bottomBar.y + 20,
            43, () => this.port.setMapZoom(this.port.mapZoom - .1));
        this.port.label(this.port.hud, 'V12DeployZoomText', Math.round(this.port.mapZoom * 100) + '%',
            layout.map.cx + 18, layout.bottomBar.y + 20, 70, 22, 12, C.gold);
        this.port.button('V12DeployZoomIn', '＋', layout.map.cx + 105, layout.bottomBar.y + 20,
            43, () => this.port.setMapZoom(this.port.mapZoom + .1));
        this.port.label(this.port.hud, 'V11DeployMapHint', '深青：可部署　黄铜：交换　拖回候选栏：撤下',
            layout.map.cx, mapBottom - 16, Math.max(220, layout.map.width * layout.map.cell + 120), 20, 11, C.muted);
        if (layout.compact) {
            // Drawer controls are bound to visible edges, not the obsolete 1560 design width.
            const y = layout.top - 88;
            this.port.button('V12ShowRoster', this.port.rosterDrawerOpen ? '收起候选' : '候选英雄',
                layout.left + 69, y, 116, () => {
                    this.port.rosterDrawerOpen = !this.port.rosterDrawerOpen;
                    if (this.port.rosterDrawerOpen) this.port.configDrawerOpen = false;
                    this.port.render({ preserveMap: true });
                }, true, C.panel);
            this.port.button('V12ShowConfig', this.port.configDrawerOpen ? '收起配置' : '英雄配置',
                layout.right - 68, y, 116, () => {
                    this.port.configDrawerOpen = !this.port.configDrawerOpen;
                    if (this.port.configDrawerOpen) this.port.rosterDrawerOpen = false;
                    this.port.render({ preserveMap: true });
                }, true, C.panel);
        }
        this.port.deployRosterRect.w = this.port.deployRosterRect.h = 0;
        this.port.deployLibraryRect.w = this.port.deployLibraryRect.h = 0;
        this.port.deploySlotRects.length = 0;
        if (!layout.compact || this.port.rosterDrawerOpen) this.roster.renderDeployRoster(host);
        if (!layout.compact || this.port.configDrawerOpen) this.config.renderDeployConfig(host);
    }

    

    

    

    

    
    // Compatibility forwarding for the transitional P4/P5 view port.
    renderDeployRoster(host: TacticalPlaytestControllerV11): void { this.roster.renderDeployRoster(host); }
    renderDeployConfig(host: TacticalPlaytestControllerV11): void { this.config.renderDeployConfig(host); }
    renderDeployDetails(host: TacticalPlaytestControllerV11, heroId: string, c: { x: number; y: number; w: number; h: number }, top: number, bottom: number): void { this.config.renderDeployDetails(host, heroId, c, top, bottom); }
    renderDeploySkills(host: TacticalPlaytestControllerV11, heroId: string, c: { x: number; y: number; w: number; h: number }, top: number, bottom: number): void { this.config.renderDeploySkills(host, heroId, c, top, bottom); }
    renderDeployEquip(c: { x: number; y: number; w: number; h: number }, top: number): void { this.config.renderDeployEquip(c, top); }

}
