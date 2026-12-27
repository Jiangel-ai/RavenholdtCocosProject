import { uiToCanvasPointV11 } from '../assets/scripts/BattleView/TacticalTouchCoordinatesV11';

let count = 0;
function assert(value: boolean, description: string): void {
    if (!value) throw Error('FAIL ' + description);
    count++;
}
function same(ui: { x: number; y: number }, visible: { width: number; height: number },
    expected: { x: number; y: number }, origin?: { x: number; y: number },
    anchor?: { x: number; y: number }): void {
    const point = uiToCanvasPointV11(ui, visible, origin, anchor);
    assert(!!point && Math.abs(point.x - expected.x) < 1e-6 &&
        Math.abs(point.y - expected.y) < 1e-6,
    `UI (${ui.x},${ui.y}) -> canvas (${expected.x},${expected.y})`);
}
same({ x: 480, y: 320 }, { width: 960, height: 640 }, { x: 0, y: 0 });
same({ x: 0, y: 0 }, { width: 960, height: 640 }, { x: -480, y: -320 });
same({ x: 960, y: 640 }, { width: 960, height: 640 }, { x: 480, y: 320 });
same({ x: 40, y: 20 }, { width: 960, height: 640 }, { x: -440, y: -300 });
same({ x: 427, y: 240 }, { width: 854, height: 480 }, { x: 0, y: 0 });
same({ x: 320, y: 480 }, { width: 640, height: 960 }, { x: 0, y: 0 });
same({ x: 510, y: 330 }, { width: 960, height: 640 }, { x: 0, y: 0 }, { x: 30, y: 10 });
same({ x: 960, y: 640 }, { width: 960, height: 640 }, { x: 0, y: 0 }, undefined, { x: 1, y: 1 });
same({ x: 0, y: 0 }, { width: 960, height: 640 }, { x: 0, y: 0 }, undefined, { x: 0, y: 0 });
assert(uiToCanvasPointV11({ x: NaN, y: 0 }, { width: 960, height: 640 }) === null, 'NaN rejected');
assert(uiToCanvasPointV11({ x: 0, y: 0 }, { width: 0, height: 640 }) === null, 'zero viewport rejected');
assert(uiToCanvasPointV11({ x: 0, y: 0 }, { width: 960, height: Infinity }) === null, 'infinite viewport rejected');
console.log('V11_STAGE10_TOUCH_COORDINATES_OK ' + count);
