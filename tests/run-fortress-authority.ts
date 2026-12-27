/**
 * S3-D · 要塞权威状态机 TS↔Python 逐脚本对拍 + 不依赖 Python 的性质断言
 *
 * 判据（S3 派工 §2.6-1）：
 *   同一份 fixture 脚本 → TS 权威（State/FortressAuthority.ts）与 Python 权威
 *   （server/src/fortress/authority.py 的 CLI）各产出 {steps, snapshot}，逐字段 deep diff 必须 0，
 *   **含 steps[].ok / steps[].code**——只比终态快照会放过「中间某步返回码错了但后续被覆盖」。
 *
 * 三条工程纪律（S2 教训）：
 *   1. 两侧必须吃同一份起始快照：fixture 内嵌 snapshot，本文件写到临时目录喂给 CLI，
 *      绝不让两处各存一份快照（两份快照必然漂移，届时 diff 报的是快照差异而非实现差异）。
 *   2. 失败不中断脚本：命令失败只记录 ok/code，快照保持不动——这样才能测出「失败后状态未被污染」。
 *   3. core / server 未交付时打印 PENDING-S3-A / PENDING-S3-C 并跳过，**断言留在代码里，不许删**。
 *      （S2 的 run-fortress-content-validate.ts 已立此先例。）
 *
 * 性质断言（不依赖 Python）覆盖派工 §2.6-1 的 ①~⑤，其中 ⑤ 是「如实记录现状」而非「必须如此」，
 * 见该段注释——它记录的是 S1 冻结的容量口径，不是本期可改的 bug。
 *
 * 本机无 @types/node：沿用工程惯例的 declare function require + 裸 require（§0.6）。
 */

declare function require(id: string): any;
declare const process: { argv: string[]; cwd(): string; exit(code: number): void };

const fs = require('fs');
const path = require('path');
const os = require('os');
const childProcess = require('child_process');

import { parseFortressContent } from '../assets/scripts/Fortress/State/FortressContent';
import { createFortressMockServer } from '../assets/scripts/Fortress/State/Transport/FortressMockServer';
import {
    FORTRESS_ERROR_CODES,
    BUILD_QUEUE_STATUS,
    TASK_TYPE,
} from '../assets/scripts/Fortress/FortressContracts';
import type {
    FortressContent,
    FortressSnapshot,
    BuildQueueItemDTO,
} from '../assets/scripts/Fortress/FortressContracts';

let assertions = 0;
function check(v: boolean, label: string): void {
    if (!v) throw Error('FAIL: ' + label);
    assertions++;
}

const ROOT = process.cwd();
const contentPath = path.join(ROOT, 'assets', 'resources', 'fortress', 'fortress_content.json');
const AUTHORITY_TS = path.join(ROOT, 'assets', 'scripts', 'Fortress', 'State', 'FortressAuthority.ts');
const AUTHORITY_PY = path.join(ROOT, 'server', 'src', 'fortress', 'authority.py');
const SCRIPTS_DIR = path.join(ROOT, 'server', 'fixtures', 'authority-scripts');

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** 逐字段 diff（键集合也比），沿用 run-fortress-content-validate.ts 的同一手法。 */
function deepDiff(a: any, b: any, where: string, out: string[]): void {
    if (Array.isArray(a) || Array.isArray(b)) {
        if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
            out.push(where + ': array shape mismatch');
            return;
        }
        for (let i = 0; i < a.length; i++) deepDiff(a[i], b[i], where + '[' + i + ']', out);
        return;
    }
    if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') {
        const keys: Record<string, boolean> = {};
        for (const k of Object.keys(a)) keys[k] = true;
        for (const k of Object.keys(b)) keys[k] = true;
        for (const k of Object.keys(keys).sort()) deepDiff(a[k], b[k], where + '.' + k, out);
        return;
    }
    if (a !== b) out.push(where + ': TS=' + JSON.stringify(a) + ' != Python=' + JSON.stringify(b));
}

const content = parseFortressContent(JSON.parse(fs.readFileSync(contentPath, 'utf8')));
check(content !== null, 'fortress_content.json 通过 ContentValidator');
const CONTENT = content as FortressContent;

// 判据自检：diff 器不能空转——否则"AUTHORITY_PARITY_OK"可能只是比较函数永远返回空数组。
{
    const probe: string[] = [];
    deepDiff({ steps: [{ ok: true, code: 0 }] }, { steps: [{ ok: false, code: 2007 }] },
        'probe', probe);
    check(probe.length >= 2, 'diff 自检：steps[].ok / steps[].code 的差异必须被抓出（含 2 条）');
}

