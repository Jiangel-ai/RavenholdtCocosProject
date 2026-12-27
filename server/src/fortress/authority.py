# -*- coding: utf-8 -*-
"""要塞权威状态机（Python 版，S3-C）——与 TS `State/FortressAuthority.ts` 逐条同序同值。

口径唯一来源：`fortress-dev/S3_派工与契约说明.md` §2.2（校验顺序表 / 占用槽 /
queueId / refundBp / claim 前置结算 / advanceQueue）与
`design/fortress/04_服务端权威契约.md` §2.4a / §3.3 / §4.1。
qa 的对拍判据：**同一份命令行脚本 → 终态快照逐字段 diff=0、steps[].ok/code 逐条相等**
（`tests/run-fortress-authority.ts`）。因此本文件里任何"顺手优化"都会立刻变成红。

纯函数约定（与 TS 版一致，逐条被 qa 性质断言覆盖）：
- 入参快照**不可变**：所有命令先 `copy.deepcopy` 再造新快照，绝不就地改字段。
- 零 `time.time()`、零 IO、零随机；时间一律由 `now_ms` 参数传入（CLI 层才读文件）。
- 取整一律 `math.floor`。**禁止 Python 内建取整**（它是银行家舍入：0.5 进偶数、2.5 进偶数，
  与 JS `Math.floor` / `Math.round` 会在边界值上分叉）；S2 的 `round5` 已踩过这个坑
  （见 `default_snapshot.py` 的 round5 注释）。
- 校验失败**不抛异常**，返回 `{ok: False, code, message}`；只有"内容表/快照结构性违规"
  （buildDurationSec 缺失或 <= 0、claim 时建筑实例不存在）才 `raise`——那语义是
  "数据或代码坏了"，不是"玩家操作不合法"（S3 §2.3 同款边界）。

产出结算**复用** `server/generate_golden.py` 的 `compute_settle`（golden 生成器本身），
不在此处另写第二套公式：golden 与权威实现用同一份代码是"单向对齐"最强的形态
（04 §5：服务端是唯一权威，golden 由服务端跑出，客户端逐字段匹配 golden）。
本文件只负责把 `snapshot + content` 组装成 `SettleInput`（对应 TS `settleProduction`）。
"""
import argparse
import copy
import json
import math
import sys
from pathlib import Path

# ── 唯一公式实现（复用 golden 生成器的 compute_settle，见模块头注）─────────────
# server/generate_golden.py 与 server/src/ 同级下的 server/ 根：parents[2] = server/
_SERVER_ROOT = Path(__file__).resolve().parents[2]
if str(_SERVER_ROOT) not in sys.path:
    sys.path.insert(0, str(_SERVER_ROOT))
from generate_golden import compute_settle  # noqa: E402  (路径引导必须先于导入)

# 内容表加载走 content_validator（同目录）：`load_and_validate` 除校验外还负责
# **展开产出率**（production × K(Lv) → levels[].produces）。若这里直接 json.loads，
# 生产建筑的 produces 全是空的 → 结算恒为 0，而"对拍"仍会绿（两边都空）。M2-2A 的坑。
from content_validator import load_and_validate  # noqa: E402

# ── 机器键（唯一来源 FortressContracts.ts，此处按值镜像，禁止自定义错误码）──────
BUILD_QUEUE_STATUS = {
    "IN_PROGRESS": 0,            # 进行中
    "CLAIMED_EFFECTIVE": 1,      # 已收取生效
    "COMPLETE_PENDING_CLAIM": 2,  # 已完工待收取（仍占槽）
    "CANCELLED": 3,              # 已取消
}
TASK_TYPE_UPGRADE = 0
TASK_TYPE_RESEARCH = 1
# 要塞等级载体（01 §1.1 表 1-1 / §5）：黑鸦大厅的等级就是要塞等级。
# 与 TS `KEEP_BUILDING_ID` 同值；写入点只有 claim_upgrade 一处（04 §2.4a 事务内）。
KEEP_BUILDING_ID = "HL01"
# 图书馆：科技层级与研位的唯一裁决者（01 §4.1）。与 TS `LIBRARY_BUILDING_ID` 同值。
LIBRARY_BUILDING_ID = "RE01"

# FORTRESS_ERROR_CODES（04 §2.8）——只列本文件用得到的
BUILDING_NOT_UNLOCKED = 2001
PREREQ_NOT_MET = 2002
INSUFFICIENT_RESOURCE = 2003
BUILD_QUEUE_FULL = 2004
BUILDING_MAX_LEVEL = 2005
ALREADY_UPGRADING = 2007
QUEUE_NOT_CANCELLABLE = 2008
QUEUE_NOT_FOUND = 2009
TECH_NOT_FOUND = 2010
TECH_PREREQ_NOT_MET = 2011
TECH_ALREADY_RESEARCHED = 2012
TECH_ALREADY_RESEARCHING = 2013
NOTHING_TO_CLAIM = 2019
OK = 0

