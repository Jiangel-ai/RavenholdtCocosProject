/** Headless real GameLauncher + tactical authority: final 3-scene handoff. */
const assert = require('assert');
const path = require('path');
const Module = require('module');
const compiled = path.join(__dirname, '.build-view-run');
const stubPath = path.join(compiled, 'tests/cc-runtime-stub.js');
const originalLoad = Module._load;
Module._load = function (name, parent, isMain) {
  return originalLoad.call(this, name === 'cc' ? stubPath : name, parent, isMain);
};
const cc = require(stubPath);
const {GameLauncher} = require(path.join(compiled, 'assets/scripts/Entry/GameLauncher.js'));
cc.ResolutionPolicy = { FIXED_HEIGHT: 1, SHOW_ALL: 2 };
cc.Widget.prototype.updateAlignment = function () {}; // tactical view requires the engine layout pass
cc.view.getFrameSize = () => ({ width: 1560, height: 720 });
let nextScene = null;
cc.director.loadScene = name => { nextScene = name; return ['Fortress','BattlePreparation','Battle'].includes(name); };
const key = 'ravenholdt.v11.battle.handoff';
let checks = 0;
const ok = (condition, label) => { assert(condition, label); checks++; };
const create = role => {
  cc.director.__setScene(new cc.Node('Scene'));
  const launcher = new GameLauncher();
  launcher.node = new cc.Node('GameRoot');
  cc.director.getScene().addChild(launcher.node);
  launcher.sceneRole = role;
  launcher.onLoad();
  launcher.start();
  return launcher;
};
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
(async () => {
  cc.sys.localStorage.clear();
  let launcher = create('fortress');
  for (const stage of 'BCDEF') {
    ok(cc.sys.localStorage.getItem('ravenholdt.fortress.stage'+stage)==='1', 'Stage '+stage+' enabled');
  }
  ok(launcher.currentRoute === 'fortress', 'final fortress route');
  nextScene = null;
  launcher.toggleRoute();
  ok(nextScene === 'BattlePreparation', 'fortress navigates to preparation scene');
  launcher.onDestroy();
  ok(cc.sys.localStorage.getItem('ravenholdt.fortress.stageF') === null, 'fortress flags restored');
  nextScene = null;
  launcher = create('preparation');
  await flush();
  ok(launcher.host?.getPhase() === 'deployment', 'preparation loads deployment phase');
  launcher.host.startBattle();
  launcher.update(1/60);
  ok(nextScene === 'Battle', 'start battle navigates to battle scene');
  ok(!!cc.sys.localStorage.getItem(key), 'authoritative handoff saved');
  launcher.onDestroy();
  nextScene = null;
  launcher = create('battle');
  await flush();
  ok(launcher.host?.getPhase() === 'player', 'battle scene restores live battle phase');
  ok(!cc.sys.localStorage.getItem(key), 'handoff consumed once');
  launcher.toggleRoute();
  ok(nextScene === 'Fortress', 'battle returns to fortress');
  launcher.onDestroy();
  // No handoff: opening Battle.scene directly must not create a deployment UI.
  nextScene = null;
  launcher = create('battle');
  await flush();
  ok(launcher.host?.getPhase() === 'player' || nextScene === 'BattlePreparation',
     'direct battle scene either starts valid default battle or opens preparation');
  launcher.onDestroy();
  console.log('FINAL_SCENE_ROUTING_OK ' + checks);
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
