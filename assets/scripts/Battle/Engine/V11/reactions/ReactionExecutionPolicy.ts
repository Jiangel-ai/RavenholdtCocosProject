import type { ReactionCandidateV11 } from '../ReactionRules';
import type { ReactionWindowV11, SkillStepV11 } from '../Contracts';

/** V11 spatial policy: Manhattan distance, clockwise from north, stable unit ID. */
export function compareSpatialReactionsV11(a: { x: number; y: number; id: string },
    b: { x: number; y: number; id: string }, origin: { x: number; y: number }): number {
    const da = Math.abs(a.x - origin.x) + Math.abs(a.y - origin.y);
    const db = Math.abs(b.x - origin.x) + Math.abs(b.y - origin.y);
    const aa = (Math.atan2(a.x - origin.x, origin.y - a.y) + 2 * Math.PI) % (2 * Math.PI);
    const ab = (Math.atan2(b.x - origin.x, origin.y - b.y) + 2 * Math.PI) % (2 * Math.PI);
    return da - db || aa - ab || a.id.localeCompare(b.id);
}

/** RH guard policy: nearest surrounding square ring (Chebyshev layer) first,
 * clockwise within each ring starting NORTH. Same as M2-1 and user-approved M2-2. */
export function compareClockwiseGuardRH(a: { x:number; y:number; id:string },
    b: { x:number; y:number; id:string }, origin: {x:number; y:number}): number {
    const rank = (p:{x:number;y:number}) => {
        const x=p.x-origin.x, y=p.y-origin.y;
        const distance=Math.max(Math.abs(x),Math.abs(y));
        const clockwise=(Math.atan2(x,-y)+2*Math.PI)%(2*Math.PI);
        return {distance, clockwise};
    };
    const ra=rank(a), rb=rank(b);
    return ra.distance-rb.distance || ra.clockwise-rb.clockwise || a.id.localeCompare(b.id);
}
/** Guard redirection wins before normal reactions. Legacy and RH tiebreaks are versioned. */
export function compareReactionExecutionV11(a: ReactionCandidateV11, b: ReactionCandidateV11,
    sourceUnitId: string, targetUnitId: string,
    position: (unitId: string) => { readonly x: number; readonly y: number },
    rhClockwiseGuard = false, diamondGuard = false): number {
    const redirect = (candidate: ReactionCandidateV11): number =>
        candidate.definition.steps.some(step => step.kind === 'attack.redirect') ? 0 : 1;
    const phase = redirect(a) - redirect(b);
    if (phase) return phase;
    const origin = position(a.definition.trigger.reference === 'source' ? sourceUnitId : targetUnitId);
    if (rhClockwiseGuard && redirect(a) === 0 && redirect(b) === 0)
        return (diamondGuard ? compareSpatialReactionsV11 : compareClockwiseGuardRH)({ ...position(a.ownerUnitId), id:a.ownerUnitId },
            { ...position(b.ownerUnitId), id:b.ownerUnitId }, position(targetUnitId)) ||
            a.createdSequence-b.createdSequence || a.definition.id.localeCompare(b.definition.id);
    return compareSpatialReactionsV11({ ...position(a.ownerUnitId), id: a.ownerUnitId },
        { ...position(b.ownerUnitId), id: b.ownerUnitId }, origin) ||
        b.definition.priority - a.definition.priority ||
        a.createdSequence - b.createdSequence || a.definition.id.localeCompare(b.definition.id);
}

/** V11 targeting: interrupt always points to the original caster. */
export function reactionStepTargetV11(step: SkillStepV11, ownerUnitId: string,
    sourceUnitId: string, targetUnitId: string, window: ReactionWindowV11,
    reference?: 'source' | 'target'): string {
    return step.kind === 'action.interrupt' ? sourceUnitId :
        step.target === 'self' ? ownerUnitId :
        window === 'before_step' ? targetUnitId :
        reference === 'source' ? targetUnitId : sourceUnitId;
}
