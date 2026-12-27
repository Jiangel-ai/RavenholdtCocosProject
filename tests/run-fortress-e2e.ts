/**
 * tests/run-fortress-e2e.ts · **跨语言真往返**（M2 前置 1 / 2D 的判据）
 *
 * 为什么需要这一份（M2_开工计划 §2 前置 1 原文）：
 *   M1 结束时 TS 与 Python 是「两条通路、同一套语义」——**没有任何断言跨语言跑过一次真实往返**。
 *   于是 2D「把 transport 换成 HTTP」可以只换个类名、全部断言继续绿，而真机一联调就崩：
 *   包络形状对不上、回执把 `ok`/`snapshot` 裁掉、collect 没有端点（04 §2.4a）、
 *   4xx 被当成网络错误无限重放……这些都是"换真后才出现"的一类 bug。
 *
 * 本文件做四件事（缺一件就不算验过通路）：
 *   1. **拉起真服务端**：`python server/src/fortress/dev_server.py --port 0`，按它自己打印的
 *      `listening port=<n>` 连上去（不猜端口、不占用 8765，避免"偶尔失败"）。
 *   2. **走真 socket**：`NodeHttpChannel` 用 node 的 `http` 模块实现产品侧同一个 `HttpChannel` 接口，
 *      被驱动的 transport / client 全是产品代码原样（零打桩）。
 *   3. **覆盖四类回执**：正常写 / 重放（replayed=true 且不重复生效）/ 2023（同键不同体，不可重试）/
 *      离线→重连重放（同一 requestId 只生效一次），外加 collect 的**扇出**（1 次 claim + 1 次 production）。
 *   4. **守住 2D 的边界**：`FortressClient` 不许出现 HTTP 字样（Client 以上零改动）；
 *      成功回执 payload 必须带 `ok`/`snapshot`（QA R3-02 的回归：被裁掉时客户端会把每条成功命令判失败）。
 *
 * 时钟纪律：产品代码零 `Date.now()`（门禁 grep 守着），本文件**必须**读真实时钟——
 * 它要和一个真进程（dev_server 用 `time.time()`）对齐，注入固定时钟就变成自欺。
 * 这里只把 `Date.now()` 用在「造 fixture 的时间戳」与「client 的 now()」两处。
 *
 * 运行：npm run test:fortress-e2e（= tsc -p tests/tsconfig.e2e.json + node 产物）
 * 成功标志：最后一行 `FORTRESS_E2E_OK <断言数>`；门禁 [15] 同时校验退出码、标志与断言数下限。
 */

declare function require(id: string): any;
declare const __dirname: string;
/** node 全局（本文件跑在 node 里；不加 `@types/node` 依赖，只声明用到的这一处）。 */
declare const Buffer: { byteLength(s: string, encoding?: string): number };
declare const process: {
    exit(code: number): void;
    stdout: { write(s: string): void };
    stderr: { write(s: string): void };
    pid: number;
};

const pathMod = require('path');
const fsMod = require('fs');
const httpMod = require('http');
const childProcess = require('child_process');

import { createFortressHttpTransport } from '../assets/scripts/Fortress/State/Transport/FortressHttpTransport';
import type {
    FortressHttpTransport,
    HttpChannel,
    HttpExchange,
} from '../assets/scripts/Fortress/State/Transport/FortressHttpTransport';
import { createFortressClient } from '../assets/scripts/Fortress/State/FortressClient';
import { parseFortressContent } from '../assets/scripts/Fortress/State/FortressContent';
import { BUILD_QUEUE_STATUS, FORTRESS_ERROR_CODES, TASK_TYPE } from '../assets/scripts/Fortress/FortressContracts';
import type {
    FortressClient,
    FortressContent,
    FortressSnapshot,
    HotspotsDocument,
    SettlementEvent,
} from '../assets/scripts/Fortress/FortressContracts';

