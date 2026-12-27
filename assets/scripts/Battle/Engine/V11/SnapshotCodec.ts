import type { BattleContentPackV11, BattleSnapshotV11 } from './Contracts';
import { isBattlefieldUnitPresentV11 } from './BattlefieldUnitPresence';

function checked(value: number, label: string, min = 0): void {
    if (!Number.isSafeInteger(value) || value < min) throw Error('invalid ' + label);
}
function canonicalJson(value: unknown): string {
    if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
    if (value !== null && typeof value === 'object') {
        const row = value as Record<string, unknown>;
        return '{' + Object.keys(row).filter(k => row[k] !== undefined).sort()
            .map(k => JSON.stringify(k) + ':' + canonicalJson(row[k])).join(',') + '}';
    }
    return JSON.stringify(value);
}

/** Portable deterministic content fingerprint, NOT a cryptographic security signature. */
export function contentFingerprintV11(pack: BattleContentPackV11): string {
    const input = canonicalJson(pack);
    let hash = 2166136261;
    for (let i = 0; i < input.length; i++) {
        hash = Math.imul(hash ^ input.charCodeAt(i), 16777619) >>> 0;
    }
    return 'fnv1a32:' + hash.toString(16).padStart(8, '0');
}

/** Validate an untrusted save before restoring mutable state. */
export function validateBattleSnapshotV11(
    snapshot: BattleSnapshotV11, pack: BattleContentPackV11, scenarioId: string,
): void {
    if (snapshot.schemaVersion !== 11 || snapshot.ruleset !== 'unified-effects-v2' ||
        snapshot.contentVersion !== pack.contentVersion || snapshot.contentHash !== contentFingerprintV11(pack) ||
        snapshot.scenarioId !== scenarioId) throw Error('v11 snapshot content/ruleset mismatch');
    checked(snapshot.revision, 'snapshot revision');
    checked(snapshot.sequence, 'snapshot sequence');
    checked(snapshot.round, 'snapshot round', 1);
    checked(snapshot.roundEnds, 'snapshot round ends');
    if (snapshot.round !== snapshot.roundEnds + 1) throw Error('snapshot round clock mismatch');
    checked(snapshot.rngState, 'snapshot RNG state');
    if (snapshot.rngState > 4294967295) throw Error('invalid snapshot RNG state');
    const scenario = pack.scenarios.find(row => row.id === scenarioId)!;
    const templateById = new Map(pack.units.map(row => [row.id, row] as const));
    const effectById = new Map(pack.effects.map(row => [row.id, row] as const));
    const skillById = new Map(pack.skills.map(row => [row.id, row] as const));
    const expected = new Map(scenario.units.map(row => [row.instanceId, row] as const));
    const blocked = new Set(scenario.blocked.map(p => p.x + ',' + p.y));
    const occupied = new Set<string>();
    const instanceIds = new Set<string>();
    if (snapshot.units.length !== expected.size) throw Error('snapshot unit count mismatch');
    for (const unit of snapshot.units) {
        const original = expected.get(unit.unitId);
        if (!original || original.templateId !== unit.templateId || original.teamId !== unit.teamId) {
            throw Error('snapshot unit identity mismatch');
        }
        expected.delete(unit.unitId);
        const template=templateById.get(unit.templateId)!;
        const expectedEquipped=original.equippedSkillIds ?? template.equippedSkillIds;
        if (JSON.stringify(unit.equippedSkillIds ?? null) !== JSON.stringify(expectedEquipped ?? null))
            throw Error('snapshot unit skill loadout mismatch');
        checked(unit.hp, 'snapshot HP');
        if(unit.storyPresence!==undefined && (unit.hp!==0||!scenario.storyRules?.fixedUnitIds.includes(unit.unitId)||!['dormant','withdrawn'].includes(unit.storyPresence)||unit.storyPresence==='dormant'&&!scenario.storyRules.dormantUnitIds.includes(unit.unitId)))throw Error('invalid story presence');
        checked(unit.actionEnds, 'snapshot action ends');
        checked(unit.activationEnds, 'snapshot activation ends');
        checked(unit.actionOpportunitiesUsed, 'snapshot action opportunities');
        // Stage-5 snapshots did not yet store movement usage; missing means zero.
        if(['ravenholdt-v35-dev56','ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(pack.ravenholdtProfile?.id??''))checked(unit.movedTilesSinceAction!,'snapshot moved tiles');
        else if(unit.movedTilesSinceAction!==undefined)throw Error('unexpected DEV56 movement field');
        if(['ravenholdt-v35-dev567','ravenholdt-v35-dev81','ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(pack.ravenholdtProfile?.id??'')){
            const groups=new Map(pack.skills.flatMap(s=>s.steps.filter(step=>step.kind==='action.manage').map(step=>[step.quota.group,step.quota] as const)));
            if(['ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(pack.ravenholdtProfile?.id??'')){
                const qs=[...pack.reactions,...pack.effects.flatMap(e=>e.triggers),...pack.sourceEffects.flatMap(e=>e.triggers),...pack.skills.flatMap(s=>s.passive?[s.passive]:[])];
                for(const {triggerQuota:q} of qs)if(q&&(q.scope==='ROUND'||q.scope==='BATTLE'))groups.set(q.group,{group:q.group,scope:q.scope,maxUses:q.maxUses});
            }
            if(!unit.actionQuotaUsage||typeof unit.actionQuotaUsage!=='object'||Array.isArray(unit.actionQuotaUsage))throw Error('invalid DEV567 quota ledger');
            for(const [key,row] of Object.entries(unit.actionQuotaUsage)){
                const q=groups.get(key);if(!q||!row||row.scope!==q.scope)throw Error('unknown DEV567 quota');
                checked(row.used,'quota used',1);checked(row.stamp,'quota stamp',1);
                const maxStamp=q.scope==='ACTION'?unit.actionEnds:q.scope==='ROUND'?snapshot.round:1;
                if(row.used>q.maxUses||row.stamp>maxStamp)throw Error('invalid quota usage');
            }
            checked(unit.extraMovesGranted!,'extra moves granted');checked(unit.reactivationGrantRound!,'reactivation grant round');
            if(!Array.isArray(unit.extraMoveRanges)||unit.extraMovesGranted!>2||unit.extraMoveRanges.length>unit.extraMovesGranted!||unit.extraMoveRanges.some(n=>!Number.isSafeInteger(n)||n<1||n>32)||unit.reactivationGrantRound!>snapshot.round)throw Error('invalid DEV567 action credits');
            if((unit.extraMoveRanges.length||unit.extraMovesGranted)&&snapshot.activeActivationUnitId!==unit.unitId)throw Error('extra moves outside activation');
            if((unit.reactivationCredits??0)>1||((unit.reactivationCredits??0)>0&&(unit.reactivationGrantRound!==snapshot.round||unit.lastActivatedRound!==snapshot.round)))throw Error('invalid DEV567 reactivation credit');
        }else if(unit.actionQuotaUsage!==undefined||unit.extraMoveRanges!==undefined||unit.extraMovesGranted!==undefined||unit.reactivationGrantRound!==undefined)throw Error('unexpected DEV567 action fields');
        if(unit.extraAttackPending!==undefined&&(unit.extraAttackPending!==true||snapshot.activeActivationUnitId!==unit.unitId||!['ravenholdt-v35-dev82','ravenholdt-v35-dev83','ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(pack.ravenholdtProfile?.id??'')))throw Error('invalid extra attack credit');
        checked(unit.movesUsed ?? 0, 'snapshot movement commands');
        if ((unit.movesUsed ?? 0) > 1024) throw Error('snapshot movement commands exceed safety limit');
        checked(unit.reactivationCredits ?? 0, 'snapshot reactivation credits');
        if ((unit.reactivationCredits ?? 0) > 8) throw Error('snapshot reactivation credits exceed safety limit');
        checked(unit.lastActivatedRound, 'snapshot last activation round');
        if (unit.lastActivatedRound > snapshot.round) throw Error('snapshot activation round is in future');
        const allowedSkills = new Set(templateById.get(unit.templateId)!.skillIds);
        if (unit.actionOpportunitiesUsed > 1024) throw Error('snapshot action opportunities exceed safety limit');
        if (!unit.skillCooldownReadyRounds || typeof unit.skillCooldownReadyRounds !== 'object' ||
            Array.isArray(unit.skillCooldownReadyRounds)) throw Error('invalid snapshot cooldown map');
        for (const [skillId, readyRound] of Object.entries(unit.skillCooldownReadyRounds)) {
            if (!allowedSkills.has(skillId)) throw Error('snapshot cooldown for unowned skill');
            checked(readyRound, 'snapshot skill cooldown', 1);
        }
        for (const [skillId, uses] of Object.entries(unit.skillUses ?? {})) {
            if (!allowedSkills.has(skillId)) throw Error('snapshot uses for unowned skill');
            checked(uses, 'snapshot skill uses');
            const limit = skillById.get(skillId)?.maxUsesPerBattle;
            if (limit !== undefined && uses > limit) throw Error('snapshot skill use limit exceeded');
        }
        for (const [skillId, charge] of Object.entries(unit.skillCharges ?? {})) {
            const config = skillById.get(skillId)?.charges;
            if (!allowedSkills.has(skillId) || !config || !charge || typeof charge !== 'object')
                throw Error('snapshot invalid skill charge');
            checked(charge.remaining, 'snapshot skill charge remaining');
            checked(charge.nextRechargeRound, 'snapshot skill charge clock');
            if (charge.remaining > config.capacity ||
                (charge.remaining < config.capacity && charge.nextRechargeRound <= snapshot.round))
                throw Error('snapshot skill charge invariant');
        }
        if (unit.activeCastId !== undefined &&
            (typeof unit.activeCastId !== 'string' || !unit.activeCastId)) {
            throw Error('invalid snapshot active cast id');
        }
        checked(unit.position.x, 'snapshot position x');
        checked(unit.position.y, 'snapshot position y');
        if (unit.position.x >= scenario.width || unit.position.y >= scenario.height) throw Error('snapshot position outside battlefield');
        const tile = unit.position.x + ',' + unit.position.y;
        if (isBattlefieldUnitPresentV11(pack, scenarioId, unit) &&
            (blocked.has(tile) || occupied.has(tile))) throw Error('snapshot occupied/blocked tile');
        if (isBattlefieldUnitPresentV11(pack, scenarioId, unit)) occupied.add(tile);
        for (const amount of Object.values(unit.resources)) checked(amount, 'snapshot resource');
        if (pack.ravenholdtProfile) {
            const template=pack.units.find(u=>u.id===unit.templateId)!;
            const enabled=!!template.strength &&
                (unit.equippedSkillIds ?? template.skillIds).includes(template.strength.enabledBySkillId);
            if (enabled) {
                if (!Number.isSafeInteger(unit.resources.strength) || unit.resources.strength < 0 ||
                    unit.resources.strength > template.strength!.capacity)
                    throw Error('invalid snapshot RH strength resource');
            } else if (unit.resources.strength !== undefined)
                throw Error('RH strength resource exists without equipped strength skill');
        }
        for (const effect of unit.effects) {
            const definition = effectById.get(effect.effectId);
            if (!definition || effect.holderUnitId !== unit.unitId || instanceIds.has(effect.instanceId)) {
                throw Error('invalid snapshot effect identity');
            }
            instanceIds.add(effect.instanceId);
            checked(effect.createdSequence, 'snapshot effect sequence', 1);
            checked(effect.stacks, 'snapshot stacks', 1);
            if(effect.instanceTriggerUsage!==undefined){
                if(!['ravenholdt-v35-dev83p','ravenholdt-v35-dev9'].includes(pack.ravenholdtProfile?.id??'')||!effect.instanceTriggerUsage||typeof effect.instanceTriggerUsage!=='object'||Array.isArray(effect.instanceTriggerUsage))throw Error('invalid instance quota ledger');
                const groups=new Map(definition.triggers.flatMap(t=>t.triggerQuota?.scope==='INSTANCE'?[[t.triggerQuota.group,t.triggerQuota.maxUses] as const]:[]));
                for(const [key,count] of Object.entries(effect.instanceTriggerUsage)){const max=groups.get(key);if(max===undefined||!Number.isSafeInteger(count)||count<1||count>max)throw Error('invalid instance quota count');}
            }
            if (effect.stacks > definition.stacking.maxStacks) throw Error('snapshot effect stacks exceed cap');
            if (definition.damageImmunity) {
                if (definition.damageImmunity.hitCharges === null) {
                    if (effect.charges !== undefined) throw Error('infinite immunity must not have charges');
                } else if (!Number.isSafeInteger(effect.charges) || effect.charges! < 1 ||
                    effect.charges! > definition.damageImmunity.hitCharges)
                    throw Error('invalid remaining RH damage immunity charges');
            }
            if (definition.countedProtection) {
                if (!Number.isSafeInteger(effect.charges) || effect.charges!<1 || effect.charges!>definition.countedProtection.charges)
                    throw Error('invalid RH35 remaining protection charges');
            }
            if(definition.dotSnapshot) {
                const values=effect.dotAttackSnapshots;
                if(!Array.isArray(values)||values.length!==(definition.dotSnapshot.policy==='PER_LAYER'?effect.stacks:1)||values.some(v=>!Number.isSafeInteger(v)||v<0)||effect.source.casterUnitId!==undefined||effect.source.sourceInstanceId!==undefined||effect.source.contentId!==effect.effectId)
                    throw Error('invalid DEV3 DOT snapshots');
            } else if(effect.dotAttackSnapshots!==undefined)throw Error('unexpected DOT snapshots');
            if(definition.dotSnapshot?.dynamic?.layerDuration==='independent'){
                const timers=effect.dotLayerTimers;
                if(!Array.isArray(timers)||timers.length!==effect.stacks||timers.some(t=>!t||typeof t!=='object'||Object.keys(t).some(k=>!['remaining','eligibleTick'].includes(k))||!Number.isSafeInteger(t.remaining)||t.remaining<1||!Number.isSafeInteger(t.eligibleTick)||t.eligibleTick<1))throw Error('invalid DOT layer timers');
                const first=Math.min(...timers.map(t=>t.eligibleTick));
                const max=Math.max(...timers.map(t=>t.remaining));
                const clock=definition.duration.clock;
                if(effect.remainingDuration!==max||effect.eligibleFromClockTick!==first||first!==(clock==='holder_action_end'?effect.eligibleFromActionSequence:clock==='holder_activation_end'?effect.eligibleFromActivationTick:effect.eligibleFromRoundTick))throw Error('inconsistent DOT layer timers');
            }else if(effect.dotLayerTimers!==undefined)throw Error('unexpected DOT layer timers');
            if(definition.statusManipulation&&(effect.remainingDuration===null||effect.remainingDuration>definition.statusManipulation.maxDuration))throw Error('snapshot managed duration exceeds cap');
            checked(effect.eligibleFromClockTick, 'snapshot effect clock');
            checked(effect.eligibleFromActionSequence, 'snapshot effect action clock');
            checked(effect.eligibleFromActivationTick, 'snapshot effect activation clock');
            checked(effect.eligibleFromRoundTick, 'snapshot effect round clock');
            checked(effect.runtimeDataVersion, 'snapshot effect data version', 1);
            if (definition.duration.clock === 'permanent') {
                if (effect.remainingDuration !== null) throw Error('permanent snapshot effect has duration');
            } else checked(effect.remainingDuration!, 'snapshot effect duration', 1);
            if (!effect.source.contentId || !effect.source.kind) throw Error('snapshot effect source missing');
        }
        const usageKeys = new Set<string>();
        for (const usage of unit.reactionUsage) {
            if (usage.ownerUnitId !== unit.unitId || !pack.reactions.some(r => r.id === usage.reactionId) ||
                typeof usage.grantInstanceId !== 'string' || !usage.grantInstanceId) {
                throw Error('invalid snapshot reaction identity');
            }
            const key = usage.reactionId + ':' + usage.grantInstanceId;
            if (usageKeys.has(key)) throw Error('duplicate snapshot reaction usage');
            usageKeys.add(key);
            for (const field of ['usedThisRound', 'usedInRootAction', 'usedForTriggerEvent', 'cooldownRemainingRounds'] as const) {
                checked(usage[field], 'snapshot reaction ' + field);
                if (usage[field] > 1024) throw Error('snapshot reaction counter exceeds safety limit');
            }
            if (usage.lastUsedRound !== undefined) {
                checked(usage.lastUsedRound, 'snapshot reaction last used round', 1);
                if (usage.lastUsedRound > snapshot.round) throw Error('snapshot reaction used in future');
            }
            if (usage.rootActionId !== undefined && !usage.rootActionId) throw Error('invalid reaction root id');
            if (usage.triggerEventId !== undefined && !usage.triggerEventId) throw Error('invalid reaction trigger id');
            if (usage.usedInRootAction > 0 && !usage.rootActionId) throw Error('reaction root counter without root id');
            if (usage.usedForTriggerEvent > 0 && !usage.triggerEventId) throw Error('reaction trigger counter without event id');
            if (usage.cooldownReadyRound !== undefined) {
                checked(usage.cooldownReadyRound, 'snapshot reaction cooldown ready', 1);
                if (usage.cooldownRemainingRounds !== Math.max(0, usage.cooldownReadyRound - snapshot.round)) {
                    throw Error('snapshot reaction cooldown clock mismatch');
                }
            }
        }
        for (const shield of unit.shields) {
            if (shield.holderUnitId !== unit.unitId || instanceIds.has(shield.instanceId) ||
                shield.lifetime !== 'effect_duration' || !shield.clock || shield.remainingDuration === null) {
                throw Error('invalid snapshot shield identity or lifetime');
            }
            instanceIds.add(shield.instanceId);
            checked(shield.createdSequence, 'snapshot shield sequence', 1);
            checked(shield.amount, 'snapshot shield amount', 1);
            checked(shield.remainingDuration, 'snapshot shield duration', 1);
            checked(shield.eligibleFromClockTick, 'snapshot shield clock');
            if (!shield.source.contentId) throw Error('snapshot shield source missing');
        }
        if (!templateById.has(unit.templateId)) throw Error('snapshot template missing');
    }
    if (snapshot.activeActivationUnitId && !snapshot.units.some(u => u.unitId === snapshot.activeActivationUnitId)) {
        throw Error('snapshot activation owner mismatch');
    }
    // Optional field permits pre-stage-10 snapshots; new terrain states must be authoritative.
    const terrainPositions = new Set<string>();
    if ((pack.terrains?.length && !Array.isArray(snapshot.terrainEffects)) ||
        (snapshot.terrainEffects !== undefined && !Array.isArray(snapshot.terrainEffects)))
        throw Error('invalid snapshot terrain array');
    for (const terrain of snapshot.terrainEffects || []) {
        const def = (pack.terrains || []).find(t => t.id === terrain.terrainId);
        if (!def || typeof terrain.instanceId !== 'string' || !terrain.instanceId ||
            instanceIds.has(terrain.instanceId) || !terrain.position) throw Error('invalid snapshot terrain identity');
        instanceIds.add(terrain.instanceId);
        checked(terrain.position.x, 'snapshot terrain x');
        checked(terrain.position.y, 'snapshot terrain y');
        if (terrain.position.x >= scenario.width || terrain.position.y >= scenario.height ||
            blocked.has(terrain.position.x + ',' + terrain.position.y)) throw Error('snapshot terrain outside playable grid');
        const key = terrain.position.x + ',' + terrain.position.y;
        if (terrainPositions.has(key)) throw Error('duplicate snapshot terrain position');
        terrainPositions.add(key);
        checked(terrain.createdSequence, 'snapshot terrain sequence', 1);
        checked(terrain.remainingRounds, 'snapshot terrain remaining rounds', 1);
        if (terrain.remainingRounds > def.durationRounds) throw Error('snapshot terrain duration exceeds definition');
        checked(terrain.eligibleFromRoundTick, 'snapshot terrain clock', 1);
        if (terrain.eligibleFromRoundTick > snapshot.roundEnds + 2) throw Error('snapshot terrain clock in future');
        if (terrain.sourceUnitId !== null && !snapshot.units.some(u => u.unitId === terrain.sourceUnitId))
            throw Error('snapshot terrain source missing');
        if (terrain.sourceTeamId !== null && (typeof terrain.sourceTeamId !== 'string' || !terrain.sourceTeamId))
            throw Error('snapshot terrain team invalid');
        if (terrain.sourceUnitId !== null && snapshot.units.find(u => u.unitId === terrain.sourceUnitId)!.teamId !==
            terrain.sourceTeamId) throw Error('snapshot terrain caster/team mismatch');
    }
    const castIds = new Set<string>();
    for (const cast of snapshot.casts) {
        if (!cast || typeof cast !== 'object' || typeof cast.castId !== 'string' || !cast.castId ||
            castIds.has(cast.castId)) throw Error('invalid snapshot cast identity');
        castIds.add(cast.castId);
        const owner = snapshot.units.find(unit => unit.unitId === cast.casterUnitId);
        const skill = skillById.get(cast.skillId);
        if (!owner || owner.hp <= 0 || owner.activeCastId !== cast.castId || !skill ||
            !templateById.get(owner.templateId)!.skillIds.includes(cast.skillId) || skill.passive ||
            (owner.equippedSkillIds && cast.skillId !== templateById.get(owner.templateId)!.basicAttackSkillId &&
                !owner.equippedSkillIds.includes(cast.skillId))) {
            throw Error('snapshot cast owner or skill mismatch');
        }
        if (cast.status !== 'charging' && cast.status !== 'channeling') {
            throw Error('snapshot cast is not at safe action boundary');
        }
        checked(cast.createdSequence, 'snapshot cast sequence', 1);
        if (cast.createdSequence > snapshot.sequence) throw Error('snapshot cast sequence exceeds current sequence');
        if (!cast.startedActionId || typeof cast.startedActionId !== 'string') throw Error('invalid cast start action');
        checked(cast.remainingChargeOpportunities, 'snapshot remaining charge');
        checked(cast.completedPulses, 'snapshot completed pulses');
        checked(cast.nextStepIndex, 'snapshot next step index');
        checked(cast.runtimeDataVersion, 'snapshot cast runtime version', 1);
        if (cast.strengthAwardedAoe !== undefined && typeof cast.strengthAwardedAoe !== 'boolean')
            throw Error('invalid snapshot RH AOE strength flag');
        if (cast.strengthAwardedAoe && !pack.ravenholdtProfile)
            throw Error('legacy snapshot cannot carry RH strength flag');
        if (cast.runtimeDataVersion !== 1 || cast.nextStepIndex !== 0 || !Array.isArray(cast.committedStepIds) ||
            new Set(cast.committedStepIds).size !== cast.committedStepIds.length) {
            throw Error('invalid snapshot cast progress');
        }
        const timeline = skill.timeline;
        if (cast.status === 'charging') {
            if ((timeline.mode !== 'charge' && timeline.mode !== 'charge_then_channel') ||
                cast.remainingChargeOpportunities < 1 ||
                cast.remainingChargeOpportunities >= timeline.chargeOpportunities || cast.completedPulses !== 0) {
                throw Error('invalid snapshot charging progress');
            }
        } else {
            if ((timeline.mode !== 'channel' && timeline.mode !== 'charge_then_channel') ||
                cast.remainingChargeOpportunities !== 0 || cast.completedPulses >= timeline.pulses) {
                throw Error('invalid snapshot channel progress');
            }
        }
        const target = cast.lockedTarget;
        if (!target || !['unit', 'tile', 'self'].includes(target.kind)) throw Error('invalid snapshot cast target');
        if (target.kind === 'unit' && !snapshot.units.some(u => u.unitId === target.id)) {
            throw Error('snapshot cast target unit missing');
        }
        if (target.kind === 'tile') {
            if (skill.area && skill.area.shape !== 'diamond' &&
                !['north', 'east', 'south', 'west'].includes(target.direction || '')) {
                throw Error('snapshot directional cast missing direction');
            }
            checked(target.x!, 'snapshot cast tile x');
            checked(target.y!, 'snapshot cast tile y');
            if (target.x! >= scenario.width || target.y! >= scenario.height) {
                throw Error('snapshot cast target tile out of bounds');
            }
        }
        if (!Array.isArray(cast.paidInitialCosts) ||
            JSON.stringify(cast.paidInitialCosts) !== JSON.stringify(skill.initialCosts)) {
            throw Error('snapshot cast initial costs mismatch');
        }
    }
    for (const unit of snapshot.units) {
        if (unit.activeCastId && !castIds.has(unit.activeCastId)) throw Error('snapshot active cast missing');
    }
    const validateLog = (entries: readonly { readonly sequence: number }[], label: string): void => {
        let previous = 0;
        for (const entry of entries) {
            checked(entry.sequence, label + ' sequence', 1);
            if (entry.sequence <= previous || entry.sequence > snapshot.sequence) throw Error('invalid ' + label + ' order');
            previous = entry.sequence;
        }
    };
    validateLog(snapshot.changes, 'snapshot change');
    validateLog(snapshot.events, 'snapshot event');
}
