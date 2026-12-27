/**
 * tests/qa-m1-final-view.ts · **QA 第三轮（终验）独立探针 —— View 侧**
 *
 * 这份文件不是工程的 `run-fortress-view.ts` 的复制品，也不 import 它：
 *   - 工程那份 329 条断言覆盖全链，用来证明"功能能跑"；
 *   - 本文件只回答两个问题（QA 自己要回答的）：
 *       ① 工程本轮的两处产品修复（`chips.push` / 体力格 `continue`）**真的对吗**——
 *          按 05 §K.1 的规格逐条量（图标 + 左对齐数值 / 占位槽「—」/ 体力 `当前/上限`），
 *          并反向确认"跳过体力格"没有连带漏掉这一格的其它刷新（命中路由 / 图标态）；
 *       ② 本轮改动有没有打坏 S3/S3.5 的既有视觉与层级（ChromeLayer 在区域之上、toast 最后、
 *          列表页底栏 CLAIMABLE 优先、returnTo 三值、详情压在列表之上）。
 *
 * 它自己编译（`tests/qa-m1-final-tsconfig.json`）、自己断言、自己报数（`QA_M1_FINAL_OK <n>`），
 * 与门禁 [13]/[14] 的配置**互不继承**——工程那份配置哪天写坏了，这份仍能独立给出结论。
 *
 * 纪律：产品代码一个字节都不改；只替换引擎（cc），数据读真 `assets/resources/fortress/*.json`。
 */

declare function require(id: string): any;
declare const __dirname: string;
declare const process: { exit(code: number): void; stdout: { write(s: string): void } };

const pathMod = require('path');
const ModuleMod = require('module');
const fsMod = require('fs');

// ── 引擎桩注入（必须在导入任何产品代码之前）────────────────────────────────────
const STUB_PATH = pathMod.join(__dirname, 'cc-runtime-stub.js');
const originalLoad = ModuleMod._load;
ModuleMod._load = function patchedLoad(request: string, parent: unknown, isMain: boolean): unknown {
    if (request === 'cc') return originalLoad.call(this, STUB_PATH, parent, isMain);
    return originalLoad.call(this, request, parent, isMain);
};

const cc = require('cc');
const contracts = require('../assets/scripts/Fortress/FortressContracts');
const stateMod = require('../assets/scripts/Fortress/State/FortressDefaultSnapshot');
const homeViewMod = require('../assets/scripts/Fortress/View/FortressHomeView');
const listViewMod = require('../assets/scripts/Fortress/View/FortressRegionListView');
const projectionMod = require('../assets/scripts/Fortress/Simulation/FortressProjection');
require('../assets/scripts/Fortress/FortressModule');

// ── 工程根（向上找 assets/resources；不写死层级）──────────────────────────────
function findProjectRoot(start: string): string {
    let dir = start;
    for (let i = 0; i < 8; i++) {
        if (fsMod.existsSync(pathMod.join(dir, 'assets', 'resources'))) return dir;
        const up = pathMod.dirname(dir);
        if (up === dir) break;
        dir = up;
    }
    throw new Error('QA: 自 ' + start + ' 向上找不到 assets/resources');
}
const ROOT = findProjectRoot(__dirname);
function readJson(rel: string): any {
    return JSON.parse(fsMod.readFileSync(pathMod.join(ROOT, rel), 'utf8'));
}
const hotspots = readJson('assets/resources/fortress/hotspots.json');
const content = readJson('assets/resources/fortress/fortress_content.json');

