# -*- coding: utf-8 -*-
"""Python 版 ContentValidator（03 §G.2 全部规则，零第三方依赖）。

服务端启动时用它对 fortress_content.json 做 fail-fast 校验（03 §G.3）；
validate_content 返回错误字符串列表，空列表 = 通过。
规则集与 FortressContracts.ts 的 FortressContent 结构、03 §F.2 属性白名单对齐。
"""
import json
from pathlib import Path

SAFE_INT_MAX = 2 ** 53 - 1

# F.2 属性 ID 白名单：五维 + 全局输出/承伤/受疗 + 抗性/分通道（六通道）
_CHANNELS = ("physical", "holy", "fire", "blood", "abyss", "bone")
_ALLOWED_PROPERTY_IDS = frozenset(
    {"stat.maxHp", "stat.atk", "stat.def", "stat.matk", "stat.mdef",
     "damage.outgoing", "damage.incoming", "heal.received"}
    | {f"resist.{c}" for c in _CHANNELS}
    | {f"damage.outgoing.{c}" for c in _CHANNELS}
    | {f"damage.incoming.{c}" for c in _CHANNELS}
)
# F.2 默认排除清单
_FORBIDDEN_EXACT = frozenset({"stat.moveRange", "stat.actionCount", "stat.moveCount"})
_FORBIDDEN_PREFIXES = ("control.resist.", "capability.")
_ALLOWED_OPERATIONS = frozenset({"add_flat", "add_percent_bp"})


def _is_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def _is_safe_int(v):
    # 与 TS Number.isSafeInteger 对齐
    return _is_int(v) and -SAFE_INT_MAX <= v <= SAFE_INT_MAX


def _is_pos_int(v):
    return _is_safe_int(v) and v > 0


def _is_nonzero_int(v):
    return _is_safe_int(v) and v != 0


def _is_pos_rate(v):
    """产出率（点/小时）：正且有限。02 §3.1 的 69.12 / 421.92 带两位小数，
    沿用「正整数」会把这些级判非法、整张表进不来；上界仍取 safe integer 量级挡脏值。"""
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return False
    if v != v or v in (float("inf"), float("-inf")):
        return False
    return 0 < v <= SAFE_INT_MAX


def _is_nonneg_number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 0


def _check_modifier(m, where):
    """规则 6：propertyId 白名单、operation 枚举、value 非零整数。"""
    if not isinstance(m, dict):
        return [f"规则6: {where} 的 modifier 必须是对象"]
    errs = []
    pid = m.get("propertyId")
    op = m.get("operation")
    val = m.get("value")
    forbidden = pid in _FORBIDDEN_EXACT or (
        isinstance(pid, str) and pid.startswith(_FORBIDDEN_PREFIXES))
    if not isinstance(pid, str) or pid not in _ALLOWED_PROPERTY_IDS or forbidden:
        errs.append(f"规则6: {where}.propertyId '{pid}' 不在 F.2 白名单内")
    if op not in _ALLOWED_OPERATIONS:
        errs.append(f"规则6: {where}.operation 仅允许 add_flat / add_percent_bp")
    if not _is_nonzero_int(val):
        errs.append(f"规则6: {where}.value 必须为非零整数")
    return errs


def _check_cycle(buildings, nodes, ref_ids):
    """规则 5：unlockRequires.buildingId / requires 建图，DFS 三色检测成环（拓扑排序）。"""
    deps = {rid: set() for rid in ref_ids if isinstance(rid, str)}
    for b in buildings:
        if not isinstance(b, dict):
            continue
        bid = b.get("id")
        ur = b.get("unlockRequires")
        if isinstance(ur, dict) and bid in deps:
            ref = ur.get("buildingId")
            if isinstance(ref, str) and ref in deps:
                deps[bid].add(ref)
    for n in nodes:
        if not isinstance(n, dict):
            continue
        nid = n.get("id")
        if nid not in deps:
            continue
        req = n.get("requires")
        if isinstance(req, list):
            for ref in req:
                if isinstance(ref, str) and ref in deps:
                    deps[nid].add(ref)

    WHITE, GRAY, BLACK = 0, 1, 2
    color = {rid: WHITE for rid in deps}

    def visit(node):
        if color.get(node) == GRAY:
            return True
        if color.get(node) == BLACK:
            return False
        color[node] = GRAY
        for d in deps.get(node, ()):
            if visit(d):
                return True
        color[node] = BLACK
        return False

    for rid in deps:
        if visit(rid):
            return ["规则5: unlockRequires / requires 依赖成环（拓扑排序检测失败）"]
    return []


