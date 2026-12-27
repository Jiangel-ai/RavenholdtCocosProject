/**
 * S1-E · 要塞纯逻辑单测链（负责人接管实现）
 *
 * 沿用工程既有 `function check(v, label)` 风格；沿用工程惯例的 require 声明
 * （本机无 @types/node，`import fs` 会 TS2307，裸 require 会 TS2580）。
 *
 * golden 单向对齐：服务端（Python）是唯一权威生成 golden，这里只断言
 * 「client 输出 == golden」；不匹配 = 客户端错，绝不去改 golden 让两边一致（04 §5）。
 */
declare function require(id: string): any;
declare const process: { argv: string[]; cwd(): string; exit(code: number): void };
const fs = require('fs');
const path = require('path');

import {
    computeSettle,
    settleProduction,
    isQueueComplete,
} from '../assets/scripts/Fortress/Simulation/FortressSimulation';
import {
    researchTech,
    upgradeBuilding,
    cancelUpgrade,
    claimUpgrade,
    advanceQueue,
} from '../assets/scripts/Fortress/State/FortressAuthority';
import {
    resolveRegionL1,
    createFortressProjection,
} from '../assets/scripts/Fortress/Simulation/FortressProjection';
import { parseFortressSnapshot } from '../assets/scripts/Fortress/State/FortressState';
import { parseFortressContent as parseContent } from '../assets/scripts/Fortress/State/FortressContent';
import { shortfallOf, availableReplenishChannels } from '../assets/scripts/Fortress/Simulation/FortressStamina';
import { createFortressClient } from '../assets/scripts/Fortress/State/FortressClient';
import { createFortressMockServer } from '../assets/scripts/Fortress/State/Transport/FortressMockServer';
import { commandFingerprint } from '../assets/scripts/Fortress/State/Transport/FortressTransport';
import {
    BUILD_QUEUE_STATUS,
    TASK_TYPE,
    FORTRESS_ERROR_CODES,
    REGION_L1_RESOLVE_CHAIN,
    REGION_ROW_SORT_ORDER,
    SILENT_ERROR_CODES,
    isSilentErrorCode,
} from '../assets/scripts/Fortress/FortressContracts';
import type {
    BuildQueueItemDTO,
    CommandAck,
    FortressCommand,
    FortressTransport,
    RegionL1Input,
    RegionRow,
    FortressSnapshot,
    SettlementEvent,
} from '../assets/scripts/Fortress/FortressContracts';

let assertions = 0;
function check(v: boolean, label: string): void {
    if (!v) throw Error('FAIL: ' + label);
    assertions++;
}

const ROOT = process.cwd();
const goldenPath = path.join(ROOT, 'server', 'fixtures', 'golden_v1.json');
if (!fs.existsSync(goldenPath)) throw Error('GOLDEN_MISSING: ' + goldenPath);
const golden = JSON.parse(fs.readFileSync(goldenPath, 'utf8'));

// ── 1. golden 单向对齐：7 条覆盖清单逐条点名，不许只报「共 N 条通过」 ──
check(golden.version === 1, 'golden version');
const EXPECTED_IDS = [
    'overflow', 'cap', 'rounding', 'remain_zero',
    'remain_negative', 'cross_day', 'concurrent_claim',
];
const actualIds: string[] = golden.cases.map((c: any) => c.id);
for (const id of EXPECTED_IDS) {
    check(actualIds.indexOf(id) >= 0, 'golden case present: ' + id);
}
check(golden.cases.length === EXPECTED_IDS.length, 'golden exactly 7 cases');

for (const c of golden.cases) {
    const got = computeSettle(c.input);
    const exp = c.expect;
    for (const r of Object.keys(exp.delta)) {
        check(got.delta[r] === exp.delta[r], `golden ${c.id} delta.${r}`);
    }
    check(Object.keys(got.delta).length === Object.keys(exp.delta).length,
        `golden ${c.id} delta keys`);
    for (const r of Object.keys(exp.capped)) {
        check(got.capped[r] === exp.capped[r], `golden ${c.id} capped.${r}`);
    }
    check(got.nextLastSettledAt === exp.nextLastSettledAt,
        `golden ${c.id} nextLastSettledAt`);
}

// ── 2. 钳制顺序：时间钳制在先、容量钳制在后 ──
// 若顺序写反（先容量后时间），长离线会被砍两次；这组输入能区分两者。
const clampOrder = computeSettle({
    lastSettledAt: 0,
    serverNow: 3600000,
    capOfflineMs: 1800000,       // 时间先钳到 0.5h
    produces: { wood: 360 },     // 0.5h → 180
    cap: { wood: 100 },          // 容量再钳到 100
    percentBp: {},
});
check(clampOrder.delta.wood === 100, 'clamp order delta = min(raw, cap)');
check(clampOrder.capped.wood === 80, 'clamp order capped = raw - delta');
check(clampOrder.nextLastSettledAt === 3600000, 'clamp order cursor advances');

// 乘区叠加：produces × (10000 + percentBp) / 10000
const bonus = computeSettle({
    lastSettledAt: 0, serverNow: 3600000, capOfflineMs: 3600000,
    produces: { wood: 100 }, cap: { wood: 100000 }, percentBp: { wood: 800 },
});
check(bonus.delta.wood === 108, 'productionBonus +8% = 108/hour');

// ── 3. 队列完成判定：只认 status=0 且 completeAt<=now ──
const queueItem = (over: Partial<BuildQueueItemDTO>): BuildQueueItemDTO => ({
    queueId: 1, taskType: 0, queueSlot: 1, buildingId: 'HL01', targetLevel: 2,
    startedAt: 0, completeAt: 1000, status: BUILD_QUEUE_STATUS.IN_PROGRESS,
    cancelRefundRate: 1.0, ...over,
});
check(isQueueComplete(queueItem({ completeAt: 1000 }), 1000), 'queue complete at boundary');
check(isQueueComplete(queueItem({ completeAt: 999 }), 1000), 'queue complete after');
check(!isQueueComplete(queueItem({ completeAt: 1001 }), 1000), 'queue not complete before');
check(!isQueueComplete(queueItem({ status: BUILD_QUEUE_STATUS.COMPLETE_PENDING_CLAIM, completeAt: 1 }), 9999),
    'claimable is not "complete" for settle');

// ── 4. 区域 L1 优先级链：命中即停，五态全可达 ──
const b = (o: Partial<RegionL1Input['buildings'][number]> = {}) => ({
    buildingId: 'x', level: 1, maxLevel: 30,
    unlocked: true, upgrading: false, claimable: false, ...o,
});
const input = (bs: RegionL1Input['buildings']): RegionL1Input =>
    ({ regionId: 'R02', fortressLevel: 10, buildings: bs });

check(REGION_L1_RESOLVE_CHAIN.length === 5, 'L1 chain has 5 states');
check(resolveRegionL1(input([b({ upgrading: true }), b(), b({ claimable: true })])) === 'BUILDING',
    'chain: BUILDING wins over UPGRADABLE and CLAIMABLE');
check(resolveRegionL1(input([b({ unlocked: false }), b()])) === 'LOCKED',
    'chain: LOCKED wins over all');
check(resolveRegionL1(input([b(), b({ level: 30 })])) === 'UPGRADABLE',
    'chain: UPGRADABLE wins over MAXED');
check(resolveRegionL1(input([b({ level: 30 }), b({ level: 30 })])) === 'MAXED',
    'chain: all maxed -> MAXED');
// 曾不可达的一格（64 组合穷举命中 0 次）；契约补 upgradable? 后复活
check(resolveRegionL1(input([b({ upgradable: false })])) === 'NORMAL',
    'chain: resource-blocked -> NORMAL (was a dead enum value)');
check(resolveRegionL1(input([b()])) === 'UPGRADABLE',
    'backward compatible: upgradable omitted falls back to level<maxLevel');

check(REGION_ROW_SORT_ORDER.length === 6, 'row sort order has 6 states');
check(REGION_ROW_SORT_ORDER[0] === 'CLAIMABLE' && REGION_ROW_SORT_ORDER[5] === 'LOCKED',
    'row sort: CLAIMABLE first, LOCKED last');

// ── 5. parse 与 projection：M0 骨架的可达性 ──
check(parseFortressSnapshot({ fortress: {}, resources: {}, buildings: [] }) === null,
    'parseSnapshot rejects malformed');
const contentRaw = JSON.parse(fs.readFileSync(
    path.join(ROOT, 'assets', 'resources', 'fortress', 'fortress_content.json'), 'utf8'));
const content = parseContent(contentRaw);
check(content !== null, 'parseFortressContent accepts shipped content');

const snapshot: FortressSnapshot = {
    fortress: { level: 1, version: 1, lastSettledAt: 0 },
    storageCap: { wood: 5000 }, capOfflineH: 6,
    queueSlots: { base: 2, paidExt: 0, monthlyCard: 0, total: 2 },
    resources: { wood: 100 }, buildings: [{ buildingId: 'HL01', level: 1 }],
    buildQueue: [], tech: { done: [], researching: [] },
};
const hotspots = JSON.parse(fs.readFileSync(
    path.join(ROOT, 'assets', 'resources', 'fortress', 'hotspots.json'), 'utf8'));
const projection = createFortressProjection(snapshot, content!, hotspots, 1000);
check(projection.hasAccelerate() === false, 'M1/M2 hasAccelerate is false');
check(projection.dockBusyRatio() === 0, 'dockBusyRatio with empty queue');
check(projection.regionRows('R01').length === 2, 'core region has 2 rows');
check(projection.regionRows('R02').length === 6, 'production region has 6 rows');
check(projection.l2VisibleCount('R01') <= hotspots.meta.l2MaxVisiblePerBuilding,
    'l2VisibleCount respects json cap');

