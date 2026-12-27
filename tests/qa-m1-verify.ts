/**
 * M1 QA 独立验证（质量负责人亲写，不采信工程自报的测试结论）
 *
 * 与 tests/run-fortress-simulation.ts / run-fortress-authority.ts 的关系：
 *   那两份是**工程侧**的测试；本文件是**独立复核**，刻意不 import 它们的工具函数，
 *   也不复用它们的 fixture，而是自己造场景、自己算期望值。目的只有一个：
 *   如果实现与工程自报不一致，本文件会红；如果一致，本文件的输出就是可复跑的验收证据。
 *
 * 两类断言：
 *   check(label, cond)     —— 必须成立；不成立直接抛错（退出码 1）。
 *   observe(label, detail) —— **如实记录观察结果**。不抛错，但输出 `QA_DEFECT` 行。
 *                             用于两类东西：① 契约未定义的边界（如幂等键未绑定命令体）；
 *                             ② 当前实现的行为与设计文档不一致（如 2019 静默码被当失败播报）。
 *                             它们不进 check 的原因：本文件是**证据**不是补丁，
 *                             把未裁定项做成红灯会让"门禁红了但没人能判定谁对"。
 *
 * **第二轮（M1 修复轮）追加 Q10 段**：复证 D1~D5 与 C-02/C-04 的修复是否真的落地。
 * 这一段的纪律与第一轮不同——第一轮"发现缺陷"，这一段要防的是**"接了但永远绿"**：
 *   · 纯静态探针（Module 的静默早退顺序、collectAll 零结果分支、GameLauncher 按钮几何、
 *     tsconfig include 覆盖）一律配**假化验证**：把修复改回去，探针必须变红（Q10.7~Q10.11）；
 *   · 语义探针（D5 的 `>=`、D2 的单判据、D4 的指纹）配**反例**：退回旧判据必须红
 *     （Q10.33~Q10.37、Q8.6/Q8.7、Q10.25）。
 * 换句话说：这一段的每条断言都有一条"它能红"的证明，不是"跑过了就算"。
 *
 * 运行方式（见 fortress-dev/M1_QA_报告.md 的复跑段）：
 *   npx tsc -p tests/tsconfig.qa-m1.json --pretty false
 *   node tests/.build-qa-m1/tests/qa-m1-verify.js
 *
 * 本机无 @types/node：沿用工程惯例的 declare + 裸 require（与 run-fortress-authority.ts 同手法）。
 */

declare function require(id: string): any;
declare const process: { cwd(): string; exit(code: number): void; stdout: { write(s: string): void } };
declare const console: { log(s: string): void; error(s: string): void };

const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');

import { parseFortressContent } from '../assets/scripts/Fortress/State/FortressContent';
import { createFortressClient } from '../assets/scripts/Fortress/State/FortressClient';
import { createFortressMockServer } from '../assets/scripts/Fortress/State/Transport/FortressMockServer';
import { createFortressProjection } from '../assets/scripts/Fortress/Simulation/FortressProjection';
import {
    BUILD_QUEUE_STATUS,
    FORTRESS_ERROR_CODES,
    SILENT_ERROR_CODES,
    isSilentErrorCode,
} from '../assets/scripts/Fortress/FortressContracts';
import { commandFingerprint } from '../assets/scripts/Fortress/State/Transport/FortressTransport';
import type {
    CommandAck,
    FortressErrorCode,
    FortressCommand,
    FortressContent,
    FortressSnapshot,
    FortressTransport,
    HotspotsDocument,
    SettlementEvent,
} from '../assets/scripts/Fortress/FortressContracts';

// ─────────────────────────────────────────────────────────────────────────────
// 0. 断言工具
// ─────────────────────────────────────────────────────────────────────────────

let assertions = 0;
const observations: string[] = [];
const defects: string[] = [];
/** 每条断言的标签（按 `Q<n>` 前缀汇总成每节条数——报告附录的数字由它现算，不靠手抄）。 */
const labels: string[] = [];

function check(cond: boolean, label: string): void {
    if (!cond) throw Error('FAIL: ' + label);
    assertions += 1;
    labels.push(label);
}

/** 按标签前缀汇总（`Q10.13` → Q10；无编号的归 OTHER）。 */
function sectionCounts(): string {
    const bySection = new Map<string, number>();
    for (const label of labels) {
        const m = /^Q(\d+)[.\s:]/.exec(label);
        const key = m === null ? 'OTHER' : 'Q' + m[1];
        bySection.set(key, (bySection.get(key) ?? 0) + 1);
    }
    const keys = Array.from(bySection.keys()).sort((a, b) => {
        if (a === 'OTHER') return 1;
        if (b === 'OTHER') return -1;
        return Number(a.slice(1)) - Number(b.slice(1));
    });
    return keys.map((k) => `${k}=${String(bySection.get(k))}`).join(' ');
}

/** 如实记录；不抛错。`isDefect` 只影响输出标记与计数，不影响退出码。 */
function observe(label: string, detail: string, isDefect: boolean): void {
    const line = `${isDefect ? 'QA_DEFECT' : 'QA_OBSERVE'} :: ${label} :: ${detail}`;
    observations.push(line);
    if (isDefect) defects.push(line);
    console.log(line);
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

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
    if (a !== b) out.push(where + ': TS=' + JSON.stringify(a) + ' != REF=' + JSON.stringify(b));
}

const sameSnapshot = (x: FortressSnapshot, y: FortressSnapshot): boolean => {
    const d: string[] = [];
    deepDiff(x, y, 'snapshot', d);
    return d.length === 0;
};

// ─────────────────────────────────────────────────────────────────────────────
// 1. 载入内容表 / 落位表，并做 diff 器自检
// ─────────────────────────────────────────────────────────────────────────────

const ROOT = process.cwd();
const CONTENT_PATH = path.join(ROOT, 'assets', 'resources', 'fortress', 'fortress_content.json');
const HOTSPOTS_PATH = path.join(ROOT, 'assets', 'resources', 'fortress', 'hotspots.json');
const AUTHORITY_PY = path.join(ROOT, 'server', 'src', 'fortress', 'authority.py');

const content = parseFortressContent(JSON.parse(fs.readFileSync(CONTENT_PATH, 'utf8')));
check(content !== null, 'fortress_content.json 通过 ContentValidator');
const CONTENT = content as FortressContent;
const HOTSPOTS = JSON.parse(fs.readFileSync(HOTSPOTS_PATH, 'utf8')) as HotspotsDocument;

{
    const probe: string[] = [];
    deepDiff({ a: 1, b: [1, 2] }, { a: 2, b: [1, 2] }, 'probe', probe);
    check(probe.length === 1, 'diff 自检：单字段差异被抓出（diff 器不是恒空数组）');
}

const MS_H = 3600 * 1000;
const T0 = 1762500000000;

/** 期望值一律从内容表**现算**，不抄实现里的常量（否则是"实现抄自己"的同义反复）。 */
function defOf(id: string): any {
    const d = CONTENT.buildings.filter((b) => (b as any).id === id)[0];
    if (d === undefined) throw Error('content 缺建筑 ' + id);
    return d;
}
const HL01 = defOf('HL01');
const PR01 = defOf('PR01');
const HL2_COST = HL01.levels[1].cost as Record<string, number>;
const HL2_DUR = HL01.levels[1].buildDurationSec as number;
const HL3_COST = HL01.levels[2].cost as Record<string, number>;
const HL3_DUR = HL01.levels[2].buildDurationSec as number;
const PR1_WOOD = (PR01.levels[0].produces as Record<string, number>).wood;
const PR2_WOOD = (PR01.levels[1].produces as Record<string, number>).wood;

/**
 * 取某建筑**最新一条未收走**的队列项 queueId。
 * 直接取 filter(...)[0] 会拿到上一轮已收取的历史项（queueId 长得像但已被收走），
 * 这类"测试自己找错对象"的红灯最容易被人当成产品 bug 误报。
 */
function newestOpenQueueId(s: FortressSnapshot, buildingId: string): number {
    const items = s.buildQueue.filter(
        (q) => q.buildingId === buildingId && q.status !== BUILD_QUEUE_STATUS.CLAIMED_EFFECTIVE,
    );
    if (items.length === 0) throw Error('没有未收走的队列项：' + buildingId);
    return items[items.length - 1].queueId;
}

function mkSnap(over: Record<string, unknown>): FortressSnapshot {
    const base = {
        fortress: { level: 1, version: 0, lastSettledAt: T0 },
        storageCap: { wood: 100000, stone: 100000, material: 100000, soul: 100000, gold: 100000 },
        capOfflineH: 6,
        queueSlots: { base: 2, paidExt: 0, monthlyCard: 0, total: 2 },
        resources: { wood: 100000, stone: 100000, material: 100000, soul: 100000, gold: 100000 },
        buildings: [{ buildingId: 'HL01', level: 1 }, { buildingId: 'PR01', level: 1 }],
        buildQueue: [] as any[],
        tech: { done: [] as string[], researching: [] as Array<{ techId: string; completeAt: number }> },
    };
    return { ...base, ...(over as object) } as FortressSnapshot;
}

/** 队列项 → 可读摘要（顺序断言用，避免按下标盲比）。 */
const queueTrace = (s: FortressSnapshot): string =>
    s.buildQueue.map((q) => `${q.queueId}:${q.buildingId}:${q.status}`).join(',');

// ─────────────────────────────────────────────────────────────────────────────
// Q1. 幂等：同一 requestId 重复 dispatch + **反向验证**
//     反向验证要回答的问题：幂等是不是被业务校验（2007/2008/2019）冒充的？
//     判据：同一 requestId 第二次本应被业务拒绝的命令，必须返回**首次结果**；
//           换新 requestId 才拿到业务拒绝。两条同时成立才说明幂等是真的。
// ─────────────────────────────────────────────────────────────────────────────

