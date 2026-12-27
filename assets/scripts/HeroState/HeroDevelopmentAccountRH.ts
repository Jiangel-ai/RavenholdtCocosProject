/** Offline demo account: atomic roster + account-owned inventory (one serialized write).
 * Online clients must use authenticated server grants/consumption; never invoke seedDemo online.
 */
import {GlobalHeroRosterRH, emptyGlobalHeroSnapshotRH, makeOwnedHeroRH,validateGlobalHeroSnapshotRH} from './GlobalHeroStateRH';
import type {GlobalHeroRH,GlobalHeroSnapshotRH} from './GlobalHeroStateRH';
import type {HeroGrowthPackRH} from '../Battle/Engine/V11/HeroGrowthResolver';
import type {BattleContentPackV11} from '../Battle/Engine/V11/Contracts';
import type {InventoryStorage} from '../Inventory/InventoryPersistence';
import {HeroRosterStorageRH} from './HeroRosterStorageRH';
import {DEMO_EQUIPMENT_GRANTS_RH,equipmentTemplateRH,equipmentConflictsRH,equipmentGrowthLineRH,equipmentAllowsHeroRH,equipmentEnhancementCapRH,equipmentQualityRH} from './EquipmentCatalogRH';
import type {OwnedEquipmentRH,EquipmentQualityRH} from './EquipmentCatalogRH';
export const BIG_EXP_ITEM_ID='rh.consumable.ember_soul_essence_large';
export const BIG_EXP_ITEM_NAME='烬魂精露·大';
export const BIG_EXP_ITEM_VALUE=100;
export const BIG_EXP_ITEM_START_COUNT=100;
export const DEMO_ACCOUNT_KEY='ravenholdt.dev.heroAccount.v1';
export const LEGACY_ROSTER_KEY='ravenholdt.dev.globalHeroes.v1';
export const HERO_MAX_LEVEL=65;
/** Hero-specific, non-equipment ascension materials. The first four SRs have no
 * approved universal drop table; only Lorn receives a development grant. */
export const HERO_STAR_FRAGMENT_ID_RH='rh.material.soulfeather.lorn';
export const HERO_STAR_FRAGMENT_NAME_RH='洛恩·英魂铭羽';
export const HERO_STAR_FRAGMENT_START_RH=180;
export const HERO_STAR_COST_RH:Readonly<Record<number,number>>={3:60,4:120,5:180};
export function requiredHeroStarFragmentsRH(heroId:string,star:number):number|null {
    if(heroId!=='lorn'||!Number.isSafeInteger(star)||star<3||star>6)return null;
    return HERO_STAR_COST_RH[star]??null;
}

