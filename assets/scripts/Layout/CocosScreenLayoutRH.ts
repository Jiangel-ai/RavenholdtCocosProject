/** Creator 3.8.8 viewport adapter. Keep the pure service independent of Cocos. */
import {view} from 'cc';
import * as cocosRuntime from 'cc';
import {calculateFixedHeightLayoutRH,InsetsRH,ScreenLayoutRH,ScreenLayoutOptionsRH,ViewportSizeRH} from './ScreenLayoutServiceRH';
const valid=(s:ViewportSizeRH|undefined):s is ViewportSizeRH=>
    !!s&&Number.isFinite(s.width)&&Number.isFinite(s.height)&&s.width>0&&s.height>0;
/**
 * Fortress Stage A-F found getVisibleSize() could return the *design* size
 * under FIXED_HEIGHT, even when the real preview window was narrower.
 * Prefer actual window pixels; only use getVisibleSize as a last fallback.
 */
export function readPhysicalViewportRH():ViewportSizeRH {
    const screen=(cocosRuntime as unknown as {screen?:{windowSize?:ViewportSizeRH}}).screen?.windowSize;
    if(valid(screen))return {width:screen.width,height:screen.height};
    const frame=(view as unknown as {getFrameSize?:()=>ViewportSizeRH}).getFrameSize?.();
    if(valid(frame))return {width:frame.width,height:frame.height};
    const visible=(view as unknown as {getVisibleSize?:()=>ViewportSizeRH}).getVisibleSize?.();
    if(valid(visible))return {width:visible.width,height:visible.height};
    // Last-resort legacy/editor stub fallback; never preferred over real window.
    const design=view.getDesignResolutionSize();
    if(valid(design))return {width:design.width,height:design.height};
    throw Error('unable to read Cocos viewport');
}
export function readCocosScreenLayoutRH(
    safeInsetsPx:Partial<InsetsRH>={},options:Omit<ScreenLayoutOptionsRH,'safeInsets'>={}
):ScreenLayoutRH {
    const size=readPhysicalViewportRH();
    return calculateFixedHeightLayoutRH(size.width,size.height,safeInsetsPx,options);
}
