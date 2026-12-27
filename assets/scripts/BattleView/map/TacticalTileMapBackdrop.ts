import * as cocos from 'cc';
import { Layers, Node, UITransform, resources, Sprite, SpriteFrame } from 'cc';
import type { TacticalMapProjection } from './TacticalMapProjection';
import type { TacticalPoint } from '../input/TacticalGeometry';

import {SCENARIO_MAPS, HD_SCENARIO_MAPS, HD_MAP_TILE_SIZE} from './TacticalMapRegistry';

interface TiledMapLike {
    tmxAsset: unknown;
    enableCulling: boolean;
    getMapSize(): { width: number; height: number };
    getTileSize(): { width: number; height: number };
}
interface TiledRuntime {
    TiledMap?: new () => TiledMapLike;
    TiledMapAsset?: new () => unknown;
}

/** Pure layout calculation: logical (0,0) is top-left; the visual tilemap is center-anchored. */
export function placementForTacticalTmx(
    projection: TacticalMapProjection,
    tileWidth: number,
    tileHeight: number,
    pan: TacticalPoint = { x: 0, y: 0 },
): { x: number; y: number; scaleX: number; scaleY: number } {
    if (tileWidth <= 0 || tileHeight <= 0 || projection.cell <= 0) {
        throw new Error('Invalid TMX tile size or tactical projection');
    }
    return {
        x: projection.cx + pan.x,
        y: projection.cy + pan.y,
        scaleX: projection.cell / tileWidth,
        scaleY: projection.cell / tileHeight,
    };
}

/**
 * Persistent, optional TMX visual layer. The battle engine NEVER reads TMX collision,
 * spawns or terrain rules; those remain exclusively in ScenarioDefinitionV11.
 * On missing assets / incompatible dimensions, the legacy drawn grid stays visible.
 * Creator UI_2D and center anchor are required for projection alignment.
 */
export class TacticalTileMapBackdrop {
    private readonly available: boolean;
    private mapNode: Node | null = null;
    private hdFrame: (SpriteFrame & { decRef?(): unknown }) | null = null;
    private tileWidth = 0;
    private tileHeight = 0;
    private projection: TacticalMapProjection | null = null;
    private pan: TacticalPoint = { x: 0, y: 0 };
    private scenarioKey = '';
    private sequence = 0;
    private disposed = false;

    constructor(private readonly parent: Node, private readonly changed: () => void) {
        const runtime = cocos as unknown as TiledRuntime;
        this.available = typeof runtime.TiledMap === 'function' &&
            typeof runtime.TiledMapAsset === 'function';
    }

    get node(): Node | null {
        return this.mapNode?.isValid ? this.mapNode : null;
    }
    get ready(): boolean { return !!this.node; }

