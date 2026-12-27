/** M3-12: persisted unfinished offline battles, fragment migration and safe recovery. */
declare function require(name:string):any;
const fs=require('fs');
import {HeroDevelopmentAccountRH,HERO_STAR_FRAGMENT_ID_RH} from '../assets/scripts/HeroState/HeroDevelopmentAccountRH';
import {DEMO_EQUIPMENT_GRANTS_RH} from '../assets/scripts/HeroState/EquipmentCatalogRH';
import {GlobalHeroRosterRH} from '../assets/scripts/HeroState/GlobalHeroStateRH';
import type {HeroGrowthPackRH} from '../assets/scripts/Battle/Engine/V11/HeroGrowthResolver';
import {parseBattleContentPackV11} from '../assets/scripts/Battle/Engine/V11/ContentValidator';
let checks=0;
const ok=(condition:unknown,description:string)=>{if(!condition)throw Error('M312 '+description);checks++};
const fail=(fn:()=>unknown,part:string)=>{let err='';try{fn()}catch(e){err=String(e)}ok(err.includes(part),`expected ${part}: ${err}`)};
const load=(n:string)=>JSON.parse(fs.readFileSync('assets/resources/ravenholdt/'+n+'.json','utf8'));
const growth=load('hero-growth-v1.3') as HeroGrowthPackRH;
const pack=parseBattleContentPackV11(load('m34-training-battle'));
const db=new Map<string,string>();
const storage={read:(k:string)=>db.get(k)||null,write:(k:string,v:string)=>{db.set(k,v)}};
const initialAccount=new HeroDevelopmentAccountRH(storage);
initialAccount.seedDemo(growth,pack);
const old=JSON.parse(JSON.stringify(initialAccount.snapshot()));
const lorn=old.roster.heroes.find((h:any)=>h.build.heroId==='lorn');
const initialHero=JSON.stringify(lorn);
const roster=new GlobalHeroRosterRH(old.roster);
roster.beginBattle({battleId:'rh.dev.battle.42',scenarioId:pack.scenarios[0].id,
 mode:'story',nowMs:12345,participants:[{unitId:'rh.lorn.1',heroInstanceId:lorn.instanceId}]});
old.roster=roster.snapshot();
old.starFragmentSeeded=false;delete old.inventory[HERO_STAR_FRAGMENT_ID_RH];
old.equipment=[];old.equipmentSeeded=false;
db.set('ravenholdt.dev.heroAccount.v1',JSON.stringify(old));
const account=new HeroDevelopmentAccountRH(storage);
// Previously this path threw BATTLE_BUILD_LOCKED while seeding equipment, and
// skipped the 180 fragment migration, so the bag showed zero.
account.seedDemo(growth,pack);
ok(account.quantity(HERO_STAR_FRAGMENT_ID_RH)===180,'fragment migration works during a frozen battle');
ok(account.snapshot().starFragmentSeeded===true,'fragment grant marker persists');
ok(account.snapshot().roster.activeBattle?.battleId==='rh.dev.battle.42','existing battle lease not silently aborted');
ok(account.snapshot().equipmentSeeded===false,'equipment grant deferred while combat build frozen');
account.seedDemo(growth,pack);
ok(account.quantity(HERO_STAR_FRAGMENT_ID_RH)===180,'reenter cannot double grant');
ok(account.pendingUnfinishedDemoBattle()?.battleId==='rh.dev.battle.42','UI can identify recoverable offline lease');
fail(()=>account.useBigExperiencePotion(lorn.instanceId,1),'BATTLE_BUILD_LOCKED');
fail(()=>account.upgradeHeroStarForTest(lorn.instanceId),'BATTLE_BUILD_LOCKED');
ok(account.abandonUnfinishedDemoBattle()==='rh.dev.battle.42','explicit offline abandon accepted');
ok(account.snapshot().roster.activeBattle===null,'all heroes unlocked by ending the lease');
ok(account.pendingUnfinishedDemoBattle()===null,'recovery button disappears');
ok(account.snapshot().equipmentSeeded===true,'deferred equipment grant finishes');
ok(account.equipmentItems().length===DEMO_EQUIPMENT_GRANTS_RH.length,'starter equipment not lost');
ok(account.quantity(HERO_STAR_FRAGMENT_ID_RH)===180,'recovery preserves granted fragments');
ok(JSON.stringify(account.snapshot().roster.heroes.find(h=>h.instanceId===lorn.instanceId))===initialHero,
 'abandon does not award XP or mutate hero build');
fail(()=>account.abandonUnfinishedDemoBattle(),'NO_ABANDONABLE_DEMO_BATTLE');
const used=account.useBigExperiencePotion(lorn.instanceId,1);
ok(used.used===1&&used.remaining===99,'potion usable after recovery');
const up=account.upgradeHeroStarForTest(lorn.instanceId);
ok(up.newStar===4&&up.remaining===120,'3 to 4 stars consumes 60 fragments');
account.seedDemo(growth,pack);
ok(account.quantity(HERO_STAR_FRAGMENT_ID_RH)===120,'spent fragments never regranted');
// An expedition or a non-development story lease must never be released here.
for(const [id,mode] of [['expedition.1','expedition'],['server.story.1','story']] as const){
 const isolated=new Map<string,string>();
 const copy=JSON.parse(JSON.stringify(account.snapshot()));
 const r=new GlobalHeroRosterRH(copy.roster);
 r.beginBattle({battleId:id,scenarioId:'scenario.test',mode,
  expeditionId:mode==='expedition'?'expedition.1':undefined,nowMs:20000,
  participants:[{unitId:'unit.1',heroInstanceId:lorn.instanceId}]});
 copy.roster=r.snapshot();isolated.set('ravenholdt.dev.heroAccount.v1',JSON.stringify(copy));
 const other=new HeroDevelopmentAccountRH({read:k=>isolated.get(k)||null,write:(k,v)=>{isolated.set(k,v)}});
 ok(other.pendingUnfinishedDemoBattle()===null,`${mode} battle is not recoverable by offline UI`);
 fail(()=>other.abandonUnfinishedDemoBattle(),'NO_ABANDONABLE_DEMO_BATTLE');
 ok(other.snapshot().roster.activeBattle?.battleId===id,`${mode} battle lease intact`);
}
console.log('M312_DEMO_RECOVERY_OK '+checks+' assertions');
