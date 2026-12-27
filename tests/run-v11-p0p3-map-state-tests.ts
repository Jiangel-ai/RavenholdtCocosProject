import { calculateDeploymentLayoutV11 } from '../assets/scripts/BattleView/TacticalUILayoutV11';
import { calculateBattlefieldLayoutV11 } from '../assets/scripts/BattleView/TacticalCombatPresentationV11';
import { tacticalGridAt, tacticalGridCenter } from '../assets/scripts/BattleView/map/TacticalMapProjection';
import { TacticalMapPanController } from '../assets/scripts/BattleView/input/TacticalMapPanController';
import { containsTacticalPoint } from '../assets/scripts/BattleView/input/TacticalGeometry';
import { createTacticalSceneViewState, createDeploymentUIState, createBattleInteractionState,
    createDetailViewState } from '../assets/scripts/BattleView/core/TacticalViewState';
import { TacticalSceneCoordinator } from '../assets/scripts/BattleView/core/TacticalSceneCoordinator';
import type { TacticalPlaytestControllerV11 } from '../assets/scripts/Battle/Engine/V11/TacticalPlaytestController';

let assertions = 0;
function check(v: boolean, label: string): void { if (!v) throw Error('FAIL: ' + label); assertions++; }

for (const [width, height] of [[1560,720],[1280,720],[960,720],[960,640],[740,360],[640,960]]) {
    for (const layout of [calculateDeploymentLayoutV11(width, height, 6, 4).map,
        calculateBattlefieldLayoutV11(width, height, 6, 4).map]) {
        for (const pan of [{ x: 0, y: 0 }, { x: 40, y: -55 }, { x: -71, y: 67 }]) {
            for (let y = 0; y < 4; y++) for (let x = 0; x < 6; x++) {
                const center = tacticalGridCenter({ x, y }, layout);
                const actual = tacticalGridAt({ x: center.x + pan.x, y: center.y + pan.y }, layout, pan);
                check(actual?.x === x && actual.y === y, `grid inverse ${width}x${height} ${x},${y}`);
            }
            const tl = tacticalGridCenter({ x: 0, y: 0 }, layout);
            check(tacticalGridAt({ x: tl.x + pan.x - layout.cell, y: tl.y + pan.y }, layout, pan) === null,
                'outside map remains outside');
        }
    }
}
const scene = createTacticalSceneViewState();
let updated = 0;
const pan = new TacticalMapPanController(scene, () => ({ width: 1000, height: 500 }), () => { updated++; });
check(scene.mapPan.x === 0 && scene.mapPan.y === 0, 'initial pan reset');
pan.start({ x: 50, y: 80 });
pan.move({ x: 53, y: 83 });
check(!pan.hasMoved, 'movement below 8px remains a tap');
check(scene.mapPan.x === 0 && scene.mapPan.y === 0, 'tap does not translate map');
pan.move({ x: 1000, y: -600 });
check(pan.hasMoved, 'movement above threshold starts pan');
check(scene.mapPan.x === 420 && scene.mapPan.y === -210, 'pan clamps to 42% viewport');
check(updated === 1, 'pan callback once above threshold');
check(pan.end() && !pan.isActive && pan.hasMoved, 'pan end preserves moved for tile tap suppression');
pan.cancel();
check(!pan.hasMoved, 'cancel clears gesture state');
pan.reset();
check(scene.mapPan.x === 0 && scene.mapPan.y === 0, 'reset re-centers view');
check(containsTacticalPoint({ x: 50, y: -10 }, { x: 0, y: 0, w: 100, h: 20 }), 'rect border inclusive');
check(!containsTacticalPoint({ x: 51, y: -10 }, { x: 0, y: 0, w: 100, h: 20 }), 'outside rectangle');
const deployment = createDeploymentUIState();
const battle = createBattleInteractionState();
const detail = createDetailViewState();
check(deployment.selectedHeroId === null && deployment.activeTab === 'detail', 'fresh deployment UI selection');
check(battle.selectedHeroId === null && battle.pending === null, 'fresh battle draft is empty');
check(detail.target === null && detail.displayMode === 'dynamic', 'fresh details do not inherit deployment');
deployment.filters.profession = ['guardian'];
check(!createDeploymentUIState().filters.profession, 'phase state factories never share mutable filters');
const c = new TacticalSceneCoordinator();
let stage: 'deployment' | 'player' = 'deployment';
const fake = { getPhase: () => stage } as TacticalPlaytestControllerV11;
c.bind(fake);
check(c.observeTransition() === null, 'same authority phase does not fake a transition');
stage = 'player';
const trans = c.observeTransition();
check(trans?.from === 'deployment' && trans.to === 'player', 'authority stage conversion observed');
check(c.observeTransition() === null, 'phase conversion emitted at most once');
c.dispose();
console.log('V11_P0_P3_MAP_STATE_TESTS_OK', assertions);
