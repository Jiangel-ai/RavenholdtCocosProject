/**
 * 《鸦巢堡》v0.9.2 · 区域 L1 / L2 美术层与五区常驻名称牌。
 * 只消费同一 FortressProjection，不创建热点、不派发命令、不推算业务状态。
 * 视觉坐标来自 hotspots.regions[].frame/hit，未导入贴图时 HomeView 原有文案仍可用。
 */
import { Color, Graphics, Label, Layers, Node, Sprite, SpriteFrame, UIOpacity, UITransform } from 'cc';
import {
    FortressProjection, HotspotsDocument, L2_FOLD_PRIORITY,
    REGION_L1_RESOLVE_CHAIN, RegionDef, RegionL1State,
} from '../FortressContracts';
import { regionNameplateRect } from './FortressRegionNameplates';

type Rect4 = readonly [number, number, number, number];
type LoadFrame = (path: string, callback: (frame: SpriteFrame | null) => void) => void;
const [LOCKED, BUILDING, UPGRADABLE, MAXED] = REGION_L1_RESOLVE_CHAIN;
const COMPLETE = L2_FOLD_PRIORITY[1];
const GOLD = new Color(232, 200, 122, 255);
const LIGHT = new Color(232, 236, 230, 255);
const AMBER = new Color(255, 196, 107, 255);
const UPGRADE_DURATION = 1.2;
const UNLOCK_DURATION = 1.8;
const BUILD_ENTER_DURATION = 0.25;
const LIGHT_RADIUS = [0, 120, 160, 210, 270, 330] as const;
const LIGHT_ALPHA = [0, 102, 140, 179, 217, 255] as const;
const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
const cubicOut = (x: number): number => 1 - (1 - clamp01(x)) ** 3;
const quadOut = (x: number): number => 1 - (1 - clamp01(x)) ** 2;

export interface RegionVisualTransition {
    regionId: string;
    kind: 'unlock' | 'upgrade';
}

interface RegionStatusNode {
    def: RegionDef;
    stateLayers: Map<RegionL1State, Node>;
    timer: Label;
    quantity: Label;
    ringProgress: Sprite;
    buildGlow: UIOpacity;
    upgradeGlow: UIOpacity;
    maxGlow: UIOpacity;
    buildIcon: Node;
    maxBadge: Node;
    maxText: Node;
    light: {
        root: Node;
        pool: Node;
        sprite: Sprite;
        opacity: UIOpacity;
        window: UIOpacity;
        crown: UIOpacity;
        column: UIOpacity;
        flash: { node: Node; alpha: UIOpacity };
        beam: { node: Node; alpha: UIOpacity };
        ring: { node: Node; alpha: UIOpacity };
    };
    lightLevel: number;
    transition: { kind: 'unlock' | 'upgrade'; time: number; from: number; to: number } | null;
    buildEnter: number | null;
    observed: boolean;
    levels: Map<string, number>;
    pendingDot: Node;
    l2: Node;
    activeState: RegionL1State;
    pulse: { node: Node; alpha: UIOpacity; elapsed: number } | null;
}

export interface RegionStatusArtHandle {
    sync(projection: FortressProjection): RegionVisualTransition[];
    tick(dt: number): void;
    setReducedMotion(reduced: boolean): void;
    skipTransitions(): void;
    destroy(): void;
}

function direct(parent: Node, name: string): Node | null {
    return parent.children.find(child => child.name === name) ?? null;
}
function regionRelative(def: RegionDef, rect: Rect4): { x: number; y: number } {
    const hit = def.hit;
    return {
        x: rect[0] + rect[2] / 2 - (hit.x + hit.w / 2),
        y: hit.y + hit.h / 2 - (rect[1] + rect[3] / 2),
    };
}
function place(node: Node, def: RegionDef, rect: Rect4): void {
    const p = regionRelative(def, rect);
    node.setPosition(p.x, p.y);
}

