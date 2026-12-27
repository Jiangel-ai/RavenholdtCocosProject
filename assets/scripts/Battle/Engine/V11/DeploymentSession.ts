import { parseBattleContentPackV11 } from './ContentValidator';
import type { BattleContentPackV11, ScenarioDefinitionV11, SkillDefinitionV11 } from './Contracts';
import type { GridTileV11 } from './GridPathfinder';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const key = (p: GridTileV11): string => p.x + ',' + p.y;
export interface DeploymentHeroV11 {
    readonly instanceId: string;
    readonly templateId: string;
    readonly position: GridTileV11 | null;
    readonly skills: readonly (string | null)[];
}
export interface DeploymentSaveV11 {
    readonly heroes: readonly DeploymentHeroV11[];
}

/** Pure pre-battle editor. No battle engine is constructed until deployment is confirmed. */
export class DeploymentSessionV11 {
    readonly pack: BattleContentPackV11;
    readonly scenario: ScenarioDefinitionV11;
    readonly teamId: string;
    readonly skillSlots: number;
    readonly maxUnits: number;
    readonly allowedTiles: readonly GridTileV11[];
    private readonly heroes: Map<string, DeploymentHeroV11> = new Map();

    constructor(raw: unknown, scenarioId: string, teamId: string, saved?: DeploymentSaveV11) {
        this.pack = parseBattleContentPackV11(raw);
        const scenario = this.pack.scenarios.find(s => s.id === scenarioId);
        if (!scenario) throw Error('unknown deployment scenario');
        this.scenario = scenario;
        this.teamId = teamId;
        const config = scenario.deployment;
        if (config && config.teamId !== teamId) throw Error('deployment team mismatch');
        this.allowedTiles = clone(config?.allowedTiles || scenario.units.filter(u => u.teamId === teamId && !scenario.storyRules?.fixedUnitIds.includes(u.instanceId)).map(u => u.position));
        this.maxUnits = config?.maxUnits || this.allowedTiles.length;
        this.skillSlots = config?.skillSlots || 4;
        const entries = [
            ...scenario.units.filter(u => u.teamId === teamId && !scenario.storyRules?.fixedUnitIds.includes(u.instanceId)).map(u => ({
                instanceId: u.instanceId, templateId: u.templateId, position: clone(u.position) as GridTileV11 | null,
            })),
            ...(config?.reserve || []).map(u => ({ ...u, position: null as GridTileV11 | null })),
        ];
        for (const entry of entries) {
            const template = this.template(entry.templateId);
            const skills: (string | null)[] = (this.hasFormalLoadout(template)
                ? (this.scenario.units.find(u=>u.instanceId===entry.instanceId)?.equippedSkillIds ?? template.equippedSkillIds ?? [])
                : template.skillIds).slice(0, this.skillSlots);
            while (skills.length < this.skillSlots) skills.push(null);
            this.heroes.set(entry.instanceId, { ...entry, skills });
        }
        if (saved) this.load(saved);
    }
    /** Older Ravenholdt M1 fixtures predate explicit skill slots; preserve their legacy paths. */
    private hasFormalLoadout(template: BattleContentPackV11['units'][number]): boolean {
        return !!this.pack.ravenholdtProfile && template.skillSlotCapacity !== undefined;
    }
    private template(id: string): BattleContentPackV11['units'][number] {
        const found = this.pack.units.find(u => u.id === id);
        if (!found) throw Error('unknown hero template');
        return found;
    }
    list(): readonly DeploymentHeroV11[] { return clone([...this.heroes.values()]); }
    get(id: string): DeploymentHeroV11 {
        const found = this.heroes.get(id);
        if (!found) throw Error('unknown deployment hero: ' + id);
        return clone(found);
    }
    getAvailableSkills(id: string): readonly SkillDefinitionV11[] {
        const hero = this.get(id), template = this.template(hero.templateId);
        return this.pack.skills.filter(skill => template.skillIds.includes(skill.id) && !hero.skills.includes(skill.id) &&
            (!this.hasFormalLoadout(template) || skill.id !== template.basicAttackSkillId));
    }
    /** Drag a roster or field hero onto a valid tile; an occupant goes to the bench.
     * Two already-deployed heroes swap their positions. */
    place(id: string, position: GridTileV11): void {
        const hero = this.get(id);
        if (!this.allowedTiles.some(tile => key(tile) === key(position))) throw Error('not_deployment_tile');
        const occupiedByEnemy = this.scenario.units.some(u => (u.teamId !== this.teamId || this.scenario.storyRules?.fixedUnitIds.includes(u.instanceId)) && !this.scenario.storyRules?.dormantUnitIds.includes(u.instanceId) && key(u.position) === key(position));
        if (occupiedByEnemy || (this.scenario.interactables || []).some(o => key(o.position) === key(position)))
            throw Error('deployment_tile_occupied_by_enemy_or_object');
        const target = [...this.heroes.values()].find(u => u.position && key(u.position) === key(position));
        if (hero.position && key(hero.position) === key(position)) return;
        if (!hero.position && !target && this.list().filter(u => u.position).length >= this.maxUnits) {
            throw Error('deployment_capacity');
        }
        if (target) this.heroes.set(target.instanceId, { ...target, position: hero.position ? clone(hero.position) : null });
        this.heroes.set(id, { ...hero, position: clone(position) });
    }
    bench(id: string): void { const hero = this.get(id); this.heroes.set(id, { ...hero, position: null }); }
    /** Source is a skill library card or another equipped slot. Invalid drops are atomic. */
    equip(id: string, skillId: string, slot: number): void {
        const hero = this.get(id), template = this.template(hero.templateId);
        if (!Number.isSafeInteger(slot) || slot < 0 || slot >= this.skillSlots) throw Error('invalid_skill_slot');
        if (!template.skillIds.includes(skillId) ||
            (this.hasFormalLoadout(template) && skillId === template.basicAttackSkillId))
            throw Error('skill_not_available');
        if (this.hasFormalLoadout(template) && slot >= template.skillSlotCapacity!) throw Error('locked_skill_slot');
        const skills = [...hero.skills];
        const oldSlot = skills.indexOf(skillId);
        if (oldSlot >= 0 && oldSlot !== slot) skills[oldSlot] = skills[slot];
        skills[slot] = skillId;
        this.heroes.set(id, { ...hero, skills });
    }
    unequip(id: string, slot: number): void {
        const hero = this.get(id);
        if (!Number.isSafeInteger(slot) || slot < 0 || slot >= this.skillSlots) throw Error('invalid_skill_slot');
        const skills = [...hero.skills]; skills[slot] = null;
        this.heroes.set(id, { ...hero, skills });
    }
    save(): DeploymentSaveV11 { return { heroes: this.list() }; }
    load(saved: DeploymentSaveV11): void {
        if (!saved || !Array.isArray(saved.heroes) || saved.heroes.length !== this.heroes.size) throw Error('invalid_deployment_save');
        const copy = new DeploymentSessionV11(this.pack, this.scenario.id, this.teamId);
        const known = new Set<string>();
        for (const row of saved.heroes) {
            const original = copy.get(row.instanceId);
            if (known.has(row.instanceId) || row.templateId !== original.templateId ||
                !Array.isArray(row.skills) || row.skills.length !== this.skillSlots) throw Error('invalid_deployment_hero');
            known.add(row.instanceId);
            copy.bench(row.instanceId);
        }
        for (const row of saved.heroes) {
            const equipped = new Set<string>();
            for (let slot = 0; slot < row.skills.length; slot++) {
                const id = row.skills[slot];
                if (id === null) continue;
                if (typeof id !== 'string' || equipped.has(id)) throw Error('duplicate_or_invalid_skill');
                equipped.add(id);
            }
            const template = this.template(row.templateId);
            // DEV9 candidate: a persisted slot must obey the same position lock as equip().
            // Counting non-null entries alone permits a skill in the locked third slot.
            if (this.pack.ravenholdtProfile?.id === 'ravenholdt-v35-dev9' &&
                this.hasFormalLoadout(template) && row.skills.some((id: string | null, slot: number) => id !== null && slot >= template.skillSlotCapacity!))
                throw Error('locked_skill_slot');
            if (row.skills.some((id: string | null) => id !== null &&
                (!template.skillIds.includes(id) ||
                 (this.hasFormalLoadout(template) && id === template.basicAttackSkillId)))) throw Error('unowned_skill');
            copy.heroes.set(row.instanceId, { ...copy.get(row.instanceId), skills: [...row.skills] });
        }
        for (const row of saved.heroes) if (row.position) copy.place(row.instanceId, row.position);
        if ((!known.size&&!this.scenario.storyRules) || copy.list().filter(u => u.position).length > this.maxUnits) throw Error('invalid_deployment_count');
        this.heroes.clear(); for (const hero of copy.list()) this.heroes.set(hero.instanceId, hero);
    }
    get fixedCombatantCount():number{return this.scenario.storyRules?.fixedUnitIds.filter(id=>this.scenario.units.some(u=>u.instanceId===id&&u.teamId===this.teamId)&&!this.scenario.storyRules?.nonCombatantIds.includes(id)&&!this.scenario.storyRules?.dormantUnitIds.includes(id)).length||0;}
    canStart():boolean{const count=this.list().filter(u=>u.position).length;return count+this.fixedCombatantCount>=2&&count<=this.maxUnits;}
    /** Per-instance cloned templates enforce equipped skills at the authoritative cast boundary. */
    buildBattlePack(): BattleContentPackV11 {
        const deployed = this.list().filter(u => u.position);
        if (deployed.length + this.fixedCombatantCount < 2) throw Error('deployment_requires_two_heroes');
        if (deployed.length > this.maxUnits) throw Error('deployment_capacity');
        const templates = [...this.pack.units];
        const scenario = clone(this.scenario);
        // Preparation metadata is not part of the committed scenario: reserve IDs may now be deployed.
        (scenario as { deployment?: ScenarioDefinitionV11['deployment'] }).deployment = undefined;
        const units = [...scenario.units.filter(u => u.teamId !== this.teamId || scenario.storyRules?.fixedUnitIds.includes(u.instanceId))];
        for (const hero of deployed) {
            const original = this.template(hero.templateId);
            const templateId = original.id + '__loadout__' + hero.instanceId;
            const skills = hero.skills.filter((id): id is string => id !== null);
            const formal = this.hasFormalLoadout(original);
            if (formal && skills.length > original.skillSlotCapacity!) throw Error('too_many_equipped_skills');
            // RH: retain all unlocked skills; the 2/3 slot battle loadout is a separate
            // per-instance snapshot field. Basic attacks never occupy an equipped slot.
            templates.push({ ...clone(original), id: templateId,
                skillIds: formal ? original.skillIds : skills,
                ...(formal ? { equippedSkillIds: skills } : {}) });
            const initial = scenario.units.find(u => u.instanceId === hero.instanceId);
            units.push({ instanceId: hero.instanceId, templateId, teamId: this.teamId,
                position: clone(hero.position!), ...(initial?.hp !== undefined ? { hp: initial.hp } : {}),
                ...(formal ? { equippedSkillIds: skills } : {}) });
        }
        if(scenario.storyRules){
            const present=new Set(units.map(u=>u.instanceId));
            scenario.storyRules.events=scenario.storyRules.events.filter(e=>!('unitId'in e.when)||present.has(e.when.unitId)).map(e=>e.bubbleUnitId&&!present.has(e.bubbleUnitId)?{...e,bubbleUnitId:undefined}:e);
        }
        const updated = { ...clone(this.pack), units: templates, scenarios: this.pack.scenarios.map(s => s.id !== scenario.id
            ? clone(s) : { ...scenario, units, equipment: scenario.equipment.filter(e => units.some(u => u.instanceId === e.unitId)) }) };
        // An equipped basic attack may be absent. Remove its declaration in the cloned template.
        for (const template of templates) if (!this.hasFormalLoadout(template) &&
            template.id.includes('__loadout__') && template.basicAttackSkillId &&
            !template.skillIds.includes(template.basicAttackSkillId)) {
            (template as { basicAttackSkillId?: string }).basicAttackSkillId = undefined;
        }
        return parseBattleContentPackV11(updated);
    }
}
