/**
 * M2-2A · 16 栋 × 全等级 逐栋逐级对拍（content ↔ golden ↔ 设计文档锚点）
 *
 * 判据（M2_开工计划 §3 · 2A 第一条）：
 *   「16 栋 × 等级数 的 cost / buildDurationSec / produces 与策划表**逐栋逐级点名**比对
 *     （照 golden 的做法，不许只报"N 条通过"）。」
 *
 * 三源关系（本文件是它们之间唯一的机器判据）：
 *   02_要塞数值与曲线.md  §1.1~§1.16 + §3.1/§3.2   —— 人写的策划表（唯一真相源）
 *     ↓ tools/gen_building_tables.py（不入库，跑一次出快照）
 *   tests/fixtures/fortress/building-tables.golden.json —— 策划表的机器可读快照（入库）
 *     ↓ 同上脚本 --write-content
 *   assets/resources/fortress/fortress_content.json   —— 运行时内容表（入库）
 *
 * 为什么必须"逐格"而不是"条数"：16 栋共 350 级、每级最多 5 个消耗项 + 时长 + 产量，
 * 合计 ≈ 1500 个格子。任何"抽查 20 格通过 → 整表通过"的写法都漏得掉 1480 格，
 * 而漏掉的那格恰好可能是玩家第一天就会点的那级。本文件的做法是：
 *   **逐格比对并收集差异，差异列表必须为空**——失败时打印的是
 *   `PR05 Lv27 buildDurationSec 期望 182400 实际 187200`，不是"N 条中 1 条失败"。
 *
 * 三条不许偷懒的纪律：
 *   1. **不复用 content 的展开结果来自证**：`produces` 由 content 加载时按曲线展开，
 *      若拿展开值再比展开值就是恒真。§E 用 §3.2 的 K(Lv) 公式**独立重算**一遍，
 *      并且严格按「先整数乘、后除 10000」的次序（改次序会在这条断言上现形）。
 *   2. **字面值锚点手抄自策划表**：§C 里的 62035 / 322500 / 421.92 等数字是照 02 文档
 *      敲进来的，不经 golden。golden 若被手改坏，§B 会跟着坏而 §C 不会——两条一起才闭环。
 *   3. **不变量单独成段**：单调性 / 连续性 / Lv1 无消耗 这些是"表看起来对"最容易骗过人的地方
 *      （倒序、跳级、Lv1 带消耗都能让逐格比对通过，只要两边一起错）。
 *
 * 本机无 @types/node：沿用工程惯例的 declare function require + 裸 require。
 */

declare function require(id: string): any;
declare const process: { argv: string[]; cwd(): string; exit(code: number): void };

const fs = require('fs');
const path = require('path');

import { parseFortressContent } from '../assets/scripts/Fortress/State/FortressContent';
import { createFortressProjection } from '../assets/scripts/Fortress/Simulation/FortressProjection';
import { upgradeBuilding, claimUpgrade } from '../assets/scripts/Fortress/State/FortressAuthority';
import { BUILD_QUEUE_STATUS } from '../assets/scripts/Fortress/FortressContracts';
import type {
    FortressContent,
    FortressSnapshot,
    BuildingDef,
} from '../assets/scripts/Fortress/FortressContracts';

let assertions = 0;
function check(v: boolean, label: string): void {
    if (!v) throw Error('FAIL: ' + label);
    assertions++;
}

const ROOT = process.cwd();
const readJson = (p: string): any => JSON.parse(fs.readFileSync(p, 'utf8'));

const contentRaw = readJson(path.join(ROOT, 'assets', 'resources', 'fortress', 'fortress_content.json'));
const golden = readJson(path.join(ROOT, 'tests', 'fixtures', 'fortress', 'building-tables.golden.json'));
const hotspots = readJson(path.join(ROOT, 'assets', 'resources', 'fortress', 'hotspots.json'));

