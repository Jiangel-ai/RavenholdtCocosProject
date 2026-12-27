/**
 * Shared screen geometry for all Ravenholdt scenes (M3-6).
 * Pure TypeScript: never scales a Cocos Canvas, HUD, or tactical camera.
 * Input and output units are explicitly distinguished.
 */
export type LayoutModeRH = 'wide' | 'tablet';
export interface InsetsRH {left:number;right:number;top:number;bottom:number}
export interface ViewportSizeRH {width:number;height:number}
export interface ScreenLayoutRH {
    mode:LayoutModeRH;
    aspect:number;
    visibleWidth:number;
    visibleHeight:number;
    worldScale:number;
    left:number;right:number;top:number;bottom:number;
    /** Safe-area bounds in centered, unscaled logical UI coordinates. */
    safeLeft:number;safeRight:number;safeTop:number;safeBottom:number;
    safeWidth:number;safeHeight:number;safeCenterX:number;safeCenterY:number;
    safeInsets:Readonly<InsetsRH>;
}
export interface ScreenLayoutOptionsRH {
    designWidth?:number;
    designHeight?:number;
    coreWidth?:number;
    /** Insets are already in the same logical units as visibleWidth/Height. */
    safeInsets?:Partial<InsetsRH>;
}
const EMPTY:InsetsRH={left:0,right:0,top:0,bottom:0};
const finitePositive=(n:number)=>Number.isFinite(n)&&n>0;
function cleanInsets(input:Partial<InsetsRH>={}):InsetsRH {
    const out={...EMPTY,...input};
    for(const side of ['left','right','top','bottom'] as const){
        if(!Number.isFinite(out[side])||out[side]<0)throw Error(`invalid ${side} safe inset`);
    }
    return out;
}
/**
 * Implements the user-approved 1560x720 / 16:9 two-mode world-scale formula.
 * Only apply worldScale to the scene's *world* (and world hotspots).
 * Battle scenes use mode/safe bounds for HUD, NOT worldScale for their camera.
 */
export function calculateSceneLayoutRH(
    visibleWidth:number,visibleHeight:number,options:ScreenLayoutOptionsRH={}
):ScreenLayoutRH {
    const designWidth=options.designWidth??1560;
    const designHeight=options.designHeight??720;
    const coreWidth=options.coreWidth??1280;
    if(![visibleWidth,visibleHeight,designWidth,designHeight,coreWidth].every(finitePositive)){
        throw Error('screen and design sizes must be positive finite numbers');
    }
    const aspect=visibleWidth/visibleHeight;
    const mode:LayoutModeRH=aspect>=16/9?'wide':'tablet';
    const worldScale=mode==='wide'
        ?Math.min(1,visibleWidth/coreWidth,visibleHeight/designHeight)
        :Math.min(visibleWidth/designWidth,visibleHeight/designHeight);
    const safeInsets=cleanInsets(options.safeInsets);
    const left=-visibleWidth/2,right=visibleWidth/2;
    const bottom=-visibleHeight/2,top=visibleHeight/2;
    const safeLeft=left+safeInsets.left,safeRight=right-safeInsets.right;
    const safeTop=top-safeInsets.top,safeBottom=bottom+safeInsets.bottom;
    if(safeLeft>=safeRight||safeBottom>=safeTop)throw Error('safe insets exceed viewport');
    return {mode,aspect,visibleWidth,visibleHeight,worldScale,left,right,top,bottom,
        safeLeft,safeRight,safeTop,safeBottom,safeWidth:safeRight-safeLeft,
        safeHeight:safeTop-safeBottom,safeCenterX:(safeLeft+safeRight)/2,
        safeCenterY:(safeTop+safeBottom)/2,safeInsets};
}
/**
 * Fixed-height policy: window pixels are used ONLY to obtain aspect and to
 * convert physical-pixel safe insets into the logical UI coordinate system.
 */
export function calculateFixedHeightLayoutRH(
    physicalWidth:number,physicalHeight:number,
    physicalInsets:Partial<InsetsRH>={},options:Omit<ScreenLayoutOptionsRH,'safeInsets'>={}
):ScreenLayoutRH {
    if(!finitePositive(physicalWidth)||!finitePositive(physicalHeight)){
        throw Error('physical screen dimensions must be positive finite numbers');
    }
    const logicalHeight=options.designHeight??720;
    const unit=logicalHeight/physicalHeight;
    const px=cleanInsets(physicalInsets);
    return calculateSceneLayoutRH(physicalWidth*unit,logicalHeight,{
        ...options,safeInsets:{left:px.left*unit,right:px.right*unit,
            top:px.top*unit,bottom:px.bottom*unit}
    });
}
/** A panel may shrink or scroll, but must never escape the safe rectangle. */
export function fitPanelToSafeAreaRH(layout:ScreenLayoutRH,w:number,h:number,margin=16):ViewportSizeRH {
    if(!finitePositive(w)||!finitePositive(h)||!Number.isFinite(margin)||margin<0){
        throw Error('invalid panel geometry');
    }
    const maxW=layout.safeWidth-2*margin,maxH=layout.safeHeight-2*margin;
    if(maxW<=0||maxH<=0)throw Error('safe area too small for panel margins');
    return {width:Math.min(w,maxW),height:Math.min(h,maxH)};
}
