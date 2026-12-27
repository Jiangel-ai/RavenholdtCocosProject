# -*- coding: utf-8 -*-
"""离线默认快照构造器（S2 派工说明 §2.2 口径的 Python 版，S2-C）。

与客户端 assets/scripts/Fortress/State/FortressDefaultSnapshot.ts（S2-A，
权威实现）逐字段同口径——qa 用 run-fortress-content-validate.ts 做双语言对拍，
本文件按 TS 版注释逐段镜像，两语言注释口径不一致 = bug。

纯函数、零 IO、零第三方依赖：content 是入参（fortress_content.json 解析后的
dict），本模块不做文件读取（CLI 入口除外）。

负责人裁定口径（S2 §2.2 + core S2-A 实现，2026-11-08）：
- fortress.level = 9：使 MI04（解锁 8）已解锁、RE02（解锁 10）锁定——
  一个快照天然覆盖「已解锁 / 未解锁」两态。
- buildings[] 按 content 逐栋生成；unlockRequires.fortressLevel（缺省视为 0）
  <= 9 → level = 1（Lv1 = 解锁即建成，04 §2.3）；> 9（RE02）**不建实例**——
  契约 BuildingInstanceDTO 只有 {buildingId, level}、04 §2.3 不变量
  「不存在 level=0 实例」+ DDL CHECK (level >= 1) 禁止 level=0 条目；缺实例即
  unlocked=false/LOCKED（FortressProjection.viewsOf 按 levelById.has() 判解锁）。
  maxLevel 不进快照（BuildingInstanceDTO 无该字段，投影从 content 读）。
- version = 0、lastSettledAt = 当前 epoch 毫秒（离线快照无乐观锁语义）。
- storageCap：Cap_r = round5(Base_r + Inc_r×(HL−1) + [C_r×W²]×(1+k_cap))
  （04 §2.1 双来源公式 / 02 §4，round5 只作用于最终值、只取一次，02 §4.3）。
  **HL 取 OFFLINE_FORTRESS_LEVEL = 9**（负责人裁定 2026-11-08：派工 §2.2
  「段 1 Lv9 静态值」的 Lv9 映射到公式 HL；core 线 TS 版将同步改为一致）。
  content 未携带的公式输入一律按 0 退化（「退化单来源」口径，双端同规则）：
  C_r（粮仓增量）/ k_cap（深窖+遗物乘区）不在 fortress_content.json → 取 0。
  结果：wood 11400 / stone 7000 / material 4400 / soul 2200 / gold 18000。
- capOfflineH = 6（02 §3.4 离线封顶五段曲线段 1 静态值 0~<1 天；12min×粮仓
  与 techOfflineCap 不在 content → 取 0）。
- resources：content 全部资源 id → 0（新档无历史结算，content 无初始资源字段）。
- buildQueue = []、tech = { done: [], researching: [] }、
  queueSlots = { base: content 值, paidExt: 0, monthlyCard: 0, total: base }。
"""
import time
from pathlib import Path

# 派工 §2.2 裁定的离线快照要塞等级（MI04 解锁 8 <= 9 < RE02 解锁 10）
OFFLINE_FORTRESS_LEVEL = 9

# 02 §3.4 离线封顶 5 段曲线的段 1 静态值（账号 0~<1 天）：Cap_seg = 6h。
# ageDays 不是 content 的输入字段，离线假快照按派工「段 1」取该静态值。
OFFLINE_CAP_SEG1_HOURS = 6

# 仓储上限公式（04 §2.1 / 02 §4）的取整粒度：round5 只作用于最终值、只取一次
# （02 §4.3：中途各自取整会造成双端各差 5 点的漂移）。
CAP_ROUND_STEP = 5

# 机器键来源：FortressContracts.ts 文件头裁定 3（HL01/PR01/… 编码）
GRANARY_BUILDING_ID = "PR06"  # 鸦巢粮仓：仓储上限公式的粮仓等级输入（W）


def round5(v):
    """对齐 04 §2.1 / 02 §4 的 round5 与 TS Math.round(v / 5) * 5：
    floor(v/5 + 0.5) * 5，半数向上（Python 内建 round 是银行家舍入，不能直接用）。"""
    import math
    return math.floor(v / CAP_ROUND_STEP + 0.5) * CAP_ROUND_STEP


