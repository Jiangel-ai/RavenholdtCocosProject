import type { CombatStatsV11, DamageChannelV11, ElementIdV11, UnitDefinitionV11 } from './Contracts';
import { DAMAGE_CHANNELS } from './Contracts';

/** Four and ONLY four growable hero stats. Order is HP / ATK / PDEF / MDEF. */
export type FourStatsRH = readonly [number, number, number, number];
export interface GrowthStarRH {
    readonly initial: FourStatsRH;
    readonly level65: FourStatsRH;
    readonly template_ids: readonly [string, string, string, string];
}
export interface GrowthHeroRH {
    readonly id: string;
    readonly name: string;
    readonly professionId: 'warrior' | 'scout' | 'ranger' | 'mage' | 'priest';
    readonly sourceProfessionId: string;
    readonly professionMigration: 'stable' | 'pending_skill_equipment_tech';
    readonly element: ElementIdV11;
    readonly stars: Readonly<Record<string, GrowthStarRH>>;
}
export interface HeroGrowthPackRH {
    readonly rulesetVersion: 'ravenholdt-m1-provisional';
    readonly templates: Readonly<Record<string, { readonly bits: string; readonly ones: number }>>;
    readonly breakthroughHp: Readonly<Record<string, number>>;
    readonly maxClassTech: Readonly<Record<string, FourStatsRH>>;
    readonly heroes: readonly GrowthHeroRH[];
}
export interface SourceContributionRH { readonly sourceId: string; readonly category: 'growth' | 'breakthrough' | 'technology' | 'equipment'; readonly stats: FourStatsRH; readonly approval: 'confirmed' | 'provisional' }
export interface EquipmentLineRH {
    readonly id: string;
    readonly slot: 'one_hand' | 'two_hand' | 'shield' | 'armor' | 'accessory';
    readonly stats: FourStatsRH;
    readonly approval: 'confirmed' | 'provisional';
}
export interface HeroBuildRH {
    readonly heroId: string;
    readonly star: number;
    readonly level: number;
    /** Only completed breakthroughs count; simply reaching level 10 does not award the HP. */
    readonly completedBreakthroughLevels?: readonly number[];
    /** Explicit current tech bonuses, not tech levels or an unexplained multiplier. */
    readonly classTechBonus?: FourStatsRH;
    readonly equipment?: readonly EquipmentLineRH[];
    /** A sandbox flag only; production must refuse provisional armor allocations. */
    readonly acceptProvisionalEquipment?: boolean;
}
export interface ResolvedHeroBuildRH {
    readonly hero: GrowthHeroRH;
    readonly bareStats: FourStatsRH;
    readonly finalStats: FourStatsRH;
    readonly sources: readonly SourceContributionRH[];
    readonly hasBlockedProfessionMigration: boolean;
}
const ZERO: FourStatsRH = [0, 0, 0, 0];
const add = (a: FourStatsRH, b: FourStatsRH): FourStatsRH => [a[0]+b[0], a[1]+b[1], a[2]+b[2], a[3]+b[3]];
function four(value: readonly number[], source: string): asserts value is FourStatsRH {
    if (value.length !== 4 || value.some(x => !Number.isSafeInteger(x) || x < 0)) throw Error(source + ': invalid nonnegative four-stat bonus');
}
/** No stage adjustment, per-star multiplier, or independent tech/equipment masking. */
export function resolveBareGrowthRH(pack: HeroGrowthPackRH, heroId: string, star: number, level: number): FourStatsRH {
    if (!Number.isInteger(star) || star < 1 || star > 6 || !Number.isInteger(level) || level < 1 || level > 65) {
        throw Error('invalid star or hero level');
    }
    const hero = pack.heroes.find(h => h.id === heroId);
    const row = hero?.stars[String(star)];
    if (!hero || !row) throw Error('unknown hero/star: ' + heroId + '/' + star);
    four(row.initial, 'initial'); four(row.level65, 'level65');
    const result: number[] = [...row.initial];
    for (let column = 0; column < 4; column++) {
        const template = pack.templates[row.template_ids[column]];
        if (!template || !/^[01]{32}$/.test(template.bits)) throw Error('unknown/invalid growth template');
        const mask = Number.parseInt(template.bits, 2) >>> 0;
        const ones = template.bits.split('1').length - 1;
        if (ones !== template.ones || row.level65[column] !== row.initial[column] + 2 * ones) {
            throw Error('incorrect template 65-level target: ' + heroId + '/' + star);
        }
        for (let newLevel = 2; newLevel <= level; newLevel++) {
            const index = (newLevel - 2) % 32;
            result[column] += (mask >>> (31 - index)) & 1;
        }
    }
    return result as unknown as FourStatsRH;
}
/** Run before shipping an authored pack; 4 x 6 x 64 = 1536 level transitions. */
export function validateHeroGrowthRH(pack: HeroGrowthPackRH): number {
    let checks = 0;
    for (const hero of pack.heroes) for (let star = 1; star <= 6; star++) {
        let previous = resolveBareGrowthRH(pack, hero.id, star, 1);
        for (let level = 2; level <= 65; level++) {
            const next = resolveBareGrowthRH(pack, hero.id, star, level);
            const deltas = next.map((x, i) => x - previous[i]);
            if (deltas.some(x => x !== 0 && x !== 1) || deltas.reduce((a,b) => a+b, 0) === 0) {
                throw Error('invalid growth transition: ' + hero.id + '/' + star + '/' + level);
            }
            previous = next; checks++;
        }
    }
    return checks;
}
/** Only already authorized, per-source numerical contributions are applied. */
export function resolveHeroBuildRH(pack: HeroGrowthPackRH, build: HeroBuildRH): ResolvedHeroBuildRH {
    const hero = pack.heroes.find(h => h.id === build.heroId);
    if (!hero) throw Error('unknown hero');
    const bare = resolveBareGrowthRH(pack, build.heroId, build.star, build.level);
    const sources: SourceContributionRH[] = [{ sourceId: `growth:${hero.id}:${build.star}:${build.level}`, category: 'growth', stats: bare, approval: 'confirmed' }];
    let current = bare;
    const milestones = build.completedBreakthroughLevels || [];
    if (new Set(milestones).size !== milestones.length) throw Error('duplicate breakthrough');
    for (const milestone of milestones) {
        const hp = pack.breakthroughHp[String(milestone)];
        if (!hp || milestone > build.level) throw Error('breakthrough not earned or invalid');
        const bonus: FourStatsRH = [hp,0,0,0];
        sources.push({ sourceId: `breakthrough:${milestone}`, category: 'breakthrough', stats: bonus, approval: 'confirmed' });
        current = add(current, bonus);
    }
    if (build.classTechBonus) {
        four(build.classTechBonus, 'class technology');
        const cap = pack.maxClassTech[hero.professionId];
        if (!cap) {
            // Future scout units have no confirmed dedicated technology table; Kai remains a ranger by latest user decision.
            if (build.classTechBonus.some(x => x > 0)) throw Error('MIGRATION_PENDING: missing class tech for ' + hero.professionId);
        } else if (build.classTechBonus.some((x, i) => x > cap[i])) {
            throw Error('class technology exceeds authored cap');
        }
        sources.push({ sourceId: `class-tech:${hero.professionId}`, category: 'technology', stats: build.classTechBonus, approval: 'confirmed' });
        current = add(current, build.classTechBonus);
    }
    const slots = new Set<string>();
    for (const eq of build.equipment || []) {
        if (!eq.id || slots.has(eq.slot)) throw Error('duplicate/invalid equipment slot');
        slots.add(eq.slot); four(eq.stats, 'equipment:' + eq.id);
        if (eq.approval === 'provisional' && !build.acceptProvisionalEquipment) throw Error('provisional equipment cannot enter release profile: ' + eq.id);
        if (eq.slot === 'two_hand' && (slots.has('one_hand') || slots.has('shield'))) throw Error('two-hand weapon conflicts with hand slot');
        if (eq.slot === 'shield' && slots.has('two_hand')) throw Error('shield with two-hand weapon');
        if (eq.slot === 'one_hand' && slots.has('two_hand')) throw Error('one-hand with two-hand weapon');
        sources.push({ sourceId: `equipment:${eq.id}`, category: 'equipment', stats: eq.stats, approval: eq.approval });
        current = add(current, eq.stats);
    }
    for (const value of current) if (!Number.isSafeInteger(value)) throw Error('combat stat overflow');
    return { hero, bareStats: bare, finalStats: current, sources, hasBlockedProfessionMigration: hero.professionMigration !== 'stable' };
}
/** Convert four-stat sources into the unchanged V11 numeric runtime contract.
 * AttackKind selects PDEF/MDEF; matk is a compatibility alias, not independent growth. */