async function q1(): Promise<void> {
    // 场景 A：upgrade。首次成功后再发同一 requestId；业务层此刻必拒（已有未完成任务）。
    const snap = mkSnap({});
    const server = createFortressMockServer({ snapshot: snap, content: CONTENT, now: () => T0 });

    const K = 'qa-q1-upgrade';
    const a1 = await server.dispatch({ kind: 'upgrade', buildingId: 'PR01' }, K);
    const after1 = clone(server.getSnapshot());
    check(a1.replayed === false && a1.payload !== null && a1.payload.ok === true,
        'Q1.1 首次 dispatch 真的执行（replayed=false 且业务成功）');

    const a2 = await server.dispatch({ kind: 'upgrade', buildingId: 'PR01' }, K);
    const after2 = clone(server.getSnapshot());
    check(a2.replayed === true, 'Q1.2 同一 requestId 第二次命中幂等表（replayed=true）');
    check(a1.payload !== null && a2.payload !== null && a2.payload.ok === true,
        'Q1.3 幂等重放返回首次结果（ok）——不是 ALREADY_UPGRADING');
    check(a2.code === FORTRESS_ERROR_CODES.OK, 'Q1.4 重放 code = 0（不是 2007）');
    check(sameSnapshot(after1, after2), 'Q1.5 资源/等级/queue 只变一次：重放前后权威快照 diff=0');
    check(after2.buildQueue.length === 1, 'Q1.6 重放不追加第二个队列项');
    check(after2.resources.wood === 100000 - (HL2_COST.wood as number) - 0,
        'Q1.7 只扣一次木材（100000 - 200 = 99800）');

    // 反向：新 requestId 才是新事务 → 必被业务拦（2007）
    const a3 = await server.dispatch({ kind: 'upgrade', buildingId: 'PR01' }, K + '-new');
    check(a3.replayed === false, 'Q1.8 新 requestId 不命中幂等表');
    check(a3.payload !== null && a3.payload.ok === false
        && a3.code === FORTRESS_ERROR_CODES.ALREADY_UPGRADING,
        'Q1.9 新 requestId → 业务层 2007（若这条也 ok，说明"幂等"只是没有业务校验）');

    // 场景 B：cancel。取消成功后，同 requestId 重放返回成功；换 key → 2008。
    //         B 比 A 更狠：cancel 的失败码是 2008，与 2007 不同族，能排除"恰好复用了同一条校验"。
    const snapB = mkSnap({});
    const serverB = createFortressMockServer({ snapshot: snapB, content: CONTENT, now: () => T0 });
    const up = await serverB.dispatch({ kind: 'upgrade', buildingId: 'HL01' }, 'qa-q1-b-up');
    check(up.payload !== null && up.payload.ok === true, 'Q1.10 场景 B 前置：开一单成功');
    const qid = serverB.getSnapshot().buildQueue[0].queueId;
    const woodBeforeCancel = serverB.getSnapshot().resources.wood;

    const c1 = await serverB.dispatch({ kind: 'cancel', queueId: qid }, 'qa-q1-b-cancel');
    check(c1.payload !== null && c1.payload.ok === true, 'Q1.11 首次 cancel 成功');
    const woodAfterCancel = serverB.getSnapshot().resources.wood;
    check(woodAfterCancel > woodBeforeCancel, 'Q1.12 取消确实返还了资源（前置成立）');

    const c2 = await serverB.dispatch({ kind: 'cancel', queueId: qid }, 'qa-q1-b-cancel');
    check(c2.replayed === true && c2.payload !== null && c2.payload.ok === true,
        'Q1.13 同一 requestId 重放 cancel 返回首次成功（不是 2008）');
    check(serverB.getSnapshot().resources.wood === woodAfterCancel,
        'Q1.14 重放不二次返还（资源不变）');

    const c3 = await serverB.dispatch({ kind: 'cancel', queueId: qid }, 'qa-q1-b-cancel-new');
    check(c3.code === FORTRESS_ERROR_CODES.QUEUE_NOT_CANCELLABLE,
        'Q1.15 换 requestId 得到 2008（证明上一条"成功"来自幂等表，不是来自校验缺席）');

    // 场景 C：幂等键**绑定命令体**（M1 修复轮 / D4 修复后预期）。
    //   同一 key + 不同命令体 → `2023` 明确拒绝（不是静默返回首条结果），且不覆盖首条记录；
    //   同一 key + 同命令体 → 仍是重放（返回首条结果）。两条合起来才说明：
    //   2023 不是"所有重放都拒绝"，幂等也没有退化成"只认 requestId"。
    const snapC = mkSnap({});
    const serverC = createFortressMockServer({ snapshot: snapC, content: CONTENT, now: () => T0 });
    const K2 = 'qa-q1-c';
    const d1 = await serverC.dispatch({ kind: 'upgrade', buildingId: 'PR01' }, K2);
    const cAfterFirst = clone(serverC.getSnapshot());
    const d2 = await serverC.dispatch({ kind: 'upgrade', buildingId: 'HL01' }, K2);
    const cQueue = serverC.getSnapshot().buildQueue;
    check(d1.payload !== null && d1.payload.ok === true,
        'Q1.16 前置：同 key 的首条命令（PR01）真的执行了');
    check(d2.code === FORTRESS_ERROR_CODES.IDEMPOTENCY_KEY_REUSED,
        'Q1.16a 同 key + 不同体 → 2023 IDEMPOTENCY_KEY_REUSED（不再静默返回首条结果）');
    check(d2.replayed === false && d2.retryable === false,
        'Q1.16b 冲突回执 replayed=false（与重放语义可区分）且不可重试（重试只会再撞同一个键）');
    check(sameSnapshot(cAfterFirst, serverC.getSnapshot()) && cQueue.length === 1
        && cQueue[0].buildingId === 'PR01',
        'Q1.16c 第二条命令确实没有生效（队列仍只有 PR01），状态零变化');
    // 关键：冲突**不覆盖**首条记录——首条命令的语义仍然属于这个键
    const d3 = await serverC.dispatch({ kind: 'upgrade', buildingId: 'PR01' }, K2);
    check(d3.replayed === true && d3.code === FORTRESS_ERROR_CODES.OK
        && d3.payload !== null && d3.payload.ok === true,
        'Q1.16d 冲突之后，同 key + 同体仍是重放（首条记录未被 2023 抢占），幂等没有退化成"全拒"');
    observe(
        '幂等键已绑定命令体（D4 修复后行为）',
        `首条 PR01 → ok；同 key 换 HL01 → code=${d2.code}（2023）、队列=[${queueTrace(serverC.getSnapshot())}]；`
        + `再发同 key 同体 → replayed=${d3.replayed}。旧行为（静默返回首条结果、第二条命令无声消失）已消失`
        + '——M2 页面重载后序号从 frq-1 重来也不会再吞命令，而是明确报 2023',
        false,
    );

    // 场景 D：离线期的 dispatch 不落幂等表（命令没送到，重放必须真的执行）
    const snapD = mkSnap({});
    const serverD = createFortressMockServer({ snapshot: snapD, content: CONTENT, now: () => T0 });
    serverD.setOffline(true);
    const off = await serverD.dispatch({ kind: 'claimProduction' }, 'qa-q1-d');
    check(off.retryable === true && off.payload === null,
        'Q1.17 离线回执：retryable=true 且 payload=null（传输失败 ≠ 业务拒绝）');
    check(serverD.idempotentHits() === 0, 'Q1.18 离线的 requestId 不落幂等表（否则重放会假成功）');
    serverD.setOffline(false);
    const onl = await serverD.dispatch({ kind: 'claimProduction' }, 'qa-q1-d');
    check(onl.retryable === false && onl.payload !== null && onl.payload.ok === true,
        'Q1.19 恢复后同一 requestId 真的执行成功（离线没污染幂等表）');
}

// ─────────────────────────────────────────────────────────────────────────────
// Q2. 断网重放：N 条命令 → pending 计数 → 恢复后按序、各生效一次
//     另外补两条工程侧没有断言的：① 重放期间插新命令；② 乱序回执。
// ─────────────────────────────────────────────────────────────────────────────

async function q2(): Promise<void> {
    const clock = { now: T0 };
    // 队列 3 槽：让"三条命令"都能落地（默认 2 槽会让第三条撞 2012，测不出顺序）
    // PR02 必须**已在快照里**（模型 1：有实例即已解锁）；否则第三条会撞 2001，测不到顺序
    const snap = mkSnap({
        queueSlots: { base: 3, paidExt: 0, monthlyCard: 0, total: 3 },
        buildings: [
            { buildingId: 'HL01', level: 1 },
            { buildingId: 'PR01', level: 1 },
            { buildingId: 'PR02', level: 1 },
        ],
    });
    const server = createFortressMockServer({ snapshot: snap, content: CONTENT, now: () => clock.now });
    const client = createFortressClient({
        hotspots: HOTSPOTS, content: CONTENT, snapshot: snap, now: () => clock.now, transport: server,
    });
    const events: SettlementEvent[] = [];
    client.onSettled((e) => events.push(e));

    client.setOffline(true);
    const o1 = client.upgrade('PR01');
    const o2 = client.upgrade('HL01');
    const o3 = client.upgrade('PR02');
    check(o1.ok && o2.ok && o3.ok, 'Q2.1 离线期三条命令的本地预测都被接受（不阻塞玩家操作）');
    check(client.pendingCount() === 3, 'Q2.2 离线期 pendingCount = 3（N 条各自入队）');
    check(server.getSnapshot().buildQueue.length === 0, 'Q2.3 离线期服务端一条也没收到');
    check(server.getSnapshot().resources.wood === 100000, 'Q2.4 离线期权威资源未被扣');

    client.setOffline(false);
    await Promise.resolve();
    await Promise.resolve();

    check(client.pendingCount() === 0, 'Q2.5 恢复后 pending 清空');
    const srv = server.getSnapshot();
    check(srv.buildQueue.length === 3, 'Q2.6 三条命令各生效一次（不是 0 条也不是 6 条）');
    // 顺序：queueId 递增 + buildingId 与下发顺序一致
    const trace = queueTrace(srv);
    check(trace.split(',')[0].indexOf('PR01') > 0, 'Q2.7 重放顺序①：第 1 条是 PR01');
    check(trace.split(',')[1].indexOf('HL01') > 0, 'Q2.8 重放顺序②：第 2 条是 HL01');
    check(trace.split(',')[2].indexOf('PR02') > 0, 'Q2.9 重放顺序③：第 3 条是 PR02');
    check(srv.resources.wood === 100000 - (HL2_COST.wood as number) * 3,
        'Q2.10 每条只扣一次：木材 = 100000 - 200*3 = 99400');
    check(srv.fortress.version === 3, 'Q2.11 三条命令共推进 version 3（每条一次）');
    check(server.idempotentHits() === 0,
        'Q2.12 干净重放没有命中幂等表（说明每条 requestId 都是新的，没有误复用）');
    check(events.filter((e) => e.replayed === true).length === 0,
        'Q2.13 没有事件被标成 replayed（首次送达，不是重试命中）');
}

/** 可控 transport：dispatch 立刻记账但不 resolve，由测试手动按任意顺序回执。 */
interface DeferredTransport extends FortressTransport {
    inflight: Array<{ requestId: string; cmd: FortressCommand; resolve(ack: CommandAck): void }>;
}

function createDeferredTransport(): DeferredTransport {
    let offline = false;
    const inflight: DeferredTransport['inflight'] = [];
    return {
        inflight,
        dispatch(cmd: FortressCommand, requestId: string): Promise<CommandAck> {
            return new Promise<CommandAck>((resolve) => {
                inflight.push({ requestId, cmd, resolve });
            });
        },
        fetchSnapshot(): Promise<CommandAck> {
            return Promise.reject(new Error('not used'));
        },
        setOffline(next: boolean): void { offline = next; },
        isOffline(): boolean { return offline; },
    };
}

const mkAck = (
    requestId: string, snapshot: FortressSnapshot, code: FortressErrorCode, ok: boolean,
): CommandAck => ({
    requestId,
    code,
    message: ok ? 'ok' : 'rejected',
    snapshot,
    payload: ok
        ? { ok: true, snapshot, queueId: 1, refundBp: 0, refund: {} } as any
        : { ok: false, code, message: 'rejected' } as any,
    retryable: false,
    replayed: false,
});

