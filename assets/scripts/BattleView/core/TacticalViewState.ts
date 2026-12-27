/** Pure presentation state contracts. These objects never own gameplay data or Cocos Nodes.
 * P1: the facade continues to own unmigrated UI fields until P4-P7.
 */
import type { GridTileV11 } from '../../Battle/Engine/V11/GridPathfinder';
import type { AreaDirectionV11 } from '../../Battle/Engine/V11/Contracts';
import type { BattlePreview } from '../../Battle/Session/contracts/BattleSessionTypes';

export type TacticalPoint = Readonly<{ x: number; y: number }>;
export type TacticalStage = 'deployment' | 'player' | 'enemy' | 'finished';

/** Retained on deployment -> battle; never serialized into TacticalSaveV11. */
export interface TacticalSceneViewState {
    mapPan: { x: number; y: number };
    notice: string;
}
export function createTacticalSceneViewState(): TacticalSceneViewState {
    return { mapPan: { x: 0, y: 0 }, notice: '战前拖拽单位与技能；确认后进入战斗' };
}

/** Short-lived phase-local selection and menus. Positions/skills are read from DeploymentSessionV11. */
export interface DeploymentUIState {
    selectedHeroId: string | null;
    activeTab: 'detail' | 'skill' | 'equip';
    rosterDrawerOpen: boolean;
    configDrawerOpen: boolean;
    filterDrawerOpen: boolean;
    rosterExpanded: boolean;
    filters: Record<string, string[]>;
    rosterPage: number;
    libraryPage: number;
}
export function createDeploymentUIState(): DeploymentUIState {
    return { selectedHeroId: null, activeTab: 'detail', rosterDrawerOpen: true,
        configDrawerOpen: true, filterDrawerOpen: false, rosterExpanded: false,
        filters: {}, rosterPage: 0, libraryPage: 0 };
}

/** Draft and targets are provisional; authoritative action state remains on TacticalPlaytestControllerV11. */
export interface BattleInteractionState {
    selectedHeroId: string | null;
    selectedSkillId: string | null;
    selectedInteractionActionId: string | null;
    rangePreviewUnitId: string | null;
    tempTile: GridTileV11 | null;
    aimTile: GridTileV11 | null;
    aimDirection: AreaDirectionV11 | null;
    menuTargetId: string | null;
    menuOriginTile: GridTileV11 | null;
    hoveredInteractionKey: string | null;
    pending: BattlePreview | null;
}
export function createBattleInteractionState(): BattleInteractionState {
    return { selectedHeroId: null, selectedSkillId: null, selectedInteractionActionId: null,
        rangePreviewUnitId: null, tempTile: null, aimTile: null, aimDirection: null,
        menuTargetId: null, menuOriginTile: null, hoveredInteractionKey: null, pending: null };
}

export type TacticalDetailTarget = { kind: 'unit' | 'object'; id: string } | null;
export interface DetailViewState {
    target: TacticalDetailTarget;
    displayMode: 'dynamic' | 'pinned' | 'hidden';
    statusPopover: { unitId: string; effectId: string; instanceId?: string } | null;
    statusGroup: 'buff'|'debuff'|'neutral'|null;
    statusDetailPage: number;
    statusIconPage: number;
    scrollOffset: number;
}
export function createDetailViewState(): DetailViewState {
    return { target: null, displayMode: 'dynamic', statusPopover: null,
        statusGroup: null, statusDetailPage: 0, statusIconPage: 0, scrollOffset: 0 };
}

/** No mutable Nodes or business snapshots on a gesture. Only its intent is forwarded. */
export type GestureSource = 'map' | 'mapHero' | 'roster' | 'skillSlot' | 'skillLibrary' | 'panel' | 'button';
export type GestureKind = 'tap' | 'mapPan' | 'heroDrag' | 'skillDrag' | 'panelDrag';
export interface GestureSession {
    pointerId: number | null;
    kind: GestureKind;
    source: GestureSource;
    heroId?: string;
    skillId?: string;
    slotIndex?: number;
    start: TacticalPoint;
    current: TacticalPoint;
    moved: boolean;
    status: 'pressed' | 'dragging' | 'completed' | 'cancelled';
}

/** Planned P4/P5 command boundary; these are NOT authoritatively applied by the view state. */
export type TacticalUIIntent =
    | { kind: 'deployment.place'; heroId: string; tile: GridTileV11 }
    | { kind: 'deployment.bench'; heroId: string }
    | { kind: 'deployment.equip'; heroId: string; skillId: string; slotIndex: number }
    | { kind: 'deployment.unequip'; heroId: string; slotIndex: number }
    | { kind: 'battle.confirm' }
    | { kind: 'battle.endHero'; heroId: string };
