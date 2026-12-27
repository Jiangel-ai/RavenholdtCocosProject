/** Shared hero/account data contracts; no account writes or UI dependencies. */
import type { HeroBuildRH } from './V11/HeroGrowthResolver';
export interface HeroExpeditionRH {
    /** An injury belongs to the expedition, not to a particular battle instance. */
    readonly expeditionId: string | null;
    readonly injury: 'healthy' | 'light' | 'retired';
    readonly recoverAfterWorldTurn: number | null;
    readonly lightInjuryCount: number;
    readonly retirementCount: number;
    /** Fatigue is recorded on expedition exit, not on each battle. */
    readonly fatigueUntilMs: number;
}
export interface GlobalHeroRH {
    readonly instanceId: string;
    readonly build: HeroBuildRH;
    /** XP into current level; not cumulative XP. 65 is maximum level. */
    readonly experience: number;
    /** Authored per-hero skill ID whitelist. Legacy records are migrated from unlocked IDs. */
    readonly allowedSkillIds?: readonly string[];
    readonly unlockedSkillIds: readonly string[];
    readonly equippedSkillIds: readonly string[];
    readonly skillSlots: 2 | 3;
    readonly expedition: HeroExpeditionRH;
}
export type BattleModeRH = 'story' | 'expedition';
export interface BattleHeroCopyRH {
    readonly unitId: string;
    readonly heroInstanceId: string;
    readonly build: HeroBuildRH;
    readonly equippedSkillIds: readonly string[];
    readonly skillSlots: 2 | 3;
    readonly expeditionInjury: 'healthy' | 'light';
}
export interface GlobalBattleLeaseRH {
    readonly battleId: string;
    readonly scenarioId: string;
    readonly mode: BattleModeRH;
    readonly expeditionId: string | null;
    readonly participants: readonly BattleHeroCopyRH[];
}
export interface GlobalHeroSnapshotRH {
    readonly version: 1;
    readonly revision: number;
    readonly heroes: readonly GlobalHeroRH[];
    readonly activeBattle: GlobalBattleLeaseRH | null;
    /** Keep bounded receipt IDs to reject repeated grants even after a battle closed. */
    readonly settledBattleIds: readonly string[];
}
/** Per-level XP requirements: index 0 = L1 -> L2, ... 63 = L64 -> L65.
 * No curve is hardcoded until the designer approves it. */
export interface HeroExperienceCurveRH { readonly requiredPerLevel: readonly number[] }
export interface AuthoritativeHeroBattleResultRH {
    readonly battleId: string;
    readonly scenarioId: string;
    readonly mode: BattleModeRH;
    readonly outcome: 'victory' | 'defeat' | 'draw';
    /** All deployed heroes must be present, including dead ones. From trusted engine. */
    readonly units: readonly {
        readonly unitId: string;
        readonly hpAfter: number;
        /** False for a benched unit; neither XP nor expedition injury is applied. */
        readonly participated?: boolean;
        readonly retreatOrDefeat?: boolean;
        /** 1-3 big-map turns, provided by authored expedition rules, not inferred here. */
        readonly woundRecoverWorldTurns?: number;
    }[];
    /** Per-hero award set by server/scenario, NOT calculated from HP or outcome. */
    readonly experienceAwards: Readonly<Record<string, number>>;
    readonly expeditionWorldTurn?: number;
}
export interface HeroBattleProgressRH {
    readonly instanceId: string; readonly oldLevel: number; readonly newLevel: number;
    readonly experienceAwarded: number; readonly experienceRemaining: number;
    readonly injuryAfter: 'healthy' | 'light' | 'retired';
}
export interface HeroBattleSettlementRH {
    readonly battleId: string; readonly changes: readonly HeroBattleProgressRH[];
}
export interface BeginHeroBattleRH {
    readonly battleId: string; readonly scenarioId: string; readonly mode: BattleModeRH;
    readonly expeditionId?: string; readonly nowMs: number;
    readonly participants: readonly { readonly unitId: string; readonly heroInstanceId: string }[];
}