def create_default_offline_snapshot(content, now_ms=None):
    """按 §2.2 口径从内容表现造一份离线默认快照（可 JSON 序列化的 dict）。

    与 TS 版 createDefaultOfflineSnapshot 逐字段一致；now_ms 可选：
    qa 双语言对拍时两版注入同一毫秒值即可消去 lastSettledAt 时间字段。
    """
    # ── 1. buildings：逐栋按 unlockRequires.fortressLevel 生成 ─────────────
    #    fortressLevel 缺省 = 无门槛 = 任意要塞等级（含 0）即满足；
    #    <= 9 → level 1；> 9 → 不建实例（见模块头注，勿改回 level=0 实例）。
    buildings = []
    for b in content.get("buildings") or []:
        unlock_at = (b.get("unlockRequires") or {}).get("fortressLevel")
        if unlock_at is None:
            unlock_at = 0
        if unlock_at > OFFLINE_FORTRESS_LEVEL:
            continue  # RE02：不进 buildings[]，投影对缺失实例派生 LOCKED
        buildings.append({"buildingId": b["id"], "level": 1})

    level_by_id = {b["buildingId"]: b["level"] for b in buildings}
    granary_level = level_by_id.get(GRANARY_BUILDING_ID, 0)

    # ── 2. storageCap：Cap_r = round5( [Base_r + Inc_r × (HL − 1)]
    #        + [C_r × W²] × (1 + k_cap) )（04 §2.1 双来源公式 / 02 §4）。
    #    **HL = OFFLINE_FORTRESS_LEVEL = 9**（负责人裁定 2026-11-08，推导锚 =
    #    fortress.level）。裁定原话：「HL01.level == fortress.level 载体不变量
    #    在假快照中不成立（离线假快照简化所致），M2 接真存档后自然一致；
    #    离线快照推导锚统一用 fortress.level」。跨线口径以负责人裁定消息为
    #    最终源（core 与 server 的历史消息不作为准）。
    #    「退化单来源」口径——content 未携带的公式输入一律取 0（双端同规则）：
    #      · C_r（粮仓每级仓储增量，01 §1.3.6 / 02 §4.2）不在 fortress_content.json
    #        且 S2 冻结三源禁止改数据 → 粮仓项取 0，公式退化为单来源
    #        （04 §2.1「未解锁粮仓时该级取 0 退化」的同形退化）；
    #      · k_cap（深窖 I/II/III + 遗物「粮囤」乘区）依赖 tech.done 与遗物系统，
    #        本快照 tech.done = [] 且 content 无深窖节点、无遗物字段 → k_cap = 0。
    #    Base_r / Inc_r 全部来自 content，HL 为裁定常量，零魔法数。
    #    结果：wood 11400 / stone 7000 / material 4400 / soul 2200 / gold 18000。
    storage_cap = {}
    for res in content.get("resources") or []:
        hall_term = res["capBase"] + res["capIncPerKeepLevel"] * (OFFLINE_FORTRESS_LEVEL - 1)
        granary_term = 0  # C_r 不在 content（见上），粮仓项退化取 0
        k_cap = 0         # tech.done 为空且 content 无深窖/遗物字段（见上）
        storage_cap[res["id"]] = round5(
            hall_term + granary_level * granary_term * (1 + k_cap))

    # ── 3. capOfflineH：Cap_offline(ageDays, W) = Cap_seg(ageDays)
    #        + 12min × W + techOfflineCap（04 §4.1 / 02 §3.4，分钟）。
    #    退化口径（同段 2）：Cap_seg 按段 1 静态值；12min/级 粮仓增量与
    #    techOfflineCap 均不携带于 content → 0。
    granary_offline_term_h = 0  # 12min/级 不在 content（见上），退化取 0
    tech_offline_cap_h = 0      # content 无离线封顶科技且 tech.done 为空
    cap_offline_h = (OFFLINE_CAP_SEG1_HOURS
                     + granary_level * granary_offline_term_h + tech_offline_cap_h)

    # ── 4. resources：新档零存量。lastSettledAt = 构造时刻、无历史结算，
    #    content 也没有「初始资源」字段，任何非零初始量都无推导来源 → 全 0。
    resources = {res["id"]: 0 for res in content.get("resources") or []}

    # ── 5. queueSlots：base 从 content 读；付费扩展 / 月卡是 service 层权益解析
    #    结果（04 §2.1 / §3.9），离线默认快照无任何权益 → 0，total 随之推导。
    qs_base = (content.get("fortress") or {}).get("queueSlots", {}).get("base")
    paid_ext = 0
    monthly_card = 0

    # ── 6. stamina：新档体力取「普通用户上限」（content.stamina.capBase）。
    #    与 resources 全 0 不同：体力是节奏资源不是存量，新账号起步满体力是行业默认；
    #    此处不写 150，只读 capBase —— 与 TS 端 createDefaultOfflineSnapshot 同口径。
    #    cards 为空 = 未持卡（上限不加成）；lastRegenAt 与 lastSettledAt 同锚（同一 now_ms）。
    stamina_rule = content.get("stamina") or {}
    snapshot_now = int(now_ms) if now_ms is not None else int(time.time() * 1000)
    stamina = {
        "current": int(stamina_rule.get("capBase") or 0),
        "lastRegenAt": snapshot_now,
        "cards": {},
    }

    return {
        "fortress": {
            "level": OFFLINE_FORTRESS_LEVEL,
            "version": 0,  # 离线假快照无乐观锁语义（派工 §2.2）
            "lastSettledAt": snapshot_now,
        },
        "storageCap": storage_cap,
        "capOfflineH": cap_offline_h,
        "queueSlots": {"base": qs_base, "paidExt": paid_ext,
                       "monthlyCard": monthly_card,
                       "total": qs_base + paid_ext + monthly_card},
        "resources": resources,
        "stamina": stamina,
        "buildings": buildings,
        "buildQueue": [],
        "tech": {"done": [], "researching": []},
    }