// settleProduction 必须复用 computeSettle（4 参，capOfflineMs 由调用方算好）
const viaSnapshot = settleProduction(snapshot, content!, 1000, 1000);
check(Number.isSafeInteger(viaSnapshot.nextLastSettledAt), 'settleProduction returns integer cursor');
check(viaSnapshot.nextLastSettledAt === 1000, 'settleProduction cursor = serverNow');

// ── 5b. 旧存档 restore（M2-2A 第三条判据）─────────────────────────────────
// 判据原文（M2_开工计划 §3 / 00 §7.1）：「旧存档（不含 bonus/stamina/tech 字段）仍能
// restore，缺字段走默认值而不是报错」。
// 这里刻意用**手写的最小存档**而不是 content 派生的快照：判据考的是"读旧格式"，
// 若用新格式当输入，测的就变成"新格式能读新格式"，永远绿。
// 「缺失」与「写坏」必须分开验：两者都能被写成 `?? default`，而后者是真丢数据。
const legacySave = {
    fortress: { level: 3, version: 7, lastSettledAt: 1700000000000 },
    storageCap: { wood: 11400 }, capOfflineH: 6,
    queueSlots: { base: 2, paidExt: 0, monthlyCard: 0, total: 2 },
    resources: { wood: 5, gold: 9 },
    buildings: [
        { buildingId: 'HL01', level: 3, bonus: { modifiers: [{ id: 'futureField' }] } },
        { buildingId: 'PR01', level: 2 },
    ],
    buildQueue: [],
};
const legacy = parseFortressSnapshot(legacySave);
check(legacy !== null, '旧存档（无 tech/stamina，建筑项带陌生键 bonus）仍能 restore');
check(legacy!.tech.done.length === 0 && legacy!.tech.researching.length === 0,
    'tech 缺省 = 未研任何科技（不是"全部已研"）');
check(legacy!.stamina !== undefined && legacy!.stamina!.current === 0,
    'stamina 缺省 = 0 点（补满是凭空发放，M4 后就是真金白银）');
check(legacy!.stamina!.lastRegenAt === 1700000000000,
    'stamina 锚点退回 fortress.lastSettledAt（避免"离线一月回来瞬间满体力"）');
check(JSON.stringify(legacy!.buildings)
    === JSON.stringify([{ buildingId: 'HL01', level: 3 }, { buildingId: 'PR01', level: 2 }]),
    '建筑项里的陌生键 bonus 被忽略，而不是拒收整份存档');
check(legacy!.fortress.level === 3 && legacy!.resources.wood === 5,
    '旧存档的等级与资源原样保留（资产不许被默认值覆盖）');

// 写坏 ≠ 缺失：字段存在但形状不对，必须继续拒收
const withBadTech = { ...legacySave, tech: { done: [1], researching: [] } };
check(parseFortressSnapshot(withBadTech) === null, 'tech.done 非字符串数组 → 拒收（写坏不是缺失）');
const withBadStamina = { ...legacySave, stamina: { current: 1.5, lastRegenAt: 0 } };
check(parseFortressSnapshot(withBadStamina) === null, 'stamina.current 非整数 → 拒收');
const withBadCards = { ...legacySave, stamina: { current: 1, lastRegenAt: 0, cards: { m: 'yes' } } };
check(parseFortressSnapshot(withBadCards) === null, 'stamina.cards 值非布尔 → 拒收');

// 新存档的字段必须原样穿过（补默认值不能顺手覆盖真实值）
const modernSave = {
    ...legacySave,
    stamina: { current: 42, lastRegenAt: 5, cards: { monthly: true } },
    tech: { done: ['T1'], researching: [{ techId: 'T2', completeAt: 9 }] },
};
const modern = parseFortressSnapshot(modernSave);
check(modern !== null && modern!.stamina!.current === 42
    && modern!.stamina!.cards!.monthly === true, '新存档 stamina 原样保留（含 cards）');
check(modern!.tech.done[0] === 'T1' && modern!.tech.researching[0].completeAt === 9,
    '新存档 tech 原样保留（done + researching）');

// ── 6. S2-D ③ 真投影 regionRows 行序断言（v3.0.3 裁定后行序/锁定行防回归） ──
// 内联 §2.2 口径镜像快照：fortressLevel=9；unlockRequires.fortressLevel<=9 → Lv1，
// >9（RE02）→ 缺实例（未解锁）。core 的 FortressDefaultSnapshot.ts 交付后，其真实
// 实现与 server 的逐字段对拍由 run-fortress-content-validate.ts ② 兜住；此处镜像口径
// 是为了让行序断言不阻塞于 core 交付。
const lv9Buildings: { buildingId: string; level: number }[] = [];
for (const bdef of content!.buildings) {
    const need: number = bdef.unlockRequires?.fortressLevel ?? 1;
    if (need <= 9) lv9Buildings.push({ buildingId: bdef.id, level: 1 });
}
check(lv9Buildings.length === 15 && lv9Buildings.every((x) => x.buildingId !== 'RE02'),
    'lv9 mirror snapshot: 15 unlocked, RE02 (unlock 10) absent');
const lv9Snapshot: FortressSnapshot = {
    fortress: { level: 9, version: 0, lastSettledAt: 0 },
    storageCap: {}, capOfflineH: 6,
    queueSlots: { base: 2, paidExt: 0, monthlyCard: 0, total: 2 },
    resources: {}, buildings: lv9Buildings,
    buildQueue: [], tech: { done: [], researching: [] },
};
const lv9Projection = createFortressProjection(lv9Snapshot, content!, hotspots, 1000);

// 行序性质（不依赖 fixture，直接断言投影契约）：state 位次按 REGION_ROW_SORT_ORDER，
// 同 state 段内 buildingId 升序。
const rowOrderIndex = (s: string): number => REGION_ROW_SORT_ORDER.indexOf(s as never);
const assertRowOrder = (rows: RegionRow[], regionId: string): void => {
    for (let i = 1; i < rows.length; i++) {
        const prev = rowOrderIndex(rows[i - 1].state);
        const cur = rowOrderIndex(rows[i].state);
        check(prev <= cur,
            `${regionId} rows[${i - 1}]->[${i}] state order ${rows[i - 1].state}->${rows[i].state}`);
        if (prev === cur) {
            check(rows[i - 1].buildingId < rows[i].buildingId,
                `${regionId} tie-break buildingId asc at row ${i}`);
        }
    }
};

const fixture6rows = JSON.parse(fs.readFileSync(
    path.join(ROOT, 'tests', 'fixtures', 'fortress', 'region-list-6rows.json'), 'utf8'));
check(fixture6rows.regionId === 'R02', 'fixture region-list-6rows targets R02');
check(fixture6rows.sortOrder.join('|') === REGION_ROW_SORT_ORDER.join('|'),
    'fixture sortOrder == contract REGION_ROW_SORT_ORDER');
check(fixture6rows.sortOrder.join('|') === hotspots.regionListPage.sortOrder.join('|'),
    'fixture sortOrder == hotspots.regionListPage.sortOrder');
for (const panelKey of ['w', 'h', 'slideMs']) {
    check(fixture6rows.panel[panelKey] === hotspots.regionListPage.panel[panelKey],
        `fixture panel.${panelKey} == hotspots.regionListPage.panel.${panelKey} (zero-hardcode sync)`);
}
const rowsR02: RegionRow[] = lv9Projection.regionRows('R02');
check(rowsR02.length === fixture6rows.rows.length,
    `R02 row count ${rowsR02.length} == fixture rows`);
assertRowOrder(rowsR02, 'R02');
for (let i = 0; i < rowsR02.length; i++) {
    const f = fixture6rows.rows[i];
    check(rowsR02[i].buildingId === f.buildingId, `R02 fixture row ${i} buildingId order`);
    check(rowsR02[i].state === f.state, `R02 fixture row ${i} state (${f.buildingId})`);
    check(rowsR02[i].key === f.key && rowsR02[i].name === f.name
        && rowsR02[i].iconIndex === f.iconIndex,
        `R02 fixture row ${i} identity fields (${f.buildingId})`);
    check(rowsR02[i].level === f.level && rowsR02[i].maxLevel === f.maxLevel,
        `R02 fixture row ${i} level fields (${f.buildingId})`);
}

const fixtureLocked = JSON.parse(fs.readFileSync(
    path.join(ROOT, 'tests', 'fixtures', 'fortress', 'region-list-locked-row.json'), 'utf8'));
check(fixtureLocked.regionId === 'R04', 'fixture region-list-locked-row targets R04');
const rowsR04: RegionRow[] = lv9Projection.regionRows('R04');
check(rowsR04.length === fixtureLocked.rows.length,
    `R04 row count ${rowsR04.length} == fixture rows`);
assertRowOrder(rowsR04, 'R04');
const re02Row = rowsR04.filter((r) => r.buildingId === 'RE02')[0];
check(re02Row !== undefined && re02Row.state === 'LOCKED',
    'RE02 (v3.0.3 ruling: unlock 10 > fortress 9) is LOCKED');
check(rowsR04[rowsR04.length - 1].buildingId === 'RE02',
    'LOCKED row RE02 sinks to tail per REGION_ROW_SORT_ORDER');
check(re02Row.level === 0, 'RE02 locked row shows level 0');
for (let i = 0; i < rowsR04.length; i++) {
    const f = fixtureLocked.rows[i];
    check(rowsR04[i].buildingId === f.buildingId && rowsR04[i].state === f.state,
        `R04 fixture row ${i} buildingId+state`);
    check(rowsR04[i].key === f.key && rowsR04[i].name === f.name
        && rowsR04[i].iconIndex === f.iconIndex
        && rowsR04[i].level === f.level && rowsR04[i].maxLevel === f.maxLevel,
        `R04 fixture row ${i} remaining fields (${f.buildingId})`);
}
// LOCKED 行文案「（要塞 Lv{n} 解锁）」的数据源必须是 hotspots（§2.3），点名 RE02=10
const re02Placement = hotspots.regions
    .map((r: any) => r.buildings as any[])
    .reduce((acc: any[], bs: any[]) => acc.concat(bs), [])
    .filter((b: any) => b.id === 'RE02')[0];
