/**
 * 《鸦巢堡》v0.8 美术适配层。
 * 只负责加载/放置 SpriteFrame 与逐帧氛围动画，绝不改动五区域命中、商业规则或投影时钟。
 * 资源须先经 Cocos Editor 3.8.8 导入；兼容 PNG SpriteFrame 子资产及 ImageAsset 回退。
 * 未导入/加载失败：保留原 Graphics 占位与原有全部交互。
 */
import {
    Color, Graphics, JsonAsset, Label, Layers, Node, resources, Sprite, SpriteFrame,
    UIOpacity, UITransform,
} from 'cc';
import * as cocos from 'cc';
import { FortressProjection, HotspotsDocument, REGION_L1_RESOLVE_CHAIN } from '../FortressContracts';
import { getFortressVisibleBounds } from './FortressViewport';
import { mountRegionStatusArt, RegionStatusArtHandle } from './FortressRegionStatusArt';
import { mountRegionUnlockArt, RegionUnlockArtHandle } from './FortressRegionUnlockArt';

type ArtRect = readonly [number, number, number, number];
interface ArtPlacement {
    id: string;
    path: string;
    rect: ArtRect;
    opacity?: number;
    flipX?: boolean;
    regionId?: string;
    decorationId?: string;
    lockedPath?: string;
    seam?: { widthScale: number; height: number; bottomInset: number; opacity: number };
}
interface FlipbookPlacement {
    id: string;
    framePrefix: string;
    frameCount: number;
    fps: number;
    rect: ArtRect;
    afterLayer: string;
    phase?: number;
    opacity?: number;
    flipX?: boolean;
    speedX?: number;
    bobY?: number;
    loopX?: readonly [number, number];
}
interface FogMotion { layerId: string; speedX: number; }
interface ArtLayout {
    canvas: { w: number; h: number };
    layers: ArtPlacement[];
    effects?: FlipbookPlacement[];
    fogMotion?: FogMotion[];
}
interface ActiveFlipbook {
    node: Node;
    sprite: Sprite;
    frames: Array<SpriteFrame | null>;
    def: FlipbookPlacement;
    elapsed: number;
    x: number;
    originY: number;
    index: number;
}
interface ActiveFog {
    primary: Node;
    duplicate: Node;
    originX: number;
    originY: number;
    width: number;
    speedX: number;
    distance: number;
}
interface RegionArt {
    normal: Node;
    ruin: Node | null;
    regionId: string;
    rect: ArtRect;
    hasNormal: boolean;
    hasRuin: boolean;
}

const PREFIX = 'fortress/art/';
const ART_LAYOUT = 'fortress/fortress_art_layout';
const RESOURCE_PATH = /^[a-z0-9_/]+$/;
const REGION_LOCKED = REGION_L1_RESOLVE_CHAIN[0];
/** UI 视觉字号。不是热点几何，避免 Creator 默认 40px Label 挤爆资源胶囊/左栏。 */
const FONT_HUD_VALUE = 18;
const FONT_LEVEL_BADGE = 21;
const FONT_DOCK_LABEL = 16;
const FONT_RAIL_LABEL = 13;
const DOCK_FRAME_PAD = 10;

const BUILDING_IDS = [
    'HL01', 'HL02', 'PR01', 'PR02', 'PR03', 'PR04', 'PR05', 'PR06',
    'MI01', 'MI02', 'MI03', 'MI04', 'RE01', 'RE02', 'CM01', 'CM02',
] as const;
const KNOWN_BUILDING_IDS = new Set<string>(BUILDING_IDS);
const RESOURCE_ICONS: Readonly<Record<string, string>> = {
    stamina: 'ui/chrome/ui_icon_res_stamina',
    soul: 'ui/hud/ui_icon_res_soul',
    gold: 'ui/hud/ui_icon_res_gold',
    material: 'ui/hud/ui_icon_res_brick',
    wood: 'ui/hud/ui_icon_res_wood',
    stone: 'ui/hud/ui_icon_res_stone',
    seasonCoin: 'ui/chrome/ui_icon_res_seasoncoin',
    premiumCurrency: 'ui/chrome/ui_icon_res_gem',
};
const RAIL_ICONS: Readonly<Record<string, string>> = {
    activity: 'ui/chrome/ui_icon_rail_activity',
    mainQuest: 'ui/chrome/ui_icon_rail_mainquest',
    sideQuest: 'ui/chrome/ui_icon_rail_sidequest',
    achievement: 'ui/chrome/ui_icon_rail_achievement',
    news: 'ui/chrome/ui_icon_rail_news',
    mail: 'ui/chrome/ui_icon_rail_mail',
    tech: 'ui/icon/ui_icon_bld_atlas', // 没有独立科技图标，仍用原 Label，不绘制整图集
};
const DOCK_ICONS = ['collect', 'expedition', 'queue', 'shop', 'more'] as const;
const NINE_SLICE: Readonly<Record<string, readonly [number, number, number, number]>> = {
    'ui/hud/ui_hud_top_9s': [44, 44, 8, 8],
    'ui/hud/ui_hud_res_chip_9s': [19, 19, 16, 16],
    'ui/dock/ui_dock_bar_9s': [48, 48, 10, 10],
    'ui/panel/ui_panel_blddetail_9s': [27, 27, 27, 27],
    'ui/panel/ui_panel_queue_9s': [27, 27, 27, 27],
    'ui/panel/ui_panel_cost_row_9s': [14, 14, 14, 14],
    'ui/deco/ui_deco_ribbon_9s': [67, 67, 20, 20],
    'ui/btn/ui_btn_primary_9s': [18, 18, 18, 18],
    'ui/btn/ui_btn_secondary_9s': [18, 18, 18, 18],
    'ui/btn/ui_btn_dock_entry_9s': [18, 18, 18, 18],
    'ui/btn/ui_btn_collect_9s': [18, 18, 18, 18],
};