# ─────────────────────────────────────────────────────────────────────────────
# 旧存档 restore（M2-2A 第三条判据）
# ─────────────────────────────────────────────────────────────────────────────

# restore_snapshot 认为「推不出默认值、必须在存档里存在」的字段。
# 判据边界（M2 计划 §3 / 00 §7.1「旧存档无加成字段仍可 restore」）：
#   缺失=补默认  ——  M2/M2C 才出现的**派生或增量**字段：tech / stamina / capOfflineH /
#                     storageCap / queueSlots（新增的玩法状态，旧档没有 ≠ 数据损坏）
#   缺失=报错    ——  玩家资产与进度本身：fortress.level、resources、buildings。
#                     这类字段补默认就是在**替玩家决定他的等级和库存**，比报错危险得多。
_REQUIRED_SAVE_FIELDS = ("fortress", "resources", "buildings")


def _int_field(obj, key, where):
    """取整数字段：缺失/类型不对 → ValueError 并点名（不许静默 0）。"""
    v = (obj or {}).get(key)
    if not isinstance(v, int) or isinstance(v, bool):
        raise ValueError("%s.%s 缺失或不是整数（旧存档 restore 不猜玩家进度）" % (where, key))
    return v


def restore_snapshot(raw, content=None, now_ms=None):
    """把一份（可能是 M1 时期的）存档还原成当前快照形态。

    与 create_default_offline_snapshot 的分工：那个是「从内容表造一份新档」，
    这个是把**已有存档**补齐到当前字段面。二者共用同一套退化口径（见下），
    因此 release 后的第一次登录（旧档）与新档走的是同一条代码路径。

    退化口径逐字段：
      · tech    缺失 → {"done": [], "researching": []}：旧档没科研系统 = 没研过任何科技，
                这是**唯一**能从"缺失"推出来的语义（补成"全部已研"是凭空发科技）。
      · stamina 缺失 → 0 点 + 锚点取 fortress.lastSettledAt（与 TS 端
                parseStaminaBlock 同口径，见 FortressContracts.FortressSnapshot.stamina）。
      · capOfflineH 缺失 → 段 1 静态值（6h）：离线封顶是**读取时现算**的派生值，
                不是资产；旧档里那个数字早已过期，不如按同一条曲线重取段 1。
      · storageCap 缺失 → 用 content 按 04 §2.1 公式重算（HL 取存档里的 fortress.level，
                粮仓项与 k_cap 按 0 退化——与默认快照同一套退化单来源口径）。
      · queueSlots 缺失 → base 取 content、扩展位 0（权益是 service 层现算的，
                **不落库**，所以旧档里没有是对的）。
      · 未知键（含早期实验性的 bonus）→ 丢弃：快照是白名单结构，不是开放字典。
    """
    if not isinstance(raw, dict):
        raise ValueError("旧存档不是对象：%r" % type(raw).__name__)
    for key in _REQUIRED_SAVE_FIELDS:
        if key not in raw:
            raise ValueError("旧存档缺少必需字段 %r（能补默认值的只有 tech/stamina/"
                             "capOfflineH/storageCap/queueSlots）" % key)

    src_fortress = raw.get("fortress")
    if not isinstance(src_fortress, dict):
        raise ValueError("旧存档 fortress 必须是对象")
    level = _int_field(src_fortress, "level", "fortress")
    version = _int_field(src_fortress, "version", "fortress")
    last_settled_at = _int_field(src_fortress, "lastSettledAt", "fortress")
    if level < 1:
        raise ValueError("旧存档 fortress.level = %d（等级从 1 起，0 不是合法存档）" % level)

    resources = raw.get("resources")
    if not isinstance(resources, dict) or not all(
            isinstance(v, int) and not isinstance(v, bool) for v in resources.values()):
        raise ValueError("旧存档 resources 必须是 {资源id: 整数}")

    raw_buildings = raw.get("buildings")
    if not isinstance(raw_buildings, list):
        raise ValueError("旧存档 buildings 必须是数组")
    buildings = []
    for i, b in enumerate(raw_buildings):
        if not isinstance(b, dict):
            raise ValueError("旧存档 buildings[%d] 不是对象" % i)
        bid = b.get("buildingId")
        blv = b.get("level")
        if not isinstance(bid, str) or not isinstance(blv, int) or isinstance(blv, bool):
            raise ValueError("旧存档 buildings[%d] 的 buildingId/level 非法" % i)
        if blv < 1:
            raise ValueError("旧存档 buildings[%d] level = %d（不存在 level=0 实例，04 §2.3）"
                             % (i, blv))
        # 白名单：旧档里若有 bonus/techId 之类的新旧字段，一律丢掉（不进快照）
        buildings.append({"buildingId": bid, "level": blv})

    build_queue = raw.get("buildQueue")
    if build_queue is None:
        build_queue = []          # 旧档没队列 = 队列空（与 create_default 同口径）
    if not isinstance(build_queue, list):
        raise ValueError("旧存档 buildQueue 必须是数组")

    # ── 派生字段：缺失则按当前口径重算 ──────────────────────────────────────
    storage_cap = raw.get("storageCap")
    if not isinstance(storage_cap, dict):
        if content is None:
            raise ValueError("旧存档缺 storageCap 且未提供 content，无法重算仓储上限")
        storage_cap = {}
        for res in content.get("resources") or []:
            # 粮仓项 C_r 与 k_cap 都不在 content（同 create_default 的退化单来源口径）→ 0
            hall_term = res["capBase"] + res["capIncPerKeepLevel"] * (level - 1)
            storage_cap[res["id"]] = round5(hall_term)

    cap_offline_h = raw.get("capOfflineH")
    if not isinstance(cap_offline_h, int) or isinstance(cap_offline_h, bool):
        cap_offline_h = OFFLINE_CAP_SEG1_HOURS

    qs = raw.get("queueSlots")
    if not isinstance(qs, dict):
        base = ((content or {}).get("fortress") or {}).get("queueSlots", {}).get("base", 0)
        qs = {"base": base, "paidExt": 0, "monthlyCard": 0, "total": base}
    else:
        base = qs.get("base", 0)
        paid_ext = qs.get("paidExt", 0)
        monthly_card = qs.get("monthlyCard", 0)
        total = qs.get("total", base + paid_ext + monthly_card)
        qs = {"base": base, "paidExt": paid_ext,
              "monthlyCard": monthly_card, "total": total}

    tech = raw.get("tech")
    if not isinstance(tech, dict):
        tech = {"done": [], "researching": []}
    else:
        tech = {"done": list(tech.get("done") or []),
                "researching": list(tech.get("researching") or [])}

    stamina = raw.get("stamina")
    if not isinstance(stamina, dict):
        stamina = {"current": 0, "lastRegenAt": last_settled_at, "cards": {}}

    # 键序与 create_default_offline_snapshot 一致：两份快照 diff 时是"同一副骨架"
    return {
        "fortress": {"level": level, "version": version,
                     "lastSettledAt": last_settled_at},
        "storageCap": dict(storage_cap),
        "capOfflineH": cap_offline_h,
        "queueSlots": qs,
        "resources": dict(resources),
        "stamina": stamina,
        "buildings": buildings,
        "buildQueue": list(build_queue),
        "tech": tech,
    }


