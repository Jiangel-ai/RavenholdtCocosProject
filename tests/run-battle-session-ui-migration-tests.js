'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
let assertions = 0;
function check(condition, message) {
  if (!condition) throw new Error('FAIL ' + message);
  assertions++;
}
function source(relative) { return fs.readFileSync(path.join(root, relative), 'utf8'); }
const interaction = source('assets/scripts/BattleView/combat/BattleInteractionController.ts');
const hud = source('assets/scripts/BattleView/combat/BattleHUD.ts');
const prediction = source('assets/scripts/BattleView/combat/BattlePredictionPanel.ts');
const detail = source('assets/scripts/BattleView/details/TacticalDetailPanel.ts');
const mapOverlay = source('assets/scripts/BattleView/map/TacticalMapOverlay.ts');
const mapView = source('assets/scripts/BattleView/map/TacticalMapView.ts');
const featurePort = source('assets/scripts/BattleView/core/TacticalFeaturePort.ts');
const view = source('assets/scripts/BattleView/V11TacticalBattleView.ts');
const sessionTypes = source('assets/scripts/Battle/Session/contracts/BattleSessionTypes.ts');

check(interaction.includes('session.preview('), 'combat interaction creates previews through SessionPort');
check(interaction.includes('session.commit(preview.previewId)'), 'combat interaction commits opaque preview token');
check(interaction.includes('session.endActivation(unitId)'), 'standby command routes through SessionPort');
check(!/host\.(plan|commit|endHero)\s*\(/.test(interaction), 'interaction controller has no direct host write path');
check(!/TacticalDraftV11/.test(interaction), 'interaction controller does not retain engine draft type');
check(featurePort.includes('BattleSessionPort') && featurePort.includes('BattleReadModel'), 'feature port exposes session and read model');
check(featurePort.includes('pending: BattlePreview | null'), 'UI pending state is detached preview DTO');
check(hud.includes('this.port.readModel') && !/host\.(plan|getUnit|getSkills|getBasicAttackId|getRemainingMoves|getRemainingActions)\s*\(/.test(hud),
  'combat HUD reads projected data rather than authority queries');
check(prediction.includes('BattlePreview') && !prediction.includes('TacticalDraftV11') && !prediction.includes('host.getName'),
  'prediction panel consumes detached preview and read-model names');
check(detail.includes('formatBattleReadModelUnitDetailLinesV11') && !/host\.(getUnit|battle\.)/.test(detail),
  'combat detail panel uses projected unit data');
check(mapOverlay.includes('BattleReadModel') && mapOverlay.includes('model?.units') && !mapOverlay.includes('host.battle'),
  'map overlay reads combat state from BattleReadModel');
check(!/host\.(findAttackPosition|findInteractionPosition|getUnit|getSkills|getBasicAttackId|battle\.)\s*\(/.test(mapView),
  'map view has no authority combat query path');
check(view.includes('new TacticalV11SessionAdapter(host)') && view.includes('this.session.subscribe(') && view.includes('this.session?.dispose()'),
  'battle view owns and releases Session adapter lifecycle');
check(view.includes('this.session?.getReadModel().phase') && !view.includes('host.battle!.getRound()'),
  'battle view phase/round reads use Session projection');
check(sessionTypes.includes('reactionSummary') && sessionTypes.includes('blockReason'),
  'preview and skill availability DTOs expose presentation-safe data');
check(!/import type \{?\s*TacticalDraftV11/.test(source('assets/scripts/BattleView/core/TacticalViewState.ts')),
  'view state no longer depends on TacticalDraftV11');

console.log('BATTLE_SESSION_UI_MIGRATION_OK assertions=' + assertions);