# 校验顺序（S3 §2.2 的 UPGRADE/CANCEL/CLAIM_VALIDATION_ORDER，qa 读本常量与 TS 对拍）。
# 顺序即优先级：先判「这栋楼能不能碰」→「有没有位置」→ 最后才判资源够不够。
# 把资源放前面会把「未解锁」报成「资源不足」，玩家会去刷资源而不是找解锁条件。
# 类型为 int 列表（qa 逐项比对），且是函数内短路的**唯一驱动源**（见 `_first_failure`）。
UPGRADE_VALIDATION_ORDER = [
    BUILDING_NOT_UNLOCKED,      # 未知 id / 无实例（模型 1：有实例即已解锁）
    BUILDING_MAX_LEVEL,
    # 要塞等级门槛（01 §1「通用前置条款」）：目标等级 <= 要塞等级。
    # 排在满级之后：满级建筑先给 2005，别让 2002 把它误报成「等级不够」。
    # HL01 免责（它是等级载体，套用会自锁；判据在 rules 里）。
    PREREQ_NOT_MET,
    ALREADY_UPGRADING,
    BUILD_QUEUE_FULL,
    INSUFFICIENT_RESOURCE,
]
CANCEL_VALIDATION_ORDER = [
    QUEUE_NOT_FOUND,
    QUEUE_NOT_CANCELLABLE,
]
CLAIM_VALIDATION_ORDER = [
    QUEUE_NOT_FOUND,
    NOTHING_TO_CLAIM,
]
# 研发校验顺序（04 §2.2 原文："校验前置科技已研发、未研发过 → 研发槽位判定 → 扣资源"）。
# 与升级的差别：**没有 2004**。研位由图书馆等级独立裁决，满了是 2013（见 TS 同常量注释）。
RESEARCH_VALIDATION_ORDER = [
    TECH_NOT_FOUND,             # 2010
    TECH_PREREQ_NOT_MET,        # 2011 前置科技 / 图书馆层级 / 建筑资格
    TECH_ALREADY_RESEARCHED,    # 2012
    TECH_ALREADY_RESEARCHING,   # 2013 该科技在研 或 研位已满
    INSUFFICIENT_RESOURCE,      # 2003
]

_MSG = {
    BUILDING_NOT_UNLOCKED: "建筑未解锁",
    PREREQ_NOT_MET: "升级前置未满足",
    INSUFFICIENT_RESOURCE: "资源不足",
    BUILD_QUEUE_FULL: "建造队列已满",
    BUILDING_MAX_LEVEL: "已达最高等级",
    ALREADY_UPGRADING: "该建筑正在升级中",
    QUEUE_NOT_CANCELLABLE: "该任务不可取消",
    QUEUE_NOT_FOUND: "队列项不存在",
    NOTHING_TO_CLAIM: "无可收取内容",
    TECH_NOT_FOUND: "科技节点不存在",
    TECH_PREREQ_NOT_MET: "科技前置未满足",
    TECH_ALREADY_RESEARCHED: "该科技已研发",
    TECH_ALREADY_RESEARCHING: "该科技正在研发或研位已满",
}

# 占用槽判定的两个状态：进行中 + 完工待收取（收走才释放，04 §2.2.1 / R-09）
_OCCUPYING_STATUSES = (
    BUILD_QUEUE_STATUS["IN_PROGRESS"],
    BUILD_QUEUE_STATUS["COMPLETE_PENDING_CLAIM"],
)


# ── 内部工具 ────────────────────────────────────────────────────────────────
def _failure(code):
    """命令失败的唯一形状（对齐 TS `CommandFailure`）。业务分支一律判 code，不判 message。"""
    return {"ok": False, "code": code, "message": _MSG.get(code, "命令失败")}


def _first_failure(order, rules):
    """按 `order` 常量逐条短路，返回首个命中的错误码；全部通过返回 None。

    校验顺序的**唯一驱动源**就是 `UPGRADE/CANCEL/CLAIM_VALIDATION_ORDER`——规则表按 code 建索引，
    顺序由常量决定。这样"常量写一套、if 链写另一套"的两处真相不可能出现（派工 §2.1 要求
    两侧按同一顺序短路）；常量里出现规则表没有的 code 会 KeyError（fail-fast，不静默跳过）。
    """
    for code in order:
        if rules[code]():
            return code
    return None


def _defs_by_id(content):
    return {b["id"]: b for b in (content.get("buildings") or [])}


def _instance_of(snapshot, building_id):
    for inst in snapshot.get("buildings") or []:
        if inst.get("buildingId") == building_id:
            return inst
    return None


def _level_def(def_, level):
    """取目标等级的等级定义；内容表必须 1..maxLevel 连续（content_validator 规则 2 已保证）。"""
    for lv in def_.get("levels") or []:
        if lv.get("level") == level:
            return lv
    return None


def _occupied_items(snapshot):
    """占用**建造槽**的队列项 = 升级任务且 status 0|2（待收取仍占槽，收走才释放）。

    2B 起必须按 taskType 过滤：研发项也在这张表里，但它的 queueSlot 是**研位编号**
    （1..研位数），与建造槽编号空间独立（04 §3.3）。混算会让"研着 1 项"凭空吃掉一个建造位。
    """
    return [q for q in (snapshot.get("buildQueue") or [])
            if q.get("taskType") == TASK_TYPE_UPGRADE
            and q.get("status") in _OCCUPYING_STATUSES]


def _research_items(snapshot):
    """占用**研位**的队列项 = 研发任务且 status=0（研发不到 2，直接 0→1）。"""
    return [q for q in (snapshot.get("buildQueue") or [])
            if q.get("taskType") == TASK_TYPE_RESEARCH
            and q.get("status") == BUILD_QUEUE_STATUS["IN_PROGRESS"]]