const parsed = parseFortressContent(contentRaw);
check(parsed !== null, 'fortress_content.json 通过 ContentValidator（对拍前先证明输入合法）');
const content = parsed as FortressContent;

/** 差异收集器：每条都点名「哪栋 / 哪级 / 哪个字段 / 期望 / 实际」。 */
const diff: string[] = [];
let cells = 0;
function cellEq(where: string, actual: unknown, expected: unknown): void {
    cells++;
    if (actual !== expected) {
        diff.push(`${where} 期望 ${JSON.stringify(expected)} 实际 ${JSON.stringify(actual)}`);
    }
}

// ── A. golden 自身完整性（16 栋 / 350 级 / id 唯一）──────────────────────────
check(Array.isArray(golden.buildings), 'golden.buildings 是数组');
check(golden.buildings.length === 16, 'golden 覆盖 16 栋（实际 ' + golden.buildings.length + '）');
check(golden.totals.buildings === golden.buildings.length, 'golden.totals.buildings 与实条目一致');
const goldenLevelTotal = golden.buildings.reduce(
    (n: number, b: any) => n + b.levels.length, 0);
check(goldenLevelTotal === golden.totals.levels, `golden 级数合计 = totals.levels（${goldenLevelTotal}）`);
check(goldenLevelTotal === 350, 'golden 级数合计 = 350（16 栋逐栋等级上限之和）');
const goldenIds = golden.buildings.map((b: any) => b.id);
check(new Set(goldenIds).size === 16, 'golden 的 buildingId 唯一');
const contentIds = content.buildings.map((b) => b.id);
check(goldenIds.length === contentIds.length
    && goldenIds.every((id: string) => contentIds.indexOf(id) >= 0),
    'golden 与 content 的建筑集合逐栋一致');

// ── B. 逐栋逐级逐格对拍（cost / buildDurationSec / produces）─────────────────
// 顺序按 golden（= 02 §1.1~§1.16 的文档顺序），content 按 id 索引——
// 顺序不一致本身就是一处要报的差异（玩家看到的列表顺序来自 content）。
for (let gi = 0; gi < golden.buildings.length; gi++) {
    const gb = golden.buildings[gi];
    const cb = content.buildings.find((b) => b.id === gb.id);
    if (cb === undefined) {
        diff.push(`${gb.id} 内容表整栋缺失（golden §${gb.sourceSection} 有 ${gb.levels.length} 级）`);
        continue;
    }
    cellEq(`${gb.id}.name`, cb.name, gb.name);
    cellEq(`${gb.id}.maxLevel`, cb.maxLevel, gb.maxLevel);
    cellEq(`${gb.id}.levels.length`, cb.levels.length, gb.levels.length);
    check(content.buildings.indexOf(cb) === gi, `${gb.id} 在内容表中的顺序与文档一致（第 ${gi + 1} 栋）`);

    for (const gl of gb.levels) {
        const cl = cb.levels[gl.level - 1];
        if (cl === undefined) {
            diff.push(`${gb.id} Lv${gl.level} 内容表缺该级定义`);
            continue;
        }
        const at = `${gb.id} Lv${gl.level}`;
        cellEq(`${at}.level`, cl.level, gl.level);
        cellEq(`${at}.buildDurationSec`, cl.buildDurationSec, gl.buildDurationSec);

        const gc = gl.cost ?? {};
        const cc = cl.cost ?? {};
        const gk = Object.keys(gc).sort();
        const ck = Object.keys(cc).sort();
        cells++;
        if (gk.join(',') !== ck.join(',')) {
            diff.push(`${at}.cost 资源集合 期望 [${gk}] 实际 [${ck}]`);
        }
        for (const r of gk) cellEq(`${at}.cost.${r}`, cc[r], gc[r]);

        const gp = gl.produces ?? null;
        const cp = cl.produces ?? null;
        if (gp === null || cp === null) {
            cells++;
            if (gp !== cp) {
                diff.push(`${at}.produces 期望 ${JSON.stringify(gp)} 实际 ${JSON.stringify(cp)}`);
            }
            continue;
        }
        const gpk = Object.keys(gp).sort();
        const cpk = Object.keys(cp).sort();
        cells++;
        if (gpk.join(',') !== cpk.join(',')) {
            diff.push(`${at}.produces 资源集合 期望 [${gpk}] 实际 [${cpk}]`);
        }
        for (const r of gpk) cellEq(`${at}.produces.${r}`, cp[r], gp[r]);
    }
}
check(diff.length === 0,
    `逐栋逐级逐格一致（共 ${cells} 格），差异 ${diff.length} 处：\n  ` + diff.join('\n  '));