// ── 断言器（fail-fast：第一条不成立就退出码 1，谁都能看出是哪条）──────────────
let assertions = 0;
const sections: Record<string, number> = {};
let currentSection = 'S0';
function sec(name: string): void { currentSection = name; }
function ok(cond: boolean, label: string): void {
    if (!cond) {
        process.stdout.write('QA_M1_FINAL_FAIL ' + label + '\n');
        throw new Error('FAIL: ' + label);
    }
    assertions += 1;
    sections[currentSection] = (sections[currentSection] ?? 0) + 1;
}
function eq<T>(actual: T, expected: T, label: string): void {
    ok(actual === expected, label + '（期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual) + '）');
}
function near(actual: number, expected: number, label: string, eps = 1e-6): void {
    ok(Math.abs(actual - expected) <= eps, label + '（期望 ' + expected + '±' + eps + '，实际 ' + actual + '）');
}

// ── 节点工具 ──────────────────────────────────────────────────────────────────
const NodeCls = cc.Node;
const LabelCls = cc.Label;

function allNodes(root: any): any[] {
    const out: any[] = [];
    const stack: any[] = [root];
    while (stack.length > 0) {
        const n = stack.pop();
        out.push(n);
        for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i]);
    }
    return out;
}
function named(root: any, name: string): any[] {
    return allNodes(root).filter((n) => n.name === name);
}
function one(root: any, name: string, ctx: string): any {
    const found = named(root, name);
    if (found.length !== 1) throw new Error('FAIL: ' + ctx + ' 节点 ' + name + ' 数量应为 1，实际 ' + found.length);
    return found[0];
}
function labelOf(node: any): any {
    return node === null || node === undefined ? null : node.getComponent(LabelCls);
}
function textOf(node: any): string | null {
    const l = labelOf(node);
    return l === null ? null : l.string;
}
/** 直接子里的 'label'（胶囊里的图标字形也叫 'label'，深度搜索会撞错那个）。 */
function directText(node: any): string | null {
    for (const c of node.children) if (c.name === 'label') return textOf(c);
    return null;
}
function directLabel(node: any): any {
    for (const c of node.children) if (c.name === 'label') return labelOf(c);
    return null;
}
function sizeOf(node: any): { w: number; h: number } {
    const ut = node.getComponent(cc.UITransform);
    if (ut === null) throw new Error('FAIL: 节点 ' + node.name + ' 缺 UITransform');
    return { w: ut.contentSize.width, h: ut.contentSize.height };
}
function colorKey(c: any): string {
    return c === null || c === undefined ? 'none' : [c.r, c.g, c.b, c.a].join(',');
}
function tap(node: any): void {
    node.emit(NodeCls.EventType.TOUCH_END, new cc.EventTouch());
}

// 设计坐标 → Cocos（与产品同一份推导，但由我自己的 JSON 读数算出，不抄产品常量）
const FULL = hotspots.meta.frames.fullCanvas;
const CX = FULL.x + FULL.w / 2;
function toX(x: number, w: number): number { return x + w / 2 - CX; }

const FIXED_NOW = 1_700_000_000_000;

// ─────────────────────────────────────────────────────────────────────────────
// Q1 · 顶栏胶囊（修复① chips.push + 修复② 体力格 continue）
// ─────────────────────────────────────────────────────────────────────────────

interface ShopCall { page: string; key: string }

function buildHome(snap: any, nowMs: number): { root: any; shopCalls: ShopCall[]; dockCalls: string[]; regionCalls: string[]; view: any } {
    const shopCalls: ShopCall[] = [];
    const dockCalls: string[] = [];
    const regionCalls: string[] = [];
    const view = homeViewMod.createFortressHomeView(
        hotspots, snap, content, true, nowMs,
        (rid: string) => { regionCalls.push(rid); },
        (_key: string) => { /* chrome 左栏本期无业务 */ },
        (page: string, key: string) => { shopCalls.push({ page, key }); },
        (id: string) => { dockCalls.push(id); },
    );
    return { root: view.root, shopCalls, dockCalls, regionCalls, view };
}

function baseSnap(over: any = {}): any {
    const snap = stateMod.createDefaultOfflineSnapshot(content, FIXED_NOW);
    if (over.resources) snap.resources = { ...snap.resources, ...over.resources };
    if (over.stamina) snap.stamina = over.stamina;
    if (over.queue) snap.buildQueue = over.queue;
    return snap;
}

function chipNames(home: any): string[] {
    const chrome = one(home, 'ChromeLayer', '通用栏层');
    return chrome.children
        .filter((n: any) => n.name.indexOf('chrome_chip_') === 0)
        .map((n: any) => n.name);
}

