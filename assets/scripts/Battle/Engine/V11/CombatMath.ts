import type {
    CombatRulesV11, CombatStatsV11, DamageRequestV11, ElementIdV11,
    DamageChannelV11,
} from './Contracts';

/** Five-element counter cycle. Physical is deliberately absent. */
export const COUNTERS: Readonly<Record<ElementIdV11, ElementIdV11>> = {
    holy: 'blood',
    blood: 'abyss',
    abyss: 'fire',
    fire: 'bone',
    bone: 'holy',
};

export interface DamageContextV11 {
    readonly attacker: CombatStatsV11;
    readonly defender: CombatStatsV11;
    readonly targetEffectiveElement: ElementIdV11 | null;
    /** Crit RNG is resolved by the caller and recorded in the battle transaction. */
    readonly critical: boolean;
    readonly outgoingMultiplierBp?: number;
    readonly incomingMultiplierBp?: number;
}

export interface DamageBreakdownV11 {
    readonly channel: DamageChannelV11;
    readonly attackKind?: 'physical' | 'magic' | 'fixed';
    readonly attackElement?: ElementIdV11 | null;
    readonly scaledBase: number;
    readonly afterDefense: number;
    readonly elementMultiplierBp: number;
    readonly afterElement: number;
    readonly afterCrit: number;
    readonly afterOutgoing: number;
    readonly resistanceBp: number;
    readonly afterResistance: number;
    readonly finalBeforeShield: number;
}

function safeNonnegative(value: number, label: string): void {
    if (!Number.isSafeInteger(value) || value < 0) {
        throw Error('invalid nonnegative ' + label);
    }
}

/** Integer-only basis-point multiplication; reject unsafe intermediates. */
export function multiplyBpFloor(value: number, multiplierBp: number): number {
    safeNonnegative(value, 'amount');
    safeNonnegative(multiplierBp, 'basis-point multiplier');
    const product = value * multiplierBp;
    if (!Number.isSafeInteger(product)) throw Error('damage calculation overflow');
    return Math.floor(product / 10000);
}

export function elementMultiplierBp(
    channel: DamageChannelV11,
    targetElement: ElementIdV11 | null,
    rules: CombatRulesV11['damage'],
): number {
    if (channel === 'physical' || targetElement === null || channel === targetElement) return 10000;
    if (COUNTERS[channel] === targetElement) return rules.advantageBp;
    if (COUNTERS[targetElement] === channel) return rules.disadvantageBp;
    return 10000;
}