export const requiredHeroExpRH=(level:number):number=>{
    if(!Number.isSafeInteger(level)||level<1||level>HERO_MAX_LEVEL)throw Error('INVALID_LEVEL');
    return level===HERO_MAX_LEVEL ? 0 : 100+(level-1)*50;
};
export const approvedHeroExperienceCurveRH=()=>({requiredPerLevel:Array.from({length:64},(_,i)=>100+i*50)});
export interface HeroDemoAccountSaveRH {
    readonly version:1;
    readonly seeded:boolean;
    readonly roster:GlobalHeroSnapshotRH;
    readonly inventory:Readonly<Record<string,number>>;
    readonly equipment?:readonly OwnedEquipmentRH[];
    readonly equipmentSeeded?:boolean;
    /** Existing M3-9 saves receive the fragment grant exactly once. */
    readonly starFragmentSeeded?:boolean;
}
export interface HeroStarUpgradeResultRH {
    readonly instanceId:string;readonly oldStar:number;readonly newStar:number;
    readonly consumed:number;readonly remaining:number;
}
export interface ExpPotionResultRH { readonly instanceId:string;readonly oldLevel:number;readonly newLevel:number;
    readonly oldExp:number;readonly newExp:number;readonly used:number;readonly remaining:number; }
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v)) as T;
const validInt=(v:unknown)=>Number.isSafeInteger(v)&&(v as number)>=0;
function validated(data:HeroDemoAccountSaveRH):HeroDemoAccountSaveRH {
    if(!data||data.version!==1||typeof data.seeded!=='boolean'||!data.inventory||
        Array.isArray(data.inventory)||typeof data.inventory!=='object')throw Error('INVALID_DEMO_ACCOUNT');
    for(const [id,count] of Object.entries(data.inventory)) if(!/^[a-z0-9_.-]{1,100}$/i.test(id)||!validInt(count))throw Error('INVALID_INVENTORY');
    const roster=validateGlobalHeroSnapshotRH(data.roster);
    const equipment=[...(data.equipment||[])];
    const ids=new Set<string>();
    for(const item of equipment){
        if(!item || typeof item.instanceId!=='string' || !/^[A-Za-z0-9_.:-]{1,96}$/.test(item.instanceId) ||
           ids.has(item.instanceId) || !Number.isSafeInteger(item.level)||item.level!==1 ||
           !Number.isSafeInteger(item.enhancementLevel)||item.enhancementLevel<0||item.enhancementLevel>equipmentEnhancementCapRH(item) ||
           (item.equippedHeroId!==null && (typeof item.equippedHeroId!=='string'||
            !roster.heroes.some(h=>h.instanceId===item.equippedHeroId)))) throw Error('INVALID_EQUIPMENT_INSTANCE');
        ids.add(item.instanceId);
        equipmentQualityRH(item);
        const template=equipmentTemplateRH(item.templateId);
        if(item.equippedHeroId){
            const hero=roster.heroes.find(h=>h.instanceId===item.equippedHeroId)!;
            if(!equipmentAllowsHeroRH(template,hero.build.heroId))throw Error('EQUIPMENT_CLASS_MISMATCH');
            const line=hero.build.equipment?.find(eq=>eq.id===item.instanceId);
            if(!line || JSON.stringify(line)!==JSON.stringify(equipmentGrowthLineRH(item)))throw Error('EQUIPMENT_BUILD_DESYNC');
        }
    }
    for(const hero of roster.heroes){
        const worn=equipment.filter(x=>x.equippedHeroId===hero.instanceId);
        const lines=(hero.build.equipment||[]).filter(x=>ids.has(x.id));
        if(lines.length!==worn.length ||
            worn.some(item=>lines.filter(line=>line.id===item.instanceId &&
                JSON.stringify(line)===JSON.stringify(equipmentGrowthLineRH(item))).length!==1))
            throw Error('EQUIPMENT_BUILD_DESYNC');
        for(let i=0;i<worn.length;i++)for(let j=i+1;j<worn.length;j++)
            if(equipmentConflictsRH(equipmentTemplateRH(worn[i].templateId),equipmentTemplateRH(worn[j].templateId)))
                throw Error('EQUIPMENT_SLOT_CONFLICT');
    }
    return clone({...data,roster,equipment:equipment.map(e=>({...e,quality:equipmentQualityRH(e)})),
        equipmentSeeded:data.equipmentSeeded===true,starFragmentSeeded:data.starFragmentSeeded===true});
}
export class HeroDevelopmentAccountRH {
    constructor(private readonly store:InventoryStorage,
        private readonly accountKey=DEMO_ACCOUNT_KEY,private readonly legacyKey=LEGACY_ROSTER_KEY){}
    private load():HeroDemoAccountSaveRH {
        const raw=this.store.read(this.accountKey);
        if(raw!==null)return validated(JSON.parse(raw) as HeroDemoAccountSaveRH);
        const old=this.store.read(this.legacyKey);
        const roster=old?validateGlobalHeroSnapshotRH(JSON.parse(old) as GlobalHeroSnapshotRH):emptyGlobalHeroSnapshotRH();
        return validated({version:1,seeded:false,roster,inventory:{},equipment:[],equipmentSeeded:false});
    }
    snapshot():HeroDemoAccountSaveRH{return this.load();}
    quantity(itemId=BIG_EXP_ITEM_ID):number{return this.load().inventory[itemId]||0;}
    equipmentItems():readonly OwnedEquipmentRH[]{return clone(this.load().equipment||[]);}
    private save(next:HeroDemoAccountSaveRH):void {
        const value=validated(next);
        // Account key is the sole source of truth; legacy key mirrors for older V11 scene tests.
        this.store.write(this.accountKey,JSON.stringify(value));
        this.store.write(this.legacyKey,JSON.stringify(value.roster));
    }
    /** Never re-grants on repeated panel openings, resumes, or item depletion. */
    seedDemo(growth:HeroGrowthPackRH,pack:BattleContentPackV11):void {
        const previous=this.load();
        if(previous.seeded){this.seedDemoEquipment();this.seedDemoStarFragments();return;}
        if(previous.roster.activeBattle)throw Error('BATTLE_ROSTER_LOCKED');
        const roster=new GlobalHeroRosterRH(previous.roster);
        for(const id of ['lorn','kai','veil','elia']) {
            if(!growth.heroes.some(h=>h.id===id))throw Error('DEMO_HERO_NOT_IN_GROWTH:'+id);
            if(previous.roster.heroes.some(h=>h.build.heroId===id))continue;
            const unit=pack.units.find(u=>u.id==='rh.'+id);
            if(!unit)throw Error('DEMO_HERO_TEMPLATE_MISSING:'+id);
            const scenario=pack.scenarios[0];
            const named=scenario.units.find(u=>u.templateId===unit.id) ||
                scenario.deployment?.reserve?.find(u=>u.templateId===unit.id);
            const instanceId=named?.instanceId || 'rh.'+id+'.demo';
            roster.grantOwnedHero(makeOwnedHeroRH(instanceId,{heroId:id,star:3,level:1},
                unit.skillIds.filter(skillId=>skillId!==unit.basicAttackSkillId),unit.equippedSkillIds||[],2));
        }
        this.save({version:1,seeded:true,roster:roster.snapshot(),
            inventory:{...previous.inventory,[BIG_EXP_ITEM_ID]:
                (previous.inventory[BIG_EXP_ITEM_ID]||0)+BIG_EXP_ITEM_START_COUNT}});
        this.seedDemoEquipment();
        this.seedDemoStarFragments();
    }
    /** Once per test account; migration-safe for existing M3 saves. */
    private seedDemoEquipment():void {
        const current=this.load();if(current.equipmentSeeded)return;
        // An unfinished battle freezes combat loadouts. Defer the equipment
        // demo grant rather than preventing the hero/bag screen from opening.
        if(current.roster.activeBattle)return;
        const prior=new Set((current.equipment||[]).map(e=>e.instanceId));
        const grants:OwnedEquipmentRH[]=DEMO_EQUIPMENT_GRANTS_RH
            .filter(x=>!prior.has(x.instanceId))
            .map(x=>({instanceId:x.instanceId,templateId:x.templateId,level:1,
                enhancementLevel:0,quality:'legendary',equippedHeroId:null}));
        this.save({...current,equipmentSeeded:true,equipment:[...(current.equipment||[]),...grants]});
    }
    /** M3-12: grant the one-time offline inventory migration even while a
     * frozen battle lease exists. This changes neither the combat hero copy nor
     * the loadout; denying the grant previously stranded old accounts at zero. */
    private seedDemoStarFragments():void {
        const current=this.load();
        if(current.starFragmentSeeded)return;
        if(!current.roster.heroes.some(h=>h.build.heroId==='lorn'))return;
        this.save({...current,starFragmentSeeded:true,inventory:{...current.inventory,
            [HERO_STAR_FRAGMENT_ID_RH]:(current.inventory[HERO_STAR_FRAGMENT_ID_RH]||0)+HERO_STAR_FRAGMENT_START_RH}});
    }
    /** Only our offline story-development battle IDs can be abandoned here.
     * Expedition and server-owned leases are never cleared by this UI. */
    pendingUnfinishedDemoBattle():{battleId:string;scenarioId:string}|null {
        const lease=this.load().roster.activeBattle;
        return lease&&lease.mode==='story'&&lease.battleId.startsWith('rh.dev.battle.')
            ?{battleId:lease.battleId,scenarioId:lease.scenarioId}:null;
    }
    /** Explicitly forfeit an unfinished offline test battle: no XP, rewards,
     * wounds or star progression are awarded. The old battle lease is released
     * atomically with the roster; a failed save leaves the lease intact. */
    abandonUnfinishedDemoBattle():string {
        const current=this.load(),lease=current.roster.activeBattle;
        if(!lease||lease.mode!=='story'||!lease.battleId.startsWith('rh.dev.battle.'))
            throw Error('NO_ABANDONABLE_DEMO_BATTLE');
        const roster=new GlobalHeroRosterRH(current.roster);
        roster.abortBattle(lease.battleId);
        this.save({...current,roster:roster.snapshot()});
        // Deferred starter equipment can now be granted without changing a
        // frozen combat build. Fragment grants remain one-time only.
        this.seedDemoEquipment();
        this.seedDemoStarFragments();
        return lease.battleId;
    }
    /** One offline transaction: validate owned fragments, advance the authored
     * star template and deduct currency. No online client-side star grants. */
    upgradeHeroStarForTest(instanceId:string):HeroStarUpgradeResultRH {
        const current=this.load();
        if(current.roster.activeBattle)throw Error('BATTLE_BUILD_LOCKED');
        const roster=new GlobalHeroRosterRH(current.roster);
        const hero=roster.get(instanceId);
        const cost=requiredHeroStarFragmentsRH(hero.build.heroId,hero.build.star);
        if(cost===null)throw Error(hero.build.star>=6?'HERO_STAR_MAX':'STAR_RULE_NOT_APPROVED');
        const available=current.inventory[HERO_STAR_FRAGMENT_ID_RH]||0;
        if(available<cost)throw Error('INSUFFICIENT_STAR_FRAGMENTS');
        roster.updateBuild(instanceId,{...hero.build,star:hero.build.star+1});
        this.save({...current,roster:roster.snapshot(),inventory:{...current.inventory,
            [HERO_STAR_FRAGMENT_ID_RH]:available-cost}});
        return {instanceId,oldStar:hero.build.star,newStar:hero.build.star+1,
            consumed:cost,remaining:available-cost};
    }
    /** Authorized offline test grant; duplicate templates create separate owned entities.
     * Online item drops must be granted by a server transaction, not this API. */
    grantEquipmentForTest(instanceId:string,templateId:string,quality:EquipmentQualityRH='legendary'):void {
        if(!/^[A-Za-z0-9_.:-]{1,96}$/.test(instanceId))throw Error('INVALID_EQUIPMENT_INSTANCE_ID');
        equipmentTemplateRH(templateId);
        const current=this.load();if(current.roster.activeBattle)throw Error('BATTLE_BUILD_LOCKED');
        if((current.equipment||[]).some(e=>e.instanceId===instanceId))throw Error('EQUIPMENT_ALREADY_OWNED');
        const added:OwnedEquipmentRH={instanceId,templateId,level:1,enhancementLevel:0,quality,equippedHeroId:null};
        this.save({...current,equipment:[...(current.equipment||[]),added]});
    }
    /** All loadout operations update bag ownership + hero combat build in one account document. */
    private changeEquipment(nextItems:readonly OwnedEquipmentRH[],current:HeroDemoAccountSaveRH):void {
        const roster=new GlobalHeroRosterRH(current.roster);
        for(const hero of current.roster.heroes){
            const items=nextItems.filter(e=>e.equippedHeroId===hero.instanceId);
            const oldItems=(current.equipment||[]).filter(e=>e.equippedHeroId===hero.instanceId);
            if(JSON.stringify(items)===JSON.stringify(oldItems))continue;
            // Keep non-inventory legacy equipment lines untouched if present.
            const instanceIds=new Set((current.equipment||[]).map(e=>e.instanceId));
            const existing=(hero.build.equipment||[]).filter(e=>!instanceIds.has(e.id));
            roster.updateBuild(hero.instanceId,{...hero.build,equipment:[...existing,...items.map(equipmentGrowthLineRH)]});
        }
        this.save({...current,equipment:[...nextItems],roster:roster.snapshot()});
    }
    equipEquipment(itemInstanceId:string,heroInstanceId:string):void {
        const current=this.load();if(current.roster.activeBattle)throw Error('BATTLE_LOADOUT_LOCKED');
        const chosen=(current.equipment||[]).find(x=>x.instanceId===itemInstanceId);
        const hero=current.roster.heroes.find(x=>x.instanceId===heroInstanceId);
        if(!chosen)throw Error('EQUIPMENT_NOT_OWNED');
        if(!hero)throw Error('HERO_NOT_OWNED');
        if(chosen.equippedHeroId&&chosen.equippedHeroId!==heroInstanceId)throw Error('EQUIPMENT_WORN_BY_OTHER_HERO');
        const template=equipmentTemplateRH(chosen.templateId);
        if(!equipmentAllowsHeroRH(template,hero.build.heroId))throw Error('EQUIPMENT_CLASS_MISMATCH');
        const next=(current.equipment||[]).map(e=>e.instanceId===chosen.instanceId?
            {...e,equippedHeroId:heroInstanceId}:
            e.equippedHeroId===heroInstanceId &&
                equipmentConflictsRH(template,equipmentTemplateRH(e.templateId))?
                {...e,equippedHeroId:null}:e);
        this.changeEquipment(next,current);
    }
    unequipEquipment(itemInstanceId:string):void {
        const current=this.load();if(current.roster.activeBattle)throw Error('BATTLE_LOADOUT_LOCKED');
        const chosen=(current.equipment||[]).find(x=>x.instanceId===itemInstanceId);
        if(!chosen)throw Error('EQUIPMENT_NOT_OWNED');
        if(!chosen.equippedHeroId)return;
        this.changeEquipment((current.equipment||[]).map(e=>e.instanceId===itemInstanceId?
            {...e,equippedHeroId:null}:e),current);
    }
    /** Explicit offline-only testing operation: no upgrade material cost is designed yet. */
    enhanceEquipmentForTest(itemInstanceId:string):void {
        const current=this.load();if(current.roster.activeBattle)throw Error('BATTLE_LOADOUT_LOCKED');
        const item=(current.equipment||[]).find(x=>x.instanceId===itemInstanceId);
        if(!item)throw Error('EQUIPMENT_NOT_OWNED');
        if(!equipmentTemplateRH(item.templateId).approvedStats)throw Error('ENHANCEMENT_STATS_PENDING_APPROVAL');
        if(equipmentQualityRH(item)!=='legendary')throw Error('QUALITY_STATS_PENDING_APPROVAL');
        if(item.enhancementLevel>=equipmentEnhancementCapRH(item))throw Error('EQUIPMENT_ENHANCEMENT_MAX');
        const next=(current.equipment||[]).map(e=>e.instanceId===itemInstanceId?
            {...e,enhancementLevel:e.enhancementLevel+1}:e);
        this.changeEquipment(next,current);
    }
    /** Equipment is not a stackable consumable: each instance has its own ID. */
    setHeroSkills(heroInstanceId:string,skillIds:readonly string[]):void {
        const current=this.load();if(current.roster.activeBattle)throw Error('BATTLE_LOADOUT_LOCKED');
        const roster=new GlobalHeroRosterRH(current.roster);
        roster.equipSkillIds(heroInstanceId,skillIds);
        this.save({...current,roster:roster.snapshot()});
    }
    /** The existing battle bridge continues to use HeroRosterStorageRH; its adapter
     * reads/writes the roster portion of the same account document. */
    rosterStorage():HeroRosterStorageRH {
        return new HeroRosterStorageRH({
            read:()=>JSON.stringify(this.load().roster),
            write:(_key,value)=>{
                const staged=validateGlobalHeroSnapshotRH(JSON.parse(value) as GlobalHeroSnapshotRH);
                const current=this.load();this.save({...current,roster:staged});
            }
        },this.legacyKey);
    }
    /** UI-only offline/development action; not an authenticated server grant. */
    useBigExperiencePotion(instanceId:string,count:number):ExpPotionResultRH {
        if(!Number.isSafeInteger(count)||count<1)throw Error('INVALID_POTION_COUNT');
        const current=this.load();
        if(current.roster.activeBattle)throw Error('BATTLE_BUILD_LOCKED');
        const available=current.inventory[BIG_EXP_ITEM_ID]||0;
        if(count>available)throw Error('INSUFFICIENT_POTION');
        const roster=new GlobalHeroRosterRH(current.roster);
        const old=roster.get(instanceId);
        if(old.build.level===HERO_MAX_LEVEL)throw Error('HERO_LEVEL_MAX');
        const gained=count*BIG_EXP_ITEM_VALUE;
        if(!Number.isSafeInteger(gained))throw Error('XP_OVERFLOW');
        roster.gainOfflineItemExperience(instanceId,gained,approvedHeroExperienceCurveRH());
        const next=roster.get(instanceId);
        this.save({...current,roster:roster.snapshot(),
            inventory:{...current.inventory,[BIG_EXP_ITEM_ID]:available-count}});
        return {instanceId,oldLevel:old.build.level,newLevel:next.build.level,oldExp:old.experience,
            newExp:next.experience,used:count,remaining:available-count};
    }
}