/** 禁止 SpriteFrame 自适应尺寸改变既有热点和分区框尺寸。 */
export function mountRegionStatusArt(
    homeRoot: Node, hotspots: HotspotsDocument, loadFrame: LoadFrame,
): RegionStatusArtHandle {
    const views = new Map<string, RegionStatusNode>();
    const owned = new Set<Node>();
    const bands = hotspots.meta.bands as { hud: { y: number; h: number }; dock: { y: number; h: number } };
    let elapsed = 0;
    let reducedMotion = false;

    const container = (parent: Node, name: string): Node => {
        const n = new Node(name);
        n.layer = Layers.Enum.UI_2D;
        parent.addChild(n);
        owned.add(n);
        return n;
    };
    const label = (parent: Node, name: string, def: RegionDef, rect: Rect4,
        text: string, color = LIGHT, size = 22): Label => {
        const n = container(parent, name);
        n.addComponent(UITransform).setContentSize(rect[2], rect[3]);
        place(n, def, rect);
        const component = n.addComponent(Label);
        component.string = text;
        component.fontSize = size;
        component.lineHeight = Math.ceil(size * 1.2);
        component.color = color;
        component.overflow = Label.Overflow.SHRINK;
        component.horizontalAlign = Label.HorizontalAlign.CENTER;
        component.verticalAlign = Label.VerticalAlign.CENTER;
        return component;
    };
    const picture = (parent: Node, name: string, path: string, def: RegionDef,
        rect: Rect4, alpha = 255, sliced?: readonly [number, number, number, number]) => {
        const node = container(parent, name);
        node.addComponent(UITransform).setContentSize(rect[2], rect[3]);
        place(node, def, rect);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        (sprite as Sprite & { trim?: boolean }).trim = false;
        const opacity = node.addComponent(UIOpacity);
        opacity.opacity = alpha;
        loadFrame(path, frame => {
            if (!frame || !node.isValid) return;
            if (sliced !== undefined) {
                const corner = frame as SpriteFrame & {
                    insetLeft?: number; insetRight?: number; insetTop?: number; insetBottom?: number;
                };
                [corner.insetLeft, corner.insetRight, corner.insetTop, corner.insetBottom] = sliced;
                const t = (Sprite as unknown as { Type?: { SLICED?: number } }).Type?.SLICED;
                if (t !== undefined) (sprite as Sprite & { type?: number }).type = t;
            }
            sprite.spriteFrame = frame;
        });
        return { node, sprite, opacity };
    };

    /** 只改底部光层，绝不换建筑图像；Lv.5 起按 F.3 的终档光参数封顶。 */
    const applyLight = (view: RegionStatusNode, level: number, intensity = 1): void => {
        const stage = Math.max(0, Math.min(5, level));
        const a = Math.floor(stage), b = Math.ceil(stage), f = stage - a;
        const radius = LIGHT_RADIUS[a] * (1 - f) + LIGHT_RADIUS[b] * f;
        const alpha = LIGHT_ALPHA[a] * (1 - f) + LIGHT_ALPHA[b] * f;
        const spread = clamp01(stage - 2);
        view.light.pool.setScale(radius / 130 * (1 + 0.18 * spread),
            radius / 130 * (1 - 0.22 * spread), 1);
        view.light.opacity.opacity = Math.round(alpha * intensity);
        const blend = stage / 5;
        (view.light.sprite as Sprite & { color?: Color }).color = new Color(
            255, Math.round(138 + 71 * blend), Math.round(43 + 131 * blend), 255);
        view.light.window.opacity = Math.round(clamp01(stage - 1) * 105 * intensity);
        view.light.crown.opacity = Math.round(clamp01(stage - 3) * 120 * intensity);
        view.light.column.opacity = Math.round(clamp01(stage - 4) * 190 * intensity);
    };

    for (const def of hotspots.regions) {
        const region = direct(homeRoot, `region_${def.id}`);
        const state = region === null ? null : direct(region, 'StateLayer');
        const indicator = region === null ? null : direct(region, 'IndicatorLayer');
        if (state === null || indicator === null) continue;
        // 与 IndicatorLayer 平级，画在文字之前：不向 IndicatorLayer 插入子节点，
        // 也就不会改变 HomeView 的 L2 数量/折叠及旧版无美术回退断言。
        const l2Artwork = container(region!, 'FortressIndicatorArtwork');
        const l2Index = region!.children.indexOf(indicator);
        (l2Artwork as Node & { setSiblingIndex?: (index: number) => void }).setSiblingIndex?.(l2Index);

        // 静止的区域名称框，后插入但移到旧 Label 下方，保证文字与边框同步且不浮动。
        const plate = regionNameplateRect(def);
        const frameSkin = picture(state, 'RegionNameFrame', 'fx/ft_fx_collect_bubble_9s',
            def, plate, 245, [24, 24, 15, 15]);
        (frameSkin.node as Node & { setSiblingIndex?: (index: number) => void }).setSiblingIndex?.(0);
        const dotRect: Rect4 = [plate[0] + plate[2] - 31, plate[1] + plate[3] / 2 - 10, 20, 20];
        const pendingDot = container(state, 'RegionPendingDot');
        pendingDot.addComponent(UITransform).setContentSize(20, 20);
        place(pendingDot, def, dotRect);
        const marker = pendingDot.addComponent(Graphics);
        marker.fillColor = new Color(51, 255, 127, 72);
        marker.circle(0, 0, 10);
        marker.fill();
        marker.fillColor = new Color(83, 255, 146, 255);
        marker.circle(0, 0, 5.5);
        marker.fill();
        pendingDot.active = false;

        // 角标避开左栏（1280 屏下左栏贴 x=140）和 HUD（y<88）；不得改 hit。
        const markLeft = def.frame.x + 64;
        const markTop = Math.max(def.frame.y + 8, bands.hud.y + bands.hud.h + 10);
        const frame = def.frame;
        const floorY = Math.min(frame.y + frame.h - 20, bands.dock.y - 24);
        const glowRect: Rect4 = [frame.x + (frame.w - 160) / 2, floorY - 80, 160, 160];
        const lightLayer = container(state, 'ArtResidentLight');
        // 常驻光绘在状态角标下方；原始群像/区域按钮及 StateLayer 第一位文字仍保持原结构。
        (lightLayer as Node & { setSiblingIndex?: (index: number) => void }).setSiblingIndex?.(1);
        const lightRect: Rect4 = [frame.x + frame.w / 2 - 130, floorY - 150, 260, 260];
        const pool = picture(lightLayer, 'LightPool', 'fx/ft_fx_glow_spot_03', def, lightRect, 0);
        const window = picture(lightLayer, 'LightWindow', 'fx/ft_fx_window_warm_01', def,
            [frame.x + frame.w / 2 - 32, floorY - 195, 64, 96], 0);
        const crown = picture(lightLayer, 'LightCrown', 'fx/ft_fx_rim_cool_01', def,
            [frame.x + frame.w / 2 - 64, floorY - 268, 128, 220], 0);
        const column = picture(lightLayer, 'LightColumn', 'fx/ft_fx_window_warm_01', def,
            [frame.x + frame.w / 2 - 38, floorY - 310, 76, 285], 0);
        (column.sprite as Sprite & { color?: Color }).color = AMBER;
        const flash = picture(lightLayer, 'UpgradeFlash', 'fx/ft_fx_glow_spot_03', def,
            [frame.x + frame.w / 2 - 130, floorY - 195, 260, 260], 0);
        (flash.sprite as Sprite & { color?: Color }).color = new Color(255, 246, 224, 255);
        flash.node.active = false;
        const beam = picture(lightLayer, 'UpgradeBeam', 'fx/ft_fx_window_warm_01', def,
            [frame.x + frame.w / 2 - 42, floorY - 300, 84, 260], 0);
        (beam.sprite as Sprite & { color?: Color }).color = GOLD;
        beam.node.active = false;
        const ring = picture(lightLayer, 'UpgradeEmberRing', 'fx/ft_fx_complete_pulse', def,
            [frame.x + frame.w / 2 - 128, floorY - 114, 256, 128], 0);
        ring.node.active = false;
        const layers = new Map<RegionL1State, Node>();
        for (const kind of [UPGRADABLE, BUILDING, LOCKED, MAXED]) {
            const group = container(state, `ArtL1_${kind}`);
            group.active = false;
            layers.set(kind, group);
        }

        const up = layers.get(UPGRADABLE)!;
        const upgrade = picture(up, 'UpgradeMark', 'ovl/ft_ovl_upgradable_mark', def,
            [markLeft, markTop, 96, 96]);
        picture(up, 'UpgradeGlow', 'fx/ft_fx_glow_spot_02', def, glowRect, 70);

        const build = layers.get(BUILDING)!;
        const buildIcon = container(build, 'BuildIconVector');
        buildIcon.addComponent(UITransform).setContentSize(48, 48);
        place(buildIcon, def, [markLeft, markTop, 48, 48]);
        const tool = buildIcon.addComponent(Graphics);
        tool.strokeColor = AMBER;
        tool.lineWidth = 3;
        tool.moveTo(-12, -13); tool.lineTo(10, 11);
        tool.moveTo(3, 16); tool.lineTo(16, 4);
        tool.moveTo(3, 16); tool.lineTo(-3, 10);
        tool.circle(-11, 11, 7);
        tool.stroke(); // 锤 + 齿轮示意线条；不依赖缺失的施工角标 PNG
        const ringRect: Rect4 = [markLeft + 40, markTop + 40, 96, 96];
        picture(build, 'BuildRingTrack', 'ovl/ft_ovl_build_timer_ring', def, ringRect, 85);
        const progress = picture(build, 'BuildRingProgress', 'ovl/ft_ovl_build_timer_ring', def, ringRect);
        const filled = Sprite as unknown as { Type?: { FILLED?: number }; FillType?: { RADIAL?: number } };
        if (filled.Type?.FILLED !== undefined && filled.FillType?.RADIAL !== undefined) {
            const ring = progress.sprite as Sprite & { type?: number; fillType?: number; fillStart?: number; fillRange?: number };
            ring.type = filled.Type.FILLED;
            ring.fillType = filled.FillType.RADIAL;
            ring.fillStart = 0.25; // 12 点起步；负 fillRange 为顺时针（Creator 3.8）
            ring.fillRange = -0.0001;
        }
        const time = label(build, 'BuildRemaining', def,
            [markLeft + 50, markTop + 73, 76, 30], '', AMBER, 20);
        const quantity = label(build, 'BuildCount', def,
            [markLeft - 5, markTop + 30, 50, 24], '', LIGHT, 16);
        const glow = picture(build, 'BuildGroundGlow', 'fx/ft_fx_glow_spot_02', def, glowRect, 86);

        const locked = layers.get(LOCKED)!;
        picture(locked, 'LockedStripes', 'ovl/ft_ovl_locked_mask', def,
            [frame.x, frame.y, frame.w, frame.h], 93, [20, 20, 20, 20]);
        picture(locked, 'LockedIcon', 'ovl/ft_ovl_lock_icon', def,
            [markLeft, markTop, 96, 96]);
        label(locked, 'LockedLevel', def, [markLeft, markTop + 76, 96, 30],
            `Lv ${def.firstUnlockLevel}`, LIGHT, 20);

        const maxed = layers.get(MAXED)!;
        const maxFrame = picture(maxed, 'MaxCornerFrame', 'ovl/ft_ovl_max_corner', def,
            [frame.x, frame.y, frame.w, frame.h], 228, [24, 24, 24, 24]);
        const maxBadge = picture(maxed, 'MaxBadge', 'ovl/ft_ovl_max_badge', def,
            [markLeft, markTop + 8, 96, 48], 255, [12, 12, 4, 4]);
        const maxText = label(maxed, 'MaxText', def,
            [markLeft + 8, markTop + 16, 80, 32], 'MAX', GOLD, 22);

        views.set(def.id, {
            def, stateLayers: layers, timer: time, quantity,
            ringProgress: progress.sprite, buildGlow: glow.opacity,
            upgradeGlow: upgrade.opacity, maxGlow: maxFrame.opacity,
            buildIcon, maxBadge: maxBadge.node, maxText: maxText.node,
            light: {
                root: lightLayer, pool: pool.node, sprite: pool.sprite,
                opacity: pool.opacity, window: window.opacity, crown: crown.opacity,
                column: column.opacity,
                flash: { node: flash.node, alpha: flash.opacity },
                beam: { node: beam.node, alpha: beam.opacity },
                ring: { node: ring.node, alpha: ring.opacity },
            },
            lightLevel: 0, transition: null, buildEnter: null,
            observed: false, levels: new Map(), pendingDot,
            l2: l2Artwork, activeState: REGION_L1_RESOLVE_CHAIN[4], pulse: null,
        });
    }

    /** 统一一块常驻框 + 一个绿点表示所有待处理项；L2 原始语义只从投影读，不猜测。 */
    const refreshIndicators = (view: RegionStatusNode, projection: FortressProjection): void => {
        const indicators = projection.l2Indicators(view.def.id);
        view.pendingDot.active = indicators.length > 0 || view.activeState === UPGRADABLE;
        // 完工升级仍可在地面保留独立低亮脉冲，名字框不再额外显示「收」「待收」「满」等角标。
        const hasComplete = indicators.includes(COMPLETE);
        const frame = view.def.frame;
        if (hasComplete && (view.pulse === null || !view.pulse.node.isValid)) {
            const width = Math.min(256, frame.w - 24);
            const bottom = Math.min(frame.y + frame.h - 12, bands.dock.y - 12);
            const node = picture(view.l2, 'ArtL2_CompletePulse', 'fx/ft_fx_complete_pulse', view.def,
                [frame.x + (frame.w - width) / 2, bottom - 110, width, 110], 160);
            view.pulse = { node: node.node, alpha: node.opacity, elapsed: 0 };
        }
        if (view.pulse?.node.isValid) {
            if (hasComplete && !view.pulse.node.active) view.pulse.elapsed = 0;
            view.pulse.node.active = hasComplete;
        }
    };

    return {
        sync(projection: FortressProjection): RegionVisualTransition[] {
            const events: RegionVisualTransition[] = [];
            for (const [id, view] of views) {
                const state = projection.resolveRegionL1(projection.regionL1Input(id));
                const rows = projection.regionRows(id);
                const levels = new Map(rows.map(row => [row.buildingId, row.level]));
                const level = Math.max(1, ...rows.map(row => row.level));
                // 新加入/刚解锁的建筑行不代表已有建筑升级，避免误播完成光柱。
                const rose = view.observed && rows.some(row =>
                    view.levels.has(row.buildingId) && row.level > view.levels.get(row.buildingId)!);
                const unlocked = view.observed && view.activeState === LOCKED && state !== LOCKED;
                if (!view.observed) {
                    view.lightLevel = level;
                    applyLight(view, state === LOCKED ? 0 : level);
                } else if (unlocked) {
                    events.push({ regionId: id, kind: 'unlock' });
                    view.transition = { kind: 'unlock', time: 0, from: 0, to: level };
                    applyLight(view, 0);
                } else if (rose && state !== LOCKED) {
                    events.push({ regionId: id, kind: 'upgrade' });
                    view.transition = { kind: 'upgrade', time: 0, from: view.lightLevel, to: level };
                    applyLight(view, view.lightLevel);
                    view.light.flash.node.active = true;
                    view.light.beam.node.active = true;
                    view.light.ring.node.active = true;
                } else if (view.transition === null) {
                    applyLight(view, state === LOCKED ? 0 : level);
                }
                view.lightLevel = level;
                view.light.root.active = state !== LOCKED;
                if (view.observed && view.activeState !== BUILDING && state === BUILDING)
                    view.buildEnter = 0;
                if (state !== BUILDING) view.buildEnter = null;
                view.activeState = state;
                view.observed = true;
                view.levels = levels;
                for (const [key, group] of view.stateLayers) group.active = key === state;
                if (state === BUILDING) {
                    const visual = projection.regionConstructionVisual(id);
                    view.timer.string = visual?.remainingText ?? '…';
                    view.timer.color = visual?.nearComplete ? AMBER : LIGHT;
                    view.quantity.string = visual && visual.count > 1 ? `×${visual.count}` : '';
                    const radial = view.ringProgress as Sprite & { fillRange?: number };
                    if (radial.fillRange !== undefined)
                        radial.fillRange = -Math.max(0.0001, visual?.progress01 ?? 0);
                }
                refreshIndicators(view, projection);
            }
            return events;
        },
        tick(dt: number): void {
            if (!Number.isFinite(dt) || dt <= 0) return;
            elapsed += Math.min(dt, 0.25);
            for (const view of views.values()) {
                view.upgradeGlow.opacity = 210 + Math.round(35 * Math.sin(elapsed * Math.PI * 2 / 2.4));
                view.buildGlow.opacity = 80 + Math.round(48 * (0.5 + 0.5 * Math.sin(elapsed * Math.PI * 2 / 3)));
                view.maxGlow.opacity = 234 + Math.round(18 * Math.sin(elapsed * Math.PI * 2 / 4));
                // 3s 一轮、两次轻微敲击；不使用 tween / schedule，切后台 dt 受上层限幅。
                if (view.activeState === BUILDING) {
                    const hammer = 1 + 0.045 * Math.max(0, Math.sin(elapsed * Math.PI * 4 / 3));
                    view.buildIcon.setScale(hammer, hammer, 1);
                }
                if (view.buildEnter !== null) {
                    view.buildEnter = Math.min(BUILD_ENTER_DURATION, view.buildEnter + dt);
                    const t = cubicOut(view.buildEnter / BUILD_ENTER_DURATION);
                    view.buildIcon.setScale(0.82 + 0.18 * t, 0.82 + 0.18 * t, 1);
                    if (view.buildEnter >= BUILD_ENTER_DURATION) view.buildEnter = null;
                }
                if (view.transition !== null) {
                    const animation = view.transition;
                    const duration = animation.kind === 'unlock'
                        ? (reducedMotion ? 0.3 : UNLOCK_DURATION)
                        : (reducedMotion ? 0.2 : UPGRADE_DURATION);
                    animation.time = Math.min(duration, animation.time + dt);
                    const p = animation.time / duration;
                    const blend = reducedMotion ? quadOut(p) : animation.kind === 'unlock'
                        ? cubicOut((p - 0.8) / 0.2) : quadOut((p - 0.55) / 0.3);
                    applyLight(view, animation.from + (animation.to - animation.from) * blend);
                    if (animation.kind === 'upgrade') {
                        const flashP = clamp01(p / (reducedMotion ? 1 : 0.15));
                        view.light.flash.alpha.opacity = (reducedMotion || p < 0.15)
                            ? Math.round(217 * (1 - quadOut(flashP))) : 0;
                        const beamP = clamp01((p - 0.15) / 0.4);
                        const ember = !reducedMotion && p >= 0.15 && p < 0.78;
                        view.light.beam.alpha.opacity = ember ? Math.round(170 * (1 - beamP * 0.65)) : 0;
                        view.light.beam.node.setScale(1, ember ? 1.25 * cubicOut(beamP) : 1, 1);
                        view.light.ring.alpha.opacity = ember ? Math.round(205 * (1 - beamP)) : 0;
                        view.light.ring.node.setScale(0.6 + beamP, 0.6 + beamP, 1);
                        if (view.activeState === MAXED && p > 0.85) {
                            const badgeScale = 1 + 0.15 * Math.sin(clamp01((p - 0.85) / 0.15) * Math.PI);
                            view.maxBadge.setScale(badgeScale, badgeScale, 1);
                            view.maxText.setScale(badgeScale, badgeScale, 1);
                        }
                    }
                    if (animation.time >= duration) {
                        applyLight(view, animation.to);
                        view.light.flash.node.active = false;
                        view.light.beam.node.active = false;
                        view.light.ring.node.active = false;
                        view.maxBadge.setScale(1, 1, 1);
                        view.maxText.setScale(1, 1, 1);
                        view.transition = null;
                    }
                }
                if (view.pulse?.node.isValid) {
                    const pulse = view.pulse;
                    pulse.elapsed = Math.min(0.8, pulse.elapsed + Math.min(dt, 0.25));
                    if (pulse.elapsed < 0.8) {
                        const q = cubicOut(pulse.elapsed / 0.8);
                        pulse.node.setScale(0.6 + q, 0.6 + q, 1);
                        pulse.alpha.opacity = Math.round(255 * (1 - q));
                    } else {
                        pulse.node.setScale(1, 1, 1);
                        pulse.alpha.opacity = 155 + (reducedMotion ? 0
                            : Math.round(19 * Math.sin(elapsed * Math.PI * 2 * 0.6)));
                    }
                }
            }
        },
        setReducedMotion(reduced: boolean): void { reducedMotion = reduced; },
        skipTransitions(): void {
            for (const view of views.values()) {
                const anim = view.transition;
                if (anim === null) continue;
                applyLight(view, anim.to);
                view.transition = null;
                view.light.flash.node.active = false;
                view.light.beam.node.active = false;
                view.light.ring.node.active = false;
                view.maxBadge.setScale(1, 1, 1);
                view.maxText.setScale(1, 1, 1);
            }
        },
        destroy(): void {
            for (const node of owned) if (node.isValid) node.destroy();
            views.clear();
            owned.clear();
        },
    };
}