export function toV11CombatStatsRH(stats: FourStatsRH, moveRange: number): CombatStatsV11 {
    if (!Number.isSafeInteger(moveRange) || moveRange < 0) throw Error('movement must be authored');
    const resistances = {} as Record<DamageChannelV11, number>;
    for (const channel of DAMAGE_CHANNELS) resistances[channel] = 0;
    return { maxHp: stats[0], atk: stats[1], matk: stats[1], def: stats[2], mdef: stats[3],
        critBp: 0, resistances, moveRange, actionCount: 1, moveCount: 1 };
}
export function toV11UnitDefinitionRH(build: ResolvedHeroBuildRH, options: {
    readonly moveRange: number; readonly skillIds: readonly string[];
    readonly reactionIds: readonly string[]; readonly basicAttackSkillId: string;
    readonly allowBlockedMigration?: boolean;
}): UnitDefinitionV11 {
    if (build.hasBlockedProfessionMigration && !options.allowBlockedMigration) throw Error('MIGRATION_PENDING: hero loadout unresolved');
    if (!options.skillIds.includes(options.basicAttackSkillId)) throw Error('basic attack skill must be explicitly present');
    return { id: 'rh.' + build.hero.id, name: build.hero.name, baseElement: build.hero.element,
        professionId: build.hero.professionId, stats: toV11CombatStatsRH(build.finalStats, options.moveRange),
        resources: {}, skillIds: [...options.skillIds], reactionIds: [...options.reactionIds],
        basicAttackSkillId: options.basicAttackSkillId };
}