// ── 交付探测：缺哪一段就报哪一段，逐条说明，不静默降级 ──────────────────────
const REQUIRED_EXPORTS = [
    'upgradeBuilding', 'cancelUpgrade', 'claimUpgrade', 'advanceQueue', 'refundBpOf',
    // S4 新增：产出领取与聚合收取（d— 双端同口径，缺一个就 PENDING，不许静默降级）
    'claimProduction', 'collectAll',
];

let authority: any = null;
const tsReasons: string[] = [];
if (!fs.existsSync(AUTHORITY_TS)) {
    tsReasons.push('State/FortressAuthority.ts 未交付');
} else {
    const mod = require('../assets/scripts/Fortress/State/FortressAuthority');
    const absent = REQUIRED_EXPORTS.filter((n) => typeof mod[n] !== 'function');
    if (absent.length > 0) tsReasons.push('State/FortressAuthority.ts 未导出 ' + absent.join(' / '));
    else authority = mod;
}

let scriptFiles: string[] = [];
if (fs.existsSync(SCRIPTS_DIR)) {
    // fixture 形状（与 server 线共定，2026-11-08）：一个文件同时装起始快照与命令脚本，
    // `{ id, $comment, snapshot, script[] }`。同文件内嵌是刻意的——两份快照分开存必然漂移，
    // 届时 diff 报的是快照差异而不是实现差异，对拍就失去意义。
    scriptFiles = (fs.readdirSync(SCRIPTS_DIR) as string[])
        .filter((f) => f.slice(-5) === '.json')
        .sort();
}
const pyReasons: string[] = [];
if (!fs.existsSync(AUTHORITY_PY)) pyReasons.push('server/src/fortress/authority.py 未交付');
if (scriptFiles.length === 0) {
    pyReasons.push('server/fixtures/authority-scripts/*.json 未交付（对拍至少需 4 个脚本）');
}

if (tsReasons.length > 0) {
    console.log('PENDING-S3-A: ' + tsReasons.join('；')
        + ' → TS↔Python 对拍与 5 条性质断言已就绪待跑通（断言留在代码里，不许删断言凑绿）');
}
if (pyReasons.length > 0) {
    console.log('PENDING-S3-C: ' + pyReasons.join('；')
        + ' → 对拍断言已就绪待跑通（同上，不许删断言凑绿）');
}

interface ScriptStep { ok: boolean; code: number; }
interface AuthorityRun { steps: ScriptStep[]; snapshot: FortressSnapshot; }

/** 按 script 数组顺序在 TS 权威上重放；失败不中断，快照保持上一步的值。
 *  第一步**直接交出入参对象**（不 clone）：否则"就地改入参"这类 bug 会被这层拷贝掩掉，
 *  性质①（入参不可变）就成了空断言。 */
function runTsScript(start: FortressSnapshot, script: any[]): AuthorityRun {
    let snap: FortressSnapshot = start;
    const steps: ScriptStep[] = [];
    for (const cmd of script) {
        const op = String(cmd.op);
        if (op === 'advance') {
            snap = authority.advanceQueue({ snapshot: snap, nowMs: cmd.atMs });
            steps.push({ ok: true, code: 0 });
            continue;
        }
        let res: any;
        if (op === 'upgrade') {
            res = authority.upgradeBuilding({
                snapshot: snap, content: CONTENT, buildingId: cmd.buildingId, nowMs: cmd.atMs,
            });
        } else if (op === 'cancel') {
            res = authority.cancelUpgrade({
                snapshot: snap, content: CONTENT, queueId: cmd.queueId, nowMs: cmd.atMs,
            });
        } else if (op === 'claim') {
            res = authority.claimUpgrade({
                snapshot: snap, content: CONTENT, queueId: cmd.queueId, nowMs: cmd.atMs,
            });
        } else if (op === 'claimProduction') {
            res = authority.claimProduction({
                snapshot: snap, content: CONTENT, nowMs: cmd.atMs,
            });
        } else if (op === 'collect') {
            res = authority.collectAll({
                snapshot: snap, content: CONTENT, nowMs: cmd.atMs,
            });
        } else if (op === 'research') {
            res = authority.researchTech({
                snapshot: snap, content: CONTENT, techId: cmd.techId, nowMs: cmd.atMs,
            });
        } else {
            throw Error('SCRIPT_OP_UNKNOWN: ' + op
                + '（authority-scripts 只允许 upgrade / research / cancel / claim'
                + ' / claimProduction / collect / advance）');
        }
        if (res && res.ok === true) {
            steps.push({ ok: true, code: 0 });
            snap = res.snapshot;
        } else if (res && res.ok === false) {
            steps.push({ ok: false, code: res.code });
        } else {
            throw Error('AUTHORITY_RESULT_SHAPE: ' + op + ' 的返回既非成功也非失败形状');
        }
    }
    return { steps: steps, snapshot: snap };
}