check(cells >= 1500, `比对的格子数达到全表量级（${cells} >= 1500，防止循环被悄悄缩成几栋）`);

// ── C. 字面值锚点（手抄自 02，不经 golden）──────────────────────────────────
// 这些数字是照策划表正文敲的；golden 被改坏时本节仍会红，反之亦然。
const byId = (id: string): BuildingDef => {
    const d = content.buildings.find((b) => b.id === id);
    if (d === undefined) throw Error('FAIL: 内容表缺少 ' + id);
    return d;
};
const lv = (id: string, level: number) => byId(id).levels[level - 1];

check(byId('HL01').name === '黑鸦大厅' && byId('HL01').maxLevel === 30, 'HL01 黑鸦大厅 / 上限 30');
check(lv('HL01', 1).cost === undefined && lv('HL01', 1).buildDurationSec === undefined,
    'HL01 Lv1 无消耗无时长（解锁即落成，04 §2.3）');
const hl2 = lv('HL01', 2).cost!;
check(hl2.material === 120 && hl2.soul === 60 && hl2.gold === 300,
    'HL01 Lv2 消耗 = 建材 120 / 灵魂 60 / 金币 300（02 §1.1）');
check(lv('HL01', 2).buildDurationSec === 900, 'HL01 Lv2 时长 = 900s（15 分，02 §1.1）');
const hl30 = lv('HL01', 30).cost!;
check(hl30.material === 62035 && hl30.soul === 31015 && hl30.gold === 155095,
    'HL01 Lv30 消耗 = 62035 / 31015 / 155095（02 §1.1 满级行）');
check(lv('HL01', 30).buildDurationSec === 322500, 'HL01 Lv30 时长 = 322500s（5375 分）');

check(lv('PR01', 1).produces!.wood === 60, 'PR01 Lv1 产木材 60/h（= 基础率 × K(1)）');
check(lv('PR01', 30).produces!.wood === 421.92, 'PR01 Lv30 产木材 421.92/h（60 × 70320 / 10000）');
check(lv('PR05', 1).produces!.gold === 120, 'PR05 Lv1 产金币 120/h（基础率）');
check(lv('PR05', 30).produces!.gold === 843.84, 'PR05 Lv30 产金币 843.84/h（120 × 70320 / 10000）');
// 2026-11-08 修订格：原表沿用 v2.x「1.28 续增 + 72h 封顶」写成 2923/3741/4320×4，
// 按 §1.0 时长曲线重算后为 2670/2855/3040/3220/3405/3585。此断言钉住修订结果。
check(lv('PR05', 25).buildDurationSec === 160200, 'PR05 Lv25 时长 = 160200s（2670 分，02 §1.7 修订）');
check(lv('PR05', 30).buildDurationSec === 215100, 'PR05 Lv30 时长 = 215100s（3585 分，02 §1.7 修订）');
check(lv('PR06', 1).produces === undefined && lv('PR06', 30).produces === undefined,
    'PR06 鸦巢粮仓 30 级全无产量（它是容器，不是生产建筑）');
