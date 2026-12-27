/**
 * 《鸦巢堡》v0.9.1：区域解锁 1.8 秒叙事转场。
 * 复用现有残骸、群像、鸦群与黑雾；不改变业务状态和区域热点。
 * 一次性 Node 在完成、跳过、回锁、卸载时销毁，无全局输入监听。
 */
import { Color, Graphics, Layers, Node, Sprite, SpriteFrame, UIOpacity, UITransform } from 'cc';
import { HotspotsDocument } from '../FortressContracts';

type Rect4 = readonly [number, number, number, number];
type FrameLoader = (path: string, callback: (frame: SpriteFrame | null) => void) => void;
const DURATION = 1.8;
const REDUCED_DURATION = 0.3;
const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
const cubicOut = (x: number): number => 1 - (1 - clamp01(x)) ** 3;
const quadOut = (x: number): number => 1 - (1 - clamp01(x)) ** 2;
const smooth = (x: number): number => (1 - Math.cos(clamp01(x) * Math.PI)) / 2;

interface SpriteFx { node: Node; alpha: UIOpacity; }
interface UnlockEffect {
    regionId: string;
    normal: Node;
    ruin: Node;
    normalAlpha: UIOpacity;
    ruinAlpha: UIOpacity;
    origin: { x: number; y: number };
    rect: Rect4;
    time: number;
    nodes: Node[];
    ravens: SpriteFx[];
    fog: SpriteFx[];
    sweep: { node: Node; graphics: Graphics };
}

export interface RegionUnlockArtHandle {
    play(regionId: string, normal: Node, ruin: Node, rect: Rect4): void;
    active(regionId: string): boolean;
    cancel(regionId: string, locked: boolean): void;
    tick(dt: number): void;
    setReducedMotion(reduced: boolean): void;
    skip(): void;
    destroy(): void;
}

