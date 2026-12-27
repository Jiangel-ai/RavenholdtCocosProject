/**
 * S1-E · 内容表与落位 JSON 的一致性单测（负责人接管实现）
 * 沿用工程惯例的 require 声明（本机无 @types/node）。
 */
declare function require(id: string): any;
declare const process: { argv: string[]; cwd(): string };
const fs = require('fs');
const path = require('path');

import { parseFortressContent } from '../assets/scripts/Fortress/State/FortressContent';

let assertions = 0;
function check(v: boolean, label: string): void {
    if (!v) throw Error('FAIL: ' + label);
    assertions++;
}

const ROOT = process.cwd();
const readJson = (p: string): any => JSON.parse(fs.readFileSync(p, 'utf8'));
const contentPath = path.join(ROOT, 'assets', 'resources', 'fortress', 'fortress_content.json');
const hotspotsPath = path.join(ROOT, 'assets', 'resources', 'fortress', 'hotspots.json');

const raw = readJson(contentPath);
const content = parseFortressContent(raw);
check(content !== null, 'fortress_content.json passes ContentValidator');

// S3.5 体力消耗块（用户 2026-11-08）：与 Python content_validator 规则 11 同口径。
// 负例必须真的被判非法——否则「校验写了但没接上」这类错永远测不出来。
const cloneRaw = (): any => JSON.parse(JSON.stringify(raw));
const costRaw = raw.stamina.cost;
check(costRaw.perBattle === 5 && costRaw.perBattleWithRelic === 3,
    'stamina.cost: 5 per battle, 3 with relic');
check(costRaw.chargeAtStart === true && costRaw.refundOnFailure === false,
    'stamina.cost: charged at start, no refund on failure');
const relicPricier = cloneRaw();
relicPricier.stamina.cost.perBattleWithRelic = 8;
check(parseFortressContent(relicPricier) === null,
    'stamina.cost.perBattleWithRelic > perBattle must be rejected (data written backwards)');
const costMissing = cloneRaw();
delete costMissing.stamina.cost;
check(parseFortressContent(costMissing) === null,
    'stamina.cost missing must be rejected (top-bar value is always visible)');

// S3.5 体力补充块（用户 2026-11-08 裁定：可用购买货币 / 物品补差额）。
// 结构必须两类渠道齐全；amount 允许 null（M4 才定价），但 0 / 负数是非法的
// ——0 点渠道等于「点了不补」，比没有渠道更糟。
const repRaw = raw.stamina.replenish;
check(repRaw.enabled === true, 'stamina.replenish: enabled');
check(repRaw.channels.filter((c: any) => c.kind === 'currency').length > 0
    && repRaw.channels.filter((c: any) => c.kind === 'item').length > 0,
    'stamina.replenish: both currency and item channels exist');
const repMissing = cloneRaw();
delete repMissing.stamina.replenish;
check(parseFortressContent(repMissing) === null,
    'stamina.replenish missing must be rejected');
const repOnlyCurrency = cloneRaw();
repOnlyCurrency.stamina.replenish.channels =
    repOnlyCurrency.stamina.replenish.channels.filter((c: any) => c.kind === 'currency');
check(parseFortressContent(repOnlyCurrency) === null,
    'stamina.replenish without an item channel must be rejected');
const repZeroAmount = cloneRaw();
repZeroAmount.stamina.replenish.channels[0].amount = 0;
check(parseFortressContent(repZeroAmount) === null,
    'stamina.replenish amount = 0 must be rejected (a zero-point refill is a lie)');
const repBadKind = cloneRaw();
repBadKind.stamina.replenish.channels[1].kind = 'token';
check(parseFortressContent(repBadKind) === null,
    'stamina.replenish unknown kind must be rejected');
const repDupKey = cloneRaw();
repDupKey.stamina.replenish.channels[1].key = repDupKey.stamina.replenish.channels[0].key;
check(parseFortressContent(repDupKey) === null,
    'stamina.replenish duplicate channel key must be rejected');

const hotspots = readJson(hotspotsPath);
const placedIds: string[] = [];
for (const region of hotspots.regions) {
    for (const b of region.buildings) placedIds.push(b.id);
}
const contentIds: string[] = content!.buildings.map((b) => b.id);

check(placedIds.length === 16, 'hotspots declares 16 buildings');
check(contentIds.length === 16, 'content declares 16 buildings');
check(new Set(placedIds).size === 16, 'placed ids are unique');
check(new Set(contentIds).size === 16, 'content ids are unique');
for (const id of placedIds) {
    check(contentIds.indexOf(id) >= 0, 'content contains ' + id);
}
for (const id of contentIds) {
    check(placedIds.indexOf(id) >= 0, 'hotspots contains ' + id);
}

// 图标索引 0..15 唯一，且与 artworkAtlas.count 对齐
const iconIndexes: number[] = [];
for (const region of hotspots.regions) {
    for (const b of region.buildings) iconIndexes.push(b.iconIndex);
}
check(new Set(iconIndexes).size === 16, 'iconIndex unique');
for (let i = 0; i < 16; i++) {
    check(iconIndexes.indexOf(i) >= 0, 'iconIndex covers ' + i);
}
check(hotspots.artworkAtlas.count === 16, 'artworkAtlas.count matches buildings');

