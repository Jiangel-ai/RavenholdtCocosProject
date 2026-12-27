import {validateStoryRules} from './StoryBattleRules';
import {
    DAMAGE_CHANNELS, ELEMENT_IDS,
} from './Contracts';
import type { BattleContentPackV11 } from './Contracts';

/** Reject malformed authored data at the content boundary, before battle state exists. */
type Row = Record<string, unknown>;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
function object(value: unknown, path: string): Row {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw Error(path + ': expected object');
    return value as Row;
}
function array(value: unknown, path: string): unknown[] {
    if (!Array.isArray(value)) throw Error(path + ': expected array');
    return value;
}
function str(value: unknown, path: string): string {
    if (typeof value !== 'string' || value.trim().length === 0) throw Error(path + ': expected nonempty string');
    return value;
}
function integer(value: unknown, path: string, min: number, max = Number.MAX_SAFE_INTEGER): number {
    if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max) {
        throw Error(path + ': invalid integer');
    }
    return value as number;
}
function bool(value: unknown, path: string): void {
    if (typeof value !== 'boolean') throw Error(path + ': expected boolean');
}
function oneOf(value: unknown, allowed: readonly string[], path: string): void {
    if (typeof value !== 'string' || !allowed.includes(value)) throw Error(path + ': unsupported value ' + String(value));
}
function strings(value: unknown, path: string): string[] {
    const result = array(value, path).map((item, i) => str(item, path + '[' + i + ']'));
    if (new Set(result).size !== result.length) throw Error(path + ': duplicate entry');
    return result;
}
function tags(value: unknown, path: string): void { strings(value, path); }
function ids(value: unknown, path: string, allIds: Set<string>): Row[] {
    return array(value, path).map((item, i) => {
        const row = object(item, path + '[' + i + ']');
        const id = str(row.id, path + '[' + i + '].id');
        if (allIds.has(id)) throw Error('duplicate content id: ' + id);
        allIds.add(id);
        return row;
    });
}
function validateCosts(value: unknown, path: string): void {
    for (const [i, item] of array(value, path).entries()) {
        const row = object(item, path + '[' + i + ']');
        str(row.resourceId, path + '[' + i + '].resourceId');
        integer(row.amount, path + '[' + i + '].amount', 0);
    }
}
const CAPABILITIES = [
    'move.voluntary', 'move.forced', 'attack.weapon', 'attack.unarmed',
    'skill.spell', 'skill.martial', 'item.use', 'reaction.counterattack',
    'reaction.guard', 'reaction.intercept', 'reaction.overwatch',
    'reaction.counterspell', 'reaction.assist', 'reaction.reflect', 'action.wait',
];
function validateCapabilities(value: unknown, path: string): void {
    strings(value, path).forEach(v => oneOf(v, CAPABILITIES, path));
}
function validateConditions(value: unknown, path: string): void {
    for (const [i, item] of array(value, path).entries()) {
        const p = path + '[' + i + ']';
        const c = object(item, p);
        oneOf(c.kind, ['unit.element', 'target.has_effect_tag', 'damage.hp_lost', 'step.result'], p + '.kind');
        if (c.kind === 'unit.element') {
            oneOf(c.identity, ['base', 'effective'], p + '.identity');
            oneOf(c.element, ELEMENT_IDS, p + '.element');
        } else if(c.kind==='step.result'){str(c.stepId,p+'.stepId');oneOf(c.test,['collision','completed','killed'],p+'.test');}
        else if (c.kind === 'target.has_effect_tag') str(c.tag, p + '.tag');
        else integer(c.minAmount, p + '.minAmount', 0);
    }
}
function validateDamage(value: unknown, path: string): void {
    const damage = object(value, path);
    oneOf(damage.channel, DAMAGE_CHANNELS, path + '.channel');
    if (damage.attackKind !== undefined) oneOf(damage.attackKind, ['physical', 'magic', 'fixed'], path + '.attackKind');
    if (damage.attackElement !== undefined && damage.attackElement !== null) oneOf(damage.attackElement, ELEMENT_IDS, path + '.attackElement');
    const scaling = object(damage.scaling, path + '.scaling');
    integer(scaling.flat, path + '.scaling.flat', 0);
    if (scaling.stat !== null) oneOf(scaling.stat, ['atk', 'matk'], path + '.scaling.stat');
    integer(scaling.coefficientBp, path + '.scaling.coefficientBp', 0);
    if (scaling.stat === null && scaling.coefficientBp !== 0) throw Error(path + ': statless scaling must have zero coefficient');
    const defense = object(damage.defense, path + '.defense');
    if (defense.stat !== null) oneOf(defense.stat, ['def', 'mdef'], path + '.defense.stat');
    integer(defense.coefficientBp, path + '.defense.coefficientBp', 0);
    if (defense.stat === null && defense.coefficientBp !== 0) throw Error(path + ': statless defense must have zero coefficient');
    const flags = object(damage.flags, path + '.flags');
    for (const key of ['canCrit', 'applyElementRelation', 'ignoreDefense', 'ignoreResistance', 'ignoreShield']) {
        bool(flags[key], path + '.flags.' + key);
    }
    if (damage.tags !== undefined) tags(damage.tags, path + '.tags');
}
function validateSteps(value: unknown, path: string, effectIds: Set<string>, allowedTimings: readonly string[], terrainIds: Set<string> = new Set()): void {
    const stepIds = new Set<string>();
    const steps = array(value, path);
    if (!steps.length) throw Error(path + ': requires at least one step');
    for (const [i, item] of steps.entries()) {
        const p = path + '[' + i + ']';
        const step = object(item, p);
        const id = str(step.id, p + '.id');
        if (stepIds.has(id)) throw Error(p + ': duplicate step id');
        stepIds.add(id);
        oneOf(step.timing, allowedTimings, p + '.timing');
        oneOf(step.target, ['self', 'selected', 'area', 'query'], p + '.target');
        if (step.conditions !== undefined) validateConditions(step.conditions, p + '.conditions');
        oneOf(step.kind, ['damage', 'heal', 'effect.apply', 'effect.cleanse', 'effect.manage', 'shield.add', 'action.interrupt', 'action.reactivate', 'action.manage', 'movement.displace', 'target.path', 'movement.path', 'attack.redirect', 'terrain.apply', 'terrain.clear'], p + '.kind');
        switch (step.kind) {
            case 'target.path':
                if(step.target!=='self')throw Error('path query requires self');
                integer(step.distance,p+'.distance',1,32);oneOf(step.directions,['CARDINAL_4','OCTAGONAL_8'],p+'.directions');oneOf(step.collect,['FIRST','ALL'],p+'.collect');break;
            case 'movement.path':
                if(step.target!=='self')throw Error('path movement requires self');str(step.pathRef,p+'.pathRef');oneOf(step.terrainEntry,['trigger','ignore'],p+'.terrainEntry');break;
            case 'damage': validateDamage(step.damage, p + '.damage'); break;
            case 'heal':
                integer(step.flat, p + '.flat', 0);
                if (step.stat !== null) oneOf(step.stat, ['atk', 'matk'], p + '.stat');
                integer(step.coefficientBp, p + '.coefficientBp', 0);
                break;
            case 'effect.apply':
                if (!effectIds.has(str(step.effectId, p + '.effectId'))) throw Error(p + ': unknown effect');
                if (step.strength !== undefined) integer(step.strength, p + '.strength', -Number.MAX_SAFE_INTEGER);
                if (step.durationOverride !== undefined) integer(step.durationOverride, p + '.durationOverride', 1);
                if (step.hitChargesOverride !== undefined) integer(step.hitChargesOverride, p + '.hitChargesOverride', 1, 999);
                break;
            case 'effect.manage':
                if(Object.keys(step).some(k=>!['id','kind','timing','target','conditions','combatPhase','hitGate','operation','category','tagsAny','maxCount','reverseMap','amount','layerOrder','onConflict'].includes(k)))throw Error('unknown status management field');
                oneOf(step.operation,['REVERSE','STEAL','TRANSFER','REDUCE_STACKS','EXTEND_DURATION','REDUCE_DURATION'],p+'.operation');
                oneOf(step.category,['buff','debuff','neutral','any'],p+'.category');
                tags(step.tagsAny,p+'.tagsAny');integer(step.maxCount,p+'.maxCount',1,99);
                if(step.target==='area')throw Error('DEV56 manage requires single target');
                if(['STEAL','TRANSFER','REVERSE'].includes(String(step.operation))) {
                    oneOf(step.onConflict,['skip'],p+'.onConflict');
                    if(step.amount!==undefined||step.layerOrder!==undefined)throw Error('unexpected status arithmetic');
                    if(step.operation==='STEAL'&&step.category!=='buff')throw Error('steal requires buff');
                    if(step.operation==='REVERSE'){
                        const map=object(step.reverseMap,p+'.reverseMap');
                        if(!Object.keys(map).length||Object.entries(map).some(([a,b])=>!effectIds.has(a)||typeof b!=='string'||!effectIds.has(b)))throw Error('invalid reverse mapping');
                    }else if(step.reverseMap!==undefined)throw Error('unexpected reverse map');
                }else{
                    integer(step.amount,p+'.amount',1,999);
                    if(step.operation==='REDUCE_STACKS')oneOf(step.layerOrder,['oldest','newest'],p+'.layerOrder');
                    else if(step.layerOrder!==undefined)throw Error('unexpected layer order');
                    if(step.reverseMap!==undefined||step.onConflict!==undefined)throw Error('unexpected status mapping');
                }
                break;
            case 'effect.cleanse':
                tags(step.tagsAny, p + '.tagsAny');
                integer(step.maxCount, p + '.maxCount', 1);
                break;
            case 'shield.add':
                integer(step.amount, p + '.amount', 1);
                oneOf(step.lifetime, ['current_step', 'effect_duration'], p + '.lifetime');
                if (step.lifetime === 'effect_duration') {
                    const duration = object(step.duration, p + '.duration');
                    oneOf(duration.clock, ['holder_action_end', 'round_end'], p + '.duration.clock');
                    integer(duration.value, p + '.duration.value', 1);
                } else if (step.duration !== undefined) throw Error(p + ': current_step shield cannot have duration');
                break;
            case 'action.interrupt': tags(step.interruptTags, p + '.interruptTags'); break;
            case 'action.manage': {
                const q=object(step.quota,p+'.quota');
                if(Object.keys(q).some(k=>!['group','scope','maxUses'].includes(k))||typeof q.group!=='string'||!/^q:[a-zA-Z0-9_.-]{1,64}$/.test(q.group))throw Error('invalid DEV567 quota group');
                oneOf(q.scope,['ACTION','ROUND','BATTLE'],p+'.quota.scope');integer(q.maxUses,p+'.quota.maxUses',1,99);
                oneOf(step.operation,['REDUCE_COOLDOWN','INCREASE_COOLDOWN','RESET_COOLDOWN','REACTIVATE','EXTRA_MOVE','EXTRA_ATTACK'],p+'.operation');
                const allowed=['id','kind','timing','target','conditions','combatPhase','hitGate','operation','quota'];
                if(['REDUCE_COOLDOWN','INCREASE_COOLDOWN','RESET_COOLDOWN'].includes(String(step.operation))){allowed.push('skillId');str(step.skillId,p+'.skillId');}
                if(['REDUCE_COOLDOWN','INCREASE_COOLDOWN'].includes(String(step.operation))){allowed.push('rounds');integer(step.rounds,p+'.rounds',1,99);}
                if(step.operation==='EXTRA_MOVE'){allowed.push('range');integer(step.range,p+'.range',1,32);if(step.target!=='self')throw Error('extra move self only');}
                if(step.operation==='EXTRA_ATTACK'&&(step.target!=='self'||q.scope==='ACTION'))throw Error('extra attack requires self and ROUND or BATTLE quota');
                if(step.operation==='REACTIVATE'&&q.scope==='ACTION')throw Error('reactivation requires ROUND or BATTLE quota');
                if(step.target==='area'||Object.keys(step).some(k=>!allowed.includes(k)))throw Error('invalid action management field or target');
                break;
            }
            case 'movement.displace': {
                oneOf(step.operation,['PUSH','PULL','SWAP','TELEPORT'],p+'.operation');
                oneOf(step.terrainEntry,['trigger','ignore'],p+'.terrainEntry');
                const allowed=['id','kind','timing','target','targetQuery','targetRef','conditions','combatPhase','hitGate','operation','terrainEntry'];
                if(step.operation==='PUSH'||step.operation==='PULL'){
                    allowed.push('distance','directionPolicy');integer(step.distance,p+'.distance',1,32);
                    oneOf(step.directionPolicy,['axis_only','dominant_axis_x_tie'],p+'.directionPolicy');
                }
                if(Object.keys(step).some(k=>!allowed.includes(k)))throw Error('unknown displacement field');
                if(step.operation==='TELEPORT'?step.target!=='self':step.operation==='SWAP'?step.target!=='selected':!['selected','query'].includes(String(step.target)))throw Error('invalid displacement target');
                break;
            }
            case 'action.reactivate': integer(step.credits, p + '.credits', 1, 8); break;
            case 'terrain.apply':
                if (!terrainIds.has(str(step.terrainId, p + '.terrainId'))) throw Error(p + ': unknown terrain');
                if (step.target !== 'area') throw Error(p + ': terrain.apply requires area target');
                break;
            case 'terrain.clear':
                if (step.target !== 'area') throw Error(p + ': terrain.clear requires area target');
                break;
            case 'attack.redirect': break;
        }
    }
}
function validateModifiers(value: unknown, path: string): void {
    for (const [i, item] of array(value, path).entries()) {
        const p = path + '[' + i + ']';
        const rule = object(item, p);
        str(rule.propertyId, p + '.propertyId');
        oneOf(rule.operation, ['add_flat', 'add_percent_bp', 'override', 'forbid'], p + '.operation');
        integer(rule.value, p + '.value', -Number.MAX_SAFE_INTEGER);
    }
}
function validateRules(value: unknown): void {
    const rules = object(value, 'rules');
    const damage = object(rules.damage, 'rules.damage');
    integer(damage.advantageBp, 'rules.damage.advantageBp', 10000);
    integer(damage.disadvantageBp, 'rules.damage.disadvantageBp', 0, 10000);
    integer(damage.critMultiplierBp, 'rules.damage.critMultiplierBp', 10000);
    integer(damage.resistanceMinBp, 'rules.damage.resistanceMinBp', -10000, 0);
    integer(damage.resistanceMaxBp, 'rules.damage.resistanceMaxBp', 0, 9000);
    oneOf(damage.rounding, ['floor_each_stage', 'floor_final'], 'rules.damage.rounding');
    if (damage.damageSequence !== undefined) oneOf(damage.damageSequence,
        ['legacy_defense_first', 'ravenholdt_element_first', 'ravenholdt_v35_defense_before_skill'], 'rules.damage.damageSequence');
    if (damage.minDamage !== undefined) oneOf(String(damage.minDamage), ['0', '1'], 'rules.damage.minDamage');
    const control = object(rules.control, 'rules.control');
    integer(control.maxResistanceBp, 'rules.control.maxResistanceBp', 0, 7500);
    const reaction = object(rules.reaction, 'rules.reaction');
    integer(reaction.maxEventDepth, 'rules.reaction.maxEventDepth', 1, 256);
    integer(reaction.maxEventsPerRoot, 'rules.reaction.maxEventsPerRoot', 1, 4096);
    integer(reaction.maxReactionsPerRoot, 'rules.reaction.maxReactionsPerRoot', 1, 1024);
}
function validateTriggers(value: unknown, path: string, effectIds: Set<string>): void {
    for (const [i, item] of array(value, path).entries()) {
        const p = path + '[' + i + ']';
        const trigger = object(item, p);
        oneOf(trigger.eventType, [
            'holder.action_end', 'holder.activation_end', 'round.end',
            'unit.damaged', 'effect.applied', 'effect.removed',
        ], p + '.eventType');
        validateConditions(trigger.conditions, p + '.conditions');
        if (trigger.applyElementRelationOnTick !== undefined) bool(trigger.applyElementRelationOnTick, p + '.applyElementRelationOnTick');
        if (trigger.stackScaling !== undefined) oneOf(trigger.stackScaling, ['none', 'linear'], p + '.stackScaling');
        validateSteps(trigger.steps, p + '.steps', effectIds, ['on_release']);
        if ((trigger.steps as Row[]).some(step => step.kind === 'attack.redirect' || step.kind === 'action.reactivate' ||
            step.kind === 'terrain.apply' || step.kind === 'terrain.clear' || step.target === 'area')) {
            throw Error(p + ': attack.redirect is reaction-only');
        }
    }
}
function validateImmunities(value: unknown, path: string): void {
    for (const [i, item] of array(value, path).entries()) {
        const p = path + '[' + i + ']';
        const immunity = object(item, p);
        oneOf(immunity.kind, ['effect.immunity'], p + '.kind');
        oneOf(immunity.onGain, ['block_new', 'cleanse_existing'], p + '.onGain');
        const match = object(immunity.match, p + '.match');
        if (match.effectIds !== undefined) strings(match.effectIds, p + '.match.effectIds');
        if (match.tagsAny !== undefined) tags(match.tagsAny, p + '.match.tagsAny');
        if (match.tagsAll !== undefined) tags(match.tagsAll, p + '.match.tagsAll');
        if (![match.effectIds, match.tagsAny, match.tagsAll].some(v => Array.isArray(v) && v.length > 0)) {
            throw Error(p + ': immunity requires a nonempty selector');
        }
    }
}
function validateEffect(row: Row, path: string, effectIds: Set<string>): void {
    oneOf(row.kind, ['unit_effect'], path + '.kind');
    oneOf(row.category, ['buff', 'debuff', 'neutral'], path + '.category');
    tags(row.tags, path + '.tags');
    const dispel = object(row.dispel, path + '.dispel');
    bool(dispel.dispellable, path + '.dispel.dispellable');
    tags(dispel.tags, path + '.dispel.tags');
    integer(row.cleansePriority, path + '.cleansePriority', -1000000, 1000000);
    const stacking = object(row.stacking, path + '.stacking');
    oneOf(stacking.mode, ['unique_refresh', 'add_stacks', 'independent', 'replace_stronger'], path + '.stacking.mode');
    oneOf(stacking.scope, ['global', 'per_caster', 'per_source'], path + '.stacking.scope');
    integer(stacking.maxStacks, path + '.stacking.maxStacks', 1);
    if (stacking.mode !== 'add_stacks' && stacking.maxStacks !== 1) throw Error(path + ': only add_stacks supports maxStacks > 1');
    oneOf(stacking.refresh, ['reset', 'keep_longer', 'none'], path + '.stacking.refresh');
    const duration = object(row.duration, path + '.duration');
    oneOf(duration.clock, ['holder_action_end', 'holder_activation_end', 'round_end', 'permanent'], path + '.duration.clock');
    oneOf(duration.startPolicy, ['next_eligible'], path + '.duration.startPolicy');
    if (duration.clock === 'permanent') {
        if (duration.value !== null) throw Error(path + ': permanent effect must have null duration');
    } else integer(duration.value, path + '.duration.value', 1);
    validateModifiers(row.modifiers, path + '.modifiers');
    validateTriggers(row.triggers, path + '.triggers', effectIds);
    if (row.weaponAttackPenalty !== undefined) integer(row.weaponAttackPenalty, path + '.weaponAttackPenalty', 1, 999);
    if (row.damageImmunity !== undefined) {
        const immunity = object(row.damageImmunity, path + '.damageImmunity');
        if (immunity.hitCharges !== null) integer(immunity.hitCharges, path + '.damageImmunity.hitCharges', 1, 999);
    }
    if (row.elementOverride !== undefined) {
        const override = object(row.elementOverride, path + '.elementOverride');
        oneOf(override.element, ELEMENT_IDS, path + '.elementOverride.element');
        integer(override.priority, path + '.elementOverride.priority', -1000000, 1000000);
    }
    if (row.control !== undefined) {
        const control = object(row.control, path + '.control');
        oneOf(control.kind, ['stun', 'silence', 'root', 'disarm', 'taunt', 'fear'], path + '.control.kind');
        const resistanceId = str(control.resistancePropertyId, path + '.control.resistancePropertyId');
        if (resistanceId !== 'control.resist.' + control.kind) throw Error(path + ': invalid control resistance property');
        const effectTags = row.tags as string[];
        if (!effectTags.includes('control') || !effectTags.includes('control.' + control.kind)) {
            throw Error(path + ': control effect must declare general and specific control tags');
        }
        for (const [i, item] of array(control.restrictions, path + '.control.restrictions').entries()) {
            const p = path + '.control.restrictions[' + i + ']';
            const restriction = object(item, p);
            oneOf(restriction.kind, ['action.restrict'], p + '.kind');
            validateCapabilities(restriction.deny, p + '.deny');
            str(restriction.reasonCode, p + '.reasonCode');
        }
    }
    if (row.immunities !== undefined) validateImmunities(row.immunities, path + '.immunities');
}
function validateSkill(row: Row, path: string, effectIds: Set<string>, terrainIds: Set<string>): void {
    oneOf(row.kind, ['skill'], path + '.kind');
    tags(row.tags, path + '.tags');
    validateCapabilities(row.requiredCapabilities, path + '.requiredCapabilities');
    const target = object(row.targeting, path + '.targeting');
    oneOf(target.mode, ['self', 'unit', 'tile'], path + '.targeting.mode');
    oneOf(target.team, ['self', 'ally', 'friendly', 'enemy', 'any'], path + '.targeting.team');
    integer(target.minRange, path + '.targeting.minRange', 0);
    integer(target.maxRange, path + '.targeting.maxRange', target.minRange as number);
    if(target.maxRangeSource!==undefined)oneOf(target.maxRangeSource,['moveRange'],path+'.targeting.maxRangeSource');
    oneOf(target.lock, ['lock_unit', 'lock_tile', 'resolve_area'], path + '.targeting.lock');
    if (target.mode === 'tile' && target.lock === 'lock_unit') throw Error(path + ': tile targeting cannot lock a unit');
    if (target.mode === 'self' && (target.lock !== 'lock_unit' || target.team !== 'self' ||
        target.minRange !== 0 || target.maxRange !== 0)) {
        throw Error(path + ': self targeting requires self team, zero range and lock_unit');
    }
    if (row.area !== undefined) {
        const area = object(row.area, path + '.area');
        oneOf(area.shape, ['diamond', 'line', 'cone'], path + '.area.shape');
        if (area.shape === 'diamond') integer(area.radius, path + '.area.radius', 0, 8);
        else integer(area.length, path + '.area.length', 1, 8);
        if (target.mode !== 'tile' || target.lock !== 'resolve_area') {
            throw Error(path + ': area requires tile targeting and resolve_area lock');
        }
    }
    const timeline = object(row.timeline, path + '.timeline');
    oneOf(timeline.mode, ['instant', 'charge', 'channel', 'charge_then_channel'], path + '.timeline.mode');
    if (timeline.mode === 'charge' || timeline.mode === 'charge_then_channel') integer(timeline.chargeOpportunities, path + '.timeline.chargeOpportunities', 2);
    if (timeline.mode === 'channel' || timeline.mode === 'charge_then_channel') integer(timeline.pulses, path + '.timeline.pulses', 1);
    if (timeline.mode === 'channel') bool(timeline.firstPulseOnStart, path + '.timeline.firstPulseOnStart');
    if (timeline.mode === 'charge_then_channel') bool(timeline.firstPulseOnRelease, path + '.timeline.firstPulseOnRelease');
    const interrupt = object(row.interrupt, path + '.interrupt');
    bool(interrupt.allowed, path + '.interrupt.allowed');
    for (const phase of strings(interrupt.allowedPhases, path + '.interrupt.allowedPhases')) {
        oneOf(phase, ['charging', 'channeling', 'resolving'], path + '.interrupt.allowedPhases');
    }
    validateCosts(row.initialCosts, path + '.initialCosts');
    validateCosts(row.upkeepCosts, path + '.upkeepCosts');
    integer(row.cooldownRounds, path + '.cooldownRounds', 0);
    if (row.maxUsesPerBattle !== undefined) integer(row.maxUsesPerBattle, path + '.maxUsesPerBattle', 1, 999);
    if (row.charges !== undefined) {
        const charges = object(row.charges, path + '.charges');
        integer(charges.capacity, path + '.charges.capacity', 1, 99);
        integer(charges.rechargeRounds, path + '.charges.rechargeRounds', 1, 999);
    }
    oneOf(row.cooldownStart, ['on_commit'], path + '.cooldownStart');
    const timings = timeline.mode === 'instant' || timeline.mode === 'charge'
        ? ['on_release'] : timeline.mode === 'channel' ? ['on_channel_pulse'] : ['on_release', 'on_channel_pulse'];
    if (row.passive !== undefined) {
        const passive = object(row.passive, path + '.passive');
        if ((row.steps as unknown[]).length) throw Error(path + ': passive cannot have active steps');
        if(passive.statModifiers!==undefined){validateModifiers(passive.statModifiers,path+'.passive.statModifiers');for(const raw of array(passive.statModifiers,path)){const m=object(raw,path);oneOf(m.propertyId,['stat.maxHp','stat.atk','stat.matk','stat.def','stat.mdef','stat.critBp','stat.moveRange','stat.actionCount','stat.moveCount'],path);oneOf(m.operation,['add_flat','add_percent_bp','override'],path);}}
        if(passive.modifiers!==undefined)for(const raw of array(passive.modifiers,path)){const m=object(raw,path);oneOf(m.parameter,['enemyDisplacement','selfDisplacement','enemyDebuffRounds'],path);integer(m.value,path,0,32);}
        if (passive.onHealCleanse !== undefined) {
            const cleanse = object(passive.onHealCleanse, path + '.passive.onHealCleanse');
            integer(cleanse.maxCount, path + '.passive.onHealCleanse.maxCount', 1, 99);
            tags(cleanse.tagsAny, path + '.passive.onHealCleanse.tagsAny');
        }
        if (passive.onHitApplyEffectId !== undefined &&
            !effectIds.has(str(passive.onHitApplyEffectId, path + '.passive.onHitApplyEffectId')))
            throw Error(path + ': unknown passive hit effect');
        if (passive.upgradeReaction !== undefined) {
            const upgrade = object(passive.upgradeReaction, path + '.passive.upgradeReaction');
            str(upgrade.fromReactionId, path + '.passive.upgradeReaction.fromReactionId');
            str(upgrade.toReactionId, path + '.passive.upgradeReaction.toReactionId');
        }
    } else validateSteps(row.steps, path + '.steps', effectIds, timings, terrainIds);
    for (const step of row.steps as Row[]) {
        if (step.target === 'area' && row.area === undefined) throw Error(path + ': area step requires explicit geometry');
        if ((step.kind === 'terrain.apply' || step.kind === 'terrain.clear') && row.area === undefined)
            throw Error(path + ': terrain step requires area');
    }
    if ((row.steps as Row[]).some(step => step.kind === 'attack.redirect')) {
        throw Error(path + ': attack.redirect is reaction-only');
    }
}
function validateReaction(row: Row, path: string, effectIds: Set<string>): void {
    oneOf(row.kind, ['reaction'], path + '.kind');
    tags(row.tags, path + '.tags');
    const trigger = object(row.trigger, path + '.trigger');
    oneOf(trigger.window, ['before_step', 'after_step'], path + '.trigger.window');
    oneOf(trigger.eventType, ['skill.step.targeted', 'skill.cast.started', 'attack.hit', 'hp.lost', 'shield.absorbed', 'unit.enter.tile', 'combat.primary.completed','combat.preempt','combat.assist.before','combat.assist.during','combat.assist.after'], path + '.trigger.eventType');
    if (trigger.window === 'before_step' && !['skill.step.targeted', 'skill.cast.started'].includes(trigger.eventType as string)) throw Error(path + ': invalid before_step event');
    if (trigger.window === 'after_step' && ['skill.step.targeted', 'skill.cast.started'].includes(trigger.eventType as string)) throw Error(path + ': invalid after_step event');
    oneOf(trigger.ownerRelation, ['self', 'ally', 'enemy'], path + '.trigger.ownerRelation');
    if (trigger.reference !== undefined) oneOf(trigger.reference, ['source', 'target'], path + '.trigger.reference');
    if (trigger.sourceReactionIds !== undefined) strings(trigger.sourceReactionIds, path + '.trigger.sourceReactionIds');
    if (trigger.range !== undefined) {
        const range = object(trigger.range, path + '.trigger.range');
        if (range.reference !== undefined) oneOf(range.reference, ['source', 'target'], path + '.trigger.range.reference');
        const min = integer(range.min, path + '.trigger.range.min', 0);
        const max = integer(range.max, path + '.trigger.range.max', 0);
        if (max < min) throw Error(path + ': invalid reaction range');
    }
    validateConditions(trigger.conditions, path + '.trigger.conditions');
    integer(row.priority, path + '.priority', -1000000, 1000000);
    validateCapabilities(row.requiredCapabilities, path + '.requiredCapabilities');
    const usage = object(row.usage, path + '.usage');
    for (const key of ['maxPerRound', 'maxPerRootAction', 'maxPerTriggerEvent']) {
        if (usage[key] !== undefined) integer(usage[key], path + '.usage.' + key, 1);
    }
    if (usage.cooldownRounds !== undefined) integer(usage.cooldownRounds, path + '.usage.cooldownRounds', 0);
    bool(usage.allowReactionChain, path + '.usage.allowReactionChain');
    validateCosts(row.costs, path + '.costs');
    validateSteps(row.steps, path + '.steps', effectIds, ['on_release']);
    for (const step of row.steps as Row[]) {
        if (step.target === 'area' || step.kind === 'terrain.apply' || step.kind === 'terrain.clear')
            throw Error(path + ': reaction cannot modify area terrain');
        if (step.kind === 'action.reactivate') throw Error(path + ': action.reactivate is active-skill-only');
        if (step.kind === 'attack.redirect' &&
            (trigger.window !== 'before_step' || trigger.eventType !== 'skill.step.targeted' || step.target !== 'self')) {
            throw Error(path + ': attack.redirect requires before_step targeted event and self target');
        }
        if (step.kind === 'damage' && trigger.window === 'before_step') {
            throw Error(path + ': pre-step reactions cannot deal damage');
        }
        if (step.kind === 'shield.add' && step.lifetime === 'current_step' &&
            (trigger.window !== 'before_step' || trigger.eventType !== 'skill.step.targeted')) {
            throw Error(path + ': current_step shield requires targeted before_step window');
        }
    }
}

