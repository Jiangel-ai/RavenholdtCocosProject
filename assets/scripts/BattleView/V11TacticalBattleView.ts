import type {BattleIntent} from '../Battle/Online/OnlineBattleClient';

import type { TacticalFeaturePort, DeployDragV11 } from './core/TacticalFeaturePort';
import { DeploymentHUD } from './deployment/DeploymentHUD';
import { DeploymentController } from './deployment/DeploymentController';
import { BattleInteractionController } from './combat/BattleInteractionController';
import { BattleHUD } from './combat/BattleHUD';
import { BattlePredictionPanel } from './combat/BattlePredictionPanel';
import { Node, UITransform, Canvas, Camera, find, Widget, view, Layers,
    director, Color, screen, input, Input, resources, JsonAsset } from 'cc';
import { TacticalUIFactory } from './common/TacticalUIFactory';
import { C } from './common/TacticalUITheme';
import { TacticalCoordinateMapper } from './input/TacticalCoordinateMapper';
import { containsTacticalPoint } from './input/TacticalGeometry';
import { TacticalSceneCoordinator } from './core/TacticalSceneCoordinator';
import { TacticalSceneLifecycle } from './core/TacticalSceneLifecycle';
import { TacticalMapView } from './map/TacticalMapView';
import { TacticalTileMapBackdrop } from './map/TacticalTileMapBackdrop';
import { TacticalDetailPanel } from './details/TacticalDetailPanel';
import { TacticalMapPanController } from './input/TacticalMapPanController';
import { TacticalGestureRouter } from './input/TacticalGestureRouter';
import type { GridTileV11 } from '../Battle/Engine/V11/GridPathfinder';
import { calculateTacticalLayoutV11, calculateDeploymentLayoutV11 } from './TacticalUILayoutV11';
import { calculateBattlefieldLayoutV11 } from './TacticalCombatPresentationV11';
import type { BattlefieldLayoutV11 } from './TacticalCombatPresentationV11';
import type { TacticalInsetsV11, TacticalLayoutV11, DeploymentLayoutV11 } from './TacticalUILayoutV11';
import { calculateTacticalViewportV12, clampTacticalZoomV12 } from './TacticalViewportV12';
import type { SkillDefinitionV11, AreaDirectionV11 } from '../Battle/Engine/V11/Contracts';

import { TacticalPlaytestControllerV11 } from '../Battle/Engine/V11/TacticalPlaytestController';
import { createTacticalTagRegistryV11 } from '../Battle/Engine/V11/TagRegistry';
import type { BattlePreview, BattleReadModel, BattleSessionPort, BattleSessionUpdate } from '../Battle/Session/contracts/BattleSessionTypes';
import { TacticalV11SessionAdapter } from '../Battle/Session/TacticalV11SessionAdapter';
import { BattlePresentationDirector, BATTLE_ANIMATION_RATES, battleAnimationRate, type BattlePlaybackMode } from './presentation/BattlePresentationDirector';
import { BattleMotionRegistry } from './presentation/BattleMotionRegistry';
import { BattleSpineMotionAdapter, type BattleSpineSkeleton } from './presentation/BattleSpineMotionAdapter';
import { SkillPresentationRegistry, type MotionSemantic } from './presentation/SkillPresentationRegistry';
import { CocosBattleSpineActors } from './presentation/CocosBattleSpineActors';
import { BattleArtCache, actorArtGeometry } from './presentation/GothicBattleArt';


/** Dynamic: dismiss on outside taps; pinned: keep inspecting the last target; hidden: icon only. */

/** Native Cocos touch UI. The tactical deployment/battle scene is the sole runtime entry.
 * Drag/drop only edits deployment; battle commands require an explicit second tap or button.
 * Temporary movement lives only here and is never written into a battle snapshot. */
export class V11TacticalBattleView {
    private readonly canvas: Node;
    private readonly ownsCanvas: boolean;
    private readonly root: Node;
    private readonly mapLayer: Node;
    private readonly battleActorLayer: Node;
    private readonly battleEffectLayer: Node;
    private spineActors: CocosBattleSpineActors | null = null;
    private readonly battleArt = new BattleArtCache();
    private skillArtRegistry = new SkillPresentationRegistry();
    private readonly tileMapBackdrop: TacticalTileMapBackdrop;
    private readonly hud: Node;
    private readonly ui: TacticalUIFactory;
    private readonly mapper: TacticalCoordinateMapper;
    private readonly coordinator = new TacticalSceneCoordinator();
    private readonly lifecycle: TacticalSceneLifecycle;
    private width: number;
    private height: number;
    /** Presentation-only parameters; never written into authoritative combat state. */
    private mapZoom = 1;
    private pinchDistance: number | null = null;
    private settingsOpen = false;
    /** Visible battle stays rendered, but no gameplay UI, unit, tile, pan or pinch may respond. */
    private storyModalOpen = false;
    private networkBlocked=false;
    private storyPreviewControls?:{canEndFaction:()=>boolean;endFaction:()=>void};
    setStoryPreviewControls(controls:{canEndFaction:()=>boolean;endFaction:()=>void}):void{this.storyPreviewControls=controls;this.render({preserveMap:true});}
    private onlineIntent?: (intent:BattleIntent)=>void;
    setOnlineIntentHandler(handler:(intent:BattleIntent)=>void):void{
        this.onlineIntent=handler;
        // Online authority event transport is phase 5. Never animate a local proxy as server truth.
        this.spineActors?.dispose(); this.spineActors = null;
        this.presentationDirector?.dispose(); this.presentationDirector = null;
    }
    /** Renderer-only extension point. Resource-owning Spine actor mounts externally, then registers here. */
    registerBattleSpine(unitId: string, skeleton: BattleSpineSkeleton,
        motions: Readonly<Partial<Record<MotionSemantic | 'idle', string>>>, release?: () => void): () => void {
        return this.motionRegistry.register(unitId, new BattleSpineMotionAdapter(skeleton, motions, release));
    }
    private animationMode: BattlePlaybackMode = 'normal';
    setBattlePlaybackMode(mode: BattlePlaybackMode): void { const pending=this.hasPendingPresentation;if(battleAnimationRate(mode)>0)this.animationMode=mode;this.presentationDirector?.setPlaybackMode(mode); if(mode==='skip'){this.mapView.refreshPresentationPositions();this.syncBattleActorDepth();if(pending)this.render({preserveMap:true});} }
    setNetworkBlocked(blocked:boolean):void{this.networkBlocked=blocked;if(blocked){this.cancelMapPan();this.gestureRouter.cancelActive();this.pinchDistance=null;}}
    private get inputBlocked():boolean{return this.storyModalOpen||this.networkBlocked;}
    setStoryModalOpen(open:boolean):void {
       this.storyModalOpen=open;
       if(open){this.cancelMapPan();this.gestureRouter.cancelActive();this.pinchDistance=null;}
    }

