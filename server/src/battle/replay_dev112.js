'use strict';
/** Server-only V11 replay adapter. Input is a bounded JSON message on stdin.
 * NEVER accepts client snapshots, result or reward numbers. Must be built with
 * `tsc -p tests/tsconfig.core.json` before starting the dev server.
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const controllerPath = path.join(ROOT,'tests/.build/assets/scripts/Battle/Engine/V11/TacticalPlaytestController.js');
let Controller;
try { Controller = require(controllerPath).TacticalPlaytestControllerV11; }
catch (_) { process.stderr.write('V11_BUILD_MISSING\n'); process.exit(3); }
function invalid(reason) { throw Error(reason); }
function replay(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      !Array.isArray(input.commands) || input.commands.length > 256 ||
      typeof input.contentPath !== 'string' || typeof input.scenarioId !== 'string') invalid('invalid input');
  const pack = JSON.parse(fs.readFileSync(input.contentPath,'utf8'));
  const host = new Controller(pack,input.scenarioId,'blue');
  host.startBattle();
  for (const cmd of input.commands) {
    if (!cmd || typeof cmd !== 'object' || Array.isArray(cmd) || host.getOutcome()) invalid('command after finish');
    if (cmd.type === 'ackStory') {
      if (pack.ravenholdtProfile?.approval !== 'development_only' || typeof cmd.presentationId !== 'string' || host.peekStoryPresentation()?.id !== cmd.presentationId) invalid('illegal story acknowledgement');
      host.acknowledgeStoryPresentation(cmd.presentationId);
    } else if (cmd.type === 'endHero') {
      if (typeof cmd.unitId !== 'string' || !host.endHero(cmd.unitId)) invalid('illegal endHero');
    } else if (cmd.type === 'act') {
      if (typeof cmd.unitId !== 'string' || !['move','cast','wait','continue','interact'].includes(cmd.kind)) invalid('invalid action');
      const opt = cmd.options || {};
      if (typeof opt !== 'object' || Array.isArray(opt)) invalid('invalid action options');
      const plan=host.plan(cmd.unitId,cmd.kind,opt);
      if (!plan.valid || !host.commit(plan)) invalid('illegal action');
    } else invalid('unknown command');
  }
  const saved=host.save();
  // The record is server-created; it is useful for clients to render/reconnect.
  // It is NEVER used as input to judge settlement or legality.
  return {phase:host.getPhase(),outcome:host.getOutcome(),
          round:host.battle?.getRound() || 0,state:saved};
}
let incoming='';
process.stdin.setEncoding('utf8');
process.stdin.on('data',chunk=>{incoming+=chunk;if(incoming.length>250000){process.stderr.write('INPUT_TOO_LARGE\n');process.exit(2);}});
process.stdin.on('end',()=>{
  try { process.stdout.write(JSON.stringify({ok:true,...replay(JSON.parse(incoming))})); }
  catch (_) { process.stdout.write(JSON.stringify({ok:false,error:'INVALID_ACTION_LOG'})); process.exitCode=2; }
});
