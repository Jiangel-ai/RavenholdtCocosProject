/**
 * tests/run-fortress-view.ts · **View 层 headless 执行链**（M1 双建筑闭环的验证补盲）
 *
 * 背景（为什么需要这一份）：
 *   门禁 [13] `typecheck:view` 只能证明 View 层「编得过」。`tests/cc-unified-shim.d.ts` 是冻结的类型桩，
 *   运行时没有 `cc` 模块，所以 View/** 与 FortressModule.ts 从未被任何门禁**执行**过——
 *   真机走查因此成了唯一证据。本文件用 `tests/cc-runtime-stub.ts`（同一声明面的运行时桩）把
 *   真 Contract / State / Simulation / View / Module 全部拉起来，在 Node 里跑一整套 UI 断言。
 *
 * 三条纪律：
 *   1. **不打桩产品逻辑**：唯一被替换的是引擎（cc）。Module / Client / Authority / Projection / View
 *      全是产品代码原样执行；数据来自真 `assets/resources/fortress/*.json`（经桩的 resources.load 读盘）。
 *   2. **零真实时钟**：全局只注入一个固定时钟（`installFixedClock`），断言里没有一处读 `Date.now()`。
 *      Module 的唯一时钟源是 `Date.now()`，所以注入点只能在 Date 上——这是注入，不是读取。
 *   3. **不许同义反复**：每条断言都读「UI 上的东西」（节点文本 / 节点相对顺序 / 图形绘制记录 /
 *      待确认命令数）并与它应当反映的状态对比；不断言常量等于自己的字面量，也不只断 `ok===true`。
 *      尤其：「收取入账多少」不写死数字，而是读 UI 自己播报的增量（toast / 详情「待收取」行），
 *      再要求实际资源变化与之相等——这样投影预览与权威结算两套代码必须给出同一个数。
 *
 * 运行：npm run test:fortress-view（= tsc -p tests/tsconfig.view-run.json + node <产物>）
 * 成功标志：最后一行 `FORTRESS_VIEW_TESTS_OK <断言数>`；门禁 [14] 同时校验「跑通」与「断言数 ≥ 阈值」。
 */

declare function require(id: string): any;
declare function setImmediate(callback: () => void): void;
declare const __dirname: string;
declare const process: {
    exit(code: number): void;
    stdout: { write(s: string): void };
};

const pathMod = require('path');
const ModuleMod = require('module');
const fsMod = require('fs');

/**
 * `cc` 在编译期由 tsconfig 的 `paths` 指向本桩；但 **tsc 不会改写模块说明符**，
 * 运行时 `require('cc')` 仍会去找 node_modules/cc。故在**导入任何产品代码之前**把 `cc`
 * 解析到已编译的桩文件（.build-view-run/tests/cc-runtime-stub.js）。这是唯一可行的注入点。
 */
const STUB_PATH = pathMod.join(__dirname, 'cc-runtime-stub.js');
const originalLoad = ModuleMod._load;
ModuleMod._load = function patchedLoad(request: string, parent: unknown, isMain: boolean): unknown {
    if (request === 'cc') return originalLoad.call(this, STUB_PATH, parent, isMain);
    return originalLoad.call(this, request, parent, isMain);
};

// ── 引擎（桩）与产品代码：值走 require（顺序敏感，必须在 _load 打补丁之后）──────────
//    用 requireTyped<T>() 而不是 `require(...) as T`：后者在跨行写法下会被 ASI 拆坏（已踩过）。
function requireTyped<T>(id: string): T {
    return require(id) as T;
}

const cc = requireTyped<typeof import('cc')>('cc');
const contracts = requireTyped<typeof import('../assets/scripts/Fortress/FortressContracts')>(
    '../assets/scripts/Fortress/FortressContracts',
);
// 侧效导入：FortressModule 顶层调用 registerFortressModuleFactory（整条 View 链在此被真实装配）
requireTyped<unknown>('../assets/scripts/Fortress/FortressModule');
const stateModule = requireTyped<typeof import('../assets/scripts/Fortress/State/FortressDefaultSnapshot')>(
    '../assets/scripts/Fortress/State/FortressDefaultSnapshot',
);
const contentModule = requireTyped<typeof import('../assets/scripts/Fortress/State/FortressContent')>(
    '../assets/scripts/Fortress/State/FortressContent',
);
const projectionModule = requireTyped<typeof import('../assets/scripts/Fortress/Simulation/FortressProjection')>(
    '../assets/scripts/Fortress/Simulation/FortressProjection',
);
const fortressSimulationModule = requireTyped<typeof import('../assets/scripts/Fortress/Simulation/FortressSimulation')>(
    '../assets/scripts/Fortress/Simulation/FortressSimulation',
);
const listViewModule = requireTyped<typeof import('../assets/scripts/Fortress/View/FortressRegionListView')>(
    '../assets/scripts/Fortress/View/FortressRegionListView',
);
// S9W 用：把 transport 显式注入（module 内部是自建 mock，拿不到句柄，读不到幂等表命中数）
const clientModule = requireTyped<typeof import('../assets/scripts/Fortress/State/FortressClient')>(
    '../assets/scripts/Fortress/State/FortressClient',
);
const mockServerModule = requireTyped<
    typeof import('../assets/scripts/Fortress/State/Transport/FortressMockServer')
>('../assets/scripts/Fortress/State/Transport/FortressMockServer');

const {
    BUILD_QUEUE_STATUS, TASK_TYPE, RETURN_TO_VALUES, getFortressModuleFactory, researchSlotsAt,
} = contracts;
const { createDefaultOfflineSnapshot } = stateModule;
const { parseFortressContent } = contentModule;
const { createFortressProjection, formatRate } = projectionModule;
const { createFortressRegionListView, resolveEasing } = listViewModule;
const { createFortressClient } = clientModule;
const { createFortressMockServer } = mockServerModule;

// ── 类型（编译期；运行期已擦除）─────────────────────────────────────────────────
import type { Node } from 'cc';
import type {
    FortressContent, FortressModuleHandle, FortressModuleOptions, FortressSnapshot,
    HotspotsDocument, ReturnTo, BuildQueueItemDTO, RegionRow, SettlementEvent,
    FortressTransport, FortressCommand, CommandAck,
} from '../assets/scripts/Fortress/FortressContracts';

/** mock server 的句柄类型（含测试专用的幂等命中数）。 */
type MockServer = ReturnType<typeof createFortressMockServer>;

// ─────────────────────────────────────────────────────────────────────────────
// 断言器
// ─────────────────────────────────────────────────────────────────────────────

let assertions = 0;
const observations: string[] = [];

function fail(message: string): never {
    throw new Error('FAIL: ' + message);
}

/** 必须成立；不成立立刻抛（退出码 1，门禁 [14] 红）。 */
function check(cond: boolean, label: string): void {
    if (!cond) fail(label);
    assertions += 1;
}

function show(v: unknown): string {
    if (typeof v === 'string') return JSON.stringify(v);
    if (v === null || v === undefined) return String(v);
    if (typeof v === 'object') {
        // 节点树是循环引用（parent ↔ children），JSON.stringify 会炸——断言消息里只印身份
        const asNode = v as { name?: unknown; isValid?: unknown };
        if (typeof asNode.name === 'string' && 'isValid' in asNode) {
            return 'Node(' + asNode.name + ', valid=' + String(asNode.isValid) + ')';
        }
    }
    try {
        return JSON.stringify(v);
    } catch (_e) {
        return String(v);
    }
}

function checkEq<T>(actual: T, expected: T, label: string): void {
    check(actual === expected, label + '（期望 ' + show(expected) + '，实际 ' + show(actual) + '）');
}

function checkNear(actual: number, expected: number, label: string, eps = 1e-6): void {
    check(Math.abs(actual - expected) <= eps,
        label + '（期望 ' + expected + ' ± ' + eps + '，实际 ' + actual + '）');
}

function checkIncludes(text: string | null, needle: string, label: string): void {
    check(text !== null && text.indexOf(needle) >= 0,
        label + '（期望包含 ' + show(needle) + '，实际 ' + show(text) + '）');
}

function checkNotIncludes(text: string | null, needle: string, label: string): void {
    check(text === null || text.indexOf(needle) < 0,
        label + '（期望不含 ' + show(needle) + '，实际 ' + show(text) + '）');
}

/** 必须抛错，且消息匹配（fail-fast 红线的唯一可验证形态）。 */
function checkThrows(fn: () => void, pattern: RegExp, label: string): void {
    let caught: Error | null = null;
    try {
        fn();
    } catch (e) {
        caught = e as Error;
    }
    if (caught === null) fail(label + '（期望抛错，实际没有抛）');
    check(pattern.test(caught.message), label + '（消息 ' + show(caught.message) + ' 不匹配 ' + pattern + '）');
}

/**
 * 记录观察（不判红）：仅用于「当前实现的可疑行为」——写进回传的缺陷清单，
 * 而不是把 bug 断言成"正确"。与 qa-m1-verify.ts 的 `observe` 同一纪律。
 */
function observe(label: string, cond: boolean, detail: string): void {
    observations.push((cond ? 'OK   ' : 'VIEW_OBSERVATION ') + label + ' :: ' + detail);
}

// ─────────────────────────────────────────────────────────────────────────────
// 注入时钟（全链唯一时间源 = Module.nowMs() = Date.now() + 偏移）
// ─────────────────────────────────────────────────────────────────────────────

/** 固定 epoch（2023-11-14T22:13:20Z）：所有绝对时刻都从这里推，零真实时钟。 */
const FIXED_NOW = 1_700_000_000_000;
const MS_PER_SEC = 1000;
const MS_PER_HOUR = 3600 * MS_PER_SEC;

let clockNow = FIXED_NOW;
const realDateNow = Date.now;

function installFixedClock(): void {
    Date.now = (): number => clockNow;
}

function restoreClock(): void {
    Date.now = realDateNow;
}

function setNow(ms: number): void {
    clockNow = ms;
}

function advanceClock(ms: number): void {
    clockNow += ms;
}

/** 把微任务队列跑空：transport.dispatch 是 Promise，回执处理链全在微任务里。 */
function flushAcks(): Promise<void> {
    return new Promise<void>((resolve) => { setImmediate(resolve); });
}

// ─────────────────────────────────────────────────────────────────────────────
// 数据：真 resources JSON（经 cc 桩读盘）+ 真解析器
// ─────────────────────────────────────────────────────────────────────────────

/** 向上找含 assets/resources 的工程根（产物在 tests/.build-view-run 下，深度不该被写死）。 */
function findProjectRoot(start: string): string {
    let dir = start;
    for (let i = 0; i < 8; i++) {
        if (fsMod.existsSync(pathMod.join(dir, 'assets', 'resources'))) return dir;
        const up = pathMod.dirname(dir);
        if (up === dir) break;
        dir = up;
    }
    fail('找不到工程根（自 ' + start + ' 向上没有 assets/resources）');
}

const PROJECT_ROOT = findProjectRoot(__dirname);
const HOTSPOTS_PATH = pathMod.join(PROJECT_ROOT, 'assets', 'resources', 'fortress', 'hotspots.json');
const CONTENT_PATH = pathMod.join(PROJECT_ROOT, 'assets', 'resources', 'fortress', 'fortress_content.json');

function readJson(file: string): unknown {
    if (!fsMod.existsSync(file)) fail('数据文件缺失：' + file);
    return JSON.parse(fsMod.readFileSync(file, 'utf8'));
}

const hotspots = readJson(HOTSPOTS_PATH) as HotspotsDocument;
const parsedContent = parseFortressContent(readJson(CONTENT_PATH));
if (parsedContent === null) fail('fortress_content.json 解析失败（parseFortressContent 返回 null）');
const content: FortressContent = parsedContent;

const FULL = hotspots.meta.frames.fullCanvas;
const CX = FULL.x + FULL.w / 2;
const CY = FULL.y + FULL.h / 2;
/** 设计坐标（左上原点）→ Cocos 中心原点：与 View 内部同一算式（断言现算，不抄结果值）。 */
const toX = (x: number, w: number): number => x + w / 2 - CX;
const toY = (y: number, h: number): number => CY - (y + h / 2);

const PAGE = hotspots.regionListPage;
const PANEL = PAGE.panel;
const CHROME = hotspots.screenChrome;
/** dockHitAreas 在 meta.constraints 的开放索引里，按 JSON 实际形状收窄一次。 */
interface DockAreas { entries: Array<{ id: string; x: number; w: number }> }
const DOCK_ENTRIES: DockAreas['entries'] =
    (hotspots.meta.constraints.dockHitAreas as DockAreas).entries;

// ─────────────────────────────────────────────────────────────────────────────
// 节点工具（断言全部读真节点树，不读产品内部变量）
// ─────────────────────────────────────────────────────────────────────────────

function allNodes(root: Node): Node[] {
    const out: Node[] = [];
    const stack: Node[] = [root];
    while (stack.length > 0) {
        const n = stack.pop() as Node;
        out.push(n);
        for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i]);
    }
    return out;
}

function named(root: Node, name: string): Node[] {
    return allNodes(root).filter((n) => n.name === name);
}

function firstNamed(root: Node, name: string): Node | null {
    const found = named(root, name);
    return found.length > 0 ? found[0] : null;
}

/** 唯一命名节点：数量必须恰好 1，否则断言消息里直接说清"缺了还是重了"。 */
function oneNamed(root: Node, name: string, ctx: string): Node {
    const found = named(root, name);
    if (found.length !== 1) {
        fail(ctx + '：节点 ' + name + ' 数量应为 1，实际 ' + found.length);
    }
    return found[0];
}

function maybeNamed(root: Node, name: string): Node | null {
    const found = named(root, name);
    return found.length > 0 ? found[0] : null;
}

function labelTextOf(node: Node | null): string | null {
    if (node === null) return null;
    const label = node.getComponent(cc.Label);
    return label === null ? null : label.string;
}

function allLabelTexts(root: Node): string[] {
    const out: string[] = [];
    for (const n of allNodes(root)) {
        const t = labelTextOf(n);
        if (t !== null) out.push(t);
    }
    return out;
}

/**
 * 取**直接子**里那个名为 'label' 的文本节点。
 * 不能用深度搜索：胶囊里图标占位字也是一个叫 'label' 的节点（`体`/`金`…），
 * 深度搜索会先撞到它，把"数值文本"断言悄悄换成"图标字形"（这类断言还能一直绿）。
 */
function directChildLabel(node: Node): string | null {
    for (const child of node.children) {
        if (child.name !== 'label') continue;
        return labelTextOf(child);
    }
    return null;
}

function sizeOf(node: Node): { w: number; h: number } {
    const ut = node.getComponent(cc.UITransform);
    if (ut === null) fail('节点 ' + node.name + ' 缺少 UITransform（无法读取尺寸）');
    return { w: ut.contentSize.width, h: ut.contentSize.height };
}

function indexInParent(node: Node, ctx: string): number {
    const p = node.parent;
    if (p === null) fail(ctx + '：节点 ' + node.name + ' 没有父节点');
    return (p as Node).children.indexOf(node);
}