export function mountRegionUnlockArt(
    artRoot: Node, hotspots: HotspotsDocument, loadFrame: FrameLoader,
): RegionUnlockArtHandle {
    const active = new Map<string, UnlockEffect>();
    const full = hotspots.meta.frames.fullCanvas;
    let reducedMotion = false;
    let serial = 0;

    const center = (rect: Rect4): { x: number; y: number } => ({
        x: rect[0] + rect[2] / 2 - (full.x + full.w / 2),
        y: full.y + full.h / 2 - (rect[1] + rect[3] / 2),
    });
    const sprite = (name: string, path: string, w: number, h: number): SpriteFx => {
        const n = new Node(name);
        n.layer = Layers.Enum.UI_2D;
        n.addComponent(UITransform).setContentSize(w, h);
        const s = n.addComponent(Sprite);
        s.sizeMode = Sprite.SizeMode.CUSTOM;
        const alpha = n.addComponent(UIOpacity);
        alpha.opacity = 0;
        artRoot.addChild(n);
        loadFrame(path, frame => {
            if (frame !== null && n.isValid) s.spriteFrame = frame;
        });
        return { node: n, alpha };
    };
    const finish = (fx: UnlockEffect, locked: boolean): void => {
        fx.normalAlpha.opacity = 255;
        fx.ruinAlpha.opacity = 255;
        fx.ruin.setPosition(fx.origin.x, fx.origin.y);
        fx.normal.active = !locked;
        fx.ruin.active = locked;
        for (const n of fx.nodes) if (n.isValid) n.destroy();
        active.delete(fx.regionId);
    };
    const drawSweep = (fx: UnlockEffect, progress: number): void => {
        const g = fx.sweep.graphics as Graphics & { clear?: () => void };
        g.clear?.();
        const [,, w, h] = fx.rect;
        const remaining = h * (1 - progress);
        // 只用半透明黑幕遮挡未显形区，残骸仍透出，避免一次黑屏。
        g.fillColor = new Color(11, 13, 16, 95);
        g.rect(-w / 2, h / 2 - remaining, w, remaining);
        g.fill();
        const boundary = -h / 2 + h * progress;
        g.fillColor = new Color(255, 196, 107, 188);
        g.rect(-w / 2, boundary - 1, w, 2);
        g.fill();
        g.fillColor = new Color(255, 138, 43, 70);
        g.rect(-w / 2, boundary - 4, w, 6);
        g.fill();
    };

    return {
        play(regionId: string, normal: Node, ruin: Node, rect: Rect4): void {
            const pending = active.get(regionId);
            if (pending) finish(pending, false);
            const origin = center(rect);
            const normalAlpha = normal.getComponent(UIOpacity) ?? normal.addComponent(UIOpacity);
            const ruinAlpha = ruin.getComponent(UIOpacity) ?? ruin.addComponent(UIOpacity);
            normal.active = true;
            ruin.active = true;
            normalAlpha.opacity = 0;
            ruinAlpha.opacity = 255;
            ruin.setPosition(origin.x, origin.y);

            const tag = `${regionId}_${++serial}`;
            const ravenL = sprite('UnlockRavenL_'+tag, 'derived/atm_raven_fly_01', 76, 64);
            const ravenR = sprite('UnlockRavenR_'+tag, 'derived/atm_raven_fly_02', 76, 64);
            const fogL = sprite('UnlockFogL_'+tag, 'fg/ft_fg_fog_sheet_01', rect[2] * 0.65, rect[3] * 0.5);
            const fogR = sprite('UnlockFogR_'+tag, 'fg/ft_fg_fog_sheet_01', rect[2] * 0.65, rect[3] * 0.5);
            const sweepNode = new Node('UnlockPeelEdge_'+tag);
            sweepNode.layer = Layers.Enum.UI_2D;
            sweepNode.addComponent(UITransform).setContentSize(rect[2], rect[3]);
            sweepNode.setPosition(origin.x, origin.y);
            const graphics = sweepNode.addComponent(Graphics);
            sweepNode.active = false;
            artRoot.addChild(sweepNode);
            active.set(regionId, {
                regionId, normal, ruin, normalAlpha, ruinAlpha, origin, rect, time: 0,
                nodes: [ravenL.node, ravenR.node, fogL.node, fogR.node, sweepNode],
                ravens: [ravenL, ravenR], fog: [fogL, fogR],
                sweep: { node: sweepNode, graphics },
            });
        },
        active(regionId: string): boolean { return active.has(regionId); },
        cancel(regionId: string, locked: boolean): void {
            const fx = active.get(regionId);
            if (fx) finish(fx, locked);
        },
        tick(dt: number): void {
            if (!Number.isFinite(dt) || dt <= 0) return;
            const step = Math.min(dt, 0.25);
            for (const fx of Array.from(active.values())) {
                const duration = reducedMotion ? REDUCED_DURATION : DURATION;
                fx.time = Math.min(duration, fx.time + step);
                const p = fx.time / duration;
                if (reducedMotion) {
                    fx.normalAlpha.opacity = Math.round(255 * p);
                    fx.ruinAlpha.opacity = Math.round(255 * (1 - p));
                    for (const item of fx.ravens.concat(fx.fog)) item.node.active = false;
                    fx.sweep.node.active = false;
                } else {
                    // ① 0..0.45s 双鸦向外抛离，收束前无重复创建/销毁。
                    const ravenP = cubicOut(p / 0.25);
                    fx.ravens.forEach((item, index) => {
                        const direction = index === 0 ? -1 : 1;
                        item.node.setPosition(fx.origin.x + direction * (35 + 100 * ravenP),
                            fx.origin.y + fx.rect[3] * 0.25 + 100 * ravenP);
                        item.node.setScale(direction < 0 ? -1 + 0.65 * ravenP : 1 - 0.65 * ravenP,
                            1 - 0.65 * ravenP, 1);
                        item.alpha.opacity = Math.round(180 * (1 - ravenP));
                    });
                    // ② 0.2..0.6 黑雾沿两侧退开。
                    const fogP = smooth((p - 0.2) / 0.4);
                    fx.fog.forEach((item, index) => {
                        const sign = index === 0 ? -1 : 1;
                        item.node.setPosition(fx.origin.x + sign * (fx.rect[2] * 0.22 + 110 * fogP),
                            fx.origin.y - 32 * fogP);
                        item.alpha.opacity = Math.round(115 * (1 - fogP));
                    });
                    // ③ 0.4..0.85 残骸下沉，真建筑显形，余烬金边自下而上扫描。
                    const peel = quadOut((p - 0.4) / 0.45);
                    fx.normalAlpha.opacity = Math.round(255 * peel);
                    fx.ruinAlpha.opacity = Math.round(255 * (1 - peel));
                    fx.ruin.setPosition(fx.origin.x, fx.origin.y - 0.24 * fx.rect[3] * peel);
                    fx.sweep.node.active = p >= 0.4 && p < 0.85;
                    if (fx.sweep.node.active) drawSweep(fx, peel);
                }
                if (fx.time >= duration) finish(fx, false);
            }
        },
        setReducedMotion(reduced: boolean): void { reducedMotion = reduced; },
        skip(): void {
            for (const fx of Array.from(active.values())) finish(fx, false);
        },
        destroy(): void {
            for (const fx of Array.from(active.values())) finish(fx, false);
            active.clear();
        },
    };
}