function chip(home: any, key: string): any {
    return one(home, 'chrome_chip_' + key, '胶囊 ' + key);
}

function sectionQ1(): void {
    sec('Q1');
    const top = hotspots.screenChrome.topBar;
    const slots = top.resources.concat(top.reserved);
    const snap = baseSnap({ resources: { wood: 4321, stone: 876, material: 12, soul: 7, gold: 99999 } });
    const h = buildHome(snap, FIXED_NOW);

    // ① 登记数 / 顺序 / 唯一性
    const names = chipNames(h.root);
    eq(names.length, slots.length, 'Q1.1 顶栏胶囊数 === resources + reserved（' + slots.length + '）');
    eq(names.join('|'), slots.map((s: any) => 'chrome_chip_' + s.key).join('|'),
        'Q1.2 胶囊顺序逐格 === hotspots 槽位顺序（从左到右）');
    for (const s of slots) {
        eq(named(h.root, 'chrome_chip_' + s.key).length, 1,
            'Q1.3 胶囊 ' + s.key + ' 恰好一个节点（没有因登记/重建产生重复）');
    }

    // ② 数值文案：资源 = 值/上限（金币无分母），占位槽 = 「—」，体力 = 当前/上限
    const capBase = content.stamina.capBase;
    const staminaView = h.view.projection.hudModel(FIXED_NOW).stamina;
    eq(directText(chip(h.root, 'stamina')), staminaView.current + '/' + staminaView.cap,
        'Q1.4 体力格文案 === 当前/上限（来自投影，不是从别处抄的数）');
    eq(staminaView.cap, capBase, 'Q1.5 无卡时体力上限 === content.stamina.capBase');
    for (const s of top.resources) {
        if (s.key === 'stamina') continue;
        const v = snap.resources[s.key];
        const cap = snap.storageCap[s.key];
        const expect = s.showCap === true && typeof cap === 'number' ? v + '/' + cap : String(v);
        eq(directText(chip(h.root, s.key)), expect, 'Q1.6 资源胶囊 ' + s.key + ' 文案 === 值/上限（修复①之前这里是空串）');
    }
    for (const s of top.reserved) {
        eq(directText(chip(h.root, s.key)), '—', 'Q1.7 占位槽 ' + s.key + ' 显示「—」而不是 0');
    }
    // 反向：修复①之前"除体力外全是空串"，所以这条必须有断言能红
    for (const s of slots) {
        ok((directText(chip(h.root, s.key)) ?? '') !== '', 'Q1.8 胶囊 ' + s.key + ' 的数值区不为空串');
    }

    // ③ 05 §K.1 v3.1.1 几何：每格「最左小图标 + 右侧左对齐数值」
    //    x 由 chipX 累加 w+gap 现算（JSON 只存宽度、不存逐个 x —— 这里我也不抄产品常量，自己累加）
    const ib = top.iconBox;
    const expectX: Record<string, number> = {};
    let cursor = top.chipX;
    for (const s of slots) { expectX[s.key] = cursor; cursor += s.w + top.gap; }
    for (const s of slots) {
        const node = chip(h.root, s.key);
        near(sizeOf(node).w, s.w, 'Q1.9 胶囊 ' + s.key + ' 宽 === 槽位 w');
        near(node.getPosition().x, toX(expectX[s.key], s.w),
            'Q1.10 胶囊 ' + s.key + ' x === chipX 累加 w+gap 的推导值（不写死坐标）');
        const icon = one(node, 'chrome_chip_icon_' + s.key, '图标底板 ' + s.key);
        near(sizeOf(icon).w, ib.size, 'Q1.11 图标盒宽 === iconBox.size（' + s.key + '）');
        near(sizeOf(icon).h, ib.size, 'Q1.12 图标盒高 === iconBox.size（' + s.key + '）');
        // 图标左沿 = 胶囊左沿 + padLeft → 中心偏移相对胶囊中心
        const expectIconCx = ib.padLeft + ib.size / 2 - s.w / 2;
        near(icon.getPosition().x, expectIconCx, 'Q1.13 图标贴胶囊最左侧（padLeft 来自 JSON，' + s.key + '）');
        const lab = directLabel(node);
        ok(lab !== null, 'Q1.14 胶囊 ' + s.key + ' 有直接子数值 Label');
        eq(lab.horizontalAlign, (LabelCls.HorizontalAlign as any).LEFT,
            'Q1.15 数值左对齐（05 §K.1 v3.1.1：居中会把数字与图标推开，' + s.key + '）');
        const textW = s.w - ib.padLeft - ib.size - ib.gap - ib.padRight;
        near(sizeOf(node).w - textW, ib.padLeft + ib.size + ib.gap + ib.padRight,
            'Q1.16 数值区宽 = w − (padLeft+icon+gap+padRight)（' + s.key + '）');
        const labNode = node.children.filter((c: any) => c.name === 'label')[0];
        const expectLabCx = (ib.padLeft + ib.size + ib.gap) + textW / 2 - s.w / 2;
        near(labNode.getPosition().x, expectLabCx,
            'Q1.17 数值区紧接图标右侧（图标右沿 + gap，' + s.key + '）');
        near(sizeOf(labNode).w, textW, 'Q1.18 数值区内容宽 === 推导值（' + s.key + '）');
    }
    for (let i = 1; i < slots.length; i++) {
        const prev = chip(h.root, slots[i - 1].key);
        const cur = chip(h.root, slots[i].key);
        const prevRight = prev.getPosition().x + sizeOf(prev).w / 2;
        const curLeft = cur.getPosition().x - sizeOf(cur).w / 2;
        near(curLeft - prevRight, top.gap, 'Q1.19 胶囊 ' + slots[i].key + ' 与前一格间隙 === topBar.gap');
    }

    // ④ 修复②的反向检查：跳过体力格**没有**连带丢掉这一格的其它刷新
    //    4a 命中路由（点体力格 = 进商城体力页；点金币格 = 金币页）
    tap(chip(h.root, 'stamina'));
    eq(h.shopCalls.length, 1, 'Q1.20 点体力格触发一次商城路由（continue 不影响命中区）');
    eq(h.shopCalls[0]?.key, 'stamina', 'Q1.21 路由 key === stamina');
    eq(h.shopCalls[0]?.page, top.shopRoute.page, 'Q1.22 路由 page === topBar.shopRoute.page');
    tap(chip(h.root, 'gold'));
    eq(h.shopCalls.length, 2, 'Q1.23 点金币格也触发路由（逐格都可点）');
    eq(h.shopCalls[1]?.key, 'gold', 'Q1.24 金币格路由 key === gold');
    tap(chip(h.root, top.reserved[0].key));
    eq(h.shopCalls.length, 2, 'Q1.25 占位槽不接商城路由（点了不跳空页）');
    // 4b 图标/数值态：占位槽的数值是暗色、资源格是常规色；体力格不得被刷成占位态的底色
    //    注：图标字形在**所有**格建时就定成暗色（buildChip 里 COLOR_TEXT_DIM），
    //    所以「图标色」不能用来区分占位与否——真正的区分在数值色与底色（Q1.26 / Q1.27）。
    const dimKey = colorKey(directLabel(chip(h.root, top.reserved[0].key)).color);
    const soulTextKey = colorKey(directLabel(chip(h.root, 'soul')).color);
    ok(dimKey !== soulTextKey, 'Q1.26 占位槽数值是暗色、资源格是常规色（两种态确实不同）');
    const staminaBg = colorKey((chip(h.root, 'stamina').getComponent(cc.Graphics) as any).ops.slice(-1)[0].fillColor);
    const reservedBg = colorKey((chip(h.root, top.reserved[0].key).getComponent(cc.Graphics) as any).ops.slice(-1)[0].fillColor);
    ok(staminaBg !== reservedBg, 'Q1.27 体力格底色 ≠ 占位槽底色（没被通用分支刷成占位态）');

    // ⑤ 体力满/未满都不变色（05 §K.1「满时数字不变色」），资源满仓才变色
    const fullHome = buildHome(baseSnap({ stamina: { current: capBase, lastRegenAt: FIXED_NOW, cards: {} } }), FIXED_NOW);
    const lowHome = buildHome(baseSnap({ stamina: { current: 3, lastRegenAt: FIXED_NOW, cards: {} } }), FIXED_NOW);
    eq(directText(chip(fullHome.root, 'stamina')), capBase + '/' + capBase, 'Q1.28 满体力显示 上限/上限');
    eq(directText(chip(lowHome.root, 'stamina')), '3/' + capBase, 'Q1.29 未满体力显示 当前/上限');
    eq(colorKey(directLabel(chip(fullHome.root, 'stamina')).color), colorKey(directLabel(chip(lowHome.root, 'stamina')).color),
        'Q1.30 体力满/未满数值颜色相同（体力不是仓储，不套满仓三重编码）');

    const woodCap = snap.storageCap['wood'];
    const capHome = buildHome(baseSnap({ resources: { wood: woodCap, stone: 1, material: 1, soul: 1, gold: 1 } }), FIXED_NOW);
    const notCapHome = buildHome(baseSnap({ resources: { wood: woodCap - 1, stone: 1, material: 1, soul: 1, gold: 1 } }), FIXED_NOW);
    eq(directText(chip(capHome.root, 'wood')), woodCap + '/' + woodCap, 'Q1.31 木材满仓文案 === 上限/上限');
    ok(colorKey(directLabel(chip(capHome.root, 'wood')).color) !== colorKey(directLabel(chip(notCapHome.root, 'wood')).color),
        'Q1.32 满仓木材变色、未满不变色（通用分支的 atCap 编码仍在工作）');

    // ⑥ setSnapshot 之后：数值跟着变，且没有产生重复胶囊（登记表被真的使用）
    const next = baseSnap({ resources: { wood: 111, stone: 222, material: 333, soul: 444, gold: 555 } });
    h.view.setSnapshot(next, FIXED_NOW);
    eq(directText(chip(h.root, 'wood')), '111/' + snap.storageCap['wood'], 'Q1.33 setSnapshot 后木材文案已刷新（修复① 的登记表生效）');
    eq(directText(chip(h.root, 'gold')), '555', 'Q1.34 setSnapshot 后金币（无分母）只显示存量');
    eq(directText(chip(h.root, 'stamina')), '150/150', 'Q1.35 setSnapshot 不污染体力格（仍是 当前/上限）');
    eq(chipNames(h.root).length, slots.length, 'Q1.36 多轮刷新后胶囊节点数不变（无重建/无重复）');
    h.view.setSnapshot(next, FIXED_NOW);
    eq(chipNames(h.root).length, slots.length, 'Q1.37 连续两次 setSnapshot 仍不重复');

    // ⑦ 只推进时钟（不 setSnapshot）：体力按 5 分钟 1 点自己涨，HUD 跟着变
    const staminaHome = buildHome(baseSnap({ stamina: { current: 10, lastRegenAt: FIXED_NOW, cards: {} } }), FIXED_NOW);
    eq(directText(chip(staminaHome.root, 'stamina')), '10/' + capBase, 'Q1.38 tick 前体力 = 10');
    staminaHome.view.tick(1.0, FIXED_NOW + content.stamina.regenSecPerPoint * 1000);
    eq(directText(chip(staminaHome.root, 'stamina')), '11/' + capBase,
        'Q1.39 只 tick（不 setSnapshot）→ 体力按 regenSecPerPoint 涨到 11（HUD 用的是注入时钟）');

    // ⑧ dock / 左栏 / 区域：本轮没碰，但顺手确认没被 chips 改动带坏
    const dockEntries = hotspots.meta.constraints.dockHitAreas.entries;
    eq(dockEntries.length, 5, 'Q1.40 dock 入口数 === 5（落位数据）');
    for (const e of dockEntries) {
        const n = one(h.root, 'dock_' + e.id, 'dock ' + e.id);
        ok(n.getComponent(cc.Button) !== null, 'Q1.41 dock ' + e.id + ' 挂 Button（可点）');
        near(sizeOf(n).w, e.w, 'Q1.42 dock ' + e.id + ' 宽 === entries[].w');
    }
    tap(one(h.root, 'dock_' + dockEntries[0].id, 'dock 首入口'));
    eq(h.dockCalls.length, 1, 'Q1.43 dock 点击仍能路由（返回 ' + h.dockCalls[0] + '）');

    // ⑨ 层级：ChromeLayer 必须压在区域节点之上（胶囊命中才不会被区域热点抢走）
    const chromeNode = one(h.root, 'ChromeLayer', '通用栏层');
    const rootChildren = h.root.children.map((n: any) => n.name);
    const chromeIdx = rootChildren.indexOf('ChromeLayer');
    const regionIdx = rootChildren.map((n: string, i: number) => (n.indexOf('region_') === 0 ? i : -1)).filter((i: number) => i >= 0);
    ok(regionIdx.length > 0, 'Q1.44 主城有区域节点（' + regionIdx.length + ' 个）');
    ok(chromeIdx > Math.max(...regionIdx), 'Q1.45 ChromeLayer 索引 > 所有区域节点索引（通用栏压在区域之上）');
    eq(rootChildren[rootChildren.length - 1], 'home_toast', 'Q1.46 toast 是主城最后加入的节点（渲染最上层）');
    ok(chromeNode.children.length > 0, 'Q1.47 ChromeLayer 非空');

    h.view.destroy();
    fullHome.view.destroy();
    lowHome.view.destroy();
    capHome.view.destroy();
    notCapHome.view.destroy();
    staminaHome.view.destroy();
}