    refreshStory():void{this.render();}
    focusStoryTile(tile:GridTileV11):void {const p=this.mapView.getStoryPan(tile);this.setMapPan(p.x,p.y);}
    storyUnitPoint(id:string):{x:number;y:number}|null {const u=this.session?.getReadModel().units.find(row=>row.unitId===id);return u&&u.hp>0?this.mapView.getStoryPoint(u.position):null;}
    private infoTab: '属性' | '状态' | 'Buff' | 'Debuff' = '属性';
    private combatSkillsOpen = false;
    private metrics: TacticalLayoutV11 | null = null;
    private battlefield: BattlefieldLayoutV11 | null = null;
    private get detailUnitId(): string | null { return this.detailPanel.detailUnitId; }
    private set detailUnitId(value: string | null) { this.detailPanel.detailUnitId = value; }
    private get detailObjectId(): string | null { return this.detailPanel.detailObjectId; }
    private set detailObjectId(value: string | null) { this.detailPanel.detailObjectId = value; }
    private get detailDisplayMode(): 'dynamic' | 'pinned' | 'hidden' { return this.detailPanel.detailDisplayMode; }
    private set detailDisplayMode(value: 'dynamic' | 'pinned' | 'hidden') { this.detailPanel.detailDisplayMode = value; }
    private get statusPopover() { return this.detailPanel.statusPopover; }
    private set statusPopover(value: { unitId: string; effectId: string; instanceId?: string } | null) { this.detailPanel.statusPopover = value; }
    private get statusDetailPage(): number { return this.detailPanel.statusDetailPage; }
    private set statusDetailPage(value: number) { this.detailPanel.statusDetailPage = value; }
    private get statusIconPage(): number { return this.detailPanel.statusIconPage; }
    private set statusIconPage(value: number) { this.detailPanel.statusIconPage = value; }
    private get detailOffset(): number { return this.detailPanel.detailOffset; }
    private set detailOffset(value: number) { this.detailPanel.detailOffset = value; }
    private get rosterPage(): number { return this.deploymentController.state.rosterPage; }
    private set rosterPage(value: number) { this.deploymentController.state.rosterPage = value; }
    private get rosterDrawerOpen(): boolean { return this.deploymentController.state.rosterDrawerOpen; }
    private set rosterDrawerOpen(value: boolean) { this.deploymentController.state.rosterDrawerOpen = value; }
    private get configDrawerOpen(): boolean { return this.deploymentController.state.configDrawerOpen; }
    private set configDrawerOpen(value: boolean) { this.deploymentController.state.configDrawerOpen = value; }
    private get rosterExpanded(): boolean { return this.deploymentController.state.rosterExpanded; }
    private set rosterExpanded(value: boolean) { this.deploymentController.state.rosterExpanded = value; }
    private get rosterFilterGroup(): number { return this.deploymentController.state.filterGroupIndex; }
    private set rosterFilterGroup(value: number) { this.deploymentController.state.filterGroupIndex = value; }
    private get rosterFilters(): Record<string, string[]> { return this.deploymentController.state.filters; }
    private get tagRegistry() { return this.deploymentHUD.tagRegistry; }
    private set tagRegistry(value: ReturnType<typeof createTacticalTagRegistryV11>) { this.deploymentHUD.tagRegistry = value; }
    private get predictionDisplayMode(): 'dynamic' | 'hidden' { return this.battlePredictionPanel.displayMode; }
    private set predictionDisplayMode(value: 'dynamic' | 'hidden') { this.battlePredictionPanel.displayMode = value; }
    private get predictionDrag(): { start: { x: number; y: number }; offset: { x: number; y: number } } | null { return this.battlePredictionPanel.drag; }
    private set predictionDrag(value: { start: { x: number; y: number }; offset: { x: number; y: number } } | null) { this.battlePredictionPanel.drag = value; }
    private get predictionOverlay(): Node | null { return this.battlePredictionPanel.overlay; }
    private set predictionOverlay(value: Node | null) { this.battlePredictionPanel.overlay = value; }
    private get skillPage(): number { return this.battleHUD.skillPage; }
    private set skillPage(value: number) { this.battleHUD.skillPage = value; }
    private host: TacticalPlaytestControllerV11 | null = null;
    private session: BattleSessionPort | null = null;
    private sessionUnsubscribe: (() => void) | null = null;
    private presentationDirector: BattlePresentationDirector | null = null;
    private readonly motionRegistry = new BattleMotionRegistry();
    private presentationReadModel: BattleReadModel | null = null;
    private commandBusy = false;
    private lastSessionEventBatch: Extract<BattleSessionUpdate, { kind: 'events' }>['batch'] | null = null;
    private inspectedId: string | null = null;
    private inspectedObjectId: string | null = null;
    private get menuTargetId(): string | null { return this.battleInteractionController.state.menuTargetId; }
    private set menuTargetId(value: string | null) { this.battleInteractionController.state.menuTargetId = value; }
    private get selectedHeroId(): string | null { return this.battleInteractionController.state.selectedHeroId; }
    private set selectedHeroId(value: string | null) { this.battleInteractionController.state.selectedHeroId = value; }
    /** Inspection is independent of controllability: enemies and standby units show ranges. */
    private get rangePreviewUnitId(): string | null { return this.battleInteractionController.state.rangePreviewUnitId; }
    private set rangePreviewUnitId(value: string | null) { this.battleInteractionController.state.rangePreviewUnitId = value; }
    /** The pre-hover provisional position stays fixed while switching interaction options. */
    private get menuOriginTile(): GridTileV11 | null { return this.battleInteractionController.state.menuOriginTile; }
    private set menuOriginTile(value: GridTileV11 | null) { this.battleInteractionController.state.menuOriginTile = value; }
    private get hoveredInteractionKey(): string | null { return this.battleInteractionController.state.hoveredInteractionKey; }
    private set hoveredInteractionKey(value: string | null) { this.battleInteractionController.state.hoveredInteractionKey = value; }
    private get tempTile(): GridTileV11 | null { return this.battleInteractionController.state.tempTile; }
    private set tempTile(value: GridTileV11 | null) { this.battleInteractionController.state.tempTile = value; }
    private get selectedSkillId(): string | null { return this.battleInteractionController.state.selectedSkillId; }
    private set selectedSkillId(value: string | null) { this.battleInteractionController.state.selectedSkillId = value; }
    /** Remembers an explicitly chosen interaction until committed or cancelled. */
    private get selectedInteractionActionId(): string | null { return this.battleInteractionController.state.selectedInteractionActionId; }
    private set selectedInteractionActionId(value: string | null) { this.battleInteractionController.state.selectedInteractionActionId = value; }
    private get pending(): BattlePreview | null { return this.battleInteractionController.state.pending; }
    private set pending(value: BattlePreview | null) {
        const previous = this.battleInteractionController.state.pending;
        if (previous && previous.previewId !== value?.previewId) {
            try { this.session?.cancelPreview(previous.previewId); } catch { /* already consumed or disposed */ }
        }
        this.battleInteractionController.state.pending = value;
    }
    private get aimTile(): GridTileV11 | null { return this.battleInteractionController.state.aimTile; }
    private set aimTile(value: GridTileV11 | null) { this.battleInteractionController.state.aimTile = value; }
    private get aimDirection(): AreaDirectionV11 | null { return this.battleInteractionController.state.aimDirection; }
    private set aimDirection(value: AreaDirectionV11 | null) { this.battleInteractionController.state.aimDirection = value; }
    private terrainInspectTile: GridTileV11 | null = null;
    private readonly gestureRouter = new TacticalGestureRouter();
    // Scene-wide notice is not duplicated with a separate facade field.
    private get notice(): string { return this.coordinator.viewState.notice; }
    private set notice(value: string) { this.coordinator.viewState.notice = value; }

    // ---- Shared-map pan + new deployment UI (overlay/drawer) ----
    /** The one map renderer is shared across deployment and battle. */
    private readonly mapView: TacticalMapView;
    private lastRenderedMapHost: TacticalPlaytestControllerV11 | null = null;
    private lastRenderedMapPhase: ReturnType<TacticalPlaytestControllerV11['getPhase']> | null = null;
    private readonly panController: TacticalMapPanController;
    /** Deployment hero whose skill panel is open (also reused for enemy inspection). */
    private get deploySelectedHeroId(): string | null { return this.deploymentController.state.selectedHeroId; }
    private set deploySelectedHeroId(value: string | null) { this.deploymentController.state.selectedHeroId = value; }
    private deployLayout: DeploymentLayoutV11 | null = null;
    private get deployTab(): 'detail' | 'skill' | 'equip' { return this.deploymentController.state.activeTab; }
    private set deployTab(value: 'detail' | 'skill' | 'equip') { this.deploymentController.state.activeTab = value; }
    private get deployDrag(): DeployDragV11 | null { return this.deploymentController.drag; }
    private set deployDrag(value: DeployDragV11 | null) { this.deploymentController.drag = value; }
    private get deploySlotRects(): { x: number; y: number; w: number; h: number }[] { return this.deploymentHUD.slotRects; }
    private get deployLibraryRect(): { x: number; y: number; w: number; h: number } { return this.deploymentHUD.libraryRect; }
    private get deployRosterRect(): { x: number; y: number; w: number; h: number } { return this.deploymentHUD.rosterRect; }
    // Presentation modules have no gameplay snapshots; the port is the single facade bridge.
    private readonly featurePort: TacticalFeaturePort;
    private readonly deploymentHUD: DeploymentHUD;
    private readonly deploymentController: DeploymentController;
    private readonly battleInteractionController: BattleInteractionController;
    private readonly battleHUD: BattleHUD;
    private readonly battlePredictionPanel: BattlePredictionPanel;
    private readonly detailPanel: TacticalDetailPanel;