check(byId('HL02').maxLevel === 10 && byId('MI01').maxLevel === 20
    && byId('RE01').maxLevel === 20 && byId('RE02').maxLevel === 15,
    '各栋上限与 02 §1 标题一致（10 / 20 / 20 / 15）');

// ── D. 不变量（逐格相等挡不住"两边一起错"）──────────────────────────────────
for (const b of content.buildings) {
    check(b.levels.length === b.maxLevel, `${b.id} levels 覆盖到 maxLevel（${b.maxLevel}）`);
    let prevDur = 0;
    const prevCost: Record<string, number> = {};
    const prevProd: Record<string, number> = {};
    for (let i = 0; i < b.levels.length; i++) {
        const l = b.levels[i];
        check(l.level === i + 1, `${b.id} 第 ${i + 1} 项 level 连续（实际 ${l.level}）`);
        if (i === 0) {
            check(l.buildDurationSec === undefined || l.buildDurationSec === 0,
                `${b.id} Lv1 不占建造时长`);
            check(l.cost === undefined || Object.keys(l.cost).length === 0,
                `${b.id} Lv1 不消耗资源`);
        } else {
            check(typeof l.buildDurationSec === 'number' && l.buildDurationSec > 0,
                `${b.id} Lv${l.level} 有正的 buildDurationSec`);
            check(l.cost !== undefined && Object.keys(l.cost).length > 0,
                `${b.id} Lv${l.level} 有消耗项`);
            check((l.buildDurationSec as number) >= prevDur,
                `${b.id} Lv${l.level} 时长不下降（${prevDur} → ${l.buildDurationSec}）`);
            prevDur = l.buildDurationSec as number;
            for (const r of Object.keys(l.cost ?? {})) {
                const v = l.cost![r];
                check(v > 0, `${b.id} Lv${l.level} cost.${r} 为正（${v}）`);
                check(prevCost[r] === undefined || v >= prevCost[r],
                    `${b.id} Lv${l.level} cost.${r} 不下降（${prevCost[r]} → ${v}）`);
                prevCost[r] = v;
            }
            if (l.produces !== undefined) {
                for (const r of Object.keys(l.produces)) {
                    const v = l.produces[r];
                    check(v > 0, `${b.id} Lv${l.level} produces.${r} 为正（${v}）`);
                    check(prevProd[r] === undefined || v > prevProd[r],
                        `${b.id} Lv${l.level} produces.${r} 严格上升（${prevProd[r]} → ${v}）`);
                    prevProd[r] = v;
                }
            }
        }
    }
}

// ── E. 产出曲线独立复算（02 §3.1：rate = base × K(Lv) / 10000）──────────────
// 与 FortressState/FortressContent 的 expandProduces 是**两份**实现：
// 这里按文档公式手写一遍，谁算错另一份就会红。次序按纪律「先整数乘、后除 10000」——
// 先除后乘在多数等级上差 1 ulp，`!==` 会立刻抓住（Python 侧同一个坑由 golden 兜住）。
const curve = content.fortress.productionCurve;
check(curve.constantBp === 10000 && curve.linearBp === 1500 && curve.quadraticBp === 20,
    '产出曲线 = 10000 / 1500 / 20 bp（02 §3.1）');
cellEq('productionCurve.constantBp（golden）', curve.constantBp, golden.productionCurve.constantBp);
cellEq('productionCurve.linearBp（golden）', curve.linearBp, golden.productionCurve.linearBp);
cellEq('productionCurve.quadraticBp（golden）', curve.quadraticBp, golden.productionCurve.quadraticBp);

const kbp = (level: number): number => {
    const n = level - 1;
    return curve.constantBp + curve.linearBp * n + curve.quadraticBp * n * n;
};
check(kbp(1) === 10000 && kbp(30) === 70320, 'K(1) = 10000、K(30) = 70320（02 §3.2 表首末行）');