check(re02Placement !== undefined && re02Placement.firstUnlockLevel === 10,
    'hotspots RE02.firstUnlockLevel == 10 (LOCKED 行文案数据源，不写死)');

// ── S3.5 主城通用栏：体力回复 / 上限加成 / 占位槽 / 左栏翻页（05 §K.1 + §K.1b）──
// 口径全部来自 chromeContent.stamina 与 hotspots.screenChrome，断言里不抄数值：
// 5 分钟 1 点、普通 150、月卡/周卡各 +50 这三条以「content 里的值」为准，
// 若设计改数值，这里跟着数据走；改的是「行为」才需要改断言。
if (content === null) throw Error('content parse failed');
const chromeContent = content;
const chromeSnapshotBase: FortressSnapshot = {
    ...snapshot,
    stamina: { current: 0, lastRegenAt: 0, cards: {} },
};
const chromeProj = createFortressProjection(
    chromeSnapshotBase, chromeContent, hotspots, 0,
);
const staminaRule = chromeContent.stamina;
const stepMs = staminaRule.regenSecPerPoint * 1000;
const capBase = staminaRule.capBase;

// ① 回复：跨过恰好一个间隔 → +1；差 1ms → 不涨（整点结算，不四舍五入）
const p1 = createFortressProjection(
    { ...chromeSnapshotBase, stamina: { current: 10, lastRegenAt: 0, cards: {} } },
    chromeContent, hotspots, stepMs,
).hudModel(stepMs);
check(p1.stamina.current === 11, 'stamina +1 after exactly one regen interval');
const p1b = createFortressProjection(
    { ...chromeSnapshotBase, stamina: { current: 10, lastRegenAt: 0, cards: {} } },
    chromeContent, hotspots, stepMs - 1,
).hudModel(stepMs - 1);
check(p1b.stamina.current === 10, 'stamina does not tick before the interval elapses');

// ② 多段回复一次补齐 + 不超过上限（挂机 100 个间隔）
const many = createFortressProjection(
    { ...chromeSnapshotBase, stamina: { current: 0, lastRegenAt: 0, cards: {} } },
    chromeContent, hotspots, stepMs * 100,
).hudModel(stepMs * 100);
check(many.stamina.current === Math.min(capBase, 100), 'stamina catches up in whole points');
check(many.stamina.cap === capBase, 'stamina cap == chromeContent.stamina.capBase without cards');

// ③ 满体力不留溢出池：满后挂机很久，花掉 1 点前不会瞬间回满
const full = createFortressProjection(
    { ...chromeSnapshotBase, stamina: { current: capBase, lastRegenAt: 0, cards: {} } },
    chromeContent, hotspots, stepMs * 10000,
).hudModel(stepMs * 10000);
check(full.stamina.current === capBase && full.stamina.nextPointInSec === 0,
    'stamina capped: no overflow accumulation, no countdown');

// ④ 卡加成：月卡 / 周卡各 +capBonusPerCard，同时持有叠加
const cardKeys = staminaRule.cards;
const oneCard: Record<string, boolean> = {};
oneCard[cardKeys[0]] = true;
const twoCards: Record<string, boolean> = {};
for (const k of cardKeys) twoCards[k] = true;
const pOne = createFortressProjection(
    { ...chromeSnapshotBase, stamina: { current: 0, lastRegenAt: 0, cards: oneCard } },
    chromeContent, hotspots, 0,
).hudModel(0);
check(pOne.stamina.cap === capBase + staminaRule.capBonusPerCard,
    'one card adds exactly capBonusPerCard to stamina cap');
const pTwo = createFortressProjection(
    { ...chromeSnapshotBase, stamina: { current: 0, lastRegenAt: 0, cards: twoCards } },
    chromeContent, hotspots, 0,
).hudModel(0);
check(pTwo.stamina.cap === capBase + staminaRule.capBonusPerCard * cardKeys.length,
    'all cards stack: capBase + bonus x card kinds');
check(twoCards[cardKeys[0]] === true && oneCard[cardKeys[0]] === true,
    'card table keys come from chromeContent.stamina.cards');

// ⑤ 顶栏顺序与占位：资源格顺序 == screenChrome 顺序；扩充位 value 恒 null
const hud = chromeProj.hudModel(0);
const chromeDef = (hotspots as any).screenChrome;
const wantOrder = chromeDef.topBar.resources.map((s: any) => s.key).join(',');
check(hud.cells.map((c) => c.key).join(',') === wantOrder,
    'hud cells follow screenChrome.topBar.resources order (头像之后的从左到右)');
check(chromeDef.topBar.resources[0].key === 'stamina', 'stamina is the first chip after avatar');
check(hud.reserved.length >= 2, 'at least two reserved slots');
for (const r of hud.reserved) {
    check(r.placeholder === true && r.value === null && r.cap === null,
        'reserved slot ' + r.key + ' is a placeholder (value/cap null, never 0)');
}
const hudKeys = hud.cells.concat(hud.reserved).map((c) => c.key);
check(hudKeys.indexOf('element') < 0 && hudKeys.indexOf('gear') < 0,
    'element / equipment materials are NOT in the top bar (user ruling)');

// ⑥ 左栏：条目与翻页
check(hud.rail.length === chromeDef.leftRail.items.length, 'rail items == screenChrome items');
check(hud.railVisible >= 1, 'rail visible count >= 1');
check(hud.railPageCount === Math.max(1, Math.ceil(hud.rail.length / hud.railVisible)),
    'rail page count derived from visible count (not hardcoded 1)');

// ⑦ 顶栏每格：左侧小图标 + 点击路由到该资源的商城页（用户裁定 2026-11-08）
const shopPage = chromeDef.topBar.shopRoute.page;
check(typeof shopPage === 'string' && shopPage.length > 0, 'topBar.shopRoute.page must be defined');
const iconBox = chromeDef.topBar.iconBox;
for (const cell of hud.cells) {
    const def = chromeDef.topBar.resources.find((s: any) => s.key === cell.key);
    check(def !== undefined && cell.iconGlyph === def.iconGlyph,
        'chip ' + cell.key + ' icon glyph comes from screenChrome');
    check(typeof cell.iconGlyph === 'string' && cell.iconGlyph.length > 0 && cell.iconGlyph.length <= 2,
        'chip ' + cell.key + ' has a 1~2 char icon glyph');
    check(cell.shopPage === shopPage, 'chip ' + cell.key + ' routes to ' + shopPage + '#' + cell.key);
}
// 占位槽（赛季币/购买货币）系统未开：命中区在，但不得跳进一个空商城页
for (const r of hud.reserved) {
    check(r.shopPage === null, 'reserved slot ' + r.key + ' must NOT route to shop');
}
// 图标盒几何必须给数值留出空间，否则「图标 + 数值」会挤成一团
const minChipW = Math.min(...chromeDef.topBar.resources.map((s: any) => s.w));
const minTextW = minChipW - iconBox.padLeft - iconBox.size - iconBox.gap - iconBox.padRight;
check(minTextW >= 40, 'narrowest chip still leaves >= 40px for the value text (got ' + minTextW + ')');
check(iconBox.size <= chromeDef.topBar.chipH, 'icon box fits inside the chip height');

// ⑧ 体力消耗（用户口径：5 点/场，遗物减至 3 点，扫荡 = 场数 × 单场，失败不返还）
const costRule = staminaRule.cost;
check(costRule.perBattle === 5, 'stamina cost per battle must be 5');
check(costRule.perBattleWithRelic === 3, 'relic reduces per-battle cost to 3');
check(costRule.chargeAtStart === true && costRule.refundOnFailure === false,
    'stamina is charged at battle start and never refunded on failure');
const cOne = chromeProj.staminaCharge(1, false);
check(cOne.total === 5 && cOne.perBattle === 5 && cOne.battleCount === 1,
    'manual expedition (1 battle) costs 5');
const cRelic = chromeProj.staminaCharge(1, true);
check(cRelic.total === 3, 'with relic one battle costs 3');
const cSweep = chromeProj.staminaCharge(7, false);
check(cSweep.total === 35, 'sweep 7 battles = 7 x 5 = 35 (multiplication, not a fixed price)');
const cSweepRelic = chromeProj.staminaCharge(7, true);
check(cSweepRelic.total === 21, 'sweep 7 battles with relic = 7 x 3 = 21');
const cZero = chromeProj.staminaCharge(0, false);
check(cZero.total === 0, 'zero battles costs nothing (UI preview must not throw)');
let negativeThrew = false;
try {
    chromeProj.staminaCharge(-1, false);
} catch (e) {
    negativeThrew = true;
}
check(negativeThrew, 'negative battle count fails fast (no silent clamp)');
const shortfallProj = createFortressProjection(
    { ...chromeSnapshotBase, stamina: { current: 12, lastRegenAt: 0, cards: {} } },
    chromeContent, hotspots, 0,
);
const poorView = shortfallProj.hudModel(0).stamina;
check(shortfallProj.staminaCharge(3, false).total === 15, '3 battles need 15');
check(shortfallOf(poorView, shortfallProj.staminaCharge(3, false)) === 3,
    'shortfallOf reports 3 points missing when current is 12 and cost is 15');
check(shortfallOf(poorView, shortfallProj.staminaCharge(2, false)) === 0,
    'shortfallOf is 0 (not negative) when stamina is enough');