def validate_content(raw):
    """返回错误列表，空列表表示内容表通过全部 03 §G.2 规则。"""
    errors = []
    if not isinstance(raw, dict):
        return ["内容表顶层必须是对象"]

    # ── 规则 1：version 正整数；resources id 唯一；buildings/tech.nodes id 全局唯一且不与 resources 重名 ──
    if not _is_pos_int(raw.get("version")):
        errors.append("规则1: version 必须是正整数")

    resources = raw.get("resources")
    if not isinstance(resources, list):
        errors.append("规则1: resources 必须是数组")
        resources = []
    res_ids = []
    for i, r in enumerate(resources):
        if not isinstance(r, dict) or not isinstance(r.get("id"), str) or not r.get("id"):
            errors.append(f"规则1: resources[{i}].id 缺失或非字符串")
            continue
        res_ids.append(r["id"])
    if len(res_ids) != len(set(res_ids)):
        errors.append("规则1: resources id 不唯一")

    buildings = raw.get("buildings")
    if not isinstance(buildings, list):
        errors.append("规则1: buildings 必须是数组")
        buildings = []
    tech = raw.get("tech")
    if not isinstance(tech, dict):
        errors.append("规则1: tech 必须是对象")
        tech = {}
    nodes = tech.get("nodes")
    if not isinstance(nodes, list):
        errors.append("规则1: tech.nodes 必须是数组")
        nodes = []

    building_ids = [b.get("id") for b in buildings if isinstance(b, dict)]
    node_ids = [n.get("id") for n in nodes if isinstance(n, dict)]
    global_ids = building_ids + node_ids
    if len(global_ids) != len(set(global_ids)):
        errors.append("规则1: buildings 与 tech.nodes 的 id 必须全局唯一")
    if set(global_ids) & set(res_ids):
        errors.append("规则1: buildings/tech.nodes 的 id 不得与 resources 重名")

    res_set = set(res_ids)
    ref_ids = set(building_ids) | set(node_ids)

    # ── 规则 7：resources capBase / capIncPerKeepLevel >= 0 ──
    for i, r in enumerate(resources):
        if not isinstance(r, dict):
            continue
        for key in ("capBase", "capIncPerKeepLevel"):
            if not _is_nonneg_number(r.get(key)):
                errors.append(f"规则7: resources[{i}].{key} 必须 >= 0")

    # ── 规则 8：queueSlots base>=1、paidExtMax/monthlyCardBonus>=0；buildingSlots 严格升序 ──
    fortress = raw.get("fortress")
    if not isinstance(fortress, dict):
        errors.append("规则8: fortress 必须是对象")
        fortress = {}
    qs = fortress.get("queueSlots")
    if not isinstance(qs, dict):
        errors.append("规则8: fortress.queueSlots 必须是对象")
    else:
        if not _is_pos_int(qs.get("base")):
            errors.append("规则8: queueSlots.base 必须 >= 1")
        if not _is_nonneg_number(qs.get("paidExtMax")):
            errors.append("规则8: queueSlots.paidExtMax 必须 >= 0")
        if not _is_nonneg_number(qs.get("monthlyCardBonus")):
            errors.append("规则8: queueSlots.monthlyCardBonus 必须 >= 0")
    bslots = fortress.get("buildingSlots")
    if not isinstance(bslots, list):
        errors.append("规则8: fortress.buildingSlots 必须是数组")
    else:
        prev = None
        for i, item in enumerate(bslots):
            if not isinstance(item, dict) or not _is_pos_int(item.get("keepLevel")) or not _is_pos_int(item.get("slots")):
                errors.append(f"规则8: buildingSlots[{i}] 的 keepLevel/slots 必须是正整数")
                continue
            kl = item["keepLevel"]
            if prev is not None and kl <= prev:
                errors.append(f"规则8: buildingSlots 必须按 keepLevel 严格升序（索引 {i}）")
            prev = kl

    # 建筑 maxLevel 索引（2B 的科技建筑资格要用：RE02 Lv10 / PR05 Lv10）
    building_max = {}
    for b in buildings:
        if isinstance(b, dict) and isinstance(b.get("id"), str) and _is_pos_int(b.get("maxLevel")):
            building_max[b["id"]] = b["maxLevel"]

    # ── 规则 9（前半）：researchSlotsByLibraryLevel 按 libraryLevel 严格升序、slots>=1 ──
    rsll = tech.get("researchSlotsByLibraryLevel")
    if not isinstance(rsll, list) or not rsll:
        errors.append("规则9: tech.researchSlotsByLibraryLevel 必须是非空数组")
    else:
        prev = None
        for i, item in enumerate(rsll):
            if not isinstance(item, dict) or not _is_pos_int(item.get("libraryLevel")) or not _is_pos_int(item.get("slots")):
                errors.append(f"规则9: researchSlotsByLibraryLevel[{i}] 的 libraryLevel/slots 必须是正整数")
                continue
            ll = item["libraryLevel"]
            if prev is not None and ll <= prev:
                errors.append(f"规则9: researchSlotsByLibraryLevel 必须按 libraryLevel 严格升序（索引 {i}）")
            prev = ll

    # ── 规则 13（2B 补强）：tierUnlock（层级 → 图书馆等级，01 §4.1）──
    tier_unlock = tech.get("tierUnlock")
    tier_levels = {}
    if not isinstance(tier_unlock, list) or not tier_unlock:
        errors.append("规则13: tech.tierUnlock 必须是非空数组（层级解锁表）")
    else:
        prev_tier = None
        prev_ll = None
        for i, item in enumerate(tier_unlock):
            if not isinstance(item, dict) or not _is_pos_int(item.get("tier")) or not _is_pos_int(item.get("libraryLevel")):
                errors.append(f"规则13: tierUnlock[{i}] 的 tier/libraryLevel 必须是正整数")
                continue
            if prev_tier is not None and item["tier"] <= prev_tier:
                errors.append(f"规则13: tierUnlock 必须按 tier 严格升序（索引 {i}）")
            if prev_ll is not None and item["libraryLevel"] <= prev_ll:
                errors.append(f"规则13: tierUnlock 必须按 libraryLevel 严格升序（索引 {i}）")
            prev_tier, prev_ll = item["tier"], item["libraryLevel"]
            tier_levels[item["tier"]] = item["libraryLevel"]
        lib_max = building_max.get("RE01")
        if lib_max is None:
            errors.append("规则13: 内容表缺少图书馆 RE01（科技层级与研位的唯一裁决者）")
        else:
            for t in sorted(tier_levels):
                if tier_levels[t] > lib_max:
                    errors.append(f"规则13: T{t} 需要图书馆 Lv{tier_levels[t]}，超过 RE01 的 maxLevel={lib_max}")
        if tier_levels and sorted(tier_levels) != list(range(1, len(tier_levels) + 1)):
            errors.append("规则13: tierUnlock 的 tier 必须从 1 起连续（否则中间层永远开不了）")

    trees = tech.get("trees")
    tree_ids = set()
    if isinstance(trees, list):
        for t in trees:
            if isinstance(t, dict) and isinstance(t.get("id"), str):
                tree_ids.add(t["id"])

    # ── 规则 2/3/4/5/6：逐建筑 ──
    for bi, b in enumerate(buildings):
        if not isinstance(b, dict):
            errors.append(f"规则2: buildings[{bi}] 必须是对象")
            continue
        max_level = b.get("maxLevel")
        if not _is_pos_int(max_level):
            errors.append(f"规则2: buildings[{bi}].maxLevel 必须是正整数")
            continue
        levels = b.get("levels")
        if not isinstance(levels, list):
            errors.append(f"规则2: buildings[{bi}].levels 必须是数组")
            continue
        seen = [lv.get("level") for lv in levels if isinstance(lv, dict)]
        if not seen or not all(_is_pos_int(x) for x in seen):
            errors.append(f"规则2: buildings[{bi}].levels 每级 level 必须是正整数")
        elif not (len(seen) == max_level and len(set(seen)) == max_level
                  and min(seen) == 1 and max(seen) == max_level):
            errors.append(f"规则2: buildings[{bi}].levels 必须为 1..{max_level} 连续无缺口")

        for lv in levels:
            if not isinstance(lv, dict):
                continue
            level = lv.get("level")
            # 规则 2：Lv1 可省 cost/buildDurationSec；Lv>=2 必填
            if _is_int(level) and level >= 2:
                if not isinstance(lv.get("cost"), dict):
                    errors.append(f"规则2: buildings[{bi}] Lv{level} 必须填 cost")
                if not _is_pos_int(lv.get("buildDurationSec")):
                    errors.append(f"规则2/4: buildings[{bi}] Lv{level} 必须填 buildDurationSec 且 > 0")
            elif "buildDurationSec" in lv and not _is_pos_int(lv["buildDurationSec"]):
                errors.append(f"规则4: buildings[{bi}] Lv1 的 buildDurationSec 若填写必须 > 0")
            # 规则 3：cost / produces 的 resource id 存在；cost 为正整数，produces 为正有限数
            #（02 §3.1 的产出率带两位小数——用「正整数」会误杀 Lv2 起的每一级）
            for field in ("cost", "produces"):
                val = lv.get(field)
                if val is None:
                    continue
                if not isinstance(val, dict):
                    errors.append(f"规则3: buildings[{bi}] Lv{level}.{field} 必须是对象")
                    continue
                for rid, amount in val.items():
                    if rid not in res_set:
                        errors.append(f"规则3: buildings[{bi}] Lv{level}.{field} 引用了不存在的资源 id '{rid}'")
                    ok_amount = _is_pos_int(amount) if field == "cost" else _is_pos_rate(amount)
                    if not ok_amount:
                        errors.append(
                            f"规则3: buildings[{bi}] Lv{level}.{field}['{rid}'] 必须为"
                            + ("正整数" if field == "cost" else "正数"))
            # 规则 6：bonus.modifiers
            bonus = lv.get("bonus")
            if isinstance(bonus, dict):
                mods = bonus.get("modifiers") or []
                if not isinstance(mods, list):
                    errors.append(f"规则6: buildings[{bi}] Lv{level}.bonus.modifiers 必须是数组")
                else:
                    for m in mods:
                        errors.extend(_check_modifier(m, f"buildings[{bi}] Lv{level}"))

        # 规则 5：unlockRequires 引用
        ur = b.get("unlockRequires")
        if isinstance(ur, dict):
            if isinstance(ur.get("buildingId"), str) and ur["buildingId"] not in ref_ids:
                errors.append(f"规则5: buildings[{bi}].unlockRequires.buildingId 引用不存在")
            if "level" in ur and not _is_pos_int(ur["level"]):
                errors.append(f"规则5: buildings[{bi}].unlockRequires.level 必须为正整数")

    # ── 规则 3/4/5/6/9：逐科技节点 ──
    for ni, n in enumerate(nodes):
        if not isinstance(n, dict):
            errors.append(f"规则3: tech.nodes[{ni}] 必须是对象")
            continue
        # 规则 4
        if not _is_pos_int(n.get("researchDurationSec")):
            errors.append(f"规则4: tech.nodes[{ni}].researchDurationSec 必须 > 0")
        # 规则 3
        cost = n.get("cost")
        if not isinstance(cost, dict):
            errors.append(f"规则3: tech.nodes[{ni}].cost 必须是对象")
        else:
            for rid, amount in cost.items():
                if rid not in res_set:
                    errors.append(f"规则3: tech.nodes[{ni}].cost 引用了不存在的资源 id '{rid}'")
                if not _is_pos_int(amount):
                    errors.append(f"规则3: tech.nodes[{ni}].cost['{rid}'] 必须为正整数")
        # 规则 13（2B）：面板文案与层级（面板不拼中文，缺 name/effect 就只能显示 id）
        if not isinstance(n.get("name"), str) or not n["name"].strip():
            errors.append(f"规则13: tech.nodes[{ni}].name 必须是非空字符串（面板显示名）")
        if not isinstance(n.get("effect"), str) or not n["effect"].strip():
            errors.append(f"规则13: tech.nodes[{ni}].effect 必须是非空字符串（面板效果文案）")
        if not _is_pos_int(n.get("tier")):
            errors.append(f"规则13: tech.nodes[{ni}].tier 必须是正整数")
        elif tier_levels and n["tier"] not in tier_levels:
            errors.append(f"规则13: tech.nodes[{ni}].tier={n['tier']} 没有对应的 tierUnlock 解锁等级")
        # 规则 5/9（2B）：建筑资格（01 §4.1 黯蚀实验室 / EF-09 炼金花园）
        rb = n.get("requiresBuilding")
        if rb is not None:
            if (not isinstance(rb, dict) or not isinstance(rb.get("buildingId"), str)
                    or not _is_pos_int(rb.get("level"))):
                errors.append(f"规则13: tech.nodes[{ni}].requiresBuilding 形状非法（需 buildingId + 正整数 level）")
            else:
                bmax = building_max.get(rb["buildingId"])
                if bmax is None:
                    errors.append(f"规则13: tech.nodes[{ni}].requiresBuilding 引用不存在的建筑 '{rb['buildingId']}'")
                elif rb["level"] > bmax:
                    errors.append(
                        f"规则13: tech.nodes[{ni}].requiresBuilding.level={rb['level']} "
                        f"超过 {rb['buildingId']} 的 maxLevel={bmax}（该科技永远研不了）")
        # 规则 5：requires 引用
        requires = n.get("requires")
        if requires is None:
            requires = []
        if not isinstance(requires, list):
            errors.append(f"规则5: tech.nodes[{ni}].requires 必须是数组")
            requires = []
        for rid in requires:
            if not isinstance(rid, str) or rid not in ref_ids:
                errors.append(f"规则5: tech.nodes[{ni}].requires 引用了不存在的 id '{rid}'")
        if isinstance(n.get("tree"), str) and tree_ids and n["tree"] not in tree_ids:
            errors.append(f"规则5: tech.nodes[{ni}].tree 引用了不存在的树 '{n['tree']}'")
        # 规则 9（后半）：productionBonus.resourceIds 非空且存在，percentBp 非零整数
        pb = n.get("productionBonus")
        if pb is not None:
            if not isinstance(pb, list):
                errors.append(f"规则9: tech.nodes[{ni}].productionBonus 必须是数组")
            else:
                for pi, item in enumerate(pb):
                    if not isinstance(item, dict):
                        errors.append(f"规则9: productionBonus[{pi}] 必须是对象")
                        continue
                    rids = item.get("resourceIds")
                    if not isinstance(rids, list) or len(rids) == 0:
                        errors.append(f"规则9: productionBonus[{pi}].resourceIds 必须非空")
                    else:
                        for rid in rids:
                            if rid not in res_set:
                                errors.append(f"规则9: productionBonus[{pi}].resourceIds 引用了不存在的资源 '{rid}'")
                    if not _is_nonzero_int(item.get("percentBp")):
                        errors.append(f"规则9: productionBonus[{pi}].percentBp 必须为非零整数")
        # 规则 6：modifiers
        mods = n.get("modifiers") or []
        if not isinstance(mods, list):
            errors.append(f"规则6: tech.nodes[{ni}].modifiers 必须是数组")
        else:
            for m in mods:
                errors.extend(_check_modifier(m, f"tech.nodes[{ni}]"))

    # 规则 5：拓扑排序检测环
    errors.extend(_check_cycle(buildings, nodes, ref_ids))

    # ── 规则 10：cancel ──
    cancel = raw.get("cancel")
    if not isinstance(cancel, dict):
        errors.append("规则10: cancel 必须是对象")
    else:
        full = cancel.get("refundFullBp")
        partial = cancel.get("refundPartialBp")
        window = cancel.get("fullWindowSec")
        if not _is_nonneg_number(window):
            errors.append("规则10: cancel.fullWindowSec 必须 >= 0")
        if not _is_pos_int(full) or not _is_pos_int(partial):
            errors.append("规则10: cancel.refundFullBp / refundPartialBp 必须为正整数")
        else:
            if not (full >= partial > 0):
                errors.append("规则10: 必须满足 refundFullBp >= refundPartialBp > 0")
            if full > 10000 or partial > 10000:
                errors.append("规则10: refundFullBp / refundPartialBp 必须 <= 10000")

    # ── 规则 11：stamina（S3.5）。与 TS 端 FortressContent.isStaminaBlock 同口径：
    #    回复间隔 / 基础上限为正整数、卡加成为非负整数、cards 为非空字符串数组。
    #    体力是顶栏常显值，宁可不启动也不显示 0/0 —— 故缺失即判非法。
    stamina = raw.get("stamina")
    if not isinstance(stamina, dict):
        errors.append("规则11: stamina 必须是对象")
    else:
        if not _is_pos_int(stamina.get("regenSecPerPoint")):
            errors.append("规则11: stamina.regenSecPerPoint 必须为正整数")
        if not _is_pos_int(stamina.get("capBase")):
            errors.append("规则11: stamina.capBase 必须为正整数")
        bonus = stamina.get("capBonusPerCard")
        if not _is_safe_int(bonus) or bonus < 0:
            errors.append("规则11: stamina.capBonusPerCard 必须为非负整数")
        cards = stamina.get("cards")
        if not (isinstance(cards, list) and cards
                and all(isinstance(c, str) for c in cards)):
            errors.append("规则11: stamina.cards 必须为非空字符串数组")
        uses = stamina.get("uses")
        if uses is not None and not (isinstance(uses, list)
                                     and all(isinstance(u, str) for u in uses)):
            errors.append("规则11: stamina.uses 若存在必须为字符串数组")
        # S3.5 追加：消耗口径（与 TS 端 isStaminaCost 同口径）。单场 5 / 遗物 3 /
        # 开战即扣 / 失败不返还；遗物价比基础价贵属数据写反，直接判非法。
        cost = stamina.get("cost")
        if not isinstance(cost, dict):
            errors.append("规则11: stamina.cost 必须是对象")
        else:
            pb = cost.get("perBattle")
            pbr = cost.get("perBattleWithRelic")
            if not _is_pos_int(pb):
                errors.append("规则11: stamina.cost.perBattle 必须为正整数")
            if not _is_pos_int(pbr):
                errors.append("规则11: stamina.cost.perBattleWithRelic 必须为正整数")
            if _is_pos_int(pb) and _is_pos_int(pbr) and pbr > pb:
                errors.append("规则11: stamina.cost.perBattleWithRelic 不得大于 perBattle"
                              "（遗物只能减费，写反会让有遗物更亏）")
            for flag in ("chargeAtStart", "refundOnFailure"):
                if not isinstance(cost.get(flag), bool):
                    errors.append("规则11: stamina.cost." + flag + " 必须为布尔")
        # S3.5 追加：补充口径（与 TS 端 isStaminaReplenish 同口径）。用户裁定
        # 「不足时可用购买货币、物品补充」——两类渠道都必须存在，缺一类即判非法；
        # amount 允许为 null（M4 商城/背包才定价），但不允许 0 / 负数（0 点渠道等于不补）。
        rep = stamina.get("replenish")
        if not isinstance(rep, dict):
            errors.append("规则11: stamina.replenish 必须是对象")
        else:
            if not isinstance(rep.get("enabled"), bool):
                errors.append("规则11: stamina.replenish.enabled 必须为布尔")
            channels = rep.get("channels")
            if not (isinstance(channels, list) and channels):
                errors.append("规则11: stamina.replenish.channels 必须为非空数组")
            else:
                kinds, keys = set(), set()
                for idx, ch in enumerate(channels):
                    if not isinstance(ch, dict):
                        errors.append(f"规则11: stamina.replenish.channels[{idx}] 必须是对象")
                        continue
                    key = ch.get("key")
                    if not (isinstance(key, str) and key):
                        errors.append(f"规则11: stamina.replenish.channels[{idx}].key 必须为非空字符串")
                    elif key in keys:
                        errors.append(f"规则11: stamina.replenish.channels 渠道键重复: {key}")
                    else:
                        keys.add(key)
                    label = ch.get("label")
                    if not (isinstance(label, str) and label):
                        errors.append(f"规则11: stamina.replenish.channels[{idx}].label 必须为非空字符串")
                    kind = ch.get("kind")
                    if kind not in ("currency", "item"):
                        errors.append(f"规则11: stamina.replenish.channels[{idx}].kind 只能是 currency / item")
                    else:
                        kinds.add(kind)
                    amount = ch.get("amount")
                    if amount is not None and not _is_pos_int(amount):
                        errors.append(f"规则11: stamina.replenish.channels[{idx}].amount 只能是 null 或正整数")
                for need in ("currency", "item"):
                    if need not in kinds:
                        errors.append(f"规则11: stamina.replenish 缺 {need} 渠道（货币 / 物品两类均需保留）")

    # ── 规则 12：产出率曲线与基线（M2-2A）。与 TS 端 isFortressBlock / isPositiveRateRecord 同口径。
    #    曲线缺失即判非法：生产建筑要么零产出、要么在别处再写一套公式——两种都是"数字看起来对"的坑。
    curve = fortress.get("productionCurve")
    if not isinstance(curve, dict):
        errors.append("规则12: fortress.productionCurve 必须是对象")
    else:
        if not _is_pos_int(curve.get("constantBp")):
            errors.append("规则12: productionCurve.constantBp 必须为 > 0 的整数")
        for key in ("linearBp", "quadraticBp"):
            if not _is_safe_int(curve.get(key)):
                errors.append(f"规则12: productionCurve.{key} 必须为整数")
    for bi, b in enumerate(buildings):
        if not isinstance(b, dict):
            continue
        prod = b.get("production")
        if prod is None:
            continue
        if not isinstance(prod, dict) or not prod:
            errors.append(f"规则12: buildings[{bi}].production 必须是非空对象")
            continue
        for rid, rate in prod.items():
            if rid not in res_set:
                errors.append(f"规则12: buildings[{bi}].production 引用了不存在的资源 id '{rid}'")
            if not _is_pos_rate(rate):
                errors.append(f"规则12: buildings[{bi}].production['{rid}'] 必须为正数")

    # accelerate 段 M3+ 才启用；M0 骨架不写、不校验
    # （04 §2.4b 正文 freeAcceleratePerDay 与内容块 freePerDay 键名冲突尚未裁定）。
    return errors