    constructor(private readonly onRestart: () => void,
        private readonly onSave: () => void, private readonly onLoad: () => void,
        private readonly safeInsets: TacticalInsetsV11 = { left: 0, right: 0, top: 0, bottom: 0 }) {
        let canvas = find('Canvas'); this.ownsCanvas = !canvas;
        if (!canvas) {
            canvas = new Node('Canvas'); canvas.layer = Layers.Enum.UI_2D;
            const size = view.getDesignResolutionSize();
            canvas.addComponent(UITransform).setContentSize(size.width, size.height);
            canvas.addComponent(Canvas);
            const cameraNode = new Node('V11TacticalCamera'); cameraNode.parent = canvas;
            cameraNode.layer = Layers.Enum.UI_2D;
            const camera = cameraNode.addComponent(Camera);
            camera.clearFlags = Camera.ClearFlag.SOLID_COLOR; camera.clearColor = C.bg;
            camera.projection = Camera.ProjectionType.ORTHO;
            camera.orthoHeight = size.height / 2; camera.visibility = Layers.BitMask.UI_2D;
            camera.priority = 100; cameraNode.setPosition(0, 0, 1000);
            director.getScene()?.addChild(canvas);
        }
        this.canvas = canvas;
        // Factory lazily reads HUD so root creation uses the same UI node service.
        this.ui = new TacticalUIFactory(() => this.hud, event => this.local(event), () => this.inputBlocked);
        const size = canvas.getComponent(UITransform)?.contentSize || view.getDesignResolutionSize();
        const actual = screen.windowSize;
        const viewport = calculateTacticalViewportV12(size.width, size.height,
            actual.width || size.width, actual.height || size.height);
        this.width = viewport.width; this.height = viewport.height;
        this.root = this.node('V11TacticalRoot', canvas, this.width, this.height);
        this.mapper = new TacticalCoordinateMapper(this.canvas, this.root);
        const widget = this.root.addComponent(Widget);
        widget.isAlignTop = widget.isAlignBottom = widget.isAlignLeft = widget.isAlignRight = true;
        widget.top = widget.bottom = widget.left = widget.right = 0; widget.updateAlignment();
        this.mapLayer = this.node('V11TacticalMap', this.root, this.width, this.height);
        this.battleActorLayer = this.node('V35BattleSpineActorLayer', this.root, this.width, this.height);
        this.battleEffectLayer = this.node('V35BattlePresentationEffectLayer', this.root, this.width, this.height);
        this.hud = this.node('V11TacticalHUD', this.root, this.width, this.height);
        this.mapView = new TacticalMapView(this.ui, this.battleEffectLayer, this.battleArt);
        this.tileMapBackdrop = new TacticalTileMapBackdrop(this.mapLayer, () => {
            if (this.root.isValid && this.host) this.render();
        });
        // Mouse-wheel zoom is map-only; UI panels remain fixed-size and readable.
        this.mapLayer.on(Node.EventType.MOUSE_WHEEL, (event: any) => {
            const amount = event?.getScrollY?.() || 0;
            if (amount && !this.inputBlocked && !this.settingsOpen) this.setMapZoom(this.mapZoom + (amount > 0 ? .1 : -.1));
        }, this);
        // Global two-finger stream survives a tile-node redraw while pinch zooming.
        input.on(Input.EventType.TOUCH_MOVE, this.globalPinchMove, this);
        input.on(Input.EventType.TOUCH_END, this.globalPinchEnd, this);
        input.on(Input.EventType.TOUCH_CANCEL, this.globalPinchEnd, this);
        this.panController = new TacticalMapPanController(this.coordinator.viewState,
            () => ({ width: this.width, height: this.height }),
            pan => {
                this.mapView.setPan(pan.x, pan.y);
                this.tileMapBackdrop.setPan(pan.x, pan.y);
            });
        this.featurePort = this.createFeaturePort();
        this.detailPanel = new TacticalDetailPanel(this.featurePort);
        this.deploymentHUD = new DeploymentHUD(this.featurePort);
        this.deploymentController = new DeploymentController(this.featurePort);
        this.battleInteractionController = new BattleInteractionController(this.featurePort);
        this.battleHUD = new BattleHUD(this.featurePort, this.battleArt, () => this.skillArtRegistry);
        this.battlePredictionPanel = new BattlePredictionPanel(this.featurePort, this.gestureRouter);
        this.lifecycle = new TacticalSceneLifecycle({
            cancelGesture: () => this.gestureRouter.cancelActive(),
            cancelPan: () => this.cancelMapPan(),
            resetPrediction: () => this.battlePredictionPanel.reset(),
            resetDeployment: () => this.deploymentController.reset(),
            resetBattleInteraction: () => this.battleInteractionController.reset(),
            resetDetail: () => this.detailPanel.reset(),
            clearInspection: () => {
                this.inspectedId = null;
                this.inspectedObjectId = null;
                this.terrainInspectTile = null;
            },
        });
        this.render();
    }
    get hasPendingPresentation():boolean{return !!this.presentationDirector?.pendingCount;}
    resetPresentationCheckpoint(engineSequence:number,sessionSequence:number):void{this.presentationDirector?.resetCheckpoint(engineSequence,sessionSequence);this.motionRegistry.stopAll();this.clearDraft();this.mapView.clearPresentationCue();}
    clearOnlinePreview():void{this.clearDraft();this.render();}
    bind(host: TacticalPlaytestControllerV11, authoritativeSession?:BattleSessionPort,
        projectedHost?:()=>TacticalPlaytestControllerV11): void {
        if(authoritativeSession)this.onlineIntent=undefined;
        // Replacement of the authority must never inherit an in-flight input session.
        this.lifecycle.rebind();
        this.spineActors?.dispose(); this.spineActors = null;
        this.presentationDirector?.dispose(); this.presentationDirector = null;
        this.motionRegistry.dispose(); this.presentationReadModel = null;
        this.sessionUnsubscribe?.(); this.sessionUnsubscribe = null;
        this.session?.dispose();
        this.session = authoritativeSession ?? new TacticalV11SessionAdapter(host);
        this.commandBusy = false; this.lastSessionEventBatch = null;
        const initial = this.session.getReadModel();
        this.skillArtRegistry = new SkillPresentationRegistry();
        this.presentationReadModel = initial;
        if (!this.onlineIntent) {
            this.spineActors = new CocosBattleSpineActors(this.battleActorLayer,
                (unitId, skeleton, motions, release) => this.registerBattleSpine(unitId, skeleton, motions, release));
            let motionAvailable = false;
            let continuingUnit:string|null=null,continuationAvailable=false;
            const skillRegistry = this.skillArtRegistry;
            this.presentationDirector = new BattlePresentationDirector(initial.sessionId, initial.lastEventSequence, {
                begin: cue => {
                    const from=cue.kind==='event'?(cue.from??cue.tile):cue.kind==='projectile'?cue.sourceTile:cue.tile;
                    const to=cue.facingTile??(cue.kind==='event'?cue.tile:undefined);
                    if(from&&to)this.spineActors?.face(cue.unitId,to.x-from.x);
                    if(cue.continuation&&continuingUnit!==cue.continuation.unitId){continuationAvailable=this.motionRegistry.play(cue.continuation.unitId,cue.continuation.motion);continuingUnit=cue.continuation.unitId;}
                    motionAvailable = cue.kind !== 'damage' && cue.motion !== 'none' && this.motionRegistry.play(cue.unitId, cue.motion); },
                update: (cue, progress) => {
                    // An asynchronous model may finish loading after cue begin.
                    if(!motionAvailable&&cue.kind!=='damage'&&cue.motion!=='none')motionAvailable=this.motionRegistry.play(cue.unitId,cue.motion);
                    if(motionAvailable)this.motionRegistry.seekProgress(cue.unitId,progress*(cue.motionEnd??1));
                    if(cue.continuation){const c=cue.continuation;if(!continuationAvailable)continuationAvailable=this.motionRegistry.play(c.unitId,c.motion);if(continuationAvailable)this.motionRegistry.seekProgress(c.unitId,c.from+(c.to-c.from)*progress); }
                    const cutoutDeath=cue.kind==='event'&&cue.visual==='death'&&(this.spineActors?.applyDeathProgress(cue.unitId,progress)??false);
                    this.mapView.showPresentationCue(cue, progress, motionAvailable, cutoutDeath);
                },
                end: (cue, next) => {
                    // Keep the matching end/start gait pose across contiguous tiles; do not flash idle.
                    const walkContinues=cue.kind==='event'&&cue.visual==='move'&&next?.kind==='event'&&next.visual==='move'&&cue.unitId===next.unitId&&!!cue.tile&&!!next.from&&cue.tile.x===next.from.x&&cue.tile.y===next.from.y;
                    if(cue.motionEnd&&motionAvailable&&this.presentationDirector?.playbackMode!=='skip'){continuingUnit=cue.unitId;continuationAvailable=true;}
                    else if(!walkContinues&&cue.kind!=='damage'&&cue.kind!=='projectile'&&!(cue.kind==='event'&&cue.visual==='death'))this.motionRegistry.stop(cue.unitId);
                    if(cue.continuation?.finish){this.motionRegistry.stop(cue.continuation.unitId);continuingUnit=null;continuationAvailable=false;}
                    this.mapView.clearPresentationCue(); },
                setMode: mode => {this.motionRegistry.setMode(mode);if(mode==='skip'){this.motionRegistry.stopAll();continuingUnit=null;continuationAvailable=false;}},
                reset:()=>{this.motionRegistry.stopAll();continuingUnit=null;continuationAvailable=false;},
                dispose: () => { this.motionRegistry.dispose(); this.mapView.clearPresentationCue(); },
            }, skillRegistry);
            this.presentationDirector.setPlaybackMode(this.animationMode);
            const boundDirector = this.presentationDirector;
            try { resources.load('ravenholdt/battle-skill-presentations', JsonAsset, (error, asset) => {
                if (!error && asset && this.presentationDirector === boundDirector) skillRegistry.replaceCatalog(asset.json);
            }); } catch { /* bundled catalog remains available */ }
        }
        this.mapView.setPresentationPositionResolver((unitId,tile)=>this.presentationDirector?.positionFor(unitId,tile) ?? tile);
        this.sessionUnsubscribe = this.session.subscribe(update => {
            if (update.kind === 'events') {
                this.lastSessionEventBatch = update.batch;
                const before = update.before ?? this.presentationReadModel, after = update.after ?? this.session?.getReadModel();
                if (before && after) this.presentationDirector?.consume(update.batch, before, after);
                return;
            }
            if(projectedHost)this.host=projectedHost();
            if(update.checkpoint)this.resetPresentationCheckpoint(update.checkpoint.engineSequence,update.checkpoint.sessionSequence);
            this.presentationReadModel = update.readModel;
            this.commandBusy = false;
            this.render();
        });
        this.coordinator.bind(host, () => this.session?.getReadModel().phase ?? host.getPhase());
        this.host = host; this.tagRegistry = createTacticalTagRegistryV11(host.basePack.tagGroups); this.inspectedId = null; this.inspectedObjectId = null; this.menuTargetId = null; this.selectedHeroId = this.session.getReadModel().activeUnitId;
        this.rangePreviewUnitId = this.selectedHeroId; this.menuOriginTile = null;
        this.hoveredInteractionKey = null;
        this.tempTile = null; this.selectedSkillId = null; this.selectedInteractionActionId = null; this.pending = null;
        this.aimTile = null; this.aimDirection = null; this.terrainInspectTile = null;
        this.detailUnitId = null; this.detailObjectId = null; this.statusPopover = null; this.statusDetailPage = 0; this.statusIconPage = 0;
        this.detailOffset = 0; this.skillPage = 0; this.rosterPage = 0; this.rosterExpanded = false;
        this.deploySelectedHeroId = null;
        this.deployTab = 'detail'; this.deployDrag = null;
        this.mapZoom = 1; this.settingsOpen = false; this.infoTab = '属性';
        this.rosterDrawerOpen = false; this.configDrawerOpen = false;
        this.combatSkillsOpen = false;
        this.panController.reset();
        this.notice = this.session.getReadModel().phase === 'deployment' ? '拖动候选英雄头像到蓝色格松手上阵；地图英雄拖动换位或拖回候选区撤下'
            : '点击任意未待机英灵，规划移动或攻击';
        this.render();
    }
    setLoading(message: string): void { this.notice = message; this.render(); }
    tick(dt: number): void {
        // Fit-height visible width must use the real render-window aspect ratio.
        // Creator can keep a 1560px design Canvas when the viewport is 1280 or 1036.
        const size = this.canvas.getComponent(UITransform)?.contentSize;
        if (size && size.width > 0 && size.height > 0) {
            const win = screen.windowSize;
            const viewport = calculateTacticalViewportV12(size.width, size.height,
                win.width || size.width, win.height || size.height);
            if (Math.abs(viewport.width - this.width) > .5 || Math.abs(viewport.height - this.height) > .5) {
                this.width = viewport.width; this.height = viewport.height;
                this.root.getComponent(UITransform)?.setContentSize(this.width, this.height);
                this.mapLayer.getComponent(UITransform)?.setContentSize(this.width, this.height);
                this.battleActorLayer.getComponent(UITransform)?.setContentSize(this.width, this.height);
                this.battleEffectLayer.getComponent(UITransform)?.setContentSize(this.width, this.height);
                this.hud.getComponent(UITransform)?.setContentSize(this.width, this.height);
                this.cancelDeployDrag(); this.cancelMapPan();
                this.render();
            }
        }
        this.mapView.tick(dt);
        const hadCues = !!this.presentationDirector?.pendingCount;
        this.presentationDirector?.tick(dt);
        if (hadCues) this.mapView.refreshPresentationPositions();
        if(hadCues&&!this.hasPendingPresentation)this.render({preserveMap:true});
        this.syncBattleActorDepth();
        this.spineActors?.tick(dt);
    }
    /** Runtime evidence: native, cutout or static; no authority mutation. */
    battleAnimationDiagnostics(){return this.spineActors?.diagnostics()??[];}
    /** DEV1214: session-local visual rollback. No change to authority or production binding approvals.
     * Refuse mid-cue / mid-command transitions; re-enable starts at idle. */
    setRegisteredActorAnimationEnabled(enabled:boolean):boolean {
        if(!this.spineActors||this.commandBusy||this.hasPendingPresentation)return false;
        this.spineActors.setRegisteredCutoutEnabled(enabled);this.syncBattleActorDepth();return true;
    }
    private syncBattleActorDepth():void {
        const actors=this.spineActors;
        if(actors){
            actors.setDepthHost(this.mapView.actorDepthHost,this.mapView.actorDepthPan,()=>{
                this.mapView.syncNativeVisibility(id=>actors.hasMounted(id),id=>actors.registeredFacing(id));
                this.mapView.sortMixedActorDepth(actors.depthRows());
            });
            if(this.presentationReadModel)actors.sync(this.presentationReadModel,
                unit=>{const p=this.mapView.getStoryPoint(this.mapView.presentationTile(unit.unitId,unit.unitId===this.selectedHeroId&&this.tempTile?this.tempTile:unit.position));return {x:p.x,y:p.y+actorArtGeometry(this.mapView.presentationCell).footY};},
                this.mapView.presentationCell,this.presentationDirector?.retainedTerminalUnits);
        }
        this.mapView.syncNativeVisibility(id=>actors?.hasMounted(id)??false,id=>actors?.registeredFacing(id)??null);
        this.mapView.sortMixedActorDepth(actors?.depthRows()??[]);
    }
    destroy(): void {
        this.lifecycle.dispose();
        this.spineActors?.dispose(); this.spineActors = null;
        this.presentationDirector?.dispose(); this.presentationDirector = null;
        this.motionRegistry.dispose(); this.presentationReadModel = null;
        this.sessionUnsubscribe?.(); this.sessionUnsubscribe = null;
        this.session?.dispose(); this.session = null;
        input.off(Input.EventType.TOUCH_MOVE, this.globalPinchMove, this);
        input.off(Input.EventType.TOUCH_END, this.globalPinchEnd, this);
        input.off(Input.EventType.TOUCH_CANCEL, this.globalPinchEnd, this);
        this.mapView.clearReferences();
        this.tileMapBackdrop.dispose();
        this.battleArt.dispose();
        this.gestureRouter.dispose();
        this.coordinator.dispose();
        this.root.destroy();
        if (this.ownsCanvas) this.canvas.destroy();
    }

