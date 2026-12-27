/**
 * S3-A · 要塞本地权威状态机（State 层）
 *
 * 口径唯一来源：S3_派工与契约说明.md §2.2（与 server/src/fortress/authority.py 逐条同序同值），
 * 设计依据：04_服务端权威契约.md §2.4a（收取内嵌前置结算）、01_要塞系统GDD.md §6（取消分层返还）。
 *
 * 五条硬规则：
 *   1. 全是**纯函数**：入参快照不可变（内部深拷贝后修改，返回新快照），零 `Date.now()`、零 IO、零随机、零 `cc`。
 *   2. 三条写命令**第一步**先对入参快照执行 `advanceQueue(nowMs)`，再做校验——与服务端「按当时状态重新校验」一致。
 *   3. 校验顺序严格按契约里的 `UPGRADE_/CANCEL_/CLAIM_VALIDATION_ORDER` 短路（下面用解构取名，顺序即数组顺序）。
 *      业务失败返回 `CommandFailure`（**不抛**）；只有内容表 / 快照结构性违规才 `throw`（语义是「数据坏了」，不是「玩家操作不合法」）。
 *   4. `claim` 的产出结算**复用** `Simulation/FortressSimulation.ts` 的 `settleProduction`，绝不另写公式。
 *      结算在写等级**之前**执行（按收取前旧等级），把 lastSettledAt 推进到 now——这是 04 §2.4a 的强制切段边界。
 *   5. `advanceQueue` 只改状态：不动资源、不动 lastSettledAt、不动 version；无命中时返回**原引用**。
 *
 * 已知口径（S1 冻结，勿顺手改，锚点标记见 claimUpgrade 内 `S3-2.2.3-CAP-PER-DELTA`）：
 * `computeSettle` 的容量钳制是「单次 delta <= cap[r]」，不是「余额 + delta <= cap」，
 * 故多次 claim 在未消耗资源时可突破 storageCap。这是 golden 单向对齐的既有公式，改它等于设计变更（派工 §2.2.3 明示）。
 */

import {
    BUILD_QUEUE_STATUS,
    TASK_TYPE,
    KEEP_BUILDING_ID,
    LIBRARY_BUILDING_ID,
    UPGRADE_VALIDATION_ORDER,
    CANCEL_VALIDATION_ORDER,
    CLAIM_VALIDATION_ORDER,
    RESEARCH_VALIDATION_ORDER,
    techTierLibraryLevel,
    researchSlotsAt,
} from '../FortressContracts';
import type {
    FortressSnapshot,
    FortressContent,
    FortressErrorCode,
    BuildingDef,
    BuildingLevelDef,
    BuildQueueItemDTO,
    TechNodeDef,
    CommandFailure,
    UpgradeResult,
    CancelResult,
    ClaimResult,
    ResearchResult,
    ProductionClaimResult,
    CollectResult,
} from '../FortressContracts';
import { settleProduction } from '../Simulation/FortressSimulation';

// ─────────────────────────────────────────────────────────────────────────────
// 入参形状（每命令一个具名接口，避免位置参数）
// ─────────────────────────────────────────────────────────────────────────────

export interface UpgradeCommandInput {
    snapshot: FortressSnapshot;
    content: FortressContent;
    buildingId: string;
    nowMs: number;
}

export interface CancelCommandInput {
    snapshot: FortressSnapshot;
    content: FortressContent;
    queueId: number;
    nowMs: number;
}

export interface ClaimCommandInput {
    snapshot: FortressSnapshot;
    content: FortressContent;
    queueId: number;
    nowMs: number;
}

export interface AdvanceQueueInput {
    snapshot: FortressSnapshot;
    nowMs: number;
}

/** 产出领取（04 §2.5）：与快照内嵌结算同一函数，只多一步"入账 + 推进游标"。 */
export interface ProductionClaimInput {
    snapshot: FortressSnapshot;
    content: FortressContent;
    nowMs: number;
}

/** 聚合收取（05 §K.5 / 04 §2.4a）：先收全部 status=2，再结算一次产出。 */
export interface CollectInput {
    snapshot: FortressSnapshot;
    content: FortressContent;
    nowMs: number;
}

