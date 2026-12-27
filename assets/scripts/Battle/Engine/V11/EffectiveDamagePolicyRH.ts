import type { DamageCommitV11 } from '../BattleAuthorityContracts';
/** M0-R01: only actual committed HP loss counts for Kai's strength gain.
 * Shield absorption is deliberately NOT an effective hit. Implement a per-segment
 * resource award inside the future M2 skill executor, not inside damage math. */
export function isEffectiveStrengthDamageRH(commit: Pick<DamageCommitV11, 'hpLost' | 'shieldAbsorbed'>): boolean {
    if (!Number.isSafeInteger(commit.hpLost) || commit.hpLost < 0 ||
        !Number.isSafeInteger(commit.shieldAbsorbed) || commit.shieldAbsorbed < 0)
        throw Error('invalid committed damage summary');
    return commit.hpLost > 0;
}