async function q2b(): Promise<void> {
    // ── 重放期间插新命令（工程侧无断言）────────────────────────────────────────
    const t = createDeferredTransport();
    const snap0 = mkSnap({});
    const client = createFortressClient({
        hotspots: HOTSPOTS, content: CONTENT, snapshot: snap0, now: () => T0, transport: t,
    });
    const events: SettlementEvent[] = [];
    client.onSettled((e) => events.push(e));

    client.setOffline(true);
    client.upgrade('PR01');               // seq1 → pending
    check(client.pendingCount() === 1 && t.inflight.length === 0, 'Q2.14 离线：入队但未下发');

    client.setOffline(false);             // → flushPending：派发 seq1
    check(t.inflight.length === 1, 'Q2.15 恢复：flushPending 立刻派发了 seq1');
    const ridA = t.inflight[0].requestId;

    // 重放回执**还没回来**时下发新命令（插队）
    client.upgrade('HL01');               // seq2：联网状态 → 立即下发
    check(t.inflight.length === 2, 'Q2.16 重放未完成时新命令也立刻下发（插队确实会发生）');
    const ridB = t.inflight[1].requestId;
    check(ridA !== ridB, 'Q2.17 插队命令用的是新 requestId（没有误复用重放键）');

    const snapBoth = mkSnap({
        fortress: { level: 1, version: 2, lastSettledAt: T0 },
        resources: { wood: 100000 - 400, stone: 100000 - 200, material: 100000, soul: 100000, gold: 100000 },
        buildQueue: [
            { queueId: 1, taskType: 0, queueSlot: 1, buildingId: 'PR01', targetLevel: 2, startedAt: T0, completeAt: T0 + 600000, status: 0, cancelRefundRate: 1 },
            { queueId: 2, taskType: 0, queueSlot: 2, buildingId: 'HL01', targetLevel: 2, startedAt: T0, completeAt: T0 + 600000, status: 0, cancelRefundRate: 1 },
        ],
    });

    t.inflight[0].resolve(mkAck(ridA, snapBoth, FORTRESS_ERROR_CODES.OK, true));
    await Promise.resolve(); await Promise.resolve();
    check(client.pendingCount() === 1, 'Q2.18 seq1 回执到达后 pending 只剩 seq2（未被误删）');

    t.inflight[1].resolve(mkAck(ridB, snapBoth, FORTRESS_ERROR_CODES.OK, true));
    await Promise.resolve(); await Promise.resolve();
    check(client.pendingCount() === 0, 'Q2.19 两条回执都回来后 pending 清空');
    check(sameSnapshot(client.getSnapshot(), snapBoth),
        'Q2.20 最终态 = 服务端权威快照（插队没有把状态搅乱）');
    check(events.length === 2, 'Q2.21 两条命令各派发一次结算事件（不多不少）');

    // ── 乱序回执（同一场景，把回执顺序颠倒）────────────────────────────────────
    // 这不是 M1 的 bug（M1 的 mock 是同步的，不可能乱序），而是 **M2 接真 HTTP 时**的风险：
    // handleAck 的"是否采纳快照"只看 pending 里还有没有更晚的 seq，不看回执自带的 version。
    const t2 = createDeferredTransport();
    const snap2 = mkSnap({});
    const client2 = createFortressClient({
        hotspots: HOTSPOTS, content: CONTENT, snapshot: snap2, now: () => T0, transport: t2,
    });
    client2.upgrade('PR01');              // seq1
    client2.upgrade('HL01');              // seq2
    check(t2.inflight.length === 2, 'Q2.22 两条都在飞行中');
    const rid1 = t2.inflight[0].requestId;
    const rid2 = t2.inflight[1].requestId;

    const onlyFirst = mkSnap({
        fortress: { level: 1, version: 1, lastSettledAt: T0 },
        buildQueue: [
            { queueId: 1, taskType: 0, queueSlot: 1, buildingId: 'PR01', targetLevel: 2, startedAt: T0, completeAt: T0 + 600000, status: 0, cancelRefundRate: 1 },
        ],
    });

    // 先回 seq2（最新），再回 seq1（更旧）
    t2.inflight[1].resolve(mkAck(rid2, snapBoth, FORTRESS_ERROR_CODES.OK, true));
    await Promise.resolve(); await Promise.resolve();
    check(sameSnapshot(client2.getSnapshot(), snapBoth), 'Q2.23 晚到的 seq2 先采纳（此时是最新态）');

    t2.inflight[0].resolve(mkAck(rid1, onlyFirst, FORTRESS_ERROR_CODES.OK, true));
    await Promise.resolve(); await Promise.resolve();
    // D5 修复后预期：晚到的旧回执（version=1 < 已采纳的 2）被丢弃，状态不倒退。
    check(client2.getSnapshot().fortress.version === 2,
        'Q2.23a 乱序：晚到的旧回执（version=1）不采纳，客户端仍停在 version=2');
    check(sameSnapshot(client2.getSnapshot(), snapBoth),
        'Q2.23b 乱序：终态 = 权威快照（队列 2 项，没被旧回执冲掉）');
    observe(
        '乱序回执不再导致状态倒退（D5 修复后行为）',
        `seq2(version=2) 先到 → 采纳；seq1(version=1) 后到 → 被 \`ackVersion >= appliedVersion\` 拦住。`
        + `客户端终态 version=${client2.getSnapshot().fortress.version}、队列 `
        + `${client2.getSnapshot().buildQueue.length} 项（权威 2/2）`,
        false,
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Q3. 乐观对账与回滚（05 §D.4 三分法）
//     工程侧的 B 段只验了"回到命令前那份 base"；这里验更狠的一条：
//     被拒时必须回到**服务端真值**（可能与命令前不同），而不是回到"我没点之前"。
// ─────────────────────────────────────────────────────────────────────────────

function createScriptedTransport(acks: CommandAck[]): FortressTransport {
    let i = 0;
    return {
        dispatch(): Promise<CommandAck> {
            const ack = acks[i];
            i += 1;
            return Promise.resolve(clone(ack));
        },
        fetchSnapshot(): Promise<CommandAck> { return Promise.reject(new Error('not used')); },
        setOffline(): void { /* 本场景恒在线 */ },
        isOffline(): boolean { return false; },
    };
}

async function q3(): Promise<void> {
    const before = mkSnap({});
    // 服务端真值在命令前后被别处改过：wood 已降到 4200、version 冲到 7、队列里已有一项别人开的单。
    const serverTruth = mkSnap({
        fortress: { level: 1, version: 7, lastSettledAt: T0 },
        resources: { wood: 4200, stone: 100000, material: 100000, soul: 100000, gold: 100000 },
        buildQueue: [
            { queueId: 9, taskType: 0, queueSlot: 1, buildingId: 'PR02', targetLevel: 2, startedAt: T0, completeAt: T0 + 600000, status: 0, cancelRefundRate: 1 },
        ],
    });
    const transport = createScriptedTransport([
        mkAck('qa-q3-1', serverTruth, FORTRESS_ERROR_CODES.INSUFFICIENT_RESOURCE, false),
    ]);
    const client = createFortressClient({
        hotspots: HOTSPOTS, content: CONTENT, snapshot: before, now: () => T0, transport,
    });
    const events: SettlementEvent[] = [];
    client.onSettled((e) => events.push(e));

    const pred = client.upgrade('HL01');
    check(pred.ok === true, 'Q3.1 本地预测通过');
    check(client.getSnapshot().buildQueue.length === 1 && client.getSnapshot().resources.wood === 100000 - 200,
        'Q3.2 乐观态立刻上屏（资源已扣、队列项已出现）——UI 不等回执');
    check(client.pendingCount() === 1, 'Q3.3 命令在飞行中（pending=1）');

    await Promise.resolve(); await Promise.resolve();

    check(events.length === 1 && events[0].ok === false,
        'Q3.4 失败必须反馈（05 §D.4 第二行：没成功 → 反馈，不静默）');
    check(events[0].code === FORTRESS_ERROR_CODES.INSUFFICIENT_RESOURCE,
        'Q3.5 事件带业务码（UI 按码映射文案，不解析 message）');
    check(sameSnapshot(client.getSnapshot(), serverTruth),
        'Q3.6 回滚到**服务端真值**（wood=4200/version=7/含 queueId=9），不是回到"我点之前那份"');
    check(client.getSnapshot().resources.wood !== 100000 && client.getSnapshot().buildQueue.length === 1
        && client.getSnapshot().buildQueue[0].queueId === 9,
        'Q3.7 反证：若实现是"回到命令前"，这里会是 wood=100000 且队列为空');
    check(client.pendingCount() === 0, 'Q3.8 业务拒绝要出队（它不是待重试）');

    // 成功但只是数字变了 → 静默：事件 ok=true，但 UI 不提示（提示由 Module 按 ok 判）
    const okTransport = createScriptedTransport([
        mkAck('qa-q3-2', mkSnap({ fortress: { level: 1, version: 1, lastSettledAt: T0 } }), FORTRESS_ERROR_CODES.OK, true),
    ]);
    const client2 = createFortressClient({
        hotspots: HOTSPOTS, content: CONTENT, snapshot: mkSnap({}), now: () => T0, transport: okTransport,
    });
    const events2: SettlementEvent[] = [];
    client2.onSettled((e) => events2.push(e));
    client2.upgrade('HL01');
    await Promise.resolve(); await Promise.resolve();
    check(events2.length === 1 && events2[0].ok === true,
        'Q3.9 成功也派发事件，但 ok=true（Module 据此静默，只刷数字）');
}

// ─────────────────────────────────────────────────────────────────────────────
// Q4. 黑鸦大厅 → 要塞等级 / 解锁即落成 / buildingSlots 档位
// ─────────────────────────────────────────────────────────────────────────────

async function q4(): Promise<void> {
    const clock = { now: T0 };
    const snap = mkSnap({});
    const server = createFortressMockServer({ snapshot: snap, content: CONTENT, now: () => clock.now });
    const client = createFortressClient({
        hotspots: HOTSPOTS, content: CONTENT, snapshot: snap, now: () => clock.now, transport: server,
    });

    // 起始：只有 HL01 + PR01
    check(client.getSnapshot().buildings.length === 2, 'Q4.1 起始只有 HL01 + PR01 两个实例');
    check(client.getProjection().fortressLevel() === 1, 'Q4.2 起始要塞等级 1');
    check(client.getProjection().buildingSlots() === 6, 'Q4.3 起始建筑位 = 6（内容表 keepLevel=1 档）');

    // 升级 HL01 Lv1→2（队列里不能有未完成项：先做这一条）
    client.upgrade('HL01');
    await Promise.resolve();
    check(client.getSnapshot().fortress.level === 1,
        'Q4.4 升级瞬间要塞等级不变（R-09：等级只在收取时生效）');
    check(client.getSnapshot().fortress.lastSettledAt === T0,
        'Q4.5 升级不推进 lastSettledAt（结算只在 claim）');

    clock.now = T0 + HL2_DUR * 1000;
    client.advanceQueue();
    check(client.getSnapshot().fortress.level === 1, 'Q4.6 到点也不写等级（倒计时不是状态变更）');
    const qid1 = client.getSnapshot().buildQueue[0].queueId;
    client.claim(qid1);
    await Promise.resolve(); await Promise.resolve();

    const s1 = client.getSnapshot();
    const hl1 = s1.buildings.filter((b) => b.buildingId === 'HL01')[0];
    check(hl1.level === 2, 'Q4.7 收取后 HL01 实例等级 = 2');
    check(s1.fortress.level === 2, 'Q4.8 要塞等级 = 新等级 2（黑鸦大厅是要塞等级载体）');
    check(client.getProjection().fortressLevel() === 2, 'Q4.9 投影读的是快照字段，不二次推导');
    check(client.getProjection().buildingSlots() === 9,
        'Q4.10 buildingSlots 从 6 → 9（内容表 keepLevel=2 档，不是 +3 之类的算术）');

    // 解锁即落成：PR03(need 2) 出现且 level=1；PR04(need 3)/PR05(need 5) 不出现
    const pr03 = s1.buildings.filter((b) => b.buildingId === 'PR03')[0];
    check(pr03 !== undefined && pr03.level === 1, 'Q4.11 PR03 解锁即落成为 Lv1（不走队列）');
    check(s1.buildings.filter((b) => b.buildingId === 'PR04').length === 0,
        'Q4.12 PR04(need 3) 未被提前解锁（等级门槛真的在判）');
    check(s1.buildQueue.filter((q) => q.buildingId === 'PR03').length === 0,
        'Q4.13 落成没有产生队列项（"内部事务，无客户端接口"）');
    check(!s1.buildings.some((b) => b.level < 1), 'Q4.14 不存在 level=0 的实例（DDL CHECK(level>=1) 同口径）');

    // 再升到 Lv3：slots 16，PR04(need3)/MI01(need3) 落成，PR05(need5)/RE01(need5) 仍锁
    client.upgrade('HL01');
    await Promise.resolve();
    clock.now = T0 + HL2_DUR * 1000 + HL3_DUR * 1000;
    client.advanceQueue();
    const qid2 = newestOpenQueueId(client.getSnapshot(), 'HL01');
    client.claim(qid2);
    await Promise.resolve(); await Promise.resolve();

    const s2 = client.getSnapshot();
    check(s2.fortress.level === 3, 'Q4.15 再收一次 → 要塞等级 3');
    check(client.getProjection().buildingSlots() === 16, 'Q4.16 buildingSlots 9 → 16');
    check(s2.buildings.some((b) => b.buildingId === 'PR04' && b.level === 1),
        'Q4.17 PR04(need 3) 本次落成 Lv1');
    check(!s2.buildings.some((b) => b.buildingId === 'PR05'),
        'Q4.18 PR05(need 5) 仍锁（不越档解锁）');

    // 反证：非 keep 建筑的收取不写 fortress.level
    const snapN = mkSnap({});
    const serverN = createFortressMockServer({ snapshot: snapN, content: CONTENT, now: () => clock.now });
    const clientN = createFortressClient({
        hotspots: HOTSPOTS, content: CONTENT, snapshot: snapN, now: () => clock.now, transport: serverN,
    });
    clientN.upgrade('PR01');
    await Promise.resolve();
    clock.now = T0 + HL2_DUR * 1000;
    clientN.advanceQueue();
    const qN = clientN.getSnapshot().buildQueue[0].queueId;
    clientN.claim(qN);
    await Promise.resolve(); await Promise.resolve();
    check(clientN.getSnapshot().fortress.level === 1,
        'Q4.19 收取伐木场不写要塞等级（写入点唯一 = 黑鸦大厅）');
    check(clientN.getSnapshot().buildings.filter((b) => b.buildingId === 'PR03').length === 0,
        'Q4.20 收取伐木场不触发解锁补建（补建挂在 keep 收取事务内）');
}

// ─────────────────────────────────────────────────────────────────────────────
// Q5. 伐木场产出：produces 随等级 / 时间钳制在先 / 单次 delta ≤ cap（S1 冻结口径）
//     注意：**不是**余额 ≤ cap。任何时候把公式改成"余额钳制"，Q5.9 会红。
// ─────────────────────────────────────────────────────────────────────────────

async function q5(): Promise<void> {
    // 5a. 时间钳制在先：capOfflineH=1h，离线 10h → raw 只有 1 小时
    const capWood = 100;
    const oneHour = mkSnap({
        fortress: { level: 1, version: 0, lastSettledAt: T0 },
        buildings: [{ buildingId: 'PR01', level: 1 }],
        resources: { wood: 0, stone: 0, material: 0, soul: 0, gold: 0 },
        storageCap: { wood: capWood, stone: 100000, material: 100000, soul: 100000, gold: 100000 },
        capOfflineH: 1,
    });
    const proj = createFortressProjection(oneHour, CONTENT, HOTSPOTS, T0 + 10 * MS_H);
    const p = proj.pendingProduction(T0 + 10 * MS_H);
    check(p.delta.wood === PR1_WOOD,
        `Q5.1 capOfflineH=1 先钳时间：10h 离线只算 1h = ${PR1_WOOD}（不是 ${PR1_WOOD * 10}）`);
    check(p.capped.wood === 0, 'Q5.2 时间钳制生效后没有溢出（capped=0，别把"钳过"记成"丢了"）');

    // 5b. 容量钳制在后：capOfflineH 放宽到 1000h，10h 产出 600 → 单次 delta 只得 cap=100
    const bigCap = mkSnap({
        fortress: { level: 1, version: 0, lastSettledAt: T0 },
        buildings: [{ buildingId: 'PR01', level: 1 }],
        resources: { wood: 0, stone: 0, material: 0, soul: 0, gold: 0 },
        storageCap: { wood: capWood, stone: 100000, material: 100000, soul: 100000, gold: 100000 },
        capOfflineH: 1000,
    });
    const projBig = createFortressProjection(bigCap, CONTENT, HOTSPOTS, T0);
    const pb = projBig.pendingProduction(T0 + 10 * MS_H);
    check(pb.delta.wood === capWood, 'Q5.3 单次 delta = min(raw, cap) = 100（不是余额钳制）');
    check(pb.capped.wood === PR1_WOOD * 10 - capWood, 'Q5.4 溢出量 = 600 - 100 = 500（UI 可显示"仓满溢出"）');

    // 5c. 两次领取：每次 ≤ cap，但余额 = 2*cap > cap（S1 冻结口径）
    const clock = { now: T0 };
    const s5 = mkSnap({
        fortress: { level: 1, version: 0, lastSettledAt: T0 },
        buildings: [{ buildingId: 'PR01', level: 1 }],
        resources: { wood: 0, stone: 0, material: 0, soul: 0, gold: 0 },
        storageCap: { wood: capWood, stone: 100000, material: 100000, soul: 100000, gold: 100000 },
        capOfflineH: 1,
    });
    const server = createFortressMockServer({ snapshot: s5, content: CONTENT, now: () => clock.now });
    const client = createFortressClient({
        hotspots: HOTSPOTS, content: CONTENT, snapshot: s5, now: () => clock.now, transport: server,
    });
    clock.now = T0 + MS_H;
    const c1 = client.claimProduction();
    check(c1.ok && c1.settleDelta.wood === PR1_WOOD, 'Q5.5 第一次领取 = 1 小时产量 60');
    await Promise.resolve(); await Promise.resolve();
    check(client.getSnapshot().fortress.lastSettledAt === T0 + MS_H,
        'Q5.6 领取后 lastSettledAt 推进到 now（游标只前进）');
    check(client.getSnapshot().resources.wood === PR1_WOOD, 'Q5.7 入账 = 结算增量（不另写公式）');

    clock.now = T0 + 2 * MS_H;
    const c2 = client.claimProduction();
    check(c2.ok && c2.settleDelta.wood === PR1_WOOD, 'Q5.8 第二次领取仍按单次 cap 给满 60');
    await Promise.resolve(); await Promise.resolve();
    check(client.getSnapshot().resources.wood === PR1_WOOD * 2 && client.getSnapshot().resources.wood > capWood,
        `Q5.9 余额 ${PR1_WOOD * 2} > cap ${capWood}：S1 冻结口径（单次钳制，非余额钳制）——改公式这里必红`);

    // 5d. lastSettledAt 只在 claim 时推进
    const s5b = mkSnap({
        fortress: { level: 1, version: 0, lastSettledAt: T0 },
        resources: { wood: 100000, stone: 100000, material: 100000, soul: 100000, gold: 100000 },
    });
    const clock2 = { now: T0 + MS_H };
    const server2 = createFortressMockServer({ snapshot: s5b, content: CONTENT, now: () => clock2.now });
    const client2 = createFortressClient({
        hotspots: HOTSPOTS, content: CONTENT, snapshot: s5b, now: () => clock2.now, transport: server2,
    });
    client2.advanceQueue();
    check(client2.getSnapshot().fortress.lastSettledAt === T0, 'Q5.10 advanceQueue 不动 lastSettledAt');
    client2.upgrade('HL01');
    await Promise.resolve(); await Promise.resolve();
    check(client2.getSnapshot().fortress.lastSettledAt === T0, 'Q5.11 upgrade 不动 lastSettledAt');
    const qUp = client2.getSnapshot().buildQueue[0].queueId;
    client2.cancel(qUp);
    await Promise.resolve(); await Promise.resolve();
    check(client2.getSnapshot().fortress.lastSettledAt === T0, 'Q5.12 cancel 不动 lastSettledAt');
    client2.claimProduction();
    await Promise.resolve(); await Promise.resolve();
    check(client2.getSnapshot().fortress.lastSettledAt === clock2.now,
        'Q5.13 只有 claim 系（claimProduction/collect）推进 lastSettledAt');

    // 5e. 产出随等级：PR01 升到 Lv2 后，下一小时的 pendingProduction 按 Lv2 产量
    const s5c = mkSnap({
        fortress: { level: 1, version: 0, lastSettledAt: T0 },
        buildings: [{ buildingId: 'PR01', level: 2 }],
        resources: { wood: 0, stone: 0, material: 0, soul: 0, gold: 0 },
        storageCap: { wood: 100000, stone: 100000, material: 100000, soul: 100000, gold: 100000 },
        capOfflineH: 6,
    });
    const projLv2 = createFortressProjection(s5c, CONTENT, HOTSPOTS, T0 + MS_H);
    const pLv2 = projLv2.pendingProduction(T0 + MS_H);
    check(pLv2.delta.wood === PR2_WOOD,
        `Q5.14 produces 随等级：PR01 Lv2 一小时 = ${PR2_WOOD}（Lv1 是 ${PR1_WOOD}）`);
    check(PR2_WOOD !== PR1_WOOD, 'Q5.15 反证：两档产量不同，Q5.14 才能区分等级（否则是恒等断言）');

    // 5f. 仓储已满的可见面（区域 L2 指示件）
    const atCap = mkSnap({
        resources: { wood: 5000, stone: 0, material: 0, soul: 0, gold: 0 },
        storageCap: { wood: 5000, stone: 100000, material: 100000, soul: 100000, gold: 100000 },
    });
    const projAt = createFortressProjection(atCap, CONTENT, HOTSPOTS, T0);
    check(projAt.l2Indicators('R02').indexOf('storageAtCap') >= 0,
        'Q5.16 余额 = cap（边界相等）→ 区域 L2 出现 storageAtCap');
    const belowCap = mkSnap({
        resources: { wood: 4999, stone: 0, material: 0, soul: 0, gold: 0 },
        storageCap: { wood: 5000, stone: 100000, material: 100000, soul: 100000, gold: 100000 },
    });
    const projBelow = createFortressProjection(belowCap, CONTENT, HOTSPOTS, T0);
    check(projBelow.l2Indicators('R02').indexOf('storageAtCap') < 0,
        'Q5.17 余额 = cap-1 → 不出现（反证：指示件是算出来的，不是常亮）');

    // 5g. 详情面板也要看得见"仓储已满 + 待收取"
    const detail = projAt.detailModel('PR01', T0);
    check(detail !== null, 'Q5.18 详情模型可取');
    const body = detail === null ? '' : detail.lines.join('\n');
    check(body.indexOf('已满') >= 0, 'Q5.19 详情面板逐资源显示"已满"（仓储可见）');
    check(body.indexOf('/5000') >= 0, 'Q5.20 详情面板显示 x/5000 的现量比');
}

// ─────────────────────────────────────────────────────────────────────────────
// Q6. 取消返还窗口（300s 内/外）——真机验收要按的判定点，先在这里钉住契约
// ─────────────────────────────────────────────────────────────────────────────

async function q6(): Promise<void> {
    const fullSec = (CONTENT as any).cancel.fullWindowSec as number;
    check(fullSec === 300, 'Q6.1 内容表取消全额窗口 = 300s（验收步骤按它设计）');

    const mk = (): FortressSnapshot => mkSnap({});
    const clockIn = { now: T0 };
    const sIn = mk();
    const srvIn = createFortressMockServer({ snapshot: sIn, content: CONTENT, now: () => clockIn.now });
    const cliIn = createFortressClient({
        hotspots: HOTSPOTS, content: CONTENT, snapshot: sIn, now: () => clockIn.now, transport: srvIn,
    });
    cliIn.upgrade('HL01');
    await Promise.resolve();
    const qIn = cliIn.getSnapshot().buildQueue[0].queueId;
    clockIn.now = T0 + fullSec * 1000;                 // 恰好 300s：边界内
    const rIn = cliIn.cancel(qIn);
    await Promise.resolve(); await Promise.resolve();
    check(rIn.ok === true && rIn.refundBp === (CONTENT as any).cancel.refundFullBp,
        'Q6.2 边界 elapsed == 300s 仍算全额（10000bp）');
    const backIn = cliIn.getSnapshot().resources.wood;
    check(backIn === 100000 - (HL2_COST.wood as number) + (HL2_COST.wood as number),
        'Q6.3 全额返还：木材回到原值 100000');

    const clockOut = { now: T0 };
    const sOut = mk();
    const srvOut = createFortressMockServer({ snapshot: sOut, content: CONTENT, now: () => clockOut.now });
    const cliOut = createFortressClient({
        hotspots: HOTSPOTS, content: CONTENT, snapshot: sOut, now: () => clockOut.now, transport: srvOut,
    });
    cliOut.upgrade('HL01');
    await Promise.resolve();
    const qOut = cliOut.getSnapshot().buildQueue[0].queueId;
    clockOut.now = T0 + fullSec * 1000 + 1;            // 300s + 1ms：边界外
    const rOut = cliOut.cancel(qOut);
    await Promise.resolve(); await Promise.resolve();
    check(rOut.ok === true && rOut.refundBp === (CONTENT as any).cancel.refundPartialBp,
        'Q6.4 边界 elapsed == 300s+1ms 掉到部分返还（6000bp）');
    const expectPartial = Math.floor((HL2_COST.wood as number) * 6000 / 10000);
    check(cliOut.getSnapshot().resources.wood === 100000 - (HL2_COST.wood as number) + expectPartial,
        `Q6.5 部分返还按 floor(200*6000/10000)=${expectPartial} 入账（取整必须 floor）`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Q7. TS ↔ Python 同口径（我自己的场景，不复用工程 fixture）
//     keep-level-unlock 的关键点：HL01 Lv1→2 与 Lv2→3 两次收取后的
//     fortress.level / buildings[] 集合 / buildingSlots 档位，双端必须逐字段相等。
// ─────────────────────────────────────────────────────────────────────────────

function runTsScript(start: FortressSnapshot, script: any[]): { steps: any[]; snapshot: FortressSnapshot } {
    const AUTH = require('../assets/scripts/Fortress/State/FortressAuthority');
    let snap = clone(start);
    const steps: any[] = [];
    for (const s of script) {
        let res: any;
        if (s.op === 'upgrade') {
            res = AUTH.upgradeBuilding({ snapshot: snap, content: CONTENT, buildingId: s.buildingId, nowMs: s.atMs });
        } else if (s.op === 'claim') {
            res = AUTH.claimUpgrade({ snapshot: snap, content: CONTENT, queueId: s.queueId, nowMs: s.atMs });
        } else if (s.op === 'claimProduction') {
            res = AUTH.claimProduction({ snapshot: snap, content: CONTENT, nowMs: s.atMs });
        } else if (s.op === 'collect') {
            res = AUTH.collectAll({ snapshot: snap, content: CONTENT, nowMs: s.atMs });
        } else if (s.op === 'advance') {
            snap = AUTH.advanceQueue({ snapshot: snap, nowMs: s.atMs });
            steps.push({ ok: true, code: 0 });
            continue;
        } else {
            throw Error('未支持的 op: ' + String(s.op));
        }
        steps.push({ ok: res.ok, code: res.ok ? 0 : res.code });
        if (res.ok) snap = res.snapshot;
    }
    return { steps, snapshot: snap };
}

function runPyScript(start: FortressSnapshot, script: any[]): any {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'qa-m1-'));
    try {
        const snapPath = path.join(dir, 'snapshot.json');
        const scriptPath = path.join(dir, 'script.json');
        fs.writeFileSync(snapPath, JSON.stringify(start), 'utf8');
        fs.writeFileSync(scriptPath, JSON.stringify(script), 'utf8');
        const run = childProcess.spawnSync('python', [
            AUTHORITY_PY, '--content', CONTENT_PATH, '--snapshot', snapPath, '--script', scriptPath,
        ], { encoding: 'utf8' });
        check(run.status === 0, 'Q7 python authority.py 退出码 0（stderr=' + String(run.stderr) + '）');
        return JSON.parse(String(run.stdout).trim());
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

function q7(): void {
    // 我自己的场景：Lv1 → 收 → Lv2 → 收 → Lv3，中间夹一次产出领取与一次聚合收取
    const start: FortressSnapshot = mkSnap({});
    const script = [
        { op: 'upgrade', buildingId: 'HL01', atMs: T0 },
        { op: 'advance', atMs: T0 + HL2_DUR * 1000 },
        { op: 'claim', queueId: 1, atMs: T0 + HL2_DUR * 1000 },
        { op: 'claimProduction', atMs: T0 + HL2_DUR * 1000 + MS_H },
        { op: 'upgrade', buildingId: 'HL01', atMs: T0 + HL2_DUR * 1000 + MS_H },
        { op: 'advance', atMs: T0 + HL2_DUR * 1000 + MS_H + HL3_DUR * 1000 },
        { op: 'collect', atMs: T0 + HL2_DUR * 1000 + MS_H + HL3_DUR * 1000 },
        // queueId 由权威层 nextQueueId 单调分配：前两条已用 1、2（含已收走的），故本次是 3
        { op: 'upgrade', buildingId: 'PR01', atMs: T0 + HL2_DUR * 1000 + MS_H + HL3_DUR * 1000 },
        { op: 'advance', atMs: T0 + HL2_DUR * 1000 + MS_H + HL3_DUR * 1000 + 600000 },
        { op: 'claim', queueId: 3, atMs: T0 + HL2_DUR * 1000 + MS_H + HL3_DUR * 1000 + 600000 },
    ];
    const ts = runTsScript(start, script);
    const py = runPyScript(start, script);

    const stepDiffs: string[] = [];
    deepDiff(ts.steps, py.steps, 'steps', stepDiffs);
    check(stepDiffs.length === 0, 'Q7.1 逐步 ok/code 双端一致：\n  ' + stepDiffs.join('\n  '));

    const snapDiffs: string[] = [];
    deepDiff(ts.snapshot, py.snapshot, 'snapshot', snapDiffs);
    check(snapDiffs.length === 0, 'Q7.2 终态快照逐字段 diff=0：\n  ' + snapDiffs.join('\n  '));

    // 关键口径：双端都得到 level=3 + 同一批解锁实例
    check(ts.snapshot.fortress.level === 3, 'Q7.3 TS 侧终态要塞等级 = 3（HL01 连收两次）');
    check(py.snapshot.fortress.level === 3, 'Q7.4 Python 侧终态要塞等级 = 3（同一口径）');
    const tsIds = ts.snapshot.buildings.map((b) => b.buildingId + '@' + b.level).sort().join(',');
    const pyIds = py.snapshot.buildings.map((b: any) => b.buildingId + '@' + b.level).sort().join(',');
    check(tsIds === pyIds, 'Q7.5 解锁落成集合与等级双端相同：' + tsIds);
    check(tsIds.indexOf('PR04@1') >= 0, 'Q7.6 Lv3 后 PR04 落成 Lv1（双端同）');
    check(tsIds.indexOf('PR05@') < 0, 'Q7.7 Lv5 才解锁的 PR05 未出现（台阶正确）');

    // buildingSlots 是内容曲线，不在快照里；双端"同口径"的判据是两边读同一份 content 曲线。
    // TS 侧由投影读；Python 侧本仓没有投影（重服务端），故这里只钉 TS 读的是内容表而不是常量。
    const slots3 = CONTENT.fortress.buildingSlots
        .filter((r) => r.keepLevel <= 3)
        .reduce((acc, r) => r.slots, 0);
    check(slots3 === 16, 'Q7.8 内容表 keepLevel<=3 的档位 = 16（TS 投影的取值来源）');

    // 时间钳制 / 单次钳制 也走一遍双端（这两条是 S1 冻结口径里最容易被动的地方）
    const start2: FortressSnapshot = mkSnap({
        fortress: { level: 1, version: 0, lastSettledAt: T0 },
        buildings: [{ buildingId: 'PR01', level: 1 }],
        resources: { wood: 0, stone: 0, material: 0, soul: 0, gold: 0 },
        storageCap: { wood: 100, stone: 100000, material: 100000, soul: 100000, gold: 100000 },
        capOfflineH: 1,
    });
    const script2 = [{ op: 'claimProduction', atMs: T0 + 10 * MS_H }];
    const ts2 = runTsScript(start2, script2);
    const py2 = runPyScript(start2, script2);
    const d2: string[] = [];
    deepDiff(ts2.snapshot, py2.snapshot, 'snapshot', d2);
    check(d2.length === 0, 'Q7.9 产出结算双端 diff=0：\n  ' + d2.join('\n  '));
    check(ts2.snapshot.resources.wood === PR1_WOOD,
        `Q7.10 双端都只给 1 小时产量 ${PR1_WOOD}（capOfflineH 钳在先）`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Q8. 契约落地性抽查：声明了但没人用的常量 / 与设计文档冲突的处置
//     这一节只做"事实登记"，不判对错——裁定权在负责人与工程。
// ─────────────────────────────────────────────────────────────────────────────

async function q8(): Promise<void> {
    // 8a. 2019 静默码：04 §2.8 明确"不弹错误框、不提示失败、无 Toast"。
    //     Module.onSettledEvent 对**所有** ok=false 一律 toastFailure，没有查 SILENT_ERROR_CODES。
    const clock = { now: T0 };
    const s = mkSnap({});
    const server = createFortressMockServer({ snapshot: s, content: CONTENT, now: () => clock.now });
    const client = createFortressClient({
        hotspots: HOTSPOTS, content: CONTENT, snapshot: s, now: () => clock.now, transport: server,
    });
    const events: SettlementEvent[] = [];
    client.onSettled((e) => events.push(e));
    client.upgrade('HL01');
    await Promise.resolve();
    clock.now = T0 + HL2_DUR * 1000;
    client.advanceQueue();
    const qid = client.getSnapshot().buildQueue[0].queueId;
    client.claim(qid);
    await Promise.resolve(); await Promise.resolve();
    const before = events.length;
    const again = client.claim(qid);          // 第二次点「收取」：本地预测必失败 2019
    await Promise.resolve();
    check(again.ok === false && again.code === FORTRESS_ERROR_CODES.NOTHING_TO_CLAIM,
        'Q8.1 二次收取的本地预测返回 2019（连点可复现）');
    check(events.length === before + 1 && events[events.length - 1].ok === false
        && events[events.length - 1].code === FORTRESS_ERROR_CODES.NOTHING_TO_CLAIM,
        'Q8.2 2019 仍派发 ok=false 的结算事件（客户端契约不变，由 Module 判定静默）');
    // D1 修复后：静默判定在契约里（`isSilentErrorCode`），Module 是唯一消费点。
    // 接线顺序的深测在 Q10.6~Q10.8（含假化验证），这里只钉"事件仍照常派发 + 码仍是静默码"。
    check(isSilentErrorCode(FORTRESS_ERROR_CODES.NOTHING_TO_CLAIM),
        'Q8.2b 2019 在静默集里 → Module 收到该事件只刷新快照，不弹 Toast（04 §2.8）');
    observe(
        '2019 连点「收取」不再弹 Toast（D1 修复后行为）',
        '事件仍以 ok=false + code=2019 派发（客户端契约不变），但 FortressModule.onSettledEvent '
        + '先走 isSilentErrorCode 早退：只刷新快照，不进 toastFailure。'
        + 'SILENT_ERROR_CODES 从「声明无消费方」变成「契约判定 + Module 唯消费点」',
        false,
    );

    // 8b. 无事可做的"聚合收取"仍推进 version —— version 是"状态变过"的凭据，空转不该加
    const clock2 = { now: T0 };
    const s2 = mkSnap({
        resources: { wood: 0, stone: 0, material: 0, soul: 0, gold: 0 },
        buildings: [{ buildingId: 'HL01', level: 1 }],
    });
    const srv2 = createFortressMockServer({ snapshot: s2, content: CONTENT, now: () => clock2.now });
    const cli2 = createFortressClient({
        hotspots: HOTSPOTS, content: CONTENT, snapshot: s2, now: () => clock2.now, transport: srv2,
    });
    const vBefore = cli2.getSnapshot().fortress.version;
    const res = cli2.collect();
    await Promise.resolve(); await Promise.resolve();
    check(res.ok === true && res.claimed.length === 0, 'Q8.3 空收取仍返回 ok（不报错）');
    observe(
        '"无事可做"的聚合收取也推进 version（设计明说，留作口径观察）',
        `收取前 version=${vBefore}，收取后 version=${cli2.getSnapshot().fortress.version}，`
        + 'claimed=0、settleDelta 全 0。claimProduction「零增量也推进游标」是设计，'
        + '代价是 version 不再等于"状态真的变过"的次数',
        // 不记缺陷：设计文档明说"零增量也推进游标"，这是刻意的取舍，留给负责人确认即可
        false,
    );
    // 上一条记的是"设计明说 version 必 +1"与"version 语义"的张力，不是未落地的缺口：留作观察。

    // 8c. 「满」判据**唯一**（M1 修复轮 / D2 修复后预期）：
    //     区域 L2 角标、详情资源行的「（已满）」、详情 productionAtCap 三处共用
    //     同一个存量判据 `resources[r] >= storageCap[r]`。旧实现的第二套判据（本次结算溢出
    //     `capped > 0`）已删除：刚领完 elapsed=0 时它会恒 false，把满仓判成没满。
    const proj8 = createFortressProjection(
        mkSnap({
            resources: { wood: 5000, stone: 0, material: 0, soul: 0, gold: 0 },
            storageCap: { wood: 5000, stone: 100000, material: 100000, soul: 100000, gold: 100000 },
            buildings: [{ buildingId: 'PR01', level: 1 }],
            capOfflineH: 6,
        }),
        CONTENT, HOTSPOTS, T0 + MS_H,
    );
    const l2_8 = proj8.l2Indicators('R02');
    const d8 = proj8.detailModel('PR01', T0 + MS_H);
    check(d8 !== null, 'Q8.4 详情模型可取');
    check(l2_8.indexOf('storageAtCap') >= 0, 'Q8.5 存量 = cap → 区域角标 storageAtCap 亮起');
    check(d8 !== null && d8.productionAtCap === true,
        'Q8.6 同一时刻 productionAtCap = true —— 与角标同一判据（旧实现此处是 false，两套判据）');
    check(d8 !== null && d8.lines.some((l) => l.indexOf('已满') >= 0),
        'Q8.6b 同一时刻详情资源行有「（已满）」——角标亮必有解释');
    observe(
        '「仓储满」已是单一判据（D2 修复后行为）',
        `存量判据 l2Indicators → ${JSON.stringify(l2_8)}（含 storageAtCap）；`
        + `详情 productionAtCap = ${String(d8 !== null && d8.productionAtCap)}；`
        + '两处与资源行「（已满）」共用同一投影内函数 atStorageCap，'
        + '旧实现「角标亮而详情无解释」的假状态已消失',
        false,
    );
    // 反证（D2 修复后语义）：**本次结算溢出 ≠ 仓储已满**。
    // cap=10、库存 0、1 小时产 60 → capped=50（溢出很大），但库存还没触顶：
    // 角标不亮、productionAtCap 必须 false。这条能区分两套判据——若有人把判据改回
    // `capped > 0`，这里立刻红（旧实现正是如此，它会把"还没满仓"报成"已满"）。
    const proj8b = createFortressProjection(
        mkSnap({
            resources: { wood: 0, stone: 0, material: 0, soul: 0, gold: 0 },
            storageCap: { wood: 10, stone: 100000, material: 100000, soul: 100000, gold: 100000 },
            buildings: [{ buildingId: 'PR01', level: 1 }],
            capOfflineH: 6,
        }),
        CONTENT, HOTSPOTS, T0 + MS_H,
    );
    const d8b = proj8b.detailModel('PR01', T0 + MS_H);
    const pb8b = proj8b.pendingProduction(T0 + MS_H);
    check(pb8b.capped.wood > 0,
        'Q8.7a 前置：本次结算确实溢出了（capped.wood = ' + String(pb8b.capped.wood) + ' > 0）');
    check(d8b !== null && d8b.productionAtCap === false,
        'Q8.7b 但库存未触顶 → productionAtCap = false（判据是存量，不是本次溢出 capped>0）');
    check(proj8b.l2Indicators('R02').indexOf('storageAtCap') < 0,
        'Q8.7c 同一时刻角标也不亮（三处同源，不会一处亮一处不亮）');
}


// ─────────────────────────────────────────────────────────────────────────────
// Q9. 「解锁等级」的两个来源必须一致（内容表 unlockRequires vs 落位表 firstUnlockLevel）
//     为什么单独测：LOCKED 文案取 hotspots.firstUnlockLevel、落成判定取 content.unlockRequires，
//     两处一旦分叉，玩家会看到「要塞 Lv2 解锁」却怎么升到 2 都不落成——这种 bug 没有任何门禁能拦。
// ─────────────────────────────────────────────────────────────────────────────

function q9(): void {
    const levelByHotspot = new Map<string, number>();
    for (const region of HOTSPOTS.regions) {
        for (const b of region.buildings) levelByHotspot.set(b.id, b.firstUnlockLevel);
    }
    const mismatches: string[] = [];
    const noPlacement: string[] = [];
    for (const def of CONTENT.buildings) {
        const contentNeed = (def as any).unlockRequires.fortressLevel ?? 0;
        const hotspotNeed = levelByHotspot.get((def as any).id);
        if (hotspotNeed === undefined) { noPlacement.push((def as any).id); continue; }
        if (hotspotNeed !== contentNeed) {
            mismatches.push(`${(def as any).id}: content=${contentNeed} hotspots=${hotspotNeed}`);
        }
    }
    check(mismatches.length === 0,
        'Q9.1 每个建筑的解锁等级双来源一致：' + (mismatches.join('; ') || 'all match'));
    check(noPlacement.length === 0,
        'Q9.2 每个内容表建筑都有落位（否则"落成"了却看不见）：' + (noPlacement.join(',') || 'all placed'));

    // 落成前：PR03 在 R02 列表里是 LOCKED 行（没有实例但有点位）
    const before = createFortressProjection(mkSnap({}), CONTENT, HOTSPOTS, T0);
    const rowsBefore = before.regionRows('R02');
    const pr03Before = rowsBefore.filter((r) => r.buildingId === 'PR03')[0];
    check(pr03Before !== undefined && pr03Before.state === 'LOCKED',
        'Q9.3 未解锁时 PR03 以 LOCKED 行出现（列表不隐藏未解锁建筑）');
    check(pr03Before.queueId === undefined && pr03Before.completeAt === undefined,
        'Q9.4 LOCKED 行不带 queueId/completeAt（取消与倒计时不会指向不存在的队列项）');
    // 契约字段 `hasDetail`：M1 修复轮 / D3 修复后——投影是唯一产出方，View 是唯一消费方，
    // 且字段改必填（漏产出 = 编译错误，而不是运行时 undefined 的静默假状态）。
    check((pr03Before as any).hasDetail === false,
        'Q9.4a LOCKED 行 hasDetail = false（不可展开、不给「查看详情 ›」，不靠 state 早退兜）');
    const pr01Before = rowsBefore.filter((r) => r.buildingId === 'PR01')[0];
    check(pr01Before !== undefined && pr01Before.hasDetail === true,
        'Q9.4b 已解锁行 hasDetail = true（行尾 › 可点、主行可展开）');
    check(rowsBefore.every((r) => typeof (r as any).hasDetail === 'boolean'),
        'Q9.4c 每一行都有布尔 hasDetail（从不 undefined——字段已从可选改必填）');

    // 落成后：同一行变成可选（不再 LOCKED），且详情可打开
    const after = createFortressProjection(
        mkSnap({ fortress: { level: 2, version: 1, lastSettledAt: T0 },
            buildings: [{ buildingId: 'HL01', level: 2 }, { buildingId: 'PR01', level: 1 }, { buildingId: 'PR03', level: 1 }] }),
        CONTENT, HOTSPOTS, T0,
    );
    const pr03After = after.regionRows('R02').filter((r) => r.buildingId === 'PR03')[0];
    check(pr03After !== undefined && pr03After.state !== 'LOCKED',
        'Q9.5 落成后 PR03 行不再是 LOCKED（列表能看见新落成的建筑）');
    check(after.detailModel('PR03', T0) !== null,
        'Q9.6 落成后 PR03 详情模型可取（详情入口不会"点了没反应"）');
    check(after.detailModel('PR05', T0) !== null,
        'Q9.7 仍未解锁的 PR05 也能取到详情模型（面板负责显示"要塞 Lv5 解锁"）');
}

// ─────────────────────────────────────────────────────────────────────────────
// Q10. **第二轮复证**（M1 修复轮：D1 / D2 / D3 / D4 / D5 / C-02 / C-04）
//      这一节存在的理由：工程说"已修复"不是证据，**穿过修复后的代码跑一遍**才是。
//      每条都配一个"能红"的方向——纯静态探针（如 Module 的静默早退、GameLauncher 的按钮几何）
//      一律做**假化验证**（把修复改回去，探针必须变红），否则"接了但永远绿"无从区分。
// ─────────────────────────────────────────────────────────────────────────────

const SRC = {
    module: fs.readFileSync(path.join(ROOT, 'assets', 'scripts', 'Fortress', 'FortressModule.ts'), 'utf8') as string,
    launcher: fs.readFileSync(path.join(ROOT, 'assets', 'scripts', 'Entry', 'GameLauncher.ts'), 'utf8') as string,
    projection: fs.readFileSync(path.join(ROOT, 'assets', 'scripts', 'Fortress', 'Simulation', 'FortressProjection.ts'), 'utf8') as string,
    listView: fs.readFileSync(path.join(ROOT, 'assets', 'scripts', 'Fortress', 'View', 'FortressRegionListView.ts'), 'utf8') as string,
    contracts: fs.readFileSync(path.join(ROOT, 'assets', 'scripts', 'Fortress', 'FortressContracts.ts'), 'utf8') as string,
};

/** 取某个函数声明之后的一小段源码（够覆盖整个函数体；不做 AST——本仓无 ts 编译器依赖可复用）。 */
function fnBody(src: string, marker: string, len: number = 900): string {
    const at = src.indexOf(marker);
    if (at < 0) return '';
    return src.slice(at, at + len);
}

/**
 * D1 接线探针：`onSettledEvent` 的四步必须**按序**成立——
 *   刷新（快照已刷）→ 成功早退 → **静默码早退** → 才进错误通道 toastFailure。
 * 少任何一步（或顺序颠倒）都会让 2019 连点重新弹 Toast / 或让失败反馈被吞。
 */
function silentGuardOrderHolds(src: string): boolean {
    const body = fnBody(src, 'function onSettledEvent');
    if (body === '') return false;
    const iRefresh = body.indexOf('refreshViews()');
    const iOk = body.indexOf('if (event.ok) return');
    const iSilent = body.indexOf('isSilentFailure(event.code)) return');
    const iToast = body.indexOf('toastFailure(event.code');
    return iRefresh >= 0 && iOk > iRefresh && iSilent > iOk && iToast > iSilent;
}

/**
 * D1 第二半探针：`collectAll` 零结果分支只留 console，不弹 Toast。
 * 判据：`if (count === 0 && delta === '')` 之后先 console.info、再 return，且 toastText 出现在 return 之后。
 */
function collectSilentHolds(src: string): boolean {
    const body = fnBody(src, 'function collectAll', 1400);
    const guard = body.indexOf("if (count === 0 && delta === '')");
    if (guard < 0) return false;
    const tail = body.slice(guard);
    const iInfo = tail.indexOf('console.info');
    const iToast = tail.indexOf('toastText(');
    const iReturn = tail.indexOf('return result');
    if (iInfo < 0 || iReturn < 0) return false;
    return iInfo < iReturn && (iToast < 0 || iToast > iReturn);
}

/**
 * tsconfig 的 include 是否真的覆盖某文件（`**` 前缀目录递归匹配；无 `**` 则精确匹配）。
 * include 里的路径相对**配置文件所在目录**（tests/），这里先归一化到仓库根再比较——
 * 否则 `../assets/...` 与 `assets/...` 字面不等，探针会永远红（这也是"探针要先自证"的例子）。
 */
function includeCovers(patterns: readonly string[], relFromRoot: string): boolean {
    const base = path.join(ROOT, 'tests');
    const norm = (p: string): string => path.relative(ROOT, path.resolve(base, p)).replace(/\\/g, '/');
    for (const raw of patterns) {
        const p = norm(raw);
        const star = p.indexOf('**');
        if (star >= 0) {
            const dir = p.slice(0, star).replace(/\/+$/, '/');
            const tail = p.slice(star);
            if (tail.endsWith('*.ts') && relFromRoot.startsWith(dir)) return true;
            continue;
        }
        if (p === relFromRoot) return true;
    }
    return false;
}

/** 跑一段 Python 探针（跨语言同口径的唯一可信证据：真的执行对方实现）。 */
function runPySnippet(code: string, label: string): string {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'qa-m1-py-'));
    try {
        const file = path.join(dir, 'probe.py');
        fs.writeFileSync(file, code, 'utf8');
        const run = childProcess.spawnSync('python', [file], { encoding: 'utf8', cwd: ROOT });
        check(run.status === 0, label + ' python 探针退出码 0（stderr=' + String(run.stderr) + '）');
        return String(run.stdout);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

function q10D1(): void {
    const C = FORTRESS_ERROR_CODES;
    // ① 规则本身（契约层纯函数，可被 headless 断言）
    check(isSilentErrorCode(C.NOTHING_TO_CLAIM), 'Q10.1 2019 NOTHING_TO_CLAIM 是静默码');
    check(isSilentErrorCode(C.NO_ACCELERATE_QUOTA), 'Q10.2 2020 NO_ACCELERATE_QUOTA 是静默码');
    check(!isSilentErrorCode(C.INSUFFICIENT_RESOURCE) && !isSilentErrorCode(C.ALREADY_UPGRADING)
        && !isSilentErrorCode(C.QUEUE_NOT_CANCELLABLE) && !isSilentErrorCode(C.IDEMPOTENCY_KEY_REUSED),
        'Q10.3 2003/2007/2008/2023 仍走「没成功→反馈」（静默集不是一张白名单）');
    check(SILENT_ERROR_CODES.length === 2,
        'Q10.4 静默码恰好 2 个（新增静默码必须是有意改动）');

    // ② 这四条码在 Module 里有中文文案 → 「反馈」真的是给玩家看的，不是只进 console
    for (const name of ['INSUFFICIENT_RESOURCE', 'ALREADY_UPGRADING', 'QUEUE_NOT_CANCELLABLE',
        'IDEMPOTENCY_KEY_REUSED']) {
        check(SRC.module.indexOf(`[FORTRESS_ERROR_CODES.${name}]`) >= 0,
            'Q10.5.' + name + ' 失败文案表含该码（反馈有文案，不是裸 code）');
    }

    // ③ 接线顺序（唯消费点）
    check(silentGuardOrderHolds(SRC.module),
        'Q10.6 Module.onSettledEvent 顺序正确：刷新 → ok 早退 → 静默码早退 → toastFailure');
    // 假化验证：把静默早退删掉，同一探针必须变红（否则探针是恒真的）
    const mutatedSilent = SRC.module.replace(
        'if (isSilentFailure(event.code)) return;   // 静默：快照已刷新，不播报、不入错误通道', '');
    check(mutatedSilent !== SRC.module, 'Q10.7 假化样本 1 构造成功（静默早退那一行确实存在且唯一）');
    check(!silentGuardOrderHolds(mutatedSilent),
        'Q10.8 假化验证：删掉静默早退 → 探针变红（探针不是恒绿）');

    // ④ collectAll 零结果：console.info 而非 Toast；且"暂无可收取内容"只剩 FAILURE_TEXT 里那一处
    check(collectSilentHolds(SRC.module),
        'Q10.9 collectAll 零结果分支：console.info + return，toastText 在其后（不弹「暂无可收取内容」）');
    const mutatedCollect = SRC.module.replace(
        "console.info('[fortress] collect: nothing to claim (04 §2.8 静默处置)');",
        "toastText('暂无可收取内容');");
    check(mutatedCollect !== SRC.module, 'Q10.10 假化样本 2 构造成功（console.info 行存在且唯一）');
    check(!collectSilentHolds(mutatedCollect),
        'Q10.11 假化验证：把 console 换成 Toast → 探针变红');
    // 旧形态（`toastText('暂无可收取内容')`）必须真的不在代码里：库文案只剩 FAILURE_TEXT[2019] 那一处映射
    check(SRC.module.indexOf("toastText('暂无可收取内容')") < 0,
        'Q10.12 旧的 collect 零结果 Toast 调用形态已不存在（文案只留在 FAILURE_TEXT[2019] 映射与注释里）');
}

function q10D2(): void {
    // 三处消费（角标 / 详情 productionAtCap / 详情资源行）在存量三个取值上必须**同进同退**。
    // 这比"各测一遍"强：它证明的是**同源**，不是"两处碰巧都对"。
    const cap = 5000;
    const stocks = [cap - 1, cap, cap + 100];
    const expectLit = [false, true, true];
    for (let i = 0; i < stocks.length; i++) {
        const proj = createFortressProjection(
            mkSnap({
                resources: { wood: stocks[i], stone: 0, material: 0, soul: 0, gold: 0 },
                storageCap: { wood: cap, stone: 100000, material: 100000, soul: 100000, gold: 100000 },
                buildings: [{ buildingId: 'HL01', level: 1 }, { buildingId: 'PR01', level: 1 }],
                capOfflineH: 6,
            }),
            CONTENT, HOTSPOTS, T0 + MS_H,
        );
        const badge = proj.l2Indicators('R02').indexOf('storageAtCap') >= 0;
        const d = proj.detailModel('PR01', T0 + MS_H);
        const detailFlag = d !== null && d.productionAtCap;
        const detailLine = d !== null && d.lines.some((l) => l.indexOf('（已满）') >= 0);
        check(badge === expectLit[i],
            `Q10.13.${i} 存量 ${stocks[i]}/cap ${cap} → 角标 ${String(expectLit[i])}`);
        check(detailFlag === badge,
            `Q10.14.${i} 角标亮 ⇔ productionAtCap（同源：badge=${String(badge)} detail=${String(detailFlag)}）`);
        check(detailLine === badge,
            `Q10.15.${i} 角标亮 ⇔ 详情资源行有「（已满）」（双向：亮必有解释，不亮必无「已满」）`);
    }
    // 规格口径（hotspots.meta.l2Indicators[storageAtCap].trigger = 「该区任一产出型建筑触顶」）：
    // 该区**没有**产出型建筑时不亮——旧实现扫全快照 resources，会让 R01 也亮。
    const projR01 = createFortressProjection(
        mkSnap({
            resources: { wood: 5000, stone: 5000, material: 5000, soul: 5000, gold: 5000 },
            storageCap: { wood: 5000, stone: 5000, material: 5000, soul: 5000, gold: 5000 },
            buildings: [{ buildingId: 'HL01', level: 1 }],
            capOfflineH: 6,
        }),
        CONTENT, HOTSPOTS, T0,
    );
    check(projR01.l2Indicators('R01').indexOf('storageAtCap') < 0,
        'Q10.16 全资源触顶但 R01 无产出型建筑 → 不亮角标（按区聚合，符合 hotspots trigger 原文）');
    // 单一判据的结构证据：`capped` 不得再参与 productionAtCap（注释里提及不算——只查代码行）
    const stripComments = (text: string): string => text
        .split('\n')
        .filter((l) => {
            const t = l.trim();
            return !(t.startsWith('//') || t.startsWith('*') || t.startsWith('/*'));
        })
        .join('\n');
    const projBody = stripComments(fnBody(SRC.projection, 'function detailModel', 2400));
    check(projBody.indexOf('capped') < 0,
        'Q10.17 detailModel 的代码行不再引用 capped（第二套判据已删除，不是"两套都留着但都算对了"）');
}

function q10D3(): void {
    // 必填（不是可选）：漏产出是编译期错误，而不是运行时 undefined 的静默假状态
    check(/hasDetail: boolean;/.test(SRC.contracts) && !/hasDetail\?: boolean/.test(SRC.contracts),
        'Q10.18 契约 hasDetail 为必填（`hasDetail: boolean`，不再是 `hasDetail?`）');
    // 唯一产出方
    check(SRC.projection.indexOf('hasDetail: v.unlocked') >= 0,
        'Q10.19 产出方唯一：FortressProjection.regionRows 写 hasDetail');
    // 唯一消费方：主行展开 + 「查看详情 ›」两处都判它
    const consumeCount = (SRC.listView.match(/!row\.hasDetail\) return;/g) ?? []).length;
    check(consumeCount === 2,
        'Q10.20 消费方两处（主行展开 / 查看详情 ›）都判 row.hasDetail，实测 ' + consumeCount + ' 处');
    check(SRC.listView.indexOf("row.state !== 'LOCKED'") < 0,
        'Q10.21 View 里不再重判 state !== LOCKED（判定只在投影一处）');
}

async function q10D4(): Promise<void> {
    const fixture = JSON.parse(fs.readFileSync(
        path.join(ROOT, 'tests', 'fixtures', 'fortress', 'idempotency-fingerprints.json'), 'utf8'));
    const cases = fixture.cases as Array<{ cmd: FortressCommand; fingerprint: string }>;
    check(Array.isArray(cases) && cases.length >= 5,
        'Q10.22 指纹 fixture 存在且 ≥5 条用例（跨语言单一来源）');
    let tsOk = 0;
    for (const c of cases) {
        if (commandFingerprint(c.cmd) === c.fingerprint) tsOk += 1;
    }
    check(tsOk === cases.length,
        `Q10.23 TS commandFingerprint 与 fixture 逐字一致（${tsOk}/${cases.length}）`);

    // 服务端语义：同 key 同体重放、同 key 不同体 2023 且不覆盖首条（已在 Q1 场景 C 深测，
    // 这里只补一条独立场景：claim 与 claimProduction 都是"无参数命令"，规范形必须互不相等）
    const s = createFortressMockServer({ snapshot: mkSnap({}), content: CONTENT, now: () => T0 });
    const k = 'qa-q10-d4';
    const first = await s.dispatch({ kind: 'claimProduction' }, k);
    check(first.payload !== null && first.payload.ok === true, 'Q10.24 前置：claimProduction 首条成功');
    const conflict = await s.dispatch({ kind: 'collect' }, k);
    check(conflict.code === FORTRESS_ERROR_CODES.IDEMPOTENCY_KEY_REUSED,
        'Q10.25 同 key + 不同 kind（claimProduction → collect）→ 2023');
    check(s.idempotentHits() === 0,
        'Q10.26 冲突不记为"重放命中"（idempotentHits 仍 0：两种语义没有混在一起）');

    // Python 侧：同一份 fixture + 同一套三态语义（MISS / REPLAY / CONFLICT），真的执行
    const py = runPySnippet([
        'import sys, json',
        "sys.path.insert(0, 'server/src/fortress')",
        'import idempotency as idem',
        "fx = json.load(open('tests/fixtures/fortress/idempotency-fingerprints.json', encoding='utf-8'))",
        "rows = [{'kind': c['cmd']['kind'], 'got': idem.command_fingerprint(c['cmd']), 'exp': c['fingerprint']}",
        "        for c in fx['cases']]",
        't = idem.IdempotencyTable()',
        "t.remember('k1', {'kind': 'upgrade', 'buildingId': 'PR01'}, 0, {'ok': True})",
        "o_replay, _ = t.lookup('k1', {'kind': 'upgrade', 'buildingId': 'PR01'})",
        "o_conflict, _ = t.lookup('k1', {'kind': 'upgrade', 'buildingId': 'HL01'})",
        "o_miss, _ = t.lookup('k2', {'kind': 'collect'})",
        "overwrite = t.remember('k1', {'kind': 'upgrade', 'buildingId': 'HL01'}, 2023, {})",
        "print(json.dumps({'rows': rows, 'replay': o_replay, 'conflict': o_conflict,",
        "                  'miss': o_miss, 'size': t.size(), 'overwrite': overwrite}))",
    ].join('\n'), 'Q10.27');
    const pyOut = JSON.parse(py.trim().split('\n').pop() as string);
    const pyMismatch = (pyOut.rows as Array<{ kind: string; got: string; exp: string }>)
        .filter((r) => r.got !== r.exp).map((r) => r.kind);
    check(pyMismatch.length === 0,
        'Q10.28 Python command_fingerprint 与同一份 fixture 逐字一致：' + (pyMismatch.join(',') || 'all match'));
    check(pyOut.replay === 'replay' && pyOut.conflict === 'conflict' && pyOut.miss === 'miss',
        'Q10.29 Python 三态语义与 TS 同口径（同体重放 / 不同体冲突 / 新键 MISS）');
    check(pyOut.overwrite === false && pyOut.size === 1,
        'Q10.30 Python 冲突不覆盖首条记录（remember 返回 False，表仍 1 行）');
}

async function q10D5(): Promise<void> {
    // 反例（工程提的"先 3 后 2"）：回执乱序必须是"终态 3、队列 2 项"，不是"终态 2、队列 1 项"
    const t = createDeferredTransport();
    const snap0 = mkSnap({});
    const client = createFortressClient({
        hotspots: HOTSPOTS, content: CONTENT, snapshot: snap0, now: () => T0, transport: t,
    });
    client.upgrade('PR01');   // seq1
    client.upgrade('HL01');   // seq2
    check(t.inflight.length === 2, 'Q10.31 前置：两条命令都在飞行中');
    const v3 = mkSnap({
        fortress: { level: 1, version: 3, lastSettledAt: T0 },
        buildQueue: [
            { queueId: 1, taskType: 0, queueSlot: 1, buildingId: 'PR01', targetLevel: 2, startedAt: T0, completeAt: T0 + 600000, status: 0, cancelRefundRate: 1 },
            { queueId: 2, taskType: 0, queueSlot: 2, buildingId: 'HL01', targetLevel: 2, startedAt: T0, completeAt: T0 + 600000, status: 0, cancelRefundRate: 1 },
        ],
    });
    const v2 = mkSnap({
        fortress: { level: 1, version: 2, lastSettledAt: T0 },
        buildQueue: [
            { queueId: 1, taskType: 0, queueSlot: 1, buildingId: 'PR01', targetLevel: 2, startedAt: T0, completeAt: T0 + 600000, status: 0, cancelRefundRate: 1 },
        ],
    });
    t.inflight[1].resolve(mkAck('qa-q10-d5-b', v3, FORTRESS_ERROR_CODES.OK, true));   // 先到：version 3
    await Promise.resolve(); await Promise.resolve();
    check(client.getSnapshot().fortress.version === 3, 'Q10.32 先到的 version=3 被采纳');
    t.inflight[0].resolve(mkAck('qa-q10-d5-a', v2, FORTRESS_ERROR_CODES.OK, true));   // 后到：version 2
    await Promise.resolve(); await Promise.resolve();
    check(client.getSnapshot().fortress.version === 3,
        'Q10.33 先 3 后 2 → 终态仍 version=3（M2 接 HTTP 后不会状态倒退）');
    check(client.getSnapshot().buildQueue.length === 2,
        'Q10.34 先 3 后 2 → 终态队列 2 项（旧回执没把后一条命令的战果冲掉）');

    // `>=` 而不是 `>`：业务拒绝时服务端 version 未推进（相等），此时**必须**采纳=回滚。
    // 若有人把判据写成 `>`，这条会红——而 05 §D.4 的"失败即回滚"会整条失效。
    const rejected = mkSnap({
        fortress: { level: 1, version: 5, lastSettledAt: T0 },
        resources: { wood: 4200, stone: 100000, material: 100000, soul: 100000, gold: 100000 },
        buildQueue: [],
    });
    const client2 = createFortressClient({
        hotspots: HOTSPOTS, content: CONTENT, snapshot: rejected, now: () => T0,
        transport: createScriptedTransport([
            mkAck('qa-q10-d5-c', rejected, FORTRESS_ERROR_CODES.INSUFFICIENT_RESOURCE, false),
        ]),
    });
    client2.upgrade('HL01');      // 乐观预测：version 6（领先服务端）
    check(client2.getSnapshot().fortress.version === 6, 'Q10.35 前置：乐观态 version 已 +1（领先服务端）');
    await Promise.resolve(); await Promise.resolve();
    check(client2.getSnapshot().fortress.version === 5,
        'Q10.36 业务拒绝：回执 version=5 与已采纳的 5 相等 → 仍采纳（`>=` 语义，回滚不被误判成倒退）');
    check(client2.getSnapshot().resources.wood === 4200 && client2.getSnapshot().buildQueue.length === 0,
        'Q10.37 且确实回滚到服务端真值（wood=4200、队列空）——不是"因为版本没前进所以不采纳"');
}

function q10C02(): void {
    const canvas = HOTSPOTS.meta.canvas as { w: number; h: number };
    const W = canvas.w;
    const H = canvas.h;
    const size = Number((/DEBUG_OFFLINE_BTN_SIZE\s*=\s*(\d+)/.exec(SRC.launcher) ?? [])[1]);
    const posX = Number((/DEBUG_OFFLINE_BTN_POS_X\s*=\s*(-?\d+)/.exec(SRC.launcher) ?? [])[1]);
    const posY = Number((/DEBUG_OFFLINE_BTN_POS_Y\s*=\s*(-?\d+)/.exec(SRC.launcher) ?? [])[1]);
    check(size === 88 && Number.isFinite(posX) && Number.isFinite(posY),
        `Q10.38 调试按钮常量存在：size=${size} pos=(${posX},${posY})`);
    // 节点名与点击回调（真机验收要按名字在场景里找它）
    check(SRC.launcher.indexOf("new Node('offline_toggle')") >= 0,
        'Q10.39 按钮节点名 = offline_toggle（真机可在层级里定位）');
    // cocos 中心原点 → 设计左上原点（hotspots.meta.coordinateSystem.cocosConvert）
    const left = posX + W / 2 - size / 2;
    const top = H / 2 - posY - size / 2;
    check(left === 228 && left + size === 316,
        `Q10.40 设计坐标 x = ${left}..${left + size}（期望 228..316）`);
    check(top === 608 && top + size === 696,
        `Q10.41 设计坐标 y = ${top}..${top + size}（期望 608..696，与 dock 命中带同高）`);

    // 与 hotspots dock 入口**不相交**，且与 collect 的间隙 = minGapRecommended
    const dock = HOTSPOTS.meta.constraints.dockHitAreas as any;
    const gap = Number(HOTSPOTS.meta.constraints.minGapRecommended);
    const hits = (dock.entries as Array<{ id: string; x: number; w: number }>)
        .map((e) => ({ id: e.id, l: e.x, r: e.x + e.w }));
    const overlaps = hits.filter((h) => !(h.r <= left || h.l >= left + size));
    check(overlaps.length === 0,
        'Q10.42 与 dock 五个真实入口全部不相交：' + (overlaps.map((h) => h.id).join(',') || 'none'));
    const collect = hits.filter((h) => h.id === 'collect')[0];
    check(collect !== undefined && collect.l - (left + size) === gap,
        `Q10.43 与 collect 的间隙 = ${collect === undefined ? '?' : collect.l - (left + size)}px（= minGapRecommended ${gap}，误触不会落到搜集）`);
    const rail = HOTSPOTS.screenChrome.leftRail;
    check(rail.x + rail.w <= left,
        `Q10.44 与左栏（x ${rail.x}..${rail.x + rail.w}）不相交，余 ${left - (rail.x + rail.w)}px`);

    // 真值来自 handle.isOffline（不是影子开关）：这是 C-02 的核心判据
    check(SRC.launcher.indexOf('return this.fortress.isOffline') >= 0,
        'Q10.45 按钮文案/切换读 handle.isOffline（运行期真值）');
    check(SRC.launcher.indexOf('this.fortress.setOffline(!this.fortress.isOffline)') >= 0,
        'Q10.46 点击 = setOffline(!当前真值)，不是取反一个按钮自己的字段');
    check(!/\bprivate\s+offline(State)?\s*[:=]/.test(SRC.launcher),
        'Q10.47 GameLauncher 里没有影子离线状态字段（真值只有模块那一份）');
    check(SRC.module.indexOf('get isOffline(): boolean') >= 0
        && SRC.module.indexOf('client === null ? false : client.isOffline()') >= 0,
        'Q10.48 Module 的 isOffline 转发 transport 真值（无第二份拷贝）');
}

function q10C04(): void {
    const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'tsconfig.view.json'), 'utf8'));
    const inc = cfg.include as string[];
    check(cfg.compilerOptions.noEmit === true,
        'Q10.49 typecheck:view 用 noEmit（不产出文件，不污染 .build-*，也不影响 [12]）');
    // 逐个真实文件验证 include 真的覆盖（不是"写了通配符就算"）
    const viewDir = path.join(ROOT, 'assets', 'scripts', 'Fortress', 'View');
    const viewFiles = (fs.readdirSync(viewDir) as string[])
        .filter((f) => f.endsWith('.ts'))
        .map((f) => 'assets/scripts/Fortress/View/' + f);
    const notCovered = viewFiles.filter((f) => !includeCovers(inc, f));
    check(viewFiles.length >= 3 && notCovered.length === 0,
        `Q10.50 include 覆盖全部 ${viewFiles.length} 个 View 文件：` + (notCovered.join(',') || 'all covered'));
    check(includeCovers(inc, 'assets/scripts/Fortress/FortressModule.ts'),
        'Q10.51 include 覆盖 FortressModule.ts（模块层不再是盲区）');
    check(includeCovers(inc, 'assets/scripts/Entry/GameLauncher.ts'),
        'Q10.52 include 覆盖 GameLauncher.ts（装配方 / 句柄调用侧）');
    // 探针自证：匹配器必须能说"不"（否则"覆盖了 3 个文件"可以是恒真的）
    check(!includeCovers(inc, 'assets/scripts/Battle/NotIncluded.ts')
        && includeCovers(inc, 'assets/scripts/Fortress/Simulation/FortressProjection.ts'),
        'Q10.49b include 匹配器能区分覆盖/未覆盖（不是恒真）');
    check(includeCovers(inc, 'tests/cc-unified-shim.d.ts'),
        'Q10.53 冻结类型桩 cc-unified-shim.d.ts 被 include（只读引用，不写入）');
}


// ─────────────────────────────────────────────────────────────────────────────
// 主流程
// ─────────────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
    await q1();
    await q2();
    await q2b();
    await q3();
    await q4();
    await q5();
    await q6();
    q7();
    await q8();
    q9();
    // 第二轮复核（M1 修复轮）
    q10D1();
    q10D2();
    q10D3();
    await q10D4();
    await q10D5();
    q10C02();
    q10C04();

    console.log('');
    console.log(`M1_QA_TESTS_OK ${assertions}`);
    console.log(`M1_QA_SECTIONS ${sectionCounts()}`);
    console.log(`M1_QA_OBSERVATIONS ${observations.length} (defects ${defects.length})`);
    if (defects.length > 0) {
        console.log('M1_QA_DEFECTS:');
        for (const d of defects) console.log('  ' + d);
    }
}

main().catch((e: unknown) => {
    console.error(e instanceof Error ? (e.stack ?? e.message) : String(e));
    process.exit(1);
});
