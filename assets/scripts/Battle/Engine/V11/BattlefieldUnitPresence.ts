import type { BattleContentPackV11, UnitRuntimeV11 } from './Contracts';

/** A defeated unit remains in the authority snapshot for history, triggers and saves.
 * It is PRESENT on the tactical map only when explicitly opted in by the scenario
 * instance or by its unit template. In particular, `hp === 0` is NOT an obstacle
 * by default, but a marked persistent remnant occupies a tile (for both teams).
 * Use this function for both visual rendering and collision/path decisions.
 */
export function isBattlefieldUnitPresentV11(
    pack: BattleContentPackV11, scenarioId: string,
    unit: Pick<UnitRuntimeV11, 'unitId' | 'templateId' | 'hp' | 'storyPresence'>,
): boolean {
    if (unit.storyPresence) return false;
    if (unit.hp > 0) return true;
    const scenarioUnit = pack.scenarios.find(s => s.id === scenarioId)?.units
        .find(u => u.instanceId === unit.unitId);
    if (scenarioUnit?.remainOnDefeat !== undefined) return scenarioUnit.remainOnDefeat;
    return pack.units.find(t => t.id === unit.templateId)?.remainOnDefeat === true;
}