    /** Explicit feature port: getters never duplicate mutable data or authority. */
    private createFeaturePort(): TacticalFeaturePort {
        const v = this;
        return {
            get aimDirection() { return v.aimDirection; },
            set aimDirection(value) { v.aimDirection = value; },
            get aimTile() { return v.aimTile; },
            set aimTile(value) { v.aimTile = value; },
            get battlefield() { return v.battlefield; },
            get metrics() { return v.metrics; },
            set battlefield(value) { v.battlefield = value; },
            get deployDrag() { return v.deployDrag; },
            set deployDrag(value) { v.deployDrag = value; },
            get deployLayout() { return v.deployLayout; },
            set deployLayout(value) { v.deployLayout = value; },
            get deployLibraryRect() { return v.deployLibraryRect; },
            get deployRosterRect() { return v.deployRosterRect; },
            get deploySelectedHeroId() { return v.deploySelectedHeroId; },
            set deploySelectedHeroId(value) { v.deploySelectedHeroId = value; },
            get deploySlotRects() { return v.deploySlotRects; },
            get deployTab() { return v.deployTab; },
            set deployTab(value) { v.deployTab = value; },
            get detailDisplayMode() { return v.detailDisplayMode; },
            set detailDisplayMode(value) { v.detailDisplayMode = value; },
            get detailObjectId() { return v.detailObjectId; },
            set detailObjectId(value) { v.detailObjectId = value; },
            get detailOffset() { return v.detailOffset; },
            set detailOffset(value) { v.detailOffset = value; },
            get detailUnitId() { return v.detailUnitId; },
            set detailUnitId(value) { v.detailUnitId = value; },
            get host() { return v.host; },
            get session() { return v.session; },
            get readModel() { return v.session?.getReadModel() ?? null; },
            get commandBusy() { return v.commandBusy || v.hasPendingPresentation; },
            setCommandBusy: value => { v.commandBusy = value; },
            get onlineIntent() {return v.onlineIntent;},
            set host(value) { v.host = value; },
            get hoveredInteractionKey() { return v.hoveredInteractionKey; },
            set hoveredInteractionKey(value) { v.hoveredInteractionKey = value; },
            get hud() { return v.hud; },
            get inspectedId() { return v.inspectedId; },
            set inspectedId(value) { v.inspectedId = value; },
            get inspectedObjectId() { return v.inspectedObjectId; },
            set inspectedObjectId(value) { v.inspectedObjectId = value; },
            get menuOriginTile() { return v.menuOriginTile; },
            set menuOriginTile(value) { v.menuOriginTile = value; },
            get menuTargetId() { return v.menuTargetId; },
            set menuTargetId(value) { v.menuTargetId = value; },
            get notice() { return v.notice; },
            set notice(value) { v.notice = value; },
            get onLoad() { return v.onLoad; },
            get onRestart() { return v.onRestart; },
            get onSave() { return v.onSave; },
            get panController() { return v.panController; },
            get pending() { return v.pending; },
            set pending(value) { v.pending = value; },
            get predictionDisplayMode() { return v.predictionDisplayMode; },
            set predictionDisplayMode(value) { v.predictionDisplayMode = value; },
            get predictionDrag() { return v.predictionDrag; },
            set predictionDrag(value) { v.predictionDrag = value; },
            get predictionOverlay() { return v.predictionOverlay; },
            set predictionOverlay(value) { v.predictionOverlay = value; },
            get rangePreviewUnitId() { return v.rangePreviewUnitId; },
            set rangePreviewUnitId(value) { v.rangePreviewUnitId = value; },
            get rosterDrawerOpen() { return v.rosterDrawerOpen; },
            set rosterDrawerOpen(value) { v.rosterDrawerOpen = value; },
            get configDrawerOpen() { return v.configDrawerOpen; },
            set configDrawerOpen(value) { v.configDrawerOpen = value; },
            get rosterExpanded() { return v.rosterExpanded; },
            set rosterExpanded(value) { v.rosterExpanded = value; },
            get rosterFilterGroup() { return v.rosterFilterGroup; },
            set rosterFilterGroup(value) { v.rosterFilterGroup = value; },
            get rosterFilters() { return v.rosterFilters; },
            get settingsOpen() { return v.settingsOpen; },
            set settingsOpen(value) { v.settingsOpen = value; },
            get infoTab() { return v.infoTab; },
            set infoTab(value) { v.infoTab = value; },
            get combatSkillsOpen() { return v.combatSkillsOpen; },
            set combatSkillsOpen(value) { v.combatSkillsOpen = value; },
            get mapZoom() { return v.mapZoom; },
            setMapZoom: zoom => v.setMapZoom(zoom),
            get rosterPage() { return v.rosterPage; },
            set rosterPage(value) { v.rosterPage = value; },
            get selectedHeroId() { return v.selectedHeroId; },
            set selectedHeroId(value) { v.selectedHeroId = value; },
            get selectedInteractionActionId() { return v.selectedInteractionActionId; },
            set selectedInteractionActionId(value) { v.selectedInteractionActionId = value; },
            get selectedSkillId() { return v.selectedSkillId; },
            set selectedSkillId(value) { v.selectedSkillId = value; },
            get skillPage() { return v.skillPage; },
            set skillPage(value) { v.skillPage = value; },
            get statusPopover() { return v.statusPopover; },
            set statusPopover(value) { v.statusPopover = value; },
            get tagRegistry() { return v.tagRegistry; },
            set tagRegistry(value) { v.tagRegistry = value; },
            get tempTile() { return v.tempTile; },
            set tempTile(value) { v.tempTile = value; },
            get terrainInspectTile() { return v.terrainInspectTile; },
            set terrainInspectTile(value) { v.terrainInspectTile = value; },
            attachDeployDrag: (n, data, onTap) => v.attachDeployDrag(n, data, onTap),
            button: (name, caption, x, y, w, callback, enabled, fill) => v.button(name, caption, x, y, w, callback, enabled, fill),
            panelButton: (parent, name, caption, x, y, w, callback, enabled, fill) =>
                v.panelButton(parent, name, caption, x, y, w, callback, enabled, fill),
            cancelDeployDrag: () => v.cancelDeployDrag(),
            cancelMapPan: () => v.cancelMapPan(),
            captureDrag: (event) => v.captureDrag(event),
            chooseAimDirection: (direction) => v.chooseAimDirection(direction),
            clearDraft: () => v.clearDraft(),
            confirm: () => v.confirm(),
            dismissContextDetails: () => v.dismissContextDetails(),
            dropDeploy: (drag, p) => v.dropDeploy(drag, p),
            endDeployDrag: (event) => v.endDeployDrag(event),
            endHero: () => v.endHero(),
            gridAt: (p) => v.gridAt(p),
            hoverInteraction: (objectId, actionId) => v.hoverInteraction(objectId, actionId),
            inside: (p, r) => v.inside(p, r),
            inspect: (id) => v.inspect(id),
            label: (parent, name, value, x, y, w, h, size, color) => v.label(parent, name, value, x, y, w, h, size, color),
            local: (event) => v.local(event),
            node: (name, parent, w, h) => v.node(name, parent, w, h),
            predictionMove: (event) => v.predictionMove(event),
            predictionRelease: () => v.predictionRelease(),
            preview: (kind, options) => v.preview(kind, options),
            rect: (parent, name, x, y, w, h, fill, border) => v.rect(parent, name, x, y, w, h, fill, border),
            releaseDragCapture: () => v.releaseDragCapture(),
            render: (options) => v.render(options),
            renderActionPreview: (draft, actionName) => v.renderActionPreview(draft, actionName),
            renderDeployConfig: (host) => v.renderDeployConfig(host),
            renderDeployDetails: (host, heroId, c, top, bottom) => v.renderDeployDetails(host, heroId, c, top, bottom),
            renderDeployEquip: (c, top) => v.renderDeployEquip(c, top),
            renderDeployRoster: (host) => v.renderDeployRoster(host),
            renderDeploySkills: (host, heroId, c, top, bottom) => v.renderDeploySkills(host, heroId, c, top, bottom),
            renderDetailModeButton: () => v.renderDetailModeButton(),
            renderFloatingObjectCard: (id) => v.renderFloatingObjectCard(id),
            renderFloatingUnitCard: (id) => v.renderFloatingUnitCard(id),
            renderInteractionMenu: (objectId) => v.renderInteractionMenu(objectId),
            renderSkillTooltip: (skill) => v.renderSkillTooltip(skill),
            renderTargetMenu: (actorId, targetId) => v.renderTargetMenu(actorId, targetId),
            renderTerrainDetail: (tile) => v.renderTerrainDetail(tile),
            resetMapPan: () => v.resetMapPan(),
            roundButton: (name, caption, x, y, diameter, callback, enabled, color) => v.roundButton(name, caption, x, y, diameter, callback, enabled, color),
            selectDeploymentHero: (id) => v.selectDeploymentHero(id),
            startDeploymentBattle: () => v.startDeploymentBattle(),
            startPredictionDrag: (event) => v.startPredictionDrag(event),
            stopPredictionDrag: () => v.stopPredictionDrag(),
            tapArmedTarget: (id) => v.tapArmedTarget(id),
            tapDeploymentTile: (tile) => v.tapDeploymentTile(tile),
            tapSkill: (skill) => v.tapSkill(skill),
            tapTile: (tile) => v.tapTile(tile),
            togglePredictionDisplay: () => v.togglePredictionDisplay(),
            unitDetailLines: (id, deployment) => v.unitDetailLines(id, deployment),
        };
    }

