/**
 * S1 · 要塞快照解析与队列语义助手（State 层）
 *
 * 纯函数：零 `cc` 依赖、零 `Date.now()`、零网络、零随机。
 * 输入一律 `unknown`，结构或数值非法时返回 `null`，不向 View 抛异常。
 * 机器键（状态码 / 任务类型）一律从 FortressContracts import，不复制字面量。
 */

import {
    BUILD_QUEUE_STATUS,
    TASK_TYPE,
} from '../FortressContracts';
import type {
    FortressSnapshot,
    BuildingInstanceDTO,
    BuildQueueItemDTO,
    AcceleratePreviewDTO,
    BuildQueueStatus,
    TaskType,
} from '../FortressContracts';

// ── 通用类型守卫 ────────────────────────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isSafeInt(v: unknown): v is number {
    return typeof v === 'number' && Number.isSafeInteger(v);
}

function isStringOrNull(v: unknown): v is string | null {
    return typeof v === 'string' || v === null;
}

/** 资源数量 / 仓储上限：键任意，值必须是 safe integer。 */
function isSafeNumberRecord(v: unknown): v is Record<string, number> {
    if (!isRecord(v)) return false;
    for (const k of Object.keys(v)) {
        if (!isSafeInt(v[k])) return false;
    }
    return true;
}