// ⑨ 体力补充（用户 2026-11-08 裁定：不足时可用购买货币 / 物品补）
const repRule = staminaRule.replenish;
check(repRule.enabled === true, 'replenish must be enabled (user ruling)');
const repKinds = repRule.channels.map((c: any) => c.kind).sort().join(',');
check(repKinds === 'currency,item', 'replenish keeps BOTH channels: currency + item');
const repCurrencyKey = repRule.channels.filter((c: any) => c.kind === 'currency')[0].key;
check(chromeDef.topBar.reserved.some((s: any) => s.key === repCurrencyKey),
    'currency channel key matches a reserved top-bar slot (same money source)');
// 差额补足：缺 3 点、一次回 10 点 → 只补 3，多出的 7 点不消耗
const rFill = chromeProj.staminaReplenish(3, 10, poorView);
check(rFill.applied === 3 && rFill.remaining === 0,
    'replenish fills exactly the shortfall (never spends more than needed)');
// 一次不够：缺 3 点、一次回 2 点 → 补 2、仍缺 1（不自动重试/不自动连扣）
const rPartial = chromeProj.staminaReplenish(3, 2, poorView);
check(rPartial.applied === 2 && rPartial.remaining === 1,
    'partial replenish leaves remaining > 0 (no auto-retry, no auto-charge)');
// 不越上限：满体力时什么都补不进去
const rAtCap = chromeProj.staminaReplenish(5, 10, full.stamina);
check(rAtCap.applied === 0 && rAtCap.remaining === 5,
    'replenish never pushes stamina above cap (no overflow points)');
// 本期 amount 全为 null → 没有可点渠道（不编价格）
check(repRule.channels.every((c: any) => c.amount === null),
    'replenish amounts stay null until M4 pricing (no invented numbers)');
check(chromeProj.staminaReplenishChannels().length === 0,
    'unpriced channels are filtered out of the usable list');
const pricedDef = {
    enabled: true,
    channels: [
        { key: 'premiumCurrency', label: '购买货币', kind: 'currency' as const, amount: 20 },
        { key: 'staminaPotion', label: '体力药剂', kind: 'item' as const, amount: null },
    ],
};
const pricedChannels = availableReplenishChannels(pricedDef);
check(pricedChannels.length === 1 && pricedChannels[0].key === 'premiumCurrency',
    'only priced channels are usable (null amount item is skipped, not defaulted)');
check(availableReplenishChannels({ enabled: false, channels: pricedDef.channels }).length === 0,
    'disabled replenish exposes no channels at all');
let repZeroThrew = false;
try {
    chromeProj.staminaReplenish(3, 0, poorView);
} catch (e) {
    repZeroThrew = true;
}
check(repZeroThrew, 'zero replenish amount fails fast (unpriced channel must not be called)');
let repNegThrew = false;
try {
    chromeProj.staminaReplenish(-1, 10, poorView);
} catch (e) {
    repNegThrew = true;
}
check(repNegThrew, 'negative shortfall fails fast (no silent clamp)');

// ─────────────────────────────────────────────────────────────────────────────
// S4-E · 客户端命令层（乐观 / 回滚 / pending / 重放 / HL01→level / PR01 产出）
//   这一节测的是**接缝**，不是再测一遍权威层：
//     Client → Transport(mock server) → 权威纯函数。
//   ① 乐观：命令发出后立刻可见（UI 不等回执）；
//   ② 对账：回执到达后整体采用权威快照（失败 = 回滚到同一份权威快照）；
//   ③ pending：离线只增、恢复后按序重放、同一 requestId 只生效一次；
//   ④ HL01 等级 → fortress.level → 解锁/槽位（双端同口径的 TS 侧锚点）；
//   ⑤ PR01 产出与仓容边界（**只断言冻结口径，不改公式**）。
// ─────────────────────────────────────────────────────────────────────────────

/** 一小时毫秒（产出公式的时间单位；测试内自算，不 import 产品常量）。 */
const ONE_HOUR_MS = 3600000;

/** 测试快照基线：只有 HL01 + PR01，资源充足 → 任何"资源不足"都必须是构造出来的，不是默认态。 */
const mkSnap = (over: Record<string, unknown>): FortressSnapshot => ({
    fortress: { level: 1, version: 1, lastSettledAt: 0 },
    // 五种资源都给足：M2-2A 起消耗来自 02 真表（HL01 Lv2 就要 建材120/灵魂60/金币300），
    // 缺哪一项都会让"资源充足"这个前提变成假的，A01 会挂在 2003 而不是挂在被测行为上。
    storageCap: { wood: 5000, stone: 5000, material: 5000, soul: 5000, gold: 5000 },
    capOfflineH: 6,
    queueSlots: { base: 2, paidExt: 0, monthlyCard: 0, total: 2 },
    resources: { wood: 5000, stone: 5000, material: 5000, soul: 5000, gold: 5000 },
    buildings: [{ buildingId: 'HL01', level: 1 }, { buildingId: 'PR01', level: 1 }],
    buildQueue: [],
    tech: { done: [], researching: [] },
    ...(over as object),
} as FortressSnapshot);

/**
 * 要塞等级取「段 1 上限 30」的基线：M2-2A 起「升到 Lv N 需要塞等级 ≥ N」（01 §1 通用前置条款）。
 * PR01/PR02 这些用例本来只测「乐观 / 重放 / 乱序 / 幂等」，若拿 fortress.level=1 的基线，
 * 第一步就会被 2002 拦住——那是另一条断言（G 段）该管的事，不该混进这些用例。
 * A/B 段测的是 HL01 载体链（载体对门槛免责），继续用 level=1。
 */
const mkSnapHighLevel = (over: Record<string, unknown>): FortressSnapshot =>
    mkSnap({ fortress: { level: 30, version: 1, lastSettledAt: 0 }, ...over });

const hlDef = content!.buildings.filter((b) => b.id === 'HL01')[0];
const prDef = content!.buildings.filter((b) => b.id === 'PR01')[0];
const hlLv2 = hlDef.levels[1];
const prLv1Wood = (prDef.levels[0].produces ?? { wood: 0 }).wood;
check(hlLv2.buildDurationSec !== undefined && hlLv2.cost !== undefined,
    'content HL01 Lv2 carries buildDurationSec + cost (test basis, not a literal)');

/** 拒绝型 transport：本地预测通过、服务端拒绝（测"回滚 + 反馈"的唯一可测形态）。 */
function createRejectingTransport(base: FortressSnapshot): FortressTransport {
    let offline = false;
    const rejection = {
        ok: false as const,
        code: FORTRESS_ERROR_CODES.INSUFFICIENT_RESOURCE,
        message: 'server rejected',
    };
    return {
        dispatch(_cmd: FortressCommand, requestId: string): Promise<CommandAck> {
            return Promise.resolve({
                requestId,
                code: FORTRESS_ERROR_CODES.INSUFFICIENT_RESOURCE,
                message: 'server rejected',
                // 服务端真值：这条命令什么也没发生（客户端据此回滚）
                snapshot: JSON.parse(JSON.stringify(base)) as FortressSnapshot,
                payload: rejection,
                retryable: false,
                replayed: false,
            });
        },
        fetchSnapshot(requestId: string): Promise<CommandAck> {
            return Promise.resolve({
                requestId,
                code: FORTRESS_ERROR_CODES.OK,
                message: 'ok',
                snapshot: JSON.parse(JSON.stringify(base)) as FortressSnapshot,
                payload: null,
                retryable: false,
                replayed: false,
            });
        },
        setOffline(next: boolean): void { offline = next; },
        isOffline(): boolean { return offline; },
    };
}

// ─────────────────────────────────────────────────────────────────────────────
// S4-R · 科技研发（M2-2B）：共用队列表 / 研位独立 / 前置链 / 自动生效
//   只测权威纯函数：2B 的判据全在错误码与槽位上，HTTP 往返由 run-fortress-e2e.ts 覆盖。
//   每个用例都从一个**新的基线快照**出发，避免上一条的资源扣减把下一条变成 2003。
// ─────────────────────────────────────────────────────────────────────────────
const T0 = 1731000000000;

/** 科技基线：要塞 10（建筑门槛不干扰）、图书馆 Lv1（T1 可研、1 研位）、资源充足。 */
const mkTechSnap = (over: Record<string, unknown>): FortressSnapshot => mkSnap({
    fortress: { level: 10, version: 1, lastSettledAt: T0 },
    buildings: [
        { buildingId: 'HL01', level: 10 },
        { buildingId: 'RE01', level: 1 },
        { buildingId: 'PR01', level: 1 },
        { buildingId: 'PR02', level: 1 },
    ],
    // 研发消耗是灵魂结晶 + 金币（T3 起加建材），给足是为了让"资源不足"只能是构造出来的
    resources: { wood: 5000, stone: 5000, material: 5000, soul: 100000, gold: 100000 },
    ...over,
} as Record<string, unknown>);

