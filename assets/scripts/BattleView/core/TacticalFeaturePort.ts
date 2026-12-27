/**
 * P4/P5 transitional presentation port. All reads/writes are explicit, and business
 * state still belongs to the V11 authority. This bridge is deleted/ narrowed in P6/P7.
 * Never store Cocos nodes on DeploymentSessionV11 or TacticalSaveV11.
 */
import type { Node, Color } from 'cc';
import type {BattleIntent} from '../../Battle/Online/OnlineBattleClient';
import type { GridTileV11 } from '../../Battle/Engine/V11/GridPathfinder';
import type { TacticalPlaytestControllerV11 } from '../../Battle/Engine/V11/TacticalPlaytestController';
import type { BattlePreview, BattleReadModel, BattleSessionPort } from '../../Battle/Session/contracts/BattleSessionTypes';
import type { SkillDefinitionV11, AreaDirectionV11 } from '../../Battle/Engine/V11/Contracts';
import type { BattlefieldLayoutV11 } from '../TacticalCombatPresentationV11';
import type { DeploymentLayoutV11, TacticalLayoutV11 } from '../TacticalUILayoutV11';
import type { TacticalMapPanController } from '../input/TacticalMapPanController';
import type { createTacticalTagRegistryV11 } from '../../Battle/Engine/V11/TagRegistry';

/** Live gesture only. Do not serialize; every release/cancel must clear it. */
export interface DeployDragV11 {
    kind: 'hero' | 'skill'; heroId: string; skillId?: string; slot?: number;
    from: 'roster' | 'map' | 'slot' | 'library';
    start: { x: number; y: number }; last: { x: number; y: number }; moved: boolean;
    ghost: Node | null; onTap: () => void;
    /** Owning touch; a second pointer cannot change/commit the deployment. */
    pointerId?: number | null;
}