/** 科技研发（04 §2.2 `POST /fortress/tech/research`）：与升级共表（task_type=1）、研位独立。 */
export interface ResearchCommandInput {
    snapshot: FortressSnapshot;
    content: FortressContent;
    techId: string;
    nowMs: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// 校验顺序常量（解构取值 = 数组顺序即短路顺序；任何代码返回的 code 都来自契约常量）
// ─────────────────────────────────────────────────────────────────────────────

/** #1 未知 id / 无实例 → #2 满级 → #3 要塞等级门槛 → #4 已在该建筑上施工 → #5 队列满 → #6 资源不足 */
const [
    E_UPGRADE_NOT_UNLOCKED,
    E_UPGRADE_MAX_LEVEL,
    E_UPGRADE_PREREQ,
    E_UPGRADE_ALREADY,
    E_UPGRADE_QUEUE_FULL,
    E_UPGRADE_NO_RESOURCE,
] = UPGRADE_VALIDATION_ORDER;

/** #1 无该队列项 → #2 不可取消 */
const [E_CANCEL_NOT_FOUND, E_CANCEL_NOT_CANCELLABLE] = CANCEL_VALIDATION_ORDER;

/** #1 无该队列项 → #2 无可收取 */
const [E_CLAIM_NOT_FOUND, E_CLAIM_NOTHING] = CLAIM_VALIDATION_ORDER;

/** 研发：#1 节点不存在 → #2 前置未满足 → #3 已研 → #4 研发中/研位满 → #5 资源不足（无 2004，见契约注释） */
const [
    E_TECH_NOT_FOUND,
    E_TECH_PREREQ,
    E_TECH_DONE,
    E_TECH_BUSY,
    E_TECH_NO_RESOURCE,
] = RESEARCH_VALIDATION_ORDER;

// ─────────────────────────────────────────────────────────────────────────────
// 内部工具
// ─────────────────────────────────────────────────────────────────────────────

const MS_PER_HOUR = 3600 * 1000;
const MS_PER_SEC = 1000;
/** 万分比基数：refund[r] = floor(cost[r] * bp / 10000)。 */
const BP_SCALE = 10000;

function fail(code: FortressErrorCode, message: string): CommandFailure {
    return { ok: false, code, message };
}

/** 结构性违规的唯一出口：消息前缀固定，便于对拍/日志 grep 出「这是数据坏了」而不是操作失败。 */
function broken(message: string): never {
    throw new Error(`FORTRESS_CONTENT_INVALID: ${message}`);
}

/**
 * 深拷贝：快照是**纯 JSON DTO**（无 Date / 无函数 / 无非有限数），故用 JSON 往返实现，
 * 语义与 Python 侧 `copy.deepcopy` 对齐——**保留全部键**（含契约之外的扩展键），
 * 不会像手写重建那样在遇到额外字段时静默丢键（那会让 qa 的键集合 diff 与 Python 分叉）。
 * 整数时间戳远小于 2^53，往返无损。返回的快照与入参零共享结构。
 */
function cloneSnapshot(s: FortressSnapshot): FortressSnapshot {
    return JSON.parse(JSON.stringify(s)) as FortressSnapshot;
}

function defOf(content: FortressContent, buildingId: string): BuildingDef | undefined {
    return content.buildings.find((d) => d.id === buildingId);
}

/** 取 levels[index]（0-based），缺定义属内容表违规 → throw。 */
function levelDefAt(def: BuildingDef, index: number, ctx: string): BuildingLevelDef {
    const lv = def.levels[index];
    if (lv === undefined) {
        broken(`${ctx} 缺少 Lv${index + 1} 的 levels 定义（${def.id}）`);
    }
    return lv;
}

/** 目标等级必须有合法 buildDurationSec（缺失或 <=0 是内容表违规，不是玩家错误 → throw）。 */
function durationSecOf(lv: BuildingLevelDef, ctx: string): number {
    const d = lv.buildDurationSec;
    if (d === undefined || !Number.isFinite(d) || d <= 0) {
        broken(`${ctx} 缺少合法 buildDurationSec（Lv${lv.level}）`);
    }
    return d;
}

/** 目标等级消耗；Lv1 允许省略 → 视为空消耗。 */
function costOf(lv: BuildingLevelDef): Record<string, number> {
    return lv.cost ?? {};
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. 队列推进（04 铁律 3 / R-09：只改状态，不写等级、不入资源）
// ─────────────────────────────────────────────────────────────────────────────

/**
 * status=0 且已到点 → status=2（已完工待收取）。
 * 只改状态；不动 resources / lastSettledAt / version（状态推进不是写操作）。
 * 无任何项命中时返回**原引用**（调用方可用 `===` 判定是否需要刷新）。
 */
/**
 * 队列推进（三个写命令的第一步都调它，语义 = 「按当时状态重新校验」）。
 *
 * 两类任务的**完成语义不同**（01 §12 D-14 / 04 §3.3 R-09）：
 *   · 升级：0（进行中）→ 2（完工待收取），等级在 claim 事务里才写入 → 必须手动收取。
 *   · 研发：0（进行中）→ 1（已生效）并立刻写 `tech.done` → 自动生效，**不设收取**。
 * 把研发也置成 2 会造出一个永远收不掉的队列项（面板上"待收取"常亮而 `claim` 判 2019），
 * 这是 2B 最容易写错的一处，所以两条分支写在同一个循环里、彼此可见。
 *
 * `tech.researching` 是 `buildQueue` 里 status=0 研发项的**投影**，任何改动后都重算一次
 * （`syncTechResearching`）——快照里那个字段不承担真相，真相永远是队列。
 */
export function advanceQueue(i: AdvanceQueueInput): FortressSnapshot {
    const { snapshot, nowMs } = i;
    const due = snapshot.buildQueue.some(
        (q) => q.status === BUILD_QUEUE_STATUS.IN_PROGRESS && q.completeAt <= nowMs,
    );
    if (!due) {
        assertTechViewConsistent(snapshot);
        return snapshot;
    }

    const next = cloneSnapshot(snapshot);
    for (const q of next.buildQueue) {
        if (q.status !== BUILD_QUEUE_STATUS.IN_PROGRESS || q.completeAt > nowMs) continue;
        if (q.taskType === TASK_TYPE.RESEARCH) {
            q.status = BUILD_QUEUE_STATUS.CLAIMED_EFFECTIVE;
            const techId = q.techId;
            if (techId === null || techId === undefined) {
                broken(`研发队列项 #${q.queueId} 没有 techId`);
            }
            if (next.tech.done.indexOf(techId) < 0) {
                next.tech.done = [...next.tech.done, techId];
            }
        } else {
            q.status = BUILD_QUEUE_STATUS.COMPLETE_PENDING_CLAIM;
        }
    }
    syncTechResearching(next);
    return next;
}

/**
 * `tech.researching` 重算：`buildQueue` 里 taskType=research 且 status=0 的项，
 * 按 queueId 升序。顺序固定是为了让双端快照逐字节可比（Python 侧同一排序）。
 */
function syncTechResearching(s: FortressSnapshot): void {
    const items: { techId: string; completeAt: number }[] = [];
    for (const q of s.buildQueue) {
        if (q.taskType !== TASK_TYPE.RESEARCH) continue;
        if (q.status !== BUILD_QUEUE_STATUS.IN_PROGRESS) continue;
        items.push({ techId: q.techId as string, completeAt: q.completeAt });
    }
    items.sort((a, b) => a.completeAt - b.completeAt || (a.techId < b.techId ? -1 : 1));
    s.tech.researching = items;
}

/**
 * 快照自洽：`tech.researching`（投影）必须与队列里的研发项一一对应。
 *
 * 为什么值得每次写命令都查：服务端如果只更新队列忘了更新这个字段，客户端会
 * 「面板显示研发中，但队列里没有」——玩家点取消找不到项、倒计时永远停在 0。
 * 这类不一致在真机上是玄学，在数据层是一句话能说清的（fail-fast 抛 FORTRESS_CONTENT_INVALID）。
 */
function assertTechViewConsistent(s: FortressSnapshot): void {
    const fromQueue = new Set<string>();
    for (const q of s.buildQueue) {
        if (q.taskType === TASK_TYPE.RESEARCH && q.status === BUILD_QUEUE_STATUS.IN_PROGRESS) {
            if (q.techId === null || q.techId === undefined) {
                broken(`研发队列项 #${q.queueId} 没有 techId`);
            }
            fromQueue.add(q.techId);
        }
    }
    const declared = s.tech?.researching ?? [];
    if (declared.length !== fromQueue.size) {
        broken(`tech.researching 与队列不一致：声明 ${declared.length} 项，队列 ${fromQueue.size} 项`);
    }
    for (const r of declared) {
        if (!fromQueue.has(r.techId)) {
            broken(`tech.researching 里有 ${r.techId}，但队列里没有它的进行中项`);
        }
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. 取消返还分位（01 §6 D-25：5 分钟内 100%，超时 60%）
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 按**取消时刻现算**（不读队列项里存储的 cancelRefundRate）。
 * elapsedMs <= fullWindowSec*1000（含边界）→ refundFullBp；否则 refundPartialBp。
 */
export function refundBpOf(content: FortressContent, startedAt: number, nowMs: number): number {
    const elapsedMs = nowMs - startedAt;
    const fullWindowMs = content.cancel.fullWindowSec * MS_PER_SEC;
    return elapsedMs <= fullWindowMs ? content.cancel.refundFullBp : content.cancel.refundPartialBp;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. 升级
// ─────────────────────────────────────────────────────────────────────────────

/** 占用槽数的唯一口径：status=0（进行中）与 status=2（待收取）都占槽，收走/取消才释放。 */
function isOccupyingSlot(q: BuildQueueItemDTO): boolean {
    return q.status === BUILD_QUEUE_STATUS.IN_PROGRESS
        || q.status === BUILD_QUEUE_STATUS.COMPLETE_PENDING_CLAIM;
}

/**
 * **建造槽**的占用者：只有升级任务。研发项虽然在同一张 `build_queue` 表里
 * （task_type 区分），但它的 `queueSlot` 是**研位编号**（1..研位数），与建造槽
 * 编号空间独立（04 §3.3 注释）。混算会让「研着 1 项」凭空吃掉一个建造位。
 */
function isOccupyingBuildSlot(q: BuildQueueItemDTO): boolean {
    return q.taskType === TASK_TYPE.UPGRADE && isOccupyingSlot(q);
}

/** **研位**的占用者：只有 status=0 的研发项（研发不到 2，直接 0→1，见 advanceQueue）。 */
function isOccupyingResearchSlot(q: BuildQueueItemDTO): boolean {
    return q.taskType === TASK_TYPE.RESEARCH && q.status === BUILD_QUEUE_STATUS.IN_PROGRESS;
}

function minFreeSlot(s: FortressSnapshot): number {
    const used = new Set<number>();
    for (const q of s.buildQueue) {
        if (isOccupyingBuildSlot(q)) used.add(q.queueSlot);
    }
    for (let slot = 1; slot <= s.queueSlots.total; slot++) {
        if (!used.has(slot)) return slot;
    }
    // 校验第 4 条已拦「占用数 >= total」，走到这里说明槽位数据自相矛盾（如两个项同槽）
    broken(`队列无空闲槽（total=${s.queueSlots.total}，占用=${used.size}）`);
}

/** queueId 单调不复用：取**全部**历史项（含已收取 / 已取消）的最大值 + 1。 */
function nextQueueId(s: FortressSnapshot): number {
    let max = 0;
    for (const q of s.buildQueue) {
        if (q.queueId > max) max = q.queueId;
    }
    return max + 1;
}

export function upgradeBuilding(i: UpgradeCommandInput): UpgradeResult {
    const { content, buildingId, nowMs } = i;
    // 第一步：推进队列（与服务端「按当时状态重新校验」一致）
    const base = advanceQueue({ snapshot: i.snapshot, nowMs });

    const def = defOf(content, buildingId);
    const inst = base.buildings.find((b) => b.buildingId === buildingId);

    // #1 模型 1：有实例即已解锁。未知 id 或无实例一律「未解锁」，先于任何资源判断。
    if (def === undefined || inst === undefined) {
        return fail(E_UPGRADE_NOT_UNLOCKED, `建筑未解锁或快照无实例：${buildingId}`);
    }
    // #2 满级
    if (inst.level >= def.maxLevel) {
        return fail(E_UPGRADE_MAX_LEVEL, `建筑已满级：${buildingId} Lv${inst.level}/${def.maxLevel}`);
    }
    // #3 要塞等级门槛（01 §1「通用前置条款」）：目标等级不得高于要塞等级。
    //    这条是 16 栋全量接入的必要条件——没有它，玩家在要塞 1 级就能把伐木场点到 Lv30
    //    （421.92 木材/小时，是 Lv1 的 7 倍），整套经济曲线首日即失效。
    //    HL01 免责：黑鸦大厅的等级**就是**要塞等级（04 §2.4a），拿它自己当自己的门槛会自锁。
    //    注意判据用**目标等级**（inst.level + 1）而不是当前等级：Lv9→Lv10 需要要塞 10。
    const targetLevel = inst.level + 1;
    if (buildingId !== KEEP_BUILDING_ID && targetLevel > base.fortress.level) {
        return fail(
            E_UPGRADE_PREREQ,
            `要塞等级不足：${buildingId} 升 Lv${targetLevel} 需要塞等级 ${targetLevel}，当前 ${base.fortress.level}`,
        );
    }
    // #4 该建筑已有**未完成任务**：status=0（进行中）或 status=2（完工待收取）都拦。
    //    待收取意味着等级尚未生效（R-09），此时再开一单会生成两个相同 targetLevel 的队列项，
    //    收取后等级可能双写（R-06）。2026-11-08 裁定：统一按「已有未完成任务」判 2007，顺序不变。
    const unfinished = base.buildQueue.some(
        (q) => q.buildingId === buildingId && isOccupyingSlot(q),
    );
    if (unfinished) {
        return fail(E_UPGRADE_ALREADY, `该建筑已有未完成任务（进行中或待收取）：${buildingId}`);
    }
    // #5 建造队列满（待收取仍占槽）。**只数升级项**：研发占的是研位，不是建造槽。
    const occupied = base.buildQueue.filter(isOccupyingBuildSlot).length;
    if (occupied >= base.queueSlots.total) {
        return fail(E_UPGRADE_QUEUE_FULL, `建造队列已满：${occupied}/${base.queueSlots.total}`);
    }
    // 目标等级：0-based，目标 Lv(level+1) 落在 levels[level]
    const targetLevelDef = levelDefAt(def, inst.level, `升级 ${buildingId}`);
    const durationSec = durationSecOf(targetLevelDef, `升级 ${buildingId}`);
    const cost = costOf(targetLevelDef);
    // #6 资源不足（缺键视为 0）
    for (const r of Object.keys(cost)) {
        if ((base.resources[r] ?? 0) < cost[r]) {
            return fail(
                E_UPGRADE_NO_RESOURCE,
                `资源不足：${r} 需 ${cost[r]} 实有 ${base.resources[r] ?? 0}`,
            );
        }
    }

    // ── 成功：整体替换快照 ────────────────────────────────────────────────
    const next = cloneSnapshot(base);

    for (const r of Object.keys(cost)) {
        next.resources[r] = (next.resources[r] ?? 0) - cost[r]; // 第 5 条已拦，不会减成负数
    }

    const item: BuildQueueItemDTO = {
        queueId: nextQueueId(next),
        taskType: TASK_TYPE.UPGRADE,
        queueSlot: minFreeSlot(next),
        buildingId,
        targetLevel: inst.level + 1,
        startedAt: nowMs,
        completeAt: nowMs + durationSec * MS_PER_SEC,
        status: BUILD_QUEUE_STATUS.IN_PROGRESS,
        cancelRefundRate: 1.0, // 初值只能 1.0；取消时以 refundBp 现算为准
    };
    next.buildQueue.push(item);
    next.fortress.version += 1;
    // lastSettledAt 不动：结算只发生在 claim（04 §2.4a）

    return { ok: true, snapshot: next, queueItem: { ...item } };
}

// ─────────────────────────────────────────────────────────────────────────────
// 3.5 科技研发（01 §4 / 04 §2.2）
// ─────────────────────────────────────────────────────────────────────────────

function techNodeOf(content: FortressContent, techId: string): TechNodeDef | undefined {
    for (const n of content.tech.nodes) {
        if (n.id === techId) return n;
    }
    return undefined;
}

/** 图书馆等级（缺实例 = 0）。科技层级与研位都从它派生，所以只读这一处。 */
function libraryLevelOf(s: FortressSnapshot): number {
    const lib = s.buildings.find((b) => b.buildingId === LIBRARY_BUILDING_ID);
    return lib === undefined ? 0 : lib.level;
}

/** 研位编号：1..slots 里最小的空闲位（与建造槽编号空间独立）。 */
function minFreeResearchSlot(s: FortressSnapshot, slots: number): number {
    const used = new Set<number>();
    for (const q of s.buildQueue) {
        if (isOccupyingResearchSlot(q)) used.add(q.queueSlot);
    }
    for (let slot = 1; slot <= slots; slot++) {
        if (!used.has(slot)) return slot;
    }
    broken(`研位无空位（slots=${slots}，占用=${used.size}）——校验 #4 本应先拦`);
}

/**
 * 研发（`POST /fortress/tech/research`）。
 *
 * 与升级共表（`task_type=1`）、但**研位独立**：
 *   · 建造槽：`queueSlots.total`（2~4，由玩家权益解析），只数升级项；
 *   · 研位：`researchSlotsByLibraryLevel`（1~2，由图书馆等级裁决），只数研发项。
 * 两池不互相挤占，所以这里**没有** `2004` 分支——研位满是 `2013`（04 §2.2）。
 *
 * 完工不需要收取（D-14）：`advanceQueue` 到点即写 `tech.done`，本函数只负责"开工"。
 */
export function researchTech(i: ResearchCommandInput): ResearchResult {
    const { content, techId, nowMs } = i;
    const base = advanceQueue({ snapshot: i.snapshot, nowMs });

    const node = techNodeOf(content, techId);
    // #1 内容表里没有这个节点（客户端点了不存在的科技 = 版本不一致的典型症状）
    if (node === undefined) {
        return fail(E_TECH_NOT_FOUND, `科技节点不存在：${techId}`);
    }

    const done = base.tech.done;
    const libraryLevel = libraryLevelOf(base);

    // #2 前置未满足（三类，message 必须点名是哪一类，否则玩家会去刷资源）
    const missingTech = node.requires.filter((r) => done.indexOf(r) < 0);
    if (missingTech.length > 0) {
        return fail(E_TECH_PREREQ, `前置科技未研发：${missingTech.join('、')}`);
    }
    const needLibraryLevel = techTierLibraryLevel(content, node.tier);
    if (libraryLevel < needLibraryLevel) {
        return fail(
            E_TECH_PREREQ,
            `T${node.tier} 需图书馆 Lv${needLibraryLevel}，当前 Lv${libraryLevel}`,
        );
    }
    const rb = node.requiresBuilding;
    if (rb !== undefined) {
        const have = base.buildings.find((b) => b.buildingId === rb.buildingId);
        const lv = have === undefined ? 0 : have.level;
        if (lv < rb.level) {
            return fail(
                E_TECH_PREREQ,
                `需 ${rb.buildingId} Lv${rb.level}，当前 Lv${lv}（该科技的建筑资格）`,
            );
        }
    }

    // #3 已研（永久生效、赛季不清空，01 §4.1）
    if (done.indexOf(techId) >= 0) {
        return fail(E_TECH_DONE, `科技已研发：${techId}`);
    }

    // #4 该项已在研发中 或 研位已满（同一码，玩家处置相同：等一项研完）
    if (base.tech.researching.some((r) => r.techId === techId)) {
        return fail(E_TECH_BUSY, `该科技正在研发中：${techId}`);
    }
    const slots = researchSlotsAt(content, libraryLevel);
    const busy = base.buildQueue.filter(isOccupyingResearchSlot).length;
    if (busy >= slots) {
        return fail(E_TECH_BUSY, `研位已满：${busy}/${slots}（图书馆 Lv${libraryLevel}）`);
    }

    // #5 资源不足（缺键视为 0；判据与升级同口径）
    for (const r of Object.keys(node.cost)) {
        if ((base.resources[r] ?? 0) < node.cost[r]) {
            return fail(
                E_TECH_NO_RESOURCE,
                `资源不足：${r} 需 ${node.cost[r]} 实有 ${base.resources[r] ?? 0}`,
            );
        }
    }

    const next = cloneSnapshot(base);
    for (const r of Object.keys(node.cost)) {
        next.resources[r] = (next.resources[r] ?? 0) - node.cost[r];
    }
    const item: BuildQueueItemDTO = {
        queueId: nextQueueId(next),
        taskType: TASK_TYPE.RESEARCH,
        queueSlot: minFreeResearchSlot(next, slots),
        // 研发不针对建筑：buildingId 必须是 null（模型 1 里 null 只能出现在研发项上）
        buildingId: null,
        techId,
        // 研发没有"目标等级"。0 = 不适用，不是 Lv0；下游一律按 taskType 分流，不读它。
        targetLevel: 0,
        startedAt: nowMs,
        completeAt: nowMs + node.researchDurationSec * MS_PER_SEC,
        status: BUILD_QUEUE_STATUS.IN_PROGRESS,
        cancelRefundRate: 1.0,
    };
    next.buildQueue.push(item);
    syncTechResearching(next);
    next.fortress.version += 1;

    return { ok: true, snapshot: next, queueItem: { ...item }, completeAt: item.completeAt };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. 取消（分层返还）
// ─────────────────────────────────────────────────────────────────────────────

export function cancelUpgrade(i: CancelCommandInput): CancelResult {
    const { content, queueId, nowMs } = i;
    const base = advanceQueue({ snapshot: i.snapshot, nowMs });

    const item = base.buildQueue.find((q) => q.queueId === queueId);
    // #1 找不到队列项
    if (item === undefined) {
        return fail(E_CANCEL_NOT_FOUND, `队列项不存在：${queueId}`);
    }
    // #2 只允许 status=0 且未到点；已到点（FINISHING）只能收取，取消置灰
    if (item.status !== BUILD_QUEUE_STATUS.IN_PROGRESS || nowMs >= item.completeAt) {
        return fail(
            E_CANCEL_NOT_CANCELLABLE,
            `队列项不可取消：queueId=${queueId} status=${item.status}`,
        );
    }

    // 返还基数**按任务类型取**：
    //   · 升级（task_type=0）：目标等级的建筑消耗；
    //   · 研发（task_type=1）：科技节点的消耗（灵魂结晶/金币/建材）。
    // 取消语义两者相同（01 §6：5 分钟内 100%、超时 60%），只是"被扣的钱记在哪"不同。
    // 若按 buildingId 取基数，研发项（buildingId=null）会直接抛"找不到建筑定义"——
    // 这不是玩家错误，是 2B 忘了分流。
    let cost: Record<string, number>;
    if (item.taskType === TASK_TYPE.RESEARCH) {
        const techId = item.techId;
        if (techId === null || techId === undefined) {
            broken(`研发队列项缺少 techId：queueId=${queueId}`);
        }
        const node = techNodeOf(content, techId);
        if (node === undefined) {
            broken(`取消时找不到科技节点：queueId=${queueId} techId=${techId}`);
        }
        cost = node.cost;
    } else {
        const def = item.buildingId === null ? undefined : defOf(content, item.buildingId);
        if (def === undefined) {
            broken(`取消时找不到建筑定义：queueId=${queueId} buildingId=${String(item.buildingId)}`);
        }
        cost = costOf(levelDefAt(def, item.targetLevel - 1, `取消 ${String(item.buildingId)}`));
    }

    const refundBp = refundBpOf(content, item.startedAt, nowMs);
    const refund: Record<string, number> = {};
    for (const r of Object.keys(cost)) {
        refund[r] = Math.floor(cost[r] * refundBp / BP_SCALE);
    }

    const next = cloneSnapshot(base);
    // 返还资源入账不受 storageCap 约束（01 §6 明示）
    for (const r of Object.keys(refund)) {
        next.resources[r] = (next.resources[r] ?? 0) + refund[r];
    }
    const target = next.buildQueue.find((q) => q.queueId === queueId);
    // base 是 next 的拷贝源，queueId 必然命中；命不中说明上述查找与拷贝不同步
    if (target === undefined) broken(`取消写回时队列项丢失：${queueId}`);
    target.status = BUILD_QUEUE_STATUS.CANCELLED;
    // 取消研发 = 研位立刻释放；投影必须同步，否则面板会显示"还在研发中"
    syncTechResearching(next);
    next.fortress.version += 1;

    return { ok: true, snapshot: next, queueId, refundBp, refund };
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. 收取（内嵌前置结算，04 §2.4a）
// ─────────────────────────────────────────────────────────────────────────────

export function claimUpgrade(i: ClaimCommandInput): ClaimResult {
    const { content, queueId, nowMs } = i;
    const base = advanceQueue({ snapshot: i.snapshot, nowMs });

    const item = base.buildQueue.find((q) => q.queueId === queueId);
    // #1 找不到队列项
    if (item === undefined) {
        return fail(E_CLAIM_NOT_FOUND, `队列项不存在：${queueId}`);
    }
    // #2 必须是「已完工待收取」，或「进行中但已到点」（advanceQueue 后通常已是前者）
    const claimable = item.status === BUILD_QUEUE_STATUS.COMPLETE_PENDING_CLAIM
        || (item.status === BUILD_QUEUE_STATUS.IN_PROGRESS && nowMs >= item.completeAt);
    if (!claimable) {
        return fail(E_CLAIM_NOTHING, `无可收取内容：queueId=${queueId} status=${item.status}`);
    }

    const buildingId = item.buildingId;
    if (buildingId === null) {
        broken(`收取项缺少建筑 id（queueId=${queueId}，taskType=${item.taskType}）`);
    }
    const inst = base.buildings.find((b) => b.buildingId === buildingId);
    if (inst === undefined) {
        broken(`收取时快照无建筑实例：${buildingId}`);
    }

    // ① 先按**收取前旧等级**结算产出（settleProduction 内部就是读 instance 当前等级，禁止另写公式）
    // S3-2.2.3-CAP-PER-DELTA: settle 是「单次 delta <= cap[r]」，不是「余额 + delta <= cap」；多次 claim 会突破 storageCap，属 S1 冻结口径，改它=设计变更（S3 派工 §2.2.3）
    // ↑ 该容量钳制是 golden 单向对齐的既有公式，本期不改（S2 教训：把设计口径当 bug 修会让 golden 全红且无人能判定谁对）。
    const settle = settleProduction(base, content, nowMs, base.capOfflineH * MS_PER_HOUR);

    const next = cloneSnapshot(base);
    // ② 入账 + 把结算游标推进到 now（等级生效时刻 = 强制的产出切段边界）
    for (const r of Object.keys(settle.delta)) {
        next.resources[r] = (next.resources[r] ?? 0) + settle.delta[r];
    }
    next.fortress.lastSettledAt = nowMs;
    // ③ 等级此刻才生效
    const nextInst = next.buildings.find((b) => b.buildingId === buildingId);
    if (nextInst === undefined) broken(`收取写回时建筑实例丢失：${buildingId}`);
    const fromLevel = nextInst.level;
    nextInst.level = item.targetLevel;
    // ③b 要塞等级载体（01 §1.1 表 1-1 / §5 约束条款）：**黑鸦大厅的等级就是要塞等级**。
    //     只在收取事务内写回（04 §2.4a：等级在此刻才生效），随后在同一事务里执行
    //     「解锁即落成」补建（04 §2.3）：把本次新达标（unlockRequires.fortressLevel ≤ 新等级）
    //     且快照里还没有实例的建筑，按内容表顺序插入 level = 1 的实例。
    //     不变量：**不存在 level = 0 的已解锁建筑**（04 §2.3 / DDL CHECK(level>=1)）。
    //     本期只有 HL01 触发（HL02「要塞等级上限推进」在 M1 内容里无对应字段，见回传冲突项）。
    if (buildingId === KEEP_BUILDING_ID) {
        next.fortress.level = nextInst.level;
        // 解锁补建是**事务内**的连带结果，不是独立命令：调用方只能从 buildings[] 的增量看出来
        // （04 §2.3「服务端内部事务，无客户端接口」）。故这里不返回新增列表，也不写日志——
        // 本文件是纯函数（零 IO），日志归 Module 层；对拍按终态快照的 buildings[] 逐项判。
        const have = new Set(next.buildings.map((b) => b.buildingId));
        for (const def of content.buildings) {
            const need = def.unlockRequires.fortressLevel ?? 0;
            if (need > next.fortress.level) continue;
            if (have.has(def.id)) continue;
            next.buildings.push({ buildingId: def.id, level: 1 });
            have.add(def.id);
        }
    }
    // ④ 队列项置为已收取生效
    const nextItem = next.buildQueue.find((q) => q.queueId === queueId);
    if (nextItem === undefined) broken(`收取写回时队列项丢失：${queueId}`);
    nextItem.status = BUILD_QUEUE_STATUS.CLAIMED_EFFECTIVE;
    next.fortress.version += 1;

    return {
        ok: true,
        snapshot: next,
        queueId,
        buildingId,
        fromLevel,
        toLevel: item.targetLevel,
        settleDelta: settle.delta,
        settleCapped: settle.capped,
    };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. 产出领取（04 §2.5：与快照内嵌结算同一函数，不引入第二套公式）
// ─────────────────────────────────────────────────────────────────────────────

/** 把 amounts 逐键累加进 acc（同键相加，不改入参）。 */
function accumulate(acc: Record<string, number>, amounts: Record<string, number>): void {
    for (const r of Object.keys(amounts)) {
        acc[r] = (acc[r] ?? 0) + amounts[r];
    }
}

/**
 * 领取产出 = 结算 + 入账 + 推进游标。
 * - 结算公式只此一处：`settleProduction`（→ computeSettle，golden 单向对齐）。
 * - 容量钳制沿用 S1 冻结口径「单次 delta <= cap[r]」（见 claimUpgrade 的锚点注释），
 *   这里**不额外**做「余额 + delta <= cap」的二次钳制（那会把既有公式改成设计变更）。
 * - 零增量也推进游标：否则离线封顶会被反复重算，玩家每次点领取都白算一遍同一段时间。
 * - version 必 +1：游标前移是写操作（双端同口径，对拍判 steps + 终态）。
 */
export function claimProduction(i: ProductionClaimInput): ProductionClaimResult {
    const { content, nowMs } = i;
    const base = advanceQueue({ snapshot: i.snapshot, nowMs });
    const settle = settleProduction(base, content, nowMs, base.capOfflineH * MS_PER_HOUR);

    const next = cloneSnapshot(base);
    for (const r of Object.keys(settle.delta)) {
        next.resources[r] = (next.resources[r] ?? 0) + settle.delta[r];
    }
    next.fortress.lastSettledAt = nowMs;
    next.fortress.version += 1;

    return {
        ok: true,
        snapshot: next,
        settleDelta: settle.delta,
        settleCapped: settle.capped,
    };
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. 聚合收取（05 §K.5 / 04 §2.4a：顺序无关）
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 一键全收 = 逐条收取 status=2 的升级任务（按 queueId 升序）+ 一次产出结算。
 *
 * 为什么顺序无关（04 §2.4a 的强制切段边界）：`claimUpgrade` 在写等级**之前**先按旧等级
 * 结算并推进 lastSettledAt，所以「先升级再领产出」与「先领产出再升级」得到同一个终态。
 * 这里选"先收升级、最后结算一次产出"的顺序，只是因为它在**无待收取项**时也天然覆盖产出
 * （若反过来，收完升级后还要再结算一次，等价但多一步）。
 *
 * 单条失败**不中断**（理论上不可达：advanceQueue 之后 status=2 必满足收取前置）——
 * 真出现就跳过该条并继续，避免一条脏数据吞掉整轮收益；跳过项由调用方从"未收走"看出来。
 */
export function collectAll(i: CollectInput): CollectResult {
    const { content, nowMs } = i;
    const base = advanceQueue({ snapshot: i.snapshot, nowMs });
    const ids = base.buildQueue
        .filter((q) => q.status === BUILD_QUEUE_STATUS.COMPLETE_PENDING_CLAIM)
        .map((q) => q.queueId)
        .sort((a, b) => a - b);

    let snap = base;
    const claimed: Array<{ queueId: number; buildingId: string; fromLevel: number; toLevel: number }> = [];
    const settleDelta: Record<string, number> = {};
    const settleCapped: Record<string, number> = {};
    for (const id of ids) {
        const r = claimUpgrade({ snapshot: snap, content, queueId: id, nowMs });
        if (!r.ok) continue;
        snap = r.snapshot;
        claimed.push({
            queueId: id,
            buildingId: r.buildingId,
            fromLevel: r.fromLevel,
            toLevel: r.toLevel,
        });
        accumulate(settleDelta, r.settleDelta);
        accumulate(settleCapped, r.settleCapped);
    }
    const prod = claimProduction({ snapshot: snap, content, nowMs });
    if (prod.ok) {
        snap = prod.snapshot;
        accumulate(settleDelta, prod.settleDelta);
        accumulate(settleCapped, prod.settleCapped);
    }
    return { ok: true, snapshot: snap, claimed, settleDelta, settleCapped };
}