def _main(argv=None):
    """CLI（qa 双语言对拍用）：stdout 输出快照 JSON，零其他打印。

    用法：python default_snapshot.py [--content <fortress_content.json>] [--now <毫秒>]
      --content 缺省 = <项目根>/assets/resources/fortress/fortress_content.json
      --now     缺省 = 当前 epoch 毫秒；对拍时两语言传同一值可消去 lastSettledAt
                时间字段（qa 逐字段 diff 全等）
    """
    import argparse
    import json
    import sys
    argv = list(sys.argv[1:] if argv is None else argv)
    root = Path(__file__).resolve().parents[3]
    ap = argparse.ArgumentParser(description="离线默认快照 JSON 输出（qa 对拍用）")
    ap.add_argument("--content", default=str(
        root / "assets" / "resources" / "fortress" / "fortress_content.json"),
        help="fortress_content.json 路径")
    ap.add_argument("--now", type=int, default=None, metavar="毫秒",
                    help="注入固定 lastSettledAt（epoch ms），缺省取当前时间")
    args = ap.parse_args(argv)  # --help 直接 SystemExit(0)
    content = json.loads(Path(args.content).read_text(encoding="utf-8"))
    print(json.dumps(create_default_offline_snapshot(content, now_ms=args.now),
                     ensure_ascii=False, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    raise SystemExit(_main())