    // P2 compatibility adapters: callers keep their existing node names, touch ordering and geometry.
    private node(name: string, parent: Node, w: number, h: number): Node {
        return this.ui.node(name, parent, w, h);
    }
    private rect(parent: Node, name: string, x: number, y: number, w: number, h: number,
        fill: Color, border?: Color): Node {
        return this.ui.rect(parent, name, x, y, w, h, fill, border);
    }
    private label(parent: Node, name: string, value: string, x: number, y: number,
        w: number, h: number, size = 13, color = C.text): Node {
        return this.ui.label(parent, name, value, x, y, w, h, size, color);
    }
    private button(name: string, caption: string, x: number, y: number, w: number,
        callback: () => void, enabled = true, fill = C.panel): Node {
        return this.ui.button(name, caption, x, y, w, callback, enabled, fill);
    }
    private local(event?: { getUILocation?: () => { x: number; y: number } }): { x: number; y: number } | null {
        return this.mapper.toLocal(event);
    }
    private inside(p: { x: number; y: number }, r: { x: number; y: number; w: number; h: number }): boolean {
        return containsTacticalPoint(p, r);
    }
    private gridAt(p: { x: number; y: number }): GridTileV11 | null {
        return this.mapView.gridAt(p);
    }
    /** UI node TOUCH_END is NOT a reliable drop event in Creator: releasing outside
     * the source dispatches TOUCH_CANCEL to that node. Capture the final release
     * on the global input stream instead. A genuine global TOUCH_CANCEL must never
     * commit a deployment/loadout edit. Both mouse and touch use this path. */
    private readonly globalDragMove = (event: any): void => {
        if (this.deployDrag) this.moveDeployDrag(event);
        else this.moveMapPan(event);
    };
    private readonly globalDragEnd = (event: any): void => {
        if (this.deployDrag) this.endDeployDrag(event);
        else this.endMapPan();
    };
    private readonly globalDragCancel = (): void => { this.cancelDeployDrag(); this.cancelMapPan(); };