function sectionResearch(): void {
    const C = content!;
    /** 节点定义与时长都从内容表读，不写死 1800——写死会在策划调时长时红在无关的地方。 */
    const nodeOf = (id: string) => {
        const n = C.tech.nodes.filter((x) => x.id === id)[0];
        if (n === undefined) throw Error('FAIL: 内容表缺节点 ' + id);
        return n;
    };
    const durMs = (id: string): number => nodeOf(id).researchDurationSec * 1000;
    const techCount = (s: FortressSnapshot): number =>
        s.buildQueue.filter((q) => q.taskType === TASK_TYPE.RESEARCH).length;

    // R1 前置链：ef_02 的前置是 ef_01（01 §4.2）
    const r1 = researchTech({ snapshot: mkTechSnap({}), content: C, techId: 'ef_02', nowMs: T0 });
    if (r1.ok) throw Error('FAIL: R1 前置未研应被拒');
    check(r1.code === FORTRESS_ERROR_CODES.TECH_PREREQ_NOT_MET, 'R1 前置未研 → 2011');
    check(r1.message.indexOf('ef_01') >= 0,
        'R1 报错点名缺的是 ef_01（不是泛泛"前置未满足"，否则玩家不知道该去研哪个）');

    // R2 开工 → 重复 → 到点自动生效 → 已研 → 对研发项 claim
    const base = mkTechSnap({});
    const open1 = researchTech({ snapshot: base, content: C, techId: 'cl_01', nowMs: T0 });
    if (!open1.ok) throw Error('FAIL: R2 cl_01（T1 无前置）应可开工，实际 code=' + open1.code);
    check(open1.queueItem.taskType === TASK_TYPE.RESEARCH,
        'R2 队列项 taskType=1（与升级共表，04 §3.3）');
    check(open1.queueItem.buildingId === null, 'R2 研发项 buildingId=null（不针对建筑）');
    check(open1.queueItem.techId === 'cl_01', 'R2 研发项 techId 指向被研节点');
    check(open1.queueItem.targetLevel === 0, 'R2 研发项 targetLevel=0（不适用，不冒充 Lv0）');
    check(open1.snapshot.tech.researching.length === 1
        && open1.snapshot.tech.researching[0].techId === 'cl_01',
        'R2 tech.researching 是队列的投影（1 项，且是刚开的那项）');
    check(open1.snapshot.resources.soul === 100000 - (nodeOf('cl_01').cost.soul ?? 0),
        'R2 开工即扣灵魂结晶（不是完成时才扣）');

    const dup = researchTech({ snapshot: open1.snapshot, content: C, techId: 'cl_01', nowMs: T0 + 1 });
    if (dup.ok) throw Error('FAIL: R2 同一科技重复下单应被拒');
    check(dup.code === FORTRESS_ERROR_CODES.TECH_ALREADY_RESEARCHING, 'R2 该科技在研 → 2013');

    const doneSnap = advanceQueue({ snapshot: open1.snapshot, nowMs: T0 + durMs('cl_01') });
    check(doneSnap.tech.done.indexOf('cl_01') >= 0, 'R2 到点自动写 tech.done（研发不设收取）');
    check(doneSnap.tech.researching.length === 0, 'R2 到点后 researching 清空');
    check(doneSnap.buildQueue[0].status === BUILD_QUEUE_STATUS.CLAIMED_EFFECTIVE,
        'R2 研发项到点直接置 1（已生效），不是 2（待收取）');

    const cl = claimUpgrade({
        snapshot: doneSnap, content: C, queueId: open1.queueItem.queueId,
        nowMs: T0 + durMs('cl_01') + 1,
    });
    if (cl.ok) throw Error('FAIL: 研发不该有"收取"这一步（01 §12 D-14）');
    check(cl.code === FORTRESS_ERROR_CODES.NOTHING_TO_CLAIM,
        'R2 对已生效的研发项调 claim → 2019（没有可收的东西）');

    const re = researchTech({ snapshot: doneSnap, content: C, techId: 'cl_01', nowMs: T0 + durMs('cl_01') });
    if (re.ok) throw Error('FAIL: 已研科技再次下单应被拒');
    check(re.code === FORTRESS_ERROR_CODES.TECH_ALREADY_RESEARCHED, 'R2 已研 → 2012');

    // R3 研位：图书馆 Lv1 = 1 槽 / Lv10 = 2 槽（01 §4.1）
    const a1 = researchTech({ snapshot: base, content: C, techId: 'cl_01', nowMs: T0 });
    if (!a1.ok) throw Error('FAIL: R3 cl_01 应可开工');
    const b1 = researchTech({ snapshot: a1.snapshot, content: C, techId: 'cl_02', nowMs: T0 });
    if (b1.ok) throw Error('FAIL: R3 图书馆 Lv1 只有 1 研位，第二项应被拒');
    check(b1.code === FORTRESS_ERROR_CODES.TECH_ALREADY_RESEARCHING,
        'R3 研位满 → 2013（**不是 2004**：建造队列与研位是两池）');
    check(b1.message.indexOf('研位') >= 0, 'R3 message 说明是研位而不是队列');

    const base10 = mkTechSnap({
        buildings: [
            { buildingId: 'HL01', level: 10 },
            { buildingId: 'RE01', level: 10 },
            { buildingId: 'PR01', level: 1 },
            { buildingId: 'PR02', level: 1 },
        ],
    });
    const a10 = researchTech({ snapshot: base10, content: C, techId: 'cl_01', nowMs: T0 });
    if (!a10.ok) throw Error('FAIL: R3 图书馆 Lv10 第一项应可开工');
    const b10 = researchTech({ snapshot: a10.snapshot, content: C, techId: 'cl_02', nowMs: T0 });
    if (!b10.ok) throw Error('FAIL: R3 图书馆 Lv10 应可并发两项，实际 code=' + b10.code);
    check(b10.snapshot.buildQueue.filter((q) => q.taskType === TASK_TYPE.RESEARCH)
        .map((q) => q.queueSlot).join(',') === '1,2',
        'R3 两项占研位 1、2（研位编号独立于建造槽）');

    // R4 两池独立：建造槽 2/2 占满时研发仍可开工，反之亦然
    const s4 = mkTechSnap({});
    const up1 = upgradeBuilding({ snapshot: s4, content: C, buildingId: 'PR01', nowMs: T0 });
    if (!up1.ok) throw Error('FAIL: R4 PR01 升级应成功，实际 code=' + up1.code);
    const up2 = upgradeBuilding({ snapshot: up1.snapshot, content: C, buildingId: 'PR02', nowMs: T0 });
    if (!up2.ok) throw Error('FAIL: R4 PR02 升级应成功（基线要真的占满 2 槽）');
    check(up2.snapshot.buildQueue.length === 2, 'R4 建造槽 2/2 占满');
    const blocked = upgradeBuilding({ snapshot: up2.snapshot, content: C, buildingId: 'RE01', nowMs: T0 });
    if (blocked.ok) throw Error('FAIL: R4 第三栋应被 2004 拒——基线没满，下面那条断言就是假的');
    check(blocked.code === FORTRESS_ERROR_CODES.BUILD_QUEUE_FULL,
        'R4 建造队列满 → 2004（先证明这条基线真的会拒）');

    const res4 = researchTech({ snapshot: up2.snapshot, content: C, techId: 'cl_01', nowMs: T0 });
    if (!res4.ok) {
        throw Error('FAIL: 建造队列满时研发仍应可开工（研位独立），实际 code=' + res4.code
            + '（若这里拿到 2004，说明两池被混算，M2 计划原文那条"研发被 2004 拒"就成立但违背 04）');
    }
    check(res4.snapshot.buildQueue.length === 3, 'R4 队列里 2 升级 + 1 研发 共存');
    check(res4.queueItem.queueSlot === 1, 'R4 研发占研位 1（没有去抢建造槽 1/2）');
    check(techCount(res4.snapshot) === 1, 'R4 研发项计数按 taskType 过滤（不是数全部队列项）');

    const r4b = researchTech({ snapshot: mkTechSnap({}), content: C, techId: 'cl_01', nowMs: T0 });
    if (!r4b.ok) throw Error('FAIL: R4 反向用例的研发应可开工');
    const up4b = upgradeBuilding({ snapshot: r4b.snapshot, content: C, buildingId: 'PR01', nowMs: T0 });
    check(up4b.ok === true, 'R4 反向：研着 1 项时升级仍可下单（两池独立的两面）');

    // R5 图书馆层级门槛（ex_01 是 T2 且无前置，能直接把层级撞出来）
    const r5 = researchTech({ snapshot: base, content: C, techId: 'ex_01', nowMs: T0 });
    if (r5.ok) throw Error('FAIL: R5 图书馆 Lv1 研 T2 应被拒');
    check(r5.code === FORTRESS_ERROR_CODES.TECH_PREREQ_NOT_MET, 'R5 层级不足 → 2011');
    check(r5.message.indexOf('Lv4') >= 0, 'R5 message 点名 T2 需要图书馆 Lv4');

    // R6 建筑资格：CL-07 需 RE02 Lv10（01 §4.1），前置 cl_05 已研、图书馆 Lv12 满足 T4
    const doneCl = ['cl_01', 'cl_02', 'cl_03', 'cl_04', 'cl_05'];
    const s6 = mkTechSnap({
        buildings: [
            { buildingId: 'HL01', level: 10 },
            { buildingId: 'RE01', level: 12 },
            { buildingId: 'RE02', level: 9 },
        ],
        tech: { done: doneCl, researching: [] },
    });
    const r6 = researchTech({ snapshot: s6, content: C, techId: 'cl_07', nowMs: T0 });
    if (r6.ok) throw Error('FAIL: R6 RE02 Lv9 研 CL-07 应被拒');
    check(r6.code === FORTRESS_ERROR_CODES.TECH_PREREQ_NOT_MET, 'R6 建筑资格不足 → 2011');
    check(r6.message.indexOf('RE02') >= 0,
        'R6 message 点名缺的是 RE02（三类前置混用一个码，message 必须能区分）');
    const s6b = mkTechSnap({
        buildings: [
            { buildingId: 'HL01', level: 10 },
            { buildingId: 'RE01', level: 12 },
            { buildingId: 'RE02', level: 10 },
        ],
        tech: { done: doneCl, researching: [] },
    });
    const r6b = researchTech({ snapshot: s6b, content: C, techId: 'cl_07', nowMs: T0 });
    check(r6b.ok === true, 'R6 RE02 Lv10 后可研 CL-07');

    // R7 资源不足 → 2003（放在 2011/2013 之后：先让玩家知道"能不能研"，再说"够不够"）
    const s7 = mkTechSnap({ resources: { wood: 5000, stone: 5000, material: 5000, soul: 0, gold: 0 } });
    const r7 = researchTech({ snapshot: s7, content: C, techId: 'cl_01', nowMs: T0 });
    if (r7.ok) throw Error('FAIL: R7 资源不足应被拒');
    check(r7.code === FORTRESS_ERROR_CODES.INSUFFICIENT_RESOURCE, 'R7 资源不足 → 2003');

    // R8 加成真的进了结算：ef_01 = 木材与石料 +8%，PR01 Lv1 = 60/h
    const ef1 = researchTech({ snapshot: base, content: C, techId: 'ef_01', nowMs: T0 });
    if (!ef1.ok) throw Error('FAIL: R8 ef_01 应可开工');
    const efDone = advanceQueue({ snapshot: ef1.snapshot, nowMs: T0 + durMs('ef_01') });
    const plainSnap = mkTechSnap({});
    const before = settleProduction(plainSnap, C, T0 + 3600000, 3600000).delta.wood;
    const after = settleProduction(efDone, C, T0 + 3600000, 3600000).delta.wood;
    check(before === 60, 'R8 基线 PR01 Lv1 = 60 木材/h（内容表真值，不是写死）');
    check(after === 64, 'R8 ef_01 研完后 60×1.08=64.8 → floor 64（加成真的进了结算，不是只写进 tech.done）');

    // R9 取消研发：5 分钟内全额返还，研位立刻释放
    const rc = researchTech({ snapshot: base, content: C, techId: 'cl_01', nowMs: T0 });
    if (!rc.ok) throw Error('FAIL: R9 cl_01 应可开工');
    const cd = cancelUpgrade({
        snapshot: rc.snapshot, content: C, queueId: rc.queueItem.queueId, nowMs: T0 + 1000,
    });
    if (!cd.ok) throw Error('FAIL: R9 研发在 5 分钟内应可取消，实际 code=' + cd.code);
    check(cd.snapshot.resources.soul === 100000,
        'R9 全额返还灵魂结晶（研位/资源都不吞）');
    check(cd.snapshot.tech.researching.length === 0, 'R9 取消后 researching 立即清空（研位释放）');

    // R10 快照自洽：投影声明了研发中但队列里没有 → 结构性错误（fail-fast，不静默二选一）
    const badSnap = mkTechSnap({
        tech: { done: [], researching: [{ techId: 'cl_01', completeAt: T0 + 1 }] },
    });
    let threw = false;
    try {
        researchTech({ snapshot: badSnap, content: C, techId: 'cl_02', nowMs: T0 });
    } catch (e) {
        threw = (e as Error).message.indexOf('researching') >= 0;
    }
    check(threw, 'R10 tech.researching 与队列不一致 → 抛结构性错误（消息点名 researching）');
}

