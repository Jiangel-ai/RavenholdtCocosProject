import type {BattleContentPackV11} from '../Battle/Engine/V11/Contracts';
import type {HeroGrowthPackRH} from '../Battle/Engine/V11/HeroGrowthResolver';
import {parseBattleContentPackV11} from '../Battle/Engine/V11/ContentValidator';
import {assembleBattleBuildsRH} from '../Battle/Engine/V11/HeroBattleAssemblerRH';
import type {AssembledBattleRH,BattleHeroEntryRH} from '../Battle/Engine/V11/HeroBattleAssemblerRH';
import {GlobalHeroRosterRH} from './GlobalHeroStateRH';
import type {BeginHeroBattleRH,GlobalBattleLeaseRH,AuthoritativeHeroBattleResultRH,HeroExperienceCurveRH} from './GlobalHeroStateRH';

/** Create a new battle content pack using committed roster copies (not a reference to roster).
 * This intentionally requires real RH scenario/template IDs; the legacy V11 lab stays intact.
 * Call only after deployment has been authorized; caller retains its battleId for settlement.
 */
export function assembleGlobalBattleRH(pack:BattleContentPackV11,growth:HeroGrowthPackRH,
    lease:GlobalBattleLeaseRH):AssembledBattleRH {
    const scenario=pack.scenarios.find(s=>s.id===lease.scenarioId);
    if(!scenario || !pack.ravenholdtProfile) throw Error('HERO_BRIDGE_REQUIRES_FORMAL_RH_PACK');
    const entries:BattleHeroEntryRH[]=lease.participants.map(p=>({
        instanceId:p.unitId,build:p.build,equippedSkillIds:p.equippedSkillIds,
        skillSlotCapacity:p.skillSlots,expeditionInjury:p.expeditionInjury,
    }));
    return assembleBattleBuildsRH(pack,growth,lease.scenarioId,entries);
}
/** Prevalidate the pack on a staged lease to avoid leaving a hero locked when assembly fails. */
export function prepareGlobalBattleRH(roster:GlobalHeroRosterRH,pack:BattleContentPackV11,
    growth:HeroGrowthPackRH,entry:BeginHeroBattleRH):{lease:GlobalBattleLeaseRH;assembled:AssembledBattleRH} {
    const staged=new GlobalHeroRosterRH(roster.snapshot());
    const lease=staged.beginBattle(entry);
    const assembled=assembleGlobalBattleRH(pack,growth,lease);
    // The original is unchanged if assembly throws.
    roster.beginBattle(entry);
    return {lease,assembled};
}
/** Convert an ended, verified tactical controller into a roster receipt. Awards must
 * come from the authoritative scenario reward table, never from client input. */
export function receiptFromCompletedBattleRH(lease:GlobalBattleLeaseRH,
    battle:{getPhase():string;getOutcome(): 'victory'|'defeat'|'draw'|null;
        getUnit(id:string):{hp:number}|undefined},
    trustedAwards:Readonly<Record<string,number>>,
    expeditionWorldTurn?:number,woundRecovery?:Readonly<Record<string,number>>):AuthoritativeHeroBattleResultRH {
    const outcome=battle.getOutcome();
    if(battle.getPhase()!=='finished' || !outcome) throw Error('BATTLE_NOT_FINISHED');
    return {battleId:lease.battleId,scenarioId:lease.scenarioId,mode:lease.mode,outcome,
        units:lease.participants.map(p=>{
            const unit=battle.getUnit(p.unitId);
            // A benched deployment hero is a roster participant but not a combat actor.
            // It earns no XP and cannot become wounded through this battle.
            if(!unit) return {unitId:p.unitId,hpAfter:0,participated:false};
            return {unitId:p.unitId,hpAfter:unit.hp,participated:true,
                ...(unit.hp===0 && woundRecovery?.[p.unitId]!==undefined ?
                    {woundRecoverWorldTurns:woundRecovery[p.unitId]} : {})};
        }),experienceAwards:trustedAwards,
        ...(lease.mode==='expedition' ? {expeditionWorldTurn} : {})};
}
/** Explicit run-scoped completion; do not implicitly end an expedition on each battle. */
export function settleGlobalBattleRH(roster:GlobalHeroRosterRH,
    receipt:AuthoritativeHeroBattleResultRH,curve:HeroExperienceCurveRH) {
    return roster.settleBattle(receipt,curve);
}

/** Explicit offline DEV102 candidate entitlement migration. Use inside rosterStorage().transaction.
 * Does not run at battle entry, does not unlock slots, and never grants a character's innate skills.
 * DEV11 must bind the production equivalent to server-approved content and account authorization. */
export function grantCandidateProfessionSkillsRH(roster:GlobalHeroRosterRH,raw:BattleContentPackV11,growth:HeroGrowthPackRH):readonly {heroInstanceId:string;skillId:string}[] {
    const pack=parseBattleContentPackV11(raw),snapshot=roster.snapshot();
    if(pack.ravenholdtProfile?.id!=='ravenholdt-v35-dev9'||!pack.professionSkillGrants||
        !['rh-v35-dev101-story-candidate-1','rh-v35-dev9-original16-preview-1'].includes(pack.contentVersion))
        throw Error('DEV102_CANDIDATE_ONLY');
    // This narrow migration is for the eight reviewed class IDs only, not an arbitrary grant API.
    const expected:Readonly<Record<string,readonly string[]>>={warrior:['rh.lorn.guard','rh.lorn.bash'],ranger:['rh.kai.shot','rh.kai.barrage'],mage:['rh.veil.energy_blast','rh.veil.rust_weapon'],priest:['rh.elia.heal','rh.elia.dispel']};
    if(Object.keys(pack.professionSkillGrants).length!==4||Object.entries(expected).some(([key,ids])=>
        pack.professionSkillGrants?.[key]?.length!==ids.length||ids.some(id=>!pack.professionSkillGrants?.[key]?.includes(id))))
        throw Error('DEV102_INVALID_PROFESSION_GRANTS');
    if(snapshot.activeBattle)throw Error('BATTLE_LOADOUT_LOCKED');
    const grants: {heroInstanceId:string;skillId:string}[]=[];
    for(const hero of snapshot.heroes){
        const def=growth.heroes.find(h=>h.id===hero.build.heroId);
        const unit=pack.units.find(u=>u.id==='rh.'+hero.build.heroId);
        if(!def||!unit||def.professionMigration!=='stable'||unit.professionId!==def.professionId)
            throw Error('DEV102_HERO_PROFESSION_UNREVIEWED');
        const classSkills=pack.professionSkillGrants[def.professionId];
        if(!classSkills||classSkills.length!==2||classSkills.some(id=>!unit.skillIds.includes(id)||id===unit.basicAttackSkillId))
            throw Error('DEV102_INVALID_PROFESSION_GRANTS');
        for(const skillId of classSkills)if(!hero.unlockedSkillIds.includes(skillId))grants.push({heroInstanceId:hero.instanceId,skillId});
    }
    for(const g of grants)roster.grantSkill(g.heroInstanceId,g.skillId);
    return grants;
}
