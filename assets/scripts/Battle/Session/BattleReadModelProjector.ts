import type { TacticalPlaytestControllerV11 } from '../Engine/V11/TacticalPlaytestController';
import type { BattleSnapshotV11, SkillDefinitionV11, UnitRuntimeV11 } from '../Engine/V11/Contracts';
import type { BattleReadModel, BattleSkillReadModel, BattleUnitReadModel } from './contracts/BattleSessionTypes';
import { cloneSessionDto, deepFreezeSessionDto } from './contracts/BattleSessionTypes';

export interface BattleReadModelCapture {
    readonly readModel: BattleReadModel;
    readonly snapshot: BattleSnapshotV11 | null;
}

/** Projects V11 state into detached, immutable DTOs. It never exposes the host or engine objects. */
export class BattleReadModelProjector {
    constructor(private readonly host: TacticalPlaytestControllerV11, private readonly sessionId: string) {}

    /** Mirrors the existing V11 read-only skill availability checks; it never mutates battle state. */
    private skillBlockReason(unitId: string, skill: SkillDefinitionV11): string {
        const battle = this.host.battle;
        if (!battle || !this.host.canControl(unitId)) return '不可行动';
        if (skill.passive || !this.host.getSkills(unitId).some(row => row.id === skill.id)) return '未装备';
        const availability = battle.getSkillAvailability(unitId, skill.id);
        const cooldown = Math.max(0, availability.readyRound - battle.getRound());
        if (cooldown) return '冷' + cooldown;
        if ((availability.maxUses !== null && availability.used >= availability.maxUses) ||
            (availability.charges !== null && availability.charges <= 0)) return '次数不足';
        if (!battle.checkPermission(unitId, skill.requiredCapabilities).allowed) return '受限';
        if (battle.getActiveCast(unitId) || this.host.getRemainingActions(unitId) <= 0) return '无行动';
        const costs = skill.timeline.mode === 'channel' && skill.timeline.firstPulseOnStart
            ? [...skill.initialCosts, ...skill.upkeepCosts] : skill.initialCosts;
        if (!battle.canPayCosts(unitId, costs)) return '资源不足';
        return '';
    }