def _sync_tech_researching(snapshot):
    """`tech.researching` 是研发队列项的**投影**（真相永远是 buildQueue）。

    排序键与 TS `syncTechResearching` 逐字一致（completeAt 升序，再按 techId），
    否则双端快照的数组顺序会分叉，qa 的 diff 会报一个"看似无害"的差异。
    """
    items = [{"techId": q["techId"], "completeAt": q["completeAt"]}
             for q in _research_items(snapshot)]
    items.sort(key=lambda r: (r["completeAt"], r["techId"]))
    snapshot["tech"]["researching"] = items


def _assert_tech_view_consistent(snapshot):
    """投影必须与队列一一对应，否则 fail-fast（对齐 TS `assertTechViewConsistent`）。"""
    from_queue = set()
    for q in _research_items(snapshot):
        if not isinstance(q.get("techId"), str):
            raise ValueError(f"快照结构性违规：研发队列项 #{q.get('queueId')} 缺少 techId")
        from_queue.add(q["techId"])
    declared = (snapshot.get("tech") or {}).get("researching") or []
    if len(declared) != len(from_queue):
        raise ValueError(
            f"快照结构性违规：tech.researching 声明 {len(declared)} 项，队列里 {len(from_queue)} 项")
    for r in declared:
        if r.get("techId") not in from_queue:
            raise ValueError(
                f"快照结构性违规：tech.researching 里有 {r.get('techId')}，但队列里没有它的进行中项")


def _find_queue_item(snapshot, queue_id):
    for item in snapshot.get("buildQueue") or []:
        if item.get("queueId") == queue_id:
            return item
    return None


def refund_bp_of(content, started_at, now_ms):
    """取消返还分位（S3 §2.2.2）：`elapsed <= fullWindowSec*1000` → refundFullBp，否则 partial。

    按**取消时刻现算**，不读存储的 `cancelRefundRate`；边界含等号（正好 5 分钟仍算满额）。
    月卡权益（01 §6 月卡 100%）M1 无月卡体系，本期不实现（派工 §0 范围）。
    """
    cancel = content["cancel"]
    elapsed_ms = now_ms - started_at
    if elapsed_ms <= cancel["fullWindowSec"] * 1000:
        return cancel["refundFullBp"]
    return cancel["refundPartialBp"]


def settle_production(snapshot, content, now_ms, cap_offline_ms):
    """由快照 + 内容表组装 `compute_settle` 的输入（对应 TS `settleProduction`，公式不在这里重写）。

    - produces：Σ 各建筑**当前等级** `levels[level-1].produces`——收取前按旧等级
      （04 §2.4a：待收取的 target_level 不参与产出），故必须在写等级之前调用。
    - percentBp：Σ 已研发（tech.done）科技节点命中该资源的 productionBonus（03 §G.1 加法叠加）。
    - cap：快照里服务端现算的 storageCap（客户端不自行推导）。
    - capOfflineMs：调用方按 `snapshot.capOfflineH * 3600000` 换算（capOfflineH 依赖 ageDays，
      客户端不得推导）。

    与 TS `FortressSimulation.computeSettle` 同口径，golden 单向对齐（04 §5）。
    """
    defs = _defs_by_id(content)

    produces = {}
    for inst in snapshot.get("buildings") or []:
        def_ = defs.get(inst.get("buildingId"))
        if def_ is None:
            continue
        lv = _level_def(def_, inst.get("level"))
        if lv is None or not lv.get("produces"):
            continue
        for r, rate in lv["produces"].items():
            produces[r] = produces.get(r, 0) + rate

    percent_bp = {}
    done = set((snapshot.get("tech") or {}).get("done") or [])
    for node in (content.get("tech") or {}).get("nodes") or []:
        if node.get("id") not in done or not node.get("productionBonus"):
            continue
        for bonus in node["productionBonus"]:
            for r in bonus["resourceIds"]:
                percent_bp[r] = percent_bp.get(r, 0) + bonus["percentBp"]

    return compute_settle({
        "lastSettledAt": snapshot["fortress"]["lastSettledAt"],
        "serverNow": now_ms,
        "capOfflineMs": cap_offline_ms,
        "produces": produces,
        "cap": snapshot.get("storageCap") or {},
        "percentBp": percent_bp,
    })


# ── 队列推进 ────────────────────────────────────────────────────────────────
def advance_queue(snapshot, now_ms):
    """队列推进。**不写建筑等级、不入资源、不动 version/lastSettledAt**。

    两类任务的完成语义不同（01 §12 D-14 / 04 §3.3 R-09）：
      · 升级：0 → 2（待收取），等级在 claim 事务里才生效；
      · 研发：0 → 1（已生效）并立刻写 `tech.done`，**不设收取**。
    把研发也置成 2 会造出一个永远收不掉的队列项，这是 2B 最容易写错的一处。

    无任何项命中时返回**原引用**（调用方可用 `is` 判定是否需要刷新 UI，对齐 TS 的 `===`）。
    """
    changed = False
    queue = []
    for item in snapshot.get("buildQueue") or []:
        if (item.get("status") == BUILD_QUEUE_STATUS["IN_PROGRESS"]
                and item.get("completeAt") <= now_ms):
            it = dict(item)
            if it.get("taskType") == TASK_TYPE_RESEARCH:
                it["status"] = BUILD_QUEUE_STATUS["CLAIMED_EFFECTIVE"]
            else:
                it["status"] = BUILD_QUEUE_STATUS["COMPLETE_PENDING_CLAIM"]
            queue.append(it)
            changed = True
        else:
            queue.append(item)
    if not changed:
        _assert_tech_view_consistent(snapshot)
        return snapshot
    out = copy.deepcopy(snapshot)
    out["buildQueue"] = queue
    done = out["tech"].setdefault("done", [])
    # 研发到点即生效：把 techId 落进 done（去重，防重复推进）
    for q in queue:
        if q.get("taskType") == TASK_TYPE_RESEARCH and q.get("status") == BUILD_QUEUE_STATUS["CLAIMED_EFFECTIVE"]:
            tech_id = q.get("techId")
            if not isinstance(tech_id, str):
                raise ValueError(f"快照结构性违规：研发队列项 #{q.get('queueId')} 缺少 techId")
            if tech_id not in done:
                done.append(tech_id)
    _sync_tech_researching(out)
    return out


