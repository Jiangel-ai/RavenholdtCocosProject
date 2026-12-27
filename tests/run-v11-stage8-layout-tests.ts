import { calculateTacticalLayoutV11, tacticalDetailWindowV11, wrapTacticalTextV11 } from
    '../assets/scripts/BattleView/TacticalUILayoutV11';
let assertions = 0;
function ok(value: unknown, description: string): void {
    if (!value) throw Error('FAIL: ' + description);
    assertions++;
}
const resolutions = [
    [960, 640], [1280, 720], [854, 480], [740, 360], [1024, 768], [640, 960],
    [1920, 1080], [800, 450],
];
for (const [w, h] of resolutions) {
    const l = calculateTacticalLayoutV11(w, h, 6, 4);
    ok(l.left === -w / 2 && l.right === w / 2, 'viewport bounds ' + w);
    ok(l.map.cell >= 20 && l.map.cell <= 76, 'map cell clamped ' + w);
    ok(l.map.cx - l.map.cell * 3 >= l.left - 1, 'map left fits ' + w);
    ok(l.map.cx + l.map.cell * 3 <= l.panel.x - l.panel.w / 2, 'map-panel separation ' + w);
    ok(l.panel.x + l.panel.w / 2 <= l.right, 'panel inside ' + w);
    ok(l.footerY > l.bottom && l.headerY < l.top, 'header/footer safe ' + w);
    ok(l.detailTop > l.deployDetailBottom || h <= 360, 'detail viewport ' + w);
    ok(l.portrait === (h > w), 'portrait flag ' + w);
}
const safe = calculateTacticalLayoutV11(960, 640, 6, 4,
    { left: 42, right: 37, top: 20, bottom: 25 });
ok(safe.left === -438 && safe.right === 443, 'notch horizontal safe insets');
ok(safe.top === 300 && safe.bottom === -295, 'notch vertical safe insets');
ok(safe.panel.x + safe.panel.w / 2 <= safe.right, 'safe panel');
ok(safe.map.cx - safe.map.cell * 3 >= safe.left, 'safe map');
const excessive = calculateTacticalLayoutV11(960, 640, 6, 4,
    { left: 900, right: 900, top: 900, bottom: 900 });
ok(excessive.left === -288 && excessive.right === 288, 'extreme insets clamped');
ok(excessive.top === 192 && excessive.bottom === -192, 'extreme vertical clamped');
for (const dims of [[0, 100], [100, 0], [-1, 100], [NaN, 100]]) {
    let rejected = false;
    try { calculateTacticalLayoutV11(dims[0], dims[1], 6, 4); }
    catch { rejected = true; }
    ok(rejected, 'invalid viewport rejected');
}
const samples = [
    '圣光守卫的完整属性、技能、反应与六系抗性全部可阅读',
    'Firebolt deals damage, uses mana, and has cooldown 3.',
    '反击⚔️、援护🛡️、法术反制✨',
    '很长很长很长很长很长很长很长很长很长很长的技能说明',
];
for (const line of samples) {
    const wrapped = wrapTacticalTextV11(line, 80, 11);
    ok(wrapped.length > 1, 'long text wraps');
    ok(wrapped.join('') === line, 'wrapping loses no characters');
    ok(wrapped.every(x => x.length > 0), 'no empty wrap fragments');
}
const detail = Array.from({ length: 30 }, (_, i) => '属性 ' + i);
const first = tacticalDetailWindowV11(detail, 0, 200, 30);
ok(first.count >= 1 && first.count < 30, 'visible lines bounded');
ok(first.lines[0] === '属性 0', 'first line visible');
ok(!first.hasPrevious && first.hasNext, 'initial page state');
const last = tacticalDetailWindowV11(detail, 10000, 200, 30);
ok(last.lines[last.lines.length - 1] === '属性 29', 'last line reachable');
ok(last.hasPrevious && !last.hasNext, 'last page state');
ok(last.offset + last.lines.length === 30, 'last page boundary');
const narrow = tacticalDetailWindowV11(detail, 0, 40, 39);
ok(narrow.count === 1, 'tiny panel still shows one line');
console.log('V11_STAGE8_LAYOUT_TESTS_OK ' + assertions);
