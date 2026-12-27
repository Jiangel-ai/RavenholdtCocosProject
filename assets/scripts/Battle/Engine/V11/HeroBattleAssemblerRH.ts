import type { BattleContentPackV11, UnitDefinitionV11, ScenarioDefinitionV11 } from './Contracts';
import { parseBattleContentPackV11 } from './ContentValidator';
import type { HeroBuildRH, HeroGrowthPackRH, SourceContributionRH } from './HeroGrowthResolver';
import { resolveHeroBuildRH, toV11CombatStatsRH } from './HeroGrowthResolver';

const clone = <T>(item: T): T => JSON.parse(JSON.stringify(item)) as T;

/** A proposed level is rejected unless the corresponding authored progression exists.
 * M2-3 currently has level-one skills only; do not derive higher-level coefficients. */
export interface BattleHeroEntryRH {
    readonly instanceId: string;
    readonly build: HeroBuildRH;
    /** Legacy rank field deprecated: new skills replace old ones rather than leveling. */
    readonly skillLevels?: Readonly<Record<string, number>>;
    readonly equippedSkillIds?: readonly string[];
    readonly skillSlotCapacity?: 2 | 3;
    readonly expeditionInjury?: 'healthy' | 'light';
}
export interface AssembledBattleRH {
    readonly pack: BattleContentPackV11;
    readonly sourcesByInstance: Readonly<Record<string, readonly SourceContributionRH[]>>;
}

/** Bridge confirmed 4-stat growth / explicit current tech / equipped items to an
 * independent authoritative unit template for each actually deployed hero.
 * Caller owns inventory, unlock and star permissions; this routine never grants them.
 */
export function assembleBattleBuildsRH(
    rawPack: BattleContentPackV11, growth: HeroGrowthPackRH,
    scenarioId: string, entries: readonly BattleHeroEntryRH[],
): AssembledBattleRH {
    if (!rawPack.ravenholdtProfile) throw Error('RH battle assembler requires RH ruleset');
    if (!entries.length) throw Error('at least one deployed hero build required');
    const base = parseBattleContentPackV11(rawPack);
    const scenario = base.scenarios.find(s => s.id === scenarioId);
    if (!scenario) throw Error('unknown scenario: ' + scenarioId);
    const instances = new Map(scenario.units.map(unit => [unit.instanceId, unit]));
    const templates = new Map(base.units.map(unit => [unit.id, unit]));
    const used = new Set<string>();
    const extraUnits: UnitDefinitionV11[] = [];
    const templateByInstance = new Map<string, string>();
    const sourcesByInstance: Record<string, readonly SourceContributionRH[]> = {};

    for (const entry of entries) {
        if (used.has(entry.instanceId)) throw Error('duplicate assembled hero instance');
        used.add(entry.instanceId);
        const unit = instances.get(entry.instanceId);
        if (!unit) throw Error('hero instance not deployed in scenario: ' + entry.instanceId);
        const expectedTemplate = 'rh.' + entry.build.heroId;
        if (unit.templateId !== expectedTemplate) throw Error('hero build does not match fielded template');
        const template = templates.get(expectedTemplate);
        if (!template || !template.skillSlotCapacity || !template.basicAttackSkillId)
            throw Error('formal RH hero template with skill slots required');
        const rankIds = Object.entries(entry.skillLevels || {});
        for (const [skillId, rank] of rankIds) {
            if (!template.skillIds.includes(skillId) || skillId === template.basicAttackSkillId)
                throw Error('skill level request is not for an owned slot skill: ' + skillId);
            if (!Number.isSafeInteger(rank) || rank < 1) throw Error('invalid skill level');
            if (rank !== 1) throw Error('UNAPPROVED_SKILL_GROWTH: no level>1 coefficients for ' + skillId);
        }
        if (entry.equippedSkillIds !== undefined) {
            if (!Number.isInteger(entry.skillSlotCapacity) ||
                (entry.skillSlotCapacity !== 2 && entry.skillSlotCapacity !== 3) ||
                new Set(entry.equippedSkillIds).size !== entry.equippedSkillIds.length ||
                entry.equippedSkillIds.length > entry.skillSlotCapacity ||
                entry.equippedSkillIds.some(s=>!template.skillIds.includes(s) || s===template.basicAttackSkillId))
                throw Error('INVALID_GLOBAL_HERO_LOADOUT');
        }
        const built = resolveHeroBuildRH(growth, entry.build);
        if (built.hasBlockedProfessionMigration) throw Error('hero profession migration has not been approved');
        const outputId = expectedTemplate + ':instance:' + entry.instanceId;
        const equippedWeaponAtk = (entry.build.equipment || [])
            .filter(eq => eq.slot === 'one_hand' || eq.slot === 'two_hand')
            .reduce((sum, eq) => sum + eq.stats[1], 0);
        // Other equipment may add attack but does not become weapon bonus for Rust Weapon.
        const injured=entry.expeditionInjury==='light';
        const finalStats = injured ? [built.finalStats[0],
            Math.floor(built.finalStats[1]*0.8),Math.floor(built.finalStats[2]*0.8),
            Math.floor(built.finalStats[3]*0.8)] as const : built.finalStats;
        const next: UnitDefinitionV11 = {
            ...template, id: outputId, name: built.hero.name,
            baseElement: built.hero.element, professionId: built.hero.professionId,
            stats: toV11CombatStatsRH(finalStats, template.stats.moveRange),
            weaponAttackBonus: injured ? Math.floor(equippedWeaponAtk*0.8) : equippedWeaponAtk,
            ...(entry.equippedSkillIds !== undefined ? {
                skillSlotCapacity:entry.skillSlotCapacity!,equippedSkillIds:[...entry.equippedSkillIds],
            } : {}),
        };
        extraUnits.push(next);
        templateByInstance.set(entry.instanceId, outputId);
        sourcesByInstance[entry.instanceId] = built.sources;
    }
    const scenarios: ScenarioDefinitionV11[] = base.scenarios.map(s => s.id !== scenarioId ? s : ({
        ...s, deployment:s.deployment ? {...s.deployment,
            skillSlots:Math.max(s.deployment.skillSlots,...entries.map(e=>e.skillSlotCapacity||2))} : undefined,
        units: s.units.map(unit => {
            const mapped = templateByInstance.get(unit.instanceId);
            const entry = entries.find(e=>e.instanceId===unit.instanceId);
            return mapped ? { ...unit, templateId: mapped,
                ...(entry?.equippedSkillIds ? {equippedSkillIds:[...entry.equippedSkillIds]} : {})} : unit;
        }),
    }));
    const result: BattleContentPackV11 = {
        ...clone(base), units: [...clone(base.units), ...extraUnits], scenarios,
    };
    parseBattleContentPackV11(result);
    return {pack: result, sourcesByInstance};
}