def validate_build_unlock_levels(content_raw, hotspots_raw):
    """规则 8（S2 派工说明 §2.4，跨文件三源一致性，S1 9/16 冲突事故的制度化堵漏）：

    hotspots.json 的 buildings[].firstUnlockLevel ↔ fortress_content.json 的
    buildings[].unlockRequires.fortressLevel 逐栋相等。
    缺栋（任一侧有而另一侧无）/ 值不等都报错，错误信息含建筑 id 与两个值。
    """
    errors = []
    content_map = {}
    for b in content_raw.get("buildings") or []:
        if isinstance(b, dict) and isinstance(b.get("id"), str):
            ur = b.get("unlockRequires")
            content_map[b["id"]] = ur.get("fortressLevel") if isinstance(ur, dict) else None
    hotspot_map = {}
    for region in hotspots_raw.get("regions") or []:
        for b in (region or {}).get("buildings") or []:
            if isinstance(b, dict) and isinstance(b.get("id"), str):
                hotspot_map[b["id"]] = b.get("firstUnlockLevel")

    for bid in sorted(set(content_map) | set(hotspot_map)):
        if bid not in hotspot_map:
            errors.append(f"规则8: 建筑 '{bid}' 在 fortress_content 存在但 hotspots.json 缺栋")
            continue
        if bid not in content_map:
            errors.append(f"规则8: 建筑 '{bid}' 在 hotspots.json 存在但 fortress_content.json 缺栋")
            continue
        h_val, c_val = hotspot_map[bid], content_map[bid]
        if h_val != c_val:
            errors.append(
                f"规则8: 建筑 '{bid}' 解锁等级不一致: "
                f"hotspots.firstUnlockLevel={h_val} != fortress_content.unlockRequires.fortressLevel={c_val}")
    return errors