function childNamed(node: Node, name: string): Node | null {
    return node.children.find((child) => child.name === name) ?? null;
}
function descendants(node: Node, name: string): Node | null {
    if (node.name === name) return node;
    for (const child of node.children) {
        const found = descendants(child, name);
        if (found !== null) return found;
    }
    return null;
}
function clearPlaceholder(node: Node): void {
    // Cocos Graphics.clear() 存在，但旧 cc-unified-shim 未声明，保持冻结类型桩不动。
    const g = node.getComponent(Graphics) as (Graphics & { clear?: () => void }) | null;
    g?.clear?.();
}
function positionOf(rect: ArtRect, hotspots: HotspotsDocument): { x: number; y: number } {
    const full = hotspots.meta.frames.fullCanvas;
    return {
        x: rect[0] + rect[2] / 2 - (full.x + full.w / 2),
        y: full.y + full.h / 2 - (rect[1] + rect[3] / 2),
    };
}
function parseLayout(raw: unknown, hs: HotspotsDocument): ArtLayout {
    if (raw === null || typeof raw !== 'object') throw new Error('art layout missing');
    const doc = raw as ArtLayout;
    const full = hs.meta.frames.fullCanvas;
    if (doc.canvas?.w !== full.w || doc.canvas?.h !== full.h || !Array.isArray(doc.layers))
        throw new Error('art layout canvas does not match hotspots.fullCanvas');
    const ids = new Set<string>();
    const regionIds = new Set<string>();
    const expected = new Set(hs.regions.map(r => r.id));
    const decorations = new Map(hs.decorations.map(deco => [deco.id, deco]));
    const decorationIds = new Set<string>();
    for (const def of doc.layers) {
        if (!def || typeof def.id !== 'string' || ids.has(def.id)
            || typeof def.path !== 'string' || !RESOURCE_PATH.test(def.path)
            || !Array.isArray(def.rect) || def.rect.length !== 4
            || def.rect.some(n => !Number.isFinite(n)) || def.rect[2] <= 0 || def.rect[3] <= 0)
            throw new Error('invalid or duplicate art placement: ' + String(def?.id));
        ids.add(def.id);
        if (def.regionId !== undefined) {
            if (!expected.has(def.regionId) || regionIds.has(def.regionId))
                throw new Error('invalid art region key: ' + def.regionId);
            regionIds.add(def.regionId);
            if (def.lockedPath !== undefined && !RESOURCE_PATH.test(def.lockedPath))
                throw new Error('invalid locked art path: ' + def.lockedPath);
        }
        if (def.decorationId !== undefined) {
            const deco = decorations.get(def.decorationId);
            if (def.regionId !== undefined || deco === undefined || decorationIds.has(def.decorationId)
                || deco.interactive !== false || def.path !== `bld/${deco.sprite}`
                || Math.abs(def.rect[0] + def.rect[2] / 2 - (deco.visual.x + deco.visual.w / 2)) > 1
                || Math.abs(def.rect[1] + def.rect[3] - deco.groundY) > 1)
                throw new Error('invalid noninteractive art decoration: ' + def.decorationId);
            decorationIds.add(def.decorationId);
        }
        if (def.opacity !== undefined && (!Number.isFinite(def.opacity) || def.opacity < 0 || def.opacity > 255))
            throw new Error('invalid opacity on ' + def.id);
        if (def.seam !== undefined) {
            const seam = def.seam;
            if (!def.regionId || !Number.isFinite(seam.widthScale) || seam.widthScale < 0.5 || seam.widthScale > 2
                || !Number.isFinite(seam.height) || seam.height <= 0 || seam.height > 180
                || !Number.isFinite(seam.bottomInset) || seam.bottomInset < 0 || seam.bottomInset > def.rect[3]
                || !Number.isFinite(seam.opacity) || seam.opacity < 0 || seam.opacity > 255)
                throw new Error('invalid region ground seam on ' + def.id);
        }
    }
    if (regionIds.size !== expected.size) throw new Error('art manifest must contain exactly five region sprites');
    for (const effect of doc.effects ?? []) {
        if (!effect || typeof effect.id !== 'string' || ids.has(effect.id)
            || typeof effect.afterLayer !== 'string' || !ids.has(effect.afterLayer)
            || !RESOURCE_PATH.test(effect.framePrefix) || !effect.framePrefix.endsWith('_')
            || !Number.isInteger(effect.frameCount) || effect.frameCount < 2 || effect.frameCount > 12
            || !Number.isFinite(effect.fps) || effect.fps < 0.25 || effect.fps > 24
            || !Array.isArray(effect.rect) || effect.rect.length !== 4
            || effect.rect.some(n => !Number.isFinite(n)) || effect.rect[2] <= 0 || effect.rect[3] <= 0
            || !Number.isFinite(effect.speedX ?? 0) || Math.abs(effect.speedX ?? 0) > 160
            || !Number.isFinite(effect.bobY ?? 0) || Math.abs(effect.bobY ?? 0) > 40
            || !Number.isFinite(effect.phase ?? 0) || (effect.phase ?? 0) < 0
            || !Number.isFinite(effect.opacity ?? 255) || (effect.opacity ?? 255) < 0 || (effect.opacity ?? 255) > 255)
            throw new Error('invalid atmospheric effect: ' + String(effect?.id));
        if (effect.loopX !== undefined && (!Array.isArray(effect.loopX) || effect.loopX.length !== 2
            || !Number.isFinite(effect.loopX[0]) || !Number.isFinite(effect.loopX[1])
            || effect.loopX[1] <= effect.loopX[0]))
            throw new Error('invalid atmosphere wrap interval: ' + effect.id);
        ids.add(effect.id);
    }
    for (const motion of doc.fogMotion ?? []) {
        if (!motion || !doc.layers.some(layer => layer.id === motion.layerId && layer.path.startsWith('atm/'))
            || !Number.isFinite(motion.speedX) || motion.speedX === 0 || Math.abs(motion.speedX) > 100)
            throw new Error('invalid fog motion: ' + String(motion?.layerId));
    }
    return doc;
}