/** 编译产物在 `<repo>/tests/.build-e2e/tests/`，故仓库根上溯三级。 */
const REPO_ROOT = pathMod.resolve(__dirname, '..', '..', '..');
const CONTENT_PATH = pathMod.join(REPO_ROOT, 'assets', 'resources', 'fortress', 'fortress_content.json');
const HOTSPOTS_PATH = pathMod.join(REPO_ROOT, 'assets', 'resources', 'fortress', 'hotspots.json');
const SERVER_SCRIPT = pathMod.join(REPO_ROOT, 'server', 'src', 'fortress', 'dev_server.py');
const FIXTURE_PATH = pathMod.join(__dirname, 'e2e-fixture.json');

const STARTUP_TIMEOUT_MS = 15000;
const SETTLE_TIMEOUT_MS = 8000;

// ─────────────────────────────────────────────────────────────────────────────
// 断言（与 run-fortress-view.ts 同风格：失败继续跑，最后统一报数）
// ─────────────────────────────────────────────────────────────────────────────

let assertions = 0;
let failures = 0;

function check(name: string, cond: boolean): void {
    assertions += 1;
    if (!cond) {
        failures += 1;
        console.error('[FAIL] ' + name);
    }
}

function checkEq(name: string, actual: unknown, expected: unknown): void {
    assertions += 1;
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if (!ok) {
        failures += 1;
        console.error('[FAIL] ' + name + ' actual=' + JSON.stringify(actual) + ' expected=' + JSON.stringify(expected));
    }
}

function delay(ms: number): Promise<void> {
    return new Promise<void>((resolve) => { setTimeout(resolve, ms); });
}

// ─────────────────────────────────────────────────────────────────────────────
// Node 侧 HttpChannel（与产品侧 FortressXhrChannel 同一个接口）
// ─────────────────────────────────────────────────────────────────────────────

