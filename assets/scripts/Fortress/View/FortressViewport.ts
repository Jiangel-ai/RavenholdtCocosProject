import {readPhysicalViewportRH} from '../../Layout/CocosScreenLayoutRH';
/**
 * 主城固定 1560×720 世界中的「当前实际可见」横向边界。
 * FIXED_HEIGHT 会裁去左右氛围带，但 UI 浮层应贴住真实屏幕边缘。
 *
 * 注意：FIXED_HEIGHT 下 view.getVisibleSize() 在 Creator 预览中仍可返回
 * 1560×720 的设计逻辑尺寸，不是屏幕实际裁切宽度（v0.8.1 真实截图证实）。
 * v0.8.2 改从 screen.windowSize 的宽高比计算，退路才是 view.getFrameSize()。
 * 使用宽高比而非物理像素值，可以兼容 DPI/Retina 缩放。
 */
import { view } from 'cc';
import * as cocos from 'cc';

export interface FortressCanvasRect { x: number; y: number; w: number; h: number; }
export interface FortressVisibleBounds {
    left: number;
    right: number;
    width: number;
    /** 相对旧主城右边界的位移：1560 下为 0，1280 下为 -140。 */
    rightOffset: number;
}

let lastViewportLog = '';

export function getFortressVisibleBounds(full: FortressCanvasRect): FortressVisibleBounds {
    // Cocos 3.8 的 screen.windowSize 是实际窗口画布尺寸；view.getVisibleSize()
    // 在 FIXED_HEIGHT 下并不可靠。旧统一类型桩缺 screen，故在本文件收窄获取。
    const size=readPhysicalViewportRH();
    // Stage B tablet artwork is width-fitted, but the unscaled UI is still in
    // FIXED_HEIGHT Canvas coordinates. Returning full.w on tablet was incorrect:
    // it pushed the rail off-screen and anchored panels beyond the right edge.
    const width = full.h * size.width / size.height;
    const left = full.x + (full.w - width) / 2;
    const right = left + width;
    const signature = `${size.width}x${size.height}/${Math.round(width)}`;
    if (signature !== lastViewportLog) {
        lastViewportLog = signature;
        console.info(`[fortress-layout] window=${size.width}x${size.height} `
            + `visibleDesignWidth=${Math.round(width)} panelShift=${Math.round(right - (full.x + full.w))}`);
    }
    return { left, right, width, rightOffset: right - (full.x + full.w) };
}