let curveCells = 0;
const curveDiff: string[] = [];
for (const b of content.buildings) {
    if (b.production === undefined) {
        // 非生产建筑：任何一级都不许有 produces（否则投影会平白多出一条产出）
        for (const l of b.levels) {
            curveCells++;
            if (l.produces !== undefined) curveDiff.push(`${b.id} Lv${l.level} 无 production 却有 produces`);
        }
        continue;
    }
    // golden 的 baseRatesPerHour 是 {建筑id: 速率} 的扁平表（每栋只产一种资源，02 §3.1）
    const baseRate = golden.baseRatesPerHour[b.id];
    const rates = Object.keys(b.production);
    curveCells++;
    if (rates.length !== 1) {
        curveDiff.push(`${b.id} 生产建筑应恰好产出 1 种资源（实际 ${rates.length}）`);
    }
    curveCells++;
    if (baseRate !== b.production[rates[0]]) {
        curveDiff.push(`${b.id} 基础率 ${rates[0]} 期望 ${JSON.stringify(baseRate)} 实际 ${b.production[rates[0]]}`);
    }
    for (const l of b.levels) {
        const expect: Record<string, number> = {};
        for (const r of Object.keys(b.production)) {
            expect[r] = b.production[r] * kbp(l.level) / 10000;
        }
        const actual = l.produces ?? {};
        const ek = Object.keys(expect).sort();
        const ak = Object.keys(actual).sort();
        curveCells++;
        if (ek.join(',') !== ak.join(',')) {
            curveDiff.push(`${b.id} Lv${l.level} 产量键集合 期望 [${ek}] 实际 [${ak}]`);
            continue;
        }
        for (const r of ek) {
            curveCells++;
            if (actual[r] !== expect[r]) {
                curveDiff.push(`${b.id} Lv${l.level} ${r} 期望 ${expect[r]} 实际 ${actual[r]}`);
            }
        }
    }
}
check(curveDiff.length === 0,
    `产出曲线独立复算一致（${curveCells} 格），差异 ${curveDiff.length} 处：\n  ` + curveDiff.join('\n  '));
check(curveCells >= 500, `曲线复算覆盖全表（${curveCells} >= 500）`);

// ── F. 解锁链路（HL01 Lv2/Lv3 → 落成 Lv1；建筑位 6→9→16）────────────────────
// 内容侧：已解锁建筑数按 fortressLevel 门槛分布。这组数字是照 02 §1.x 的
// unlockRequires 手点出来的（不是从 content 反算），所以它能抓到"某人顺手把门槛从 2 改成 1"。
const UNLOCKED_BY_LEVEL: Record<number, number> = {
    1: 4, 2: 5, 3: 7, 4: 9, 5: 11, 6: 13, 7: 14, 8: 15, 9: 15, 10: 16,
};
for (const key of Object.keys(UNLOCKED_BY_LEVEL)) {
    const level = Number(key);
    const n = content.buildings.filter(
        (b) => (b.unlockRequires.fortressLevel ?? 0) <= level).length;
    check(n === UNLOCKED_BY_LEVEL[level],
        `要塞 Lv${level} 已解锁建筑数 = ${UNLOCKED_BY_LEVEL[level]}（实际 ${n}）`);
}

/** 最小可用快照：资源管够、容量管够，只留"解锁补建"这一条路径要验。 */
const big = 10 ** 9;
const mkSnap = (): FortressSnapshot => ({
    fortress: { level: 1, version: 0, lastSettledAt: 0 },
    storageCap: { wood: big, stone: big, material: big, soul: big, gold: big },
    capOfflineH: 6,
    queueSlots: { base: 2, paidExt: 0, monthlyCard: 0, total: 2 },
    resources: { wood: big, stone: big, material: big, soul: big, gold: big },
    buildings: content.buildings
        .filter((b) => (b.unlockRequires.fortressLevel ?? 0) <= 1)
        .map((b) => ({ buildingId: b.id, level: 1 })),
    buildQueue: [],
    tech: { done: [], researching: [] },
});

