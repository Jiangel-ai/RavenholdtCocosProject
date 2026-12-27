import type { UnitDefinitionV11, TagGroupRegistrationV11 } from './Contracts';

export interface TagValueV11 { readonly id: string; readonly name: string; readonly order?: number }
export interface TagGroupV11 { readonly id: string; readonly name: string; readonly values: readonly TagValueV11[] }
export type UnitTagResolverV11 = (unit: UnitDefinitionV11) => readonly string[];

/** Explicit registration with pure resolvers. No hard-coded filter groups in the Cocos view. */
export class TagRegistryV11 {
    private readonly groups = new Map<string, TagGroupV11>();
    private readonly resolvers = new Map<string, UnitTagResolverV11>();
    register(group: TagGroupV11, resolver: UnitTagResolverV11): this {
        if (!group.id || this.groups.has(group.id) || !group.values.length ||
            new Set(group.values.map(v => v.id)).size !== group.values.length)
            throw Error('invalid_tag_group:' + group.id);
        this.groups.set(group.id, group); this.resolvers.set(group.id, resolver);
        return this;
    }
    listGroups(): readonly TagGroupV11[] { return [...this.groups.values()]; }
    values(unit: UnitDefinitionV11, groupId: string): readonly string[] {
        const resolver = this.resolvers.get(groupId);
        if (!resolver) throw Error('unknown_tag_group:' + groupId);
        return resolver(unit).filter(id => this.groups.get(groupId)!.values.some(v => v.id === id));
    }
    /** OR within each group, AND across groups. Empty selection means unrestricted. */
    matches(unit: UnitDefinitionV11, filters: Readonly<Record<string, readonly string[]>>): boolean {
        return Object.entries(filters).every(([groupId, selected]) =>
            selected.length === 0 || this.values(unit, groupId).some(id => selected.includes(id)));
    }
}

export function createTacticalTagRegistryV11(extraGroups: readonly TagGroupRegistrationV11[] = []): TagRegistryV11 {
    const registry = new TagRegistryV11()
        .register({ id: 'profession', name: '职业', values: [
            { id: 'guardian', name: '守卫' }, { id: 'mage', name: '法师' },
            { id: 'warrior', name: '战士' }, { id: 'priest', name: '祭司' },
        ] }, u => u.professionId ? [u.professionId] : [])
        .register({ id: 'gender', name: '性别', values: [
            { id: 'male', name: '男' }, { id: 'female', name: '女' }, { id: 'other', name: '其他' },
        ] }, u => u.genderId ? [u.genderId] : [])
        .register({ id: 'element', name: '元素', values: [
            { id: 'holy', name: '圣光' }, { id: 'fire', name: '火' },
            { id: 'blood', name: '血' }, { id: 'abyss', name: '深渊' },
            { id: 'bone', name: '白骨' }, { id: 'none', name: '无元素' },
        ] }, u => [u.baseElement || 'none']);
    for (const group of extraGroups) {
        const resolver: UnitTagResolverV11 = unit => {
            if (group.source === 'baseElement') return [unit.baseElement || 'none'];
            if (group.source === 'professionId') return unit.professionId ? [unit.professionId] : [];
            if (group.source === 'genderId') return unit.genderId ? [unit.genderId] : [];
            return unit.tags || [];
        };
        registry.register(group, resolver);
    }
    return registry;
}