# ── 升级 ────────────────────────────────────────────────────────────────────
def upgrade_building(snapshot, content, building_id, now_ms):
    """S3 §2.2.1。校验顺序由 `UPGRADE_VALIDATION_ORDER` 驱动，成功返回新快照 + 新队列项。"""
    # 所有命令第一步：先按 now 推进队列（对齐"服务端按当时状态重新校验"）
    snap = advance_queue(snapshot, now_ms)

    def_ = _defs_by_id(content).get(building_id)
    inst = _instance_of(snap, building_id)
    total = snap["queueSlots"]["total"]
    occupied = _occupied_items(snap)

    def _target_level():
        return inst["level"] + 1

    def _validated_target_level_def():
        """取目标等级的等级定义（0-based：目标 Lv2 在 levels[1]）并校验时长。

        缺失等级定义 / buildDurationSec 非法 = **内容表违规 → throw**（与 TS `levelDefAt` /
        `durationSecOf` 的 `broken()` 同语义；这不是玩家错误，不能当命令失败返回）。
        校验点放在第 ⑤ 条之前，与 TS 的求值次序一致（TS 在资源循环前先验时长）。
        """
        lv = _level_def(def_, _target_level())
        if lv is None:
            raise ValueError(
                f"内容表违规：建筑 {building_id} 缺少 Lv{_target_level()} 的等级定义"
                f"（maxLevel={def_['maxLevel']}）")
        duration = lv.get("buildDurationSec")
        if (not isinstance(duration, (int, float)) or isinstance(duration, bool)
                or not math.isfinite(duration) or duration <= 0):
            raise ValueError(
                f"内容表违规：建筑 {building_id} Lv{_target_level()} 的 buildDurationSec 缺失或 <= 0")
        return lv

    # 每条规则返回 True = 该条**失败**；顺序见 UPGRADE_VALIDATION_ORDER，不要靠 if 链另定义优先级
    rules = {
        # ① 未知 id 或快照无实例（模型 1：有实例即已解锁）
        BUILDING_NOT_UNLOCKED: lambda: def_ is None or inst is None,
        # ② 满级
        BUILDING_MAX_LEVEL: lambda: inst["level"] >= def_["maxLevel"],
        # ③ 要塞等级门槛（01 §1）：目标等级 <= fortress.level；HL01 是载体本身，免责。
        #    没有这条，要塞 1 级就能把伐木场点到 Lv30（421.92 木材/小时 = Lv1 的 7 倍），
        #    整条经济曲线首日失效。判据用**目标等级**：Lv9→Lv10 需要要塞 10。
        PREREQ_NOT_MET: lambda: (
            building_id != KEEP_BUILDING_ID
            and inst["level"] + 1 > (snap.get("fortress") or {}).get("level", 0)),
        # ④ 该建筑已有"未完成任务" → 2007。
        #    **负责人裁定（S3 收口，2026-11-08）：status=0 与 status=2 都算**，不只是 §2.2 表格里
        #    写的 status=0。理由：待收取意味着等级尚未生效（R-09），此时再开一单会造出两个相同
        #    targetLevel 的队列项，两次收取后等级可能双写（R-06）。
        #    注意过滤维度是 **buildingId**（别的建筑的未完成任务不影响本建筑），别写成"队列有未完
        #    任务就拦"。TS 侧 FortressAuthority.ts 同口径；投影侧 upgradable 同步加了 !claimable。
        ALREADY_UPGRADING: lambda: any(
            q.get("buildingId") == building_id
            and q.get("status") in (BUILD_QUEUE_STATUS["IN_PROGRESS"],
                                    BUILD_QUEUE_STATUS["COMPLETE_PENDING_CLAIM"])
            for q in (snap.get("buildQueue") or [])),
        # ⑤ 队列满：占用槽 = status 0|2（待收取仍占槽）
        BUILD_QUEUE_FULL: lambda: len(occupied) >= total,
        # ⑥ 资源不足（缺键视为 0；靠本步拦截，成功路径不会扣成负数）
        INSUFFICIENT_RESOURCE: lambda: any(
            (snap["resources"].get(r) or 0) < need
            for r, need in (_validated_target_level_def().get("cost") or {}).items()),
    }
    failed = _first_failure(UPGRADE_VALIDATION_ORDER, rules)
    if failed is not None:
        return _failure(failed)

    # 目标等级 = 当前 + 1；消耗/时长取 levels[targetLevel - 1]（0-based，目标 Lv2 在 levels[1]）
    target_level = _target_level()
    lv = _validated_target_level_def()
    cost = lv.get("cost") or {}
    duration_sec = lv["buildDurationSec"]

    # 成功写入
    out = copy.deepcopy(snap)
    for r, need in cost.items():
        out["resources"][r] = (out["resources"].get(r) or 0) - need

    used_slots = {q.get("queueSlot") for q in occupied}
    queue_slot = next((s for s in range(1, total + 1) if s not in used_slots), None)
    if queue_slot is None:  # 上面 ④ 已拦，这里只是强不变量
        raise ValueError("内部不变量违规：队列未满但找不到空闲槽位")
    # queueId 含已收取/已取消项单调递增，保证不复用（槽位可复用，queueId 不可）
    queue_id = max([q.get("queueId") or 0 for q in out["buildQueue"]] + [0]) + 1

    queue_item = {
        "queueId": queue_id,
        "taskType": TASK_TYPE_UPGRADE,
        "queueSlot": queue_slot,
        "buildingId": building_id,
        "targetLevel": target_level,
        "startedAt": now_ms,
        "completeAt": now_ms + int(duration_sec * 1000),
        "status": BUILD_QUEUE_STATUS["IN_PROGRESS"],
        "cancelRefundRate": 1.0,   # 字段类型 1.0|0.6，初值只能是 1.0（取消时以 refundBp 为准）
    }
    out["buildQueue"] = list(out["buildQueue"]) + [queue_item]
    # 不动 lastSettledAt：结算只发生在 claim（04 §2.4a）
    out["fortress"]["version"] = out["fortress"]["version"] + 1
    return {"ok": True, "snapshot": out, "queueItem": queue_item}