async function runClientLayerChecks(): Promise<void> {    // ── A. 乐观 → 对账 → HL01 等级驱动要塞等级 ────────────────────────────────
    let clock = 0;
    const nowA = (): number => clock;
    const snapA = mkSnap({});
    const serverA = createFortressMockServer({ snapshot: snapA, content: content!, now: nowA });
    const clientA = createFortressClient({
        hotspots, content: content!, snapshot: snapA, now: nowA, transport: serverA,
    });
    const upA = clientA.upgrade('HL01');
    check(upA.ok === true, 'A01 upgrade prediction accepted locally');
    check(clientA.getSnapshot().buildQueue.length === 1,
        'A02 optimistic: queue item visible before ack (UI must not wait for the server)');
    check(clientA.getSnapshot().fortress.level === 1,
        'A03 optimistic: level NOT granted at upgrade time (R-09: only claim writes level)');
    check(clientA.pendingCount() === 1, 'A04 pending=1 while the ack is in flight');
    check(serverA.getSnapshot().buildQueue.length === 1,
        'A05 mock server applied the command on dispatch (local authority is the server kernel)');
    await Promise.resolve();
    check(clientA.pendingCount() === 0, 'A06 pending cleared after ack');
    check(clientA.getSnapshot().buildQueue.length === 1,
        'A07 reconciliation keeps the item (success is not "revert to before")');
    check(clientA.getSnapshot().resources.wood === 5000 - (hlLv2.cost!.wood ?? 0),
        'A08 reconciliation adopts authoritative resources exactly once');

    clock = hlLv2.buildDurationSec! * 1000;
    clientA.advanceQueue();
    check(clientA.getSnapshot().buildQueue[0].status === BUILD_QUEUE_STATUS.COMPLETE_PENDING_CLAIM,
        'A09 reaching completeAt only flips status to 2 (display state, not a command)');
    check(clientA.getSnapshot().fortress.level === 1,
        'A10 advanceQueue never grants the level (R-03: countdown is not a state change)');
    const qidA = clientA.getSnapshot().buildQueue[0].queueId;
    const claimA = clientA.claim(qidA);
    check(claimA.ok === true, 'A11 claim prediction accepted locally');
    check(clientA.getSnapshot().fortress.level === 2,
        'A12 optimistic: claiming HL01 writes fortress.level = HL01 level (01 §1.1)');
    check(clientA.getProjection().fortressLevel() === 2,
        'A13 projection.fortressLevel reads snapshot.fortress.level (single source, no re-derivation)');
    // M1 修复轮（QA §3 弱断言①）：期望值**硬编码 9**，不再用
    // `buildingSlots.filter(keepLevel<=2).reduce(...)` 与实现同一算法复算期望值——
    // 那样把 `<=` 写成 `<` 时断言会跟着一起错、一起绿（只能防"读到别处去"，防不了"口径写错"）。
    // 9 的出处：02 数值表的建筑位曲线 6 → 9 → 16（keepLevel 1 / 2 / 3）。
    check(clientA.getProjection().buildingSlots() === 9,
        'A14 buildingSlots at fortress level 2 = 9 (hardcoded from the 6/9/16 curve, not recomputed)');
    await Promise.resolve();
    check(serverA.getSnapshot().fortress.level === 2,
        'A15 authority agrees: HL01 claim wrote fortress.level');
    check(serverA.getSnapshot().buildings.some((b) => b.buildingId === 'PR03' && b.level === 1),
        'A16 new unlock lands as Lv1 instance directly (model 1: 解锁即落成, not via queue)');
    check(clientA.getSnapshot().buildQueue[0].status === BUILD_QUEUE_STATUS.CLAIMED_EFFECTIVE,
        'A17 claim closed the queue item (status 1)');

    // ── B. 失败 → 回滚 + 反馈（05 §D.4：没成功必须反馈）───────────────────────
    const rejectBase = mkSnap({});
    const rejecting = createRejectingTransport(rejectBase);
    const clientB = createFortressClient({
        hotspots, content: content!, snapshot: rejectBase, now: () => 0,
        transport: rejecting,
    });
    const eventsB: SettlementEvent[] = [];
    clientB.onSettled((e) => eventsB.push(e));
    const upB = clientB.upgrade('HL01');
    check(upB.ok === true, 'B01 prediction passes local pre-checks');
    check(clientB.getSnapshot().buildQueue.length === 1, 'B02 optimistic state is visible first');
    await Promise.resolve();
    check(eventsB.length === 1 && eventsB[0].ok === false,
        'B03 rejection delivered as a settlement event (failure must be reported, never silent)');
    check(eventsB[0].code === FORTRESS_ERROR_CODES.INSUFFICIENT_RESOURCE,
        'B04 event carries the business code (UI maps code -> copy, never message text)');
    check(clientB.getSnapshot().buildQueue.length === 0,
        'B05 rolled back to the authoritative snapshot (no patch on top of the optimistic state)');
    check(clientB.getSnapshot().resources.wood === 5000, 'B06 resources restored on rollback');
    check(clientB.pendingCount() === 0, 'B07 business rejection clears pending (it is not a retry)');

    // ── C. 断网入队 → 恢复重放 → 同一 requestId 只生效一次 ─────────────────────
    clock = 0;
    const snapC = mkSnapHighLevel({});
    const serverC = createFortressMockServer({ snapshot: snapC, content: content!, now: () => clock });
    const clientC = createFortressClient({
        hotspots, content: content!, snapshot: snapC, now: () => clock, transport: serverC,
    });
    clientC.setOffline(true);
    check(clientC.isOffline() === true, 'C01 offline flag reaches the transport');
    const prLv2Cost = prDef.levels[1].cost ?? {};
    const upC = clientC.upgrade('PR01');
    check(upC.ok === true, 'C02 offline: local prediction still accepted (队列不阻塞玩家操作)');
    check(clientC.pendingCount() === 1, 'C03 offline command enters the pending queue');
    check(clientC.getSnapshot().resources.wood === 5000 - (prLv2Cost.wood ?? 0),
        'C04 offline: optimistic deduction is visible');
    check(serverC.getSnapshot().resources.wood === 5000,
        'C05 offline: authority untouched (command was never delivered)');
    clientC.setOffline(false);
    await Promise.resolve();
    check(clientC.pendingCount() === 0, 'C06 reconnect replays pending and clears it');
    check(serverC.getSnapshot().resources.wood === 5000 - (prLv2Cost.wood ?? 0),
        'C07 replay applied exactly once (no double charge)');
    check(serverC.getSnapshot().buildQueue.length === 1,
        'C08 replay did not create a second queue item');
    check(clientC.flushPending() === 0, 'C09 flushing an empty queue is a no-op (idempotent)');

    // 重放命中幂等表：同一 requestId 两次 dispatch，第二次只回首次结果、不重复生效
    const fixedKey = 'sim-replay-fixed-key';
    const d1 = await serverC.dispatch({ kind: 'upgrade', buildingId: 'HL01' }, fixedKey);
    const woodAfterD1 = serverC.getSnapshot().resources.wood;
    const queueAfterD1 = serverC.getSnapshot().buildQueue.length;
    const d2 = await serverC.dispatch({ kind: 'upgrade', buildingId: 'HL01' }, fixedKey);
    check(d1.payload !== null && d1.payload.ok === true && d1.replayed === false,
        'C10 first dispatch executes the command');
    check(d2.replayed === true, 'C11 same requestId hits the idempotency table (04 §2)');
    check(serverC.getSnapshot().resources.wood === woodAfterD1,
        'C12 replay does not charge resources twice');
    check(serverC.getSnapshot().buildQueue.length === queueAfterD1,
        'C13 replay does not append a second queue item');
    check(d2.payload !== null && d2.payload.ok === true,
        'C14 replay returns the FIRST result (not "already upgrading" from a re-check)');
    check(serverC.idempotentHits() >= 1, 'C15 idempotent hit counter advanced (replay is really replayed)');

    // ── D. PR01 产出 / 仓容边界（冻结口径：单次 delta ≤ cap，余额可超）────────────
    const capWood = 100;
    const producePerHour = prLv1Wood;
    check(producePerHour > 0, 'D01 PR01 Lv1 produces wood (content-driven basis)');
    // D1：时间充裕 → 由容量钳制（delta = min(raw, cap)）
    const snapD1 = mkSnap({
        fortress: { level: 1, version: 1, lastSettledAt: 0 },
        buildings: [{ buildingId: 'PR01', level: 1 }],
        resources: { wood: 0 },
        storageCap: { wood: capWood },
        capOfflineH: 1000,
    });
    const projD1 = createFortressProjection(snapD1, content!, hotspots, 0);
    const pFull = projD1.pendingProduction(10 * ONE_HOUR_MS);
    check(pFull.delta.wood === capWood,
        'D02 capacity clamp: delta = min(raw, storageCap) — single delta never exceeds cap');
    check(pFull.capped.wood === producePerHour * 10 - capWood,
        'D03 overflow is reported as capped (UI can say "仓满，溢出 N")');
    // D2：离线封顶先钳时间 → raw 只有 capOfflineH 小时
    const snapD2 = mkSnap({
        fortress: { level: 1, version: 1, lastSettledAt: 0 },
        buildings: [{ buildingId: 'PR01', level: 1 }],
        resources: { wood: 0 },
        storageCap: { wood: capWood },
        capOfflineH: 1,
    });
    const projD2 = createFortressProjection(snapD2, content!, hotspots, 0);
    const pOffline = projD2.pendingProduction(10 * ONE_HOUR_MS);
    check(pOffline.delta.wood === producePerHour,
        'D04 offline cap clamps elapsed FIRST (02 §3.4 capOfflineH), capacity clamp comes after');
    check(pOffline.capped.wood === 0, 'D05 nothing is lost when the time clamp already limited the raw amount');

    // D3：真实领取两次 → 单次都 ≤ cap，但余额可超 cap（S1 冻结口径，改它 = 设计变更）
    clock = 10 * ONE_HOUR_MS;
    const serverD = createFortressMockServer({ snapshot: snapD2, content: content!, now: () => clock });
    const clientD = createFortressClient({
        hotspots, content: content!, snapshot: snapD2, now: () => clock, transport: serverD,
    });
    const c1 = clientD.claimProduction();
    check(c1.ok === true && c1.settleDelta.wood === producePerHour,
        'D06 claim settles exactly the previewed delta (same formula, no second implementation)');
    await Promise.resolve();
    check(clientD.getSnapshot().resources.wood === producePerHour, 'D07 credited wood = settled delta');
    check(clientD.getSnapshot().fortress.lastSettledAt === 10 * ONE_HOUR_MS,
        'D08 settlement cursor advances to serverNow (铁律 1：游标只前进)');
    clock = 11 * ONE_HOUR_MS;
    const c2 = clientD.claimProduction();
    check(c2.ok === true && c2.settleDelta.wood === producePerHour,
        'D09 second claim settles another window (per-delta clamp, not balance clamp)');
    await Promise.resolve();
    check(clientD.getSnapshot().resources.wood === producePerHour * 2,
        'D10 S1 frozen rule: balance may exceed storageCap across multiple claims (documented, not a bug)');
    // M1 修复轮（QA §3 弱断言②）：原 D11 是 `wood > capWood`，而 D10 已锁死 `wood === 60*2`、
    // `60*2 > 100` 恒真 → 同义重复、零新增信息。改成真正的新事实：**第三次领取仍按单次 cap**，
    // 余额继续叠加（证明钳制发生在"单次 delta"而不是"余额"上，且不是只对前两次成立）。
    clock = 12 * ONE_HOUR_MS;
    const c3 = clientD.claimProduction();
    check(c3.ok === true && c3.settleDelta.wood === producePerHour,
        'D11 third claim still settles a single cap-bounded window (per-delta clamp holds every time)');
    await Promise.resolve();
    check(clientD.getSnapshot().resources.wood === producePerHour * 3,
        'D11b balance keeps stacking past cap on the third claim too (no balance clamp)');

    // D4：详情面板模型（唯一视图模型构造者）与 null 约定
    const detail = projD2.detailModel('PR01', 0);
    check(detail !== null && detail.buildingId === 'PR01', 'D12 detailModel resolves a placed building');
    check(detail !== null && detail.lines.join('|').indexOf('产出：') >= 0,
        'D13 detail lines are pre-composed in the projection (View never builds numbers)');
    check(projD2.detailModel('NO_SUCH_BUILDING', 0) === null,
        'D14 unknown building -> null (caller must not open a panel on a guess)');
    check(projD2.pendingProduction(0).delta.wood === 0,
        'D15 zero elapsed -> zero production (no phantom first tick)');

    // D5：区域 L2 指示件的**可见面**（05 §C.4：仓储已满 / 挂机收益待收 / 完工待收取）
    //     判定与渲染同源：投影产出键，HomeView 按 l2MaxVisiblePerBuilding 折叠为 +N（不在这里管排版）
    const cursorD = clientD.getSnapshot().fortress.lastSettledAt;
    const projD3 = createFortressProjection(clientD.getSnapshot(), content!, hotspots, cursorD);
    const l2D3 = projD3.l2Indicators('R02');
    check(l2D3.indexOf('storageAtCap') >= 0,
        'D16 balance at/over storageCap -> region L2 shows storageAtCap（仓储已满角标可视）');
    // M1 修复轮（QA §3 弱断言③）：D17 原来只断言 `l2Indicators` 含 idleClaimable，
    // 而该判据只是 `serverNow > lastSettledAt`（时钟前进即真），与产出量无关 → 名字说
    // "accumulated production" 却没断任何量，不可证伪。改成**两端可证伪**：
    // 游标未前进（now == lastSettledAt）→ 无角标；时钟前进 1ms → 角标出现。
    check(l2D3.indexOf('idleClaimable') < 0,
        'D17a now == lastSettledAt -> NO idleClaimable (falsifiable end: no phantom idle income)');
    const projD3b = createFortressProjection(
        clientD.getSnapshot(), content!, hotspots, cursorD + 1,
    );
    check(projD3b.l2Indicators('R02').indexOf('idleClaimable') >= 0,
        'D17b now > lastSettledAt (by 1ms) -> idleClaimable appears (the other falsifiable end)');
    check(l2D3.indexOf('buildCompleteClaimable') < 0,
        'D18 no queued item -> no buildCompleteClaimable (indicator is fact-driven, not always-on)');
    check(projD3.l2VisibleCount('R02') <= hotspots.meta.l2MaxVisiblePerBuilding,
        'D19 visible L2 count respects hotspots.meta.l2MaxVisiblePerBuilding (rest folds to +N)');

    // ── D6. 仓储满：**单一判据**与「角标亮 ⇔ 详情有解释」（M1 修复轮 / QA D2）──────────
    // 判据统一为快照存量 `resources[r] >= storageCap[r]`（不看本次结算溢出 capped>0，
    // 理由见契约 BuildingDetailModel.productionAtCap 注释）。下面三条把"同一判据"钉死：
    //   ① 库存满、但该区没有产出型建筑的区**不亮**角标（旧实现扫全快照 resources，会亮）；
    //   ② R02 角标亮 ⇒ PR01 详情 productionAtCap=true 且资源行有「（已满）」；
    //   ③ 库存降到 cap−1 ⇒ 角标与详情解释**同时**消失（反证：不是恒亮/恒真）。
    check(projD3.l2Indicators('R01').indexOf('storageAtCap') < 0,
        'D20 wood at cap but R01 has no producing building -> NO storageAtCap (region-scoped judgement)');
    const detailAtCap = projD3.detailModel('PR01', cursorD);
    check(detailAtCap !== null && detailAtCap.productionAtCap === true,
        'D21a badge lit -> detail productionAtCap = true (same predicate, not a second rule)');
    check(detailAtCap !== null && detailAtCap.lines.some((l) => l.indexOf('（已满）') >= 0),
        'D21b badge lit -> detail resource line explains it: `木材 180/100（已满）`（角标亮必有解释）');
    const snapBelowCap = mkSnap({
        fortress: { level: 1, version: 1, lastSettledAt: 0 },
        buildings: [{ buildingId: 'PR01', level: 1 }],
        resources: { wood: capWood - 1 },
        storageCap: { wood: capWood },
        capOfflineH: 1,
    });
    const projBelowCap = createFortressProjection(snapBelowCap, content!, hotspots, 0);
    const detailBelowCap = projBelowCap.detailModel('PR01', 0);
    check(projBelowCap.l2Indicators('R02').indexOf('storageAtCap') < 0
        && detailBelowCap !== null && detailBelowCap.productionAtCap === false
        && !detailBelowCap.lines.some((l) => l.indexOf('（已满）') >= 0),
        'D22 stock = cap-1 -> badge AND detail explanation BOTH disappear (falsifiable, single predicate)');

    // ── D7. `hasDetail`：产出方 + 消费方（M1 修复轮 / QA D3）─────────────────────────
    // 契约字段此前"零产出方 + 零消费方"。现在：投影 regionRows 恒产出布尔值，
    // FortressRegionListView 用它判"可展开 / 可点「查看详情 ›」"（不再各自判 state !== LOCKED）。
    const rowsR02 = projD2.regionRows('R02');
    const rowPr01 = rowsR02.filter((r) => r.buildingId === 'PR01')[0];
    const lockedRow = rowsR02.filter((r) => r.state === 'LOCKED')[0];
    check(rowPr01 !== undefined && rowPr01.hasDetail === true,
        'D23a hasDetail is produced: unlocked row carries true (行尾 › 可点)');
    check(lockedRow !== undefined && lockedRow.hasDetail === false,
        'D23b hasDetail = false for a LOCKED row (no dead `›` / no expandable locked row)');
    check(rowsR02.every((r) => typeof r.hasDetail === 'boolean'),
        'D23c hasDetail is never undefined (required field: forgetting it is a compile error)');

    // ── D8. 静默码（04 §2.8）：2019 / 2020 不进错误通道（M1 修复轮 / QA D1）───────────
    // 判定在契约里（纯函数），所以 headless 就能断言——Module 的接线（`isSilentFailure` 早退）
    // 由 [13] 类型检查 + 真机验收兜，规则本身在这里被钉死。
    check(isSilentErrorCode(FORTRESS_ERROR_CODES.NOTHING_TO_CLAIM),
        'D24a 2019 NOTHING_TO_CLAIM 是静默码（连点「收取」不弹 Toast）');
    check(isSilentErrorCode(FORTRESS_ERROR_CODES.NO_ACCELERATE_QUOTA),
        'D24b 2020 NO_ACCELERATE_QUOTA 是静默码（04 §2.8 同族）');
    check(!isSilentErrorCode(FORTRESS_ERROR_CODES.INSUFFICIENT_RESOURCE)
        && !isSilentErrorCode(FORTRESS_ERROR_CODES.ALREADY_UPGRADING)
        && !isSilentErrorCode(FORTRESS_ERROR_CODES.QUEUE_NOT_CANCELLABLE)
        && !isSilentErrorCode(FORTRESS_ERROR_CODES.IDEMPOTENCY_KEY_REUSED),
        'D24c 其余失败码仍走「没成功→反馈」（静默只有这两个，不是一张白名单）');
    check(SILENT_ERROR_CODES.length === 2,
        'D24d 静默码集合恰好 2 个（新增静默码必须是有意的改动，不能顺手加）');

    // ── E. 幂等键绑定命令体（M1 修复轮 / QA D4 / 风险 R-01）─────────────────────────
    // 规则：同 requestId + **同体** → 回首次结果；同 requestId + **不同体** → 2023 明确拒绝。
    // 旧实现只认 requestId：第二条命令拿到第一条的结果（replayed=true / ok=true）却从未生效
    // ——M1 的客户端每命令新序号不会触发，但序号是内存态（重载后从 frq-1 重来），M2 必现。
    // 规范形由**跨语言单一来源**固定：TS 与 Python 各读同一份 fixture 自证同口径
    // （tests/fixtures/fortress/idempotency-fingerprints.json）。
    const fpFixturePath = path.join(ROOT, 'tests', 'fixtures', 'fortress', 'idempotency-fingerprints.json');
    check(fs.existsSync(fpFixturePath), 'E00 指纹 fixture 存在（跨语言单一来源）: ' + fpFixturePath);
    const fpFixture = JSON.parse(fs.readFileSync(fpFixturePath, 'utf8'));
    check(Array.isArray(fpFixture.cases) && fpFixture.cases.length >= 5,
        'E00b 指纹 fixture 至少 5 条用例（upgrade/cancel/claim/collect/claimProduction）');
    for (const c of fpFixture.cases) {
        const got = commandFingerprint(c.cmd as FortressCommand);
        check(got === c.fingerprint,
            'E01 指纹规范形与 fixture 逐字一致 (' + String(c.cmd.kind) + '): got=' + got
            + ' expected=' + String(c.fingerprint));
    }

    clock = 0;
    const snapE = mkSnapHighLevel({});
    const serverE = createFortressMockServer({ snapshot: snapE, content: content!, now: () => clock });
    const keyE = 'sim-idem-body-key';
    const e1 = await serverE.dispatch({ kind: 'upgrade', buildingId: 'PR01' }, keyE);
    check(e1.payload !== null && e1.payload.ok === true && e1.replayed === false,
        'E04 first dispatch really executes the command');
    const queueAfterE1 = serverE.getSnapshot().buildQueue.length;
    const woodAfterE1 = serverE.getSnapshot().resources.wood;
    const e2 = await serverE.dispatch({ kind: 'upgrade', buildingId: 'HL01' }, keyE);
    check(e2.code === FORTRESS_ERROR_CODES.IDEMPOTENCY_KEY_REUSED,
        'E05 same key + DIFFERENT body -> 2023 (never silently returns the first result)');
    check(e2.replayed === false,
        'E06 conflict is not a replay (replayed=false — the two semantics must stay distinguishable)');
    check(e2.payload !== null && e2.payload.ok === false,
        'E07 conflict reaches the client as a business failure (05 §D.4: not-success must be reported)');
    check(e2.retryable === false,
        'E08 conflict is not retryable (retrying only hits the same key again)');
    check(serverE.getSnapshot().buildQueue.length === queueAfterE1
        && serverE.getSnapshot().resources.wood === woodAfterE1,
        'E09 the second command was NOT executed (old behaviour silently treated it as success)');
    const e3 = await serverE.dispatch({ kind: 'upgrade', buildingId: 'PR01' }, keyE);
    check(e3.replayed === true && e3.code === FORTRESS_ERROR_CODES.OK
        && e3.payload !== null && e3.payload.ok === true,
        'E10 same key + SAME body is still a replay of the first result (idempotency not "reject all")');
    check(serverE.getSnapshot().buildQueue.length === queueAfterE1,
        'E11 the replay did not apply twice');

    // ── F. 乱序回执：状态只前进不倒退（M1 修复轮 / QA D5 / 风险 R-02）────────────────
    // 手法：真东西都在——mock 立刻执行命令并排出两条回执，但**送达顺序由测试控制**。
    // 逆序送达后，旧回执（version 更小）必须被丢弃；否则 M2 接 HTTP 后必现状态倒退。
    clock = 0;
    const snapF = mkSnapHighLevel({});
    const serverF = createFortressMockServer({ snapshot: snapF, content: content!, now: () => clock });
    const reorder = createReorderingTransport(serverF);
    const clientF = createFortressClient({
        hotspots, content: content!, snapshot: snapF, now: () => clock, transport: reorder.transport,
    });
    const upF1 = clientF.upgrade('PR01');    // seq1 → 权威 version 2
    const upF2 = clientF.upgrade('HL01');    // seq2 → 权威 version 3
    check(upF1.ok === true && upF2.ok === true, 'F01 both commands accepted locally (basis for the test)');
    await Promise.resolve();
    await Promise.resolve();
    check(reorder.held.length === 2 && reorder.held[0].ack !== null && reorder.held[1].ack !== null,
        'F02 two acks are ready but neither has been delivered yet (order is ours to choose)');
    const ackFirst = reorder.held[0].ack as CommandAck;
    const ackSecond = reorder.held[1].ack as CommandAck;
    check(ackSecond.snapshot.fortress.version === 3 && ackFirst.snapshot.fortress.version === 2,
        'F03 the second command carries the newer authority version (3 vs 2)');
    // 逆序：先送最后一条
    reorder.held[1].resolve(ackSecond);
    await Promise.resolve();
    check(clientF.getSnapshot().fortress.version === 3,
        'F04 the newest ack is adopted while the older one is still in flight');
    // 再送较早那条：必须**不倒退**
    reorder.held[0].resolve(ackFirst);
    await Promise.resolve();
    check(clientF.getSnapshot().fortress.version === 3,
        'F05 out-of-order older ack does NOT regress fortress.version (monotonic guard)');
    check(clientF.getSnapshot().buildQueue.length === 2,
        'F06 queue still holds both items (the stale ack did not wipe the later command)');
    check(clientF.pendingCount() === 0, 'F07 both commands left the pending queue');
    check(serverF.getSnapshot().buildQueue.length === 2 && serverF.getSnapshot().fortress.version === 3,
        'F08 authority side was 2 items / version 3 all along (regression could only happen client-side)');
}

