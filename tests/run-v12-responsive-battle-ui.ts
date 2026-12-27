/** Pure geometry/contract regression; no editor mock is counted as a real renderer. */
import { calculateTacticalViewportV12, clampTacticalZoomV12, responsiveCommandGridV12 } from
    '../assets/scripts/BattleView/TacticalViewportV12';
import { calculateDeploymentLayoutV11 } from '../assets/scripts/BattleView/TacticalUILayoutV11';
import { calculateBattlefieldLayoutV11 } from '../assets/scripts/BattleView/TacticalCombatPresentationV11';
import { tacticalGridAt, tacticalGridCenter } from '../assets/scripts/BattleView/map/TacticalMapProjection';
let checks = 0;
function ok(condition: unknown, description: string): void { if (!condition) throw Error('FAIL: ' + description); checks++; }
const cases: readonly [number, number, boolean][] = [
    [1560, 720, false], [1280, 720, false], [1040, 720, true], [2360, 1640, true],
];
for (const [actualW, actualH, compact] of cases) {
    const vp = calculateTacticalViewportV12(1560, 720, actualW, actualH);
    const w = vp.width, h = vp.height;
    ok(Math.abs(w - 720 * actualW / actualH) < .01, 'actual window ratio used ' + actualW);
    ok(vp.compact === compact, 'compact mode ' + actualW);
    const deploy = calculateDeploymentLayoutV11(w, h, 6, 4);
    const battle = calculateBattlefieldLayoutV11(w, h, 6, 4);
    ok(deploy.compact === compact, 'deployment mode');
    for (const r of [deploy.topBar, deploy.bottomBar, deploy.roster, deploy.config,
        battle.heroSummary, battle.statusPanel, battle.actionBar, battle.prediction]) {
        ok(r.x - r.w / 2 >= vp.left - 1 && r.x + r.w / 2 <= vp.right + 1,
            'all panels in viewport ' + actualW);
    }
    ok(battle.prediction.w <= 245 && battle.prediction.h <= 213,
        'compact prediction 1/4 area');
    ok(battle.actionBar.x - battle.actionBar.w / 2 >= battle.statusPanel.x + battle.statusPanel.w / 2,
        'command grid does not overlap hero detail');
    const slots = responsiveCommandGridV12(battle.actionBar.x, battle.actionBar.y,
        battle.actionBar.w - 24, battle.actionBar.h - 26, 8);
    ok(slots.length === 8, 'all eight commands representable');
    ok(slots.every(s => s.x - s.w/2 >= battle.actionBar.x - battle.actionBar.w/2 - 1 &&
        s.x + s.w/2 <= battle.actionBar.x + battle.actionBar.w/2 + 1 &&
        s.y - s.h/2 >= battle.actionBar.y - battle.actionBar.h/2 - 1 &&
        s.y + s.h/2 <= battle.actionBar.y + battle.actionBar.h/2 + 1),
        'button grid inside bar');
    for (const zoom of [.65, 1, 1.5, 1.8]) {
        const projection = { ...battle.map, cell: battle.map.cell * zoom };
        const tile = { x: 3, y: 2 }, pan = { x: 23, y: -17 };
        const center = tacticalGridCenter(tile, projection);
        const inverse = tacticalGridAt({ x: center.x + pan.x, y: center.y + pan.y }, projection, pan);
        ok(inverse?.x === tile.x && inverse?.y === tile.y, 'pan and zoom roundtrip');
    }
}
ok(clampTacticalZoomV12(.2) === .65 && clampTacticalZoomV12(9) === 1.8, 'zoom range');
ok(clampTacticalZoomV12(1.237) === 1.24, 'zoom quantized');
for (const bad of [[1560,720,0,720],[1560,720,2360,0],[0,720,1000,720]]) {
    let threw = false; try { calculateTacticalViewportV12(...(bad as [number,number,number,number])); } catch { threw = true; }
    ok(threw, 'invalid viewport rejected');
}
console.log('V12_RESPONSIVE_BATTLE_UI_OK', checks);
