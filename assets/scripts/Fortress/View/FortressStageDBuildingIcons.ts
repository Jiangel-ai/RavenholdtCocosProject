/** Stage D building thumbnails: exported from the existing 4x4 atlas, no new art. */
import { resources, SpriteFrame } from 'cc';
const cache = new Map<number, SpriteFrame | null>();
const waiting = new Map<number, Array<(frame: SpriteFrame | null) => void>>();
export function requestBuildingIcon(index: number, callback: (frame: SpriteFrame | null) => void): void {
    if (!Number.isInteger(index) || index < 0 || index >= 16) { callback(null); return; }
    if (cache.has(index)) { callback(cache.get(index) ?? null); return; }
    const listeners = waiting.get(index);
    if (listeners) { listeners.push(callback); return; }
    waiting.set(index, [callback]);
    const name = String(index).padStart(2, '0');
    resources.load(`fortress/ui/building-icons/building_${name}/spriteFrame`, SpriteFrame, (err, frame) => {
        const value = err ? null : frame;
        cache.set(index, value);
        const callbacks = waiting.get(index) ?? [];
        waiting.delete(index);
        for (const fn of callbacks) fn(value);
    });
}