/** Pure damage calculation. Shields and actual HP loss are committed by the later ChangeEngine. */
export function calculateDamageV11(
    request: DamageRequestV11,
    context: DamageContextV11,
    rules: CombatRulesV11['damage'],
): DamageBreakdownV11 {
    const { scaling, defense, flags } = request;
    safeNonnegative(scaling.flat, 'flat damage');
    safeNonnegative(scaling.coefficientBp, 'attack coefficient');
    safeNonnegative(defense.coefficientBp, 'defense coefficient');
    if (context.outgoingMultiplierBp !== undefined) safeNonnegative(context.outgoingMultiplierBp, 'outgoing multiplier');
    if (context.incomingMultiplierBp !== undefined) safeNonnegative(context.incomingMultiplierBp, 'incoming multiplier');
    if (rules.damageSequence === 'ravenholdt_v35_defense_before_skill') {
        if (rules.rounding !== 'floor_final' || rules.minDamage !== 1 || rules.advantageBp !== 13000 || rules.disadvantageBp !== 7000)
            throw Error('invalid RH35 damage profile');
        if (flags.canCrit || context.critical) throw Error('RH35 critical damage forbidden');
        if (request.attackKind === 'fixed') {
            if (scaling.stat !== null || scaling.coefficientBp !== 0 || !flags.ignoreDefense || flags.applyElementRelation)
                throw Error('RH35 fixed damage only supports explicit flat compatibility bridge');
            return calculateFinalFloorRH({...request, flags:{...flags, ignoreResistance:true}}, context, rules);
        }
        return calculateRH35Normal(request, context, rules);
    }
    if (rules.damageSequence === 'ravenholdt_element_first') {
        if (rules.rounding !== 'floor_final' || rules.minDamage !== 1)
            throw Error('Ravenholdt damage must use final flooring and min 1');
        return calculateFinalFloorRH(request, context, rules);
    }
    if (rules.rounding !== 'floor_each_stage') throw Error('unsupported damage rounding rule');
    const attack = scaling.stat === null ? 0 : context.attacker[scaling.stat];
    safeNonnegative(attack, 'attack stat');
    const scaledBase = scaling.flat + multiplyBpFloor(attack, scaling.coefficientBp);
    safeNonnegative(scaledBase, 'scaled damage');

    // Original V11 legacy sequence, intentionally left unchanged for old packs.
    const attackElement = request.attackElement === undefined
        ? (request.channel === 'physical' ? null : request.channel) : request.attackElement;
    const relation = flags.applyElementRelation
        ? elementMultiplierBp(request.channel, context.targetEffectiveElement, rules) : 10000;
    const defenseStat = flags.ignoreDefense || defense.stat === null
        ? 0 : context.defender[defense.stat];
    safeNonnegative(defenseStat, 'defense stat');
    const defenseAmount = multiplyBpFloor(defenseStat, defense.coefficientBp);
    const afterDefense = Math.max(0, scaledBase - defenseAmount);
    const afterElement = multiplyBpFloor(afterDefense, relation);
    const damageAfterDefenseAndElement = afterElement;
    const afterCrit = flags.canCrit && context.critical
        ? multiplyBpFloor(damageAfterDefenseAndElement, rules.critMultiplierBp)
        : damageAfterDefenseAndElement;
    const afterOutgoing = multiplyBpFloor(afterCrit, context.outgoingMultiplierBp ?? 10000);
    const rawResistance = context.defender.resistances[request.channel];
    if (!Number.isSafeInteger(rawResistance)) throw Error('invalid resistance: ' + request.channel);
    const resistanceBp = flags.ignoreResistance
        ? 0
        : Math.max(rules.resistanceMinBp, Math.min(rules.resistanceMaxBp, rawResistance));
    const afterResistance = multiplyBpFloor(afterOutgoing, 10000 - resistanceBp);
    const beforeMinimum = multiplyBpFloor(afterResistance, context.incomingMultiplierBp ?? 10000);
    const finalBeforeShield = beforeMinimum;
    return {
        channel: request.channel, attackKind: request.attackKind, attackElement,
        scaledBase, afterDefense, elementMultiplierBp: relation,
        afterElement, afterCrit, afterOutgoing, resistanceBp, afterResistance, finalBeforeShield,
    };
}

/** Independent physical/magic and elemental channel for the new Ravenholdt profile. */
export function elementRelationRH(
    element: ElementIdV11 | null, target: ElementIdV11 | null, rules: CombatRulesV11['damage'],
): number {
    if (!element || !target || element === target) return 10000;
    if (COUNTERS[element] === target) return rules.advantageBp;
    if (COUNTERS[target] === element) return rules.disadvantageBp;
    return 10000;
}
/** M0-D01: one final flooring after all modifiers; intermediate floors are DISPLAY ONLY.
 * BigInt avoids float drift and early precision loss; public HP and event amounts remain safe ints. */