def validate_unlock_consistency(hotspots_path, content_path):
    """规则 8 的文件路径入口（qa 对接用）：读两个文件后逐栋比对。

    参数顺序沿用 qa 契约：hotspots_path 在前、content_path 在后。
    返回错误字符串列表，空列表 = 通过。
    """
    content_raw = json.loads(Path(content_path).read_text(encoding="utf-8"))
    hotspots_raw = json.loads(Path(hotspots_path).read_text(encoding="utf-8"))
    return validate_build_unlock_levels(content_raw, hotspots_raw)


def expand_production(raw):
    """把 `fortress.productionCurve` + `buildings[].production` 摊到 `levels[].produces`。

    口径唯一来源 02 §3.1：`rate = base × K(Lv) / 10000`，
    `K(Lv) = constantBp + linearBp×(Lv−1) + quadraticBp×(Lv−1)²`。

    两个实现纪律（与 TS `FortressContent.expandProduces` 逐条同口径，位级一致）：
      ① **先整数乘、后除 10000**：`base * kbp` 是精确整数，除一次得到正确舍入的 double；
         写成 `base * (kbp / 10000)` 会先丢精度，TS/Python 可能差 1 ulp → 结算逐字段对拍变红。
      ② 只造必要的新对象：无 `production` 的建筑原样返回，不改入参 content
         （authority / dev_server 会复用同一份 content 引用）。

    曲线缺失或形状非法时**原样返回**（缺字段不猜）——那种情况 `validate_content` 已经报了规则 12，
    这里再抛异常只会把"数据错"伪装成"代码崩"。
    """
    curve = (raw.get("fortress") or {}).get("productionCurve")
    if not isinstance(curve, dict):
        return raw
    c, lin, quad = curve.get("constantBp"), curve.get("linearBp"), curve.get("quadraticBp")
    if not (_is_int(c) and _is_int(lin) and _is_int(quad)):
        return raw

    buildings = raw.get("buildings") or []
    expanded = []
    changed = False
    for b in buildings:
        prod = b.get("production") if isinstance(b, dict) else None
        if not isinstance(prod, dict) or not prod:
            expanded.append(b)
            continue
        changed = True
        levels = []
        for lv in b.get("levels") or []:
            n = lv["level"] - 1
            kbp = c + lin * n + quad * n * n
            new_lv = dict(lv)
            new_lv["produces"] = {rid: base * kbp / 10000.0 for rid, base in prod.items()}
            levels.append(new_lv)
        nb = dict(b)
        nb["levels"] = levels
        expanded.append(nb)
    if not changed:
        return raw
    out = dict(raw)
    out["buildings"] = expanded
    return out


def load_and_validate(path, hotspots_path=None):
    """读取并校验内容表；文件/JSON/规则任一失败都抛异常（供 dev_server fail-fast 使用）。

    hotspots_path 可选：传入时追加规则 8 跨文件校验
    （hotspots.firstUnlockLevel ↔ content.unlockRequires.fortressLevel 逐栋相等）。
    """
    p = Path(path)
    raw = json.loads(p.read_text(encoding="utf-8"))
    errors = validate_content(raw)
    if hotspots_path is not None:
        hotspots = json.loads(Path(hotspots_path).read_text(encoding="utf-8"))
        errors.extend(validate_build_unlock_levels(raw, hotspots))
    if errors:
        raise ValueError("fortress_content.json 校验失败:\n  - " + "\n  - ".join(errors))
    # 校验通过后再展开产出率：非法表不该走到这一步（展开会把错误数据算成"看起来正常"的数）
    return expand_production(raw)