    private captureDrag(startEvent?: any): boolean {
        return this.gestureRouter.capture('map-deployment', {
            move: this.globalDragMove,
            end: this.globalDragEnd,
            cancel: this.globalDragCancel,
        }, startEvent);
    }
    private releaseDragCapture(): void { this.gestureRouter.release('map-deployment'); }
    private dismissContextDetails(): void { this.detailPanel.dismissContextDetails(); }
    private cycleDetailDisplayMode(): void { this.detailPanel.cycleDetailDisplayMode(); }
    private closeDetailPanel(): void { this.detailPanel.closeDetailPanel(); }
    private renderDetailModeButton(): void { this.detailPanel.renderDetailModeButton(); }
    private inspect(id: string): void { this.detailPanel.inspect(id); }
    /** Targeting a chosen skill/interaction bypasses the generic attack/interact menu. */
    private tapArmedTarget(id: string): boolean { return this.battleInteractionController.tapArmedTarget(id); }
    private tapUnit(id: string): void { return this.battleInteractionController.tapUnit(id); }
    private tapObject(objectId: string): void { return this.battleInteractionController.tapObject(objectId); }
    private tapTile(tile: GridTileV11): void { return this.battleInteractionController.tapTile(tile); }
    private clearDraft(): void { return this.battleInteractionController.clearDraft(); }
    private preview(kind: 'cast' | 'wait' | 'move' | 'continue' | 'interact', options: {
        destination?: GridTileV11; skillId?: string;
        target?: { kind: 'unit'; unitId: string } | { kind: 'tile'; x: number; y: number; direction?: AreaDirectionV11 };
        autoApproach?: boolean; objectId?: string; interactionActionId?: string;
    } = {}): void { return this.battleInteractionController.preview(kind, options); }
    private tapSkill(skill: SkillDefinitionV11): void { return this.battleInteractionController.tapSkill(skill); }
    private chooseAimDirection(direction: AreaDirectionV11): void { return this.battleInteractionController.chooseAimDirection(direction); }
    private confirm(): void { return this.battleInteractionController.confirm(); }
    private endHero(): void { return this.battleInteractionController.endHero(); }
    private render(options: { preserveMap?: boolean } = {}): void {
        if (!this.root.isValid) return;
        this.stopPredictionDrag();
        this.cancelMapPan();
        const host = this.host;
        const currentPhase = this.session?.getReadModel().phase ?? host?.getPhase() ?? 'deployment';
        // P7: detail pagination/display mode only invalidates HUD; keep map nodes,
        // map gestures, pulse animations and unit map views intact.
        // All gameplay changes still use the full authoritative map refresh.
        const preserveMap = !!options.preserveMap && !!host && this.mapView.hasContent &&
            this.lastRenderedMapHost === host && this.lastRenderedMapPhase === currentPhase;
        const scenarioForMap = host?.deployment.scenario;
        if (scenarioForMap) this.tileMapBackdrop.ensureScenario(
            scenarioForMap.id, scenarioForMap.width, scenarioForMap.height);
        if (!preserveMap) {
            this.spineActors?.setDepthHost(null); // park before Cocos destroys the previous map tree
            // TMX art is static; only battle backdrop and interactive overlays redraw.
            const tiledNode = this.tileMapBackdrop.node;
            if (tiledNode) {
                for (const child of [...this.mapLayer.children]) {
                    if (child !== tiledNode) child.destroy();
                }
            } else {
                this.mapLayer.destroyAllChildren();
            }
            this.mapView.clearReferences();
        }
        this.hud.destroyAllChildren();
        const scenarioForLayout = host?.deployment.scenario;
        this.metrics = calculateTacticalLayoutV11(this.width, this.height,
            scenarioForLayout?.width || 6, scenarioForLayout?.height || 4, this.safeInsets);
        const layout = this.metrics;
        const phase = this.session?.getReadModel().phase ?? host?.getPhase() ?? 'deployment';
        if (host) {
            const transition = this.coordinator.observeTransition();
            if (transition) this.lifecycle.transition(transition.from, transition.to);
        }
        if (phase === 'deployment') {
            // Three-column deployment layout keeps its own chrome but reuses the same
            // tile/unit rendering path (mapContent) as combat.
            this.deployLayout = calculateDeploymentLayoutV11(this.width, this.height,
                scenarioForLayout?.width || 6, scenarioForLayout?.height || 4, this.safeInsets);
            this.battlefield = null;
            const projection = { ...this.deployLayout.map,
                cell: this.deployLayout.map.cell * this.mapZoom };
            this.mapView.setProjection(projection);
            this.tileMapBackdrop.setProjection(projection);
        } else {
            this.deployLayout = null;
            const field = calculateBattlefieldLayoutV11(this.width, this.height,
                scenarioForLayout?.width || 6, scenarioForLayout?.height || 4, this.safeInsets);
            this.battlefield = field;
            const projection = { ...field.map, cell: field.map.cell * this.mapZoom };
            this.mapView.setProjection(projection);
            this.tileMapBackdrop.setProjection(projection);
            // Map-first: no permanent right-side panel; top chrome floats above the battlefield.
            if (!preserveMap) {
            const backdrop = this.rect(this.mapLayer, 'V11BattlefieldBackdrop',
                0, 0, this.width, this.height, new Color(23, 19, 24, 255));
            backdrop.on(Node.EventType.TOUCH_END, () => {
                // Empty space outside the grid dismisses only dynamic detail popovers.
                if (this.detailDisplayMode === 'dynamic' &&
                    (this.detailUnitId || this.detailObjectId || this.statusPopover)) {
                    this.dismissContextDetails(); this.render();
                }
            }, this);
            }
            this.label(this.hud, 'V11TacticalNotice', this.notice,
                (field.left + field.right) / 2, field.bottom + 10,
                field.right - field.left - 42, 22, 11, C.muted);
        }
        if (!host) {
            this.label(this.hud, 'V11TacticalLoading', this.notice, 0, 0, this.width - 40, 60, 18);
            return;
        }
        // Shared map projection and render path; phase-specific interaction remains on facade until P4/P5.
        if ((this.battlefield?.portrait || layout.portrait)) {
            this.label(this.hud, 'V11LandscapeHint', '建议横屏操作 · 当前为纵屏紧凑布局',
                0, (this.battlefield?.top || layout.top) - 70,
                layout.right - layout.left - 20, 24, 13, C.orange);
        }
        if (!preserveMap) {
        // Cocos sibling order: backdrop < TMX < transparent grid/unit overlay.
        this.tileMapBackdrop.placeAboveBackdrop();
        this.mapView.render(host, phase, this.mapLayer, this.width, this.height, {
            selectedHeroId: this.selectedHeroId,
            inspectedId: this.inspectedId,
            rangePreviewUnitId: this.rangePreviewUnitId,
            tempTile: this.tempTile,
            pending: this.pending,
            aimTile: this.aimTile,
            aimDirection: this.aimDirection,
            selectedSkillId: this.selectedSkillId,
            selectedInteractionActionId: this.selectedInteractionActionId,
            menuTargetId: this.menuTargetId,
        }, {
            beginMapPan: event => this.beginMapPan(event),
            moveMapPan: event => {if(!this.inputBlocked)this.moveMapPan(event);},
            endMapPan: () => this.endMapPan(),
            isMapPanMoved: () => this.panController.hasMoved,
            wasMapPanCancelled: () => this.panController.wasCancelled,
            tapTile: tile => {if(!this.inputBlocked)this.tapTile(tile);},
            tapUnit: unitId => {if(!this.inputBlocked)this.tapUnit(unitId);},
            tapObject: objectId => {if(!this.inputBlocked)this.tapObject(objectId);},
            inspectTerrain: tile => { if(this.inputBlocked)return;this.terrainInspectTile = tile; this.render(); },
            inspectStatus: (unitId, effectId, group, instanceId) => {
                if(this.inputBlocked)return;
                this.inspectedId = unitId; this.detailUnitId = unitId;
                this.detailObjectId = null; this.detailDisplayMode = 'dynamic';
                this.detailPanel.setStatusGroup(group??null);
                this.statusPopover = effectId ? { unitId, effectId, instanceId } : null;
                this.statusDetailPage = 0; this.detailOffset = 0; this.render({ preserveMap: true });
            },
            attachDeployedHero: (node, heroId) => { if(this.inputBlocked)return;this.attachDeployDrag(node,
                { kind: 'hero', heroId, from: 'map' }, () => this.selectDeploymentHero(heroId));},
        }, this.tileMapBackdrop.ready, this.session?.getReadModel() ?? null);
            this.syncBattleActorDepth();
            this.lastRenderedMapHost = host;
            this.lastRenderedMapPhase = phase;
        }
        if (phase === 'deployment') this.renderDeploymentOverlay(host);
        else this.renderCombat(host);
        // Right-side drawer covers existing map/HUD; it never reflows the scene.
        if(this.storyPreviewControls&&phase==='player'&&this.battlefield&&this.session?.getReadModel().turnMode==='faction'&&!this.settingsOpen){
            const c=this.storyPreviewControls,f=this.battlefield;
            this.button('A03EndFaction','结束阵营回合',f.left+92,f.top-80,172,()=>{if(!this.inputBlocked&&!this.commandBusy&&!this.hasPendingPresentation&&c.canEndFaction()){this.clearDraft();c.endFaction();}},!this.inputBlocked&&!this.commandBusy&&!this.hasPendingPresentation&&c.canEndFaction(),C.panel);
        }
        this.renderSettingsDrawer();
    }
    private roundButton(name: string, caption: string, x: number, y: number, diameter: number,
        callback: () => void, enabled: boolean, color: Color): Node {
        return this.ui.roundButton(name, caption, x, y, diameter, callback, enabled, color);
    }
    // P3 pan gesture uses a single scene view state across deployment and combat.
    private beginMapPan(event: any): boolean {
        if (this.inputBlocked || this.settingsOpen) return false;
        if ((event?.getAllTouches?.().length || 1) > 1) return false;
        const point = this.local(event);
        if (!point) return false;
        this.panController.start(point);
        if (!this.captureDrag(event)) {
            this.panController.cancel();
            return false;
        }
        return true;
    }
    private moveMapPan(event: any): void {
        const point = this.local(event);
        if (point) this.panController.move(point);
    }
    private endMapPan(): void {
        if (!this.panController.end()) return;
        if (!this.deployDrag) this.releaseDragCapture();
    }
    private cancelMapPan(): void {
        this.panController.cancel();
        if (!this.deployDrag) this.releaseDragCapture();
    }
    private setMapPan(x: number, y: number): void { this.panController.set(x, y); }
    private resetMapPan(): void { this.panController.reset(); }
    private readonly globalPinchEnd = (): void => { this.pinchDistance = null; };
    private readonly globalPinchMove = (event: any): void => {
        if(this.inputBlocked)return;
        const points = event?.getAllTouches?.() || [];
        if (points.length !== 2 || this.settingsOpen) { this.pinchDistance = null; return; }
        const locals = points.map((touch: any) => this.mapper.toLocal({
            getUILocation: () => touch.getUILocation(),
        }));
        const layout = this.deployLayout || this.battlefield;
        if (!layout || locals.some((p: {x:number;y:number}|null) => !p ||
            p.x < layout.left || p.x > layout.right || p.y < (this.deployLayout ? layout.bottom + 80 : layout.bottom + 205) ||
            p.y > layout.top - 58)) { this.pinchDistance = null; return; }
        // Pinch is not a deployment commit. A second finger cancels any active drag.
        this.cancelDeployDrag(); this.cancelMapPan();
        const a = points[0].getUILocation(), b = points[1].getUILocation();
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinchDistance && distance > 0)
            this.setMapZoom(this.mapZoom * distance / this.pinchDistance);
        this.pinchDistance = distance;
    };
    private setMapZoom(value: number): void {
        const next = clampTacticalZoomV12(value);
        if (next === this.mapZoom) return;
        this.mapZoom = next;
        this.render();
    }
    private toggleSettingsDrawer(): void {
        this.settingsOpen = !this.settingsOpen;
        if (this.settingsOpen) {
            this.cancelDeployDrag(); this.cancelMapPan(); this.stopPredictionDrag();
        }
        this.render({ preserveMap: true });
    }
    private renderSettingsDrawer(): void {
        const field = this.battlefield || this.deployLayout;
        if (!field) return;
        const right = field.right, top = field.top, bottom = field.bottom;
        this.button('V12SettingsGear', '⚙', right - 31, top - 29, 50,
            () => this.toggleSettingsDrawer(), true, C.panel);
        if (this.presentationDirector && !this.onlineIntent && !this.settingsOpen) {
            const mode=this.presentationDirector.playbackMode;
            const rate=battleAnimationRate(mode);
            this.button('V12BattleAnimationRate', rate ? '动画 ×'+rate : '动画 '+(mode==='paused'?'暂停':'跳过'), right-116, top-29, 108,()=>{
                const i=BATTLE_ANIMATION_RATES.findIndex(([key])=>key===mode);
                this.setBattlePlaybackMode(BATTLE_ANIMATION_RATES[(i+1)%BATTLE_ANIMATION_RATES.length][0]);this.render({preserveMap:true});
            },true,C.panel);
        }
        if (!this.settingsOpen) return;
        const w = Math.min(388, this.width - 32), h = this.height - 68;
        const x = right - w / 2 - 6, y = (top + bottom) / 2 - 12;
        const overlay = this.rect(this.hud, 'V12SettingsDrawer', x, y, w, h,
            new Color(15, 22, 33, 250), C.gold);
        // Opaque hit surface stops map gestures through the drawer.
        overlay.on(Node.EventType.TOUCH_START, (event: any) => { if (event) event.propagationStopped = true; }, this);
        this.label(overlay, 'V12SettingsHeader', '⚙  系统设置', 0, h / 2 - 32, w - 90, 32, 19, C.gold);
        this.ui.panelButton(overlay, 'V12SettingsClose', '关闭', w / 2 - 44, h / 2 - 32, 76,
            () => this.toggleSettingsDrawer());
        this.ui.panelButton(overlay, 'V12SettingsSave', this.storyPreviewControls?'服务器同步':'存档', -w / 4, h / 2 - 91, w / 2 - 28,
            () => { this.settingsOpen = false; this.onSave(); });
        this.ui.panelButton(overlay, 'V12SettingsLoad', this.storyPreviewControls?'恢复连接':'读档', w / 4, h / 2 - 91, w / 2 - 28,
            () => { this.settingsOpen = false; this.onLoad(); });
        this.ui.panelButton(overlay, 'V12SettingsRestart', this.storyPreviewControls?'退出／放弃战斗':'重开', 0, h / 2 - 136, w - 32,
            () => { this.settingsOpen = false; this.onRestart(); });
        this.label(overlay, 'V12GraphicsTitle', '画质 · 预留档位（引擎联调时绑定）', 0,
            h / 2 - 193, w - 32, 27, 13, C.gold);
        this.label(overlay, 'V12SoundTitle', '音效 · 按正式音频系统接线', 0,
            h / 2 - 231, w - 32, 25, 13, C.text);
        this.label(overlay, 'V12BattleModeTitle', '战斗演出', 0,
            h / 2 - 284, w - 32, 28, 16, C.gold);
        this.label(overlay, 'V12BattleModeCurrent', '● 地图内完成（当前）', 0,
            h / 2 - 322, w - 32, 24, 14, C.text);
        if (this.presentationDirector && !this.onlineIntent) {
            const mode = this.presentationDirector.playbackMode;
            const choices = BATTLE_ANIMATION_RATES;
            choices.forEach(([value, rate], i) => this.ui.panelButton(overlay, 'V35PresentationMode_' + value,
                (value === mode ? '● ' : '') + '×'+rate, (i - 2) * (w - 26) / 5, h / 2 - 360, (w - 42) / 5,
                () => { this.setBattlePlaybackMode(value); this.render({ preserveMap: true }); }, true, value === mode ? C.action : C.panel));
            (['paused','skip'] as const).forEach((value,i)=>this.ui.panelButton(overlay,'V35PresentationMode_'+value,
                (value===mode?'● ':'')+(value==='paused'?'暂停':'跳过'),(i-.5)*(w-30)/2,h/2-405,(w-42)/2,
                ()=>{this.setBattlePlaybackMode(value);this.render({preserveMap:true});},true,value===mode?C.action:C.panel));
        } else this.label(overlay, 'V12BattleModeReserved', '在线演出等待权威事件协议', 0,
            h / 2 - 355, w - 32, 32, 12, C.muted);
    }

    // =====================================================================
    // Deployment (new): one shared map + overlay top bar + bottom drawer +
    // floating hero/skill panel. Tap-first; the legacy drag editor is gone.
    // =====================================================================
    private renderDeploymentOverlay(host: TacticalPlaytestControllerV11): void { return this.deploymentHUD.renderDeploymentOverlay(host); }

    /** Left candidate column: paginated hero cards, whole column is the bench drop target. */
    private renderDeployRoster(host: TacticalPlaytestControllerV11): void { return this.deploymentHUD.renderDeployRoster(host); }

    /** Right config column: tabs 详情/技能/装备. */
    private renderDeployConfig(host: TacticalPlaytestControllerV11): void { return this.deploymentHUD.renderDeployConfig(host); }

    private renderDeployDetails(host: TacticalPlaytestControllerV11, heroId: string, c: { x: number; y: number; w: number; h: number }, top: number, bottom: number): void { return this.deploymentHUD.renderDeployDetails(host, heroId, c, top, bottom); }

    private renderDeploySkills(host: TacticalPlaytestControllerV11, heroId: string, c: { x: number; y: number; w: number; h: number }, top: number, bottom: number): void { return this.deploymentHUD.renderDeploySkills(host, heroId, c, top, bottom); }

    private renderDeployEquip(c: { x: number; y: number; w: number; h: number }, top: number): void { return this.deploymentHUD.renderDeployEquip(c, top); }

    // =====================================================================
    // Deployment drag: hero (roster/map) and skill (library/slot)
    // =====================================================================
    private attachDeployDrag(n: Node, data: {
        kind: 'hero' | 'skill'; heroId: string; skillId?: string;
        slot?: number; from: 'roster' | 'map' | 'slot' | 'library';
    }, onTap: () => void): void { return this.deploymentController.attachDeployDrag(n, data, onTap); }
    private moveDeployDrag(event: any): void { return this.deploymentController.moveDeployDrag(event); }
    private endDeployDrag(event: any): void { return this.deploymentController.endDeployDrag(event); }
    private cancelDeployDrag(): void { return this.deploymentController.cancelDeployDrag(); }
    private dropDeploy(drag: DeployDragV11, p: { x: number; y: number }): void { return this.deploymentController.dropDeploy(drag, p); }

    private panelButton(parent: Node, name: string, caption: string, x: number, y: number, w: number,
        callback: () => void, enabled = true, fill = C.panel): Node {
        return this.ui.panelButton(parent, name, caption, x, y, w, callback, enabled, fill);
    }

    private tapDeploymentTile(tile: GridTileV11): void { return this.deploymentController.tapDeploymentTile(tile); }

    private selectDeploymentHero(id: string): void { return this.deploymentController.selectDeploymentHero(id); }

    private equipDeploySkill(heroId: string, skillId: string): void { return this.deploymentController.equipDeploySkill(heroId, skillId); }

    private unequipDeploySkill(heroId: string, slot: number): void { return this.deploymentController.unequipDeploySkill(heroId, slot); }

    private benchDeployHero(heroId: string): void { return this.deploymentController.benchDeployHero(heroId); }

    private startDeploymentBattle(): void { return this.deploymentController.startDeploymentBattle(); }

    /** @deprecated Legacy drag/roster deployment panel. Retained only as reference; never called. */
    /** Combat is map-first. Details, target menus and predictions float only when requested. */
    private renderCombat(host: TacticalPlaytestControllerV11): void { return this.battleHUD.renderCombat(host); }
    private renderTerrainDetail(tile: GridTileV11): void { this.detailPanel.renderTerrainDetail(tile); }
    private renderSkillTooltip(skill: SkillDefinitionV11): void { this.detailPanel.renderSkillTooltip(skill); }
    /** Mouse hover is planning only: never commits a movement, action, or interaction. */
    private hoverInteraction(objectId: string, actionId: string): void { return this.battleInteractionController.hoverInteraction(objectId, actionId); }
    private renderTargetMenu(actorId: string, targetId: string): void { return this.battleHUD.renderTargetMenu(actorId, targetId); }
    private renderInteractionMenu(objectId: string): void { return this.battleHUD.renderInteractionMenu(objectId); }
    /** Prediction dragging is a view-only gesture. No battle commands are issued. */
    private readonly predictionMove = (event: any): void => { return this.battlePredictionPanel.predictionMove(event); };
    private readonly predictionRelease = (): void => { return this.battlePredictionPanel.predictionRelease(); };
    private stopPredictionDrag(): void { return this.battlePredictionPanel.stopPredictionDrag(); }
    private startPredictionDrag(event: any): void { return this.battlePredictionPanel.startPredictionDrag(event); }
    private togglePredictionDisplay(): void { return this.battlePredictionPanel.togglePredictionDisplay(); }
    private pager(parent: Node, prefix: string, x: number, y: number, height: number,
        page: number, pages: number, onPage: (next: number) => void): void {
        this.ui.pager(parent, prefix, x, y, height, page, pages, onPage);
    }
    private renderActionPreview(draft: BattlePreview, actionName: string): void { return this.battlePredictionPanel.renderActionPreview(draft, actionName); }

    private renderFloatingUnitCard(id: string): void { this.detailPanel.renderFloatingUnitCard(id); }
    private renderFloatingObjectCard(id: string): void { this.detailPanel.renderFloatingObjectCard(id); }
    private unitDetailLines(id: string, deployment: boolean): readonly string[] {
        return this.detailPanel.unitDetailLines(id, deployment);
    }

}