// 内容表骨架自洽：maxLevel === levels.length，Lv1 省略 cost/duration，Lv>=2 必填
for (const b of content!.buildings) {
    check(b.maxLevel === b.levels.length, `${b.id} levels reach maxLevel`);
    for (const lv of b.levels) {
        if (lv.level >= 2) {
            check(lv.cost !== undefined && lv.buildDurationSec !== undefined,
                `${b.id} Lv${lv.level} has cost and duration`);
        }
    }
}
check(raw.accelerate === undefined, 'M0 omits accelerate section (M3+)');
check(raw.version > 0 && Number.isSafeInteger(raw.version), 'content version is positive integer');

console.log('FORTRESS_CONTENT_TESTS_OK ' + assertions);

// ── S2-D ② 默认快照 TS↔Python 双实现对拍（S2-A core / S2-C server） ─────────
// server 版 CLI（S2-C 交付）：python server/src/fortress/default_snapshot.py [content_path] [now_ms]
// 两语言注入同一固定 now_ms，lastSettledAt 也进逐字段 diff=0；storageCap/capOfflineH/
// resources/buildings/queueSlots 全部由 content 表现算，任何一版私改口径即红。
// core 版（assets/scripts/Fortress/State/FortressDefaultSnapshot.ts）未交付时输出
// PENDING-S2-A 并跳过对拍（断言已就绪，不许为凑绿删除）。
const NOW_MS = 1731000000000;
const tsSnapPath = path.join(ROOT, 'assets', 'scripts', 'Fortress', 'State', 'FortressDefaultSnapshot.ts');
const pySnapPath = path.join(ROOT, 'server', 'src', 'fortress', 'default_snapshot.py');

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

let parityPending = 0;
if (!fs.existsSync(tsSnapPath) || !fs.existsSync(pySnapPath)) {
    parityPending++;
    if (!fs.existsSync(tsSnapPath)) {
        console.log('PENDING-S2-A: FortressDefaultSnapshot.ts 未交付，'
            + 'TS↔Python 默认快照对拍断言已就绪待跑通（不许删断言凑绿）');
    }
    if (!fs.existsSync(pySnapPath)) {
        console.log('PENDING-S2-C: default_snapshot.py 未交付，'
            + 'TS↔Python 默认快照对拍断言已就绪待跑通（不许删断言凑绿）');
    }
} else {
    // 先探 TS 签名，决定两侧时间源：core 版注入 now（若附加参数）→ 双侧同值全字段 diff；
    // core 版内置 Date.now()（§2.2 裁定，契约单参）→ 双侧都走真实时钟，
    // lastSettledAt 退出逐字段 diff、另做 60s 新鲜度断言。
    const snapMod = require('../assets/scripts/Fortress/State/FortressDefaultSnapshot');
    const tsCreate = snapMod.createDefaultOfflineSnapshot;
    check(typeof tsCreate === 'function', 'TS createDefaultOfflineSnapshot is exported');
    const nowInjectable = tsCreate.length >= 2;

    const childProcess = require('child_process');
    const pyArgs = nowInjectable
        ? [pySnapPath, '--content', contentPath, '--now', String(NOW_MS)]
        : [pySnapPath, '--content', contentPath];
    const pyRun = childProcess.spawnSync('python', pyArgs, { encoding: 'utf8' });
    check(pyRun.status === 0 && pyRun.stdout.trim().length > 0,
        'python default_snapshot.py exits 0 with JSON stdout; stderr=' + pyRun.stderr);
    const pySnap = JSON.parse(pyRun.stdout);

    // core 版以 require 动态加载（避免编译期依赖尚未存在的模块；State/**/*.ts
    // 已在 tsconfig.fortress.json include 内，交付即随 build 编译进 .build-fortress）
    const tsSnap = nowInjectable ? tsCreate(content!, NOW_MS) : tsCreate(content!);

    const diffs: string[] = [];
    deepDiff(tsSnap, pySnap, 'snapshot', diffs);
    if (!nowInjectable) {
        // 双侧真实时钟：lastSettledAt 退出逐字段 diff，另做新鲜度断言
        const filtered = diffs.filter((d) => d.indexOf('lastSettledAt') < 0);
        check(Math.abs(Number(tsSnap.fortress.lastSettledAt) - Number(pySnap.fortress.lastSettledAt)) < 60000,
            'lastSettledAt freshness within 60s when now not injectable');
        check(filtered.length === 0,
            'TS↔Python default snapshot diff=0 (excluding lastSettledAt):\n  ' + filtered.join('\n  '));
        console.log('SNAPSHOT_PARITY_OK diff=0 excluding lastSettledAt (freshness checked, clock=wall)');
    } else {
        check(diffs.length === 0,
            'TS↔Python default snapshot diff=0 (all fields, fixed now):\n  ' + diffs.join('\n  '));
        console.log('SNAPSHOT_PARITY_OK diff=0 all fields, fixed now=' + NOW_MS);
    }
}

console.log('FORTRESS_CONTENT_TESTS_PENDING ' + parityPending);
