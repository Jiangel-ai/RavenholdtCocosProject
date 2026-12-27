import { Node, UITransform, Sprite, SpriteFrame, resources } from 'cc';
import type { SkillPresentationProfile } from './SkillPresentationRegistry';
const ROOT='ravenholdt/battle-art/';
const artBaseId=(templateId:string):string=>templateId.split(/__story__|__loadout__/)[0];
export const heroArtId=(templateId:string):string|null=> /^rh\.(lorn|elia|kai|veil)$/.test(artBaseId(templateId))?artBaseId(templateId).slice(3):null;
/** DEV1207: explicit presentation-only bindings. No template IDs are invented from art IDs.
 * The approved visual aliases are independent from authority templates; Creator metadata is present. Runtime still verifies every loaded part and falls back on failure. */
export interface NewActorArtBinding {
    readonly templateId:string; readonly actorId:string; readonly initialFacing:1|-1;
    readonly conceptApproved:true; readonly visualApproved:true; readonly creatorImported:true; // Existing Creator import metadata; not a new live import test.
    /** Independent sign-off for death grounding; absent means original poses. */
    readonly deathGroundingApproved?:true;
}
export const NEW_ACTOR_ART_IDS:readonly string[]=Object.freeze(["eli", "hector", "marena", "marlow", "serin", "severin", "greymoor", "morn", "salvager_wanderer", "greycrest_guard", "greycrest_surveyor", "ravenholdt_guard", "greymoor_infantry", "greymoor_crossbow", "sanctum_knight", "sanctum_healer", "sanctum_examiner", "crimson_duelist", "crimson_sealer", "crimson_executor", "ember_axe_hunter", "ember_marksman", "ember_technician", "ossuary_scholar", "ossuary_physician", "ossuary_sentinel", "abyss_researcher", "abyss_altered"]);
export const NEW_ACTOR_ART_BINDINGS:readonly NewActorArtBinding[]=Object.freeze([{"templateId":"rh.actor.eli","actorId":"eli","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.hector","actorId":"hector","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.marena","actorId":"marena","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.marlow","actorId":"marlow","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.serin","actorId":"serin","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.severin","actorId":"severin","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.greymoor","actorId":"greymoor","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.morn","actorId":"morn","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.salvager_wanderer","actorId":"salvager_wanderer","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.greycrest_guard","actorId":"greycrest_guard","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.greycrest_surveyor","actorId":"greycrest_surveyor","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.ravenholdt_guard","actorId":"ravenholdt_guard","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.greymoor_infantry","actorId":"greymoor_infantry","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.greymoor_crossbow","actorId":"greymoor_crossbow","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.sanctum_knight","actorId":"sanctum_knight","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.sanctum_healer","actorId":"sanctum_healer","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.sanctum_examiner","actorId":"sanctum_examiner","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.crimson_duelist","actorId":"crimson_duelist","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.crimson_sealer","actorId":"crimson_sealer","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.crimson_executor","actorId":"crimson_executor","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.ember_axe_hunter","actorId":"ember_axe_hunter","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.ember_marksman","actorId":"ember_marksman","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.ember_technician","actorId":"ember_technician","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.ossuary_scholar","actorId":"ossuary_scholar","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.ossuary_physician","actorId":"ossuary_physician","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.ossuary_sentinel","actorId":"ossuary_sentinel","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.abyss_researcher","actorId":"abyss_researcher","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true},{"templateId":"rh.actor.abyss_altered","actorId":"abyss_altered","initialFacing":1,"conceptApproved":true,"visualApproved":true,"creatorImported":true}]);

const legacyArtIds=new Set(['rh.lorn','rh.elia','rh.kai','rh.veil','story.bandit','story.bandit.leader','story.s33.archer','story.s33.pursuer','story.driver']);
export function registeredActorArt(templateId:string,rows:readonly NewActorArtBinding[]=NEW_ACTOR_ART_BINDINGS):NewActorArtBinding|null {
    const base=artBaseId(templateId);
    // Offline story templates preserve their original stats/skills; only this suffix selects art.
    const alias=/__story__[^]*?__actor__([a-z][a-z0-9_]*)(?:__loadout__.*)?$/.exec(templateId);
    const lookup=alias?"rh.actor."+alias[1]:base;
    if(!alias&&legacyArtIds.has(base))return null;
    const matches=rows.filter(r=>r.templateId===lookup);
    if(matches.length!==1)return null;
    const r=matches[0];
    return /^[a-zA-Z0-9_.-]+$/.test(lookup)&&NEW_ACTOR_ART_IDS.includes(r.actorId)&&
        r.conceptApproved===true&&r.visualApproved===true&&r.creatorImported===true&&
        (r.initialFacing===1||r.initialFacing===-1)?r:null;
}
/** Visual-only lookup; story clone IDs retain the same identity as their source. */
export function unitActorArtId(templateId:string):string {
    const registered=registeredActorArt(templateId);if(registered)return registered.actorId;
    const hero=heroArtId(templateId); if(hero)return hero;
    switch(artBaseId(templateId)){
        case 'story.bandit.leader':return 'bandit_leader';
        case 'story.s33.archer':return 'archer';
        case 'story.s33.pursuer':return 'pursuer';
        case 'story.driver':return 'driver';
        default:return 'enemy';
    }
}
/** Only authored story roles have dedicated cutout rigs; unknown templates remain static. */
export function enemyCutoutId(templateId:string):string|null {
    return ['story.bandit','story.bandit.leader','story.s33.archer','story.s33.pursuer','story.driver'].includes(artBaseId(templateId))?unitActorArtId(templateId):null;
}
export function skillArtPaths(profile:SkillPresentationProfile, currentElement:string|null|undefined) {
    const candidate=profile.palette==='caster_effective'?currentElement:profile.palette;
    const element=['holy','blood','abyss','fire','bone'].includes(candidate??'')?candidate:'neutral';
    return {ground:ROOT+'ground/'+element,motif:profile.iconAsset};
}
/** The transparent draft artwork has feet at source y=232 and crown at y=25. */
export function actorArtGeometry(cell:number){const scale=cell*150/(128*207);return {size:256*scale, y:104*scale-cell*.16, footY:-cell*.16, headY:207*scale-cell*.16};}
type Frame=SpriteFrame & {addRef?():unknown;decRef?():unknown};
type Waiter={node:Node;apply:(frame:Frame)=>void};
type Entry={frame?:Frame;failed?:boolean;waiting:Waiter[];retained?:boolean};
/** One cache per view, with one outstanding load per path. No game writes; late callbacks never resurrect destroyed nodes. */
export class BattleArtCache {
    private alive=true;
    private entries=new Map<string,Entry>();
    mount(parent:Node,name:string,path:string,x:number,y:number,w:number,h:number,onReady?:()=>void,untrimmed=false):Node {
        const n=new Node(name);n.layer=parent.layer;parent.addChild(n);n.setPosition(x,y);
        const t=n.addComponent(UITransform);t.setContentSize(w,h);
        const apply=(frame:Frame)=>{if(!this.alive||!n.isValid||!parent.isValid)return;try{const sprite=n.addComponent(Sprite);sprite.sizeMode=Sprite.SizeMode.CUSTOM;if(untrimmed)(sprite as Sprite & {trim?:boolean}).trim=false;sprite.spriteFrame=frame;t.setContentSize(w,h);onReady?.();}catch{/* fallback stays */}};
        if(!this.alive)return n;
        let row=this.entries.get(path);
        if(row){if(row.frame)apply(row.frame);else if(!row.failed){row.waiting=row.waiting.filter(v=>v.node.isValid);row.waiting.push({node:n,apply});}return n;}
        row={waiting:[{node:n,apply}]};this.entries.set(path,row);const entry=row;
        try{resources.load(path+'/spriteFrame',SpriteFrame,(error,asset)=>{
            if(!this.alive||this.entries.get(path)!==entry||entry.frame||entry.failed)return;
            const frame=asset as Frame|null;
            if(error||!frame||!frame.originalSize?.width||!frame.originalSize?.height){entry.failed=true;entry.waiting=[];return;}
            try{if(frame.addRef&&frame.decRef){frame.addRef();entry.retained=true;}entry.frame=frame;const waiting=entry.waiting;entry.waiting=[];for(const w of waiting)if(w.node.isValid)w.apply(frame);}
            catch{entry.failed=true;entry.waiting=[];}
        });}catch{entry.failed=true;entry.waiting=[];}
        return n;
    }
    dispose():void{if(!this.alive)return;this.alive=false;for(const e of this.entries.values())if(e.retained){try{e.frame?.decRef?.();}catch{}}this.entries.clear();}
}
export const battleArtPath=(kind:string,id:string):string=>ROOT+kind+'/'+id;

/** Status icon describes the authored function, never changes status priority or effect rules. */
export function statusMotif(definition: {control?:unknown;countedProtection?:unknown;damageImmunity?:unknown;grantReactionIds?:readonly string[];dotSnapshot?:unknown;weaponAttackPenalty?:number;category?:string}|undefined):string {
    if(definition?.control)return 'chain';
    if(definition?.countedProtection||definition?.damageImmunity||definition?.grantReactionIds?.length)return 'shield';
    if(definition?.dotSnapshot)return 'drop';
    if(definition?.weaponAttackPenalty)return 'mirror';
    return definition?.category==='buff'?'rose':definition?.category==='debuff'?'branch':'cross';
}