function calculateFinalFloorRH(
    request: DamageRequestV11, context: DamageContextV11, rules: CombatRulesV11['damage'],
): DamageBreakdownV11 {
    const {scaling, defense, flags} = request;
    const attack = scaling.stat === null ? 0 : context.attacker[scaling.stat];
    safeNonnegative(attack, 'attack stat');
    const attackElement = request.attackElement === undefined
        ? (request.channel === 'physical' ? null : request.channel) : request.attackElement;
    const relation = flags.applyElementRelation
        ? elementRelationRH(attackElement, context.targetEffectiveElement, rules) : 10000;
    const defenseStatName = request.attackKind === 'fixed' ? null
        : request.attackKind === 'physical' ? 'def' : 'mdef';
    if (!request.attackKind) throw Error('formal hit requires explicit attackKind');
    const defenseStat = flags.ignoreDefense || defenseStatName === null ? 0
        : context.defender[defenseStatName];
    safeNonnegative(defenseStat, 'defense stat');
    const bp = 10000n, scale = bp * bp;
    const asNum = (number: number, name: string): bigint => {
        if (!Number.isSafeInteger(number)) throw Error('invalid integer ' + name);
        return BigInt(number);
    };
    const checkedResult = (num: bigint, den: bigint): number => {
        const val = num / den;
        if (val > BigInt(Number.MAX_SAFE_INTEGER) || val < 0n)
            throw Error('formal damage calculation overflow');
        return Number(val);
    };
    const scaledNumerator = asNum(attack, 'attack') * asNum(scaling.coefficientBp, 'coefficient')
        + asNum(scaling.flat, 'flat') * bp;
    const scaledBase = checkedResult(scaledNumerator, bp);
    const elementNumerator = scaledNumerator * asNum(relation, 'element multiplier');
    const afterElement = checkedResult(elementNumerator, scale);
    const defenseInElementUnits = asNum(defenseStat, 'defense')
        * asNum(defense.coefficientBp, 'defense coefficient') * bp;
    let numerator = elementNumerator - defenseInElementUnits;
    if (numerator < 0n) numerator = 0n;
    const afterDefense = checkedResult(numerator, scale);
    let denominator = scale;
    const apply = (multiplierBp: number, name: string): number => {
        numerator *= asNum(multiplierBp, name);
        denominator *= bp;
        return checkedResult(numerator, denominator);
    };
    const afterCrit = apply(flags.canCrit && context.critical ? rules.critMultiplierBp : 10000, 'critical multiplier');
    const afterOutgoing = apply(context.outgoingMultiplierBp ?? 10000, 'outgoing multiplier');
    const rawResistance = context.defender.resistances[request.channel];
    if (!Number.isSafeInteger(rawResistance)) throw Error('invalid resistance: ' + request.channel);
    const resistanceBp = flags.ignoreResistance ? 0
        : Math.max(rules.resistanceMinBp, Math.min(rules.resistanceMaxBp, rawResistance));
    const afterResistance = apply(10000 - resistanceBp, 'resistance multiplier');
    const finalRaw = apply(context.incomingMultiplierBp ?? 10000, 'incoming multiplier');
    return { channel:request.channel, attackKind:request.attackKind, attackElement, scaledBase,
        afterDefense, elementMultiplierBp:relation, afterElement, afterCrit,
        afterOutgoing, resistanceBp, afterResistance, finalBeforeShield:Math.max(1, finalRaw) };
}

/** RH35: element modifies ATK, then defense is deducted, then skill coefficient.
 * Only ordinary full-defense attack formula is enabled; no guessed flat/penetration combination. */
function calculateRH35Normal(request: DamageRequestV11, context: DamageContextV11,
    rules: CombatRulesV11['damage']): DamageBreakdownV11 {
    const { scaling, defense, flags } = request;
    if ((request.attackKind !== 'physical' && request.attackKind !== 'magic') ||
        scaling.stat === null || scaling.flat !== 0 || scaling.coefficientBp < 1 ||
        flags.ignoreDefense || defense.coefficientBp !== 10000 || request.attackElement === undefined)
        throw Error('unsupported RH35 ordinary damage configuration');
    const attack = context.attacker.atk;
    const def = context.defender[request.attackKind === 'physical' ? 'def' : 'mdef'];
    safeNonnegative(attack,'attack'); safeNonnegative(def,'defense');
    const bp=10000n, coefficient=BigInt(scaling.coefficientBp);
    const element=flags.applyElementRelation?elementRelationRH(request.attackElement,context.targetEffectiveElement,rules):10000;
    const elem=BigInt(attack)*BigInt(element);
    const base=elem-BigInt(def)*bp;
    const basePositive=base>0n?base:0n;
    const num=basePositive*coefficient;
    const out=BigInt(context.outgoingMultiplierBp??10000), inc=BigInt(context.incomingMultiplierBp??10000);
    const exact=(n:bigint,d:bigint)=>{const v=n/d;if(v<0n||v>BigInt(Number.MAX_SAFE_INTEGER))throw Error('RH35 damage overflow');return Number(v);};
    const afterSkill=exact(num,bp*bp), afterOutgoing=exact(num*out,bp*bp*bp);
    return {channel:request.channel,attackKind:request.attackKind,attackElement:request.attackElement,
        scaledBase:exact(BigInt(attack)*coefficient,bp), afterElement:exact(elem,bp),
        elementMultiplierBp:element,afterDefense:exact(basePositive,bp),afterCrit:afterSkill,
        afterOutgoing,resistanceBp:0,afterResistance:afterOutgoing,
        finalBeforeShield:Math.max(1,exact(num*out*inc,bp*bp*bp*bp))};
}