# ── 取消 ────────────────────────────────────────────────────────────────────
# ── 科技研发（01 §4 / 04 §2.2）───────────────────────────────────────────────
def _tech_node(content, tech_id):
    for n in (content.get("tech") or {}).get("nodes") or []:
        if n.get("id") == tech_id:
            return n
    return None


def _library_level(snapshot):
    for b in snapshot.get("buildings") or []:
        if b.get("buildingId") == LIBRARY_BUILDING_ID:
            return b.get("level") or 0
    return 0


def _tier_library_level(content, tier):
    for t in (content.get("tech") or {}).get("tierUnlock") or []:
        if t.get("tier") == tier:
            return t.get("libraryLevel")
    raise ValueError(f"内容表违规：tierUnlock 缺少 T{tier} 的解锁等级")


def _research_slots(content, library_level):
    """研位数 = 阈值表里 `libraryLevel <= 当前等级` 的最后一档（01 §4.1：Lv1~9 一槽、Lv10 两槽）。"""
    slots = 1
    for s in (content.get("tech") or {}).get("researchSlotsByLibraryLevel") or []:
        if s.get("libraryLevel") <= library_level:
            slots = s.get("slots")
        else:
            break
    return slots


def research_tech(snapshot, content, tech_id, now_ms):
    """`POST /fortress/tech/research`：与升级共表、研位独立、到点自动生效。

    校验顺序由 `RESEARCH_VALIDATION_ORDER` 驱动（**无 2004**：研位满是 2013）。
    """
    snap = advance_queue(snapshot, now_ms)

    node = _tech_node(content, tech_id)
    done = (snap.get("tech") or {}).get("done") or []
    lib_level = _library_level(snap)
    researching = (snap.get("tech") or {}).get("researching") or []
    slots = _research_slots(content, lib_level)
    busy = len(_research_items(snap))

    def _prereq_reason():
        missing = [r for r in (node.get("requires") or []) if r not in done]
        if missing:
            return "前置科技未研发：" + "、".join(missing)
        need = _tier_library_level(content, node.get("tier"))
        if lib_level < need:
            return f"T{node.get('tier')} 需图书馆 Lv{need}，当前 Lv{lib_level}"
        rb = node.get("requiresBuilding")
        if rb:
            have = 0
            for b in snap.get("buildings") or []:
                if b.get("buildingId") == rb.get("buildingId"):
                    have = b.get("level") or 0
            if have < rb.get("level"):
                return (f"需 {rb.get('buildingId')} Lv{rb.get('level')}，当前 Lv{have}"
                        "（该科技的建筑资格）")
        return None

    rules = {
        TECH_NOT_FOUND: lambda: node is None,
        TECH_PREREQ_NOT_MET: lambda: _prereq_reason() is not None,
        TECH_ALREADY_RESEARCHED: lambda: tech_id in done,
        # 一个码两种成因（该科技在研 / 研位已满）：玩家处置相同，业务分支只判 code
        TECH_ALREADY_RESEARCHING: lambda: (
            any(r.get("techId") == tech_id for r in researching) or busy >= slots),
        INSUFFICIENT_RESOURCE: lambda: any(
            (snap["resources"].get(r) or 0) < need
            for r, need in (node.get("cost") or {}).items()),
    }
    failed = _first_failure(RESEARCH_VALIDATION_ORDER, rules)
    if failed is not None:
        return _failure(failed)

    out = copy.deepcopy(snap)
    for r, need in (node.get("cost") or {}).items():
        out["resources"][r] = (out["resources"].get(r) or 0) - need

    used_slots = {q.get("queueSlot") for q in _research_items(snap)}
    slot = next((s for s in range(1, slots + 1) if s not in used_slots), None)
    if slot is None:  # 上面 #4 已拦，这里只是强不变量
        raise ValueError("内部不变量违规：研位未满但找不到空位")
    queue_id = max([q.get("queueId") or 0 for q in out["buildQueue"]] + [0]) + 1

    item = {
        "queueId": queue_id,
        "taskType": TASK_TYPE_RESEARCH,
        "queueSlot": slot,
        "buildingId": None,          # 研发不针对建筑（模型 1 里 null 只出现在研发项）
        "techId": tech_id,
        "targetLevel": 0,            # 不适用；下游一律按 taskType 分流，不读它
        "startedAt": now_ms,
        "completeAt": now_ms + int(node["researchDurationSec"] * 1000),
        "status": BUILD_QUEUE_STATUS["IN_PROGRESS"],
        "cancelRefundRate": 1.0,
    }
    out["buildQueue"] = list(out["buildQueue"]) + [item]
    _sync_tech_researching(out)
    out["fortress"]["version"] = out["fortress"]["version"] + 1
    return {"ok": True, "snapshot": out, "queueItem": item, "completeAt": item["completeAt"]}


