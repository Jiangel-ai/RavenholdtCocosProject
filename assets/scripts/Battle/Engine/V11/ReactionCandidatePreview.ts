import { AuthoritativeBattleV11 } from './AuthoritativeBattle';
import { ReactionSchedulerV11 } from './ReactionScheduler';

export interface PotentialReactionV11 {
    readonly unitId: string;
    readonly reactionId: string;
    readonly label: string;
}

const LABELS: Readonly<Record<string, string>> = {
    intercept: '护卫', guard: '护盾', retaliate: '反击',
    assist_counter: '协同反击', thorn_reflect: '反伤',
    counterspell: '打断', overwatch: '警戒射击',
};

/** Independent read-only scan of candidates BEFORE action simulation. Every eligible
 * candidate is reported; competing guards and reactions never exclude each other.
 * This is deliberately NOT the actual execution log. */
export function potentialReactionsV11(battle: AuthoritativeBattleV11,
    attackerId: string, originalTargetId: string, expectedHpLost = 1,
    skillId?: string, expectedShieldAbsorbed = 0, afterMove = false): readonly PotentialReactionV11[] {
    const detached = AuthoritativeBattleV11.restore(battle.pack, battle.snapshot());
    const result = detached.execute('preview.candidates', core => {
        const scan = new ReactionSchedulerV11(core);
        const found: PotentialReactionV11[] = [];
        const add = (rows: readonly { unitId: string; reactionId: string }[]): void => {
            for (const row of rows) if (!found.some(f => f.unitId === row.unitId && f.reactionId === row.reactionId))
                found.push({ ...row, label: LABELS[row.reactionId] || row.reactionId });
        };
        if (skillId) add(scan.inspectCandidates('before_step', 'skill.cast.started',
            attackerId, attackerId, 'active', undefined, 0, skillId));
        if (afterMove) add(scan.inspectCandidates('after_step', 'unit.enter.tile',
            attackerId, attackerId));
        const before = scan.inspectCandidates('before_step', 'skill.step.targeted',
            attackerId, originalTargetId, 'active', undefined, 1, skillId).filter(c=>!['ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(core.pack.ravenholdtProfile?.id??'')||!skillId||core.pack.skills.find(s=>s.id===skillId)?.combatRelation==='DUEL'||!core.pack.reactions.find(r=>r.id===c.reactionId)?.steps.some(s=>s.kind==='attack.redirect')); 
        add(before);
        const possibleVictims = [originalTargetId, ...before.filter(c => c.reactionId === 'intercept'||((['ravenholdt-v35-dev1','ravenholdt-v35-dev2','ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(core.pack.ravenholdtProfile?.id??''))&&core.pack.reactions.find(r=>r.id===c.reactionId)?.steps.some(s=>s.kind==='attack.redirect')))
            .map(c => c.unitId)];
        for (const victimId of [...new Set(possibleVictims)]) {
            const direct = expectedHpLost > 0 ? scan.inspectCandidates('after_step', 'hp.lost',
                attackerId, victimId, 'active', undefined, expectedHpLost) : [];
            const onHit = scan.inspectCandidates('after_step', 'attack.hit', attackerId, victimId);
            add(direct); add(onHit);
            if((['ravenholdt-v35-dev1','ravenholdt-v35-dev2','ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(core.pack.ravenholdtProfile?.id??'')) &&
                core.pack.skills.find(s=>s.id===skillId)?.combatRelation==='DUEL')
                {
                add(scan.inspectCandidates('after_step','combat.primary.completed',attackerId,victimId,'active',undefined,1,skillId));
                if(['ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(core.pack.ravenholdtProfile?.id??''))for(const event of ['combat.preempt','combat.assist.before','combat.assist.during','combat.assist.after'] as const) add(scan.inspectCandidates('after_step',event,attackerId,victimId,'active',undefined,1,skillId));
                }
            if (expectedShieldAbsorbed > 0)
                add(scan.inspectCandidates('after_step', 'shield.absorbed', attackerId, victimId));
            // A potential direct counter can itself trigger all cooperating defenders.
            for (const counter of direct.filter(c => c.unitId === victimId)) {
                add(scan.inspectCandidates('after_step', 'hp.lost', victimId, attackerId,
                    'reaction', counter.reactionId, expectedHpLost));
            }
        }
        return found;
    });
    return result.result;
}