    /** Does nothing in the project's existing headless Cocos mocks. */
    ensureScenario(scenarioId: string, width: number, height: number): void {
        const resourcePath = SCENARIO_MAPS[scenarioId];
        const key = `${scenarioId}:${width}x${height}:${resourcePath ?? ''}`;
        if (this.disposed || key === this.scenarioKey) return;
        this.scenarioKey = key;
        const token = ++this.sequence;
        this.removeMap();
        const hdPath = HD_SCENARIO_MAPS[scenarioId];
        if (hdPath && typeof Sprite === 'function' && typeof SpriteFrame === 'function') {
            resources.load(hdPath, SpriteFrame, (err, frame) => {
                if (this.disposed || token !== this.sequence || !this.parent.isValid) return;
                if (!err && frame && frame.originalSize.width === width * HD_MAP_TILE_SIZE &&
                    frame.originalSize.height === height * HD_MAP_TILE_SIZE) {
                    let node: Node | null = null;
                    try {
                        node = new Node('V11HDMapBackdrop'); node.layer = Layers.Enum.UI_2D; node.parent = this.parent;
                        const transform = node.addComponent(UITransform);
                        transform.anchorX = .5; transform.anchorY = .5;
                        const sprite = node.addComponent(Sprite); sprite.sizeMode = Sprite.SizeMode.CUSTOM;
                        sprite.spriteFrame = frame;
                        transform.setContentSize(width * HD_MAP_TILE_SIZE, height * HD_MAP_TILE_SIZE);
                        const retained = frame as SpriteFrame & { addRef?(): unknown; decRef?(): unknown };
                        if (retained.addRef && retained.decRef) { retained.addRef(); this.hdFrame = retained; }
                        this.mapNode = node; this.tileWidth = this.tileHeight = HD_MAP_TILE_SIZE;
                        this.applyPlacement(); this.changed(); return;
                    } catch (error) { node?.destroy(); this.removeMap(); console.warn('[TacticalHDMap] fallback', error); }
                }
                this.loadTmx(resourcePath, width, height, token);
            });
        } else this.loadTmx(resourcePath, width, height, token);
    }
    private loadTmx(resourcePath: string | undefined, width: number, height: number, token: number): void {
        if (!this.available || !resourcePath) return;
        const runtime = cocos as unknown as Required<TiledRuntime>;
        resources.load(resourcePath, runtime.TiledMapAsset, (err, asset) => {
            if (this.disposed || token !== this.sequence || !this.parent.isValid) return;
            if (err || !asset) {
                console.warn(`[TacticalTileMap] TMX unavailable: ${resourcePath}`, err);
                return; // keep current JSON-driven grid fallback
            }
            let map: Node | null = null;
            try {
                map = new Node('V11TiledMapBackdrop');
                map.layer = Layers.Enum.UI_2D;
                map.parent = this.parent;
                const transform = map.addComponent(UITransform);
                // TiledMap's generated layers use the map center as their visual origin.
                transform.anchorX = 0.5;
                transform.anchorY = 0.5;
                const tiled = map.addComponent(runtime.TiledMap);
                tiled.enableCulling = false; // small map: avoid culling artifacts
                tiled.tmxAsset = asset;
                const mapSize = tiled.getMapSize();
                const tileSize = tiled.getTileSize();
                if (mapSize.width !== width || mapSize.height !== height ||
                    tileSize.width <= 0 || tileSize.height <= 0) {
                    throw new Error(`TMX ${mapSize.width}x${mapSize.height} / ` +
                        `${tileSize.width}x${tileSize.height} is incompatible with ` +
                        `JSON ${width}x${height}`);
                }
                this.tileWidth = tileSize.width;
                this.tileHeight = tileSize.height;
                this.mapNode = map;
                this.applyPlacement();
                this.changed(); // redraw transparent highlights above the newly loaded TMX
            } catch (error) {
                console.warn(`[TacticalTileMap] Cannot create ${resourcePath}:`, error);
                map?.destroy();
                this.mapNode = null;
            }
        });
    }

    setProjection(projection: TacticalMapProjection): void {
        this.projection = projection;
        this.applyPlacement();
    }
    setPan(x: number, y: number): void {
        this.pan = { x, y };
        this.applyPlacement();
    }
    /** Call after drawing the battlefield backdrop and before generating interaction nodes. */
    placeAboveBackdrop(): void {
        const n = this.node;
        if (n) (n as Node & { setSiblingIndex(index: number): void })
            .setSiblingIndex(this.parent.children.length - 1);
    }
    dispose(): void {
        this.disposed = true;
        ++this.sequence; // ignore late resource callbacks during route/restart
        this.removeMap();
    }
    private applyPlacement(): void {
        const n = this.node;
        if (!n || !this.projection) return;
        const placement = placementForTacticalTmx(this.projection,
            this.tileWidth, this.tileHeight, this.pan);
        n.setPosition(placement.x, placement.y);
        n.setScale(placement.scaleX, placement.scaleY);
    }
    private removeMap(): void {
        this.mapNode?.destroy();
        this.mapNode = null;
        this.hdFrame?.decRef?.(); this.hdFrame = null;
        this.tileWidth = 0;
        this.tileHeight = 0;
    }
}
