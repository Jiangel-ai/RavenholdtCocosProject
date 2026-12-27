/** Presentation data only; no combat rules or authority writes. */
import { BUNDLED_SKILL_PRESENTATION_CATALOG } from './GeneratedSkillPresentationCatalog';
export type MotionSemantic = 'cast' | 'attack' | 'attack_heavy' | 'hit' | 'hit_heavy' | 'move' | 'displaced' | 'guard' | 'reaction' | 'heal' | 'status' | 'death' | 'spawn' | 'withdraw' | 'interact' | 'none';
export type PresentationPalette = 'neutral' | 'caster_effective' | 'holy' | 'blood' | 'abyss' | 'fire' | 'bone';
export type ImpactStyle = 'generic' | 'blood_slash' | 'slash' | 'arrow' | 'arcane' | 'flame' | 'ward';
export interface SkillPresentationProfile {
    readonly id: string; readonly label: string; readonly kind: 'active' | 'passive';
    readonly iconGlyph: string; readonly iconAsset: string | null;
    readonly palette: PresentationPalette;
    readonly casterMotion: MotionSemantic; readonly targetMotion: MotionSemantic;
    readonly impactStyle: ImpactStyle; readonly castSeconds: number; readonly impactSeconds: number;
}
export const GENERIC_SKILL_PRESENTATION: SkillPresentationProfile = Object.freeze({
    id: 'skill.generic', label: '行动', kind: 'active', iconGlyph: '技', iconAsset: null, palette: 'neutral',
    casterMotion: 'cast', targetMotion: 'hit', impactStyle: 'generic', castSeconds: .24, impactSeconds: .16,
});
/** Ordinary attacks are not profession slots. Keep the existing 16-skill catalog intact. */
const BASIC_ATTACK_PRESENTATIONS:Readonly<Record<string,SkillPresentationProfile>>=Object.freeze(Object.fromEntries(
    ([['lorn','attack','slash'],['kai','attack','arrow'],['elia','cast','arcane'],['veil','cast','arcane']] as const).map(([hero,motion,style])=>{
        const id='rh.basic.'+hero;
        return [id,Object.freeze({...GENERIC_SKILL_PRESENTATION,id,label:'普通攻击',casterMotion:motion,impactStyle:style,palette:'caster_effective' as const})];
    })));
const STORY_ATTACK_PRESENTATIONS:Readonly<Record<string,SkillPresentationProfile>>=Object.freeze({
    'story.bandit.slash':Object.freeze({...GENERIC_SKILL_PRESENTATION,id:'story.bandit.slash',label:'斩击',casterMotion:'attack',impactStyle:'slash'}),
    'story.s33.arrow':Object.freeze({...GENERIC_SKILL_PRESENTATION,id:'story.s33.arrow',label:'射击',casterMotion:'attack',impactStyle:'arrow'}),
});
const motions = ['cast','attack','attack_heavy','hit','hit_heavy'];
const palettes = ['neutral','caster_effective','holy','blood','abyss','fire','bone'];
const styles = ['generic','blood_slash','slash','arrow','arcane','flame','ward'];
const fields = Object.keys(GENERIC_SKILL_PRESENTATION);
function object(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value); }
function text(value: unknown): value is string { return typeof value === 'string' && value.trim().length > 0; }
function oneOf(value: unknown, options: readonly string[]): boolean { return typeof value === 'string' && options.includes(value); }
function time(value: unknown): boolean { return typeof value === 'number' && Number.isFinite(value) && value >= .01 && value <= 5; }
function validate(bindings: unknown): Map<string, SkillPresentationProfile> {
    if (!object(bindings)) throw Error('INVALID_SKILL_PRESENTATION_BINDINGS');
    const result = new Map<string, SkillPresentationProfile>();
    for (const [id, value] of Object.entries(bindings)) {
        if (!/^[a-zA-Z0-9_.-]+$/.test(id) || !object(value) || Object.keys(value).some(k => !fields.includes(k)) ||
            !text(value.id) || !text(value.label) || !text(value.iconGlyph) || [...value.iconGlyph].length > 4 ||
            !(value.iconAsset === null || (text(value.iconAsset) && /^[a-zA-Z0-9_/-]+$/.test(value.iconAsset) && !value.iconAsset.startsWith('/'))) ||
            !oneOf(value.kind, ['active','passive']) || !oneOf(value.palette, palettes) ||
            !oneOf(value.casterMotion, motions) || !oneOf(value.targetMotion, motions) ||
            !oneOf(value.impactStyle, styles) || !time(value.castSeconds) || !time(value.impactSeconds))
            throw Error('INVALID_SKILL_PRESENTATION: ' + id);
        result.set(id, Object.freeze({ ...value }) as unknown as SkillPresentationProfile);
    }
    return result;
}
/** The validated bundled mirror is available synchronously before Cocos resource loading. */
export const PHASE3_SKILL_BINDINGS: Readonly<Record<string, SkillPresentationProfile>> = Object.freeze({
    'rh.lorn.road_sunder': Object.freeze({ ...BUNDLED_SKILL_PRESENTATION_CATALOG.profiles['rh.lorn.road_sunder'] }),
});
export class SkillPresentationRegistry {
    private profiles: Map<string, SkillPresentationProfile>;
    constructor(bindings: Readonly<Record<string, SkillPresentationProfile>> = BUNDLED_SKILL_PRESENTATION_CATALOG.profiles) {
        this.profiles = validate(bindings);
    }
    get size(): number { return this.profiles.size; }
    /** All-or-nothing resource override; invalid/missing resources retain the previous catalog. */
    replaceCatalog(data: unknown): boolean {
        try {
            if (!object(data) || data.schemaVersion !== 1 || Object.keys(data).some(k=>k !== 'schemaVersion' && k !== 'profiles')) return false;
            const next = validate(data.profiles);
            // Never let a partial/inadvertently empty override remove existing skill bindings.
            if ([...this.profiles.keys()].some(key=>!next.has(key))) return false;
            this.profiles = next; return true;
        } catch { return false; }
    }
    resolve(skillId?: string): SkillPresentationProfile {
        const counter=skillId?.match(/^rh\.react\.counter\.(lorn|kai|elia|veil)$/);
        if(counter)return Object.freeze({...BASIC_ATTACK_PRESENTATIONS['rh.basic.'+counter[1]],id:skillId!,label:'反击'});
        return (skillId && (this.profiles.get(skillId) || (Object.prototype.hasOwnProperty.call(STORY_ATTACK_PRESENTATIONS,skillId)?STORY_ATTACK_PRESENTATIONS[skillId]:undefined) || (Object.prototype.hasOwnProperty.call(BASIC_ATTACK_PRESENTATIONS,skillId)?BASIC_ATTACK_PRESENTATIONS[skillId]:undefined))) || GENERIC_SKILL_PRESENTATION;
    }
}
