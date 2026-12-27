/** Headless opt-in M3 fortress -> preparation -> battle -> global roster scene handoff. */
const assert=require('assert');
const path=require('path');
const Module=require('module');
const root=path.join(__dirname,'.build-view-run');
const stubPath=path.join(root,'tests/cc-runtime-stub.js');
const originalLoad=Module._load;
Module._load=function(name,parent,isMain){return originalLoad.call(this,name==='cc'?stubPath:name,parent,isMain)};
const cc=require(stubPath);
const {GameLauncher}=require(path.join(root,'assets/scripts/Entry/GameLauncher.js'));
cc.ResolutionPolicy={FIXED_HEIGHT:1,SHOW_ALL:2};
cc.Widget.prototype.updateAlignment=function(){};
cc.view.getFrameSize=()=>({width:1560,height:720});
let scene=null;
cc.director.loadScene=name=>{scene=name;return true};
let checks=0;
const ok=(v,msg)=>{assert(v,msg);checks++};
const create=role=>{
    cc.director.__setScene(new cc.Node('Scene'));
    const app=new GameLauncher();app.node=new cc.Node('GameRoot');
    cc.director.getScene().addChild(app.node);app.sceneRole=role;
    app.onLoad();app.start();return app;
};
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve()};
(async()=>{
    cc.sys.localStorage.clear();
    cc.sys.localStorage.setItem('ravenholdt.dev.globalHeroes.battle','1');
    cc.sys.localStorage.setItem('ravenholdt.dev.globalHeroes.seedFourSR','1');
    const key='ravenholdt.dev.globalHeroes.v1';
    let app=create('fortress');
    await flush();
    ok(!!app.heroRosterButton && app.heroRosterButton.active,'fortress global hero entry');
    await app.openHeroRosterPanel();
    ok(!!app.heroRosterPanel,'fortress hero roster modal');
    app.heroRosterPanel.destroy();app.heroRosterPanel=null;
    app.routeToBattle();
    ok(scene==='BattlePreparation','fortress to preparation');
    app.onDestroy();
    app=create('preparation');await flush();
    ok(app.host?.getPhase()==='deployment','development global hero deployment loaded');
    const first=JSON.parse(cc.sys.localStorage.getItem(key));
    ok(first.heroes.length===4,'four dev owned heroes explicitly seeded');
    ok(first.activeBattle?.participants.length===2,'two global participants staged');
    const before=JSON.stringify(first.heroes);
    app.host.startBattle();app.update(1/60);
    ok(scene==='Battle','battle scene from preparation');
    app.onDestroy();
    app=create('battle');await flush();
    ok(app.host?.getPhase()==='player','handoff loads global actor copies');
    const after=JSON.parse(cc.sys.localStorage.getItem(key));
    ok(JSON.stringify(after.heroes)===before,'battle scene transition did not mutate global heroes');
    ok(after.activeBattle?.battleId===first.activeBattle.battleId,'same battle lease after scene reload');
    // The scene boundary is real; this final outcome is a controlled receipt
    // fixture, not a claim that the simulated view has won an encounter.
    const activeHost=app.host;
    app.host={getPhase:()=> 'finished',getOutcome:()=> 'victory',
        getUnit:id=>activeHost.getUnit(id)};
    app.update(1/60);
    const settled=JSON.parse(cc.sys.localStorage.getItem(key));
    ok(settled.activeBattle===null,'finished battle clears lease');
    ok(settled.settledBattleIds.includes(first.activeBattle.battleId),'receipt persisted once');
    ok(settled.heroes.find(h=>h.instanceId==='rh.lorn.1').build.level===2 &&
       settled.heroes.find(h=>h.instanceId==='rh.lorn.1').experience===20,
       'scenario dev-only 120 XP crosses L1 to L2, 20 remains');
    ok(settled.heroes.find(h=>h.instanceId==='rh.kai.reserve').build.level===1,
       'non-participating reserve never receives combat XP');
    app.update(1/60);
    ok(JSON.stringify(settled)===cc.sys.localStorage.getItem(key),
       'finished battle cannot be settled twice');
    app.host=activeHost;
    app.onDestroy();
    app=create('fortress');await flush();
    await app.openHeroRosterPanel();
    ok(app.heroRosterPanel.heroes.find(h=>h.instanceId==='rh.lorn.1').level===2,
       'fortress reopens persisted level from completed battle');
    ok(app.heroRosterPanel.heroes.find(h=>h.instanceId==='rh.lorn.1').experience===20,
       'fortress reopens current-level experience');
    app.onDestroy();
    console.log('GLOBAL_HERO_SCENE_HANDOFF_OK '+checks);
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