def cancel_upgrade(snapshot, content, queue_id, now_ms):
    """S3 §2.2.2。校验顺序由 `CANCEL_VALIDATION_ORDER` 驱动。"""
    snap = advance_queue(snapshot, now_ms)

    item = _find_queue_item(snap, queue_id)
    rules = {
        # ① 队列项不存在
        QUEUE_NOT_FOUND: lambda: item is None,
        # ② 非进行中，或已到点（到点未收取 = FINISHING，只能收取）
        QUEUE_NOT_CANCELLABLE: lambda: (
            item is None
            or item.get("status") != BUILD_QUEUE_STATUS["IN_PROGRESS"]
            or now_ms >= item.get("completeAt")),
    }
    failed = _first_failure(CANCEL_VALIDATION_ORDER, rules)
    if failed is not None:
        return _failure(failed)

    refund_bp = refund_bp_of(content, item["startedAt"], now_ms)

    # 返还基数按**任务类型**取（对齐 TS cancelUpgrade 的同一分流）：
    #   · 升级：targetLevel 对应 levels[targetLevel].cost（与升级时同一份数据）；
    #   · 研发：科技节点 cost（研发项 buildingId 是 null，按建筑取会直接抛）。
    # 定义缺失 = 内容表/快照结构性违规 → throw，不静默退化成"零返还"。
    if item.get("taskType") == TASK_TYPE_RESEARCH:
        tech_id = item.get("techId")
        node = _tech_node(content, tech_id) if isinstance(tech_id, str) else None
        if node is None:
            raise ValueError(
                f"内容表违规：取消时找不到科技节点 queueId={queue_id} techId={tech_id}")
        cost = node.get("cost") or {}
    else:
        building_id = item.get("buildingId")
        def_ = _defs_by_id(content).get(building_id) if building_id is not None else None
        if def_ is None:
            raise ValueError(
                f"内容表违规：取消时找不到建筑定义 queueId={queue_id} buildingId={building_id}")
        lv = _level_def(def_, item["targetLevel"])
        if lv is None:
            raise ValueError(
                f"内容表违规：建筑 {building_id} 缺少 Lv{item['targetLevel']} 的等级定义（取消返还无法计算）")
        cost = lv.get("cost") or {}
    # refund[r] = floor(cost[r] * refundBp / 10000)
    refund = {r: math.floor(need * refund_bp / 10000) for r, need in cost.items()}

    out = copy.deepcopy(snap)
    # 返还入账**不受 storageCap 约束**（01 §6 明示）
    for r, amount in refund.items():
        out["resources"][r] = (out["resources"].get(r) or 0) + amount
    for q in out["buildQueue"]:
        if q.get("queueId") == queue_id:
            q["status"] = BUILD_QUEUE_STATUS["CANCELLED"]
            break
    # 取消研发 = 研位立刻释放；投影必须同步（否则面板仍显示"研发中"）
    _sync_tech_researching(out)
    out["fortress"]["version"] = out["fortress"]["version"] + 1
    return {"ok": True, "snapshot": out, "queueId": queue_id,
            "refundBp": refund_bp, "refund": refund}