/** 同一脚本交给 Python CLI（§2.5 命令行契约）跑一遍；临时文件用完即删。 */
function runPyScript(start: FortressSnapshot, script: any[], tag: string): AuthorityRun {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortress-auth-'));
    try {
        const snapPath = path.join(dir, 'snapshot.json');
        const scriptPath = path.join(dir, 'script.json');
        fs.writeFileSync(snapPath, JSON.stringify(start), 'utf8');
        fs.writeFileSync(scriptPath, JSON.stringify(script), 'utf8');
        const run = childProcess.spawnSync('python', [
            AUTHORITY_PY,
            '--content', contentPath,
            '--snapshot', snapPath,
            '--script', scriptPath,
        ], { encoding: 'utf8' });
        check(run.status === 0,
            'python authority.py 退出码 0 (script=' + tag + ') status=' + run.status
            + ' stderr=' + run.stderr + ' error=' + run.error);
        const raw = String(run.stdout === undefined ? '' : run.stdout).trim();
        check(raw.length > 0, 'python authority.py stdout 非空 (script=' + tag + ')');
        const parsed = JSON.parse(raw);
        check(Array.isArray(parsed.steps) && parsed.snapshot !== null
            && typeof parsed.snapshot === 'object',
            'python 输出形状为 {steps:[], snapshot:{}} (script=' + tag + ')');
        return { steps: parsed.steps, snapshot: parsed.snapshot };
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

// ── ① TS↔Python 逐脚本对拍 ────────────────────────────────────────────────
let parityScripts = 0;
let paritySteps = 0;
if (authority !== null && pyReasons.length === 0) {
    for (const file of scriptFiles) {
        const doc = JSON.parse(fs.readFileSync(path.join(SCRIPTS_DIR, file), 'utf8'));
        const id = typeof doc.id === 'string' ? doc.id : file;
        const start: FortressSnapshot = doc.snapshot;
        const script: any[] = doc.script;
        check(start !== null && typeof start === 'object' && Array.isArray(start.buildings),
            file + ' 内嵌完整起始快照 snapshot（含 buildings/buildQueue/tech）');
        check(Array.isArray(script) && script.length > 0,
            file + ' 内含非空命令脚本 script[]（§2.5）');

        // 性质①：权威不得修改入参快照。跑之前留一份深拷贝，跑完逐字段比。
        const before = clone(start);
        const tsRun = runTsScript(start, script);
        const inputDiffs: string[] = [];
        deepDiff(start, before, 'inputSnapshot', inputDiffs);
        check(inputDiffs.length === 0,
            id + ': 权威修改了入参快照（纯函数红线）:\n  ' + inputDiffs.join('\n  '));

        const pyRun = runPyScript(start, script, id);
        const diffs: string[] = [];
        deepDiff(tsRun.steps, pyRun.steps, 'steps', diffs);
        deepDiff(tsRun.snapshot, pyRun.snapshot, 'snapshot', diffs);
        check(diffs.length === 0,
            id + ': TS↔Python diff 必须为 0（含 steps[].ok/code）:\n  ' + diffs.join('\n  '));

        parityScripts++;
        paritySteps += tsRun.steps.length;
        console.log('  script ' + id + ': steps=' + tsRun.steps.length + ' diff=0');
    }
    console.log('AUTHORITY_PARITY_OK scripts=' + parityScripts + ' steps=' + paritySteps);
}

// ── ②~⑤ 性质断言（不依赖 Python，只依赖 TS 权威）─────────────────────────
const T0 = 1731000000000;
const MIN_MS = 60 * 1000;
const HOUR_MS = 60 * MIN_MS;

function queueItem(over: Partial<BuildQueueItemDTO>): BuildQueueItemDTO {
    return {
        queueId: 1, taskType: TASK_TYPE.UPGRADE, queueSlot: 1, buildingId: 'PR01',
        targetLevel: 2, startedAt: T0, completeAt: T0 + 1000,
        status: BUILD_QUEUE_STATUS.COMPLETE_PENDING_CLAIM, cancelRefundRate: 1.0,
        ...over,
    };
}

function baseSnapshot(): FortressSnapshot {
    return {
        fortress: { level: 9, version: 0, lastSettledAt: T0 },
        storageCap: { wood: 5000, stone: 5000, material: 5000, soul: 5000, gold: 5000 },
        capOfflineH: 6,
        queueSlots: { base: 2, paidExt: 0, monthlyCard: 0, total: 2 },
        resources: {},
        buildings: [],
        buildQueue: [],
        tech: { done: [], researching: [] },
    };
}

function levelOf(snapshot: FortressSnapshot, buildingId: string): number {
    const inst = snapshot.buildings.filter((b) => b.buildingId === buildingId)[0];
    return inst === undefined ? -1 : inst.level;
}

function defOf(buildingId: string) {
    return CONTENT.buildings.filter((b) => b.id === buildingId)[0];
}

function runProperties(): void {
    const def = defOf('PR01');
    check(def !== undefined, '内容表含 PR01');
    check(def.levels[1] !== undefined && def.levels[1].cost !== undefined,
        'PR01 Lv2 有 cost（性质断言的前提）');
    const lv2Cost = def.levels[1].cost as Record<string, number>;
    const fullWindowMs = CONTENT.cancel.fullWindowSec * 1000;
    const initialVersion = 0;

    // ② claim 后 resources 增加且等级生效；④ 同一 queueId 二次 claim 必须 2019 且不双写等级。
    const s2 = baseSnapshot();
    s2.buildings = [{ buildingId: 'PR01', level: 1 }];
    s2.resources = { wood: 1000, stone: 1000 };
    const beforeInput2 = clone(s2);

    const up = authority.upgradeBuilding({
        snapshot: s2, content: CONTENT, buildingId: 'PR01', nowMs: T0,
    });
    check(up.ok === true, '② upgrade PR01 Lv1→2 成功');
    const sameRef = up.snapshot === s2;
    check(!sameRef, '② upgrade 返回新快照引用（不就地改入参）');
    check(up.snapshot.fortress.version === initialVersion + 1,
        '② 写命令使 fortress.version +1');
    check(up.snapshot.fortress.lastSettledAt === T0,
        '② upgrade 不动 lastSettledAt（结算只发生在 claim）');
    for (const r of Object.keys(lv2Cost)) {
        check((up.snapshot.resources[r] ?? 0) === 1000 - lv2Cost[r],
            '② upgrade 逐资源扣 cost.' + r);
    }
    const qid = up.queueItem.queueId;

    // 未到点不可收：这条同时说明 claim 的第 2 条校验真的按 completeAt 判，而不是「有 status=0 就能收」
    const early = authority.claimUpgrade({
        snapshot: up.snapshot, content: CONTENT, queueId: qid, nowMs: up.queueItem.completeAt - 1,
    });
    check(early.ok === false && early.code === FORTRESS_ERROR_CODES.NOTHING_TO_CLAIM,
        '② 未到点 claim 返回 NOTHING_TO_CLAIM(2019)');

    const beforeClaim = up.snapshot;
    const claimed = authority.claimUpgrade({
        snapshot: beforeClaim, content: CONTENT, queueId: qid, nowMs: up.queueItem.completeAt,
    });
    check(claimed.ok === true, '② 到点 claim 成功');
    check(claimed.fromLevel === 1 && claimed.toLevel === 2,
        '② claim 返回 fromLevel/toLevel 为 1→2');
    check(claimed.toLevel === claimed.fromLevel + 1,
        '② toLevel === fromLevel + 1（等级只推进一级）');
    check(levelOf(claimed.snapshot, 'PR01') === claimed.toLevel,
        '② claim 后建筑实例等级 = toLevel');
    check((claimed.settleDelta.wood ?? 0) > 0,
        '② claim 内嵌结算按收取前旧等级计入产出（delta > 0）');
    check((claimed.snapshot.resources.wood ?? 0)
        === (beforeClaim.resources.wood ?? 0) + (claimed.settleDelta.wood ?? 0),
        '② claim 入账 = 收取前余额 + settleDelta（不另写公式）');
    check(claimed.snapshot.fortress.lastSettledAt === up.queueItem.completeAt,
        '② claim 把 lastSettledAt 推进到 nowMs');

    // ④ 幂等：同一 queueId 再 claim 一次
    const again = authority.claimUpgrade({
        snapshot: claimed.snapshot, content: CONTENT, queueId: qid,
        nowMs: up.queueItem.completeAt + MIN_MS,
    });
    check(again.ok === false && again.code === FORTRESS_ERROR_CODES.NOTHING_TO_CLAIM,
        '④ 同一 queueId 二次 claim 返回 NOTHING_TO_CLAIM(2019)，不重复发奖');
    check(levelOf(claimed.snapshot, 'PR01') === 2,
        '④ 二次 claim 失败后等级仍是 2（不双写）');
    check((again.snapshot === undefined),
        '④ 失败结果不含 snapshot（调用方无从误用失败态去改写快照）');

    // ⑤ 容量口径（如实记录现状，见下方注释）：多次 claim 在未消耗资源时可突破 storageCap。
    // ⚠ 这是 S1 冻结公式口径，改它 = 设计变更，见 S3 派工 §2.2.3 / 04 §2.4a：
    //   computeSettle 的钳制是「单次 delta <= cap[r]」，不是「余额 + delta <= cap」，
    //   所以两轮各产满 cap 的 claim 会让余额达到 2*cap。本期**不改**，qa 在此如实断言现状，
    //   任何人把公式改成余额钳制时，本断言会红并把他带到这段注释——这是本断言的唯一目的。
    //   已记入 G4 风险项，由负责人上报用户。
    const capWood = 100;                       // 本场景自造的容量，故意小于两轮产出之和
    check(def.maxLevel >= 3, '⑤ 需要 PR01 maxLevel >= 3（两轮产量不同）');
    // levels 是 0-based：levels[0] = 当前 Lv1 的产量，levels[1] = 目标 Lv2 的产量
    const prod1 = (def.levels[0].produces as Record<string, number>).wood;
    const prod2 = (def.levels[1].produces as Record<string, number>).wood;
    check(prod2 > prod1, '⑤ 两轮产量不同（Lv2 产量高于 Lv1），否则测不出钳制口径');
    const s5 = baseSnapshot();
    s5.storageCap = { wood: capWood };
    s5.buildings = [{ buildingId: 'PR01', level: 1 }];
    s5.buildQueue = [
        queueItem({ queueId: 1, queueSlot: 1, targetLevel: 2, completeAt: T0 + 1000 }),
        queueItem({ queueId: 2, queueSlot: 2, targetLevel: 3, completeAt: T0 + 1000 }),
    ];
    const c1 = authority.claimUpgrade({ snapshot: s5, content: CONTENT, queueId: 1, nowMs: T0 + HOUR_MS });
    check(c1.ok === true, '⑤ 第一轮 claim 成功');
    // 2A 起产量带两位小数（02 §3.1 的 69.12 这类），而结算公式是 min(floor(raw), floor(cap))，
    // 故期望值必须**先 floor 再取 min** —— 写成 min(prod, cap) 会在小数产量上差 0.12 点。
    check((c1.snapshot.resources.wood ?? 0) === Math.min(Math.floor(prod1), capWood),
        '⑤ 单次结算 delta = min(floor(本轮产出), cap)，口径为「单次钳制」');
    const c2 = authority.claimUpgrade({
        snapshot: c1.snapshot, content: CONTENT, queueId: 2, nowMs: T0 + 2 * HOUR_MS,
    });
    check(c2.ok === true, '⑤ 第二轮 claim 成功');
    check((c2.snapshot.resources.wood ?? 0)
        === Math.min(Math.floor(prod1), capWood) + Math.min(Math.floor(prod2), capWood),
        '⑤ 两轮各自按单次 cap 入账（不是余额钳制：余额钳制会少给）');
    check((c2.snapshot.resources.wood ?? 0) > capWood,
        '⑤ 现状：多次 claim 在未消耗资源时可突破 storageCap（S1 冻结口径，禁止顺手改）');

    // ③ cancel 返还：5 分钟内全额、超出按 refundPartialBp，且任何情况不超 cost 总额。
    const mk = (): FortressSnapshot => {
        const s = baseSnapshot();
        s.buildings = [{ buildingId: 'PR01', level: 1 }];
        s.resources = { wood: 1000, stone: 1000 };
        return s;
    };
    const costTotal = Object.keys(lv2Cost).reduce((acc, r) => acc + lv2Cost[r], 0);

    const s3a = mk();
    const upA = authority.upgradeBuilding({
        snapshot: s3a, content: CONTENT, buildingId: 'PR01', nowMs: T0,
    });
    check(upA.ok === true, '③ 取消链路：先开一单');
    // 取消窗口边界 == 建造时长边界：2A 起 PR01 Lv2 的真实时长是 300s（02 §1.3），
    // 与 cancel.fullWindowSec=300 恰好重合，而 cancel 的判据是 `nowMs < completeAt`（到点只能收取）。
    // 故「窗口内」取 window−1ms 触发真取消，**边界等号**由下方 refundBpOf 直接点断言
    // （refundBpOf 是纯函数，不受 completeAt 影响）——两件事分开测，谁也没被放宽。
    const inWindow = authority.cancelUpgrade({
        snapshot: upA.snapshot, content: CONTENT, queueId: upA.queueItem.queueId,
        nowMs: T0 + fullWindowMs - 1,
    });
    check(inWindow.ok === true, '③ 5 分钟内（window−1ms）取消成功');
    check(inWindow.refundBp === CONTENT.cancel.refundFullBp,
        '③ 5 分钟内 refundBp = refundFullBp(10000)');
    const refundTotalInWindow = Object.keys(inWindow.refund)
        .reduce((acc, r) => acc + inWindow.refund[r], 0);
    check(refundTotalInWindow <= costTotal, '③ 返还总额 <= cost 总额');
    for (const r of Object.keys(lv2Cost)) {
        check(inWindow.refund[r] === lv2Cost[r], '③ 全额返还时逐资源 refund = cost.' + r);
    }

    // 超窗口但仍可取消，需要一个「时长 > 取消窗口」的建筑：PR01 Lv2 = 300s 正好等于窗口，
    // 过窗口即完工（只能收取）。HL01 Lv2 = 900s（02 §1.1）留出 600s 的空档，用它测部分返还。
    const hlLv2Cost = defOf('HL01').levels[1].cost as Record<string, number>;
    const hlCostTotal = Object.keys(hlLv2Cost).reduce((acc, r) => acc + hlLv2Cost[r], 0);
    const s3b = mk();
    s3b.resources = { material: 1000, soul: 1000, gold: 1000 };
    // mk() 只造 PR01 实例；测 HL01 就必须自己给 HL01 一个实例，
    // 否则拿到的是 2001（未解锁）而不是一张 900s 的工单——后续断全会撞 TypeError。
    s3b.buildings = [{ buildingId: 'HL01', level: 1 }];
    const upB = authority.upgradeBuilding({
        snapshot: s3b, content: CONTENT, buildingId: 'HL01', nowMs: T0,
    });
    check(upB.ok === true, '③ 超时取消链路：HL01 工单开工成功');
    const outWindow = authority.cancelUpgrade({
        snapshot: upB.snapshot, content: CONTENT, queueId: upB.queueItem.queueId,
        nowMs: T0 + fullWindowMs + 1,
    });
    check(outWindow.ok === true, '③ 超时取消仍允许（state=BUILDING 未完工）');
    check(outWindow.refundBp === CONTENT.cancel.refundPartialBp,
        '③ 超 5 分钟 refundBp = refundPartialBp(6000)');
    for (const r of Object.keys(hlLv2Cost)) {
        check(outWindow.refund[r] === Math.floor(hlLv2Cost[r] * CONTENT.cancel.refundPartialBp / 10000),
            '③ 部分返还逐资源 refund = floor(cost * 6000 / 10000)，取整必须 floor（银行家舍入会分叉）');
    }
    const refundTotalOutWindow = Object.keys(outWindow.refund)
        .reduce((acc, r) => acc + outWindow.refund[r], 0);
    check(refundTotalOutWindow <= hlCostTotal, '③ 超时返还总额 <= cost 总额');
    check(refundTotalOutWindow < hlCostTotal, '③ 超时返还严格少于全额（60% < 100%）');

    // refundBp 现算（不读存储的 cancelRefundRate）：直接点 refundBpOf
    check(authority.refundBpOf(CONTENT, T0, T0 + fullWindowMs) === CONTENT.cancel.refundFullBp,
        '③ refundBpOf 窗口内 = 10000（按取消时刻现算）');
    check(authority.refundBpOf(CONTENT, T0, T0 + fullWindowMs + 1) === CONTENT.cancel.refundPartialBp,
        '③ refundBpOf 超窗口 +1ms = 6000');

    // ④ 附：取消后该项不可再取消（status 已不是 0），也不可收取
    const cancelTwice = authority.cancelUpgrade({
        snapshot: inWindow.snapshot, content: CONTENT, queueId: upA.queueItem.queueId,
        nowMs: T0 + fullWindowMs - 1,
    });
    check(cancelTwice.ok === false && cancelTwice.code === FORTRESS_ERROR_CODES.QUEUE_NOT_CANCELLABLE,
        '④ 已取消项再取消返回 QUEUE_NOT_CANCELLABLE(2008)，不二次返还');
    const claimCancelled = authority.claimUpgrade({
        snapshot: inWindow.snapshot, content: CONTENT, queueId: upA.queueItem.queueId,
        nowMs: T0 + HOUR_MS,
    });
    check(claimCancelled.ok === false && claimCancelled.code === FORTRESS_ERROR_CODES.NOTHING_TO_CLAIM,
        '④ 已取消项不可收取（2019），资源不被二次发放');

    // ① 附：性质断言自身也要求入参不可变——`beforeInput2` 是开跑前的深拷贝，
    //    三条命令（upgrade/claim/取消链路）跑完后仍须与它逐字段相等。
    const immDiffs: string[] = [];
    deepDiff(s2, beforeInput2, 'inputSnapshot', immDiffs);
    check(immDiffs.length === 0,
        '① 三条命令跑完后，最初那份入参快照 diff=0（深拷贝前后一致）:\n  ' + immDiffs.join('\n  '));
}

if (authority !== null) {
    runProperties();
}

// ─────────────────────────────────────────────────────────────────────────────
// S4：幂等 / 重放（同一 requestId 两次 dispatch）
//   判据不是"第二次也返回 ok"，而是三件事同时成立：
//     ① 第二次 `replayed === true`（真的命中幂等表，不是又执行了一遍）；
//     ② 权威快照 diff=0、资源不变（没有二次入账）；
//     ③ **反证**：换一个新 requestId 再发同一命令 → 业务层拒绝（NOTHING_TO_CLAIM）。
//   ③ 是必需的：只验 ① ② 的话，"幂等"可能只是被业务校验（没东西可收）冒充的，
//   那种实现换条命令就会重复生效。反证把这两种情况分开。
// ─────────────────────────────────────────────────────────────────────────────
async function runIdempotencyChecks(): Promise<void> {
    if (authority === null) return;   // PENDING 路径：没有权威层就没有幂等表可测
    const doc = JSON.parse(fs.readFileSync(
        path.join(SCRIPTS_DIR, 'production-claim.json'), 'utf8'));
    const snap = clone(doc.snapshot);
    // 造出真实产出：游标回退 1 小时、木材清零（否则 elapsed=0，重放断言会变成"0==0"的空转）
    snap.fortress.lastSettledAt = T0 - HOUR_MS;
    snap.resources.wood = 0;
    const server = createFortressMockServer({ snapshot: snap, content: CONTENT, now: () => T0 });

    const key = 'idem-production-claim';
    const first = await server.dispatch({ kind: 'claimProduction' }, key);
    const afterFirst = clone(server.getSnapshot() as FortressSnapshot);
    const second = await server.dispatch({ kind: 'claimProduction' }, key);
    const afterSecond = clone(server.getSnapshot() as FortressSnapshot);

    check(first.replayed === false && first.payload !== null && first.payload.ok === true,
        '⑥ 首次 dispatch 真正执行（replayed=false，业务成功）');
    const firstDelta = (first.payload as { settleDelta: Record<string, number> }).settleDelta;
    check((firstDelta.wood ?? 0) > 0,
        '⑥ 首次结算确有产出（>0，避免重放断言退化成 0==0 的空转）');
    check(afterFirst.resources.wood > 0,
        '⑥ 首次结算已入账（resources.wood = ' + afterFirst.resources.wood + '）');
    check(second.replayed === true,
        '⑥ 同一 requestId 第二次 dispatch 命中幂等表（replayed=true）');
    const replayDiffs: string[] = [];
    deepDiff(afterFirst, afterSecond, 'snapshotAfterReplay', replayDiffs);
    check(replayDiffs.length === 0,
        '⑥ 重放后权威快照 diff=0（不重复生效）:\n  ' + replayDiffs.join('\n  '));
    // M1 修复轮（QA §3 观察）：下面这条与上一行 `diff=0` 是**同一事实**（资源轴的人读重述），
    // 保留它是因为报错时比一行 diff 更好定位；真正**新增**的独立事实是紧随其后的"命中次数恰好 1"
    // —— 它把"重放了一次"与"重放 + 偷偷又执行了一遍"区分开（后者的快照 diff 同样会是 0）。
    check(afterSecond.resources.wood === afterFirst.resources.wood,
        '⑥ 重放不重复入账（资源不变；= 上一行 diff=0 的资源轴重述，便于定位）');
    check(server.idempotentHits() === 1,
        '⑥ 幂等表命中次数恰好 1（不是"重放一次 + 偷偷再执行一次"）');
    check(second.payload !== null && second.payload.ok === true,
        '⑥ 重放返回首次结果（不是"没东西可收"的新裁决）');

    // 反证：换新 requestId → 业务层拒绝，说明第一条命令确实改了状态
    const other = await server.dispatch({ kind: 'claimProduction' }, key + '-other');
    check(other.replayed === false, '⑥ 新 requestId 不命中幂等表');
    check(other.payload !== null && other.payload.ok === true,
        '⑥ 新 requestId 再次结算（产出为 0 但事务成功——结算幂等性靠游标，不靠拒绝）');
    check((other.payload as { settleDelta: Record<string, number> }).settleDelta.wood === 0,
        '⑥ 同一时刻再结算 = 0 产出（游标已推进到 now，铁律 1）');

    // 反证②：upgrade 这条命令上"幂等 ≠ 业务拒绝"更明显——同一 requestId 重放仍返回首次成功，
    // 而新 requestId 会被 ALREADY_UPGRADING 拦住。
    const upKey = 'idem-upgrade';
    const upSnap = clone(doc.snapshot);
    upSnap.resources = { wood: 5000, stone: 5000, material: 5000, soul: 5000, gold: 5000 };
    const server2 = createFortressMockServer({ snapshot: upSnap, content: CONTENT, now: () => T0 });
    const u1 = await server2.dispatch({ kind: 'upgrade', buildingId: 'PR01' }, upKey);
    const queueAfterU1 = server2.getSnapshot().buildQueue.length;
    const woodAfterU1 = server2.getSnapshot().resources.wood;
    const u2 = await server2.dispatch({ kind: 'upgrade', buildingId: 'PR01' }, upKey);
    check(u1.payload !== null && u1.payload.ok === true && u1.replayed === false,
        '⑥ upgrade 首次成功');
    check(u2.replayed === true && u2.payload !== null && u2.payload.ok === true,
        '⑥ upgrade 重放返回首次成功（若只靠业务校验，这里会是 ALREADY_UPGRADING）');
    check(server2.getSnapshot().buildQueue.length === queueAfterU1
        && server2.getSnapshot().resources.wood === woodAfterU1,
        '⑥ upgrade 重放不新增队列项、不重复扣资源');
    const u3 = await server2.dispatch({ kind: 'upgrade', buildingId: 'PR01' }, upKey + '-other');
    check(u3.payload !== null && u3.payload.ok === false
        && u3.code === FORTRESS_ERROR_CODES.ALREADY_UPGRADING,
        '⑥ 换 requestId 后同一升级被业务层拦在 2007（证明幂等不是业务校验冒充的）');

    console.log('AUTHORITY_IDEMPOTENCY_OK hits=' + server.idempotentHits());
}

function finish(): void {
    // ── 收口 ────────────────────────────────────────────────────────────────
    if (tsReasons.length > 0 || pyReasons.length > 0) {
        const pendingLines = (tsReasons.length > 0 ? 1 : 0) + (pyReasons.length > 0 ? 1 : 0);
        console.log('AUTHORITY_PARITY_PENDING lines=' + pendingLines
            + '（性质断言已跑 ' + assertions + ' 条；补交付后重跑即转 AUTHORITY_PARITY_OK）');
    } else {
        console.log('AUTHORITY_TESTS_OK ' + assertions);
    }
}

runIdempotencyChecks().then(finish).catch((e: unknown) => {
    console.error(e instanceof Error ? (e.stack ?? e.message) : String(e));
    process.exit(1);
});
