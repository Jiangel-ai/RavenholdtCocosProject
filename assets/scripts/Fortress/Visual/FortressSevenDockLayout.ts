/** Seven-entry dock: one source of truth for visible geometry and touch rectangles.
 * Coordinates are local to a centered dock root, independent of city WorldRoot.
 */
export const FORTRESS_DOCK_ORDER_RH = ['collect','expedition','queue','shop','heroes','bag','more'] as const;
export type FortressDockEntryRH = typeof FORTRESS_DOCK_ORDER_RH[number];
export interface FortressDockGeometryRH {
    readonly scale:number;
    readonly width:number;
    readonly gap:number;
    readonly positions:Readonly<Record<FortressDockEntryRH,number>>;
    readonly sizes:Readonly<Record<FortressDockEntryRH,number>>;
}
export function planSevenDockRH(visibleWidth:number,margin=16):FortressDockGeometryRH {
    if(!Number.isFinite(visibleWidth)||visibleWidth<=0)throw Error('invalid visible dock width');
    const sizes:Record<FortressDockEntryRH,number>={collect:280,expedition:128,queue:128,
        shop:128,heroes:128,bag:128,more:128};
    const gap=8;
    const width=FORTRESS_DOCK_ORDER_RH.reduce((sum,id)=>sum+sizes[id],0)+gap*(FORTRESS_DOCK_ORDER_RH.length-1);
    const scale=Math.min(1,Math.max(0.01,(visibleWidth-2*margin)/width));
    let cursor=-width/2;
    const positions={} as Record<FortressDockEntryRH,number>;
    for(const id of FORTRESS_DOCK_ORDER_RH){positions[id]=cursor+sizes[id]/2;cursor+=sizes[id]+gap;}
    return {scale,width,gap,positions,sizes};
}