# ── 收取 ────────────────────────────────────────────────────────────────────
def claim_upgrade(snapshot, content, queue_id, now_ms):
    """S3 §2.2.3 / 04 §2.4a。**内嵌前置结算**，四步顺序不可换。校验顺序由
    `CLAIM_VALIDATION_ORDER` 驱动。

    S3-2.2.3-CAP-PER-DELTA：computeSettle 是「单次 delta <= cap[r]」，不是「余额 + delta <= cap」；
    多次 claim 会突破 storageCap，属 S1 冻结口径，改它=设计变更（S3 派工 §2.2.3）。
    已知口径（**不是 bug，别顺手改**）：golden 单向对齐，改公式等于设计变更——本期不改，
    由 qa 如实记录并记入 G4 风险项。
    """
    snap = advance_queue(snapshot, now_ms)

    item = _find_queue_item(snap, queue_id)

    def _claimable():
        return (item.get("status") == BUILD_QUEUE_STATUS["COMPLETE_PENDING_CLAIM"]
                or (item.get("status") == BUILD_QUEUE_STATUS["IN_PROGRESS"]
                    and now_ms >= item.get("completeAt")))

    rules = {
        # ① 队列项不存在
        QUEUE_NOT_FOUND: lambda: item is None,
        # ② 既非待收取，也非"进行中但已到点"
        NOTHING_TO_CLAIM: lambda: item is None or not _claimable(),
    }
    failed = _first_failure(CLAIM_VALIDATION_ORDER, rules)
    if failed is not None:
        return _failure(failed)

    building_id = item.get("buildingId")
    inst = _instance_of(snap, building_id)
    if inst is None:  # 数据违规（有队列项却无建筑实例）→ throw，不是命令失败
        raise ValueError(f"快照违规：队列项 {queue_id} 指向的建筑 {building_id} 不存在")

    # 1) 收取前按**旧等级**结算产出（时间钳制在先、容量钳制在后，公式见 compute_settle）
    #    S3-2.2.3-CAP-PER-DELTA：delta 按 cap 单次钳制，不做"余额+delta<=cap"的二次钳制
    #    （S1 冻结口径；多次 claim 会突破 storageCap——改它 = 设计变更）。
    settle = settle_production(snap, content, now_ms, snap["capOfflineH"] * 3600000)

    out = copy.deepcopy(snap)
    # 2) 结算增量入账 + 推进结算游标（使"等级生效时刻"成为产出切段边界）
    for r, amount in settle["delta"].items():
        out["resources"][r] = (out["resources"].get(r) or 0) + amount
    out["fortress"]["lastSettledAt"] = now_ms
    # 3) 等级此刻才生效
    from_level = inst["level"]
    to_level = item["targetLevel"]
    for b in out["buildings"]:
        if b.get("buildingId") == building_id:
            b["level"] = to_level
            break
    # 3b) 要塞等级载体（01 §1.1 表 1-1 / §5）：**黑鸦大厅的等级就是要塞等级**。
    #     只在收取事务内写回（04 §2.4a：等级在此刻才生效），随后同一事务里执行
    #     「解锁即落成」补建（04 §2.3）：把本次新达标（unlockRequires.fortressLevel <= 新等级）
    #     且快照里还没有实例的建筑，按内容表顺序插入 level = 1 的实例。
    #     不变量：**不存在 level = 0 的已解锁建筑**（04 §2.3 / DDL CHECK(level >= 1)）。
    #     与 TS `FortressAuthority.claimUpgrade` 的 ③b 段逐行同口径（对拍按终态 buildings[] 判）。
    if building_id == KEEP_BUILDING_ID:
        out["fortress"]["level"] = to_level
        have = {b.get("buildingId") for b in out["buildings"]}
        for def_ in content.get("buildings") or []:
            need = (def_.get("unlockRequires") or {}).get("fortressLevel") or 0
            if need > out["fortress"]["level"]:
                continue
            if def_["id"] in have:
                continue
            out["buildings"].append({"buildingId": def_["id"], "level": 1})
            have.add(def_["id"])
    # 4) 队列项转已收取生效
    for q in out["buildQueue"]:
        if q.get("queueId") == queue_id:
            q["status"] = BUILD_QUEUE_STATUS["CLAIMED_EFFECTIVE"]
            break
    out["fortress"]["version"] = out["fortress"]["version"] + 1

    return {
        "ok": True,
        "snapshot": out,
        "queueId": queue_id,
        "buildingId": building_id,
        "fromLevel": from_level,
        "toLevel": to_level,
        "settleDelta": settle["delta"],
        "settleCapped": settle["capped"],
    }


# ── 产出领取（04 §2.5）──────────────────────────────────────────────────────
def claim_production(snapshot, content, now_ms):
    """领取产出 = 结算 + 入账 + 推进游标（与快照内嵌结算**完全同一函数**）。

    - 结算只走 `settle_production`（→ `compute_settle`，golden 单向对齐），不另写公式。
    - 容量钳制沿用 S1 冻结口径「单次 delta <= cap[r]」（见 `claim_upgrade` 的锚点注释）；
      这里**不额外**做「余额 + delta <= cap」的二次钳制（那会把既有公式改成设计变更）。
    - 零增量也推进游标：否则离线封顶会被反复重算，玩家每次点领取都白算一遍同一段时间。
    - version 必 +1（游标前移是写操作），与 TS `claimProduction` 同口径。
    """
    snap = advance_queue(snapshot, now_ms)
    settle = settle_production(snap, content, now_ms, snap["capOfflineH"] * 3600000)
    out = copy.deepcopy(snap)
    for r, amount in settle["delta"].items():
        out["resources"][r] = (out["resources"].get(r) or 0) + amount
    out["fortress"]["lastSettledAt"] = now_ms
    out["fortress"]["version"] = out["fortress"]["version"] + 1
    return {"ok": True, "snapshot": out,
            "settleDelta": settle["delta"], "settleCapped": settle["capped"]}


# ── 聚合收取（05 §K.5 / 04 §2.4a：顺序无关）──────────────────────────────────
def collect_all(snapshot, content, now_ms):
    """一键全收 = 逐条收取 status=2 的升级任务（按 queueId 升序）+ 一次产出结算。

    顺序无关性来自 `claim_upgrade` 的内嵌前置结算（写等级前先按旧等级结算并推进
    lastSettledAt，04 §2.4a 的强制切段边界）。与 TS `collectAll` 逐行同口径。
    单条失败不中断（理论不可达：advance_queue 之后 status=2 必满足收取前置）。
    """
    snap = advance_queue(snapshot, now_ms)
    ids = sorted(q.get("queueId") for q in (snap.get("buildQueue") or [])
                 if q.get("status") == BUILD_QUEUE_STATUS["COMPLETE_PENDING_CLAIM"])
    claimed = []
    settle_delta = {}
    settle_capped = {}
    for qid in ids:
        res = claim_upgrade(snap, content, qid, now_ms)
        if not res.get("ok"):
            continue
        snap = res["snapshot"]
        claimed.append({
            "queueId": qid,
            "buildingId": res["buildingId"],
            "fromLevel": res["fromLevel"],
            "toLevel": res["toLevel"],
        })
        for r, amount in res["settleDelta"].items():
            settle_delta[r] = settle_delta.get(r, 0) + amount
        for r, amount in res["settleCapped"].items():
            settle_capped[r] = settle_capped.get(r, 0) + amount
    prod = claim_production(snap, content, now_ms)
    if prod.get("ok"):
        snap = prod["snapshot"]
        for r, amount in prod["settleDelta"].items():
            settle_delta[r] = settle_delta.get(r, 0) + amount
        for r, amount in prod["settleCapped"].items():
            settle_capped[r] = settle_capped.get(r, 0) + amount
    return {"ok": True, "snapshot": snap, "claimed": claimed,
            "settleDelta": settle_delta, "settleCapped": settle_capped}