function isStringArray(v: unknown): v is string[] {
    return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

function isQueueStatus(v: unknown): v is BuildQueueStatus {
    return v === BUILD_QUEUE_STATUS.IN_PROGRESS
        || v === BUILD_QUEUE_STATUS.CLAIMED_EFFECTIVE
        || v === BUILD_QUEUE_STATUS.COMPLETE_PENDING_CLAIM
        || v === BUILD_QUEUE_STATUS.CANCELLED;
}

function isTaskType(v: unknown): v is TaskType {
    return v === TASK_TYPE.UPGRADE || v === TASK_TYPE.RESEARCH;
}

/** cancelRefundRate 是速率（1.0 | 0.6），不是整数，单独守卫。 */
function isCancelRefundRate(v: unknown): v is 1.0 | 0.6 {
    return v === 1.0 || v === 0.6;
}

// ── 队列项解析 ──────────────────────────────────────────────────────────────

/** acceleratePreview 是 M3+ 预置字段，M0 仅做浅结构校验，避免误拒整份快照。 */
function parseAcceleratePreview(raw: unknown): AcceleratePreviewDTO | null {
    if (!isRecord(raw)) return null;
    if (!isSafeInt(raw.freeLeft)) return null;
    if (!Array.isArray(raw.options)) return null;
    return raw as unknown as AcceleratePreviewDTO;
}

function parseQueueItem(raw: unknown): BuildQueueItemDTO | null {
    if (!isRecord(raw)) return null;
    const {
        queueId, taskType, queueSlot, buildingId,
        targetLevel, startedAt, completeAt, status, cancelRefundRate,
    } = raw;
    if (!isSafeInt(queueId)) return null;
    if (!isTaskType(taskType)) return null;
    if (!isSafeInt(queueSlot)) return null;
    if (!isStringOrNull(buildingId)) return null;
    if (!isSafeInt(targetLevel)) return null;
    if (!isSafeInt(startedAt)) return null;
    if (!isSafeInt(completeAt)) return null;
    if (!isQueueStatus(status)) return null;
    if (!isCancelRefundRate(cancelRefundRate)) return null;

    const item: BuildQueueItemDTO = {
        queueId, taskType, queueSlot, buildingId,
        targetLevel, startedAt, completeAt, status, cancelRefundRate,
    };
    if (raw.techId !== undefined) {
        const t = raw.techId;
        if (!isStringOrNull(t)) return null;
        item.techId = t;
    }
    // 任务类型决定「这一项指向谁」（04 §3.3）：升级必须有建筑、研发必须有科技。
    // 不校验的话，一个 techId 缺省的研发项会安静地留在队列里占着研位，而面板上
    // 找不到对应科技（表现为"研位 1/2 但看不到在研什么"），只能靠日志猜。
    if (taskType === TASK_TYPE.RESEARCH && typeof item.techId !== 'string') return null;
    if (taskType === TASK_TYPE.UPGRADE && typeof buildingId !== 'string') return null;
    if (raw.acceleratePreview !== undefined) {
        const ap = parseAcceleratePreview(raw.acceleratePreview);
        if (ap === null) return null;
        item.acceleratePreview = ap;
    }
    return item;
}

// ── 快照解析 ────────────────────────────────────────────────────────────────

/**
 * `tech` 块：**缺省 = 没有任何科技**（M2-2A 旧存档兼容）。
 *
 * 缺失与写坏必须分开处理，这是本节唯一的判断：
 *   · `undefined` / `null` → 补默认值 `{done: [], researching: []}`（旧存档本来就没有这块）；
 *   · 存在但不是对象、或 `done`/`researching` 形状不对 → 返回 null（这是真坏了，
 *     宁可让上层报"快照不可用"，也不要静默把玩家已研科技清空）。
 */
function parseTechBlock(raw: unknown): FortressSnapshot['tech'] | null {
    if (raw === undefined || raw === null) return { done: [], researching: [] };
    if (!isRecord(raw)) return null;
    const techDone = raw.done;
    const techResearching = raw.researching;
    if (!isStringArray(techDone) || !Array.isArray(techResearching)) return null;
    const researching: { techId: string; completeAt: number }[] = [];
    for (const r of techResearching) {
        if (!isRecord(r) || typeof r.techId !== 'string' || !isSafeInt(r.completeAt)) return null;
        researching.push({ techId: r.techId, completeAt: r.completeAt });
    }
    return { done: techDone, researching };
}

/**
 * `stamina` 块：**缺省 = 0 点、锚点退回 `fortress.lastSettledAt`**（S3.5 旧快照口径，
 * 见 FortressContracts.FortressSnapshot.stamina 的注释原文）。
 *
 * 为什么是 0 而不是「满体力」：满体力是一种**发放**，旧存档里没有这个字段就意味着
 * 服务端从没发过；补满等于凭空多给 150 点（M4 远征货币化后就是真金白银）。
 * 补 0 才是「如实反映存档里没有的东西」，而锚点退回 lastSettledAt 保证回复不倒推、
 * 不出现"离线一个月回来瞬间满体力"的补偿漏洞。
 */
function parseStaminaBlock(raw: unknown, lastSettledAt: number): FortressSnapshot['stamina'] | null {
    if (raw === undefined || raw === null) {
        return { current: 0, lastRegenAt: lastSettledAt, cards: {} };
    }
    if (!isRecord(raw)) return null;
    const current = raw.current;
    const lastRegenAt = raw.lastRegenAt;
    if (!isSafeInt(current) || !isSafeInt(lastRegenAt)) return null;
    const out: NonNullable<FortressSnapshot['stamina']> = { current, lastRegenAt };
    if (raw.cards !== undefined) {
        const cards = raw.cards;
        if (!isRecord(cards)) return null;
        const clean: Record<string, boolean> = {};
        for (const k of Object.keys(cards)) {
            if (typeof cards[k] !== 'boolean') return null;
            clean[k] = cards[k] as boolean;
        }
        out.cards = clean;
    }
    return out;
}

/** 解析并校验服务端下发的快照；任何字段缺失、类型不符或数值非 safe integer 均返回 null。 */
export function parseFortressSnapshot(raw: unknown): FortressSnapshot | null {
    if (!isRecord(raw)) return null;

    const fortress = raw.fortress;
    if (!isRecord(fortress)) return null;
    const fLevel = fortress.level;
    const fVersion = fortress.version;
    const fLastSettledAt = fortress.lastSettledAt;
    if (!isSafeInt(fLevel) || !isSafeInt(fVersion) || !isSafeInt(fLastSettledAt)) return null;

    // 局部变量承接守卫收窄：索引签名属性的收窄不会跨属性访问保留
    const storageCap = raw.storageCap;
    if (!isSafeNumberRecord(storageCap)) return null;
    const resources = raw.resources;
    if (!isSafeNumberRecord(resources)) return null;
    const capOfflineH = raw.capOfflineH;
    if (!isSafeInt(capOfflineH)) return null;

    const qs = raw.queueSlots;
    if (!isRecord(qs)) return null;
    const qBase = qs.base;
    const qPaidExt = qs.paidExt;
    const qMonthlyCard = qs.monthlyCard;
    const qTotal = qs.total;
    if (!isSafeInt(qBase) || !isSafeInt(qPaidExt)
        || !isSafeInt(qMonthlyCard) || !isSafeInt(qTotal)) return null;

    const rawBuildings = raw.buildings;
    if (!Array.isArray(rawBuildings)) return null;
    const buildings: BuildingInstanceDTO[] = [];
    for (const b of rawBuildings) {
        if (!isRecord(b) || typeof b.buildingId !== 'string' || !isSafeInt(b.level)) return null;
        buildings.push({ buildingId: b.buildingId, level: b.level });
    }

    const rawQueue = raw.buildQueue;
    if (!Array.isArray(rawQueue)) return null;
    const buildQueue: BuildQueueItemDTO[] = [];
    for (const q of rawQueue) {
        const item = parseQueueItem(q);
        if (item === null) return null;
        buildQueue.push(item);
    }

    // ── M2-2A：旧存档兼容（缺字段走默认值，不返回 null）──────────────────────
    // 判据（M2 计划 §3 2A 第三条）：「旧存档（不含 bonus/stamina/tech 字段）仍能 restore」。
    // 为什么**不能**把这三个字段判成非空：它们是 M2/M2C 才出现的字段，M1 之前的存档里
    // 一个都没有。若在此返回 null，玩家一升级客户端就变成「存档损坏」，而真实原因是
    // 「服务端还没下发新字段」——这是最坏的一类失败：数据没坏，读数据的人先崩了。
    // 所以口径是：**能推出默认值的字段一律补默认值；推不出默认值的字段（等级/资源/队列项）
    // 才继续严格拒绝**（否则就是在猜玩家的资产）。
    //
    // `bonus` 不在快照层：它是内容表 `buildings[].levels[].bonus`（M2C 加成注入）的可选块，
    // 由 `parseFortressContent` 负责（缺省=无修改器，见 FortressContracts.BuildingLevelDef）。
    // 旧存档里若有陌生键（含早期实验性的 `bonus`），本函数一律忽略而不是拒收——
    // 「未知键忽略、已知键缺失补默认」是同一套向后兼容策略的两半，不能只做一半。

    const tech = parseTechBlock(raw.tech);
    const stamina = parseStaminaBlock(raw.stamina, fLastSettledAt);
    if (tech === null || stamina === null) return null;

    return {
        fortress: {
            level: fLevel,
            version: fVersion,
            lastSettledAt: fLastSettledAt,
        },
        storageCap,
        capOfflineH,
        queueSlots: {
            base: qBase,
            paidExt: qPaidExt,
            monthlyCard: qMonthlyCard,
            total: qTotal,
        },
        resources,
        stamina,
        buildings,
        buildQueue,
        tech,
    };
}

// ── 队列语义助手（BUILD_QUEUE_STATUS 的唯一消费口径） ────────────────────────

/** 是否进行中（status=0）。 */
export function isQueueInProgress(item: BuildQueueItemDTO): boolean {
    return item.status === BUILD_QUEUE_STATUS.IN_PROGRESS;
}

/** 是否已完工待收取（status=2；数值上发生在 CLAIMED_EFFECTIVE=1 之前，勿按数值排序理解）。 */
export function isQueueClaimable(item: BuildQueueItemDTO): boolean {
    return item.status === BUILD_QUEUE_STATUS.COMPLETE_PENDING_CLAIM;
}
