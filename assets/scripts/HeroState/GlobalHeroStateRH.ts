/** Ravenholdt global hero truth, detached from tactical battle runtime.
 * No cc dependencies. This module never decides XP amounts, loot, wounds, or rewards:
 * they MUST arrive from an authoritative encounter receipt. Client-supplied values
 * cannot be treated as an online/production receipt.
 */
import type { HeroBuildRH } from '../Battle/Engine/V11/HeroGrowthResolver';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const idOk = (s: unknown): s is string => typeof s === 'string' && /^[a-zA-Z0-9_.:-]{1,96}$/.test(s);
const natural = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
const positive = (n: unknown): n is number => natural(n) && (n as number) > 0;

import type { HeroExpeditionRH, GlobalHeroRH, BattleModeRH, BattleHeroCopyRH, GlobalBattleLeaseRH, GlobalHeroSnapshotRH, HeroExperienceCurveRH, AuthoritativeHeroBattleResultRH, HeroBattleProgressRH, HeroBattleSettlementRH, BeginHeroBattleRH } from '../Battle/Engine/HeroAccountContractsRH';
export type { HeroExpeditionRH, GlobalHeroRH, BattleModeRH, BattleHeroCopyRH, GlobalBattleLeaseRH, GlobalHeroSnapshotRH, HeroExperienceCurveRH, AuthoritativeHeroBattleResultRH, HeroBattleProgressRH, HeroBattleSettlementRH, BeginHeroBattleRH } from '../Battle/Engine/HeroAccountContractsRH';
const MAX_SETTLEMENT_IDS = 256;
function uniqueStrings(values: readonly string[], name: string): void {
    if (new Set(values).size !== values.length || values.some(v => !idOk(v))) throw Error('INVALID_' + name);
}
function validateHero(hero: GlobalHeroRH): void {
    if (!idOk(hero.instanceId) || !idOk(hero.build?.heroId) || !natural(hero.experience) ||
        !Number.isInteger(hero.build.star) || hero.build.star < 1 || hero.build.star > 6 ||
        !Number.isInteger(hero.build.level) || hero.build.level < 1 || hero.build.level > 65 ||
        (hero.skillSlots !== 2 && hero.skillSlots !== 3) || (hero.build.level === 65 && hero.experience !== 0)) {
        throw Error('INVALID_HERO_STATE');
    }
    uniqueStrings(hero.allowedSkillIds || hero.unlockedSkillIds, 'ALLOWED_SKILLS');
    if(hero.unlockedSkillIds.some(id=>!(hero.allowedSkillIds||hero.unlockedSkillIds).includes(id))) throw Error('SKILL_NOT_ALLOWED_FOR_HERO');
    uniqueStrings(hero.unlockedSkillIds, 'UNLOCKED_SKILLS');
    uniqueStrings(hero.equippedSkillIds, 'EQUIPPED_SKILLS');
    if (hero.equippedSkillIds.length > hero.skillSlots ||
        hero.equippedSkillIds.some(id => !hero.unlockedSkillIds.includes(id))) throw Error('INVALID_HERO_LOADOUT');
    const e = hero.expedition;
    if (!e || !['healthy','light','retired'].includes(e.injury) ||
        (e.expeditionId !== null && !idOk(e.expeditionId)) ||
        (e.recoverAfterWorldTurn !== null && !natural(e.recoverAfterWorldTurn)) ||
        !natural(e.lightInjuryCount) || !natural(e.retirementCount) || !natural(e.fatigueUntilMs) ||
        ((e.injury === 'retired' || e.injury === 'light') && !e.expeditionId) ||
        (e.injury === 'healthy' && e.recoverAfterWorldTurn !== null)) throw Error('INVALID_HERO_EXPEDITION');
    // Build bonuses are verified again by HeroGrowthResolver during battle assembly.
    if (hero.build.completedBreakthroughLevels && new Set(hero.build.completedBreakthroughLevels).size !== hero.build.completedBreakthroughLevels.length)
        throw Error('DUPLICATE_HERO_BREAKTHROUGH');
}
export function validateGlobalHeroSnapshotRH(raw: GlobalHeroSnapshotRH): GlobalHeroSnapshotRH {
    if (!raw || raw.version !== 1 || !natural(raw.revision) || !Array.isArray(raw.heroes) ||
        !Array.isArray(raw.settledBattleIds) || raw.settledBattleIds.length > MAX_SETTLEMENT_IDS) throw Error('INVALID_HERO_ROSTER');
    uniqueStrings(raw.settledBattleIds, 'SETTLED_IDS');
    raw.heroes.forEach(validateHero);
    uniqueStrings(raw.heroes.map(h=>h.instanceId), 'HERO_IDS');
    if (raw.activeBattle) {
        const b = raw.activeBattle;
        if (!idOk(b.battleId) || !idOk(b.scenarioId) || !['story','expedition'].includes(b.mode) ||
            (b.mode === 'expedition' ? !idOk(b.expeditionId) : b.expeditionId !== null) ||
            !Array.isArray(b.participants) || b.participants.length < 1 || raw.settledBattleIds.includes(b.battleId))
            throw Error('INVALID_ACTIVE_HERO_BATTLE');
        uniqueStrings(b.participants.map(p=>p.unitId), 'BATTLE_UNIT_IDS');
        uniqueStrings(b.participants.map(p=>p.heroInstanceId), 'BATTLE_HERO_IDS');
        for (const participant of b.participants) {
            const h = raw.heroes.find(hero=>hero.instanceId===participant.heroInstanceId);
            if (!h || h.build.heroId !== participant.build.heroId ||
                !['healthy','light'].includes(participant.expeditionInjury) ||
                participant.skillSlots !== h.skillSlots ||
                participant.build.level !== h.build.level || participant.build.star !== h.build.star ||
                JSON.stringify(participant.build) !== JSON.stringify(h.build) ||
                JSON.stringify(participant.equippedSkillIds) !== JSON.stringify(h.equippedSkillIds))
                throw Error('INVALID_BATTLE_COPY');
        }
    }
    return clone({...raw,heroes:raw.heroes.map(hero=>({...hero,allowedSkillIds:[...(hero.allowedSkillIds||hero.unlockedSkillIds)]}))});
}
export function emptyGlobalHeroSnapshotRH(): GlobalHeroSnapshotRH {
    return {version:1, revision:0, heroes:[], activeBattle:null, settledBattleIds:[]};
}
export function defaultHeroExpeditionRH(): HeroExpeditionRH {
    return {expeditionId:null, injury:'healthy', recoverAfterWorldTurn:null,
        lightInjuryCount:0, retirementCount:0, fatigueUntilMs:0};
}
export function makeOwnedHeroRH(instanceId: string, build: HeroBuildRH,
    unlockedSkills: readonly string[], equippedSkills: readonly string[], skillSlots: 2 | 3 = 2): GlobalHeroRH {
    const hero:GlobalHeroRH = {instanceId, build:clone(build), experience:0,
        allowedSkillIds:[...unlockedSkills],unlockedSkillIds:[...unlockedSkills], equippedSkillIds:[...equippedSkills],skillSlots,
        expedition:defaultHeroExpeditionRH()};
    validateHero(hero);return clone(hero);
}
export function heroCanJoinBattleRH(hero: GlobalHeroRH, mode: BattleModeRH, nowMs: number,
    expeditionId?: string): boolean {
    if (!natural(nowMs)) throw Error('INVALID_BATTLE_TIME');
    if (mode !== 'expedition') return true;
    if (!idOk(expeditionId)) throw Error('INVALID_EXPEDITION_ID');
    const e=hero.expedition;
    return nowMs>=e.fatigueUntilMs && e.injury!=='retired' &&
        (e.expeditionId===null || e.expeditionId===expeditionId);
}
export function validateExpCurveRH(curve: HeroExperienceCurveRH): void {
    if (!curve || !Array.isArray(curve.requiredPerLevel) || curve.requiredPerLevel.length!==64 ||
        curve.requiredPerLevel.some(n=>!positive(n))) throw Error('XP_CURVE_MISSING_OR_INVALID');
}
/** An in-memory authority: every mutation is staged and validated before swapping its snapshot. */
export class GlobalHeroRosterRH {
    private state:GlobalHeroSnapshotRH;
    constructor(snapshot:GlobalHeroSnapshotRH = emptyGlobalHeroSnapshotRH()) {
        this.state=validateGlobalHeroSnapshotRH(snapshot);
    }
    snapshot():GlobalHeroSnapshotRH {return clone(this.state);}
    get(instanceId:string):GlobalHeroRH {
        const h=this.state.heroes.find(h=>h.instanceId===instanceId);
        if (!h) throw Error('HERO_NOT_OWNED');return clone(h);
    }
    /** Granting a hero is an explicit entitlement operation, never performed by battle entry. */
    grantOwnedHero(hero:GlobalHeroRH):void {
        validateHero(hero);
        if (this.state.activeBattle || this.state.heroes.some(h=>h.instanceId===hero.instanceId))
            throw Error('HERO_GRANT_CONFLICT');
        this.commit({...this.state,heroes:[...this.state.heroes,clone(hero)]});
    }
    /** Skill progression is replacement, not rank/scale. New skill must already be unlocked. */
    replaceSkill(instanceId:string,previousSkillId:string,nextSkillId:string):void {
        if (this.state.activeBattle) throw Error('BATTLE_LOADOUT_LOCKED');
        const hero=this.get(instanceId),slot=hero.equippedSkillIds.indexOf(previousSkillId);
        if(slot<0 || !(hero.allowedSkillIds||hero.unlockedSkillIds).includes(nextSkillId) || !hero.unlockedSkillIds.includes(nextSkillId) ||
            hero.equippedSkillIds.includes(nextSkillId)) throw Error('SKILL_REPLACEMENT_NOT_OWNED');
        const equipped=[...hero.equippedSkillIds];equipped[slot]=nextSkillId;
        this.replaceHero({...hero,equippedSkillIds:equipped});
    }
    /** Configure all active slots in one transactional operation. Basic attack has no slot. */
    equipSkillIds(instanceId:string,skillIds:readonly string[]):void {
        if(this.state.activeBattle)throw Error('BATTLE_LOADOUT_LOCKED');
        const hero=this.get(instanceId);
        if(!Array.isArray(skillIds)||skillIds.length>hero.skillSlots ||
            new Set(skillIds).size!==skillIds.length || skillIds.some(id=>
            !hero.unlockedSkillIds.includes(id) || !(hero.allowedSkillIds||[]).includes(id)))
            throw Error('SKILL_LOADOUT_NOT_AUTHORIZED');
        this.replaceHero({...hero,equippedSkillIds:[...skillIds]});
    }
    /** Skill evolution: retire the old skill ID and replace it with the new ID.
     * Only an authenticated unlock/upgrade service should call this in production.
     */
    upgradeSkillByReplacement(instanceId:string,previousSkillId:string,newSkillId:string):void {
        if(this.state.activeBattle)throw Error('BATTLE_LOADOUT_LOCKED');
        const hero=this.get(instanceId);
        if(!idOk(newSkillId)||!hero.unlockedSkillIds.includes(previousSkillId)||
            hero.unlockedSkillIds.includes(newSkillId))throw Error('SKILL_UPGRADE_NOT_AUTHORIZED');
        this.replaceHero({...hero,
            allowedSkillIds:(hero.allowedSkillIds||hero.unlockedSkillIds).map(id=>id===previousSkillId?newSkillId:id),
            unlockedSkillIds:hero.unlockedSkillIds.map(id=>id===previousSkillId?newSkillId:id),
            equippedSkillIds:hero.equippedSkillIds.map(id=>id===previousSkillId?newSkillId:id)});
    }
    /** Unlocked by a verified reward/grant handler, not by a client battle result. */
    grantSkill(instanceId:string,skillId:string):void {
        if (this.state.activeBattle) throw Error('BATTLE_LOADOUT_LOCKED');
        const hero=this.get(instanceId);
        if (!idOk(skillId))throw Error('INVALID_SKILL_ID');
        if (hero.unlockedSkillIds.includes(skillId)) throw Error('SKILL_ALREADY_OWNED');
        // Trusted server-side grant extends the hero's explicit allow-list.
        // UI setHeroSkills never grants or modifies this list.
        const allowed=hero.allowedSkillIds||hero.unlockedSkillIds;
        this.replaceHero({...hero,allowedSkillIds:allowed.includes(skillId)?[...allowed]:[...allowed,skillId],
            unlockedSkillIds:[...hero.unlockedSkillIds,skillId]});
    }
    updateBuild(instanceId:string,build:HeroBuildRH):void {
        if (this.state.activeBattle) throw Error('BATTLE_BUILD_LOCKED');
        const hero=this.get(instanceId);
        if (build.heroId!==hero.build.heroId || build.level!==hero.build.level || build.star<hero.build.star)
            throw Error('BUILD_CANNOT_OVERWRITE_PROGRESSION');
        this.replaceHero({...hero,build:clone(build)});
    }
    beginBattle(input:BeginHeroBattleRH):GlobalBattleLeaseRH {
        if(this.state.activeBattle || this.state.settledBattleIds.includes(input.battleId)) throw Error('BATTLE_ALREADY_ACTIVE_OR_SETTLED');
        if(!idOk(input.battleId) || !idOk(input.scenarioId) || !natural(input.nowMs) ||
            !['story','expedition'].includes(input.mode) ||
            (input.mode==='expedition' && !idOk(input.expeditionId)) ||
            !Array.isArray(input.participants) || input.participants.length<1)
            throw Error('INVALID_BATTLE_ENTRY');
        uniqueStrings(input.participants.map(p=>p.unitId),'ENTRY_UNIT_IDS');
        uniqueStrings(input.participants.map(p=>p.heroInstanceId),'ENTRY_HERO_IDS');
        const participants:BattleHeroCopyRH[]=input.participants.map(p=>{
            if(!idOk(p.unitId)) throw Error('INVALID_BATTLE_UNIT_ID');
            const hero=this.get(p.heroInstanceId);
            if(!heroCanJoinBattleRH(hero,input.mode,input.nowMs,input.expeditionId)) throw Error('HERO_NOT_AVAILABLE');
            return {unitId:p.unitId,heroInstanceId:hero.instanceId,build:clone(hero.build),
                equippedSkillIds:[...hero.equippedSkillIds],skillSlots:hero.skillSlots,
                expeditionInjury:hero.expedition.injury as 'healthy'|'light'};
        });
        const lease:GlobalBattleLeaseRH={battleId:input.battleId,scenarioId:input.scenarioId,
            mode:input.mode,expeditionId:input.mode==='expedition' ? input.expeditionId! : null,participants};
        this.commit({...this.state,activeBattle:lease});return clone(lease);
    }
    /** Only call using signed / verified authority receipts on live servers. */
    settleBattle(result:AuthoritativeHeroBattleResultRH,curve:HeroExperienceCurveRH):HeroBattleSettlementRH {
        const lease=this.state.activeBattle;
        if(!lease || this.state.settledBattleIds.includes(result.battleId)) throw Error('BATTLE_NOT_ACTIVE_OR_ALREADY_SETTLED');
        if(result.battleId!==lease.battleId || result.scenarioId!==lease.scenarioId || result.mode!==lease.mode ||
            !['victory','defeat','draw'].includes(result.outcome) || !Array.isArray(result.units) ||
            result.units.length!==lease.participants.length) throw Error('BATTLE_RECEIPT_MISMATCH');
        uniqueStrings(result.units.map(x=>x.unitId),'RECEIPT_UNIT_IDS');
        const map=new Map(result.units.map(x=>[x.unitId,x]));
        const heroIds=new Set(lease.participants.map(p=>p.heroInstanceId));
        if(Object.keys(result.experienceAwards).some(id=>!heroIds.has(id)) ||
            Object.values(result.experienceAwards).some(n=>!natural(n))) throw Error('INVALID_XP_AWARDS');
        const hasXp=Object.values(result.experienceAwards).some(n=>n>0);
        if(hasXp) validateExpCurveRH(curve);
        if(lease.mode==='expedition' && !natural(result.expeditionWorldTurn)) throw Error('INVALID_EXPEDITION_WORLD_TURN');
        const changes:HeroBattleProgressRH[]=[];
        const nextHeroes=this.state.heroes.map(hero=>{
            const p=lease.participants.find(p=>p.heroInstanceId===hero.instanceId);
            if(!p) return hero;
            const ended=map.get(p.unitId);
            if(!ended || !natural(ended.hpAfter) || typeof ended.retreatOrDefeat!=='undefined' &&
               typeof ended.retreatOrDefeat!=='boolean') throw Error('BATTLE_RECEIPT_UNIT_MISSING');
            let level=hero.build.level,experience=hero.experience;
            const awarded=result.experienceAwards[hero.instanceId] ?? 0;
            if (ended.participated===false && awarded!==0) throw Error('BENCHED_HERO_CANNOT_GAIN_XP');
            if(level<65) {
                experience+=awarded;
                if(!Number.isSafeInteger(experience)) throw Error('XP_OVERFLOW');
                while(level<65 && curve.requiredPerLevel[level-1]!==undefined &&
                    experience>=curve.requiredPerLevel[level-1]) {
                    experience-=curve.requiredPerLevel[level-1];level++;
                }
                if(level===65) experience=0;
            }
            let expedition=hero.expedition;
            if(lease.mode==='expedition' && ended.participated!==false) {
                const isDefeated=ended.hpAfter===0 || ended.retreatOrDefeat===true;
                let injury=expedition.injury,recoverAfterWorldTurn=expedition.recoverAfterWorldTurn;
                let lightInjuryCount=expedition.lightInjuryCount,retirementCount=expedition.retirementCount;
                if(isDefeated) {
                    if(injury==='light') {injury='retired';retirementCount++;recoverAfterWorldTurn=null;}
                    else if(injury==='healthy') {
                        if(!Number.isSafeInteger(ended.woundRecoverWorldTurns) ||
                            ended.woundRecoverWorldTurns! < 1 || ended.woundRecoverWorldTurns! > 3)
                            throw Error('WOUND_RECOVERY_RULE_REQUIRED');
                        injury='light';lightInjuryCount++;
                        recoverAfterWorldTurn=result.expeditionWorldTurn!+ended.woundRecoverWorldTurns!;
                    }
                }
                expedition={...expedition,expeditionId:lease.expeditionId,
                    injury,recoverAfterWorldTurn,lightInjuryCount,retirementCount};
            }
            const updated:GlobalHeroRH={...hero,build:{...hero.build,level},experience,expedition};
            changes.push({instanceId:hero.instanceId,oldLevel:hero.build.level,newLevel:level,
                experienceAwarded:awarded,experienceRemaining:experience,injuryAfter:expedition.injury});
            return updated;
        });
        const settledBattleIds=[...this.state.settledBattleIds,result.battleId].slice(-MAX_SETTLEMENT_IDS);
        this.commit({...this.state,heroes:nextHeroes,activeBattle:null,settledBattleIds});
        return {battleId:result.battleId,changes};
    }
    /** Local account inventory transaction only. Must not be used with untrusted client input
     * on an online server; server inventory must independently authorize and commit the grant. */
    gainOfflineItemExperience(instanceId:string,amount:number,curve:HeroExperienceCurveRH):void {
        if(this.state.activeBattle)throw Error('BATTLE_BUILD_LOCKED');
        if(!positive(amount))throw Error('INVALID_ITEM_EXPERIENCE');
        validateExpCurveRH(curve);
        const hero=this.get(instanceId);
        if(hero.build.level===65)throw Error('HERO_LEVEL_MAX');
        let level=hero.build.level,experience=hero.experience+amount;
        if(!Number.isSafeInteger(experience))throw Error('XP_OVERFLOW');
        while(level<65 && experience>=curve.requiredPerLevel[level-1]){
            experience-=curve.requiredPerLevel[level-1];level++;
        }
        if(level===65)experience=0;
        this.replaceHero({...hero,build:{...hero.build,level},experience});
    }
    /** Assign all members of an expedition, including reserve heroes who never fight.
     * No hero is generated; only existing owned and available heroes are enrolled.
     */
    enrollExpedition(expeditionId:string,heroInstanceIds:readonly string[],nowMs:number):void {
        if(!idOk(expeditionId)||!natural(nowMs)||this.state.activeBattle||!heroInstanceIds.length)
            throw Error('INVALID_EXPEDITION_ENROLL');
        uniqueStrings(heroInstanceIds,'EXPEDITION_MEMBER_IDS');
        const memberIds=new Set(heroInstanceIds);
        const heroes=this.state.heroes.map(hero=>{
            if(!memberIds.has(hero.instanceId))return hero;
            if(!heroCanJoinBattleRH(hero,'expedition',nowMs,expeditionId))throw Error('HERO_NOT_AVAILABLE');
            return {...hero,expedition:{...hero.expedition,expeditionId}};
        });
        if(!heroInstanceIds.every(id=>this.state.heroes.some(h=>h.instanceId===id)))throw Error('HERO_NOT_OWNED');
        this.commit({...this.state,heroes});
    }
    /** Big-map turns: healing only the lightly injured; retired units wait for expedition exit. */
    advanceExpeditionTurn(expeditionId:string,worldTurn:number):void {
        if(!idOk(expeditionId)||!natural(worldTurn)||this.state.activeBattle) throw Error('INVALID_EXPEDITION_TURN');
        const heroes=this.state.heroes.map(hero=>{
            const e=hero.expedition;
            if(e.expeditionId!==expeditionId || e.injury!=='light'|| e.recoverAfterWorldTurn===null ||
                worldTurn<e.recoverAfterWorldTurn) return hero;
            return {...hero,expedition:{...e,injury:'healthy' as const,recoverAfterWorldTurn:null}};
        });this.commit({...this.state,heroes});
    }
    /** End-of-expedition fatigue according to existing GDD: 2h + 30m/wound + 1h/retirement,
     * -30m on boss victory. Any acceleration is a future separately approved source. */
    finishExpedition(expeditionId:string,nowMs:number,bossVictory:boolean):void {
        if(!idOk(expeditionId)||!natural(nowMs)||typeof bossVictory!=='boolean' ||this.state.activeBattle)
            throw Error('INVALID_EXPEDITION_END');
        if(!this.state.heroes.some(h=>h.expedition.expeditionId===expeditionId)) throw Error('EXPEDITION_NOT_ACTIVE');
        const heroes=this.state.heroes.map(hero=>{
            const e=hero.expedition;
            if(e.expeditionId!==expeditionId) return hero;
            const wait=Math.max(0,2*3600000+e.lightInjuryCount*1800000+e.retirementCount*3600000-
                (bossVictory?1800000:0));
            if(!Number.isSafeInteger(nowMs+wait)) throw Error('FATIGUE_TIME_OVERFLOW');
            return {...hero,expedition:{...defaultHeroExpeditionRH(),fatigueUntilMs:nowMs+wait}};
        });this.commit({...this.state,heroes});
    }
    /** For recovery after a cancelled/stale battle: no XP/wounds are committed. */
    abortBattle(battleId:string):void {
        if(!this.state.activeBattle || this.state.activeBattle.battleId!==battleId)
            throw Error('BATTLE_NOT_ACTIVE');
        this.commit({...this.state,activeBattle:null});
    }
    private replaceHero(hero:GlobalHeroRH):void {
        this.commit({...this.state,heroes:this.state.heroes.map(h=>h.instanceId===hero.instanceId ? hero : h)});
    }
    private commit(next:GlobalHeroSnapshotRH):void {
        this.state=validateGlobalHeroSnapshotRH({...next,revision:this.state.revision+1});
    }
}