    capture(): BattleReadModelCapture {
        const scenario = this.host.deployment.scenario;
        const battle = this.host.battle;
        const snapshot = battle ? battle.snapshot() : null;
        const pack = this.host.basePack;
        const units: BattleUnitReadModel[] = battle ? battle.getUnits().map((unit: UnitRuntimeV11) => {
            const template = pack.units.find(row => row.id === unit.templateId);
            const stats = battle.getStats(unit.unitId);
            const equipped = new Set(unit.equippedSkillIds ?? template?.equippedSkillIds ?? template?.skillIds ?? []);
            const basicAttackSkillId = this.host.getBasicAttackId(unit.unitId);
            const skills: BattleSkillReadModel[] = this.host.getSkills(unit.unitId).map((skill: SkillDefinitionV11) => {
                const charge = unit.skillCharges?.[skill.id];
                const cooldownReadyRound = unit.skillCooldownReadyRounds[skill.id] ?? 1;
                return {
                    skillId: skill.id,
                    isPassive: !!skill.passive,
                    isBasicAttack: skill.id === basicAttackSkillId,
                    isEquipped: skill.id === basicAttackSkillId || equipped.has(skill.id),
                    targeting: cloneSessionDto(skill.targeting),
                    area: skill.area ? cloneSessionDto(skill.area) : null,
                    timeline: cloneSessionDto(skill.timeline),
                    cooldownRounds: skill.cooldownRounds,
                    cooldownReadyRound,
                    cooldownRemainingRounds: Math.max(0, cooldownReadyRound - battle.getRound()),
                    used: unit.skillUses?.[skill.id] ?? 0,
                    maxUsesPerBattle: skill.maxUsesPerBattle ?? null,
                    charges: charge?.remaining ?? (skill.charges ? skill.charges.capacity : null),
                    maxCharges: skill.charges?.capacity ?? null,
                    nextRechargeRound: charge?.nextRechargeRound ?? null,
                    tags: cloneSessionDto(skill.tags),
                    blockReason: this.skillBlockReason(unit.unitId, skill),
                };
            });
            const effects = unit.effects.map(effect => {
                const definition = pack.effects.find(row => row.id === effect.effectId);
                return {
                    effectId: effect.effectId,
                    instanceId: effect.instanceId,
                    category: definition?.category ?? 'neutral',
                    tags: cloneSessionDto(definition?.tags ?? []),
                    stacks: effect.stacks,
                    charges: effect.charges ?? null,
                    remainingDuration: effect.remainingDuration,
                    source: {
                        kind: effect.source.kind,
                        contentId: effect.source.contentId,
                        casterUnitId: effect.source.casterUnitId ?? null,
                        sourceInstanceId: effect.source.sourceInstanceId ?? null,
                    },
                };
            });
            const status = this.host.getStatus(unit.unitId) ?? (unit.hp > 0 ? 'ready' : 'standby');
            return {
                unitId: unit.unitId,
                templateId: unit.templateId,
                displayName: this.host.getName(unit.unitId),
                teamId: unit.teamId,
                position: cloneSessionDto(unit.position),
                storyPresence: unit.storyPresence ?? null,
                hp: unit.hp,
                maxHp: stats.maxHp,
                shields: unit.shields.map(shield => ({ instanceId: shield.instanceId, amount: shield.amount,
                    lifetime: shield.lifetime, remainingDuration: shield.remainingDuration })),
                resources: cloneSessionDto(unit.resources),
                effects,
                baseElement: template?.baseElement ?? null,
                currentElement: battle.getElement(unit.unitId),
                stats: cloneSessionDto(stats),
                activationStatus: status,
                canControl: this.host.canControl(unit.unitId),
                remainingActions: this.host.getRemainingActions(unit.unitId),
                remainingMoves: this.host.getRemainingMoves(unit.unitId),
                actionOpportunitiesUsed: unit.actionOpportunitiesUsed,
                movesUsed: unit.movesUsed,
                lastActivatedRound: unit.lastActivatedRound,
                activeCast: battle.getActiveCast(unit.unitId) ?? null,
                basicAttackSkillId,
                skills,
                reachableTiles: this.host.canControl(unit.unitId) ? cloneSessionDto(this.host.getReachableTiles(unit.unitId)) : [],
                inspectionReachableTiles: unit.storyPresence ? [] : cloneSessionDto(this.host.getInspectionReachableTiles(unit.unitId)),
            };
        }) : [];
        const terrains = battle ? battle.getTerrains().map(terrain => {
            const definition = pack.terrains?.find(row => row.id === terrain.terrainId);
            return {
                instanceId: terrain.instanceId,
                terrainId: terrain.terrainId,
                name: definition?.name ?? terrain.terrainId,
                description: definition?.description ?? '',
                position: cloneSessionDto(terrain.position),
                sourceUnitId: terrain.sourceUnitId,
                sourceTeamId: terrain.sourceTeamId,
                remainingRounds: terrain.remainingRounds,
            };
        }) : [];
        const interactables = this.host.getInteractables().map(object => ({
            id: object.id,
            name: object.name,
            attachedUnitId: object.attachedUnitId ?? null,
            position: cloneSessionDto(object.position),
            completed: object.completed,
            actions: object.actions.map(action => ({ id: action.id, name: action.name,
                description: action.description, range: action.range, once: action.once, completed: action.completed })),
        }));
        const maxEventSequence = snapshot?.events.reduce((max, event) => Math.max(max, event.sequence), 0) ?? 0;
        const readModel: BattleReadModel = {
            schemaVersion: 1,
            sessionId: this.sessionId,
            scenarioId: scenario.id,
            revision: snapshot?.revision ?? 0,
            engineSequence: snapshot?.sequence ?? 0,
            lastEventSequence: maxEventSequence,
            phase: this.host.getPhase(),
            turnMode: this.host.getTurnMode(),
            round: battle?.getRound() ?? 0,
            activeUnitId: this.host.getActiveHeroId(),
            expectedPickerTeamId: this.host.getExpectedPickerTeamId(),
            outcome: this.host.getOutcome(),
            map: { width: scenario.width, height: scenario.height, blocked: cloneSessionDto(scenario.blocked) },
            units,
            terrains,
            interactables,
            objective: this.host.getStoryObjectiveSummary(),
            log: cloneSessionDto(this.host.getLog()),
        };
        return { readModel: deepFreezeSessionDto(readModel), snapshot: snapshot ? deepFreezeSessionDto(snapshot) : null };
    }
}
