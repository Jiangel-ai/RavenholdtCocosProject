/** M3-4: real UI click -> scene transition -> real battle -> roster settlement. */
const assert=require('assert');
const path=require('path');
const Module=require('module');
const root=path.join(__dirname,'.build-view-run');
const stubPath=path.join(root,'tests/cc-runtime-stub.js');
const originalLoad=Module._load;
Module._load=function(name,parent,isMain){return originalLoad.call(this,name==='cc'?stubPath:name,parent,isMain)};
const cc=require(stubPath);
const {GameLauncher}=require(path.join(root,'assets/scripts/Entry/GameLauncher.js'));
const {HeroDevelopmentAccountRH}=require(path.join(root,'assets/scripts/HeroState/HeroDevelopmentAccountRH.js'));
cc.ResolutionPolicy={FIXED_HEIGHT:1,SHOW_ALL:2};
cc.Widget.prototype.updateAlignment=function(){};
cc.view.getFrameSize=()=>({width:1560,height:720});
let scene=null,checks=0;
cc.director.loadScene=name=>{scene=name;return true};
const ok=(condition,reason)=>{assert(condition,reason);checks++};
const findNode=(parent,name)=>{
  if(parent.name===name)return parent;
  for(const child of parent.children){const found=findNode(child,name);if(found)return found;}
  return null;
};
const create=(role)=>{
 cc.director.__setScene(new cc.Node('Scene'));
 const launcher=new GameLauncher();launcher.node=new cc.Node('GameRoot');
 cc.director.getScene().addChild(launcher.node);
 launcher.sceneRole=role;launcher.onLoad();launcher.start();return launcher;
};
const flush=async()=>{for(let i=0;i<40;i++)await Promise.resolve()};
const dist=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
(async()=>{
 cc.sys.localStorage.clear();
 let app=create('fortress');await flush();
 await app.openHeroRosterPanel('heroes');
 ok(!!app.heroRosterPanel,'hero UI loaded');
 // Simulate the loadout previously edited in Hero/Bag: the battle bridge must
 // consume the saved owned equipment, not display-only template placeholders.
 const equipmentAccount=new HeroDevelopmentAccountRH({
   read:key=>cc.sys.localStorage.getItem(key),write:(key,val)=>cc.sys.localStorage.setItem(key,val)});
 const heroId=key=>equipmentAccount.snapshot().roster.heroes.find(h=>h.build.heroId===key).instanceId;
 equipmentAccount.equipEquipment('rh.eq.demo.sword.001',heroId('lorn'));
 equipmentAccount.equipEquipment('rh.eq.demo.shield.001',heroId('lorn'));
 equipmentAccount.equipEquipment('rh.eq.demo.bow.001',heroId('kai'));
 ok(equipmentAccount.snapshot().equipment.filter(e=>e.equippedHeroId!==null).length===3,'three equipped owned items');
 const starter=findNode(cc.director.getScene(),'HeroEnterTrainingBattle');
 ok(!!starter,'visible offline training button');
 ok(starter.emit(cc.Button.EventType.CLICK,{}),'real training UI touch');
 ok(scene==='BattlePreparation','UI click opens preparation scene');
 ok(cc.sys.localStorage.getItem('ravenholdt.dev.m34.training')==='1','dedicated training flag');
 app.onDestroy();
 app=create('preparation');await flush();
 ok(app.host?.getPhase()==='deployment','four-hero training pack parsed in preparation');
 ok(app.host?.deployment.list().length===4,'all four heroes in deployment UI');
 const before=JSON.parse(cc.sys.localStorage.getItem('ravenholdt.dev.heroAccount.v1'));
 ok(before.roster.activeBattle?.participants.length===4,'four hero copies leased');
 // Exiting before the fight must not strand the account behind a permanent lock.
 app.onDestroy();app=create('fortress');await flush();await app.openHeroRosterPanel('heroes');
 const retry=findNode(cc.director.getScene(),'HeroEnterTrainingBattle');
 ok(!!retry&&retry.emit(cc.Button.EventType.CLICK,{}),'unfinished training can be retried offline');
 ok(scene==='BattlePreparation','retry reopens preparation');
 app.onDestroy();app=create('preparation');await flush();
 const reused=JSON.parse(cc.sys.localStorage.getItem('ravenholdt.dev.heroAccount.v1'));
 ok(reused.roster.activeBattle.battleId===before.roster.activeBattle.battleId,
    'retry reuses frozen battle ID; no duplicate ticket');
 app.host.startBattle();app.update(1/60);
 ok(scene==='Battle','preparation hands off to combat scene');
 app.onDestroy();
 app=create('battle');await flush();
 ok(app.host?.getPhase()==='player','restores actual battle snapshot');
 const b=app.host;
 const p=b.save().battle.units.filter(u=>u.teamId==='blue');
 ok(p.length===4,'combat engine received four owner units');
 const lornTemplate=b.basePack.units.find(t=>t.id.startsWith('rh.lorn:instance:'));
 const kaiTemplate=b.basePack.units.find(t=>t.id.startsWith('rh.kai:instance:'));
 ok(lornTemplate.weaponAttackBonus===5&&kaiTemplate.weaponAttackBonus===9,
    'battle inherited currently equipped sword and bow');
 ok(lornTemplate.stats.def>=11,'shield adds at least four physical defense');
 // The same honest battle runner as the pure engine test, but settlement occurs
 // through the GameLauncher.update() production-shaped UI/controller callback.
 let casts=0,moves=0;
 for(let step=0;step<150&&b.getPhase()!=='finished';step++){
   ok(b.getPhase()==='player','enemy AI returns turn to blue side');
   const alive=b.save().battle.units.filter(u=>u.teamId==='red'&&u.hp>0);
   const ready=p.map(u=>u.unitId).filter(id=>b.canControl(id));
   let acted=false;
   for(const id of ready){
     const actor=b.getUnit(id),targets=[...alive].sort((a,z)=>dist(actor.position,a.position)-dist(actor.position,z.position));
     const basic=b.getBasicAttackId(id);
     for(const target of targets){
       const draft=b.plan(id,'cast',{skillId:basic,target:{kind:'unit',unitId:target.unitId},autoApproach:true});
       if(draft.valid){ok(b.commit(draft),'real attack committed');casts++;acted=true;break;}
     }
     if(acted)break;
     const tile=b.getReachableTiles(id).slice().sort((a,z)=>
       Math.min(...targets.map(t=>dist(t.position,a.destination)))-Math.min(...targets.map(t=>dist(t.position,z.destination))))[0];
     if(tile){const draft=b.plan(id,'move',{destination:tile.destination});
       if(draft.valid){ok(b.commit(draft),'real movement committed');moves++;acted=true;break;}}
     if(b.endHero(id)){acted=true;break;}
   }
   if(!acted)throw Error('M34 scene runner stalled');
 }
 ok(b.getPhase()==='finished'&&b.getOutcome()==='victory','UI battle actually wins');
 ok(casts>=3&&moves>=1,'combat includes real movement and attacks');
 app.update(1/60);
 const after=JSON.parse(cc.sys.localStorage.getItem('ravenholdt.dev.heroAccount.v1'));
 ok(after.roster.activeBattle===null,'real game update finalizes lease');
 ok(after.roster.settledBattleIds.length===1,'one real battle settled');
 ok(after.roster.heroes.every(h=>h.build.level===2),'all four XP awards committed');
 ok(after.roster.heroes.every(h=>h.experience===20),'120 XP grants L2 +20');
 ok(JSON.stringify(after.equipment)===JSON.stringify(before.equipment),'equipment owners preserved');
 app.update(1/60);
 ok(cc.sys.localStorage.getItem('ravenholdt.dev.heroAccount.v1')===JSON.stringify(after),'no double settlement on next tick');
 ok(cc.sys.localStorage.getItem('ravenholdt.dev.m34.training')===null,'training flag cleared after settlement');
 app.onDestroy();app=create('fortress');await flush();await app.openHeroRosterPanel();
 ok(app.heroRosterPanel.heroes.every(h=>h.level===2),'fortress UI sees new levels');
 app.onDestroy();
 console.log('M34_SCENE_REAL_BATTLE_OK '+JSON.stringify({checks,casts,moves,round:b.save().battle.round,levels:after.roster.heroes.map(h=>h.build.level)}));
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