export interface FortressArtHandle {
    /** 业务状态变更后同步五态/L2 指示、残骸替换和重建组件皮肤。 */
    syncHome(projection: FortressProjection): void;
    skinRegionList(root: Node): void;
    skinBuildingDetail(root: Node): void;
    skinTechPanel(root: Node): void;
    /** 由 FortressModule 的 dt 驱动；latestProjection 使用 HomeView 的唯一时钟投影。 */
    tick(dt: number, latestProjection?: FortressProjection): void;
    /** 接入设置页的「减少动态」开关后可直接调用；不读系统级偏好。 */
    setReducedMotion(reduced: boolean): void;
    /** 玩家点击可跳到已确认的最终视觉，不会修改真实队列/等级。 */
    skipTransitions(): void;
    destroy(): void;
}

/**
 * artRoot 在 HomeRoot 之前插入 ModuleRoot，保证画面底板不会截获热点/UI。
 * 主城五区域仍仅由旧 `region_Rxx` Button 接受点击。
 */
export function attachFortressArtwork(
    artRoot: Node,
    homeRoot: Node,
    hotspots: HotspotsDocument,
    initialProjection: FortressProjection,
): FortressArtHandle {
    let disposed = false;
    let projection = initialProjection;
    let reportedLoadIssue = false;
    let reportedImageFallback = false;
    // Creator 新导入 PNG 未必有 /spriteFrame 子资产，但 ImageAsset 本体始终可加载。
    // 一次成功回退后，本次主城优先走 ImageAsset，避免对 100 多张图片逐个请求不存在的子资产。
    let preferImageAsset = false;
    const cache = new Map<string, SpriteFrame | null>();
    const waiters = new Map<string, Array<(frame: SpriteFrame | null) => void>>();
    const requestedSkin = new WeakMap<Node, string>();
    const regions = new Map<string, RegionArt>();
    const flipbooks: ActiveFlipbook[] = [];
    const movingFog: ActiveFog[] = [];
    let statusArt: RegionStatusArtHandle | null = null;
    let unlockArt: RegionUnlockArtHandle | null = null;
    let reducedMotion = false;
    let updateDockFrame: (() => void) | null = null;

    const getFrame = (path: string, callback: (frame: SpriteFrame | null) => void): void => {
        if (disposed || !RESOURCE_PATH.test(path)) return;
        if (cache.has(path)) { callback(cache.get(path) ?? null); return; }
        const pending = waiters.get(path);
        if (pending) { pending.push(callback); return; }
        waiters.set(path, [callback]);
        let nativeError = '';
        let imageError = '';
        const finish = (asset: SpriteFrame | null): void => {
            cache.set(path, asset);
            const list = waiters.get(path) ?? [];
            waiters.delete(path);
            if (asset === null && !reportedLoadIssue) {
                reportedLoadIssue = true;
                console.warn('[fortress-art] 贴图两种加载方式均失败：' + path
                    + '；SpriteFrame=' + nativeError + '；ImageAsset=' + imageError
                    + '。保留原色块占位，请检查资源是否在 assets/resources/fortress/art。');
            }
            if (!disposed) for (const cb of list) cb(asset);
        };
        const imageCtor = (cocos as unknown as { ImageAsset?: new (...args: any[]) => unknown }).ImageAsset;
        const frameFactory = SpriteFrame as unknown as {
            createWithImage?: (image: unknown) => SpriteFrame;
        };
        const loadImage = (onFailure: () => void): void => {
            if (!imageCtor || !frameFactory.createWithImage) {
                imageError = 'ImageAsset 或 SpriteFrame.createWithImage 不可用';
                onFailure();
                return;
            }
            resources.load(PREFIX + path, imageCtor, (err, image) => {
                if (!err && image !== null) {
                    try {
                        const frame = frameFactory.createWithImage!(image);
                        if (frame !== null) {
                            preferImageAsset = true;
                            if (!reportedImageFallback) {
                                reportedImageFallback = true;
                                console.info('[fortress-art] PNG 以 ImageAsset 读取并生成 SpriteFrame：' + path);
                            }
                            finish(frame);
                            return;
                        }
                        imageError = 'createWithImage 返回 null';
                    } catch (e) {
                        imageError = 'createWithImage: ' + String(e);
                    }
                } else {
                    imageError = err ? err.message : 'ImageAsset 为空';
                }
                onFailure();
            });
        };
        const loadNative = (onFailure: () => void): void => {
            resources.load(PREFIX + path + '/spriteFrame', SpriteFrame, (err, frame) => {
                if (!err && frame !== null) { finish(frame); return; }
                nativeError = err ? err.message : 'SpriteFrame 为空';
                onFailure();
            });
        };
        // 两条路径都检查，回调只在成功或最终失败时触发，避免过早缓存 null。
        if (preferImageAsset) loadImage(() => loadNative(() => finish(null)));
        else loadNative(() => loadImage(() => finish(null)));
    };

    const spriteNode = (parent: Node, name: string, w: number, h: number): { node: Node; sprite: Sprite } => {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        node.addComponent(UITransform).setContentSize(w, h);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        (sprite as Sprite & { trim?: boolean }).trim = false;
        parent.addChild(node);
        return { node, sprite };
    };

    const drawPlacement = (def: ArtPlacement, path: string, suffix: string,
        onReady?: () => void): Node => {
        const [x, y, w, h] = def.rect;
        const visual = spriteNode(artRoot, `${def.id}_${suffix}`, w, h);
        const pos = positionOf([x, y, w, h], hotspots);
        visual.node.setPosition(pos.x, pos.y);
        if (def.flipX) visual.node.setScale(-1, 1, 1);
        if (def.opacity !== undefined) visual.node.addComponent(UIOpacity).opacity = def.opacity;
        getFrame(path, (frame) => {
            if (frame === null || !visual.node.isValid) return;
            visual.sprite.spriteFrame = frame;
            onReady?.();
        });
        return visual.node;
    };

    /** 半透明椭圆接地阴影先于该建筑绘制，遮盖各独立 PNG 与道路/石阶的硬切边。 */
    const drawGroundSeam = (def: ArtPlacement): void => {
        if (def.seam === undefined) return;
        const [x, y, w, h] = def.rect;
        const seam = def.seam;
        drawPlacement({
            id: def.id + '_ground',
            path: 'derived/terrain_contact_shadow',
            rect: [x - (w * (seam.widthScale - 1)) / 2,
                y + h - seam.bottomInset - seam.height / 2,
                w * seam.widthScale, seam.height],
            opacity: seam.opacity,
        }, 'derived/terrain_contact_shadow', 'seam');
    };

    /** 烟雾、鸦群、火星逐帧显示；每个帧是一张独立的 PNG，避免编辑器图集子资源设置差异。 */
    const drawFlipbook = (def: FlipbookPlacement): void => {
        const [,, w, h] = def.rect;
        const visual = spriteNode(artRoot, 'atmosphere_' + def.id, w, h);
        const origin = positionOf(def.rect, hotspots);
        visual.node.setPosition(origin.x, origin.y);
        if (def.flipX) visual.node.setScale(-1, 1, 1);
        if (def.opacity !== undefined) visual.node.addComponent(UIOpacity).opacity = def.opacity;
        const frames = Array<SpriteFrame | null>(def.frameCount).fill(null);
        const current: ActiveFlipbook = {
            node: visual.node, sprite: visual.sprite, frames, def,
            elapsed: def.phase ?? 0, x: origin.x, originY: origin.y, index: -1,
        };
        flipbooks.push(current);
        for (let i = 0; i < def.frameCount; i++) {
            const framePath = def.framePrefix + String(i + 1).padStart(2, '0');
            getFrame(framePath, frame => {
                if (frame === null || !current.node.isValid) return;
                current.frames[i] = frame;
                const frameIndex = Math.floor(current.elapsed * def.fps) % def.frameCount;
                if (frameIndex === i) current.sprite.spriteFrame = frame;
            });
        }
    };

    /** 同源双片循环：一片向画面外滑走时，另一片无缝补位，且复用同一 SpriteFrame 缓存。 */
    const drawMovingFog = (def: ArtPlacement, primary: Node, speedX: number): void => {
        const [, , w, h] = def.rect;
        const twin = spriteNode(artRoot, 'atmosphere_' + def.id + '_tile', w, h);
        const origin = positionOf(def.rect, hotspots);
        if (def.opacity !== undefined) twin.node.addComponent(UIOpacity).opacity = def.opacity;
        getFrame(def.path, frame => {
            if (frame && twin.node.isValid) twin.sprite.spriteFrame = frame;
        });
        twin.node.setPosition(origin.x + (speedX < 0 ? w : -w), origin.y);
        movingFog.push({
            primary, duplicate: twin.node, originX: origin.x, originY: origin.y,
            width: w, speedX, distance: 0,
        });
    };

    const syncRegionArt = (): void => {
        for (const [id, art] of regions) {
            if (!art.hasNormal) continue;
            const locked = projection.resolveRegionL1(projection.regionL1Input(id)) === REGION_LOCKED;
            const ruinVisible = locked && art.hasRuin && art.ruin !== null;
            if (locked) unlockArt?.cancel(id, true);
            const unlocking = !locked && unlockArt?.active(id) === true;
            art.normal.active = !ruinVisible;
            if (art.ruin !== null) art.ruin.active = ruinVisible || unlocking;
            // 若灰烬变体尚未导入，仍有正常贴图兜底；禁止整区无物体。
            const normalSprite = art.normal.getComponent(Sprite) as (Sprite & { color?: Color }) | null;
            if (normalSprite !== null && 'color' in normalSprite)
                normalSprite.color = locked ? new Color(121, 123, 126, 255) : new Color(255, 255, 255, 255);
            const hotspot = childNamed(homeRoot, `region_${id}`);
            if (hotspot !== null) clearPlaceholder(hotspot);
        }
    };

    const syncTransitions = (): void => {
        const events = statusArt?.sync(projection) ?? [];
        for (const event of events) {
            if (event.kind !== 'unlock') continue; // 升级的 1.2s 光效归 StatusArt 管理。
            const art = regions.get(event.regionId);
            if (art !== undefined && art.hasNormal && art.hasRuin && art.ruin !== null)
                unlockArt?.play(event.regionId, art.normal, art.ruin, art.rect);
        }
        syncRegionArt();
    };

    const applySlicing = (frame: SpriteFrame, sprite: Sprite, path: string): void => {
        const inset = NINE_SLICE[path];
        if (!inset) return;
        const sf = frame as SpriteFrame & { insetLeft?: number; insetRight?: number; insetTop?: number; insetBottom?: number };
        sf.insetLeft = inset[0]; sf.insetRight = inset[1]; sf.insetTop = inset[2]; sf.insetBottom = inset[3];
        const type = (Sprite as unknown as { Type?: { SLICED?: number } }).Type?.SLICED;
        if (type !== undefined) (sprite as Sprite & { type?: number }).type = type;
    };

    /** 在 Graphics 节点下加首位子 Sprite，不改既有 Button / Label 的父子与事件关系。 */
    const skin = (target: Node | null, path: string, hideIconGlyph = false): void => {
        if (target === null || disposed || !target.isValid || !RESOURCE_PATH.test(path)) return;
        if (requestedSkin.get(target) === path) return;
        requestedSkin.set(target, path);
        const ui = target.getComponent(UITransform);
        if (ui === null) return;
        let visual = childNamed(target, 'ArtSkin');
        let sprite: Sprite | null;
        if (visual === null) {
            const created = spriteNode(target, 'ArtSkin', ui.contentSize.width, ui.contentSize.height);
            visual = created.node;
            sprite = created.sprite;
            // Cocos Node 原生支持 setSiblingIndex；冻结桩不声明该 API。
            (visual as Node & { setSiblingIndex?: (index: number) => void }).setSiblingIndex?.(0);
        } else {
            sprite = visual.getComponent(Sprite);
        }
        const frameNode = visual;
        const currentSprite = sprite;
        if (currentSprite === null) return;
        currentSprite.spriteFrame = null; // 池节点换图时，不残留上一个建筑的缩略图
        getFrame(path, (frame) => {
            if (frame === null || !frameNode.isValid || requestedSkin.get(target) !== path) return;
            currentSprite.spriteFrame = frame;
            applySlicing(frame, currentSprite, path);
            if (hideIconGlyph) {
                const glyph = target.children.find(child => child !== frameNode)?.getComponent(Label);
                if (glyph !== null && glyph !== undefined) glyph.string = '';
            }
        });
    };

    const skinHome = (): void => {
        const chrome = hotspots.screenChrome;
        if (chrome === undefined) return;
        const styleLabel = (node: Node | null, fontSize: number): void => {
            const label = node?.getComponent(Label);
            if (label === undefined || label === null) return;
            label.fontSize = fontSize;
            label.lineHeight = Math.ceil(fontSize * 1.2);
        };
        skin(descendants(homeRoot, 'chrome_topbar_bg'), 'ui/hud/ui_hud_top_9s');
        skin(descendants(homeRoot, 'chrome_avatar'), 'ui/hud/ui_hud_avatar_frame');
        const badge = descendants(homeRoot, 'chrome_level_badge');
        const level = Number(badge?.children.find(n => n.name === 'label')?.getComponent(Label)?.string ?? 1);
        styleLabel(badge?.children.find(n => n.name === 'label') ?? null, FONT_LEVEL_BADGE);
        // 05 §K.1：六档、每五级换框，数字仍由原 Label 输出。
        const tier = Number.isFinite(level) ? Math.min(6, Math.max(1, Math.ceil(level / 5))) : 1;
        skin(badge, `derived/ui_rank_tier_0${tier}`);
        // Dock 通栏底板改为矢量边框，锚定当前可见屏幕两侧，而非 1560x720 固定图片。
        // 五个真实 dock Button 的点击尺寸/位置完全不变，图标和按钮 9 宫格仍照旧。
        const dock = hotspots.meta.constraints.dockHitAreas as { visualY: number; visualH: number };
        let dockBar = childNamed(homeRoot, 'FortressDockArt');
        if (dockBar === null) {
            const full = hotspots.meta.frames.fullCanvas;
            const bgH = dock.visualH + DOCK_FRAME_PAD * 2;
            dockBar = new Node('FortressDockArt');
            dockBar.layer = Layers.Enum.UI_2D;
            dockBar.addComponent(UITransform).setContentSize(full.w, bgH);
            const top = dock.visualY - (bgH - dock.visualH) / 2;
            dockBar.setPosition(0, full.y + full.h / 2 - (top + bgH / 2));
            const frameGraphics = dockBar.addComponent(Graphics);
            let lastWidth = Number.NaN;
            updateDockFrame = (): void => {
                const visible = getFortressVisibleBounds(full);
                if (visible.width === lastWidth) return;
                lastWidth = visible.width;
                const w = visible.width;
                const x = (visible.left + visible.right) / 2 - (full.x + full.w / 2);
                dockBar?.setPosition(x, full.y + full.h / 2 - (top + bgH / 2));
                dockBar?.getComponent(UITransform)?.setContentSize(w, bgH);
                (frameGraphics as Graphics & { clear?: () => void }).clear?.();
                const half = w / 2;
                const halfH = bgH / 2;
                // 全宽纯色板 + 矢量上沿、两侧细线、下角 L 形收边。
                frameGraphics.fillColor = new Color(12, 23, 34, 243);
                frameGraphics.rect(-half, -halfH, w, bgH);
                frameGraphics.fill();
                frameGraphics.fillColor = new Color(41, 63, 81, 255);
                frameGraphics.rect(-half, halfH - 8, w, 8);
                frameGraphics.fill();
                frameGraphics.fillColor = new Color(151, 117, 66, 210);
                frameGraphics.rect(-half + 24, halfH - 7, Math.max(0, w - 48), 2);
                frameGraphics.fill();
                frameGraphics.strokeColor = new Color(105, 139, 158, 220);
                frameGraphics.lineWidth = 2;
                frameGraphics.moveTo(-half + 3, -halfH + 12);
                frameGraphics.lineTo(-half + 3, halfH - 10);
                frameGraphics.lineTo(-half + 14, halfH - 10);
                frameGraphics.moveTo(half - 3, -halfH + 12);
                frameGraphics.lineTo(half - 3, halfH - 10);
                frameGraphics.lineTo(half - 14, halfH - 10);
                frameGraphics.moveTo(-half + 3, -halfH + 12);
                frameGraphics.lineTo(-half + 15, -halfH + 12);
                frameGraphics.moveTo(half - 3, -halfH + 12);
                frameGraphics.lineTo(half - 15, -halfH + 12);
                frameGraphics.stroke();
            };
            homeRoot.addChild(dockBar);
            (dockBar as Node & { setSiblingIndex?: (index: number) => void }).setSiblingIndex?.(0);
        }
        updateDockFrame?.();
        for (const slot of chrome.topBar.resources.concat(chrome.topBar.reserved)) {
            const chip = descendants(homeRoot, `chrome_chip_${slot.key}`);
            skin(chip, 'ui/hud/ui_hud_res_chip_9s');
            const valueNode = chip?.children.find(n => n.name === 'label') ?? null;
            styleLabel(valueNode, FONT_HUD_VALUE);
            const number = valueNode?.getComponent(Label);
            if (number !== undefined && number !== null) {
                // 容量较长的 0/11400 仍须保持单行；SHRINK 只缩文字，不修改胶囊命中尺寸。
                number.overflow = Label.Overflow.SHRINK;
                (number as Label & { enableWrapText?: boolean }).enableWrapText = false;
            }
            const icon = RESOURCE_ICONS[slot.key];
            if (icon) skin(descendants(homeRoot, `chrome_chip_icon_${slot.key}`), icon, true);
        }
        for (const dockId of DOCK_ICONS) {
            const node = childNamed(homeRoot, `dock_${dockId}`);
            skin(node, dockId === 'collect' ? 'ui/btn/ui_btn_collect_9s' : 'ui/btn/ui_btn_dock_entry_9s');
            styleLabel(node?.children.find(n => n.name === 'label') ?? null, FONT_DOCK_LABEL);
            const band = node === null ? null : childNamed(node, 'icon_band');
            if (band !== null) {
                // icon_band 本身是 128/280 像素宽的点击带，直接贴 48×48 图标会横向拉伸。
                // 在图标带中新增独立方形视觉节点，保留 busy_bar 原有状态与布局。
                let icon = childNamed(band, 'DockArtIcon');
                if (icon === null) {
                    const side = Math.min(band.getComponent(UITransform)?.contentSize.height ?? 40, 40);
                    icon = new Node('DockArtIcon');
                    icon.layer = Layers.Enum.UI_2D;
                    icon.addComponent(UITransform).setContentSize(side, side);
                    band.addChild(icon);
                }
                skin(icon, `derived/ui_icon_dock_${dockId}`);
            }
        }
        const railItems = descendants(homeRoot, 'chrome_rail_items');
        if (railItems !== null) {
            for (const entry of railItems.children) {
                if (!entry.name.startsWith('chrome_rail_')) continue;
                const key = entry.name.slice('chrome_rail_'.length);
                if (key.startsWith('page_')) continue;
                styleLabel(entry.children.find(n => n.name === 'label') ?? null, FONT_RAIL_LABEL);
                skin(entry, 'ui/btn/ui_btn_dock_entry_9s');
                const icon = RAIL_ICONS[key];
                if (icon && key !== 'tech') {
                    // 独立 icon，不覆盖原 Label；UI 文字仍由引擎输出。
                    let iconNode = childNamed(entry, 'RailArtIcon');
                    if (iconNode === null) {
                        iconNode = new Node('RailArtIcon');
                        iconNode.layer = Layers.Enum.UI_2D;
                        const side = Math.min(entry.getComponent(UITransform)?.contentSize.height ?? 48, 30);
                        iconNode.addComponent(UITransform).setContentSize(side, side);
                        iconNode.setPosition(0, (entry.getComponent(UITransform)?.contentSize.height ?? 48) / 5);
                        entry.addChild(iconNode);
                    }
                    skin(iconNode, icon);
                    const label = entry.children.find(n => n.name === 'label');
                    if (label !== undefined) {
                        const h = entry.getComponent(UITransform)?.contentSize.height ?? 48;
                        label.setPosition(0, -h / 3.5);
                    }
                }
            }
        }
    };

    const skinButtons = (root: Node): void => {
        const list: Node[] = [root];
        while (list.length) {
            const node = list.pop() as Node;
            if (node.name === 'btn_cancel' || node.name === 'tech_action') {
                // 这些按钮会按状态重绘颜色，先保留旧动态视觉，避免假可用态。
            } else if (node.name === 'btn_detail' || node.name === 'detail_secondary'
                || node.name === 'back_to_fortress' || node.name === 'detail_close'
                || node.name === 'tech_close' || node.name === 'tech_prev'
                || node.name === 'tech_next') {
                skin(childNamed(node, 'bg'), 'ui/btn/ui_btn_secondary_9s');
            } else if (node.name === 'footer_action' || node.name === 'detail_primary') {
                skin(childNamed(node, 'bg'), 'ui/btn/ui_btn_primary_9s');
            }
            for (const child of node.children) if (child.name !== 'ArtSkin') list.push(child);
        }
    };

    const skinRegionList = (root: Node): void => {
        skin(root, 'ui/panel/ui_panel_queue_9s');
        skinButtons(root);
        for (const row of root.children.filter(n => n.name === 'row')) {
            const thumb = childNamed(row, 'thumb') ?? row.children.find(n => n.name.startsWith('thumb_')) ?? null;
            if (thumb === null || thumb.name === 'thumb') continue;
            const id = thumb.name.slice('thumb_'.length).toUpperCase();
            if (KNOWN_BUILDING_IDS.has(id)) skin(thumb, `derived/ui_icon_bld_${id.toLowerCase()}`);
        }
    };

    const skinBuildingDetail = (root: Node): void => {
        const id = root.name.startsWith('BuildingDetail_') ? root.name.slice('BuildingDetail_'.length) : '';
        skin(descendants(root, 'panel_bg'), 'ui/panel/ui_panel_blddetail_9s');
        skin(descendants(root, 'panel_header'), 'ui/deco/ui_deco_ribbon_9s');
        if (KNOWN_BUILDING_IDS.has(id))
            skin(descendants(root, 'detail_thumb'), `derived/ui_icon_bld_${id.toLowerCase()}`);
        skinButtons(root);
    };

    const skinTechPanel = (root: Node): void => {
        skin(descendants(root, 'tech_panel_bg'), 'ui/panel/ui_panel_queue_9s');
        skin(descendants(root, 'tech_header'), 'ui/deco/ui_deco_ribbon_9s');
        skinButtons(root);
    };

    resources.load(ART_LAYOUT, JsonAsset, (err, asset) => {
        if (disposed || err || asset === null) {
            if (!disposed) console.warn('[fortress-art] 美术落位清单不可用；保留原有 Graphics。');
            return;
        }
        let layout: ArtLayout;
        try { layout = parseLayout(asset.json, hotspots); }
        catch (e) {
            console.warn('[fortress-art] 美术落位清单未通过校验:', e);
            return;
        }
        unlockArt = mountRegionUnlockArt(artRoot, hotspots, getFrame);
        unlockArt.setReducedMotion(reducedMotion);
        for (const def of layout.layers) {
            // 数据顺序即渲染顺序。所有 visual Node 与原 hit node 分离。
            drawGroundSeam(def);
            const art: RegionArt | null = def.regionId === undefined ? null : {
                normal: artRoot, ruin: null, regionId: def.regionId,
                rect: def.rect, hasNormal: false, hasRuin: false,
            };
            const decoPlaceholder = def.decorationId === undefined
                ? null : descendants(homeRoot, `deco_${def.decorationId}`);
            const normal = drawPlacement(def, def.path, 'normal', () => {
                // 旧 HomeView 的装饰层没有点击能力。Sprite 成功后才清除灰色填充；
                // 如果未导入 PNG，保留占位，主城不会留下一个意外的透明缺口。
                if (decoPlaceholder !== null) clearPlaceholder(decoPlaceholder);
                if (art !== null) {
                    art.hasNormal = true;
                    syncRegionArt();
                }
            });
            if (art !== null) {
                art.normal = normal;
                regions.set(art.regionId, art);
                if (def.lockedPath) {
                    art.ruin = drawPlacement(def, def.lockedPath, 'locked', () => {
                        art.hasRuin = true;
                        syncRegionArt();
                    });
                    art.ruin.active = false;
                }
            }
            const fog = layout.fogMotion?.find(motion => motion.layerId === def.id);
            if (fog !== undefined) drawMovingFog(def, normal, fog.speedX);
            for (const effect of layout.effects ?? []) {
                if (effect.afterLayer === def.id) drawFlipbook(effect);
            }
        }
        statusArt = mountRegionStatusArt(homeRoot, hotspots, getFrame);
        statusArt.setReducedMotion(reducedMotion);
        syncTransitions();
    });
    skinHome();

    return {
        syncHome(next: FortressProjection): void {
            projection = next;
            syncTransitions();
            skinHome();
        },
        skinRegionList,
        skinBuildingDetail,
        skinTechPanel,
        tick(dt: number, latestProjection?: FortressProjection): void {
            updateDockFrame?.();
            // HomeView 每秒以 Module.nowMs 重建投影；施工倒计时和待收指示一起跟着走。
            if (latestProjection && latestProjection !== projection) {
                projection = latestProjection;
                syncTransitions();
            }
            if (disposed || !Number.isFinite(dt) || dt <= 0) return;
            // 切后台再回来时最多推进 0.25 秒，避免云带和飞鸦突然瞬移。
            const step = Math.min(dt, 0.25);
            statusArt?.tick(step);
            unlockArt?.tick(step);
            for (const anim of flipbooks) {
                const { def } = anim;
                // 减少动态时静止保留烟雾/余烬背景，但隐藏飞鸦、落灰的连续运动。
                if (reducedMotion && (def.id.startsWith('raven_') || def.id.startsWith('ash_'))) {
                    anim.node.active = false;
                    continue;
                }
                anim.node.active = true;
                const period = def.frameCount / def.fps;
                anim.elapsed = (anim.elapsed + step) % period;
                const next = Math.floor(anim.elapsed * def.fps) % def.frameCount;
                if (next !== anim.index) {
                    anim.index = next;
                    const frame = anim.frames[next];
                    if (frame !== null) anim.sprite.spriteFrame = frame;
                }
                if (def.speedX !== undefined && def.speedX !== 0) {
                    anim.x += def.speedX * step;
                    if (def.loopX !== undefined) {
                        const [min, max] = def.loopX;
                        const span = max - min;
                        anim.x = min + ((anim.x - min) % span + span) % span;
                    }
                }
                if (def.speedX || def.bobY) {
                    anim.node.setPosition(anim.x,
                        anim.originY + (def.bobY ?? 0) * Math.sin(anim.elapsed * Math.PI * 2 / period));
                }
            }
            for (const fog of movingFog) {
                if (reducedMotion) continue;
                fog.distance = (fog.distance + Math.abs(fog.speedX) * step) % fog.width;
                const offset = Math.sign(fog.speedX) * fog.distance;
                fog.primary.setPosition(fog.originX + offset, fog.originY);
                fog.duplicate.setPosition(fog.originX + offset + (fog.speedX < 0 ? fog.width : -fog.width), fog.originY);
            }
        },
        setReducedMotion(reduced: boolean): void {
            reducedMotion = reduced;
            statusArt?.setReducedMotion(reduced);
            unlockArt?.setReducedMotion(reduced);
        },
        skipTransitions(): void {
            statusArt?.skipTransitions();
            unlockArt?.skip();
        },
        destroy(): void {
            disposed = true;
            unlockArt?.destroy();
            unlockArt = null;
            statusArt?.destroy();
            statusArt = null;
            waiters.clear();
            regions.clear();
            flipbooks.length = 0;
            movingFog.length = 0;
            artRoot.destroyAllChildren();
        },
    };
}