/** Only the capabilities used by extracted features; never the whole view instance. */
export interface TacticalFeaturePort {
    aimDirection: AreaDirectionV11 | null;
    aimTile: GridTileV11 | null;
    battlefield: BattlefieldLayoutV11 | null;
    readonly metrics: TacticalLayoutV11 | null;
    deployDrag: DeployDragV11 | null;
    deployLayout: DeploymentLayoutV11 | null;
    readonly deployLibraryRect: { x: number; y: number; w: number; h: number };
    readonly deployRosterRect: { x: number; y: number; w: number; h: number };
    deploySelectedHeroId: string | null;
    readonly deploySlotRects: { x: number; y: number; w: number; h: number }[];
    deployTab: 'detail' | 'skill' | 'equip';
    detailDisplayMode: 'dynamic' | 'pinned' | 'hidden';
    detailObjectId: string | null;
    detailOffset: number;
    detailUnitId: string | null;
    host: TacticalPlaytestControllerV11 | null;
    /** Combat reads/writes are routed through the Session contract; host remains for deployment/static content only. */
    readonly session: BattleSessionPort | null;
    readonly readModel: BattleReadModel | null;
    readonly commandBusy: boolean;
    setCommandBusy(value: boolean): void;
    readonly onlineIntent?: (intent:BattleIntent)=>void;
    hoveredInteractionKey: string | null;
    readonly hud: Node;
    inspectedId: string | null;
    inspectedObjectId: string | null;
    menuOriginTile: GridTileV11 | null;
    menuTargetId: string | null;
    notice: string;
    readonly onLoad: () => void;
    readonly onRestart: () => void;
    readonly onSave: () => void;
    readonly panController: TacticalMapPanController;
    pending: BattlePreview | null;
    predictionDisplayMode: 'dynamic' | 'hidden';
    predictionDrag: { start: { x: number; y: number }; offset: { x: number; y: number } } | null;
    predictionOverlay: Node | null;
    rangePreviewUnitId: string | null;
    rosterExpanded: boolean;
    rosterDrawerOpen: boolean;
    configDrawerOpen: boolean;
    rosterFilterGroup: number;
    readonly rosterFilters: Record<string, string[]>;
    rosterPage: number;
    settingsOpen: boolean;
    infoTab: '属性' | '状态' | 'Buff' | 'Debuff';
    combatSkillsOpen: boolean;
    readonly mapZoom: number;
    setMapZoom(zoom: number): void;
    selectedHeroId: string | null;
    selectedInteractionActionId: string | null;
    selectedSkillId: string | null;
    skillPage: number;
    statusPopover: { unitId: string; effectId: string; instanceId?: string } | null;
    tagRegistry: ReturnType<typeof createTacticalTagRegistryV11>;
    tempTile: GridTileV11 | null;
    terrainInspectTile: GridTileV11 | null;
    attachDeployDrag(n: Node, data: {
        kind: 'hero' | 'skill'; heroId: string; skillId?: string;
        slot?: number; from: 'roster' | 'map' | 'slot' | 'library';
    }, onTap: () => void): void;
    button(name: string, caption: string, x: number, y: number, w: number,
        callback: () => void, enabled?: boolean, fill?: Color): Node;
    panelButton(parent: Node, name: string, caption: string, x: number, y: number, w: number,
        callback: () => void, enabled?: boolean, fill?: Color): Node;
    cancelDeployDrag(): void;
    cancelMapPan(): void;
    captureDrag(startEvent?: any): boolean;
    chooseAimDirection(direction: AreaDirectionV11): void;
    clearDraft(): void;
    confirm(): void;
    dismissContextDetails(): void;
    dropDeploy(drag: DeployDragV11, p: { x: number; y: number }): void;
    endDeployDrag(event: any): void;
    endHero(): void;
    gridAt(p: { x: number; y: number }): GridTileV11 | null;
    hoverInteraction(objectId: string, actionId: string): void;
    inside(p: { x: number; y: number }, r: { x: number; y: number; w: number; h: number }): boolean;
    inspect(id: string): void;
    label(parent: Node, name: string, value: string, x: number, y: number,
        w: number, h: number, size?: number, color?: Color): Node;
    local(event?: { getUILocation?: () => { x: number; y: number } }): { x: number; y: number } | null;
    node(name: string, parent: Node, w: number, h: number): Node;
    predictionMove: (event: any) => void;
    predictionRelease: () => void;
    preview(kind: 'cast' | 'wait' | 'move' | 'continue' | 'interact', options?: {
        destination?: GridTileV11; skillId?: string;
        target?: { kind: 'unit'; unitId: string } | { kind: 'tile'; x: number; y: number; direction?: AreaDirectionV11 };
        autoApproach?: boolean; objectId?: string; interactionActionId?: string;
    }): void;
    rect(parent: Node, name: string, x: number, y: number, w: number, h: number,
        fill: Color, border?: Color): Node;
    releaseDragCapture(): void;
    render(options?: { preserveMap?: boolean }): void;
    renderActionPreview(draft: BattlePreview, actionName: string): void;
    renderDeployConfig(host: TacticalPlaytestControllerV11): void;
    renderDeployDetails(host: TacticalPlaytestControllerV11, heroId: string,
        c: { x: number; y: number; w: number; h: number }, top: number, bottom: number): void;
    renderDeployEquip(c: { x: number; y: number; w: number; h: number }, top: number): void;
    renderDeployRoster(host: TacticalPlaytestControllerV11): void;
    renderDeploySkills(host: TacticalPlaytestControllerV11, heroId: string,
        c: { x: number; y: number; w: number; h: number }, top: number, bottom: number): void;
    renderDetailModeButton(): void;
    renderFloatingObjectCard(id: string): void;
    renderFloatingUnitCard(id: string): void;
    renderInteractionMenu(objectId: string): void;
    renderSkillTooltip(skill: SkillDefinitionV11): void;
    renderTargetMenu(actorId: string, targetId: string): void;
    renderTerrainDetail(tile: GridTileV11): void;
    resetMapPan(): void;
    roundButton(name: string, caption: string, x: number, y: number, diameter: number,
        callback: () => void, enabled: boolean, color: Color): Node;
    selectDeploymentHero(id: string): void;
    startDeploymentBattle(): void;
    startPredictionDrag(event: any): void;
    stopPredictionDrag(): void;
    tapArmedTarget(id: string): boolean;
    tapDeploymentTile(tile: GridTileV11): void;
    tapSkill(skill: SkillDefinitionV11): void;
    tapTile(tile: GridTileV11): void;
    togglePredictionDisplay(): void;
    unitDetailLines(id: string, deployment: boolean): readonly string[];
}
