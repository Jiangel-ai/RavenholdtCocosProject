/** Serialized Prefab only supplies nodes and region IDs; no hard-coded positions here. */
import { _decorator, Component, JsonAsset, Node, resources, Sprite, SpriteFrame, UITransform } from 'cc';
import type { FortressAdaptivePlan } from './FortressAdaptiveLayout';
import { FortressRegionHotspot } from './FortressRegionHotspot';
const { ccclass } = _decorator;

interface StageBEffectDef {
    id: string;
    framePrefix: string;
    frameCount: number;
    fps: number;
    phase?: number;
    speedX?: number;
    bobY?: number;
    loopX?: [number, number];
}
interface StageBEffect {
    def: StageBEffectDef;
    node: Node;
    sprite: Sprite;
    frames: Array<SpriteFrame | null>;
    elapsed: number;
    x: number;
    y: number;
}

@ccclass('FortressStageBHomeController')
export class FortressStageBHomeController extends Component {
    private effects: StageBEffect[] = [];
    private disposed = false;

    onLoad(): void {
        // Stage A placed the first frame of each effect as a real, editable
        // Sprite. Stage B animates those SAME nodes, rather than adding duplicates.
        resources.load('fortress/fortress_art_layout', JsonAsset, (err, asset) => {
            if (this.disposed || !this.node.isValid) return;
            if (err || !asset) {
                console.warn('[FortressStageB] animation layout unavailable; static frames retained');
                return;
            }
            const doc = asset.json as { effects?: StageBEffectDef[] };
            const defs = doc.effects ?? [];
            const frameCache = new Map<string, SpriteFrame | null>();
            const waiting = new Map<string, Array<(frame: SpriteFrame | null) => void>>();
            const getFrame = (path: string, cb: (frame: SpriteFrame | null) => void): void => {
                if (frameCache.has(path)) { cb(frameCache.get(path) ?? null); return; }
                const list = waiting.get(path);
                if (list) { list.push(cb); return; }
                waiting.set(path, [cb]);
                resources.load(`fortress/art/${path}/spriteFrame`, SpriteFrame, (loadErr, frame) => {
                    const result = loadErr ? null : frame;
                    frameCache.set(path, result);
                    const callbacks = waiting.get(path) ?? [];
                    waiting.delete(path);
                    for (const fn of callbacks) fn(result);
                    if (loadErr) console.warn('[FortressStageB] missing animation frame ' + path);
                });
            };
            for (const def of defs) {
                const node = this.node.children.find(n => n.name === `atmosphere_${def.id}`);
                const sprite = node?.getComponent(Sprite);
                if (!node || !sprite || !Number.isFinite(def.fps) || def.fps <= 0) continue;
                const pos = (node as Node & { getPosition(): { x: number; y: number } }).getPosition();
                const effect: StageBEffect = {
                    def, node, sprite, frames: Array<SpriteFrame | null>(def.frameCount).fill(null),
                    elapsed: def.phase ?? 0, x: pos.x, y: pos.y,
                };
                this.effects.push(effect);
                for (let i = 0; i < def.frameCount; i++) {
                    const index = i;
                    const path = `${def.framePrefix}${String(i + 1).padStart(2, '0')}`;
                    getFrame(path, frame => {
                        if (this.disposed || !effect.node.isValid || frame === null) return;
                        effect.frames[index] = frame;
                    });
                }
            }
        });
    }

    /** Called from FortressModule.tick; preview Scene supplies its own dt. */
    tickEffects(dt: number): void {
        if (this.disposed || !Number.isFinite(dt) || dt <= 0) return;
        const step = Math.min(dt, 0.25);
        for (const effect of this.effects) {
            const { def } = effect;
            const period = def.frameCount / def.fps;
            if (!Number.isFinite(period) || period <= 0) continue;
            effect.elapsed = (effect.elapsed + step) % period;
            const frameIndex = Math.floor(effect.elapsed * def.fps) % def.frameCount;
            const frame = effect.frames[frameIndex];
            // SpriteFrame assignment invalidates render data; the same flipbook
            // frame can be displayed for 4-20 ticks on high-refresh devices.
            if (frame && effect.sprite.spriteFrame !== frame) effect.sprite.spriteFrame = frame;
            if (def.speedX) {
                effect.x += def.speedX * step;
                if (def.loopX) {
                    const [min, max] = def.loopX;
                    const span = max - min;
                    if (span > 0) effect.x = min + ((effect.x - min) % span + span) % span;
                }
            }
            if (def.speedX || def.bobY) {
                effect.node.setPosition(effect.x,
                    effect.y + (def.bobY ?? 0) * Math.sin(effect.elapsed * Math.PI * 2 / period));
            }
        }
    }

    onDestroy(): void {
        this.disposed = true;
        this.effects.length = 0;
    }

    /** Stretch exactly one backdrop behind the city art.
     * The main fortress art remains in the scaled Stage B root; the backdrop is
     * inverse-scaled so it keeps covering the full viewport on tablet screens.
     * Also hides decorative pieces the user does not want in Stage B playtest.
     */
    applyViewport(plan: FortressAdaptivePlan): void {
        const backdrop = this.node.children.find(n => n.name === 'AdaptiveBackdrop');
        if (!backdrop) throw new Error('StageB AdaptiveBackdrop missing');
        backdrop.setScale(1 / plan.scale, 1 / plan.scale, 1);
        backdrop.getComponent(UITransform)?.setContentSize(plan.viewportWidth, plan.viewportHeight);

        // Keep one background source only; duplicated sky layers create a visible seam
        // at some aspect ratios when the fill layer and art layer scale differently.
        const sky = this.node.children.find(n => n.name === 'sky');
        if (sky) sky.active = false;

        // Decorative bottom railing was originally outside the target play area.
        // On some aspect ratios it becomes visible and reads as a stray unused asset.
        const ironGate = this.node.children.find(n => n.name === 'iron_gate');
        if (ironGate) ironGate.active = false;
    }

    bindRegionTap(handler: (id: string) => void): void {
        const layer = this.node.children.find(n => n.name === 'RegionHitLayer');
        if (!layer || layer.children.length !== 5) {
            throw new Error('FortressHomeStageB needs 5 editable REGION hotspots');
        }
        const ids = new Set<string>();
        for (const node of layer.children) {
            const hotspot = node.getComponent(FortressRegionHotspot);
            if (!hotspot || !/^R0[1-5]$/.test(hotspot.regionId) || ids.has(hotspot.regionId)) {
                throw new Error('Invalid or duplicate region hotspot on ' + node.name);
            }
            ids.add(hotspot.regionId);
            hotspot.bind(handler);
        }
    }

    unbindRegionTap(): void {
        const layer = this.node.children.find(n => n.name === 'RegionHitLayer');
        for (const node of layer?.children ?? []) {
            node.getComponent(FortressRegionHotspot)?.bind(null);
        }
    }
}