const start = mkSnap();
check(start.buildings.length === 4, '起始快照 = 要塞 Lv1 的 4 栋（HL01/HL02/PR01/PR02）');
const proj1 = createFortressProjection(start, content, hotspots, 0);
check(proj1.buildingSlots() === 6, '要塞 Lv1 建筑位 = 6（内容表 keepLevel=1 档）');

/** 升 HL01 到下一级并立即收取（收取才写回等级 + 触发落成，04 §2.4a）。 */
function upgradeKeepAndClaim(snap: FortressSnapshot, atMs: number): FortressSnapshot {
    const up = upgradeBuilding({ snapshot: snap, content, buildingId: 'HL01', nowMs: atMs });
    if (!up.ok) throw Error('FAIL: HL01 升级被拒 code=' + up.code + ' ' + up.message);
    const done = claimUpgrade({
        snapshot: up.snapshot, content, queueId: up.queueItem.queueId,
        nowMs: up.queueItem.completeAt,
    });
    if (!done.ok) throw Error('FAIL: HL01 收取被拒 code=' + done.code + ' ' + done.message);
    return done.snapshot;
}

const at2 = upgradeKeepAndClaim(start, 1000);
check(at2.fortress.level === 2, 'HL01 升 Lv2 后要塞等级 = 2（大厅是等级载体）');
const lv2Ids = at2.buildings.map((b) => b.buildingId);
check(lv2Ids.indexOf('PR03') >= 0, 'HL01 Lv2 → 锻铁炉 PR03「解锁即落成」进 buildings[]');
check(at2.buildings.find((b) => b.buildingId === 'PR03')!.level === 1, 'PR03 落成即 Lv1（不存在 Lv0 实例）');
check(at2.buildings.length === 5, 'Lv2 后共 5 栋（4 + PR03）');
const proj2 = createFortressProjection(at2, content, hotspots, 0);
check(proj2.buildingSlots() === 9, '要塞 Lv2 建筑位 = 9');

const at3 = upgradeKeepAndClaim(at2, 1000 + 900 * 1000);
check(at3.fortress.level === 3, 'HL01 升 Lv3 后要塞等级 = 3');
const lv3Ids = at3.buildings.map((b) => b.buildingId);
check(lv3Ids.indexOf('PR04') >= 0 && lv3Ids.indexOf('MI01') >= 0,
    'HL01 Lv3 → 灵魂井 PR04 与酒馆 MI01 同时落成（门槛同为 3）');
check(at3.buildings.find((b) => b.buildingId === 'PR04')!.level === 1
    && at3.buildings.find((b) => b.buildingId === 'MI01')!.level === 1,
    'PR04 / MI01 落成即 Lv1');
check(at3.buildings.length === 7, 'Lv3 后共 7 栋（5 + PR04/MI01）');
const proj3 = createFortressProjection(at3, content, hotspots, 0);
check(proj3.buildingSlots() === 16, '要塞 Lv3 建筑位 = 16（满档）');
check(at3.buildQueue[0].status === BUILD_QUEUE_STATUS.CLAIMED_EFFECTIVE,
    '收取后队列项状态 = CLAIMED_EFFECTIVE(1)');

// 反证：落成是"补建缺失实例"，不是"每次收取都重刷一遍"——已有实例的等级不许被重置
const at4 = upgradeKeepAndClaim(at3, 1000 + 900 * 1000 + 1140 * 1000);
check(at4.buildings.length === 9, 'Lv4 后共 9 栋（+MI02/PR06，门槛 4）');
check(at4.buildings.find((b) => b.buildingId === 'PR03')!.level === 1,
    '再次收取不重复补建、也不重置既有实例等级');

console.log('TABLES cells=' + (cells + curveCells) + ' 格，断言 ' + assertions + ' 条');
console.log('FORTRESS_TABLES_OK ' + assertions);
