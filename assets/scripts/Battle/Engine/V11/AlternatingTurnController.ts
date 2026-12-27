/** Two-sided actor selection. The authoritative battle owns HP, activations and round timers.
 * Scenario rules decide the first picker EVERY ROUND; this does not grant extra actions. */
import type { ScenarioFirstPickerRH } from './Contracts';
export type FirstPickerPolicyRH = 'fixed_player' | 'alternate_round' | 'scenario_config';
export interface AlternatingTurnSaveRH {
    readonly round: number;
    readonly playerTeamId: string;
    readonly enemyTeamId: string;
    readonly policy: FirstPickerPolicyRH;
    /** Saved signature prevents a replay using different scenario opener rules. */
    readonly scenarioRuleSignature?: string;
    readonly expectedTeamId: string | null;
    readonly completedUnitIds: readonly string[];
}
export interface TurnUnitRH { readonly unitId: string; readonly teamId: string; readonly hp: number }
function scenarioSignature(rule: ScenarioFirstPickerRH): string {
    // Normalization ignores JSON property order and makes saves deterministic.
    return JSON.stringify({ defaultTeamId:rule.defaultTeamId,
        alternateByRound:rule.alternateByRound === true,
        roundOverrides:Object.entries(rule.roundOverrides ?? {}).sort(([a],[b])=>Number(a)-Number(b)) });
}
export class AlternatingTurnControllerRH {
    private completed = new Set<string>();
    private expected: string | null;
    private round: number;
    private readonly scenarioRuleSignature?: string;
    constructor(readonly playerTeamId: string, readonly enemyTeamId: string,
        readonly policy: FirstPickerPolicyRH, initialRound = 1, saved?: AlternatingTurnSaveRH,
        private readonly scenarioFirstPicker?: ScenarioFirstPickerRH,
        private readonly wholeFaction = false) {
        if (!playerTeamId || !enemyTeamId || playerTeamId === enemyTeamId) throw Error('invalid alternating teams');
        if (!['fixed_player','alternate_round','scenario_config'].includes(policy)) throw Error('invalid first-picker policy');
        if (!Number.isSafeInteger(initialRound) || initialRound < 1) throw Error('invalid round');
        if (policy === 'scenario_config') {
            const rule = scenarioFirstPicker;
            if (!rule || ![playerTeamId,enemyTeamId].includes(rule.defaultTeamId) ||
                (rule.alternateByRound !== undefined && typeof rule.alternateByRound !== 'boolean') ||
                Object.entries(rule.roundOverrides ?? {}).some(([k,v])=>
                    !/^[1-9][0-9]*$/.test(k) || !Number.isSafeInteger(Number(k)) ||
                    ![playerTeamId,enemyTeamId].includes(v))) throw Error('invalid scenario first-picker rule');
            this.scenarioRuleSignature = scenarioSignature(rule);
        }
        this.round = initialRound;
        this.expected = this.firstTeam(initialRound);
        if (saved) {
            if (saved.playerTeamId !== playerTeamId || saved.enemyTeamId !== enemyTeamId ||
                saved.policy !== policy || saved.round !== initialRound ||
                saved.scenarioRuleSignature !== this.scenarioRuleSignature ||
                !Array.isArray(saved.completedUnitIds) ||
                new Set(saved.completedUnitIds).size !== saved.completedUnitIds.length ||
                saved.completedUnitIds.some(id => typeof id !== 'string') ||
                (saved.expectedTeamId !== null && saved.expectedTeamId !== playerTeamId &&
                    saved.expectedTeamId !== enemyTeamId)) throw Error('alternating save incompatible');
            this.completed = new Set(saved.completedUnitIds);
            this.expected = saved.expectedTeamId;
        }
    }
    private firstTeam(round: number): string {
        if (this.policy === 'scenario_config') {
            const rule = this.scenarioFirstPicker!;
            const override = rule.roundOverrides?.[String(round)];
            if (override) return override;
            const other = rule.defaultTeamId === this.playerTeamId ? this.enemyTeamId : this.playerTeamId;
            return rule.alternateByRound && round % 2 === 0 ? other : rule.defaultTeamId;
        }
        return this.policy === 'alternate_round' && round % 2 === 0 ? this.enemyTeamId : this.playerTeamId;
    }
    getExpectedTeamId(): string | null { return this.expected; }
    getRound(): number { return this.round; }
    isCompleted(id: string): boolean { return this.completed.has(id); }
    readyUnits(teamId: string, live: readonly TurnUnitRH[]): string[] {
        return live.filter(u => u.hp > 0 && u.teamId === teamId && !this.completed.has(u.unitId))
            .map(u => u.unitId).sort();
    }
    canChoose(unitId: string, live: readonly TurnUnitRH[]): boolean {
        return this.expected !== null && this.readyUnits(this.expected, live).includes(unitId);
    }
    /** Call only AFTER authoritative finishActivation succeeds. */
    completeActor(unitId: string, live: readonly TurnUnitRH[]): string | null {
        const actor = live.find(u => u.unitId === unitId);
        if (!actor || actor.teamId !== this.expected || this.completed.has(unitId)) {
            throw Error('alternating turn actor not entitled to finish');
        }
        this.completed.add(unitId);
        const other = this.expected === this.playerTeamId ? this.enemyTeamId : this.playerTeamId;
        this.expected = this.wholeFaction && this.readyUnits(this.expected, live).length ? this.expected
            : this.readyUnits(other, live).length ? other
            : this.readyUnits(this.expected, live).length ? this.expected : null;
        return this.expected;
    }
    /** Explicit trusted reactivation credit; UI cannot grant this without authoritative approval. */
    restoreReady(unitId: string, live: readonly TurnUnitRH[]): void {
        const unit = live.find(u => u.unitId === unitId);
        if (!unit || unit.hp <= 0 || !this.completed.has(unitId)) throw Error('invalid alternating reactivation');
        this.completed.delete(unitId);
        if (this.expected === null) this.expected = unit.teamId;
    }
    /** Re-evaluate after deaths before the next selection (does not grant another activation). */
    skipEmptySide(live: readonly TurnUnitRH[]): string | null {
        if (this.expected && this.readyUnits(this.expected, live).length === 0) {
            const other = this.expected === this.playerTeamId ? this.enemyTeamId : this.playerTeamId;
            this.expected = this.readyUnits(other, live).length ? other : null;
        }
        return this.expected;
    }
    beginNextRound(round: number, live: readonly TurnUnitRH[]): void {
        if (this.expected !== null || round !== this.round + 1) throw Error('cannot advance active alternating round');
        this.round = round; this.completed.clear(); this.expected = this.firstTeam(round);
        this.skipEmptySide(live);
    }
    save(): AlternatingTurnSaveRH {
        return { round: this.round, playerTeamId: this.playerTeamId, enemyTeamId: this.enemyTeamId,
            policy: this.policy,
            ...(this.scenarioRuleSignature ? {scenarioRuleSignature:this.scenarioRuleSignature}:{}),
            expectedTeamId: this.expected, completedUnitIds: [...this.completed].sort() };
    }
}