const nodeHttpChannel: HttpChannel = {
    send(method: 'GET' | 'POST', url: string, body: string | null): Promise<HttpExchange> {
        return new Promise<HttpExchange>((resolve, reject) => {
            const u = new URL(url);
            const headers: Record<string, string> = {};
            if (body !== null) {
                headers['Content-Type'] = 'application/json; charset=utf-8';
                // **必须显式给 Content-Length**：不给时 node 用 chunked 分块传输，
                // 而 python 的 BaseHTTPRequestHandler 不认 chunked（Content-Length 缺省按 0 读），
                // 于是服务端拿到空体 → 400 "请求体必须是 JSON 对象"。
                // 这类"两个合法实现之间不兼容"的坑正是真往返才能抓到的（mock 永远碰不到）。
                headers['Content-Length'] = String(Buffer.byteLength(body, 'utf8'));
            }
            const req = httpMod.request({
                hostname: u.hostname,
                port: u.port,
                path: u.pathname,
                method,
                headers,
            }, (res: any) => {
                let text = '';
                res.setEncoding('utf8');
                res.on('data', (chunk: string) => { text += chunk; });
                res.on('end', () => { resolve({ status: res.statusCode, body: text }); });
            });
            req.on('error', (err: unknown) => { reject(err); });
            if (body !== null) req.write(body);
            req.end();
        });
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// 起真服务端
// ─────────────────────────────────────────────────────────────────────────────

interface RunningServer {
    baseUrl: string;
    child: any;
    log(): string;
}

function startServer(fixturePath: string): Promise<RunningServer> {
    return new Promise<RunningServer>((resolve, reject) => {
        const child = childProcess.spawn(
            'python',
            [SERVER_SCRIPT, '--port', '0', '--fixture', fixturePath],
            { cwd: REPO_ROOT },
        );
        let log = '';
        let settled = false;
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            reject(new Error('dev_server 启动超时（15s）\n' + log));
        }, STARTUP_TIMEOUT_MS);
        const onChunk = (chunk: unknown): void => {
            log += String(chunk);
            const m = /listening port=(\d+)/.exec(log);
            if (m !== null && !settled) {
                settled = true;
                clearTimeout(timer);
                resolve({ baseUrl: 'http://127.0.0.1:' + m[1], child, log: () => log });
            }
        };
        child.stdout.on('data', onChunk);
        child.stderr.on('data', onChunk);
        child.on('exit', (code: number) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(new Error('dev_server 退出 code=' + code + '\n' + log));
        });
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// 事件等待（客户端唯一的回执出口）
// ─────────────────────────────────────────────────────────────────────────────

function nextEvent(client: FortressClient): Promise<SettlementEvent> {
    return new Promise<SettlementEvent>((resolve, reject) => {
        const timer = setTimeout(() => {
            off();
            reject(new Error('等待结算事件超时（8s）'));
        }, SETTLE_TIMEOUT_MS);
        const off = client.onSettled((e) => {
            clearTimeout(timer);
            off();
            resolve(e);
        });
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// 主流程
// ─────────────────────────────────────────────────────────────────────────────

function readJson(p: string): any {
    return JSON.parse(fsMod.readFileSync(p, 'utf8'));
}

function levelOf(snap: FortressSnapshot, buildingId: string): number | null {
    const inst = snap.buildings.find((b) => b.buildingId === buildingId);
    return inst === undefined ? null : inst.level;
}

async function main(): Promise<void> {
    const parsedContent = parseFortressContent(readJson(CONTENT_PATH));
    if (parsedContent === null) throw new Error('内容表解析失败：' + CONTENT_PATH);
    const content: FortressContent = parsedContent;
    const hotspots = readJson(HOTSPOTS_PATH) as HotspotsDocument;
    const nowBase = Date.now();

    // fixture：只做「让服务端有货可花 + 手里有一条已完工待收取」两件事。
    // 时间戳必须是**真实墙钟**（服务端用 time.time()），故这里读 Date.now()。
    fsMod.writeFileSync(FIXTURE_PATH, JSON.stringify({
        snapshot: {
            resources: { wood: 5000, stone: 5000, material: 2000, soul: 1000, gold: 10000 },
            buildQueue: [{
                queueId: 1,
                taskType: 0,
                queueSlot: 1,
                buildingId: 'HL01',
                targetLevel: 2,
                startedAt: nowBase - 60000,
                completeAt: nowBase - 1000,
                status: BUILD_QUEUE_STATUS.COMPLETE_PENDING_CLAIM,
                cancelRefundRate: 1.0,
            }],
        },
    }, null, 2), 'utf8');

    const server = await startServer(FIXTURE_PATH);
    console.log('[e2e] dev_server up at ' + server.baseUrl);

    try {
        // ── A. 拉快照：证明真 socket 通了、包络形状对得上 ────────────────────
        const transport: FortressHttpTransport = createFortressHttpTransport({
            baseUrl: server.baseUrl,
            channel: nodeHttpChannel,
            snapshot: {
                fortress: { level: 1, version: 0, lastSettledAt: nowBase },
                resources: {},
                storageCap: {},
                buildings: [],
                buildQueue: [],
                queueSlots: { base: 2, paidExt: 0, monthlyCard: 0, total: 2 },
                tech: { done: [], researching: [] },
                capOfflineH: 6,
            } as unknown as FortressSnapshot,
        });
        const boot = await transport.fetchSnapshot('e2e-boot');
        check('A1 快照回执 code=0', boot.code === FORTRESS_ERROR_CODES.OK);
        checkEq('A2 一次请求真的发了出去', transport.requestCount(), 1);
        check('A3 引导快照被服务端真值替换（不是客户端手里那份空壳）',
            boot.snapshot.buildings.length > 0);
        checkEq('A4 未解锁的 RE02 不在实例里（默认档 level=9）',
            boot.snapshot.buildings.filter((b) => b.buildingId === 'RE02').length, 0);
        checkEq('A5 fixture 的待收取项在', boot.snapshot.buildQueue.length, 1);
        checkEq('A6 该队列项 status=待收取',
            boot.snapshot.buildQueue[0].status, BUILD_QUEUE_STATUS.COMPLETE_PENDING_CLAIM);

        // ── B. Client 以上零改动：把 transport 注入 client，走产品代码 ─────────
        const client = createFortressClient({
            hotspots,
            content,
            snapshot: boot.snapshot,
            now: () => Date.now(),
            transport,
        });

        // ── C. collect 扇出（04 §2.4a：collect 没有端点，要拆成 1 claim + 1 production）──
        const collectBefore = transport.requestCount();
        const collectEvent = nextEvent(client);
        client.collect();
        const ce = await collectEvent;
        check('C1 collect 回执成功', ce.ok === true);
        checkEq('C2 collect 回执 code=0', ce.code, FORTRESS_ERROR_CODES.OK);
        check('C3 collect payload 是 CollectSuccess', ce.result !== null && ce.result.ok === true);
        const collectResult = ce.result as { claimed?: ReadonlyArray<{ queueId: number; fromLevel: number; toLevel: number }>; settleDelta?: Record<string, number> } | null;
        checkEq('C4 扇出收了 1 项（不是 0，也不是 2）', collectResult?.claimed?.length, 1);
        checkEq('C5 收取项 fromLevel', collectResult?.claimed?.[0]?.fromLevel, 1);
        checkEq('C6 收取项 toLevel', collectResult?.claimed?.[0]?.toLevel, 2);
        check('C7 产出结算键集合覆盖木材（结算真的跑过）',
            collectResult !== null && collectResult.settleDelta !== undefined
            && Object.prototype.hasOwnProperty.call(collectResult.settleDelta, 'wood'));
        checkEq('C8 黑鸦大厅已生效 Lv2', levelOf(client.getSnapshot(), 'HL01'), 2);
        checkEq('C9 要塞等级随大厅写入', client.getSnapshot().fortress.level, 2);
        checkEq('C10 队列项置为已收取',
            client.getSnapshot().buildQueue.filter((q) => q.queueId === 1)[0].status,
            BUILD_QUEUE_STATUS.CLAIMED_EFFECTIVE);
        checkEq('C11 扇出确实是 2 次请求（claim + production）',
            transport.requestCount() - collectBefore, 2);

        // ── D. 正常写：升级 PR01（同步走 client → transport → dev_server → authority.py）──
        const pr01Cost = content.buildings.filter((b) => b.id === 'PR01')[0].levels[1].cost ?? {};
        const woodBefore = client.getSnapshot().resources.wood;
        const upgradeEvent = nextEvent(client);
        const predicted = client.upgrade('PR01');
        check('D1 本地预测成功', predicted.ok === true);
        const ue = await upgradeEvent;
        check('D2 服务端回执成功', ue.ok === true);
        check('D3 回执 requestId 非空（真命令，不是预测失败）', ue.requestId.length > 0);
        const upPayload = ue.result as { ok: true; snapshot?: unknown } | null;
        checkEq('D4 payload.ok === true（F3 形状：客户端靠它判成功）', upPayload?.ok, true);
        check('D5 payload 带 snapshot（QA R3-02 回归：裁掉它客户端就少一条路）',
            upPayload !== null && upPayload.snapshot !== undefined && upPayload.snapshot !== null);
        checkEq('D6 木材按内容表扣减',
            woodBefore - client.getSnapshot().resources.wood, pr01Cost.wood);
        checkEq('D7 队列里出现 PR01 的升级项',
            client.getSnapshot().buildQueue.filter(
                (q) => q.buildingId === 'PR01' && q.status === BUILD_QUEUE_STATUS.IN_PROGRESS,
            ).length, 1);

        // 服务端真值 vs 客户端采纳值（逐字段比 version 与关键字段，不做整树 diff：
        // 两边时钟各自推进，advanceQueue 的展示态可能不同，那是设计内的）
        const afterUpgrade = await transport.fetchSnapshot('e2e-after-upgrade');
        checkEq('D8 客户端 version == 服务端 version',
            client.getSnapshot().fortress.version, afterUpgrade.snapshot.fortress.version);
        checkEq('D9 客户端 PR01 等级 == 服务端', levelOf(client.getSnapshot(), 'PR01'),
            levelOf(afterUpgrade.snapshot, 'PR01'));
        checkEq('D10 客户端木材 == 服务端', client.getSnapshot().resources.wood,
            afterUpgrade.snapshot.resources.wood);

        // ── D11~D14. 取消（分层返还）：把 PR01 的槽位腾出来，顺便验一条"第二种写命令"──
        // 队列只有 2 个槽（content.queueSlots.base），E/G 还要各占一个，
        // 所以这里必须真取消（而不是把 total 改大——那会把"槽位竞争"这条规则从测试里抹掉）。
        const pr01QueueId = client.getSnapshot().buildQueue.filter((q) => q.buildingId === 'PR01')[0].queueId;
        const woodBeforeCancel = client.getSnapshot().resources.wood;
        const cancelAck = await transport.dispatch({ kind: 'cancel', queueId: pr01QueueId }, 'e2e-cancel-1');
        check('D11 取消回执成功', cancelAck.payload !== null && cancelAck.payload.ok === true);
        const refund = (cancelAck.payload as { refund?: Record<string, number> } | null)?.refund ?? {};
        checkEq('D12 5 分钟窗口内取消 → 全额返还木材', refund.wood, pr01Cost.wood);
        checkEq('D13 返还真的入账（不是只回了个数字）',
            cancelAck.snapshot.resources.wood, woodBeforeCancel + (refund.wood ?? 0));
        checkEq('D14 取消项状态=CANCELLED',
            cancelAck.snapshot.buildQueue.filter((q) => q.queueId === pr01QueueId)[0].status,
            BUILD_QUEUE_STATUS.CANCELLED);

        // ── E. 重放：同一 requestId + 同一命令体 → 返回首次结果、不重复生效 ──────
        const pr02Cost = content.buildings.filter((b) => b.id === 'PR02')[0].levels[1].cost ?? {};
        const firstAck = await transport.dispatch({ kind: 'upgrade', buildingId: 'PR02' }, 'e2e-replay-1');
        check('E1 首次执行成功', firstAck.payload !== null && firstAck.payload.ok === true);
        const versionAfterFirst = firstAck.snapshot.fortress.version;
        const woodAfterFirst = firstAck.snapshot.resources.wood;
        const replayAck = await transport.dispatch({ kind: 'upgrade', buildingId: 'PR02' }, 'e2e-replay-1');
        checkEq('E2 命中幂等表（replayed=true）', replayAck.replayed, true);
        checkEq('E3 重放不重复扣资源', replayAck.snapshot.resources.wood, woodAfterFirst);
        checkEq('E4 重放不推进 version', replayAck.snapshot.fortress.version, versionAfterFirst);
        checkEq('E5 重放不多造队列项',
            replayAck.snapshot.buildQueue.filter((q) => q.buildingId === 'PR02').length, 1);
        checkEq('E6 首次执行确实按内容表扣了木材（相对取消返还后的余额）',
            woodAfterFirst, cancelAck.snapshot.resources.wood - pr02Cost.wood);

        // ── F. 2023：同一 requestId 换命令体 → 明确拒绝，绝不静默复用首次结果 ────
        const conflictAck = await transport.dispatch({ kind: 'upgrade', buildingId: 'PR03' }, 'e2e-replay-1');
        checkEq('F1 同键不同体 → 2023', conflictAck.code, FORTRESS_ERROR_CODES.IDEMPOTENCY_KEY_REUSED);
        checkEq('F2 2023 不可重试（重试只会再撞同一个键）', conflictAck.retryable, false);
        check('F3 2023 的 payload 是失败形状（客户端据此弹提示，不是"无原因失败"）',
            conflictAck.payload !== null && conflictAck.payload.ok === false);
        checkEq('F4 2023 不改状态（version 不动）',
            conflictAck.snapshot.fortress.version, versionAfterFirst);
        checkEq('F5 2023 不产生 PR03 队列项',
            conflictAck.snapshot.buildQueue.filter((q) => q.buildingId === 'PR03').length, 0);

        // ── G. 离线 → 重连：命令没送达（retryable），恢复后同一键只生效一次 ──────
        const beforeOffline = transport.requestCount();
        transport.setOffline(true);
        const offlineAck = await transport.dispatch({ kind: 'upgrade', buildingId: 'PR03' }, 'e2e-offline-1');
        checkEq('G1 离线回执 retryable=true', offlineAck.retryable, true);
        checkEq('G2 离线时 payload=null（不是业务失败）', offlineAck.payload, null);
        checkEq('G3 离线真的没发请求', transport.requestCount(), beforeOffline);
        transport.setOffline(false);
        const reconnectAck = await transport.dispatch({ kind: 'upgrade', buildingId: 'PR03' }, 'e2e-offline-1');
        check('G4 重连后同键重放成功', reconnectAck.payload !== null && reconnectAck.payload.ok === true);
        checkEq('G5 这条是首次执行（不是幂等命中）', reconnectAck.replayed, false);
        checkEq('G6 只产生一个 PR03 队列项',
            reconnectAck.snapshot.buildQueue.filter((q) => q.buildingId === 'PR03').length, 1);
        const againAck = await transport.dispatch({ kind: 'upgrade', buildingId: 'PR03' }, 'e2e-offline-1');
        checkEq('G7 再放一次命中幂等表（重连重放不会双生效）', againAck.replayed, true);

        // ── J. 研发的真往返（M2-2B）：端点在三处都接上、研位独立于建造槽 ─────────
        // 为什么这条必须走真 HTTP：2B 改了四处「写命令 → 端点」的映射（Client / MockServer /
        // HttpTransport / dev_server）。任一处漏接，本地 mock 全绿而真机 404——G 段之前
        // 正是这个盲区（MockServer 曾漏掉 research 分支，所有本地断言照绿）。
        const cl01 = content.tech.nodes.filter((n) => n.id === 'cl_01')[0];
        const soulBeforeResearch = client.getSnapshot().resources.soul;
        const researchAck = await transport.dispatch({ kind: 'research', techId: 'cl_01' }, 'e2e-research-1');
        check('J1 研发回执成功（端点真的接上了）', researchAck.payload !== null && researchAck.payload.ok === true);
        checkEq('J2 服务端按内容表扣灵魂结晶',
            soulBeforeResearch - researchAck.snapshot.resources.soul, cl01.cost.soul);
        const researchItem = researchAck.snapshot.buildQueue.filter((q) => q.taskType === TASK_TYPE.RESEARCH)[0];
        check('J3 队列里出现 task_type=1 的研发项（与升级共表）', researchItem !== undefined);
        checkEq('J4 研发项不针对建筑（buildingId=null）', researchItem.buildingId, null);
        checkEq('J5 研发项带 techId', researchItem.techId, 'cl_01');
        checkEq('J6 tech.researching 是队列的投影（恰好一条）',
            researchAck.snapshot.tech.researching.length, 1);
        const researchReplay = await transport.dispatch({ kind: 'research', techId: 'cl_01' }, 'e2e-research-1');
        checkEq('J7 研发的同一 requestId 重放命中幂等', researchReplay.replayed, true);
        checkEq('J8 重放不重复扣灵魂结晶',
            researchReplay.snapshot.resources.soul, researchAck.snapshot.resources.soul);

        // 研位 1/1 已满 → 2013（**不是** 2004：研位由图书馆等级独立裁决，建造槽满不满无关）
        const researchBusy = await transport.dispatch({ kind: 'research', techId: 'cl_02' }, 'e2e-research-2');
        checkEq('J9 研位满 → 2013（不是建造队列 2004）',
            researchBusy.code, FORTRESS_ERROR_CODES.TECH_ALREADY_RESEARCHING);
        check('J10 2013 的 payload 是失败形状（面板据此弹提示）',
            researchBusy.payload !== null && researchBusy.payload.ok === false);
        checkEq('J11 2013 不产生第二个研发项',
            researchBusy.snapshot.buildQueue.filter((q) => q.taskType === TASK_TYPE.RESEARCH).length, 1);

        // 校验顺序：前置未研（2011）先于研位判定（2013）——两码同时成立时必须报前者，
        // 否则玩家会去等研位、等到空位再撞一次前置。
        const researchPrereq = await transport.dispatch({ kind: 'research', techId: 'cl_03' }, 'e2e-research-3');
        checkEq('J12 前置未研 → 2011（前置判定先于研位判定）',
            researchPrereq.code, FORTRESS_ERROR_CODES.TECH_PREREQ_NOT_MET);

        // ── H. 传输失败 vs 业务拒绝：连不上的端口必须是 retryable ───────────────
        const deadTransport = createFortressHttpTransport({
            baseUrl: 'http://127.0.0.1:1',
            channel: nodeHttpChannel,
            snapshot: boot.snapshot,
        });
        const deadAck = await deadTransport.fetchSnapshot('e2e-dead');
        checkEq('H1 连不上 → retryable=true（命令留队重放，不算业务失败）', deadAck.retryable, true);
        checkEq('H2 连不上时 payload=null', deadAck.payload, null);

        // ── I. 边界：Client 以上零改动 + 端点单一来源 ─────────────────────────
        const clientSrc = fsMod.readFileSync(
            pathMod.join(REPO_ROOT, 'assets', 'scripts', 'Fortress', 'State', 'FortressClient.ts'), 'utf8');
        check('I1 FortressClient 不认识 HTTP（换真后 Client 以上零改动）',
            clientSrc.indexOf('HttpTransport') < 0 && clientSrc.indexOf('XMLHttpRequest') < 0);
        const transportSrc = fsMod.readFileSync(
            pathMod.join(REPO_ROOT, 'assets', 'scripts', 'Fortress', 'State', 'Transport', 'FortressHttpTransport.ts'),
            'utf8');
        check('I2 端点来自单一来源（写命令与快照都引 FORTRESS_ENDPOINTS，不另抄路径）',
            transportSrc.indexOf('upgrade: FORTRESS_ENDPOINTS.UPGRADE') >= 0
            && transportSrc.indexOf('claimProduction: FORTRESS_ENDPOINTS.PRODUCTION_CLAIM') >= 0
            && transportSrc.indexOf('splitSpec(FORTRESS_ENDPOINTS.SNAPSHOT)') >= 0);
        check('I3 collect 扇出有锚点（04 §2.4a：无端点）',
            transportSrc.indexOf('collectFanOut') >= 0 && transportSrc.indexOf('SUB_KEY_PRODUCTION') >= 0);
        check('I4 非法 JSON 不静默当成功（解析失败要明确拒绝）',
            transportSrc.indexOf('parseEnvelope') >= 0);
    } finally {
        try { server.child.kill('SIGKILL'); } catch (_e) { /* 已退出 */ }
        await delay(50);
    }

    console.log('FORTRESS_E2E_ASSERTIONS ' + assertions + ' failures=' + failures);
    if (failures > 0) {
        console.error('FORTRESS_E2E_FAILED');
        process.exit(1);
    }
    console.log('FORTRESS_E2E_OK ' + assertions);
    process.exit(0);
}

main().catch((err: unknown) => {
    console.error('[e2e] 未捕获异常：' + (err instanceof Error ? err.stack ?? err.message : String(err)));
    process.exit(1);
});