# ── CLI（qa 对拍入口）────────────────────────────────────────────────────────
def run_script(content, snapshot, script, default_now_ms=None):
    """按数组顺序执行命令脚本，返回 `{steps: [{ok, code}], snapshot: 终态}`。

    - `atMs` 为**绝对**时刻（epoch ms）；缺省时用 `default_now_ms`（--now）。
    - 任一命令失败**不中断**脚本，继续跑下一步并记录 ok/code——这样才能测出
      "失败后状态未被污染"（S3 §2.5）。
    """
    steps = []
    current = snapshot
    for i, step in enumerate(script):
        op = step.get("op")
        at_ms = step.get("atMs", default_now_ms)
        if at_ms is None:
            raise ValueError(f"脚本第 {i} 步缺少 atMs，且未提供 --now 缺省时刻")
        if op == "upgrade":
            res = upgrade_building(current, content, step.get("buildingId"), at_ms)
        elif op == "research":
            res = research_tech(current, content, step.get("techId"), at_ms)
        elif op == "cancel":
            res = cancel_upgrade(current, content, step.get("queueId"), at_ms)
        elif op == "claim":
            res = claim_upgrade(current, content, step.get("queueId"), at_ms)
        elif op == "claimProduction":
            res = claim_production(current, content, at_ms)
        elif op == "collect":
            res = collect_all(current, content, at_ms)
        elif op == "advance":
            res = {"ok": True, "code": OK, "snapshot": advance_queue(current, at_ms)}
        else:
            raise ValueError(
                f"脚本第 {i} 步的 op 非法：{op!r}"
                f"（仅 upgrade|research|cancel|claim|claimProduction|collect|advance）")
        if res["ok"]:
            current = res["snapshot"]
            steps.append({"ok": True, "code": OK})
        else:
            # 失败时快照保持上一步的终态（失败不得污染状态）
            steps.append({"ok": False, "code": res["code"]})
    return {"steps": steps, "snapshot": current}


def _main(argv=None):
    """CLI：stdout 输出**单行** JSON `{steps, snapshot}`，其余信息只走 stderr。

    用法：
      python server/src/fortress/authority.py --content <path> --script <combined.json> \
             [--snapshot <path>] [--now <ms>]

    `--script` 是 combined fixture：`{id, $comment, snapshot, script:[...]}`（唯一真相源，
    起始快照不再单独存一份，避免两份副本漂移）。`--snapshot` 可选覆盖——显式传入时以参数为准
    （qa 构造变体快照用）。为兼容裸数组脚本，`--script` 指向纯数组时仍可用，但此时必须给
    `--snapshot`。
    """
    argv = list(sys.argv[1:] if argv is None else argv)
    root = Path(__file__).resolve().parents[3]
    ap = argparse.ArgumentParser(
        description="要塞权威状态机 CLI（qa 对拍用；stdout 单行 JSON {steps, snapshot}）")
    ap.add_argument("--content", default=str(
        root / "assets" / "resources" / "fortress" / "fortress_content.json"),
        help="fortress_content.json 路径")
    ap.add_argument("--snapshot", default=None,
                    help="可选：起始快照 JSON 路径；缺省取 script 文件内的 snapshot 字段")
    ap.add_argument("--script", required=True,
                    help="combined fixture JSON 路径（{id,$comment,snapshot,script}）")
    ap.add_argument("--now", type=int, default=None, metavar="毫秒",
                    help="脚本 step 缺省 atMs 时使用的绝对时刻（epoch ms）")
    args = ap.parse_args(argv)  # --help 直接 SystemExit(0)

    content = load_and_validate(args.content)
    doc = json.loads(Path(args.script).read_text(encoding="utf-8"))
    if isinstance(doc, dict):
        script = doc.get("script")
        embedded_snapshot = doc.get("snapshot")
    else:
        script = doc
        embedded_snapshot = None
    if not isinstance(script, list):
        print("[authority] script 文件必须是 combined 对象或 [{op, ...}] 数组", file=sys.stderr)
        return 2

    if args.snapshot is not None:
        snapshot = json.loads(Path(args.snapshot).read_text(encoding="utf-8"))
    elif isinstance(embedded_snapshot, dict):
        snapshot = embedded_snapshot
    else:
        print("[authority] 缺少起始快照：script 文件无 snapshot 字段，且未传 --snapshot",
              file=sys.stderr)
        return 2

    try:
        result = run_script(content, snapshot, script, default_now_ms=args.now)
    except ValueError as exc:
        # 结构性违规（脚本格式非法 / 内容表或快照结构性错误）→ 非零退出，语义区别命令行失败。
        # 业务校验失败**不走这里**（那是 steps[].ok=false 的 2001/2004/…，必须继续跑脚本）。
        print(f"[authority] {exc}", file=sys.stderr)
        return 2
    print(json.dumps(result, ensure_ascii=False, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    raise SystemExit(_main())
