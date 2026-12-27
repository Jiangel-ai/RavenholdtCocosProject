import {calculateFixedHeightLayoutRH} from '../Layout/ScreenLayoutServiceRH';
/** M3-5 safe-area-aware presentation geometry. Pure projection: no game rules. */
export const RH_UI_DESIGN_HEIGHT=720;
export interface RHScreenInsets {left:number;right:number;top:number;bottom:number}
export interface RHCollectionLayout {
    viewportWidth:number;viewportHeight:number;usableLeft:number;usableRight:number;
    usableTop:number;usableBottom:number;usableWidth:number;mode:'expanded'|'compact';
    headerY:number;footerY:number;rosterY:number;bodyX:number;bodyY:number;bodyScale:number;
    gridX:number;gridY:number;gridScale:number;detailX:number;detailY:number;detailScale:number;
}
export function planHeroCollectionLayoutRH(w:number,h:number,insets:Partial<RHScreenInsets>={}):RHCollectionLayout {
    if(!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0)throw Error('invalid collection viewport');
    // The shared layout service owns physical-pixel to logical safe-area conversion.
    const shared=calculateFixedHeightLayoutRH(w,h,insets);
    const viewportWidth=shared.visibleWidth,viewportHeight=shared.visibleHeight;
    const usableLeft=shared.safeLeft,usableRight=shared.safeRight;
    const usableTop=shared.safeTop,usableBottom=shared.safeBottom;
    const usableWidth=shared.safeWidth,usableHeight=shared.safeHeight;
    if(usableWidth<=320||usableHeight<=320)throw Error('collection safe area too small');
    const mode=usableWidth>=1560?'expanded':'compact';
    const headerY=usableTop-37,footerY=usableBottom+37;
    const rosterY=usableTop-124;
    const bodyTop=usableTop-174,bodyBottom=usableBottom+84;
    const bodyScale=Math.min(.85,(usableWidth-28)/1212,Math.max(.4,(bodyTop-bodyBottom)/552));
    const bodyX=(usableLeft+usableRight)/2;
    const bodyY=(bodyTop+bodyBottom)/2;
    const gridScale=Math.min(.86,(usableWidth*.33)/385,(usableHeight-166)/515);
    const detailScale=Math.min(.82,(usableWidth*.60)/734,(usableHeight-166)/515);
    const gridW=385*gridScale,detailW=734*detailScale;
    const gridX=usableLeft+12+gridW/2;
    const detailX=usableRight-12-detailW/2;
    const gridY=(usableTop+usableBottom)/2-35;
    return {viewportWidth,viewportHeight,usableLeft,usableRight,usableTop,usableBottom,
        usableWidth,mode,headerY,footerY,rosterY,bodyX,bodyY,bodyScale,
        gridX,gridY,gridScale,detailX,detailY:gridY,detailScale};
}

/** Equipment tiles use 3 columns on wide UI and 2 on narrow tablets.
 * Four rows stay within the 515-high grid; pagination changes with density.
 * Coordinates are relative to the existing equipment grid design anchor.
 */
export function planEquipmentGridRH(usableWidth:number):{
    columns:2|3;pageSize:number;position:(index:number)=>{x:number;y:number};
} {
    if(!Number.isFinite(usableWidth)||usableWidth<=0)throw Error('invalid equipment grid width');
    const columns:2|3=usableWidth<1160?2:3;
    return {columns,pageSize:columns*4,position:(index:number)=>{
        if(!Number.isSafeInteger(index)||index<0||index>=columns*4)throw Error('equipment tile index outside page');
        return {x:-188+(index%columns-(columns-1)/2)*(columns===2?130:116),
                y:147-Math.floor(index/columns)*112};
    }};
}

/** M3-8: modal geometry is computed from the safe UI rectangle, not the
 * 1560-wide world. All dimensions are logical Fit-Height units. */
export type CollectionDialogKindRH='equipment'|'skill'|'potion'|'progress';
export function planCollectionDialogRH(
    physicalWidth:number,physicalHeight:number,
    insets:Partial<RHScreenInsets>,kind:CollectionDialogKindRH
):{centerX:number;centerY:number;scale:number;width:number;height:number;shadeWidth:number;shadeHeight:number} {
    const layout=calculateFixedHeightLayoutRH(physicalWidth,physicalHeight,insets);
    const base=kind==='equipment'?{width:770,height:510}:kind==='skill'?{width:700,height:500}:kind==='progress'?{width:720,height:550}:{width:650,height:424};
    const margin=24;
    const scale=Math.min(1,(layout.safeWidth-margin*2)/base.width,
        (layout.safeHeight-margin*2)/base.height);
    if(scale<=0)throw Error('dialog safe area is too small');
    return {centerX:layout.safeCenterX,centerY:layout.safeCenterY,
        scale,width:base.width*scale,height:base.height*scale,
        shadeWidth:layout.visibleWidth,shadeHeight:layout.visibleHeight};
}