// ─────────────────────────────────────────────────────────────────────────────
// Q2 · 回归抽查：列表页底栏 CLAIMABLE 优先 / returnTo 三值 / 详情层级
// ─────────────────────────────────────────────────────────────────────────────

function sectionQ2(): void {
    sec('Q2');
    const queueItem = {
        queueId: 7, taskType: contracts.TASK_TYPE.UPGRADE, queueSlot: 1, targetLevel: 2,
        buildingId: 'HL01', startedAt: FIXED_NOW - 700000, completeAt: FIXED_NOW - 100000,
        status: contracts.BUILD_QUEUE_STATUS.COMPLETE_PENDING_CLAIM, cancelRefundRate: 1,
    };
    const snap = baseSnap({ resources: { wood: 9000, stone: 3000, material: 2000, soul: 2000, gold: 15000 }, queue: [queueItem] });
    const proj = projectionMod.createFortressProjection(snap, content, hotspots, FIXED_NOW);
    const rows = proj.regionRows('R01');
    const options = {
        now: () => FIXED_NOW,
        onUpgrade: () => { /* 探针不接业务 */ },
        onCancel: () => { /* 同上 */ },
        onClaim: () => { /* 同上 */ },
        onDetail: () => { /* 同上 */ },
    };

    // ① 底栏：有 CLAIMABLE 行时主按钮必须是「全部收取」
    const list = listViewMod.createFortressRegionListView('R01', hotspots, rows, 'fortress', options);
    const texts = allNodes(list.root).map((n) => textOf(n)).filter((t) => t !== null) as string[];
    ok(texts.indexOf('全部收取') >= 0, 'Q2.1 有 CLAIMABLE 行 → 底栏主按钮「全部收取」（优先于升级）');
    ok(texts.indexOf('升级最便宜项') < 0, 'Q2.2 同时有可升级行时也不抢（CLAIMABLE 优先）');
    list.destroy();

    // ② 无 CLAIMABLE 时退回「升级最便宜项」
    const snap2 = baseSnap({ resources: { wood: 9000, stone: 3000, material: 2000, soul: 2000, gold: 15000 } });
    const proj2 = projectionMod.createFortressProjection(snap2, content, hotspots, FIXED_NOW);
    const list2 = listViewMod.createFortressRegionListView('R01', hotspots, proj2.regionRows('R01'), 'fortress', options);
    const texts2 = allNodes(list2.root).map((n) => textOf(n)).filter((t) => t !== null) as string[];
    ok(texts2.indexOf('升级最便宜项') >= 0, 'Q2.3 无 CLAIMABLE → 底栏退回「升级最便宜项」');
    list2.destroy();

    // ③ returnTo 三值都能构造；第四值必须 fail-fast（契约里没有 home）
    eq(contracts.RETURN_TO_VALUES.length, 3, 'Q2.4 returnTo 合法值恰好三值');
    for (const v of contracts.RETURN_TO_VALUES) {
        const view = listViewMod.createFortressRegionListView('R01', hotspots, rows, v, options);
        eq(view.root.name, 'RegionListView_R01', 'Q2.5 returnTo=' + v + ' 可构造且根名正确');
        view.destroy();
    }
    let threw = false;
    try {
        listViewMod.createFortressRegionListView('R01', hotspots, rows, 'home', options);
    } catch (e) {
        threw = /invalid returnTo/.test((e as Error).message);
    }
    ok(threw, 'Q2.6 returnTo="home"（契约外的值）被 fail-fast 拦住');

    // ④ Module 级层级：主城 < 列表 < 详情（详情从列表进 → 压在列表之上）
    const factory = contracts.getFortressModuleFactory();
    const handle = factory({
        snapshot: snap, hotspots: null, content: null, onExitToBattle: () => { /* 不切战斗 */ },
    });
    ok(handle.readOnly === false, 'Q2.7 resources.load 走桩读盘成功 → 非降级只读态');
    const scene = new NodeCls('Scene');
    cc.director.__setScene(scene);
    handle.mount(scene);
    const moduleRoot = scene.children[0];
    eq(moduleRoot.name, 'FortressModuleRoot', 'Q2.8 模块根节点名');
    const home = one(moduleRoot, 'FortressHomeRoot', '主城壳');

    tap(one(home, 'region_R02', '区域 R02'));
    const listNode = one(moduleRoot, 'RegionListView_R02', '列表页 R02');
    ok(moduleRoot.children.indexOf(listNode) > moduleRoot.children.indexOf(home),
        'Q2.9 列表页渲染在主城之上（重挂置顶生效）');
    handle.tick(0.6);
    const rowNodes = listNode.children.filter((n: any) => n.name === 'row' && n.active);
    ok(rowNodes.length > 0, 'Q2.10 列表页有活性行（' + rowNodes.length + '）');
    // 展开 → 查看详情
    tap(one(rowNodes[0], 'row_hit', '第一行命中区'));
    tap(one(rowNodes[0], 'btn_detail', '查看详情按钮'));
    const detailName = rowNodes[0].name;
    const detailNodes = moduleRoot.children.filter((n: any) => n.name.indexOf('BuildingDetail_') === 0);
    ok(detailNodes.length === 1, 'Q2.11 详情面板恰好一个节点（' + detailName + '）');
    ok(moduleRoot.children.indexOf(detailNodes[0]) > moduleRoot.children.indexOf(listNode),
        'Q2.12 详情渲染在列表之上（refreshViews 的重挂顺序没被改动）');
    ok(moduleRoot.children.indexOf(home) < moduleRoot.children.indexOf(listNode),
        'Q2.13 主城仍在列表之下');
    // 关详情 → 回列表（替换式导航）
    tap(one(detailNodes[0], 'detail_close', '详情关闭键'));
    handle.tick(0.6);
    ok(moduleRoot.children.indexOf(one(moduleRoot, 'RegionListView_R02', '列表页 R02')) >= 0,
        'Q2.14 关详情后列表仍在（没有被一起关掉）');
    handle.destroy();
}

// ─────────────────────────────────────────────────────────────────────────────
// 主流程
// ─────────────────────────────────────────────────────────────────────────────

try {
    sectionQ1();
    sectionQ2();
    const parts = Object.keys(sections).map((k) => k + '=' + sections[k]).join(' ');
    process.stdout.write('QA_M1_FINAL_SECTIONS ' + parts + '\n');
    process.stdout.write('QA_M1_FINAL_OK ' + assertions + '\n');
} catch (e) {
    process.stdout.write((e as Error).message + '\n');
    process.stdout.write((e as Error).stack + '\n');
    process.exit(1);
}