/**
 * 送达顺序可控的 transport（测乱序回执用）。
 * `inner` 立刻执行命令（权威状态照常前进、回执照常生成），但 Promise **不自己 resolve**，
 * 由测试按任意顺序调用 `held[i].resolve(ack)` 决定送达顺序。
 */
function createReorderingTransport(inner: FortressTransport): {
    transport: FortressTransport;
    held: Array<{ resolve(ack: CommandAck): void; ack: CommandAck | null }>;
} {
    const held: Array<{ resolve(ack: CommandAck): void; ack: CommandAck | null }> = [];
    const transport: FortressTransport = {
        dispatch(cmd: FortressCommand, requestId: string): Promise<CommandAck> {
            const slot: { resolve(ack: CommandAck): void; ack: CommandAck | null } = {
                // 占位实现：Promise 执行器同步跑，下面那行会立刻把真正的 resolve 换进来
                resolve: () => { /* 替换前的占位 */ },
                ack: null,
            };
            held.push(slot);
            void inner.dispatch(cmd, requestId).then((a) => { slot.ack = a; });
            return new Promise<CommandAck>((resolve) => { slot.resolve = resolve; });
        },
        fetchSnapshot(requestId: string): Promise<CommandAck> {
            return inner.fetchSnapshot(requestId);
        },
        setOffline(offline: boolean): void {
            inner.setOffline(offline);
        },
        isOffline(): boolean {
            return inner.isOffline();
        },
    };
    return { transport, held };
}

sectionResearch();
runClientLayerChecks().then(() => {
    console.log('FORTRESS_SIM_TESTS_OK ' + assertions);
}).catch((e: unknown) => {
    console.error(e instanceof Error ? (e.stack ?? e.message) : String(e));
    process.exit(1);
});