/** 模拟一次手指抬起（View 的全部交互都挂在 TOUCH_END 上）。 */
function tap(node: Node): void {
    node.emit(cc.Node.EventType.TOUCH_END, new cc.EventTouch());
}

function tapByName(root: Node, name: string, ctx: string): void {
    tap(oneNamed(root, name, ctx));
}

/**
 * 从 UI 文案里取出「某资源 +N」的增量。两种既有写法都要认：
 *   · 详情「待收取：木材 +23」   → `${name} {N}`
 *   · toast 汇总「· +木材 140」 → `+${name} {N}`（amountTextOf 把 + 放在名字前）
 * 用途：让"实际入账"与"UI 自己播报的数"对齐——不写死产量数字，也不让测试替产品算公式。
 */
function amountFromText(text: string | null, resourceName: string): number | null {
    if (text === null) return null;
    const patterns = ['\\+' + resourceName + ' (\\d+)', resourceName + ' \\+(\\d+)'];
    for (const pattern of patterns) {
        const m = new RegExp(pattern).exec(text);
        if (m !== null) return Number(m[1]);
    }
    return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 场景脚手架
// ─────────────────────────────────────────────────────────────────────────────

interface Harness {
    handle: FortressModuleHandle;
    scene: Node;
    moduleRoot: Node;
    home: Node;
}

/** 当前场景所用快照（断言"期望值"时读同一份输入，而不是在断言里写死 9 / 2 之类的数）。 */
let currentSnapshot: FortressSnapshot = createDefaultOfflineSnapshot(content, FIXED_NOW);

/** 用注入快照拉起一个真 Module（resources.load 走真实落位/内容 JSON）。 */
function startHarness(snapshot: FortressSnapshot): Harness {
    currentSnapshot = snapshot;
    const factory = getFortressModuleFactory();
    const options: FortressModuleOptions = {
        snapshot,
        hotspots: null,   // 刻意不直接注入：逼它走 resources.load（桩读盘）这条真路径
        content: null,
        onExitToBattle: () => { /* 本文件只验要塞，不切战斗 */ },
    };
    const handle = factory(options);
    if (handle.readOnly) fail('降级只读：resources.load 没拿到落位/内容数据（桩读盘失败或 JSON 不合规）');
    const scene = new cc.Node('Scene');
    cc.director.__setScene(scene);
    handle.mount(scene);
    const moduleRoot = scene.children[0];
    if (moduleRoot === undefined) fail('mount 之后场景里没有模块根节点');
    if (moduleRoot.name !== 'FortressModuleRoot') {
        fail('模块根节点名应为 FortressModuleRoot，实际 ' + moduleRoot.name);
    }
    const home = oneNamed(moduleRoot, 'FortressHomeRoot', '主城壳');
    return { handle, scene, moduleRoot, home };
}

/** 推进若干帧；用于滑入/滑出/toast 这类按 dt 的插值。 */
function tick(h: Harness, dt: number, times = 1): void {
    for (let i = 0; i < times; i++) h.handle.tick(dt);
}

function settleSlide(h: Harness): void {
    tick(h, PANEL.slideMs / MS_PER_SEC + 0.02);
}

function baseSnapshot(resources: Record<string, number>): FortressSnapshot {
    const snap = createDefaultOfflineSnapshot(content, FIXED_NOW);
    snap.resources = { ...snap.resources, ...resources };
    return snap;
}

function makeQueueItem(over: Partial<BuildQueueItemDTO> & { buildingId: string }): BuildQueueItemDTO {
    return {
        queueId: 1,
        taskType: TASK_TYPE.UPGRADE,
        queueSlot: 1,
        targetLevel: 2,
        startedAt: FIXED_NOW - 700 * MS_PER_SEC,
        completeAt: FIXED_NOW - 100 * MS_PER_SEC,   // 已到点
        status: BUILD_QUEUE_STATUS.COMPLETE_PENDING_CLAIM,
        cancelRefundRate: 1,
        ...over,
        buildingId: over.buildingId,
    };
}

// ── 常用句柄 ────────────────────────────────────────────────────────────────

function chromeLayer(h: Harness): Node {
    return oneNamed(h.home, 'ChromeLayer', '通用栏层');
}

function chipNodes(h: Harness): Node[] {
    return chromeLayer(h).children.filter((n) => n.name.indexOf('chrome_chip_') === 0);
}

function chipText(h: Harness, key: string): string | null {
    const chip = oneNamed(h.home, 'chrome_chip_' + key, '顶栏胶囊 ' + key);
    return directChildLabel(chip);
}

/** 胶囊里显示的存量（`9000/11400` → 9000）。 */
function chipValue(h: Harness, key: string): number {
    const text = chipText(h, key);
    if (text === null) fail('胶囊 ' + key + ' 没有文本');
    const n = Number((text as string).split('/')[0]);
    if (!Number.isFinite(n)) fail('胶囊 ' + key + ' 的数值不可解析：' + show(text));
    return n;
}

function dockNode(h: Harness, entryId: string): Node {
    return oneNamed(h.home, 'dock_' + entryId, 'dock 入口 ' + entryId);
}

function dockLabelText(h: Harness, entryId: string): string | null {
    return directChildLabel(dockNode(h, entryId));
}

/** 区域固定名称牌文字：锁定也保留区名，独立 L1 锁角标表示解锁要求。 */
function regionL1Text(h: Harness, regionId: string): string | null {
    const region = oneNamed(h.home, 'region_' + regionId, '区域节点 ' + regionId);
    const stateLayer = oneNamed(region, 'StateLayer', regionId + ' 状态层');
    const name = oneNamed(stateLayer, 'RegionNameText', regionId + ' 固定名称牌文字');
    return labelTextOf(name);
}

/** L2 内部状态节点原短文案（已隐藏，不再作为可见 UI）：满/收/待收/+N。 */
function l2Texts(h: Harness, regionId: string): string[] {
    const region = oneNamed(h.home, 'region_' + regionId, '区域节点 ' + regionId);
    const layer = oneNamed(region, 'IndicatorLayer', regionId + ' 指示层');
    return layer.children.map((child) => {
        const t = labelTextOf(child);
        return t === null ? '<no-label>' : t;
    });
}

function toastOf(root: Node, nodeName: string, ctx: string): { active: boolean; text: string | null } {
    const node = oneNamed(root, nodeName, ctx);
    return { active: node.active, text: directChildLabel(node) };
}

function activeRows(list: Node): Node[] {
    return list.children.filter((n) => n.name === 'row' && n.active);
}

function rowLabelText(row: Node | null): string | null {
    return row === null ? null : labelTextOf(firstNamed(row, 'row_label'));
}

function rowByText(list: Node, needle: string): Node | null {
    for (const row of activeRows(list)) {
        const text = rowLabelText(row);
        if (text !== null && text.indexOf(needle) >= 0) return row;
    }
    return null;
}

function bandOf(row: Node): Node {
    const band = firstNamed(row, 'expand_band');
    if (band === null) fail('行节点缺少展开带 expand_band');
    return band;
}

function buttonLabelText(btnNode: Node): string | null {
    return directChildLabel(btnNode);
}

function openRegion(h: Harness, regionId: string): void {
    tap(oneNamed(h.home, 'region_' + regionId, '区域热点 ' + regionId));
}

/** 建筑 id → 落位显示名（列表行印的是 name，不是 id；按 id 找行会永远找不到）。 */
function buildingNameOf(buildingId: string): string {
    for (const region of hotspots.regions) {
        for (const b of region.buildings) {
            if (b.id === buildingId) return b.name;
        }
    }
    fail('落位数据里没有建筑 ' + buildingId);
}

// ─────────────────────────────────────────────────────────────────────────────
// S1 · 主城壳结构（结构红线：节点数 / 命名 / 不绑事件）
// ─────────────────────────────────────────────────────────────────────────────

function sectionHomeShell(h: Harness): void {
    process.stdout.write('--- S1 主城壳结构 ---\n');
    const regionNodes = allNodes(h.home).filter((n) => n.name.indexOf('region_') === 0);
    checkEq(regionNodes.length, hotspots.regions.length, 'S1.1 region_* 节点数 === hotspots.regions.length');
    for (const region of hotspots.regions) {
        const found = regionNodes.filter((n) => n.name === 'region_' + region.id);
        checkEq(found.length, 1, 'S1.2 区域热点 ' + region.id + ' 有且仅有一个 region_<id> 节点');
    }

    // BuildingHotspot 节点数 === 0：不遍历 regions[].buildings 建任何建筑级热点
    const buildingish = allNodes(h.home).filter((n) => n.name.indexOf('BuildingHotspot') === 0
        || n.name.indexOf('building_') === 0 || n.name.indexOf('hotspot_bld') === 0);
    checkEq(buildingish.length, 0, 'S1.3 BuildingHotspot / building_* 节点数 === 0');

    // 更硬的版本：主城树里不许出现任何建筑 id（连名字里带都不行）
    const buildingIds: string[] = [];
    for (const region of hotspots.regions) for (const b of region.buildings) buildingIds.push(b.id);
    const idHits = allNodes(h.home).filter((n) => buildingIds.some((id) => n.name.indexOf(id) >= 0));
    check(idHits.length === 0, 'S1.4 主城树里没有任何节点以建筑 id 命名（扫全 ' + buildingIds.length + ' 个 id）');

    // 每区三层容器（结构约定，qa 按名字断言）
    for (const regionId of ['R01', 'R02']) {
        const region = oneNamed(h.home, 'region_' + regionId, '区域 ' + regionId);
        for (const layerName of ['StateLayer', 'IndicatorLayer', 'InteractionLayer']) {
            checkEq(named(region, layerName).length, 1,
                'S1.5 ' + regionId + ' 下 ' + layerName + ' 有且仅有一层');
        }
    }

    // decorations：只画纯色、不绑事件、不建命中区
    const decorations = hotspots.decorations;
    check(decorations.length > 0, 'S1.6 decorations 非空（否则本段断言无从谈起）');
    for (const deco of decorations) {
        const node = oneNamed(h.home, 'deco_' + deco.id, '装饰物 ' + deco.id);
        checkEq(node.getComponent(cc.Button), null, 'S1.7 装饰物 ' + deco.id + ' 没有 Button（不建命中区）');
        checkEq(node.__listenerCount(cc.Node.EventType.TOUCH_END), 0,
            'S1.8 装饰物 ' + deco.id + ' 的 TOUCH_END 监听数 === 0');
        const g = node.getComponent(cc.Graphics);
        check(g !== null && g.ops.some((o) => o.op === 'fill'),
            'S1.9 装饰物 ' + deco.id + ' 有纯色填充记录（记录而非绘制）');
    }
    // 行为证据：点装饰物不会打开任何列表（"不绑事件"不是靠读代码推的）
    tap(oneNamed(h.home, 'deco_' + decorations[0].id, '装饰物'));
    checkEq(maybeNamed(h.moduleRoot, 'RegionListView_R01'), null, 'S1.10 点装饰物不会打开区域列表');

    // 顶栏底板吞点击（缝隙不漏给区域热点）
    const topBarBg = oneNamed(h.home, 'chrome_topbar_bg', '顶栏底板');
    check(topBarBg.getComponent(cc.Button) !== null, 'S1.11 顶栏底板挂了 Button（吞掉缝隙点击）');
    tap(topBarBg);
    checkEq(maybeNamed(h.moduleRoot, 'RegionListView_R01'), null, 'S1.12 点顶栏空白处不会穿透到区域热点');

    // 五区恒定区名：旧的大字区名和单独的「未解锁」Label 不再铺在建筑上。
    checkEq(regionL1Text(h, 'R01'), '主城区', 'S1.13 核心区域名称牌显示「主城区」');
    checkEq(regionL1Text(h, 'R04'), '研究区', 'S1.14 研究区即使锁定也有固定名称');
    for (const [id, text] of [['R02','生产区'],['R03','军事区'],['R05','指挥区']]) {
        checkEq(regionL1Text(h, id), text, 'S1.14x 五区固定名称 '+id);
    }
    const r01Bg = oneNamed(h.home, 'region_R01', 'R01').getComponent(cc.Graphics);
    const r04Bg = oneNamed(h.home, 'region_R04', 'R04').getComponent(cc.Graphics);
    check(r01Bg !== null && r04Bg !== null, 'S1.15 区域底色 Graphics 存在');
    check(r01Bg !== null && r04Bg !== null && !r01Bg.fillColor.equals(r04Bg.fillColor),
        'S1.16 LOCKED 区底色与正常区不同（灰化真的画了，不是只改文案）');

    // 初始 L2：wood 低于仓储上限、无待收、lastSettledAt == now → 三个触发位全灭
    checkEq(l2Texts(h, 'R02').length, 0, 'S1.17 开局 R02 无 L2 指示件（未被误常亮）');
}

// ─────────────────────────────────────────────────────────────────────────────
// S2 · 通用栏（顶栏胶囊几何连续性 + 左栏条目）
// ─────────────────────────────────────────────────────────────────────────────

function sectionChrome(h: Harness): void {
    process.stdout.write('--- S2 主城通用栏 ---\n');
    const expectedChips = CHROME.topBar.resources.length + CHROME.topBar.reserved.length;
    const chips = chipNodes(h);
    checkEq(chips.length, expectedChips,
        'S2.1 顶栏胶囊数 === resources(' + CHROME.topBar.resources.length + ') + reserved(' +
        CHROME.topBar.reserved.length + ')');

    // 每格自己就是命中区（Button），且所有格横向连续、无重叠、都在顶栏矩形内
    // 注意：rect 的左右沿是 x-CX / x+w-CX（toX(x,w) 给的是**中心**，别拿它当右沿）
    const barLeft = CHROME.topBar.x - CX;
    const barRight = CHROME.topBar.x + CHROME.topBar.w - CX;
    let prevRight: number | null = null;
    for (let i = 0; i < chips.length; i++) {
        const chip = chips[i];
        const size = sizeOf(chip);
        const pos = chip.getPosition();
        const left = pos.x - size.w / 2;
        const right = pos.x + size.w / 2;
        check(chip.getComponent(cc.Button) !== null, 'S2.2 胶囊 ' + chip.name + ' 自身挂 Button（整格可点）');
        check(left >= barLeft - 1e-6 && right <= barRight + 1e-6,
            'S2.3 胶囊 ' + chip.name + ' 在顶栏矩形内（left=' + left + ' right=' + right + '）');
        if (prevRight !== null) {
            checkNear(left - prevRight, CHROME.topBar.gap,
                'S2.4 胶囊 ' + chip.name + ' 与前一格的横向间隙 === topBar.gap');
            check(left > prevRight - 1e-6, 'S2.5 胶囊 ' + chip.name + ' 不与前一格重叠');
        }
        prevRight = right;
    }
    // 宽度逐格来自 JSON（证明 View 读的是数据，不是代码里的字面量）
    const slotDefs = CHROME.topBar.resources.concat(CHROME.topBar.reserved);
    checkEq(chips.length, slotDefs.length, 'S2.6 胶囊节点数与槽位定义数一致');
    for (let i = 0; i < chips.length; i++) {
        checkNear(sizeOf(chips[i]).w, slotDefs[i].w,
            'S2.7 第 ' + (i + 1) + ' 格宽度 === hotspots 槽位 w（' + slotDefs[i].key + '）');
    }

    // 数值：体力格 当前/上限；扩充位是「—」而不是 0
    checkIncludes(chipText(h, 'stamina'), String(content.stamina.capBase) + '/',
        'S2.8 体力格显示「当前/上限」');
    checkEq(chipText(h, CHROME.topBar.reserved[0].key), '—',
        'S2.9 扩充位显示「—」（不画 0 冒充真实存量）');

    // 等级徽记 = 快照要塞等级
    const badge = oneNamed(h.home, 'chrome_level_badge', '等级徽记');
    checkEq(directChildLabel(badge), String(currentSnapshot.fortress.level),
        'S2.10 等级徽记文本 === 快照 fortress.level');

    // 左栏：条目数 === leftRail.items.length，文案来自数据
    const railLayer = oneNamed(h.home, 'chrome_rail_items', '左栏条目层');
    const railNodes = railLayer.children.filter((n) => n.name.indexOf('chrome_rail_') === 0
        && n.name.indexOf('chrome_rail_page_') !== 0);
    checkEq(railNodes.length, CHROME.leftRail.items.length, 'S2.11 左栏项数 === leftRail.items.length');
    for (let i = 0; i < railNodes.length; i++) {
        checkEq(labelTextOf(railNodes[i].children[0] ?? railNodes[i]), CHROME.leftRail.items[i].label,
            'S2.12 左栏第 ' + (i + 1) + ' 项文案 === leftRail.items[' + i + '].label');
    }
    checkEq(firstNamed(h.home, 'chrome_rail_page_up'), null,
        'S2.13 一页放得下时不出翻页行（pageCount<=1 → 不出现 ▲）');
    const railBg = oneNamed(h.home, 'chrome_rail_bg', '左栏底板');
    check(railBg.getComponent(cc.Button) !== null, 'S2.14 左栏底板挂 Button（缝隙不漏给区域热点）');

    // dock 五入口：显示名走 DOCK_ENTRY_TEXT（不是机器 id）
    checkEq(DOCK_ENTRIES.length, 5, 'S2.15 dock 入口数 === 5（落位数据）');
    for (const entry of DOCK_ENTRIES) {
        const node = dockNode(h, entry.id);
        check(node.getComponent(cc.Button) !== null, 'S2.16 dock ' + entry.id + ' 挂 Button');
        const text = dockLabelText(h, entry.id);
        check(text !== null && text !== entry.id && text.length > 0,
            'S2.17 dock ' + entry.id + ' 显示中文名而不是机器 id（实际 ' + show(text) + '）');
        checkNear(sizeOf(node).w, entry.w, 'S2.18 dock ' + entry.id + ' 命中区宽 === hotspots entries[].w');
    }
    checkEq(dockLabelText(h, 'collect'), '搜集', 'S2.19 dock collect 显示名 = 搜集');
    checkEq(dockLabelText(h, 'queue'), '队列', 'S2.20 dock queue 显示名 = 队列（无待发命令时不加后缀）');
}

// ─────────────────────────────────────────────────────────────────────────────
// S3/S4 · 五步路径（两栋建筑各一遍）
// ─────────────────────────────────────────────────────────────────────────────

interface FiveStepExpect {
    regionId: string;
    buildingId: string;
    buildingName: string;
    rowCount: number;
    /** 展开区必须出现的文案碎片（产出 / 下一级 / 消耗）。 */
    expandFragments: string[];
}

async function runFiveStep(h: Harness, e: FiveStepExpect): Promise<void> {
    process.stdout.write('--- 五步路径 ' + e.buildingId + '（' + e.regionId + '）---\n');
    const p = (n: string): string => e.buildingId + ' · ' + n;
    const slotTotal = currentSnapshot.queueSlots.total;

    // ① 主城点区域 → 列表视图
    openRegion(h, e.regionId);
    const list = maybeNamed(h.moduleRoot, 'RegionListView_' + e.regionId);
    check(list !== null, p('五步① 主城点区域 → 列表视图出现'));
    const listNode = list as Node;
    checkEq(listNode.parent, h.moduleRoot, p('五步① 列表挂在模块根下'));
    check(indexInParent(listNode, '列表') > indexInParent(h.home, '主城'),
        p('五步① 列表渲染在主城之上（parent.children 索引比较）'));

    // 滑入插值：起点是 panel.xFrom，跑完 slideMs 后必须停在 panel.xTo
    checkNear(listNode.getPosition().x, toX(PANEL.xFrom, PANEL.w), p('五步① 滑入起点 x === panel.xFrom'));
    settleSlide(h);
    checkNear(listNode.getPosition().x, toX(PANEL.xTo, PANEL.w),
        p('五步① 滑入结束后 x === panel.xTo（逐帧插值真的跑了，不是初始位即终点）'));

    // 行：数量与投影 rows 一致（returnTo=fortress 走全量行集，不是 queue 过滤）
    const rows = activeRows(listNode);
    checkEq(rows.length, e.rowCount, p('五步① 活性行数 === 该区建筑数（全量行）'));
    const row = rowByText(listNode, e.buildingName);
    check(row !== null, p('五步① 找到目标建筑行'));
    const rowNode = row as Node;
    const rowText = rowLabelText(rowNode);
    checkIncludes(rowText, e.buildingName, p('五步① 行文本含建筑名'));
    // 等级进度文案 = `Lv{当前}/{maxLevel}`，maxLevel 来自内容表（2A 起 HL01 = 30）。
    // 不写死"3"：策划表一改就会红在无关的地方，而这里要测的是"文案里有没有带上限"。
    const maxLevelOf = (bid: string): number =>
        content.buildings.filter((b) => b.id === bid)[0].maxLevel;
    const maxLevelText = String(maxLevelOf(e.buildingId));
    checkIncludes(rowText, 'Lv1/' + maxLevelText, p('五步① 行文本含等级进度'));
    checkIncludes(rowText, 'UPGRADABLE', p('五步① 行状态 = UPGRADABLE（资源够、无未完成任务）'));

    // ② 点行 → 行内展开（K.7.3 的入口，详情按钮在展开带里）
    tap(oneNamed(rowNode, 'row_hit', p('行命中区')));
    const band = bandOf(rowNode);
    checkEq(band.active, true, p('五步② 点行 → 展开带出现'));
    checkNear(sizeOf(rowNode).h, PAGE.rowHExpanded, p('五步② 展开后行高 === rowHExpanded'));
    const expandText = labelTextOf(firstNamed(band, 'expand_text'));
    for (const frag of e.expandFragments) {
        checkIncludes(expandText, frag, p('五步② 展开区含「' + frag + '」'));
    }

    // ③ 查看详情 → 详情面板（必须压在列表之上）
    tap(oneNamed(rowNode, 'btn_detail', p('查看详情按钮')));
    const detail = maybeNamed(h.moduleRoot, 'BuildingDetail_' + e.buildingId);
    check(detail !== null, p('五步③ 点「查看详情」→ 详情面板出现'));
    const detailNode = detail as Node;
    checkEq(detailNode.parent, h.moduleRoot, p('五步③ 详情挂在模块根下'));
    check(indexInParent(detailNode, '详情') > indexInParent(listNode, '列表'),
        p('五步③ 详情渲染在列表之上（parent.children 索引比较，不靠名字猜）'));

    const titleNode = oneNamed(detailNode, 'detail_title', p('详情标题'));
    checkEq(labelTextOf(titleNode), e.buildingName + '  Lv 1/' + maxLevelText,
        p('五步③ 标题 = 名称 + 当前等级'));
    const bodyNode = oneNamed(detailNode, 'detail_body', p('详情正文'));
    checkIncludes(labelTextOf(bodyNode), '状态：可升级', p('五步③ 正文状态行 = 可升级'));
    const primary = oneNamed(detailNode, 'detail_primary', p('详情主按钮'));
    const secondary = oneNamed(detailNode, 'detail_secondary', p('详情次按钮'));
    checkEq(buttonLabelText(primary), '升级', p('五步③ 主按钮文案 = 升级'));
    checkEq(secondary.active, false, p('五步③ 未开工时次按钮（取消）不显示'));

    // ④ 点升级 → 乐观态：pending +1、UI 立刻按"升级中"渲染
    const woodBefore = chipValue(h, 'wood');
    const stoneBefore = chipValue(h, 'stone');
    tap(primary);
    checkEq(h.handle.pendingCommandCount, 1, p('五步④ 点升级 → pendingCount === 1'));
    checkIncludes(labelTextOf(bodyNode), '状态：升级中', p('五步④ 乐观态：详情立刻显示"升级中"'));
    checkIncludes(labelTextOf(bodyNode), '剩余 ', p('五步④ 乐观态：详情带倒计时'));
    checkEq(labelTextOf(titleNode), e.buildingName + '  Lv 1/' + maxLevelText,
        p('五步④ 乐观态不改等级（等级只在收取时生效）'));
    checkEq(buttonLabelText(primary), '查看队列', p('五步④ 主按钮切到「查看队列」'));
    checkEq(secondary.active, true, p('五步④ 次按钮（取消）出现'));
    checkEq(buttonLabelText(secondary), '取消', p('五步④ 次按钮文案 = 取消'));
    // 扣费数字来自内容表（HL01/PR01 Lv1→Lv2 的 cost），不是测试里写死的
    const lv2Def = content.buildings.filter((b) => b.id === e.buildingId)[0].levels[1];
    const lv2Cost = lv2Def.cost ?? {};
    checkEq(chipValue(h, 'wood'), woodBefore - (lv2Cost['wood'] ?? 0), p('五步④ 乐观扣费：木材减少 === 内容表 cost'));
    checkEq(chipValue(h, 'stone'), stoneBefore - (lv2Cost['stone'] ?? 0), p('五步④ 乐观扣费：石料减少 === 内容表 cost'));
    checkIncludes(rowLabelText(rowByText(listNode, e.buildingName)), 'BUILDING',
        p('五步④ 身后的列表行同步变 BUILDING'));
    const busyBar = oneNamed(h.home, 'busy_bar', p('dock 忙碌条'));
    checkEq(busyBar.active, true, p('五步④ dock 忙碌条出现'));
    checkNear(busyBar.getScale().x, 1 / slotTotal, p('五步④ 忙碌比 === 活跃任务数 / 队列槽总数（1/2）'));

    // ⑤ 落 ack → 队列与资源定局
    await flushAcks();
    checkEq(h.handle.pendingCommandCount, 0, p('五步⑤ 落 ack 后 pendingCount 归零'));
    checkEq(chipValue(h, 'wood'), woodBefore - (lv2Cost['wood'] ?? 0),
        p('五步⑤ ack 后木材不回退（权威与乐观一致）'));
    checkIncludes(labelTextOf(bodyNode), '状态：升级中', p('五步⑤ ack 后状态仍为升级中'));

    // ⑥ 到点 → 待收取（由 Module 的 advanceQueue + setModel 驱动，View 不自己改态）
    // 时长来自内容表（HL01 Lv2 的 buildDurationSec），不写死 600：
    // 2A 起真实时长是 900s，写死 600 会停在"还差 5 分钟"上，测出来的就不是"到点"了。
    advanceClock((lv2Def.buildDurationSec as number) * MS_PER_SEC);
    tick(h, 1);
    checkEq(buttonLabelText(primary), '收取', p('五步⑥ 到点后主按钮 = 收取'));
    checkIncludes(labelTextOf(bodyNode), '已完工，待收取', p('五步⑥ 正文状态行 = 已完工，待收取'));
    checkIncludes(rowLabelText(rowByText(listNode, e.buildingName)), 'CLAIMABLE',
        p('五步⑥ 列表行同步变 CLAIMABLE'));

    // ⑦ 收取 → 等级生效；入账额 = 详情自己播报的「待收取」增量（两条代码路径必须同数）
    const claimedWood = amountFromText(labelTextOf(bodyNode), '木材') ?? 0;
    const woodAtClaim = chipValue(h, 'wood');
    tap(primary);
    checkEq(h.handle.pendingCommandCount, 1, p('五步⑦ 点收取 → pendingCount === 1'));
    checkEq(labelTextOf(titleNode), e.buildingName + '  Lv 2/' + maxLevelText, p('五步⑦ 乐观态：等级立刻到 Lv2'));
    checkEq(chipValue(h, 'wood'), woodAtClaim + claimedWood,
        p('五步⑦ 入账 === 详情「待收取：木材 +N」里的 N（投影预览与权威结算同数）'));
    await flushAcks();
    checkEq(h.handle.pendingCommandCount, 0, p('五步⑦ 落 ack 后 pendingCount 归零'));
    checkEq(labelTextOf(titleNode), e.buildingName + '  Lv 2/' + maxLevelText, p('五步⑦ ack 后等级仍为 Lv2（只生效一次）'));

    // ⑧ 返回列表 → 详情节点真的从父节点移除，列表还在
    const closed = captureConsole('info');
    tap(oneNamed(detailNode, 'detail_close', p('详情关闭键')));
    settleSlide(h);
    checkEq(detailNode.parent, null, p('五步⑧ 详情节点已从父节点移除'));
    checkEq(detailNode.isValid, false, p('五步⑧ 详情节点已销毁（isValid === false）'));
    checkEq(maybeNamed(h.moduleRoot, 'RegionListView_' + e.regionId) !== null, true,
        p('五步⑧ 返回后列表仍在（替换式导航没有把列表一起关掉）'));
    checkEq(listNode.isValid, true, p('五步⑧ 列表节点仍有效'));
    checkIncludes(rowLabelText(rowByText(listNode, e.buildingName)), 'Lv2/3',
        p('五步⑧ 回到列表后该行显示 Lv2/3'));
    check(closed.lines.some((l) => l.indexOf('returnTo=region') >= 0),
        p('五步⑧ 关闭日志声明 returnTo=region（详情从列表进 → 回列表）'));
    closed.restore();

    // ⑨ 关列表 → 回主城（下一次还能再打开，证明 openedRegionId 被清干净）
    tapByName(listNode, 'back_to_fortress', p('返回主城按钮'));
    settleSlide(h);
    checkEq(maybeNamed(h.moduleRoot, 'RegionListView_' + e.regionId), null,
        p('五步⑨ 返回主城后列表节点被销毁'));
    checkEq(h.home.isValid, true, p('五步⑨ 主城仍在'));
}

// ─────────────────────────────────────────────────────────────────────────────
// S5 · 伐木场产出闭环（注入时钟 + 收取 + 结算游标推进）
// ─────────────────────────────────────────────────────────────────────────────

async function sectionLumberProduction(): Promise<void> {
    process.stdout.write('--- S5 伐木场产出 ---\n');
    setNow(FIXED_NOW + MS_PER_HOUR);            // 主城首次绘制即"离线 1 小时"
    const h = startHarness(baseSnapshot({ wood: 9000, stone: 3000, material: 2000, soul: 2000, gold: 15000 }));
    checkEq(l2Texts(h, 'R02').join('|'), '待收', 'S5.1 离线 1 小时后 R02 亮「待收」');
    const woodBefore = chipValue(h, 'wood');
    const stoneBefore = chipValue(h, 'stone');

    tap(dockNode(h, 'collect'));                 // dock「搜集」= 聚合收取（含产出结算）
    const toast = toastOf(h.home, 'home_toast', '主城 toast');
    checkEq(toast.active, true, 'S5.2 点「搜集」→ 主城 toast 出现');
    checkIncludes(toast.text, '产出入账', 'S5.3 toast 说明这是产出入账（不是复述数字）');

    // 增量不写死：读 toast 自己播报的数，再要求资源变化与之相等
    const woodDelta = amountFromText(toast.text, '木材');
    const stoneDelta = amountFromText(toast.text, '石料');
    check(woodDelta !== null && woodDelta > 0, 'S5.4 toast 播报了木材增量');
    checkEq(chipValue(h, 'wood'), woodBefore + (woodDelta ?? 0), 'S5.5 木材实际入账 === toast 播报的增量');
    checkEq(chipValue(h, 'stone'), stoneBefore + (stoneDelta ?? 0), 'S5.6 石料入账 === toast 播报的增量');

    await flushAcks();
    checkEq(chipValue(h, 'wood'), woodBefore + (woodDelta ?? 0), 'S5.7 ack 后不重复入账（幂等）');
    checkEq(l2Texts(h, 'R02').join('|'), '', 'S5.8 收取后「待收」熄灭 = lastSettledAt 已推进到 now');
    checkEq(h.handle.pendingCommandCount, 0, 'S5.9 collect 回执已落地');

    // 纯时间流逝不会自己刷新 L2（见回传缺陷清单）——先如实记录，再用"一次快照变更"验证
    // 「待收」确实是时间派生量（而不是永久熄灭）。
    advanceClock(MS_PER_HOUR);
    tick(h, 1);
    // S5.A（M2 前置 2，2026-11-08 修复）：**纯时间流逝**也要自己刷新。
    // 原来只在 setSnapshot 时构造投影，`serverNow` 冻在上一次收到快照的时刻，
    // 于是「离线一小时回来、还没收到任何回执」的窗口里「待收」永远不亮（玩家会以为没产出）。
    // 现在 tick 内按 1 Hz 用当前时刻重算投影，再按 L2 键集合签名决定要不要重画节点。
    checkEq(l2Texts(h, 'R02').join('|'), '待收',
        'S5.A 只调 tick（不调 setSnapshot）也能亮「待收」——时刻变了投影就该变');
    // 反向约束：时间没推进时不许每秒 destroyAllChildren 重建指示件（真机上会闪、且白付 GC）。
    const r02IndicatorLayer = oneNamed(
        oneNamed(h.home, 'region_R02', '区域节点 R02'), 'IndicatorLayer', 'R02 指示层');
    const indicatorNodeBefore = r02IndicatorLayer.children[0];
    tick(h, 1);
    check(r02IndicatorLayer.children[0] === indicatorNodeBefore,
        'S5.B 时间未推进时 tick 不重建 L2 节点（签名未变 → 原节点保留）');
    openRegion(h, 'R01');
    settleSlide(h);
    const list = oneNamed(h.moduleRoot, 'RegionListView_R01', 'R01 列表');
    tapByName(list, 'footer_action', '底栏主按钮');
    await flushAcks();
    checkEq(l2Texts(h, 'R02').join('|'), '待收',
        'S5.10 一次快照刷新后「待收」按 now 重新亮起（不是永久熄灭）');
    tapByName(list, 'back_to_fortress', '返回主城');
    settleSlide(h);
    h.handle.destroy();
}

// ─────────────────────────────────────────────────────────────────────────────
// S6 · 仓储满：L2 是「满」而不是「收」（优先级 + 折叠）
// ─────────────────────────────────────────────────────────────────────────────

async function sectionStorageCap(): Promise<void> {
    process.stdout.write('--- S6 仓储满指示件 ---\n');
    setNow(FIXED_NOW + MS_PER_SEC);              // now > lastSettledAt → idleClaimable 也成立
    const snap = baseSnapshot({ wood: 9000, stone: 3000, material: 2000, soul: 2000, gold: 15000 });
    snap.resources.wood = snap.storageCap.wood;   // 木仓触顶（判据 = 存量 >= storageCap）
    snap.buildQueue = [makeQueueItem({ buildingId: 'PR01', queueId: 7 })];
    const h = startHarness(snap);

    const texts = l2Texts(h, 'R02');
    checkEq(texts.length, hotspots.meta.l2MaxVisiblePerBuilding + 1,
        'S6.1 三个触发位都在 → 可见上限 + 1 个「+N」');
    checkEq(texts[0], '满', 'S6.2 首位指示件 = 「满」（storageAtCap 优先级最高，永不折叠）');
    checkEq(texts[1], '收', 'S6.3 次位指示件 = 「收」（buildCompleteClaimable 低于「满」）');
    checkEq(texts[texts.length - 1], '+1', 'S6.4 超上限那位折叠成「+1」而不是继续铺开');
    checkNotIncludes(texts.join('|'), 'storageAtCap', 'S6.5 内部 L2 文字保持短字而非英文机器键');
    const r02Indicators = oneNamed(oneNamed(h.home, 'region_R02', 'R02'), 'IndicatorLayer', 'R02 L2');
    check(r02Indicators.children.every(child => !child.active),
        'S6.5a 旧满/收/待收标签只保留状态键，画面统一用名称牌右侧绿点');

    // 角标亮 ⇔ 详情有解释：同一判据的两个消费方必须同时成立
    openRegion(h, 'R02');
    settleSlide(h);
    const list = oneNamed(h.moduleRoot, 'RegionListView_R02', 'R02 列表');
    const row = rowByText(list, buildingNameOf('PR01'));
    check(row !== null, 'S6.6 PR01 行存在（待收取）');
    tap(oneNamed(row as Node, 'row_hit', 'PR01 行命中区'));
    tap(oneNamed(row as Node, 'btn_detail', 'PR01 查看详情'));
    const detail = oneNamed(h.moduleRoot, 'BuildingDetail_PR01', 'PR01 详情');
    const body = labelTextOf(oneNamed(detail, 'detail_body', '详情正文'));
    const cap = snap.storageCap.wood;
    checkIncludes(body, '木材 ' + cap + '/' + cap + '（已满）', 'S6.7 详情资源行标出「已满」（与角标同一判据）');
    checkIncludes(body, '状态：已完工，待收取', 'S6.8 详情状态行 = 已完工，待收取');
    checkEq(buttonLabelText(oneNamed(detail, 'detail_primary', '详情主按钮')), '收取',
        'S6.9 待收取时主按钮 = 收取');

    // 收走之后：buildCompleteClaimable 立刻熄（状态驱动），storageAtCap 仍在（库存事实）
    tap(oneNamed(detail, 'detail_primary', '详情主按钮'));
    await flushAcks();
    checkEq(l2Texts(h, 'R02').join('|'), '满', 'S6.10 收取后只剩「满」（收完不等于仓不满了）');
    h.handle.destroy();
}

// ─────────────────────────────────────────────────────────────────────────────
// S7 · 取消（300s 内全额 / 超窗口 6 成 / 到点不可取消）
// ─────────────────────────────────────────────────────────────────────────────

async function sectionCancel(): Promise<void> {
    process.stdout.write('--- S7 取消返还 ---\n');
    setNow(FIXED_NOW);
    const h = startHarness(baseSnapshot({ wood: 9000, stone: 3000, material: 2000, soul: 2000, gold: 15000 }));
    const hl01Lv2 = content.buildings.filter((b) => b.id === 'HL01')[0].levels[1];
    const cost = hl01Lv2.cost ?? {};
    // 倒计时文案由内容表的时长决定（HL01 Lv2 = 900s → 15m0s）；写死 10m0s 会变成"测旧表"。
    const lv2DurSec = hl01Lv2.buildDurationSec as number;
    const fmtRemain = (sec: number): string =>
        '剩余 ' + Math.floor(sec / 60) + 'm' + (sec % 60) + 's';
    const lv2DurText = fmtRemain(lv2DurSec);
    openRegion(h, 'R01');
    settleSlide(h);
    const list = oneNamed(h.moduleRoot, 'RegionListView_R01', 'R01 列表');
    // HL01 Lv2 的真实消耗是 建材120 / 灵魂60 / 金币300（02 §1.1；此前是占位值 wood200/stone100）。
    // 取消返还测的是「按 cost 逐项退」，必须挂在它**真正消耗**的资源上——
    // 继续盯木材的话，真实表里 HL01 不花木材，断言会恒等通过（退 0 也是 0）。
    const mat0 = chipValue(h, 'material');
    const soul0 = chipValue(h, 'soul');

    // 第一次：立即取消 → 全额返还
    tap(oneNamed(rowByText(list, buildingNameOf('HL01')) as Node, 'row_hit', 'HL01 行'));
    tapByName(list, 'footer_action', '底栏升级');
    await flushAcks();
    checkEq(chipValue(h, 'material'), mat0 - (cost['material'] ?? 0), 'S7.1 开工后按内容表扣费');
    checkIncludes(rowLabelText(rowByText(list, buildingNameOf('HL01'))), lv2DurText,
        'S7.2 行文本带倒计时（内容表 ' + lv2DurSec + 's → ' + lv2DurText.replace('剩余 ', '') + '）');
    tap(oneNamed(rowByText(list, buildingNameOf('HL01')) as Node, 'btn_cancel', '行内取消'));
    await flushAcks();
    checkEq(chipValue(h, 'material'), mat0, 'S7.3 300s 内取消 → 建材全额返还');
    checkEq(chipValue(h, 'soul'), soul0, 'S7.4 300s 内取消 → 灵魂结晶全额返还');
    checkIncludes(rowLabelText(rowByText(list, buildingNameOf('HL01'))), 'UPGRADABLE',
        'S7.5 取消后行回到 UPGRADABLE（队列项已置 CANCELLED）');

    // 第二次：超 300s 窗口 → 6 成返还（refundPartialBp / BP_SCALE）
    tapByName(list, 'footer_action', '底栏升级（第二次）');
    await flushAcks();
    checkEq(chipValue(h, 'material'), mat0 - (cost['material'] ?? 0), 'S7.6 第二次开工再次扣费');
    advanceClock(400 * MS_PER_SEC);
    tick(h, 0.5);
    // 推进 400s 后应剩 (时长 − 400)s：旧断言写死「3m20s」是因为当时时长是 600s（02 旧占位值）。
    checkIncludes(rowLabelText(rowByText(list, buildingNameOf('HL01'))), fmtRemain(lv2DurSec - 400),
        'S7.7 时钟推进 400s 后倒计时按 now 重算为 ' + (lv2DurSec - 400) + 's');
    tap(oneNamed(rowByText(list, buildingNameOf('HL01')) as Node, 'btn_cancel', '行内取消（超窗口）'));
    await flushAcks();
    const partialBp = content.cancel.refundPartialBp;
    const bpScale = 10000;
    const expectMatBack = Math.floor((cost['material'] ?? 0) * partialBp / bpScale);
    const expectSoulBack = Math.floor((cost['soul'] ?? 0) * partialBp / bpScale);
    checkEq(chipValue(h, 'material'), mat0 - (cost['material'] ?? 0) + expectMatBack,
        'S7.8 超窗口取消 → 建材只返还 ' + partialBp + 'bp（6 成）');
    checkEq(chipValue(h, 'soul'), soul0 - (cost['soul'] ?? 0) + expectSoulBack,
        'S7.9 超窗口取消 → 灵魂结晶只返还 6 成');
    check(expectMatBack < (cost['material'] ?? 0), 'S7.10 6 成返还确实小于全额（口径没被写成"总是全退"）');

    // 第三次：已到点 → 取消失效（不许"画了却能点"）
    tapByName(list, 'footer_action', '底栏升级（第三次）');
    await flushAcks();
    const matAfterThird = chipValue(h, 'material');
    advanceClock(lv2DurSec * MS_PER_SEC);
    tick(h, 1);
    const doneRow = rowByText(list, buildingNameOf('HL01')) as Node;
    checkIncludes(rowLabelText(doneRow), 'CLAIMABLE', 'S7.11 到点后行变 CLAIMABLE');
    tap(oneNamed(doneRow, 'btn_cancel', '到点后的取消按钮'));
    await flushAcks();
    checkEq(h.handle.pendingCommandCount, 0, 'S7.12 到点后点「取消」不产生任何命令（不是假按钮）');
    checkEq(chipValue(h, 'material'), matAfterThird, 'S7.13 到点后误点取消不会误返还资源');
    h.handle.destroy();
}

// ─────────────────────────────────────────────────────────────────────────────
// S8 · dock 路由（搜集 / 队列 / 非业务入口 / 顶栏胶囊）
// ─────────────────────────────────────────────────────────────────────────────

async function sectionDock(): Promise<void> {
    process.stdout.write('--- S8 dock 路由 ---\n');
    setNow(FIXED_NOW + MS_PER_HOUR);
    const snap = baseSnapshot({ wood: 9000, stone: 3000, material: 2000, soul: 2000, gold: 15000 });
    snap.buildQueue = [makeQueueItem({ buildingId: 'PR01', queueId: 3 })];
    const h = startHarness(snap);

    // 「队列」→ queue 视图：只显示有队列项的行（returnTo='queue' 的可观察后果）
    tap(dockNode(h, 'queue'));
    const qList = maybeNamed(h.moduleRoot, 'RegionListView_R02');
    check(qList !== null, 'S8.1 点 dock「队列」→ 打开队列承载视图（第一个含队列项的区）');
    const qListNode = qList as Node;
    settleSlide(h);
    checkEq(activeRows(qListNode).length, 1, 'S8.2 queue 视图只显示有队列项的 1 行（不是全量 6 行）');
    checkIncludes(rowLabelText(activeRows(qListNode)[0]), buildingNameOf('PR01'), 'S8.3 queue 视图里那一行就是 PR01（按显示名认行）');
    tapByName(qListNode, 'back_to_fortress', '返回主城');
    settleSlide(h);

    // 「搜集」→ 聚合收取 + 一条汇总（唯一允许播报的成功路径：一次点击跨多个事务）
    const woodBefore = chipValue(h, 'wood');
    tap(dockNode(h, 'collect'));
    const toast = toastOf(h.home, 'home_toast', '主城 toast');
    checkEq(toast.active, true, 'S8.4 点「搜集」→ 有汇总反馈');
    checkIncludes(toast.text, '已收取 1 项', 'S8.5 汇总说明收了几项');
    const woodDelta = amountFromText(toast.text, '木材');
    check(woodDelta !== null, 'S8.6 汇总带产出增量（不是只说"收了"）');
    checkEq(chipValue(h, 'wood'), woodBefore + (woodDelta ?? 0), 'S8.7 聚合收取真的入账 === toast 播报的增量');
    await flushAcks();
    checkEq(h.handle.pendingCommandCount, 0, 'S8.8 collect 回执落地');
    checkEq(l2Texts(h, 'R02').join('|'), '', 'S8.9 收完之后 R02 不再亮指示件（状态确实推进了）');

    // 非业务入口：远征/商店/更多 只记日志，不假装打开了页面
    const logs = captureConsole('info');
    tap(dockNode(h, 'expedition'));
    tap(dockNode(h, 'shop'));
    tap(dockNode(h, 'more'));
    check(logs.lines.some((l) => l.indexOf('dock entry tapped: expedition') >= 0), 'S8.10 「远征」只记日志');
    check(logs.lines.some((l) => l.indexOf('dock entry tapped: shop') >= 0), 'S8.11 「商店」只记日志');
    checkEq(maybeNamed(h.moduleRoot, 'RegionListView_R01'), null, 'S8.12 非业务入口不会打开任何列表');
    logs.restore();

    // 顶栏胶囊 → 商城路由键（占位槽不接路由）
    const shopLogs = captureConsole('info');
    tap(oneNamed(h.home, 'chrome_chip_wood', '木材胶囊'));
    check(shopLogs.lines.some((l) => l.indexOf('shop route requested:') >= 0 && l.indexOf('wood') >= 0),
        'S8.13 点木材胶囊 → 发出该资源的商城路由');
    const beforePlaceholder = shopLogs.lines.length;
    tap(oneNamed(h.home, 'chrome_chip_' + CHROME.topBar.reserved[0].key, '扩充位胶囊'));
    checkEq(shopLogs.lines.length, beforePlaceholder, 'S8.14 占位胶囊不接商城路由（点了不发路由键）');
    shopLogs.restore();
    h.handle.destroy();
}

// ─────────────────────────────────────────────────────────────────────────────
// S9 · 离线重放（UI 视角：pending + 乐观态 + 恢复后只生效一次）
// ─────────────────────────────────────────────────────────────────────────────

async function sectionOfflineReplay(): Promise<void> {
    process.stdout.write('--- S9 离线重放 ---\n');
    setNow(FIXED_NOW);
    const h = startHarness(baseSnapshot({ wood: 9000, stone: 3000, material: 2000, soul: 2000, gold: 15000 }));
    const wood0 = chipValue(h, 'wood');
    const mat0 = chipValue(h, 'material');
    // 2A 起消耗来自 02 真表：HL01 Lv2 = 建材120/灵魂60/金币300，PR01 Lv2 = 木材80/石料40。
    // 原来写死「木材 -200 / -400」是占位表（两栋都吃 200 木材）的产物，占位表一换就变成假断言。
    const hlCost = content.buildings.filter((b) => b.id === 'HL01')[0].levels[1].cost ?? {};
    const prCost = content.buildings.filter((b) => b.id === 'PR01')[0].levels[1].cost ?? {};

    h.handle.setOffline(true);
    checkEq(h.handle.isOffline, true, 'S9.1 setOffline(true) 后 isOffline === true');
    checkEq(toastOf(h.home, 'home_toast', '主城 toast').text, '已断开：命令先排队，恢复后自动重放',
        'S9.2 断网提示落在主城 toast（反馈落点 = 当前最上层表面）');

    // 第一单：HL01
    openRegion(h, 'R01');
    settleSlide(h);
    let list = oneNamed(h.moduleRoot, 'RegionListView_R01', 'R01 列表');
    tapByName(list, 'footer_action', '底栏升级 HL01');
    checkEq(h.handle.pendingCommandCount, 1, 'S9.3 离线第一单入 pending');
    checkEq(dockLabelText(h, 'queue'), '队列 +1', 'S9.4 dock「队列」显示「待发 1」');
    checkEq(chipValue(h, 'material'), mat0 - (hlCost['material'] ?? 0), 'S9.5 离线也立刻乐观扣费（HL01 吃建材）');
    checkEq(toastOf(list, 'toast', '列表 toast').active, false, 'S9.6 成功路径不弹 toast（成功静默）');
    tapByName(list, 'back_to_fortress', '返回主城');
    settleSlide(h);

    // 第二单：PR01
    openRegion(h, 'R02');
    settleSlide(h);
    list = oneNamed(h.moduleRoot, 'RegionListView_R02', 'R02 列表');
    tapByName(list, 'footer_action', '底栏升级 PR01');
    checkEq(h.handle.pendingCommandCount, 2, 'S9.7 离线第二单入 pending → pendingCount === 2');
    checkEq(dockLabelText(h, 'queue'), '队列 +2', 'S9.8 dock 显示「待发 2」');
    checkEq(chipValue(h, 'wood'), wood0 - (prCost['wood'] ?? 0), 'S9.9 两单都乐观扣费（PR01 吃木材，累计一次）');
    checkIncludes(rowLabelText(rowByText(list, buildingNameOf('PR01'))), 'BUILDING',
        'S9.10 offline 期 UI 已按乐观态显示（PR01 = BUILDING）');
    checkEq(toastOf(list, 'toast', '列表 toast').active, false, 'S9.11 离线入队不报错（没有失败 toast）');

    await flushAcks();
    checkEq(h.handle.pendingCommandCount, 2, 'S9.12 离线期间命令不会自己消失（等重放）');
    checkEq(chipValue(h, 'wood'), wood0 - (prCost['wood'] ?? 0), 'S9.13 离线期间资源停在乐观值');

    // 恢复联网 → 按序重放
    h.handle.setOffline(false);
    checkIncludes(toastOf(list, 'toast', '列表 toast').text, '已恢复联网', 'S9.14 恢复提示落在最上层表面');
    await flushAcks();
    checkEq(h.handle.pendingCommandCount, 0, 'S9.15 恢复后 pending 清空');
    // ⚠ 本条的证明力边界（假化验证时发现）：纯离线入队时，重复执行也会被**业务校验**挡住
    //   （HL01 已在升级中 → 第二次 upgrade 必被拒），所以即便幂等表完全失效，本条依然绿。
    //   它证明"玩家侧只见到一次生效"，**不证明"幂等表挡住了重复"**——后者由 S9W 段直接对账。
    checkEq(chipValue(h, 'wood'), wood0 - (prCost['wood'] ?? 0),
        'S9.16 重放只生效一次（木材只扣一单的量，不是两单）');

    checkEq(dockLabelText(h, 'queue'), '队列', 'S9.17 待发清零后 dock 回到基准名（不显示 +0）');

    // 队列只前进一步：R01 的队列视图里只有 HL01，且仍是 Lv1
    tapByName(list, 'back_to_fortress', '返回主城');
    settleSlide(h);
    tap(dockNode(h, 'queue'));
    const qList = oneNamed(h.moduleRoot, 'RegionListView_R01', 'queue 视图（第一个有队列项的区 R01）');
    settleSlide(h);
    const qRows = activeRows(qList);
    checkEq(qRows.length, 1, 'S9.18 重放后 R01 队列项恰好 1 条（没有重复入队）');
    checkIncludes(rowLabelText(qRows[0]), buildingNameOf('HL01'), 'S9.19 队列项就是 HL01（按显示名认行）');
    checkIncludes(rowLabelText(qRows[0]), 'Lv1/' + String(content.buildings.filter((b) => b.id === 'HL01')[0].maxLevel), 'S9.20 重放后等级只前进到"已开工"，未越过 Lv1');
    tapByName(qList, 'back_to_fortress', '返回主城');
    settleSlide(h);

    // 另一单同样只前进一步：PR01 仍是 Lv1 且 BUILDING
    openRegion(h, 'R02');
    settleSlide(h);
    const r02List = oneNamed(h.moduleRoot, 'RegionListView_R02', 'R02 列表');
    const pr01Text = rowLabelText(rowByText(r02List, buildingNameOf('PR01')));
    checkIncludes(pr01Text, 'Lv1/' + String(content.buildings.filter((b) => b.id === 'PR01')[0].maxLevel), 'S9.21 PR01 重放后也是 Lv1（两单各只生效一次）');
    checkIncludes(pr01Text, 'BUILDING', 'S9.22 PR01 仍在升级中（回执是对状态而不是"已完工"）');
    h.handle.destroy();
}

// ─────────────────────────────────────────────────────────────────────────────
// S9W · 重放的**线级**证据：服务端幂等表真的挡住了重复生效
// ─────────────────────────────────────────────────────────────────────────────
//
// 为什么还要这一节：S9 是从 UI 看"木材只扣了一次"。但**重复执行也会被业务校验挡住**
// （HL01 已在升级中 → 第二次 upgrade 必然被拒），于是"S9.16 仍是 -400"在幂等表完全失效时
// 依然成立——它证明的是"业务校验挡住了重复"，**不是**"幂等表挡住了重复"。
// 这个漏洞是做假化验证时抓到的：把 `idempotency.get(requestId)` 改成永远 miss，S9 全绿。
//
// 而要真的命中幂等表，得有**"服务端已执行、回执没回"**的处境（纯离线入队不满足：
// 命令根本没送达，重连后是首次送达 → 命中数天然为 0，这是正确语义，下面 A 段断言它）。
// 故 B 段在测试侧加一个**丢回执的装饰器**（不改产品代码，只在 dispatch 外面把 ack 换成 retryable），
// 精确复现"回应在路上丢了"：服务端 version 已 +1，客户端仍持 pending，重放时才是真重放。
//
// A 段：纯离线入队 → 重连后是"首次送达"，不许命中幂等表。
// B 段：回执丢失 → 重放命中幂等表，且玩家侧只生效一次（ok=true / replayed=true）。

/** 丢回执的装饰器：命令**真的送达并执行**了，但回执在网络上丢了 → 只看到 retryable。 */
interface LossyTransport {
    transport: FortressTransport;
    /** 接下来 n 次 dispatch 的回执被"丢掉"（换成 retryable 的传输失败回执）。 */
    dropAcks(n: number): void;
}

function createLossyTransport(inner: MockServer): LossyTransport {
    let toDrop = 0;
    const transport: FortressTransport = {
        dispatch(cmd: FortressCommand, requestId: string): Promise<CommandAck> {
            const pendingAck = inner.dispatch(cmd, requestId);
            if (toDrop <= 0) return pendingAck;
            toDrop -= 1;
            return pendingAck.then((ack) => ({
                ...ack,
                // 与 mock 的"离线"回执同一形状：payload=null + retryable=true → 客户端保留 pending
                message: 'ack lost in transit',
                payload: null,
                retryable: true,
                replayed: false,
            }));
        },
        fetchSnapshot: (requestId: string) => inner.fetchSnapshot(requestId),
        setOffline: (next: boolean) => inner.setOffline(next),
        isOffline: () => inner.isOffline(),
    };
    return {
        transport,
        dropAcks(n: number): void { toDrop = n; },
    };
}

async function sectionReplayOnTheWire(): Promise<void> {
    process.stdout.write('--- S9W 重放的线级证据（幂等表真的命中）---\n');
    setNow(FIXED_NOW);
    const wood0Base = 9000;
    const baseRes = { wood: wood0Base, stone: 3000, material: 2000, soul: 2000, gold: 15000 };

    // ── A：纯离线入队 = 首次送达，不该命中幂等表 ────────────────────────────────
    const snapA = baseSnapshot(baseRes);
    const serverA = createFortressMockServer({ snapshot: snapA, content, now: () => clockNow });
    const clientA = createFortressClient({
        hotspots, content, snapshot: snapA, now: () => clockNow, transport: serverA,
    });
    const eventsA: SettlementEvent[] = [];
    const offA = clientA.onSettled((e) => { eventsA.push(e); });
    // 2A 起每栋的消耗来自 02 真表且各不相同（HL01 Lv2 吃建材/灵魂/金币，PR01 Lv2 吃木材/石料），
    // 故「扣两次费」必须按**各自消耗的资源**分别断言；只盯木材会变成"只扣了一次"。
    const hlCostW = content.buildings.filter((b) => b.id === 'HL01')[0].levels[1].cost ?? {};
    const prCostW = content.buildings.filter((b) => b.id === 'PR01')[0].levels[1].cost ?? {};
    const woodA0 = clientA.getSnapshot().resources['wood'] ?? 0;
    const matA0 = clientA.getSnapshot().resources['material'] ?? 0;
    const versionA0 = clientA.getSnapshot().fortress.version;

    checkEq(serverA.idempotentHits(), 0, 'S9W.1 开局幂等表为空（命中数 0）');
    clientA.setOffline(true);
    checkEq(clientA.upgrade('HL01').ok, true, 'S9W.2 离线仍可下第一单（本地前置校验通过）');
    checkEq(clientA.upgrade('PR01').ok, true, 'S9W.3 离线仍可下第二单（本地前置校验通过）');
    await flushAcks();
    checkEq(clientA.pendingCount(), 2, 'S9W.4 离线两单都留在 pending（没有回执可出队）');
    checkEq(eventsA.length, 0, 'S9W.5 离线期间零事件（retryable 回执不算失败、不弹提示）');
    checkEq(clientA.getSnapshot().resources['wood'] ?? 0, woodA0 - (prCostW['wood'] ?? 0),
        'S9W.6 离线期 UI 态已扣费（乐观）：PR01 木材 -' + (prCostW['wood'] ?? 0));
    checkEq(clientA.getSnapshot().resources['material'] ?? 0, matA0 - (hlCostW['material'] ?? 0),
        'S9W.6b …同一时刻 HL01 吃建材 -' + (hlCostW['material'] ?? 0));

    clientA.setOffline(false);       // 恢复联网 → 按序重放（此处是"首次送达"）
    await flushAcks();
    await flushAcks();
    checkEq(clientA.pendingCount(), 0, 'S9W.7 恢复后 pending 清空');
    checkEq(serverA.idempotentHits(), 0,
        'S9W.8 纯离线入队的重连是"首次送达"，命中数必须为 0（把两种语义混为一谈会让幂等断言失去意义）');
    checkEq(eventsA.length, 2, 'S9W.9 两条首次送达各回一条事件');
    checkEq(eventsA.every((e) => e.ok === true), true, 'S9W.10 首次送达全部 ok=true');
    checkEq(eventsA.every((e) => e.replayed === false), true, 'S9W.11 首次送达 replayed=false（确实不是重放）');
    checkEq(clientA.getSnapshot().resources['wood'] ?? 0, woodA0 - (prCostW['wood'] ?? 0), 'S9W.12 只扣一次费');
    checkEq(clientA.getSnapshot().resources['material'] ?? 0, matA0 - (hlCostW['material'] ?? 0),
        'S9W.12b 建材同样只扣一次（重放没有二次入账）');
    checkEq(clientA.getSnapshot().fortress.version, versionA0 + 2, 'S9W.13 版本恰好推进 2（每条命令一次）');
    const queueA = serverA.getSnapshot().buildQueue;
    checkEq(queueA.length, 2, 'S9W.14 服务端队列恰好 2 条（HL01 + PR01）');
    checkEq(new Set(queueA.map((q) => q.queueSlot)).size, 2, 'S9W.15 两条占用不同队列槽');
    offA();

    // ── B：回执丢失 → 重放必须命中幂等表，且玩家侧只生效一次 ─────────────────────
    const snapB = baseSnapshot(baseRes);
    const serverB = createFortressMockServer({ snapshot: snapB, content, now: () => clockNow });
    const lossy = createLossyTransport(serverB);
    const clientB = createFortressClient({
        hotspots, content, snapshot: snapB, now: () => clockNow, transport: lossy.transport,
    });
    const eventsB: SettlementEvent[] = [];
    const offB = clientB.onSettled((e) => { eventsB.push(e); });
    const woodB0 = clientB.getSnapshot().resources['wood'] ?? 0;
    const matB0 = clientB.getSnapshot().resources['material'] ?? 0;
    const versionB0 = clientB.getSnapshot().fortress.version;

    lossy.dropAcks(1);                       // 第 1 条命令的回执会在路上丢
    checkEq(clientB.upgrade('HL01').ok, true, 'S9W.16 下单成功（本地前置校验通过）');
    await flushAcks();
    checkEq(serverB.getSnapshot().fortress.version, versionB0 + 1,
        'S9W.17 服务端其实已经执行了（version +1）——这正是"必须重放"的处境');
    checkEq(serverB.getSnapshot().buildQueue.length, 1, 'S9W.18 服务端队列已有 1 条（玩家却还没收到回执）');
    checkEq(clientB.pendingCount(), 1, 'S9W.19 回执丢失 → 命令留在 pending 等重放');
    checkEq(eventsB.length, 0, 'S9W.20 回执丢失不产生事件（不把"没送达"当失败报给玩家）');
    checkEq(serverB.idempotentHits(), 0, 'S9W.21 首次执行不算命中（幂等表已写入 1 条）');

    checkEq(clientB.flushPending(), 1, 'S9W.22 重放确实发出 1 条');
    await flushAcks();
    await flushAcks();
    // ★ 核心断言：命中数 1 = 重放读到了**首次结果**，没有第二次执行
    checkEq(serverB.idempotentHits(), 1,
        'S9W.23 重放命中服务端幂等表（命中数 1；= 0 说明在重复执行，只是恰好被业务校验挡住）');
    checkEq(clientB.pendingCount(), 0, 'S9W.24 重放后 pending 清空');
    checkEq(eventsB.length, 1, 'S9W.25 重放回一条事件');
    checkEq(eventsB[0].ok, true, 'S9W.26 重放回执 ok=true（没把重放当失败报给玩家）');
    checkEq(eventsB[0].replayed, true, 'S9W.27 回执带 replayed=true（服务端明确"这是重放，没重复生效"）');
    checkEq(serverB.getSnapshot().fortress.version, versionB0 + 1, 'S9W.28 版本仍只 +1（重放没再推进）');
    // 这一单升的是 HL01，它不吃木材（02 §1.1：建材/灵魂/金币），故"只扣一次"要盯建材。
    checkEq(clientB.getSnapshot().resources['material'] ?? 0, matB0 - (hlCostW['material'] ?? 0),
        'S9W.29 建材只扣一次（重放没二次入账）');
    checkEq(serverB.getSnapshot().resources['material'] ?? 0, matB0 - (hlCostW['material'] ?? 0),
        'S9W.30 服务端存量同样只扣一次');
    checkEq(serverB.getSnapshot().buildQueue.length, 1, 'S9W.31 服务端队列仍 1 条（没重复入队）');
    offB();
}

// ─────────────────────────────────────────────────────────────────────────────
// S10 · 失败通道：队列满 → 当场拒绝 + 不留假状态
// ─────────────────────────────────────────────────────────────────────────────

async function sectionQueueFull(): Promise<void> {
    process.stdout.write('--- S10 队列满失败通道 ---\n');
    setNow(FIXED_NOW);
    const h = startHarness(baseSnapshot({ wood: 9000, stone: 3000, material: 2000, soul: 2000, gold: 15000 }));
    const slotTotal = currentSnapshot.queueSlots.total;
    checkEq(slotTotal, content.fortress.queueSlots.base, 'S10.1 初始队列槽总数 === 内容表 base');

    // 占满所有槽（HL01 + PR01）
    openRegion(h, 'R01');
    settleSlide(h);
    let list = oneNamed(h.moduleRoot, 'RegionListView_R01', 'R01 列表');
    tapByName(list, 'footer_action', '升级 HL01');
    await flushAcks();
    tapByName(list, 'back_to_fortress', '返回主城');
    settleSlide(h);
    openRegion(h, 'R02');
    settleSlide(h);
    list = oneNamed(h.moduleRoot, 'RegionListView_R02', 'R02 列表');
    tapByName(list, 'footer_action', '升级 PR01');
    await flushAcks();
    tapByName(list, 'back_to_fortress', '返回主城');
    settleSlide(h);
    checkNear(oneNamed(h.home, 'busy_bar', 'dock 忙碌条').getScale().x, 1,
        'S10.2 所有槽都在跑 → dock 忙碌比 1.0');
    const woodFull = chipValue(h, 'wood');
    const stoneFull = chipValue(h, 'stone');

    // 第三栋：投影认为可升级（投影不判队列槽），权威层必须拒绝 → Module 必须播报且不留假状态
    openRegion(h, 'R03');
    settleSlide(h);
    list = oneNamed(h.moduleRoot, 'RegionListView_R03', 'R03 列表');
    tapByName(list, 'footer_action', '升级 MI01（队列已满）');
    await flushAcks();
    const toast = toastOf(list, 'toast', 'R03 列表 toast');
    checkEq(toast.active, true, 'S10.3 队列满 → 失败必须播报（05 §D.4 硬规则二）');
    checkEq(toast.text, '建造队列已满', 'S10.4 失败文案按 code 映射，不把英文 message 甩给玩家');
    checkEq(h.handle.pendingCommandCount, 0, 'S10.5 预测失败不进 pending（没有在飞的假命令）');
    checkEq(chipValue(h, 'wood'), woodFull, 'S10.6 失败不扣木材');
    checkEq(chipValue(h, 'stone'), stoneFull, 'S10.7 失败不扣石料');
    const mi01Text = rowLabelText(rowByText(list, buildingNameOf('MI01')));
    checkIncludes(mi01Text, 'UPGRADABLE', 'S10.8 失败后该行仍为 UPGRADABLE（没被乐观态写脏）');
    checkNotIncludes(mi01Text, 'BUILDING', 'S10.9 失败后没有留下幽灵「升级中」行');
    h.handle.destroy();
}

// ─────────────────────────────────────────────────────────────────────────────
// S11 · View 护栏（returnTo / easing / rows 上限）——直接构造 View，不经 Module
// ─────────────────────────────────────────────────────────────────────────────

function sectionViewGuards(): void {
    process.stdout.write('--- S11 View 护栏 ---\n');
    setNow(FIXED_NOW);
    const snap = baseSnapshot({ wood: 9000, stone: 3000, material: 2000, soul: 2000, gold: 15000 });
    const projection = createFortressProjection(snap, content, hotspots, FIXED_NOW);
    const rows = projection.regionRows('R01');
    const options = {
        now: (): number => FIXED_NOW,
        onUpgrade: (_id: string): void => { /* 护栏段不接业务 */ },
        onCancel: (_q: number): void => { /* 同上 */ },
        onClaim: (_q: number): void => { /* 同上 */ },
        onDetail: (_id: string): void => { /* 同上 */ },
    };

    // returnTo：三值之外一律 fail-fast。
    // ⚠ 派工书写的是 `returnTo==='home'`，但契约里**没有** home 这个值（只有 queue/fortress/region）——
    //    这正是要拦的"凭印象编出来的枚举值"，所以把它当反例断言。
    checkEq(RETURN_TO_VALUES.length, 3, 'S11.1 returnTo 合法值恰好三值');
    checkThrows(() => {
        createFortressRegionListView('R01', hotspots, rows, 'home' as unknown as ReturnTo, options);
    }, /invalid returnTo/, 'S11.2 returnTo="home"（契约里不存在的值）被 fail-fast 拦住');
    checkThrows(() => {
        createFortressRegionListView('R01', hotspots, rows, '' as unknown as ReturnTo, options);
    }, /invalid returnTo/, 'S11.3 returnTo="" 被拦住（禁止 `returnTo || fortress` 兜底）');
    for (const value of RETURN_TO_VALUES) {
        const view = createFortressRegionListView('R01', hotspots, rows, value, options);
        checkEq(view.root.name, 'RegionListView_R01', 'S11.4 returnTo="' + value + '" 可构造且根名正确');
        check(view.root.children.length > 0, 'S11.5 returnTo="' + value + '" 的面板真的建了子节点');
        view.destroy();
        checkEq(view.root.parent, null, 'S11.6 returnTo="' + value + '" destroy 后已 detach');
    }

    // easing：只认 linear / ease-out，其余 fail-fast
    checkThrows(() => resolveEasing('bounce'), /unsupported easing/, 'S11.7 未知 easing 曲线被拦住');
    const broken = JSON.parse(JSON.stringify(hotspots)) as HotspotsDocument;
    broken.regionListPage.panel.easing = 'bounce';
    checkThrows(() => {
        createFortressRegionListView('R01', broken, rows, 'fortress', options);
    }, /unsupported easing/, 'S11.8 hotspots 里的 easing 被改坏 → 列表页构造即抛（不静默忽略）');

    // rows 超 maxRowsPerRegion：数据违规必须抛，不许静默截断
    const tooMany: RegionRow[] = [];
    for (let i = 0; i <= PAGE.maxRowsPerRegion; i++) tooMany.push(rows[0]);
    checkThrows(() => {
        createFortressRegionListView('R01', hotspots, tooMany, 'fortress', options);
    }, /maxRowsPerRegion/, 'S11.9 rows > maxRowsPerRegion 直接抛（数据违规不当常态处理）');

    // 构造即渲染：一次 tick 都不调，行文本已经在屏上（滑入不留白屏）
    const view = createFortressRegionListView('R01', hotspots, rows, 'fortress', options);
    const texts = allLabelTexts(view.root);
    check(texts.some((t) => t.indexOf('黑鸦大厅') >= 0), 'S11.10 构造即渲染（首帧就有行文本）');
    check(texts.some((t) => t.indexOf('升级最便宜项') >= 0), 'S11.11 底栏 contextual 主按钮已按行态就位');
    view.destroy();
}

// ─────────────────────────────────────────────────────────────────────────────
// console 捕获（断言"只记日志"这类行为的唯一可观察面）
// ─────────────────────────────────────────────────────────────────────────────

interface ConsoleCapture {
    lines: string[];
    restore(): void;
}

function captureConsole(method: 'info' | 'warn' | 'log'): ConsoleCapture {
    const target = console as unknown as Record<string, (msg: string) => void>;
    const original = target[method];
    const lines: string[] = [];
    target[method] = (msg: string): void => { lines.push(String(msg)); };
    return {
        lines,
        restore(): void { target[method] = original; },
    };
}

// ─────────────────────────────────────────────────────────────────────────────
// S12 · 产量文案的小数位规则（「要么整数、要么 1 位小数」）
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 这一节守的是**显示口径**，与结算口径刻意不同：
 *   结算用全精度（`Σproduces × elapsed / 3600000` 再 floor，冻结不改），显示最多 1 位小数。
 * 所以「文案 421.9/h、实际按 421.92 结算」是设计而非误差。若有人为了"对得上"
 * 把内容表的产量 round 成 1 位，2A 的逐格对拍（门禁 [16]）会先红——两边互为保险。
 *
 * 三条都是必须的，缺一条就会出现"改对了但没人知道"：
 *   12.1 函数边界表：把四舍五入的四个方向（不进位 / 进位 / 进位成整数 / 负数）钉死；
 *   12.2 全内容表扫描：证明 350 级 × 5 资源的真值**全部**落在规则内（不是抽查两个好看的值）；
 *   12.3 真 UI 断言：列表展开区与详情面板必须给出**同一个**字符串（单一出口的实测证据）。
 */
async function sectionRateFormat(): Promise<void> {
    process.stdout.write('--- S12 产量文案小数位 ---\n');

    // 10.1 边界表（期望值手写，不反推实现）
    const cases: [number, string][] = [
        [60, '60'],           // 整数原样，不带 .0（PR01 Lv1 真值）
        [1000, '1000'],
        [69.12, '69.1'],      // 2 位 → 1 位，不进位（PR01 Lv2 真值）
        [78.48, '78.5'],      // 2 位 → 1 位，进位（PR01 Lv3 真值）
        [421.92, '421.9'],    // 30 级真值（02 §1.4 满级产量）
        [421.96, '422'],      // 进位后正好是整数 → 按整数输出，不出现 422.0
        [0, '0'],
        [-9.36, '-9.4'],      // 差值格式化不能崩（负号不是拼接出来的，是数值本身）
    ];
    for (const [value, want] of cases) {
        checkEq(formatRate(value), want, 'S12.1 formatRate(' + value + ') = ' + want);
    }

    // 12.2 全内容表：16 栋 × 350 级里的每个非零产量都必须落在「整数或 1 位小数」，
    //      且不能被格式化吞成 0（真实产量 <0.05 时会出现，那时是数值设计出错，不是格式问题）。
    const rateShape = /^-?\d+(\.\d)?$/;
    let rateCells = 0;
    for (const b of content.buildings) {
        for (const lv of b.levels) {
            const produces = lv.produces;
            if (produces === undefined) continue;
            for (const r of Object.keys(produces)) {
                rateCells += 1;
                const v = produces[r];
                const text = formatRate(v);
                if (!rateShape.test(text)) {
                    fail(b.id + ' Lv' + lv.level + '.' + r + ' 产量 ' + v + ' 格式化后 = ' + show(text)
                        + '（应满足「整数或 1 位小数」）');
                }
                if (v !== 0 && text === '0') {
                    fail(b.id + ' Lv' + lv.level + '.' + r + ' 产量 ' + v + ' 被格式化成 0/h（显示会骗玩家没产出）');
                }
            }
        }
    }
    check(rateCells >= 140, 'S12.2 全内容表产量格数 ' + rateCells + ' >= 140（5 座生产建筑 × 30 级 = 150，真的扫完了）');

    // 12.3 真 UI：PR01 Lv2（69.12/h）——整数或 1 位小数的规则必须在**渲染结果**里看得见，
    //      否则"函数改对了"但某处仍在就地拼 `${produces[r]}/h`，测试照样绿。
    const snap = baseSnapshot({ wood: 9000, stone: 3000, material: 2000, soul: 2000, gold: 15000 });
    snap.fortress.level = 3;   // Lv2 的可升级前提（门槛 2002）；也与「PR01 已解锁」一致
    snap.buildings = [
        { buildingId: 'HL01', level: 3 },
        { buildingId: 'PR01', level: 2 },
    ];
    const h = startHarness(snap);

    openRegion(h, 'R02');
    const list = maybeNamed(h.moduleRoot, 'RegionListView_R02');
    check(list !== null, 'S12.3 R02 列表视图出现');
    const listNode = list as Node;
    const row = rowByText(listNode, '伐木场');
    check(row !== null, 'S12.3 找到伐木场行');
    const rowNode = row as Node;
    tap(oneNamed(rowNode, 'row_hit', '行命中区'));
    const expandText = labelTextOf(firstNamed(bandOf(rowNode), 'expand_text'));

    checkIncludes(expandText, '产出：木材 69.1/h', 'S12.3 展开区产量 = 1 位小数（69.12 不原样露出）');
    checkNotIncludes(expandText, '69.12', 'S12.3 展开区不出现 2 位小数 69.12');
    checkIncludes(expandText, '木材 78.5/h（+9.4）', 'S12.3 下一级预览：新值与差值同一格式');
    checkNotIncludes(expandText, '78.48', 'S12.3 预览不出现 2 位小数 78.48');
    checkNotIncludes(expandText, '9.36', 'S12.3 差值不出现 2 位小数 9.36');

    // 详情面板复用同一个 summaryOf：两处文案必须逐字相同（不是"各自看起来都对"）
    tap(oneNamed(rowNode, 'btn_detail', '查看详情按钮'));
    const detail = maybeNamed(h.moduleRoot, 'BuildingDetail_PR01');
    check(detail !== null, 'S12.3 详情面板出现');
    const bodyText = labelTextOf(oneNamed(detail as Node, 'detail_body', '详情正文'));
    checkIncludes(bodyText, '产出：木材 69.1/h', 'S12.3 详情正文与展开区同一出口（同为 69.1）');
    checkNotIncludes(bodyText, '69.12', 'S12.3 详情正文不出现 2 位小数');

    h.handle.destroy();
}

// ─────────────────────────────────────────────────────────────────────────────
// S13 · 科技面板（M2-2B，01 §4 / 04 §2.2）
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 2B 的验收面：面板能不能把**投影的四态**如实画出来，以及面板上的两个按钮
 * （研发 / 取消）是不是真的通到命令层。
 *
 * 这一段的每条断言都从**内容表/快照**取值（节点名、阶、图书馆门槛、研位数、cost、时长），
 * 不写死「41」「30m」「武人操典」这类字面量：2B 的内容表是从 01 §4.2 生成的真表，
 * 一旦有人改表，这里应当红在"文案对不上"，而不是红在一串魔法数字上。
 *
 * 覆盖的四件事（对应 M2 计划 §3 的 2B 判据）：
 *   13.a 四态：已研 / 研发中 / 可研发 / 未解锁 —— 含 LOCKED **点名**缺哪一条；
 *   13.b 命令通路：点研发 → 乐观态 + 扣费；研位满 → 2013 文案（不是静默无反应）；
 *   13.c 取消：行回到可研发 + 全额返还 + 研位释放；
 *   13.d 分页：页码、行内容真的换页、末页钳位（含"往回翻真的往回走"）。
 */
async function sectionTechPanel(): Promise<void> {
    process.stdout.write('--- S13 科技面板（2B）---\n');
    setNow(FIXED_NOW);
    const snap = baseSnapshot({ wood: 9000, stone: 3000, material: 2000, soul: 5000, gold: 20000 });
    const h = startHarness(snap);

    const p = (n: string): string => '科技 · ' + n;
    const panelOf = (): Node => oneNamed(h.moduleRoot, 'TechPanel', '科技面板');
    const techRows = (panel: Node): Node[] =>
        panel.children.filter((n) => n.name === 'tech_row' && n.active);
    const rowTextOf = (row: Node): string | null => labelTextOf(firstNamed(row, 'tech_text'));
    const techRowByText = (panel: Node, needle: string): Node | null => {
        for (const row of techRows(panel)) {
            const text = rowTextOf(row);
            if (text !== null && text.indexOf(needle) >= 0) return row;
        }
        return null;
    };
    const techNodeOf = (id: string) => content.tech.nodes.filter((n) => n.id === id)[0];
    const techNameOf = (id: string): string => techNodeOf(id).name;
    const resNameOf = (id: string): string =>
        content.resources.filter((r) => r.id === id)[0].name;
    /** 图书馆等级 = 快照里 RE01 的实例等级（没有实例即 0）——与投影同一个来源。 */
    const libraryLevel = (): number => {
        const inst = currentSnapshot.buildings.filter((b) => b.buildingId === 'RE01')[0];
        return inst === undefined ? 0 : inst.level;
    };
    const slots = (): number => researchSlotsAt(content, libraryLevel());
    const total = content.tech.nodes.length;
    /** 页大小由几何现算（投影同一算式）：floor(listH / rowH)。 */
    const pageSize = Math.floor(PAGE.listH / PAGE.rowH);
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    const pageLabelOf = (panel: Node): string | null =>
        labelTextOf(oneNamed(panel, 'tech_page', '页码'));
    const titleOf = (panel: Node): string | null =>
        labelTextOf(oneNamed(panel, 'tech_title', '面板标题'));

    // ① 左栏「科技」入口 → 面板（用户口径：入口不新开 dock，走系统栏）
    checkEq(maybeNamed(h.moduleRoot, 'TechPanel'), null, p('S13.1 打开前没有面板节点'));
    tap(oneNamed(h.home, 'chrome_rail_tech', '左栏科技入口'));
    const panel = maybeNamed(h.moduleRoot, 'TechPanel');
    check(panel !== null, p('S13.2 点左栏「科技」→ 科技面板出现'));
    const panelNode = panel as Node;
    checkEq(panelNode.parent, h.moduleRoot, p('S13.3 面板挂在模块根下'));
    check(indexInParent(panelNode, '面板') > indexInParent(h.home, '主城'),
        p('S13.4 面板渲染在主城之上（索引比较，不靠名字猜）'));
    checkNear(panelNode.getPosition().x, toX(PANEL.xFrom, PANEL.w), p('S13.5 滑入起点 x === panel.xFrom'));
    settleSlide(h);
    checkNear(panelNode.getPosition().x, toX(PANEL.xTo, PANEL.w),
        p('S13.6 滑入结束 x === panel.xTo（逐帧插值真的跑了）'));

    // ② 标题三段：已研/总数、研位占用、图书馆等级（全部现算，不写死 41 / 1/1 / Lv1）
    const title = titleOf(panelNode);
    checkIncludes(title, '科技 0/' + total, p('S13.7 标题含「已研 0/总节点数」'));
    checkIncludes(title, '研位 0/' + slots(), p('S13.8 标题含研位占用（0/图书馆等级决定的槽数）'));
    checkIncludes(title, '图书馆 Lv' + libraryLevel(), p('S13.9 标题含图书馆等级'));

    // ③ 行：每页行数 = 几何页大小；首行是 class 树的 T1（排序 = 树 → 阶 → id）
    checkEq(techRows(panelNode).length, Math.min(pageSize, total),
        p('S13.10 每页行数 === floor(listH / rowH)'));
    const firstRow = techRows(panelNode)[0];
    const firstText = rowTextOf(firstRow);
    const firstNode = techNodeOf('cl_01');
    checkIncludes(firstText, firstNode.name, p('S13.11 首行是 cl_01（按树 → 阶 → id 排序）'));
    checkIncludes(firstText, 'T' + firstNode.tier, p('S13.12 首行带层级'));
    checkIncludes(firstText, '可研发', p('S13.13 无前置且图书馆够 → 状态「可研发」'));
    checkIncludes(firstText, resNameOf('soul') + ' ' + firstNode.cost['soul'],
        p('S13.14 行内含消耗（资源名取内容表，值取 cost）'));
    checkIncludes(firstText, (firstNode.researchDurationSec / 60) + 'm',
        p('S13.15 行内含研发时长（秒 → 分，不写死 30m）'));
    checkIncludes(firstText, firstNode.effect, p('S13.16 行内含效果原文'));

    // ④ 未解锁：必须**点名**缺哪一条（否则玩家不知道去升楼还是去研前置）
    const lockedRow = techRowByText(panelNode, '未解锁');
    check(lockedRow !== null, p('S13.17 第 1 页存在未解锁行（T2 起：图书馆只到 Lv' + libraryLevel() + '）'));
    const lockedRow_ = lockedRow as Node;
    const lockedText = rowTextOf(lockedRow_);
    checkIncludes(lockedText, '前置未研：' + techNameOf('cl_01'),
        p('S13.18 LOCKED 点名前置（显示名，不是 cl_01 这种 id）'));
    checkIncludes(lockedText, '需图书馆 Lv' + content.tech.tierUnlock[1].libraryLevel,
        p('S13.19 LOCKED 点名图书馆门槛（T2 的真实门槛）'));
    const lockedBtn = firstNamed(lockedRow_, 'tech_action');
    checkEq(lockedBtn !== null && (lockedBtn as Node).active, false,
        p('S13.20 未解锁行不给可点的假按钮（按钮节点存在但不显示）'));

    // ⑤ 研发：乐观态 + 扣费（数值来自内容表，不写死 200/300）
    const row01 = techRowByText(panelNode, techNameOf('cl_01')) as Node;
    const soulBefore = chipValue(h, 'soul');
    tap(oneNamed(row01, 'tech_action', '研发按钮'));
    checkEq(h.handle.pendingCommandCount, 1, p('S13.21 点研发 → pendingCount === 1'));
    checkIncludes(rowTextOf(row01), '研发中', p('S13.22 乐观态：行文案立刻变「研发中」'));
    checkEq(buttonLabelText(oneNamed(row01, 'tech_action', '行内按钮')), '取消',
        p('S13.23 在研行的按钮切成「取消」'));
    checkEq(chipValue(h, 'soul'), soulBefore - firstNode.cost['soul'],
        p('S13.24 乐观扣费：灵魂结晶减少 === 内容表 cost'));
    await flushAcks();
    checkEq(h.handle.pendingCommandCount, 0, p('S13.25 落 ack 后 pendingCount 归零'));
    checkIncludes(titleOf(panelNode), '研位 1/', p('S13.26 ack 后标题研位占用 = 1'));
    checkIncludes(rowTextOf(row01), '研发中', p('S13.27 ack 后仍在研（权威与乐观一致）'));

    // ⑥ 研位已满 → 2013（**不是** 2004）：面板不撒谎，回执必须落到面板的 toast 上
    const row02 = techRowByText(panelNode, techNameOf('cl_02')) as Node;
    tap(oneNamed(row02, 'tech_action', '第二个研发按钮'));
    const techToast = toastOf(panelNode, 'tech_toast', '科技面板 toast');
    checkEq(techToast.active, true, p('S13.28 研位满时点研发有反馈（不静默）'));
    checkIncludes(techToast.text, '研发位已满', p('S13.29 反馈文案 = 研位已满（2013，不是建造队列 2004）'));
    checkEq(h.handle.pendingCommandCount, 0, p('S13.30 被拒的命令不入 pending（没有可重放的东西）'));
    checkIncludes(rowTextOf(row02), '可研发', p('S13.31 被拒的行状态不变（乐观态没被写进去）'));

    // ⑦ 取消：行回到可研发 + 全额返还（基数走 tech.cost）+ 研位释放
    tap(oneNamed(row01, 'tech_action', '取消按钮'));
    checkIncludes(rowTextOf(row01), '可研发', p('S13.32 取消后行回到「可研发」'));
    checkEq(chipValue(h, 'soul'), soulBefore, p('S13.33 取消全额返还：灵魂结晶回到研发前'));
    await flushAcks();
    checkIncludes(titleOf(panelNode), '研位 0/', p('S13.34 取消后研位释放（标题回到 0）'));

    // ⑧ 分页：页码 / 行内容真的换页 / 末页钳位 / 往回翻真的往回走
    checkEq(pageLabelOf(panelNode), '1' + '/' + pageCount, p('S13.35 页码 = 1/总页数'));
    const page1Texts = techRows(panelNode).map(rowTextOf).join('|');
    tap(oneNamed(panelNode, 'tech_next', '下一页'));
    checkEq(pageLabelOf(panelNode), '2' + '/' + pageCount, p('S13.36 下一页 → 2/N'));
    const page2Texts = techRows(panelNode).map(rowTextOf).join('|');
    check(page2Texts !== page1Texts, p('S13.37 翻页后行内容真的变了（不是只改页码）'));
    checkNotIncludes(page2Texts, techNameOf('cl_01'), p('S13.38 第 2 页不再有 cl_01（切片生效）'));
    tap(oneNamed(panelNode, 'tech_prev', '上一页'));
    checkEq(pageLabelOf(panelNode), '1' + '/' + pageCount, p('S13.39 上一页回到 1/N'));
    for (let i = 1; i < pageCount; i++) tap(oneNamed(panelNode, 'tech_next', '下一页'));
    checkEq(pageLabelOf(panelNode), pageCount + '/' + pageCount, p('S13.40 连点下一页 → 末页'));
    tap(oneNamed(panelNode, 'tech_next', '下一页'));
    checkEq(pageLabelOf(panelNode), pageCount + '/' + pageCount,
        p('S13.41 末页再点下一页仍停在末页（钳位，不越界）'));
    tap(oneNamed(panelNode, 'tech_prev', '上一页'));
    checkEq(pageLabelOf(panelNode), (pageCount - 1) + '/' + pageCount,
        p('S13.42 末页往回翻一页就真的往回走（页码没有留下越界"欠账"）'));

    // ⑨ 关闭：滑出后销毁，主城还在
    tap(oneNamed(panelNode, 'tech_close', '关闭键'));
    settleSlide(h);
    checkEq(panelNode.parent, null, p('S13.43 关闭后面板从父节点移除'));
    checkEq(panelNode.isValid, false, p('S13.44 关闭后面板节点已销毁'));
    checkEq(h.home.isValid, true, p('S13.45 关闭后主城仍在（面板不是唯一界面）'));

    // ⑩ 互斥：面板开着时点区域不会叠出列表（同一槽位的替换式导航，§K.4b）
    tap(oneNamed(h.home, 'chrome_rail_tech', '左栏科技入口'));
    const panel2 = oneNamed(h.moduleRoot, 'TechPanel', '科技面板（第二次）');
    settleSlide(h);
    checkEq(pageLabelOf(panel2), '1' + '/' + pageCount, p('S13.46 重新打开回到第 1 页（页码不跨会话残留）'));
    openRegion(h, 'R01');
    checkEq(maybeNamed(h.moduleRoot, 'RegionListView_R01'), null,
        p('S13.47 科技面板开着时点区域热点不会叠出列表'));
    const blockToast = toastOf(panel2, 'tech_toast', '科技面板 toast（互斥提示）');
    checkIncludes(blockToast.text, '请先关闭科技面板', p('S13.48 互斥时给出提示，而不是静默无反应'));
    h.handle.destroy();
}

/** 科技工作台 v1：新 UI 主路径，旧 S13 七页列表仅保留为历史回归参考。 */
async function sectionTechWorkspace(): Promise<void> {
    process.stdout.write('--- S13R 科技工作台（研发槽 / DAG / 左侧详情）---\n');
    setNow(FIXED_NOW);
    const snap = baseSnapshot({ wood: 9000, stone: 3000, material: 2000, soul: 5000, gold: 20000 });
    const h = startHarness(snap);
    const p = (name: string): string => `科技工作台 · ${name}`;
    const projection = projectionModule.createFortressProjection(snap, content, hotspots, FIXED_NOW);
    const workspace = projection.techWorkspace(FIXED_NOW);
    checkEq(workspace.stages.length, 41, p('保留 41 个独立业务节点'));
    checkEq(workspace.groups.filter((g) => g.treeId === 'relic').length, 4,
        p('遗物统御 9 个节点合并为 4 个视觉节点'));
    checkEq(workspace.trees.filter((t) => t.id === 'relic')[0].name, '遗物统御', p('新树进入投影'));
    checkEq(workspace.slots.length, 2, p('最大研究槽数为 2'));
    check(workspace.slots[0].unlocked && !workspace.slots[1].unlocked,
        p('初始图书馆 Lv1：研位1开放、研位2上锁'));
    const completed = baseSnapshot({ soul: 0, gold: 0 });
    completed.tech.done = content.tech.nodes.filter((node) => node.tree === 'relic').map((node) => node.id);
    const bonuses = fortressSimulationModule.resolveRelicTechBonuses(content, completed);
    checkEq(bonuses.teamRelicSlots, 3, p('遗物匣三阶段总共开放 3 个队伍遗物槽'));
    checkEq(bonuses.extraRelicCarryLimit, 1, p('行囊扩容 +1 带入上限'));
    checkEq(bonuses.expeditionRewardBonusBp, 3600, p('结算奖励四档累计 +36%'));
    checkEq(bonuses.relicSalvageMultiplierBp, 12500, p('残响回收使分解产出 ×1.25'));

    tap(oneNamed(h.home, 'chrome_rail_tech', '左栏科技'));
    const screen = oneNamed(h.moduleRoot, 'TechWorkspace', '全屏工作台');
    check(indexInParent(screen, '工作台') > indexInParent(h.home, '主城'),
        p('科技界面在主城之上'));
    checkNear(sizeOf(screen).w, FULL.w, p('1560 时科技工作台与可见宽度一致'));
    checkIncludes(labelTextOf(oneNamed(screen, 'tech_title', '标题')), '科技 0/41', p('标题进度'));
    tap(oneNamed(screen, 'tech_slot_2', '锁定槽'));
    checkIncludes(labelTextOf(oneNamed(screen, 'tech_toast_text', '锁定提示')), '图书馆 Lv10',
        p('点击锁显示具体等级'));

    tap(oneNamed(screen, 'tech_tree_relic', '遗物统御入口'));
    const relicCards = named(screen, 'tech_group_relic:遗物匣');
    checkEq(relicCards.length, 1, p('遗物匣 I~III 合并成一个图标'));
    checkEq(labelTextOf(oneNamed(relicCards[0], 'tech_group_badge', '系列进度')), '0/3',
        p('角标为已完成/总等级'));
    tap(relicCards[0]);
    checkIncludes(labelTextOf(oneNamed(screen, 'tech_detail_title', '详情标题')), '遗物匣 I',
        p('合并图标默认打开下一未完成等级'));
    tap(oneNamed(screen, 'tech_stage_cl_03', '第二级'));
    checkIncludes(labelTextOf(oneNamed(screen, 'tech_detail_title', '详情标题')), '遗物匣 II',
        p('系列内部切换具体逻辑节点'));
    checkEq(named(screen, 'tech_prereq_cl_01').length, 1, p('仅显示直接缺失前置 cl_01'));
    tap(oneNamed(screen, 'tech_prereq_cl_01', '前置导航'));
    checkIncludes(labelTextOf(oneNamed(screen, 'tech_detail_title', '详情标题')), '遗物匣 I',
        p('点击前置节点导航并更新左侧详情'));
    tap(oneNamed(screen, 'tech_group_relic:战利品鉴识', '结算收益系列'));
    tap(oneNamed(screen, 'tech_stage_cl_09', '最终结算收益等级'));
    checkEq(named(screen, 'tech_prereq_cl_07').length, 1,
        p('终极节点直接缺失前置 CL-07'));
    checkEq(named(screen, 'tech_prereq_cl_08').length, 1,
        p('终极节点直接缺失前置 CL-08'));
    checkIncludes(labelTextOf(oneNamed(screen, 'tech_requirement_0', '缺失图书馆门槛')),
        '图书馆 Lv16', p('T5 节点显示图书馆最终等级要求'));
    checkIncludes(labelTextOf(oneNamed(screen, 'tech_requirement_1', '缺失黯蚀实验室门槛')),
        'Lv10', p('建筑资格直接显示最终等级，不允许导航到其他建筑'));
    tap(oneNamed(screen, 'tech_group_relic:遗物匣', '返回遗物匣系列'));

    const soulBefore = chipValue(h, 'soul');
    tap(oneNamed(screen, 'tech_research', '研发入口'));
    checkEq(h.handle.pendingCommandCount, 1, p('研发命令正常进入乐观客户端'));
    checkEq(chipValue(h, 'soul'), soulBefore - content.tech.nodes[0].cost['soul'],
        p('研发扣费来自权威配置'));
    await flushAcks();
    checkEq(h.handle.pendingCommandCount, 0, p('研发 ACK 回来'));
    checkIncludes(labelTextOf(oneNamed(screen, 'tech_slot_1', '研位1').children.find((n) => n.name === 'name') ?? null),
        '遗物匣 I', p('研发中槽位显示项目名称'));
    checkIncludes(labelTextOf(oneNamed(screen, 'tech_slot_1', '研位1').children.find((n) => n.name === 'remain') ?? null),
        ':', p('研位显示倒计时'));
    tap(oneNamed(screen, 'tech_group_relic:战利品鉴识', '独立可研系列'));
    tap(oneNamed(screen, 'tech_research', '第二项研发'));
    checkIncludes(labelTextOf(oneNamed(screen, 'tech_toast_text', '研位满提示')), '研发位已满',
        p('研发槽满沿用服务端 2013，不占建筑队列'));
    tap(oneNamed(screen, 'tech_slot_1', '跳转当前研究'));
    checkIncludes(labelTextOf(oneNamed(screen, 'tech_detail_title', '回到研究详情')), '遗物匣 I',
        p('点击忙碌槽能定位正在研究的节点'));
    tap(oneNamed(screen, 'tech_cancel', '取消当前研究'));
    await flushAcks();
    checkEq(chipValue(h, 'soul'), soulBefore, p('取消研发返还资源'));
    tap(oneNamed(screen, 'tech_close', '退出工作台'));
    tick(h, .2);
    checkEq(screen.parent, null, p('关闭后科技工作台移除'));
    check(h.home.isValid, p('主城没有被销毁'));
    h.handle.destroy();
}

// ─────────────────────────────────────────────────────────────────────────────
// 主流程
// ─────────────────────────────────────────────────────────────────────────────

/**
 * v0.9 可见区回归：同一主城布局在 1560/1280 宽屏之间动态变化时，
 * 滑出区域/详情/科技贴住可见右侧，左栏与矢量 dock 外框贴住可见左右两端。
 * 模拟 Creator 实际表现：view.getVisibleSize 始终返回设计尺寸 1560，
 * 只有 screen.windowSize 随 1280/1560 真实窗口变化。
 */
function sectionResponsiveViewport(): void {
    process.stdout.write('--- S14 可见画面边缘对齐 ---\n');
    const viewport = cc.view as unknown as {
        getVisibleSize?: () => { width: number; height: number };
    };
    const renderer = cc as unknown as {
        screen: { windowSize: { width: number; height: number } };
    };
    const normalWidth = FULL.w;
    const narrowWidth = hotspots.meta.frames.mustKeepFrame.w;
    viewport.getVisibleSize = () => ({ width: normalWidth, height: FULL.h });
    renderer.screen.windowSize.width = narrowWidth;
    renderer.screen.windowSize.height = FULL.h;

    const h = startHarness(baseSnapshot({ wood: 9000, stone: 3000, material: 2000, soul: 2000, gold: 15000 }));
    tick(h, 0.016);
    const railBg = oneNamed(h.home, 'chrome_rail_bg', '自适应左栏');
    const railLayer = oneNamed(h.home, 'chrome_rail_items', '自适应左栏条目');
    const dockArt = oneNamed(h.home, 'FortressDockArt', '矢量底栏背景');
    const visibleLeft = FULL.x + (FULL.w - narrowWidth) / 2;
    const screenLeft = -narrowWidth / 2;
    const railHalf = CHROME.leftRail.w / 2;
    checkNear(railBg.getPosition().x - railHalf, screenLeft,
        'S14.1 1280 左栏底板左沿 = 当前屏幕左沿');
    const railEntry = oneNamed(railLayer, 'chrome_rail_activity', '活动入口');
    checkNear(railLayer.getPosition().x + railEntry.getPosition().x - railHalf, screenLeft,
        'S14.2 活动入口真实命中左沿跟随视口');
    checkNear(sizeOf(dockArt).w, narrowWidth, 'S14.3 dock 矢量板 = 1280 可见宽度');
    const frame = dockArt.getComponent(cc.Graphics) as unknown as { ops: Array<{ op: string; args: number[] }> } | null;
    check(frame !== null && frame.ops.some(op => op.op === 'rect' && Math.abs(op.args[2] - narrowWidth) < 0.001),
        'S14.4 dock 外框由 Graphics 按可见宽度绘制');

    openRegion(h, 'R02');
    settleSlide(h);
    const list = oneNamed(h.moduleRoot, 'RegionListView_R02', '1280 建筑列表');
    checkNear(list.getPosition().x + PANEL.w / 2, narrowWidth / 2,
        'S14.5 1280 列表右沿 = 屏幕右沿（无 140px 被裁）');
    const row = rowByText(list, '伐木场');
    check(row !== null, 'S14.5a 1280 面板能找到伐木场业务行');
    if (row === null) throw new Error('R02 缺伐木场行');
    tap(oneNamed(row, 'row_hit', '1280 列表行'));
    tap(oneNamed(row, 'btn_detail', '1280 查看详情按钮'));
    settleSlide(h);
    const detail = oneNamed(h.moduleRoot, 'BuildingDetail_' + 'PR01', '1280 建筑详情');
    const detailPanel = oneNamed(detail, 'detail_panel', '1280 详情容器');
    checkNear(detailPanel.getPosition().x + PANEL.w / 2, narrowWidth / 2,
        'S14.6 1280 详情右沿 = 屏幕右沿');

    // 窗口展开时，已打开面板无需重新创建就能锚到新的真实边界。
    renderer.screen.windowSize.width = normalWidth;
    tick(h, 0.016);
    checkNear(list.getPosition().x + PANEL.w / 2, normalWidth / 2,
        'S14.7 实时扩至 1560 后列表移动到新右沿');
    checkNear(detailPanel.getPosition().x + PANEL.w / 2, normalWidth / 2,
        'S14.8 实时扩至 1560 后详情移动到新右沿');
    checkNear(railBg.getPosition().x - railHalf, -normalWidth / 2,
        'S14.9 实时扩至 1560 后左栏贴新左沿');
    checkNear(sizeOf(dockArt).w, normalWidth, 'S14.10 dock 矢量板随屏幕扩至 1560');
    h.handle.destroy();

    renderer.screen.windowSize.width = narrowWidth;
    const techHarness = startHarness(baseSnapshot({ wood: 9000, stone: 3000, material: 2000, soul: 2000, gold: 15000 }));
    tap(oneNamed(techHarness.home, 'chrome_rail_tech', '科技入口'));
    settleSlide(techHarness);
    const tech = oneNamed(techHarness.moduleRoot, 'TechWorkspace', '1280 科技工作台');
    checkNear(sizeOf(tech).w, narrowWidth,
        'S14.11 1280 科技工作台宽度等于可见宽度');
    checkNear(tech.getPosition().x - sizeOf(tech).w / 2, -narrowWidth / 2,
        'S14.11a 1280 左沿贴当前视口左边界');
    renderer.screen.windowSize.width = normalWidth;
    tick(techHarness, .016);
    checkNear(sizeOf(tech).w, normalWidth,
        'S14.11b 热更新到 1560 时科技工作台自动重排');
    techHarness.handle.destroy();
    renderer.screen.windowSize.width = normalWidth;
    delete viewport.getVisibleSize;
    checkNear(visibleLeft, (normalWidth - narrowWidth) / 2,
        'S14.12 1280 裁切量 = 两侧均分');
}

async function main(): Promise<void> {
    installFixedClock();

    // S1~S4 共用同一个 Module 实例：一条"玩家一路点下去"的连续路径，
    // 比四个互不相干的新实例更能暴露"刷新顺序 / 状态残留"这类问题。
    setNow(FIXED_NOW);
    const h = startHarness(baseSnapshot({ wood: 9000, stone: 3000, material: 2000, soul: 2000, gold: 15000 }));
    checkEq(h.handle.readOnly, false, 'S0.1 数据就绪（resources.load 走桩读盘成功）→ 非降级只读态');
    sectionHomeShell(h);
    sectionChrome(h);
    await runFiveStep(h, {
        regionId: 'R01',
        buildingId: 'HL01',
        buildingName: '黑鸦大厅',
        rowCount: 2,
        expandFragments: ['产出：', '消耗：'],
    });
    await runFiveStep(h, {
        regionId: 'R02',
        buildingId: 'PR01',
        buildingName: '伐木场',
        rowCount: 6,
        expandFragments: ['产出：木材 60/h', '下一级：', '消耗：'],
    });
    h.handle.destroy();
    checkEq(h.home.isValid, false, 'S4.1 destroy 后主城节点已失效（不留悬挂树）');

    await sectionLumberProduction();
    await sectionStorageCap();
    await sectionCancel();
    await sectionDock();
    await sectionOfflineReplay();
    await sectionReplayOnTheWire();
    await sectionQueueFull();
    sectionViewGuards();
    await sectionRateFormat();
    await sectionTechWorkspace();
    sectionResponsiveViewport();

    for (const line of observations) process.stdout.write('[observe] ' + line + '\n');
    process.stdout.write('FORTRESS_VIEW_TESTS_OK ' + assertions + '\n');
}

main().then(() => {
    restoreClock();
}).catch((e: unknown) => {
    restoreClock();
    const err = e as Error;
    process.stdout.write('FORTRESS_VIEW_TESTS_FAIL\n');
    process.stdout.write((err && err.stack ? err.stack : String(e)) + '\n');
    process.exit(1);
});