export function parseBattleContentPackV11(raw: unknown): BattleContentPackV11 {
    const input=object(raw,'pack');
    if(input.professionSkillGrants!==undefined){
        if(!['ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(String((input.ravenholdtProfile as Row|undefined)?.id)))throw Error('professionSkillGrants requires DEV83P');
        const grants=object(input.professionSkillGrants,'professionSkillGrants');
        const allowed=['warrior','ranger','mage','priest'];
        const all=new Set<string>();
        for(const [profession,value] of Object.entries(grants)){
            oneOf(profession,allowed,'professionSkillGrants profession');
            const ids=strings(value,'professionSkillGrants skill IDs');if(new Set(ids).size!==ids.length)throw Error('duplicate profession skill');for(const id of ids)all.add(id);
        }
        const work=clone(input);const known=new Set(array(work.skills,'skills').map(s=>str(object(s,'skill').id,'skill id')));
        for(const id of all)if(!known.has(id))throw Error('unknown profession skill '+id);
        for(const item of array(work.units,'units')){
            const unit=object(item,'unit');const ids=Object.prototype.hasOwnProperty.call(grants,String(unit.professionId))?grants[String(unit.professionId)] as string[]:undefined;
            if(!ids?.length)continue;
            if(unit.equippedSkillIds===undefined)throw Error('profession grants require explicit unit loadout '+String(unit.id));
            if(ids.includes(String(unit.basicAttackSkillId)))throw Error('basic attack is not a profession slot skill');
            unit.skillIds=[...new Set([...strings(unit.skillIds,'unit.skillIds'),...ids])];
        }
        raw=work;
    }
    const pack = object(raw, 'pack');
    if (pack.schemaVersion !== 11 || pack.ruleset !== 'unified-effects-v2') {
        throw Error('unsupported v11 content ruleset; v10 content must use its own parser');
    }
    str(pack.projectId, 'projectId');
    str(pack.contentVersion, 'contentVersion');
    validateRules(pack.rules);
    if (pack.ravenholdtProfile !== undefined) {
        const profile = object(pack.ravenholdtProfile, 'ravenholdtProfile');
        oneOf(profile.id, ['ravenholdt-m1-provisional', 'ravenholdt-v35-dev1', 'ravenholdt-v35-dev2', 'ravenholdt-v35-dev3', 'ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'], 'ravenholdtProfile.id');
        oneOf(profile.approval, ['development_only'], 'ravenholdtProfile.approval');
        oneOf(profile.turnMode, ['alternating'], 'ravenholdtProfile.turnMode');
        oneOf(profile.firstPickerPolicy, ['scenario_config'], 'ravenholdtProfile.firstPickerPolicy');
        oneOf(profile.strengthEffectiveDamage, ['hp_loss_only'], 'ravenholdtProfile.strengthEffectiveDamage');
        const damage = object(object(pack.rules, 'rules').damage, 'rules.damage');
        if (damage.damageSequence !== ((['ravenholdt-v35-dev1','ravenholdt-v35-dev2','ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(String(profile.id)))?'ravenholdt_v35_defense_before_skill':'ravenholdt_element_first') ||
            damage.rounding !== 'floor_final' || damage.minDamage !== 1) {
            throw Error('Ravenholdt profile requires element-first, floor-final and minimum-1 damage');
        }
    }
    const dev3=['ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(String((pack.ravenholdtProfile as Row|undefined)?.id??''));
    const rh35=['ravenholdt-v35-dev1','ravenholdt-v35-dev2','ravenholdt-v35-dev3','ravenholdt-v35-dev4','ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(String((pack.ravenholdtProfile as Row|undefined)?.id));
    const dmgRules=object(object(pack.rules,'rules').damage,'damage');
    if ((dmgRules.damageSequence==='ravenholdt_v35_defense_before_skill')!==rh35) throw Error('RH35 explicit profile required');
    if(rh35 && (dmgRules.advantageBp!==13000||dmgRules.disadvantageBp!==7000))throw Error('RH35 element coefficients must be 13000/7000');
    if (pack.tagGroups !== undefined) {
        const groupIds = new Set(['profession', 'gender', 'element']);
        for (const [i, raw] of array(pack.tagGroups, 'tagGroups').entries()) {
            const group = object(raw, 'tagGroups[' + i + ']');
            const id = str(group.id, 'tagGroups[' + i + '].id');
            if (groupIds.has(id)) throw Error('duplicate registered tag group: ' + id);
            groupIds.add(id);
            str(group.name, 'tagGroups[' + i + '].name');
            oneOf(group.source, ['professionId','genderId','baseElement','tags'], 'tagGroups.source');
            const valueIds = new Set<string>();
            for (const [j, value] of array(group.values, 'tagGroups.values').entries()) {
                const row = object(value, 'tagGroups.values[' + j + ']');
                const valueId = str(row.id, 'tagGroups.values.id');
                if (valueIds.has(valueId)) throw Error('duplicate tag value: ' + valueId);
                valueIds.add(valueId); str(row.name, 'tagGroups.values.name');
                if (row.order !== undefined) integer(row.order, 'tagGroups.values.order', -1000000, 1000000);
            }
            if (!valueIds.size) throw Error('empty tag group: ' + id);
        }
    }
    const allIds = new Set<string>();
    const units = ids(pack.units, 'units', allIds);
    const skills = ids(pack.skills, 'skills', allIds);
    const effects = ids(pack.effects, 'effects', allIds);
    const terrains = ids(pack.terrains ?? [], 'terrains', allIds);
    const reactions = ids(pack.reactions, 'reactions', allIds);
    const sources = ids(pack.sourceEffects, 'sourceEffects', allIds);
    const equipment = ids(pack.equipment, 'equipment', allIds);
    const scenarios = ids(pack.scenarios, 'scenarios', allIds);
    const skillIds = new Set(skills.map(s => s.id as string));
    const effectIds = new Set(effects.map(s => s.id as string));
    const terrainIds = new Set(terrains.map(s => s.id as string));
    const reactionIds = new Set(reactions.map(s => s.id as string));
    const sourceIds = new Set(sources.map(s => s.id as string));
    const equipmentIds = new Set(equipment.map(s => s.id as string));
    const unitById = new Map(units.map(u => [u.id as string, u]));

    effects.forEach((effect, i) => {
        validateEffect(effect, 'effects[' + i + ']', effectIds);
        if (effect.grantReactionIds !== undefined) {
            for (const id of strings(effect.grantReactionIds, 'effects[' + i + '].grantReactionIds')) {
                if (!reactionIds.has(id)) throw Error('effects[' + i + ']: unknown reaction grant ' + id);
            }
        }
    });
    terrains.forEach((terrain, i) => {
        const path = 'terrains[' + i + ']';
        str(terrain.name, path + '.name'); str(terrain.description, path + '.description');
        integer(terrain.durationRounds, path + '.durationRounds', 1, 99);
        integer(terrain.moveRangePenalty, path + '.moveRangePenalty', 0, 32);
        oneOf(terrain.reapply, ['refresh', 'keep_longer', 'replace'], path + '.reapply');
        oneOf(terrain.affects, ['enemy', 'ally', 'all'], path + '.affects');
        if (terrain.onEnterDamage !== undefined) {
            const damage = object(terrain.onEnterDamage, path + '.onEnterDamage');
            oneOf(damage.channel, DAMAGE_CHANNELS, path + '.onEnterDamage.channel');
            integer(damage.flat, path + '.onEnterDamage.flat', 1, 99999);
        }
        for (const field of ['onActionEndEffectId','onActivationEndEffectId','onActionEndDamage','onActivationEndDamage'])
            if(!rh35&&terrain[field]!==undefined)throw Error('RH35 terrain windows require new profile');
        for (const field of ['onActionEndDamage','onActivationEndDamage']) if(terrain[field]!==undefined){
            const damage=object(terrain[field],path+'.'+field);oneOf(damage.channel,DAMAGE_CHANNELS,path+'.'+field+'.channel');
            integer(damage.flat,path+'.'+field+'.flat',1,99999);
        }
        for (const field of ['onEnterEffectId', 'onRoundEndEffectId','onActionEndEffectId','onActivationEndEffectId']) if (terrain[field] !== undefined &&
            !effectIds.has(str(terrain[field], path + '.' + field))) throw Error(path + ': unknown terrain unit effect');
    });
    skills.forEach((skill, i) => validateSkill(skill, 'skills[' + i + ']', effectIds, terrainIds));
    reactions.forEach((reaction, i) => validateReaction(reaction, 'reactions[' + i + ']', effectIds));
    for (const [i, unit] of units.entries()) {
        const p = 'units[' + i + ']';
        if (unit.baseElement !== null) oneOf(unit.baseElement, ELEMENT_IDS, p + '.baseElement');
        const stats = object(unit.stats, p + '.stats');
        for (const key of ['maxHp', 'atk', 'def', 'matk', 'mdef', 'moveRange', 'actionCount', 'moveCount']) {
            integer(stats[key], p + '.stats.' + key, key === 'maxHp' ? 1 : 0);
        }
        integer(stats.critBp, p + '.stats.critBp', 0, 10000);
        const resistances = object(stats.resistances, p + '.stats.resistances');
        for (const channel of DAMAGE_CHANNELS) integer(resistances[channel], p + '.stats.resistances.' + channel, -10000, 10000);
        if (Object.keys(resistances).length !== DAMAGE_CHANNELS.length) throw Error(p + ': requires exactly six resistances');
        const resources = object(unit.resources, p + '.resources');
        for (const [key, value] of Object.entries(resources)) integer(value, p + '.resources.' + key, 0);
        const ownedSkills = strings(unit.skillIds, p + '.skillIds');
        for (const id of ownedSkills) if (!skillIds.has(id)) throw Error(p + ': unknown skill ' + id);
        if (unit.weaponAttackBonus !== undefined) integer(unit.weaponAttackBonus, p + '.weaponAttackBonus', 0, stats.atk as number);
        if (unit.equippedSkillIds !== undefined) {
            if (pack.ravenholdtProfile === undefined) throw Error(p + ': explicit loadout requires Ravenholdt profile');
            const equipped = strings(unit.equippedSkillIds, p + '.equippedSkillIds');
            const capacity = integer(unit.skillSlotCapacity, p + '.skillSlotCapacity', 2, 3);
            if (capacity !== 2 && capacity !== 3) throw Error(p + ': slots must equal 2 or 3');
            if (equipped.length > capacity) throw Error(p + ': too many equipped skills');
            if (equipped.some(id => !ownedSkills.includes(id))) throw Error(p + ': equipped skill not unlocked');
            if (equipped.includes(unit.basicAttackSkillId as string)) throw Error(p + ': basic attack must not consume slot');
        }
        if (pack.ravenholdtProfile !== undefined && unit.strength === undefined && resources.strength !== undefined)
            throw Error(p + ': unconfigured strength resource is not allowed');
        if (unit.strength !== undefined) {
            const strength = object(unit.strength, p + '.strength');
            oneOf(strength.resourceId, ['strength'], p + '.strength.resourceId');
            integer(strength.capacity, p + '.strength.capacity', 3, 3);
            str(strength.enabledBySkillId, p + '.strength.enabledBySkillId');
            if (pack.ravenholdtProfile === undefined) throw Error(p + ': strength requires Ravenholdt profile');
            if (!skillIds.has(str(strength.enabledBySkillId, p + '.strength.enabledBySkillId')))
                throw Error(p + ': strength spender skill must exist in the content pack');
            if ((unit.equippedSkillIds === undefined ? ownedSkills : (unit.equippedSkillIds as string[]))
                .includes(str(strength.enabledBySkillId, p + '.strength.enabledBySkillId'))) {
                if (Number(resources.strength ?? 0) > 3) throw Error(p + ': initial strength exceeds cap');
            } else if (resources.strength !== undefined)
                throw Error(p + ': cannot preallocate strength when strength spender is not equipped');
        }
        if (unit.basicAttackSkillId !== undefined && !ownedSkills.includes(str(unit.basicAttackSkillId, p + '.basicAttackSkillId')))
            throw Error(p + ': basic attack must be owned');
        for (const id of strings(unit.reactionIds, p + '.reactionIds')) if (!reactionIds.has(id)) throw Error(p + ': unknown reaction ' + id);
        if (unit.professionId !== undefined) str(unit.professionId, p + '.professionId');
        if (unit.genderId !== undefined) str(unit.genderId, p + '.genderId');
        if (unit.tags !== undefined) tags(unit.tags, p + '.tags');
        if (unit.remainOnDefeat !== undefined) bool(unit.remainOnDefeat, p + '.remainOnDefeat');
        if (unit.terminalEffects !== undefined) {
            const terminalIds = new Set<string>();
            for (const [j, raw] of array(unit.terminalEffects, p + '.terminalEffects').entries()) {
                const t = object(raw, p + '.terminalEffects[' + j + ']');
                const id = str(t.id, p + '.terminalEffects[' + j + '].id');
                if (terminalIds.has(id)) throw Error(p + ': duplicate terminal effect ' + id);
                terminalIds.add(id);
                oneOf(t.trigger, ['on_death', 'on_kill'], p + '.terminalEffects.trigger');
                oneOf(t.kind, ['damage', 'heal'], p + '.terminalEffects.kind');
                if ((t.trigger === 'on_death' && t.kind !== 'damage') ||
                    (t.trigger === 'on_kill' && t.kind !== 'heal'))
                    throw Error(p + ': death effects damage the killer; kill effects heal the killer');
                integer(t.amount, p + '.terminalEffects.amount', 1, 99999);
            }
        }
    }
    for (const [i, source] of sources.entries()) {
        const p = 'sourceEffects[' + i + ']';
        oneOf(source.kind, ['source_effect'], p + '.kind');
        oneOf(source.scope, ['holder', 'team', 'area', 'battlefield'], p + '.scope');
        validateModifiers(source.modifiers, p + '.modifiers');
        validateTriggers(source.triggers, p + '.triggers', effectIds);
        if (source.elementOverride !== undefined) {
            const override = object(source.elementOverride, p + '.elementOverride');
            oneOf(override.element, ELEMENT_IDS, p + '.elementOverride.element');
            integer(override.priority, p + '.elementOverride.priority', -1000000, 1000000);
        }
        if (source.immunities !== undefined) validateImmunities(source.immunities, p + '.immunities');
        for (const id of strings(source.grantReactionIds, p + '.grantReactionIds')) if (!reactionIds.has(id)) throw Error(p + ': unknown reaction grant ' + id);
    }
    for (const [i, item] of equipment.entries()) {
        if (!sourceIds.has(str(item.sourceEffectId, 'equipment[' + i + '].sourceEffectId'))) throw Error('equipment[' + i + ']: unknown source effect');
    }
    for (const [i, scenario] of scenarios.entries()) {
        const p = 'scenarios[' + i + ']';
        integer(scenario.seed, p + '.seed', 0, 4294967295);
        const width = integer(scenario.width, p + '.width', 1);
        const height = integer(scenario.height, p + '.height', 1);
        const position = (value: unknown, label: string): void => {
            const tile = object(value, label);
            integer(tile.x, label + '.x', 0, width - 1);
            integer(tile.y, label + '.y', 0, height - 1);
        };
        array(scenario.blocked, p + '.blocked').forEach((v, n) => position(v, p + '.blocked[' + n + ']'));
        if (scenario.terrainEffects !== undefined) {
            const terrainPositions = new Set<string>();
            for (const [n, raw] of array(scenario.terrainEffects, p + '.terrainEffects').entries()) {
                const path = p + '.terrainEffects[' + n + ']';
                const terrain = object(raw, path);
                if (!terrainIds.has(str(terrain.terrainId, path + '.terrainId'))) throw Error(path + ': unknown terrain');
                position(terrain.position, path + '.position');
                const pos = terrain.position as { x: number; y: number }, key = pos.x + ',' + pos.y;
                if (terrainPositions.has(key) || (scenario.blocked as { x: number; y: number }[])
                    .some(t => t.x === pos.x && t.y === pos.y)) throw Error(path + ': duplicate/blocked terrain tile');
                terrainPositions.add(key);
                if (terrain.sourceTeamId !== undefined) str(terrain.sourceTeamId, path + '.sourceTeamId');
                if (terrain.sourceUnitId !== undefined) {
                    const caster = array(scenario.units, p + '.units').map(u => u as Row)
                        .find(u => u.instanceId === str(terrain.sourceUnitId, path + '.sourceUnitId'));
                    if (!caster || (terrain.sourceTeamId !== undefined && terrain.sourceTeamId !== caster.teamId))
                        throw Error(path + ': terrain source unit/team mismatch');
                }
                const terrainDef = terrains.find(t => t.id === terrain.terrainId)!;
                if (!terrain.sourceUnitId && ['onEnterEffectId', 'onRoundEndEffectId','onActionEndEffectId','onActivationEndEffectId'].some(field => {
                    const effect = effects.find(e => e.id === terrainDef[field]);
                    return effect && (effect.stacking as Row).scope === 'per_caster';
                })) throw Error(path + ': initial terrain per_caster effect requires sourceUnitId');
            }
        }
        const instanceIds = new Set<string>();
        for (const [n, item] of array(scenario.units, p + '.units').entries()) {
            const label = p + '.units[' + n + ']';
            const ref = object(item, label);
            const instanceId = str(ref.instanceId, label + '.instanceId');
            if (instanceIds.has(instanceId)) throw Error(label + ': duplicate instance id');
            instanceIds.add(instanceId);
            const templateId = str(ref.templateId, label + '.templateId');
            const unit = unitById.get(templateId);
            if (!unit) throw Error(label + ': unknown unit template');
            str(ref.teamId, label + '.teamId');
            position(ref.position, label + '.position');
            if (ref.hp !== undefined) integer(ref.hp, label + '.hp', 1, (unit.stats as Row).maxHp as number);
            if (ref.equippedSkillIds !== undefined) {
                if (!pack.ravenholdtProfile) throw Error(label + ': custom skills require RH profile');
                const equipped = strings(ref.equippedSkillIds, label + '.equippedSkillIds');
                const owned = unit.skillIds as string[];
                const slotLimit = unit.skillSlotCapacity as number;
                if (slotLimit !== 2 && slotLimit !== 3) throw Error(label + ': custom skills require a slot capacity');
                if (equipped.length > slotLimit || equipped.some(id => !owned.includes(id)) ||
                    equipped.includes(unit.basicAttackSkillId as string))
                    throw Error(label + ': invalid battle skill loadout');
                if ((unit.resources as Row).strength !== undefined &&
                    !(unit.strength && equipped.includes((unit.strength as Row).enabledBySkillId as string)))
                    throw Error(label + ': cannot assign initial strength to un-equipped spender');
            }
            if (ref.remainOnDefeat !== undefined) bool(ref.remainOnDefeat, label + '.remainOnDefeat');
        }
        if (scenario.turnMode !== undefined) oneOf(scenario.turnMode, ['faction','alternating'], p + '.turnMode');
        if (pack.ravenholdtProfile !== undefined || scenario.firstPicker !== undefined || scenario.turnMode !== undefined) {
            const rule = object(scenario.firstPicker, p + '.firstPicker');
            const teams = new Set(array(scenario.units, p + '.units').map(u =>
                str(object(u, p + '.units[]').teamId, p + '.units[].teamId')));
            if (teams.size !== 2) throw Error(p + ': Ravenholdt first picker requires exactly two fielded teams');
            const checkTeam = (value: unknown, path: string): void => {
                if (!teams.has(str(value, path))) throw Error(path + ': team not present in scenario');
            };
            checkTeam(rule.defaultTeamId, p + '.firstPicker.defaultTeamId');
            if (rule.alternateByRound !== undefined) bool(rule.alternateByRound, p + '.firstPicker.alternateByRound');
            if (rule.roundOverrides !== undefined) {
                for (const [key, value] of Object.entries(object(rule.roundOverrides, p + '.firstPicker.roundOverrides'))) {
                    if (!/^[1-9][0-9]*$/.test(key) || !Number.isSafeInteger(Number(key)))
                        throw Error(p + '.firstPicker.roundOverrides: invalid 1-based round ' + key);
                    checkTeam(value, p + '.firstPicker.roundOverrides.' + key);
                }
            }
        }
        if (scenario.interactables !== undefined) {
            const objectIds = new Set<string>();
            const positions = new Set<string>();
            for (const [i, item] of array(scenario.interactables, p + '.interactables').entries()) {
                const label = p + '.interactables[' + i + ']';
                const row = object(item, label);
                const id = str(row.id, label + '.id');
                if (objectIds.has(id)) throw Error(label + ': duplicate interactable id');
                objectIds.add(id);
                str(row.name, label + '.name'); position(row.position, label + '.position');
                if (row.attachedUnitId !== undefined && !instanceIds.has(str(row.attachedUnitId, label + '.attachedUnitId')))
                    throw Error(label + ': unknown attached unit');
                const pos = row.position as { x: number; y: number };
                const key = pos.x + ',' + pos.y;
                if (positions.has(key) || array(scenario.blocked, p + '.blocked').some(v => {
                    const t = v as { x: number; y: number }; return t.x === pos.x && t.y === pos.y;
                }) || array(scenario.units, p + '.units').some(v => {
                    const unit = v as Row, t = unit.position as { x: number; y: number };
                    return t.x === pos.x && t.y === pos.y && row.attachedUnitId !== unit.instanceId;
                })) throw Error(label + ': occupied interactable tile');
                positions.add(key);
                const actionIds = new Set<string>();
                for (const [j, a] of array(row.actions, label + '.actions').entries()) {
                    const at = label + '.actions[' + j + ']'; const act = object(a, at);
                    const actionId = str(act.id, at + '.id');
                    if (actionIds.has(actionId)) throw Error(at + ': duplicate interaction action');
                    actionIds.add(actionId);
                    str(act.name, at + '.name'); str(act.description, at + '.description');
                    integer(act.range, at + '.range', 1, 32); bool(act.once, at + '.once');
                }
                if (!actionIds.size) throw Error(label + ': interactable requires actions');
            }
        }
        if (scenario.deployment !== undefined) {
            const deploy = object(scenario.deployment, p + '.deployment');
            const team = str(deploy.teamId, p + '.deployment.teamId');
            const maxUnits = integer(deploy.maxUnits, p + '.deployment.maxUnits', 1, 32);
            integer(deploy.skillSlots, p + '.deployment.skillSlots', 1, 8);
            const blocked = new Set([...array(scenario.blocked, p + '.blocked'),
                ...((scenario.interactables as unknown[] | undefined) || [])
                    .filter(v => !(v as Row).attachedUnitId).map(v => (v as Row).position)].map(v => {
                const t = v as { x: number; y: number }; return t.x + ',' + t.y;
            }));
            const tiles = array(deploy.allowedTiles, p + '.deployment.allowedTiles');
            const tileKeys = new Set<string>();
            for (const [i, tile] of tiles.entries()) {
                const label = p + '.deployment.allowedTiles[' + i + ']';
                position(tile, label);
                const t = tile as { x: number; y: number };
                const key = t.x + ',' + t.y;
                if (blocked.has(key) || tileKeys.has(key)) throw Error(label + ': blocked or duplicate tile');
                tileKeys.add(key);
            }
            if (!tiles.length || maxUnits > tiles.length) throw Error(p + ': invalid deployment capacity');
            const fixed=(scenario.storyRules as {fixedUnitIds?:string[]}|undefined)?.fixedUnitIds||[];
            const friendly = array(scenario.units, p + '.units').filter(v => (v as Row).teamId === team && !fixed.includes((v as Row).instanceId as string));
            if (friendly.length > maxUnits || friendly.some(v => {
                const pos = (v as Row).position as { x: number; y: number };
                return !tileKeys.has(pos.x + ',' + pos.y);
            })) throw Error(p + ': initial units outside deployment capacity/tiles');
            for (const [i, item] of array(deploy.reserve, p + '.deployment.reserve').entries()) {
                const label = p + '.deployment.reserve[' + i + ']';
                const row = object(item, label);
                const instanceId = str(row.instanceId, label + '.instanceId');
                if (instanceIds.has(instanceId)) throw Error(label + ': duplicate instance id');
                instanceIds.add(instanceId);
                if (!unitById.has(str(row.templateId, label + '.templateId'))) throw Error(label + ': unknown template');
            }
        }
        validateStoryRules(scenario as unknown as import('./Contracts').ScenarioDefinitionV11, new Map([...unitById].map(([id,u])=>[id,u.skillIds as string[]])));
        for (const [n, item] of array(scenario.equipment, p + '.equipment').entries()) {
            const label = p + '.equipment[' + n + ']';
            const ref = object(item, label);
            if (!instanceIds.has(str(ref.unitId, label + '.unitId'))) throw Error(label + ': unknown owner');
            if (!equipmentIds.has(str(ref.equipmentId, label + '.equipmentId'))) throw Error(label + ': unknown equipment');
        }
    }
    // Dev1 is deliberately narrow: no implicit migration of legacy damage or ordinary counter definitions.
    const snapshotNodes=new Set<unknown>();
    for(const effect of effects) {
        if(effect.dotSnapshotPolicy!==undefined)throw Error('use explicit DEV3 dotSnapshot');
        if(effect.dotSnapshot===undefined)continue;
        if(!dev3||effect.category!=='debuff'||!(effect.tags as string[]).includes('dot'))throw Error('snapshot DOT requires DEV3 debuff dot');
        const cfg=object(effect.dotSnapshot,'DOT snapshot');
        oneOf(cfg.policy,['KEEP_FIRST','REPLACE_LATEST','PER_LAYER'],'DOT snapshot policy');
        const dynamic=cfg.dynamic===undefined?undefined:object(cfg.dynamic,'DOT dynamic');
        if(Object.keys(cfg).some(k=>!['policy','coefficientBp','atCap','dynamic'].includes(k)))throw Error('unknown DOT snapshot field');
        if(dynamic){
            if(!['ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(String((pack.ravenholdtProfile as Row|undefined)?.id??'')))throw Error('dynamic DOT requires DEV56');
            if(Object.keys(dynamic).some(k=>!['holderMaxHpBp','movePenaltyBp','tickMode','layerDuration'].includes(k)))throw Error('unknown dynamic DOT field');
            integer(dynamic.holderMaxHpBp,'DOT holder HP coefficient',0,1000000);
            integer(dynamic.movePenaltyBp,'DOT movement penalty',0,1000000);
            oneOf(dynamic.tickMode,['aggregate','per_layer'],'DOT tick mode');
            if(dynamic.layerDuration!==undefined)oneOf(dynamic.layerDuration,['independent'],'DOT layer duration');
        }
        integer(cfg.coefficientBp,'DOT snapshot coefficient',dynamic?0:1,1000000);
        oneOf(cfg.atCap,['keep_existing','replace_oldest'],'DOT cap policy');
        if(cfg.policy!=='PER_LAYER'&&cfg.atCap==='replace_oldest')throw Error('replace_oldest only for per-layer DOT');
        const stack=object(effect.stacking,'DOT stacking');
        if(stack.scope!=='global'||!['unique_refresh','add_stacks','independent'].includes(String(stack.mode)))throw Error('DEV3 DOT stacking');
        const triggers=effect.triggers as Row[];
        if(dynamic?.layerDuration==='independent'){
            const duration=object(effect.duration,'DOT duration');
            const event=duration.clock==='holder_action_end'?'holder.action_end':duration.clock==='holder_activation_end'?'holder.activation_end':duration.clock==='round_end'?'round.end':null;
            if(cfg.policy!=='PER_LAYER'||stack.mode!=='add_stacks'||stack.refresh!=='none'||!event||triggers[0]?.eventType!==event)throw Error('independent DOT layer timers require PER_LAYER add_stacks refresh none matching clock');
        }
        if(dynamic&&(Number(stack.maxStacks)>99||Number(dynamic.movePenaltyBp)>0&&triggers[0]?.eventType!=='holder.action_end'))throw Error('DEV56 dynamic DOT requires <=99 stacks; movement formula requires action end');
        if(triggers.length!==1||!['holder.action_end','holder.activation_end','round.end'].includes(String(triggers[0].eventType))||triggers[0].applyElementRelationOnTick===true||triggers[0].stackScaling!=='linear')throw Error('DEV3 snapshot DOT needs one linear clock trigger');
        const steps=triggers[0].steps as Row[];
        if(steps.length!==1||steps[0].kind!=='damage'||steps[0].target!=='self')throw Error('DEV3 snapshot DOT needs one damage step');
        const dmg=object(steps[0].damage,'DOT damage'), scaling=object(dmg.scaling,'DOT scaling');
        if(dmg.damageClass!=='dot'||dmg.attackKind!=='fixed'||scaling.flat!==0||scaling.stat!==null||scaling.coefficientBp!==0)throw Error('DEV3 DOT uses fixed zero template');
        snapshotNodes.add(effect);
    }
    for (const effect of effects) if(effect.countedProtection!==undefined) {
        if(!rh35)throw Error('counted protection requires RH35');
        const c=object(effect.countedProtection,'countedProtection');
        oneOf(c.kind,['evasion','hit_shield'],'protection kind'); integer(c.charges,'protection charges',1,999);
        oneOf(c.mergePolicy,['independent'],'dev1 explicit protection merge policy');
        const classes=array(c.eligibleDamageClasses,'eligibleDamageClasses');
        if(!classes.length||new Set(classes).size!==classes.length)throw Error('invalid protection categories');
        for(const k of classes)oneOf(k,['attack','direct','dot','terrain'],'protection category');
        if(c.kind==='evasion'&&(classes.length!==1||classes[0]!=='attack'))throw Error('evasion applies only to attacks');
        const stack=object(effect.stacking,'protection stacking');
        if(stack.mode!=='independent'||stack.maxStacks!==1||effect.damageImmunity!==undefined)throw Error('dev1 protection must be an independent instance');
    }
    for(const reaction of reactions) {
        const t=object(reaction.trigger,'reaction trigger');
        const caps=reaction.requiredCapabilities as string[];
        const ordinary=caps.includes('reaction.counterattack');
        const assist=caps.includes('reaction.assist');
        const pre=t.eventType==='combat.preempt', assistStage=String(t.eventType).startsWith('combat.assist.');
        if((pre||assistStage)&&!dev3)throw Error('DEV3 reaction event in older pack');
        if(t.eventType==='combat.primary.completed'&&!rh35)throw Error('RH35 counter event in old pack');
        if(rh35 && (ordinary!==(t.eventType==='combat.primary.completed'||pre)))throw Error('RH35 ordinary counter requires combat event');
        if(dev3 && assist!==assistStage)throw Error('DEV3 assist needs dedicated combat window');
        if(dev3 && assistStage) {
            const u=object(reaction.usage,'assist usage');
            if(t.window!=='after_step'||t.reference!=='source'||t.ownerRelation!=='ally'||t.range===undefined||t.sourceReactionIds!==undefined||u.allowReactionChain!==false||u.maxPerRootAction!==1||u.maxPerTriggerEvent!==1)throw Error('DEV3 explicit allied assist range and limits required');
            const steps=reaction.steps as Row[];
            if(t.eventType==='combat.assist.after') {
                if(steps.some(s=>s.kind!=='damage'||s.target!=='selected'||object(s.damage,'assist damage').damageClass!=='attack'))throw Error('DEV3 post-assist attacks only');
            } else if(steps.some(s=>!['effect.apply','effect.cleanse','heal','shield.add'].includes(String(s.kind))||s.target!=='selected'||s.lifetime==='current_step'))throw Error('DEV3 pre/during assist supports active attacker only');
        }
        if(dev3 && (reaction.steps as Row[]).some(s=>s.kind==='attack.redirect')) {
            const range=object(t.range,'DEV3 guard range');
            if(t.ownerRelation!=='ally'||t.reference==='source'||range.reference==='source')throw Error('DEV3 guard targets allied units in diamond range');
        }
        if(rh35 && ordinary) {
            const u=object(reaction.usage,'counter usage');
            if(t.window!=='after_step'||t.ownerRelation!=='self'||t.reference==='source'||t.sourceReactionIds!==undefined||
                u.maxPerRound!==1||u.allowReactionChain!==false||(!dev3&&(t.conditions as unknown[]).length)||(dev3&&(t.conditions as Row[]).some(c=>c.kind==='damage.hp_lost'))||
                (reaction.steps as Row[]).some(s=>s.kind!=='damage'||s.target!=='selected'||(s.conditions as unknown[]|undefined)?.length||object(s.damage,'counter damage').damageClass!=='attack'))
                throw Error('RH35 dev1 ordinary counter must use simple self defender window');
        }
    }
    const dev2=(pack.ravenholdtProfile as Row|undefined)?.id==='ravenholdt-v35-dev2';
    const dev56=['ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(String((pack.ravenholdtProfile as Row|undefined)?.id??''));
    const dev4=dev56||(pack.ravenholdtProfile as Row|undefined)?.id==='ravenholdt-v35-dev4';
    for(const entry of [...skills,...effects,...sources,...reactions,...terrains]) {
        if(entry.reactionPolicies===undefined)continue;
        if(!dev4||![...skills,...effects,...sources].includes(entry))throw Error('reactionPolicies require DEV4 skill/effect/source');
        const policies=array(entry.reactionPolicies,'reactionPolicies');
        if(!policies.length||policies.length>32)throw Error('reactionPolicies must contain 1..32 entries');
        if(skills.includes(entry)&&(entry.passive!==undefined||entry.combatRelation!=='DUEL'))throw Error('skill reactionPolicies require active DUEL');
        const seen=new Set<string>();
        for(const raw of policies){
            const policy=object(raw,'reactionPolicy');
            if(Object.keys(policy).some(k=>!['kind','scope','decision'].includes(k)))throw Error('unknown reactionPolicy field');
            oneOf(policy.kind,['COUNTER','PREEMPT','GUARD','ASSIST'],'reactionPolicy.kind');
            oneOf(policy.scope,['SELF','ENEMY','ALLY'],'reactionPolicy.scope');
            oneOf(policy.decision,['ALLOW','DENY','IGNORE_DENY','CANCEL_IGNORE'],'reactionPolicy.decision');
            const key=[policy.kind,policy.scope,policy.decision].join(':');
            if(seen.has(key))throw Error('duplicate reaction policy');seen.add(key);
        }
    }
    const managedSteps=new Set<unknown>();
    for(const effect of effects)if(effect.statusManipulation!==undefined){
        if(!dev56)throw Error('status manipulation requires DEV56');
        const m=object(effect.statusManipulation,'statusManipulation'), stack=object(effect.stacking,'stacking'), duration=object(effect.duration,'duration');
        if(Object.keys(m).some(k=>!['operations','maxDuration'].includes(k)))throw Error('unknown status manipulation field');
        const ops=array(m.operations,'status operations');
        if(!ops.length||new Set(ops).size!==ops.length)throw Error('invalid status operations');
        for(const op of ops)oneOf(op,['REVERSE','STEAL','TRANSFER','REDUCE_STACKS','EXTEND_DURATION','REDUCE_DURATION'],'status operation');
        integer(m.maxDuration,'status max duration',1,999);
        if(object(effect.dispel,'dispel').dispellable!==true||duration.clock==='permanent'||Number(duration.value)>Number(m.maxDuration)||stack.scope!=='global'||stack.mode==='replace_stronger'||effect.control!==undefined||effect.elementOverride!==undefined||effect.damageImmunity!==undefined||effect.countedProtection!==undefined||effect.grantReactionIds!==undefined||effect.reactionPolicies!==undefined||effect.weaponAttackPenalty!==undefined||Array.isArray(effect.immunities)&&effect.immunities.length)throw Error('DEV56 managed effect must be simple finite global dispellable');
        if(ops.includes('REVERSE')&&(effect.category==='neutral'||effect.dotSnapshot!==undefined||(effect.triggers as Row[]).length))throw Error('DEV56 reversal only simple non-DOT buff/debuff');
    }
    for(const skill of skills)for(const step of skill.steps as Row[]){
        if(step.kind!=='effect.manage')continue;
        if(!dev56||skill.passive!==undefined||object(skill.timeline,'timeline').mode!=='instant')throw Error('DEV56 manage requires instant active skill');
        if(['STEAL','TRANSFER'].includes(String(step.operation))&&step.target!=='selected')throw Error('steal/transfer needs selected unit');
        if(step.operation==='REVERSE')for(const [a,b] of Object.entries(object(step.reverseMap,'reverseMap'))){
            const from=effects.find(e=>e.id===a)!,to=effects.find(e=>e.id===b)!;
            if(!from||!to||from.category===to.category||from.category==='neutral'||to.category==='neutral'||!((from.statusManipulation as Row|undefined)?.operations as unknown[]|undefined)?.includes('REVERSE')||!((to.statusManipulation as Row|undefined)?.operations as unknown[]|undefined)?.includes('REVERSE')||object(from.duration,'duration').clock!==object(to.duration,'duration').clock)throw Error('invalid reverse pair');
        }
        managedSteps.add(step);
    }
    const walkManage=(v:unknown):void=>{if(!v||typeof v!=='object')return;if(Array.isArray(v)){v.forEach(walkManage);return;}const row=v as Row;if(row.kind==='effect.manage'&&!managedSteps.has(row))throw Error('DEV56 manage outside active skill');if(row.statusManipulation!==undefined&&!effects.includes(row))throw Error('status manipulation outside effect');Object.values(row).forEach(walkManage);};
    walkManage(pack);
    // DEV81: only immediate active non-duel unit-effect steps; queries in other
    // surfaces must fail closed, including unknown nested configuration fields.
    const queryNodes=new Set<unknown>();
    const dev82=['ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(String((pack.ravenholdtProfile as Row|undefined)?.id));
    const dev81=dev82||(pack.ravenholdtProfile as Row|undefined)?.id==='ravenholdt-v35-dev81';
    for(const skill of skills)for(const step of skill.steps as Row[]){
        if(step.target!=='query'&&step.targetQuery===undefined)continue;
        if(!dev81||step.target!=='query'||skill.passive!==undefined||skill.attackPlan!==undefined||skill.combatRelation!=='NON_DUEL'||object(skill.timeline,'timeline').mode!=='instant'||step.timing!=='on_release')throw Error('DEV81 query requires instant active NON_DUEL');
        if(!['damage','heal','effect.apply','effect.cleanse','shield.add',...(dev82?['movement.displace']:[])].includes(String(step.kind))||step.lifetime==='current_step')throw Error('DEV81 unsupported query operation');
        const q=object(step.targetQuery,'targetQuery'),t=object(skill.targeting,'targeting');
        if(Object.keys(q).some(k=>!['anchor','team','range','distanceMetric','hpRatioBp','effectsAll','effectsNone','tagsAll','tagsNone','categoriesAll','sort','limit'].includes(k)))throw Error('unknown targetQuery field');
        if(q.distanceMetric!==undefined)oneOf(q.distanceMetric,['MANHATTAN','CHEBYSHEV'],'query.distanceMetric');
        oneOf(q.anchor,['CASTER','SELECTED_UNIT','SELECTED_TILE'],'query.anchor');
        if((q.anchor==='SELECTED_UNIT'&&(t.mode!=='unit'||t.lock!=='lock_unit'))||(q.anchor==='SELECTED_TILE'&&t.mode!=='tile'))throw Error('query anchor incompatible with cast targeting');
        if(t.lock==='resolve_area'&&skill.area===undefined)throw Error('query cast resolve_area requires explicit geometry; use lock_tile for tile query');
        if(step.kind==='damage'&&!['attack','direct'].includes(String(object(step.damage,'query damage').damageClass)))throw Error('query damage requires attack or direct class');
        oneOf(q.team,['self','ally','friendly','enemy','any'],'query.team');
        if(q.range!==null){const r=object(q.range,'query.range');if(Object.keys(r).some(k=>!['min','max'].includes(k)))throw Error('unknown query range field');const lo=integer(r.min,'query range min',0,128);integer(r.max,'query range max',lo,128);}
        if(q.hpRatioBp!==undefined){const h=object(q.hpRatioBp,'query.hpRatioBp');if(Object.keys(h).some(k=>!['min','max'].includes(k)))throw Error('unknown query HP field');const lo=integer(h.min,'query hp min',0,10000);integer(h.max,'query hp max',lo,10000);}
        for(const k of ['effectsAll','effectsNone','tagsAll','tagsNone','categoriesAll'])if(q[k]!==undefined){const a=array(q[k],'query.'+k);if(a.length>64||new Set(a).size!==a.length)throw Error('invalid query filter list');for(const v of a){const id=str(v,'query filter');if(k.startsWith('effects')&&!effects.some(e=>e.id===id))throw Error('unknown query effect ID');if(k==='categoriesAll')oneOf(v,['buff','debuff','neutral'],'query category');}}
        for(const [a,b] of [['effectsAll','effectsNone'],['tagsAll','tagsNone']])if((q[a] as unknown[]|undefined)?.some(v=>(q[b] as unknown[]|undefined)?.includes(v)))throw Error('contradictory query filters');
        const order=array(q.sort,'query.sort'),keys=new Set<unknown>();if(order.length>7)throw Error('query sort too long');
        for(const raw of order){const o=object(raw,'query sort');if(Object.keys(o).some(k=>!['key','direction'].includes(k)))throw Error('unknown query sort field');oneOf(o.key,['distance','hp','hpRatio','maxHp','atk','def','mdef'],'query sort key');oneOf(o.direction,['asc','desc'],'query sort direction');if(keys.has(o.key))throw Error('duplicate query sort key');keys.add(o.key);}
        if(q.limit!==null)integer(q.limit,'query.limit',1,256);
        queryNodes.add(step);
    }
    const queryWalk=(v:unknown):void=>{if(!v||typeof v!=='object')return;if(Array.isArray(v)){v.forEach(queryWalk);return;}const row=v as Row;if((row.target==='query'||row.targetQuery!==undefined)&&!queryNodes.has(row))throw Error('DEV81 target query outside validated active step');Object.values(row).forEach(queryWalk);};
    queryWalk(pack);
    const dev567=['ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(String((pack.ravenholdtProfile as Row|undefined)?.id??''));
    const actionNodes=new Set<unknown>();const actionGroups=new Map<string,string>();
    for(const skill of skills){
        if(skill.cooldownMutable!==undefined&&(!dev567||typeof skill.cooldownMutable!=='boolean'||skill.passive!==undefined))throw Error('cooldownMutable requires DEV567 active skill');
        for(const step of skill.steps as Row[]){
            if(dev567&&step.kind==='action.reactivate')throw Error('DEV567 use quota-bound action.manage instead of legacy reactivation');
            if(step.kind!=='action.manage')continue;
            if(!dev567||skill.passive!==undefined||object(skill.timeline,'timeline').mode!=='instant'||step.timing!=='on_release')throw Error('action.manage requires DEV567 instant active skill');
            if(step.target==='selected'&&object(skill.targeting,'targeting').mode!=='unit')throw Error('action.manage requires selected unit');
            if(step.operation==='EXTRA_MOVE'&&skill.attackPlan!==undefined&&step.combatPhase!=='AFTER')throw Error('extra move requires AFTER phase');
            if(step.operation==='REACTIVATE'&&skill.attackPlan!==undefined&&step.combatPhase!=='AFTER')throw Error('reactivation requires AFTER phase');
            if(step.skillId!==undefined&&!skills.some(s=>s.id===(step.skillId==='$CURRENT'?skill.id:step.skillId)&&s.passive===undefined&&s.cooldownMutable===true))throw Error('cooldown target must explicitly allow modification');
            const q=object(step.quota,'quota'),key=String(q.group),signature=String(q.scope)+':'+String(q.maxUses);
            if(actionGroups.has(key)&&actionGroups.get(key)!==signature)throw Error('inconsistent shared action quota');
            actionGroups.set(key,signature);actionNodes.add(step);
        }
    }
    const actionWalk=(v:unknown):void=>{if(!v||typeof v!=='object')return;if(Array.isArray(v)){v.forEach(actionWalk);return;}const r=v as Row;if(r.kind==='action.manage'&&!actionNodes.has(r))throw Error('action.manage outside active skill');if(r.cooldownMutable!==undefined&&!skills.includes(r))throw Error('cooldownMutable outside skill');Object.values(r).forEach(actionWalk);};actionWalk(pack);
    const triggerQuotaNodes=new Set<unknown>();
    const dev83=['ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(String((pack.ravenholdtProfile as Row|undefined)?.id));
    const dev83p=['ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(String((pack.ravenholdtProfile as Row|undefined)?.id));
    const statusTriggers=new Map(effects.flatMap(e=>(e.triggers as Row[]).map(t=>[t,e] as const)));
    const quotaOwners=[...reactions,...effects.flatMap(e=>e.triggers as Row[]),...sources.flatMap(e=>e.triggers as Row[]),...skills.filter(s=>s.passive!==undefined).map(s=>object(s.passive,'passive'))];
    for(const owner of quotaOwners){
        if(owner.triggerQuota===undefined)continue;
        if(!dev83)throw Error('triggerQuota requires DEV83');
        if(!reactions.includes(owner)&&!('eventType' in owner)&&!owner.onHitApplyEffectId&&!owner.onHealCleanse)throw Error('triggerQuota requires executable passive hook');
        const q=object(owner.triggerQuota,'triggerQuota');
        if(Object.keys(q).some(k=>!['group','scope','maxUses',...(dev83p?['consumption']:[])].includes(k))||typeof q.group!=='string'||!/^q:[a-zA-Z0-9_.-]{1,64}$/.test(q.group))throw Error('invalid triggerQuota group');
        oneOf(q.scope,['ROOT_ACTION','ROUND','BATTLE',...(dev83p?['INSTANCE']:[])],'triggerQuota.scope');integer(q.maxUses,'triggerQuota.maxUses',1,99);
        if(q.consumption!==undefined)oneOf(q.consumption,['ADMISSION','SUCCESS'],'triggerQuota.consumption');
        if(q.scope==='INSTANCE'){
            const definition=statusTriggers.get(owner);if(!definition)throw Error('INSTANCE quota requires a status trigger');
            const ops=(definition.statusManipulation as Row|undefined)?.operations as string[]|undefined;
            if(ops?.some(op=>['REVERSE','STEAL','TRANSFER'].includes(op)))throw Error('INSTANCE quota transfer policy unresolved');
        }
        if(q.consumption==='SUCCESS'&&(reactions.includes(owner)||('eventType' in owner&&((owner.steps as Row[]).length!==1||(owner.steps as Row[])[0].kind!=='heal'))))throw Error('SUCCESS quota requires synchronous heal or equipped passive');
        const key=String(q.group),signature=String(q.scope)+':'+String(q.maxUses);
        if(actionGroups.has(key)&&actionGroups.get(key)!==signature)throw Error('inconsistent shared trigger quota');
        actionGroups.set(key,signature);triggerQuotaNodes.add(owner);
    }
    const triggerWalk=(v:unknown):void=>{if(!v||typeof v!=='object')return;if(Array.isArray(v)){v.forEach(triggerWalk);return;}const r=v as Row;if(r.triggerQuota!==undefined&&!triggerQuotaNodes.has(r))throw Error('triggerQuota outside validated trigger');Object.values(r).forEach(triggerWalk);};triggerWalk(pack);
    const displacementNodes=new Set<unknown>();
    for(const skill of skills)for(const step of skill.steps as Row[]){
        if(step.kind!=='movement.displace')continue;
        const t=object(skill.targeting,'displacement targeting');
        if(!dev82||skill.passive!==undefined||object(skill.timeline,'timeline').mode!=='instant'||step.timing!=='on_release')throw Error('DEV82 displacement requires instant active skill');
        if(skill.attackPlan==='PHASED_V1'){
            if(skill.combatRelation!=='DUEL'||step.combatPhase!=='AFTER'||step.target!=='selected'||step.operation==='TELEPORT'||step.hitGate!=='ALWAYS')throw Error('DEV82 duel displacement requires explicit AFTER selected ALWAYS');
        }else if(skill.combatRelation!=='NON_DUEL')throw Error('DEV82 displacement requires NON_DUEL or phased DUEL AFTER');
        if(step.operation==='TELEPORT'&&(t.mode!=='tile'||t.lock!=='lock_tile'||skill.area!==undefined))throw Error('teleport requires locked tile');
        if(step.target==='selected'&&!step.targetRef&&(t.mode!=='unit'||t.lock!=='lock_unit'))throw Error('displacement requires locked unit');
        displacementNodes.add(step);
    }
    const walkDisplacement=(v:unknown):void=>{if(!v||typeof v!=='object')return;if(Array.isArray(v)){v.forEach(walkDisplacement);return;}const r=v as Row;if(r.kind==='movement.displace'&&!displacementNodes.has(r))throw Error('displacement outside validated active step');Object.values(r).forEach(walkDisplacement);};walkDisplacement(pack);
    const extendedSteps=new Set<unknown>(), extendedConditions=new Set<unknown>();
    for(const skill of skills){
        const prior=new Map<string,Row>();
        for(const step of skill.steps as Row[]){
            const cs=(step.conditions??[]) as Row[];
            const extended=step.kind==='target.path'||step.kind==='movement.path'||step.targetRef!==undefined||cs.some(c=>c.kind==='step.result')||step.operation==='EXTRA_ATTACK'||step.skillId==='$CURRENT';
            if(extended){
                if(!dev82||skill.passive!==undefined||skill.combatRelation!=='NON_DUEL'||object(skill.timeline,'timeline').mode!=='instant'||step.timing!=='on_release')throw Error('extended operator requires instant active NON_DUEL');
                const t=object(skill.targeting,'targeting');
                if(step.skillId==='$CURRENT'&&step.target!=='self')throw Error('current cooldown requires self');
                if(step.kind==='target.path'&&(t.mode!=='tile'||t.lock!=='lock_tile'))throw Error('path requires locked direction tile');
                if(step.kind==='movement.path'&&prior.get(String(step.pathRef))?.kind!=='target.path')throw Error('invalid prior path reference');
                if(step.targetRef!==undefined&&(step.target!=='selected'||step.targetQuery!==undefined||prior.get(String(step.targetRef))?.kind!=='target.path'||!['damage','heal','effect.apply','movement.displace'].includes(String(step.kind))))throw Error('invalid path target reference');
                for(const c of cs.filter(c=>c.kind==='step.result')){
                    const prev=prior.get(String(c.stepId));
                    if(!prev||(c.test==='killed'?prev.kind!=='damage':prev.kind!=='movement.displace'))throw Error('invalid prior step result reference');
                    extendedConditions.add(c);
                }
                extendedSteps.add(step);
            }
            prior.set(String(step.id),step);
        }
    }
    const extendedWalk=(v:unknown):void=>{if(!v||typeof v!=='object')return;if(Array.isArray(v)){v.forEach(extendedWalk);return;}const r=v as Row;if((r.kind==='target.path'||r.kind==='movement.path'||r.targetRef!==undefined||r.operation==='EXTRA_ATTACK'||r.skillId==='$CURRENT')&&!extendedSteps.has(r))throw Error('extended operator outside active skill');if(r.kind==='step.result'&&!extendedConditions.has(r))throw Error('step result outside active skill');Object.values(r).forEach(extendedWalk);};extendedWalk(pack);
    // DEV9 fields are opt-in, with strict placement; no implicit change to old packs.
    const dev9=(pack.ravenholdtProfile as Row|undefined)?.id==='ravenholdt-v35-dev9';
    const dev9Nodes=new Set<unknown>();
    for(const skill of skills){
        const passive=skill.passive as Row|undefined, upgrade=passive?.upgradeReaction as Row|undefined;
        if(upgrade?.requiresEquippedSkillId!==undefined){
            if(!dev9 || !skillIds.has(str(upgrade.requiresEquippedSkillId,'requiresEquippedSkillId')) || upgrade.requiresEquippedSkillId===skill.id)throw Error('DEV9 invalid equipped dependency');
            dev9Nodes.add(upgrade);
        }
        for(const step of skill.steps as Row[]){
            const d=step.damage as Row|undefined;
            if(d?.attackElementMode!==undefined){
                if(!dev9||step.kind!=='damage'||d.attackElementMode!=='CASTER_EFFECTIVE'||d.attackElement!==null||d.attackKind==='fixed'||object(d.flags,'flags').applyElementRelation!==true)throw Error('DEV9 invalid dynamic element');
                dev9Nodes.add(d);
            }
        }
    }
    const checkDev9=(v:unknown):void=>{if(!v||typeof v!=='object')return;if(Array.isArray(v)){v.forEach(checkDev9);return;}const r=v as Row;if((r.attackElementMode!==undefined||r.requiresEquippedSkillId!==undefined)&&!dev9Nodes.has(r))throw Error('DEV9 field outside validated skill');Object.values(r).forEach(checkDev9);};checkDev9(pack);
    const phasedNodes=new Set<unknown>();
    for(const skill of skills) {
        if(skill.attackPlan!==undefined) {
            if((!dev2&&!dev3)||skill.attackPlan!=='PHASED_V1'||skill.combatRelation!=='DUEL'||skill.passive!==undefined)
                throw Error('DEV2 phased plan requires active DUEL');
            const steps=skill.steps as Row[], t=object(skill.targeting,'targeting');
            if(object(skill.timeline,'timeline').mode!=='instant'||t.mode!=='unit'||t.team!=='enemy'||t.lock!=='lock_unit'||skill.area!==undefined)
                throw Error('DEV2 phased plan requires instant locked enemy single target');
            const phases=['BEFORE','PRIMARY','FOLLOWUP','AFTER'];
            let prior=-1, damageSeen=false, primaryCount=0;
            for(const step of steps) {
                oneOf(step.combatPhase,phases,'DEV2 combat phase');
                if(dev3&&step.combatPhase==='FOLLOWUP')throw Error('DEV3 followup removed; author primary multihit explicitly');
                const phase=phases.indexOf(step.combatPhase as string);
                if(phase<prior)throw Error('DEV2 phases must be ordered');
                if(phase!==prior)damageSeen=false;
                prior=phase;
                if(step.kind==='damage') {
                    if((phase!==1&&phase!==2)||step.target!=='selected'||(step.conditions as unknown[]|undefined)?.length||step.hitGate!==undefined||object(step.damage,'planned damage').damageClass!=='attack')
                        throw Error('DEV2 planned damage must be unconditional selected attack in PRIMARY/FOLLOWUP');
                    damageSeen=true;if(phase===1)primaryCount++;
                } else {
                    if(!['effect.apply','effect.cleanse','effect.manage','heal','shield.add','action.manage',...(dev82?['movement.displace']:[])].includes(step.kind as string)||step.target==='area'||(phase===0&&step.target!=='self')||step.lifetime==='current_step')
                        throw Error('DEV2 unsupported phased support step');
                    oneOf(step.hitGate,['ALWAYS','LANDED','HP_LOST'],'DEV2 explicit support gate');
                    if(step.hitGate!=='ALWAYS'&&(!damageSeen||phase===0||phase===3))throw Error('DEV2 gate requires preceding damage in same phase');
                }
                phasedNodes.add(step);
            }
            if(!primaryCount)throw Error('DEV2 requires primary damage');
            phasedNodes.add(skill);
        }
        if(!rh35 && skill.combatRelation!==undefined)throw Error('combatRelation requires RH35');
        if(!rh35)continue;
        const steps=skill.steps as Row[];
        if(skill.attackPlan==='PHASED_V1')continue;
        if(!steps.some(s=>s.kind==='damage'))continue;
        oneOf(skill.combatRelation,['DUEL','NON_DUEL'],'RH35 combat relation');
        if(dev81&&skill.combatRelation==='NON_DUEL'&&steps.some(s=>queryNodes.has(s)||(dev82&&(displacementNodes.has(s)||s.kind==='target.path'||s.kind==='movement.path')))){
            if(steps.some(s=>!['damage','heal','effect.apply','effect.cleanse','shield.add',...(dev82?['movement.displace','target.path','movement.path','action.manage']:[])].includes(String(s.kind))||s.lifetime==='current_step'))throw Error('DEV81 query mixed skill unsupported step');
            continue;
        }
        if(object(skill.timeline,'timeline').mode!=='instant'||steps.some(s=>s.kind!=='damage'||(s.conditions as unknown[]|undefined)?.length))
            throw Error('RH35 dev1 only supports unconditional instant damage-only skills');
        if(skill.combatRelation==='DUEL') {
            const t=object(skill.targeting,'targeting');
            if(t.mode!=='unit'||t.team!=='enemy'||t.lock!=='lock_unit'||skill.area!==undefined||steps.some(s=>s.target!=='selected'||object(s.damage,'duel damage').damageClass!=='attack'))
                throw Error('RH35 duel requires locked enemy single target');
        }
    }
    const rejectMisplacedPlan=(v:unknown):void=>{
        if(!v||typeof v!=='object')return;
        if(Array.isArray(v)){v.forEach(rejectMisplacedPlan);return;}
        const row=v as Row;
        if((row.attackPlan!==undefined||row.combatPhase!==undefined||row.hitGate!==undefined)&&!phasedNodes.has(row))throw Error('DEV2 plan fields outside validated phased plan');
        Object.values(row).forEach(rejectMisplacedPlan);
    };
    rejectMisplacedPlan(pack);
    if(rh35) {
        for(const unit of units) {
            const stats=object(unit.stats,'stats');
            if(stats.critBp!==0||Object.values(object(stats.resistances,'resistances')).some(v=>v!==0))throw Error('RH35 no critical or independent resistance');
        }
        const visit=(v:unknown):void=>{
            if(!v||typeof v!=='object')return;
            if(Array.isArray(v)){v.forEach(visit);return;}
            const row=v as Row;
            if(row.kind==='effect.cleanse'&&row.category!==undefined)oneOf(row.category,['buff','debuff','neutral','any'],'RH35 cleanse category');
            if(row.propertyId==='stat.critBp'||row.propertyId==='stat.matk'||(typeof row.propertyId==='string'&&row.propertyId.startsWith('resist.')))
                throw Error('RH35 forbidden independent stat modifier');
            if(row.followupSegments!==undefined||row.followup!==undefined||((row.attackPlan!==undefined||row.combatPhase!==undefined||row.hitGate!==undefined)&&!phasedNodes.has(row))||row.dotSnapshotPolicy!==undefined||(row.dotSnapshot!==undefined&&!snapshotNodes.has(row)))
                throw Error('RH35 dev1 unsupported followup/snapshot configuration');
            if(row.kind==='damage') {
                const d=object(row.damage,'RH35 damage'), f=object(d.flags,'flags'), s=object(d.scaling,'scaling'), defense=object(d.defense,'defense');
                oneOf(d.damageClass,['attack','direct','dot','terrain'],'RH35 damage class');
                if(f.canCrit!==false)throw Error('RH35 critical forbidden');
                if(f.ignoreShield!==false)throw Error('RH35 dev1 shield bypass not yet defined');
                if(d.attackKind==='fixed') {
                    if(s.stat!==null||s.coefficientBp!==0||f.ignoreDefense!==true||f.applyElementRelation!==false||d.damageClass==='attack')
                        throw Error('RH35 dev1 only explicit non-attack flat fixed damage bridge');
                }else if(s.flat!==0||s.stat===null||Number(s.coefficientBp)<=0||f.ignoreDefense!==false||defense.coefficientBp!==10000)
                    throw Error('RH35 dev1 ordinary damage must have no flat and full defense');
            }
            Object.values(row).forEach(visit);
        };
        for(const entry of [...skills,...reactions,...effects,...sources,...terrains])visit(entry);
    }
    if (pack.ravenholdtProfile !== undefined) {
        // RH deliberately has no accuracy/evasion roll, even as an optional
        // stat or authored skill parameter. Reject accidental reintroduction.
        const forbiddenHitStats = new Set(['hitRateBp','hitChanceBp','accuracyBp','dodgeBp','evasionBp',
            'hitRate','hitChance','accuracy','dodge','evasion','missChanceBp']);
        for (const row of units) for (const field of Object.keys(object(row.stats, 'stats'))) {
            if (forbiddenHitStats.has(field)) throw Error('RH forbids hit rate and dodge: ' + field);
        }
        const inspect = (node: unknown): void => {
            if (!node || typeof node !== 'object') return;
            if (Array.isArray(node)) { node.forEach(inspect); return; }
            for (const [key,value] of Object.entries(node)) {
                if (forbiddenHitStats.has(key)) throw Error('RH forbids hit rate and dodge: ' + key);
                inspect(value);
            }
        };
        for (const entry of [...skills,...reactions,...effects,...sources]) inspect(entry);
        for (const effect of effects) {
            if (effect.damageImmunity !== undefined) {
                const stacking = object(effect.stacking, 'stacking');
                if (!['independent','unique_refresh'].includes(stacking.mode as string))
                    throw Error('RH damage immunity must be independent or unique_refresh');
                if (stacking.mode === 'unique_refresh' && stacking.scope !== 'global')
                    throw Error('RH nonstacking damage immunity must have global scope');
            }
            if (effect.category === 'debuff' && (effect.tags as string[]).includes('dot') &&
                (effect.triggers as Row[]).some(t => (t.steps as Row[]).some(s => s.kind === 'damage'))) {
                if (object(effect.stacking, 'DOT stacking').scope !== 'global')
                    throw Error('RH DOT must use global stacking without caster or cast-instance identity');
                for (const trigger of effect.triggers as Row[]) for (const step of trigger.steps as Row[]) {
                    if (step.kind !== 'damage') continue;
                    if (object(object(step.damage,'DOT damage').scaling,'DOT scaling').stat !== null)
                        throw Error('RH casterless DOT must use flat or status-snapshot damage');
                }
            }
        }
        // The new profile MUST explicitly classify every authored hit.  Legacy channel
        // names cannot tell whether a fire/holy attack is physical or magical.
        for (const collection of [skills, reactions, effects, terrains]) {
            for (const entry of collection) {
                const visit = (value: unknown): void => {
                    if (!value || typeof value !== 'object') return;
                    if (Array.isArray(value)) { value.forEach(visit); return; }
                    const node = value as Row;
                    if (node.kind === 'damage' && node.damage !== undefined) {
                        const hit = object(node.damage, 'Ravenholdt damage step');
                        if (hit.attackKind === undefined || !Object.prototype.hasOwnProperty.call(hit, 'attackElement')) {
                            throw Error('Ravenholdt damage steps require explicit attackKind AND attackElement');
                        }
                    }
                    Object.values(node).forEach(visit);
                };
                visit(entry);
            }
        }
        for (const unit of units) {
            // A normal attack inherits its HERO element, even when physically resisted.
            if (!rh35 && unit.baseElement === null) throw Error('Ravenholdt hero must have an element');
            if (unit.basicAttackSkillId) {
                const basic = skills.find(s => s.id === unit.basicAttackSkillId);
                if (!basic) throw Error('Ravenholdt basic attack skill missing');
                for (const step of (basic.steps as Row[]).filter(s => s.kind === 'damage')) {
                    const d = object(step.damage, 'Ravenholdt basic attack');
                    // The runtime derives the element from the unit. Generic shared
                    // legacy skill templates may carry a null authored placeholder.
                    if (object(d.flags, 'basic flags').applyElementRelation !== true)
                        throw Error('Ravenholdt basic attack must carry hero element and elemental relation');
                }
            }
            const stats = object(unit.stats, 'units.stats');
            if (stats.matk !== stats.atk) throw Error('Ravenholdt four-stat profile requires matk alias = atk');
        }
        // A skill cannot author more charges than its declared special-immunity
        // maximum, nor attach immunity charges to an unrelated status.
        const effectsById = new Map(effects.map(e => [e.id as string,e]));
        for (const collection of [skills,reactions,effects,sources]) for (const root of collection) {
            const visit = (node: unknown): void => {
                if (!node || typeof node !== 'object') return;
                if (Array.isArray(node)) { node.forEach(visit); return; }
                const row = node as Row;
                if (row.kind === 'effect.apply' && row.hitChargesOverride !== undefined) {
                    const effect = effectsById.get(row.effectId as string);
                    const immunity = effect && effect.damageImmunity !== undefined
                        ? object(effect.damageImmunity, 'damageImmunity') : null;
                    if (!immunity || immunity.hitCharges === null ||
                        (row.hitChargesOverride as number) > (immunity.hitCharges as number))
                        throw Error('RH skill applies invalid immunity charges override');
                }
                Object.values(row).forEach(visit);
            };
            visit(root);
        }
        for (const entry of [...effects, ...sources]) {
            for (const mod of array(entry.modifiers, 'modifiers')) {
                if (object(mod, 'modifier').propertyId === 'stat.matk') {
                    throw Error('Ravenholdt profile forbids independent magic attack modifier');
                }
            }
        }
    }
    return clone(raw) as BattleContentPackV11;
}
