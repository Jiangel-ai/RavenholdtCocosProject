import type { DisplacementRH35 } from './Contracts';
export type TileRH35 = {readonly x:number;readonly y:number};
export const sameTileRH35=(a:TileRH35,b:TileRH35):boolean=>a.x===b.x&&a.y===b.y;
/** A fixed cardinal vector, captured once from the source and target positions. */
export function displacementDirectionRH35(source:TileRH35,target:TileRH35,op:Extract<DisplacementRH35,{operation:'PUSH'|'PULL'}>):TileRH35|null {
    const dx=target.x-source.x,dy=target.y-source.y;
    if(dx===0&&dy===0)return null;
    if(dx!==0&&dy!==0&&op.directionPolicy==='axis_only')return null;
    const sign=op.operation==='PUSH'?1:-1;
    return Math.abs(dx)>=Math.abs(dy)?{x:Math.sign(dx)*sign,y:0}:{x:0,y:Math.sign(dy)*sign};
}
