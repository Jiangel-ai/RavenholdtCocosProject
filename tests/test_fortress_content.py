# -*- coding: utf-8 -*-
"""server 线 CI 断言（tests/test_fortress_content.py，agent-server 独占；规则 8 断言由 agent-qa 增补，S2-D）。

覆盖：内容表校验 / 16 栋 id 对齐 hotspots / golden 7 条点名 + expect 与 Python 公式现算一致 /
MySQL 与 SQLite DDL 表名-列名集合一致 / dev_server 启动与 9 条端点路由 /
客户端（除 FortressContracts.ts）零 ACCELERATE 引用 /
规则 8：hotspots.firstUnlockLevel ↔ fortress_content.unlockRequires.fortressLevel 逐栋相等
（S1 的 9/16 冲突事故制度化堵漏，v3.0.3 裁定值点名）。
零第三方依赖（pytest 除外），只用 Python 标准库。
"""
import copy
import importlib.util
import json
import math
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTENT = ROOT / "assets" / "resources" / "fortress" / "fortress_content.json"
HOTSPOTS = ROOT / "assets" / "resources" / "fortress" / "hotspots.json"
VALIDATOR = ROOT / "server" / "src" / "fortress" / "content_validator.py"
DEV_SERVER = ROOT / "server" / "src" / "fortress" / "dev_server.py"
GOLDEN = ROOT / "server" / "fixtures" / "golden_v1.json"
SCHEMA = ROOT / "server" / "src" / "db" / "schema.sql"
SQLITE_SCHEMA = ROOT / "server" / "src" / "db" / "sqlite_schema.sql"
CONTRACTS = ROOT / "assets" / "scripts" / "Fortress" / "FortressContracts.ts"

# 04 §5 覆盖清单，评审逐条点名（不许只断言 len==7）
GOLDEN_IDS = [
    "overflow", "cap", "rounding", "remain_zero",
    "remain_negative", "cross_day", "concurrent_claim",
]


def _load(name, path):
    """按文件路径加载模块（不改 pytest 自身的 import 语义）。"""
    spec = importlib.util.spec_from_file_location(name, str(path))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _parse_ddl(path):
    """正则解析 CREATE TABLE，返回 {表名: [列名]}；忽略约束行/注释行。"""
    txt = path.read_text(encoding="utf-8")
    tables = {}
    for m in re.finditer(
            r"CREATE TABLE\s+(\w+)\s*\((.*?)\)\s*(?:ENGINE=[^;]*)?;", txt, re.S):
        name, body = m.group(1), m.group(2)
        cols = []
        for line in body.splitlines():
            s = line.strip()
            if not s or s.startswith("--"):
                continue
            first = s.split()[0]
            if first.upper() in {"PRIMARY", "UNIQUE", "KEY", "CONSTRAINT",
                                 "CHECK", "FOREIGN", "INDEX"}:
                continue
            cols.append(first)
        tables[name] = cols
    return tables


def _expected(inp):
    """S1 §2.1.1 公式的**独立**复现（不复用 generate_golden，防 golden 被手改坏）。"""
    elapsed = min(max(inp["serverNow"] - inp["lastSettledAt"], 0),
                  max(inp["capOfflineMs"], 0))
    produces = inp["produces"]
    cap = inp.get("cap", {})
    bp = inp.get("percentBp", {})
    delta, capped = {}, {}
    for r, rate in produces.items():
        raw = rate * elapsed / 3600000 * (10000 + bp.get(r, 0)) / 10000
        f = math.floor(raw)
        c = math.floor(cap.get(r, 0))
        d = min(f, c)
        delta[r] = d
        capped[r] = max(f - d, 0)
    return {"delta": delta, "capped": capped, "nextLastSettledAt": inp["serverNow"]}


# 1 ───────────────────────────────────────────────────────────────────────────
def test_content_passes_validator():
    mod = _load("content_validator_a", VALIDATOR)
    raw = json.loads(CONTENT.read_text(encoding="utf-8"))
    assert mod.validate_content(raw) == []
    assert mod.load_and_validate(str(CONTENT))["version"] == 2


def test_stamina_cost_rules_and_negative():
    """S3.5 体力消耗口径（用户 2026-11-08）：单场 5 / 遗物 3 / 开战即扣 / 失败不返还。

    负例覆盖两个方向：遗物价比基础价贵（数据写反 → 有遗物更亏）、cost 块整块缺失
    （体力是顶栏常显值，缺失宁可判非法也不显示 0/0）。
    """
    mod = _load("content_validator_stamina", VALIDATOR)
    raw = json.loads(CONTENT.read_text(encoding="utf-8"))
    cost = raw["stamina"]["cost"]
    assert cost["perBattle"] == 5, "一次战斗必须是 5 点"
    assert cost["perBattleWithRelic"] == 3, "遗物减费后必须是 3 点"
    assert cost["chargeAtStart"] is True, "必须开战即扣（失败不返还的前提）"
    assert cost["refundOnFailure"] is False, "战斗失败不返还"

    bad = copy.deepcopy(raw)
    bad["stamina"]["cost"]["perBattleWithRelic"] = 8
    errs = mod.validate_content(bad)
    assert errs and any("perBattleWithRelic" in str(e) for e in errs), \
        f"遗物价比基础价贵必须被拦下（写反会让有遗物更亏），实得 {errs}"

    missing = copy.deepcopy(raw)
    del missing["stamina"]["cost"]
    errs2 = mod.validate_content(missing)
    assert errs2 and any("stamina.cost" in str(e) for e in errs2), \
        f"stamina.cost 缺失必须判非法，实得 {errs2}"


def test_stamina_replenish_rules_and_negative():
    """S3.5 体力补充口径（用户 2026-11-08）：不足时可用购买货币 / 物品补。

    结构断言：两类渠道都在、amount 允许 null（M4 才定价）。
    负例三个方向：整块缺失、只剩货币一类（丢掉用户裁定的另一半）、
    amount = 0（"点了不补"的假渠道，比没有渠道更糟）。
    """
    mod = _load("content_validator_replenish", VALIDATOR)
    raw = json.loads(CONTENT.read_text(encoding="utf-8"))
    rep = raw["stamina"]["replenish"]
    assert rep["enabled"] is True, "补充入口必须启用（用户裁定）"
    kinds = {c["kind"] for c in rep["channels"]}
    assert kinds == {"currency", "item"}, f"货币 / 物品两类渠道都必须保留，实得 {kinds}"
    assert all(c["amount"] is None for c in rep["channels"]), \
        "本期不得凭空定价：amount 一律 null，等 M4 商城/背包给数"

    missing = copy.deepcopy(raw)
    del missing["stamina"]["replenish"]
    errs = mod.validate_content(missing)
    assert errs and any("stamina.replenish" in str(e) for e in errs), \
        f"replenish 缺失必须判非法，实得 {errs}"

    currency_only = copy.deepcopy(raw)
    currency_only["stamina"]["replenish"]["channels"] = [
        c for c in currency_only["stamina"]["replenish"]["channels"] if c["kind"] == "currency"
    ]
    errs2 = mod.validate_content(currency_only)
    assert errs2 and any("item" in str(e) for e in errs2), \
        f"缺 item 渠道必须被拦下（用户裁定包含物品补充），实得 {errs2}"

    zero = copy.deepcopy(raw)
    zero["stamina"]["replenish"]["channels"][0]["amount"] = 0
    errs3 = mod.validate_content(zero)
    assert errs3 and any("amount" in str(e) for e in errs3), \
        f"amount = 0 必须被拦下（0 点补充等于不补），实得 {errs3}"


# 2 ───────────────────────────────────────────────────────────────────────────
def test_16_buildings_match_hotspots():
    content = json.loads(CONTENT.read_text(encoding="utf-8"))
    hotspots = json.loads(HOTSPOTS.read_text(encoding="utf-8"))
    bids = [b["id"] for b in content["buildings"]]
    hids = [b["id"] for r in hotspots["regions"] for b in r["buildings"]]
    assert len(bids) == 16
    assert len(set(bids)) == 16
    assert set(bids) == set(hids)


# 3 ───────────────────────────────────────────────────────────────────────────
def test_golden_version_and_seven_named_cases():
    g = json.loads(GOLDEN.read_text(encoding="utf-8"))
    assert "version" in g and g["version"] == 1
    assert g["generatedBy"] == "server/generate_golden.py"
    assert len(g["cases"]) == 7
    ids = [c["id"] for c in g["cases"]]
    for cid in GOLDEN_IDS:  # 逐条点名存在
        assert cid in ids, f"golden 缺少 case: {cid}"
    assert set(ids) == set(GOLDEN_IDS)


# 4 ───────────────────────────────────────────────────────────────────────────
def test_golden_expect_matches_python_formula():
    g = json.loads(GOLDEN.read_text(encoding="utf-8"))
    for case in g["cases"]:
        assert case["expect"] == _expected(case["input"]), \
            f"golden case {case['id']} 的 expect 与公式现算不一致"


# 5 ───────────────────────────────────────────────────────────────────────────
def test_schema_table_and_column_consistency():
    mysql = _parse_ddl(SCHEMA)
    sqlite = _parse_ddl(SQLITE_SCHEMA)
    assert len(mysql) == 10 and len(sqlite) == 10
    assert set(mysql) == set(sqlite)  # 表名集合一致
    for table, cols in mysql.items():
        assert set(cols) == set(sqlite[table]), f"{table} 列名集合不一致"
        assert len(cols) == len(sqlite[table]), f"{table} 列数不一致"


# 6 ───────────────────────────────────────────────────────────────────────────
def test_dev_server_help_and_nine_routes():
    # --help 方式验证能启动，不占端口不退出
    r = subprocess.run([sys.executable, str(DEV_SERVER), "--help"],
                       capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, r.stderr
    mod = _load("dev_server_a", DEV_SERVER)
    assert len(mod.ENDPOINTS) == 9
    assert len(mod.ROUTE_TABLE) == 9
    # 包络字段与 code 数值常量
    env = mod.make_envelope({"x": 1})
    assert set(env) == {"code", "msg", "data", "serverTime"}
    assert env["code"] == 0 and isinstance(env["serverTime"], int)
    assert mod.ERROR_CODES["INTERNAL"] == 5000
    # 与契约 FORTRESS_ENDPOINTS 字面量一致，且 9 条都在路由表里
    ts = CONTRACTS.read_text(encoding="utf-8")
    block = re.search(r"FORTRESS_ENDPOINTS\s*=\s*\{(.*?)\}\s*as const", ts, re.S).group(1)
    contract = set(re.findall(r"'((?:GET|POST) /[^']+)'", block))
    assert len(contract) == 9
    assert set(mod.ENDPOINTS.values()) == contract
    routes = {f"{m} {p}" for (m, p) in mod.ROUTE_TABLE}
    assert routes == contract


# 7 ───────────────────────────────────────────────────────────────────────────
def test_no_accelerate_reference_in_client_ts():
    # 03 §H M1 验收⑤：除契约声明处外，客户端 Fortress/**/*.ts 零引用 ACCELERATE
    offenders = []
    for p in (ROOT / "assets" / "scripts" / "Fortress").rglob("*.ts"):
        if p.name == "FortressContracts.ts":
            continue
        txt = p.read_text(encoding="utf-8")
        if "ACCELERATE" in txt or "/fortress/queue/accelerate" in txt:
            offenders.append(str(p))
    assert offenders == [], f"客户端出现 accelerate 端点引用: {offenders}"


# 8 ───────────────────────────────────────────────────────────────────────────
# 以下三条为 S2-D（agent-qa）增补：规则 8 = hotspots.firstUnlockLevel ↔
# fortress_content.unlockRequires.fortressLevel 逐栋相等。
# 背景：S1 曾发生 9/16 栋两源不一致且各断言只看单源、无人对拍，事故由 v3.0.3
# 用户裁定收口；本组断言把「对拍」制度化——数据直查保当下，validator 正/负例
# 保 server fail-fast 真的生效。
# v3.0.3 用户裁定的 9 栋解锁等级（01 GDD §5），点名防回落到裁定前的旧错值。
RULE8_RULING = {
    "PR02": 1, "PR03": 2, "PR04": 3, "PR05": 5, "PR06": 4,
    "MI03": 6, "MI04": 8, "RE02": 10, "CM02": 7,
}


def _rule8_unlock_maps():
    """返回 (hotspots.firstUnlockLevel 映射, content.unlockRequires.fortressLevel 映射)。"""
    hotspots = json.loads(HOTSPOTS.read_text(encoding="utf-8"))
    content = json.loads(CONTENT.read_text(encoding="utf-8"))
    placed = {
        b["id"]: b["firstUnlockLevel"]
        for r in hotspots["regions"] for b in r["buildings"]
    }
    unlock = {
        b["id"]: (b.get("unlockRequires") or {}).get("fortressLevel")
        for b in content["buildings"]
    }
    return placed, unlock


def test_rule8_unlock_levels_data_consistency():
    """数据级直查（不依赖 validator 交付）：16 栋两源逐栋相等 + v3.0.3 九栋裁定值点名。"""
    placed, unlock = _rule8_unlock_maps()
    assert set(placed) == set(unlock), \
        f"两源建筑 id 集合不一致: hotspots-only={sorted(set(placed) - set(unlock))} " \
        f"content-only={sorted(set(unlock) - set(placed))}"
    for bid, lvl in sorted(placed.items()):
        assert unlock[bid] == lvl, \
            f"规则8: {bid} firstUnlockLevel={lvl} != unlockRequires.fortressLevel={unlock[bid]}"
    for bid, expected in RULE8_RULING.items():
        assert placed[bid] == expected, \
            f"v3.0.3 裁定回落: {bid} 首座解锁应为 {expected}，现为 {placed[bid]}"


def _rule8_validator_fn():
    """取 validator 的规则 8 入口（S2-C 契约函数）；未交付则 skip 并注明。"""
    import pytest
    mod = _load("content_validator_rule8", VALIDATOR)
    fn = getattr(mod, "validate_unlock_consistency", None)
    if fn is None or not callable(fn):
        pytest.skip(
            "待 server 交付规则8 API：content_validator.validate_unlock_consistency"
            "(hotspots_path, content_path) -> list[str]（S2-C，契约已同步 agent-server）")
    return fn


def test_rule8_validator_positive():
    """正例：现行三源一致数据，validator 规则 8 必须零报错。"""
    fn = _rule8_validator_fn()
    errs = fn(str(HOTSPOTS), str(CONTENT))
    assert errs == [], f"规则8 正例不应报错: {errs}"


def test_rule8_validator_negative_tampered_copy():
    """负例：篡改 RE02 firstUnlockLevel(10→9) 的临时副本必须被 validator 抓出并定位到 RE02。"""
    fn = _rule8_validator_fn()
    tmpdir = tempfile.mkdtemp(prefix="fortress_rule8_neg_")
    try:
        hotspots = json.loads(HOTSPOTS.read_text(encoding="utf-8"))
        tampered = RULE8_RULING["RE02"] - 1
        hit = False
        for r in hotspots["regions"]:
            for b in r["buildings"]:
                if b["id"] == "RE02":
                    b["firstUnlockLevel"] = tampered
                    hit = True
        assert hit, "hotspots 中找不到 RE02，负例构造失败"
        hp = Path(tmpdir) / "hotspots.json"
        cp = Path(tmpdir) / "fortress_content.json"
        hp.write_text(json.dumps(hotspots, ensure_ascii=False), encoding="utf-8")
        cp.write_text(CONTENT.read_text(encoding="utf-8"), encoding="utf-8")
        errs = fn(str(hp), str(cp))
        assert errs, \
            "规则8 负例未报错：validator 对 firstUnlockLevel↔fortressLevel 漂移失守（9/16 事故复现）"
        joined = "\n".join(str(e) for e in errs)
        assert "RE02" in joined, f"规则8 报错未定位到被篡改建筑 RE02: {errs}"
        assert "10" in joined, f"规则8 报错应给出期望值 10: {errs}"
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)  # 测完即删临时篡改副本


# ─────────────────────────────────────────────────────────────────────────────
# 以下两条为 S3-D（agent-qa）增补：跨语言权威口径的"同序"与"留痕"。
# 背景：S2 的教训是两线各自镜像文件、无人对拍实现；S3 让 TS/Python 双权威逐条同序同值，
# 这两条断言就是"顺序"与"公式口径"两侧的制度化留存。
# ─────────────────────────────────────────────────────────────────────────────

AUTHORITY_PY = ROOT / "server" / "src" / "fortress" / "authority.py"
AUTHORITY_TS = ROOT / "assets" / "scripts" / "Fortress" / "State" / "FortressAuthority.ts"

ORDER_NAMES = (
    "UPGRADE_VALIDATION_ORDER",
    "CANCEL_VALIDATION_ORDER",
    "CLAIM_VALIDATION_ORDER",
)
# 每个顺序常量对应的 Python 命令函数（用于源码短路顺序的兜底扫描）
ORDER_FUNCS = {
    "UPGRADE_VALIDATION_ORDER": "upgrade_building",
    "CANCEL_VALIDATION_ORDER": "cancel_upgrade",
    "CLAIM_VALIDATION_ORDER": "claim_upgrade",
}


def _ts_error_codes():
    """从 FortressContracts.ts 现读 FORTRESS_ERROR_CODES（不抄一份数值表）。"""
    ts = CONTRACTS.read_text(encoding="utf-8")
    m = re.search(r"FORTRESS_ERROR_CODES\s*=\s*\{(.*?)\}\s*as const", ts, re.S)
    assert m, "契约里找不到 FORTRESS_ERROR_CODES"
    return {n: int(v) for n, v in re.findall(r"(\w+)\s*:\s*(\d+)", m.group(1))}


def _ts_validation_orders():
    """TS 三个顺序常量 → {名字: [错误码数值...]}（唯一来源，Python 侧必须逐项相等）。"""
    ts = CONTRACTS.read_text(encoding="utf-8")
    codes = _ts_error_codes()
    out = {}
    for name in ORDER_NAMES:
        m = re.search(
            name + r"\s*:\s*readonly FortressErrorCode\[\]\s*=\s*\[(.*?)\]\s*as const",
            ts, re.S)
        assert m, "契约里找不到 " + name
        out[name] = [codes[x] for x in re.findall(r"FORTRESS_ERROR_CODES\.(\w+)", m.group(1))]
        assert out[name], name + " 解析出空顺序表"
    return out


def _py_code_names(txt):
    """authority.py 里的 `NAME = 2001` 形式常量 → {数值: 名字}（供源码扫描用）。"""
    return {int(v): n for n, v in re.findall(r"^([A-Z][A-Z0-9_]*)\s*=\s*(\d+)\s*$", txt, re.M)}


def _py_func_body(txt, func_name):
    m = re.search(r"\ndef " + func_name + r"\(.*?(?=\ndef |\Z)", txt, re.S)
    assert m, "authority.py 里找不到函数 " + func_name
    return m.group(0)


def test_s3_validation_order_ts_vs_python():
    """三个 *_VALIDATION_ORDER 必须与 authority.py 逐项相等，且与函数内短路顺序一致。

    堵的事故：两侧"文档写一套、实现判另一套"。只比常量会让 `UPGRADE_VALIDATION_ORDER`
    与实际 if 链脱钩（常量改了顺序、代码没跟着改）；只比源码则抓不到导出常量被人为调序。
    故两条都判：① 常量逐项相等；② 函数体内每个错误码**首次出现**的位置严格递增。
    """
    import pytest
    if not AUTHORITY_PY.exists():
        pytest.skip("PENDING-S3-C: server/src/fortress/authority.py 未交付，"
                    "顺序对拍断言已就绪待跑通（不许删断言凑绿）")
    expected = _ts_validation_orders()
    mod = _load("fortress_authority_order", AUTHORITY_PY)

    for name in ORDER_NAMES:
        seq = getattr(mod, name, None)
        assert seq is not None, \
            (f"authority.py 未导出 {name}（qa 需要模块级顺序常量做对拍；"
             f"若改名请同步 tests/test_fortress_content.py 与派工 §2.6）")
        assert list(seq) == expected[name], \
            (f"{name} 与 TS 契约不一致: python={list(seq)} ts={expected[name]}"
             "（顺序即优先级，调序会把「未解锁」报成「资源不足」）")

    # ② 源码短路顺序：错误码首次出现的位置必须严格递增
    txt = AUTHORITY_PY.read_text(encoding="utf-8")
    num2name = _py_code_names(txt)
    for name in ORDER_NAMES:
        body = _py_func_body(txt, ORDER_FUNCS[name])
        positions = []
        for code in expected[name]:
            code_name = num2name.get(code)
            assert code_name, f"authority.py 找不到错误码 {code} 的常量定义（{name} 需要它）"
            pos = body.find(code_name)
            assert pos >= 0, \
                f"{ORDER_FUNCS[name]} 函数体内没有 {code_name}（{name} 声称校验却未实现）"
            positions.append(pos)
        assert positions == sorted(positions) and len(set(positions)) == len(positions), \
            (f"{ORDER_FUNCS[name]} 的源码短路顺序与 {name} 不一致："
             f"{[num2name.get(c) for c in expected[name]]} 首次出现位置={positions}"
             f"（顺序即优先级；先判资源会让玩家去刷资源而不是找解锁条件）")


# §2.2.3 容量口径的留痕。三组词必须同时出现才算"留痕完整"：
#   ① 明示「单次 … cap」；② 明示反例「余额」；③ 明示"不许顺手改"的信号词。
# 这条断言的另一半（行为侧）在 tests/run-fortress-authority.ts 的性质断言 ⑤：
# 那里断言"多次 claim 可突破 storageCap"的现状，公式一改就红，并被注释指回本节。
CAP_NOTE_MARKERS = (
    ("单次…cap", re.compile(r"单次[^。\n]{0,40}cap")),
    ("余额对比", re.compile(r"余额")),
    ("不许顺手改信号", re.compile(r"不是 ?bug|别顺手改|勿顺手改|不许顺手改|设计变更")),
)


def test_s3_cap_clamp_note_traced():
    """§2.2.3 的容量口径必须在两侧权威源码里留下文字痕迹。

    堵的事故：有人把 computeSettle 的「单次 delta <= cap」当成 bug"顺手修"成
    「余额 + delta <= cap」，公式改了、注释删了，代码评审看不出这是设计变更。
    """
    import pytest
    missing_files = []
    for p in (AUTHORITY_TS, AUTHORITY_PY):
        if not p.exists():
            missing_files.append(str(p))
            continue
        txt = p.read_text(encoding="utf-8")
        absent = [label for label, pat in CAP_NOTE_MARKERS if not pat.search(txt)]
        assert not absent, (
            f"{p.name} 缺少 §2.2.3 容量口径留痕（缺: {absent}）。"
            "必须写明：容量钳制是「单次 delta <= cap[r]」而不是「余额 + delta <= cap」，"
            "多次 claim 会突破 storageCap，属 S1 冻结口径，改它=设计变更。"
        )
    if missing_files:
        pytest.skip("PENDING-S3: 以下权威源码未交付，留痕断言对其已就绪待跑通: "
                    + ", ".join(missing_files))


# ─────────────────────────────────────────────────────────────────────────────
# M1 修复轮 / QA D4：幂等键绑定命令体（同键同体=重放；同键不同体=2023）
#   双端同口径的**唯一来源**是 tests/fixtures/fortress/idempotency-fingerprints.json：
#   TS 侧（run-fortress-simulation.ts E 段）与 Python 侧（本文件）各读同一份。
# ─────────────────────────────────────────────────────────────────────────────
IDEMPOTENCY_PY = ROOT / "server" / "src" / "fortress" / "idempotency.py"
FINGERPRINT_FIXTURE = ROOT / "tests" / "fixtures" / "fortress" / "idempotency-fingerprints.json"


def test_m1_idempotency_fingerprint_python_matches_fixture():
    """Python 命令体指纹必须与 fixture 逐字相等（TS 侧断言同一份 fixture）。

    堵的事故：幂等表只按 requestId 记时，同键换命令会返回首条结果、第二条命令**静默丢失**。
    两侧若各写一份规范形，改一侧不通知另一侧 = 幂等静默失效（不报错，最难查），
    所以规范形只能有一个来源，两份实现都去读它。
    """
    # M1 收尾：文件已交付，skip 守卫删除 —— 「文件不在就跳过」会让这条断言在
    # 交付物被误删时静默变绿（门禁只从 16 退到 15），恰是 QA 点名的假绿形态。
    assert IDEMPOTENCY_PY.exists(), "server/src/fortress/idempotency.py 不存在（幂等实现被删？）"
    mod = _load("fortress_idempotency_fp", IDEMPOTENCY_PY)
    doc = json.loads(FINGERPRINT_FIXTURE.read_text(encoding="utf-8"))
    assert doc["cases"], "指纹 fixture 没有用例"
    for case in doc["cases"]:
        got = mod.command_fingerprint(case["cmd"])
        assert got == case["fingerprint"], (
            "命令体指纹与 fixture 不一致（%s）：python=%r fixture=%r。"
            "规范形 = 键名按字典序、无空白、缺省字段省略；改它必须同时改 fixture 与 TS 侧"
            % (case.get("why", case["cmd"].get("kind")), got, case["fingerprint"])
        )


def test_m1_idempotency_table_semantics():
    """三态语义：MISS 首次 / REPLAY 同键同体返回首次结果 / CONFLICT 同键不同体拒 2023。"""
    assert IDEMPOTENCY_PY.exists(), "server/src/fortress/idempotency.py 不存在（幂等实现被删？）"
    mod = _load("fortress_idempotency_table", IDEMPOTENCY_PY)
    table = mod.IdempotencyTable()
    first = {"kind": "upgrade", "buildingId": "PR01"}
    assert table.lookup("req-1", first)[0] == mod.MISS
    assert table.remember("req-1", first, 0, {"ok": True}) is True
    outcome, entry = table.lookup("req-1", {"kind": "upgrade", "buildingId": "PR01"})
    assert outcome == mod.REPLAY, "同键同体必须是重放"
    assert entry["response_code"] == 0 and entry["response_body"] == {"ok": True}, \
        "重放必须返回**首次**结果（不是重新执行一遍）"
    # 同键不同体 → 冲突，且不得覆盖首条记录
    assert table.lookup("req-1", {"kind": "upgrade", "buildingId": "HL01"})[0] == mod.CONFLICT
    assert table.remember("req-1", {"kind": "upgrade", "buildingId": "HL01"}, 2023, {}) is False, \
        "冲突方不得抢占该键的语义"
    assert table.lookup("req-1", first)[0] == mod.REPLAY, "冲突后首条语义仍必须有效"
    assert table.size() == 1, "冲突不得新增记录"
    assert mod.IDEMPOTENCY_KEY_REUSED == 2023
    # 与 TS 契约同一常量值（04 §2.8 已登记；双端不同号 = 客户端文案会串到别的错误上）
    assert _ts_error_codes()["IDEMPOTENCY_KEY_REUSED"] == mod.IDEMPOTENCY_KEY_REUSED


# ─────────────────────────────────────────────────────────────────────────────
# M1 收尾（2026-11-08 晚）：dev_server 真实派发 + 幂等表**接线**
#   为什么单独一节：`idempotency.py` 交付后零调用方，上面两条断言只测了表本身，
#   测不到「有没有人用它」。删掉整个模块，门禁只从 16 退到 15 仍绿 —— 这就是
#   「有文件、有断言、无接线」的假绿。本节把接线本身变成断言对象。
# ─────────────────────────────────────────────────────────────────────────────
DEV_NOW = 1_700_000_000_000


def _dev_mod():
    """每次取一份**新的**模块实例（FortressHandler 的 class 属性不跨用例泄漏）。"""
    return _load("dev_server_wired", DEV_SERVER)


def _rich_store(now_ms=DEV_NOW):
    """默认快照资源全 0，直接跑升级会一律 2003（资源不足会掩盖真正的业务分支）。
    这里灌满资源，让 upgrade/cancel/claim 真的走到成功路径。"""
    mod = _dev_mod()
    content = json.loads(CONTENT.read_text(encoding="utf-8"))
    store = mod.PlayerStore(content, now_ms)
    store.clock = lambda: now_ms
    store.snapshot["resources"] = {r: 10 ** 6 for r in store.snapshot["resources"]}
    return mod, store


def _client_ok(payload):
    """**客户端唯一判定式**的 Python 复刻（`FortressClient.handleAck`）：

        ok = payload !== null && payload.ok === true

    为什么不写成注释里的「应带 ok」：QA R3-02 就是形状漂移——dev_server 第一版把
    `ok` 从 payload 里裁掉了，HTTP 冒烟和端到端对拍全绿，但真实客户端会把**每一条成功
    命令都判成失败**（且没有原因）。判定式必须是客户端那一行，不是我们另立的口径。
    """
    return payload is not None and payload.get("ok") is True


def test_m1_dev_server_ack_payload_matches_contract_f3():
    """回执 payload 必须是契约 F3 的联合类型（成功 `*Success{ok:true,…}` / 失败 `CommandFailure{ok:false}`）。"""
    mod, store = _rich_store()

    up = store.dispatch("f-1", {"kind": "upgrade", "buildingId": "PR01"})
    assert up["code"] == 0 and _client_ok(up["payload"]), \
        "成功回执必须让客户端判定式为 True（payload.ok === true）"
    assert up["payload"]["ok"] is True
    assert "queueItem" in up["payload"], "UpgradeSuccess 必须带 queueItem（UI 靠它拼「升级中」行）"
    assert up["payload"]["snapshot"] == up["snapshot"], \
        "payload.snapshot 与 ack.snapshot 必须同源（TS mock 用 payload.snapshot 推进权威副本）"

    replay = store.dispatch("f-1", {"kind": "upgrade", "buildingId": "PR01"})
    assert replay["replayed"] is True and _client_ok(replay["payload"]), \
        "重放回的是首次 payload（ok 仍为 true），只有 ack.snapshot 换成当前"

    bad = store.dispatch("f-2", {"kind": "upgrade", "buildingId": "NOT_A_BUILDING"})
    assert bad["code"] != 0 and bad["payload"]["ok"] is False, "失败必须是 CommandFailure 形状"
    assert bad["payload"]["code"] == bad["code"] and bad["payload"]["message"] == bad["message"], \
        "payload.code/message 与 ack 必须一致（04 §2：业务码只有一处真相）"

    conflict = store.dispatch("f-1", {"kind": "upgrade", "buildingId": "HL01"})
    assert conflict["code"] == 2023 and conflict["payload"]["ok"] is False, \
        "2023 也必须给 CommandFailure，不是 payload=null"
    assert conflict["payload"]["code"] == 2023

    # 四条真派发端点各走一遍，确认不是只有 upgrade 对齐了形状
    claim = store.dispatch("f-3", {"kind": "claim", "queueId": up["payload"]["queueItem"]["queueId"]},
                           now_ms=up["payload"]["queueItem"]["completeAt"])
    assert claim["code"] == 0 and _client_ok(claim["payload"]) and "settleDelta" in claim["payload"]
    produce = store.dispatch("f-4", {"kind": "claimProduction"})
    assert produce["code"] in (0, 2019), "领取产出：有产出应成功，无产出应 2019（0 与 2019 都必须带 ok 形状）"
    assert isinstance(produce["payload"].get("ok"), bool)
    _mod2, store2 = _rich_store()
    up2 = store2.dispatch("g-1", {"kind": "upgrade", "buildingId": "HL01"})
    cancel = store2.dispatch("g-2", {"kind": "cancel", "queueId": up2["payload"]["queueItem"]["queueId"]})
    assert cancel["code"] == 0 and _client_ok(cancel["payload"]) and "refundBp" in cancel["payload"]
    assert mod.ERROR_CODES["OK"] == 0



def test_m1_dev_server_dispatch_goes_through_idempotency_table():
    """接线断言：写命令必须经 `PlayerStore.dispatch` → 幂等表 → authority，且三态语义在
    派发层可见（不是只在表对象上自证）。"""
    src = DEV_SERVER.read_text(encoding="utf-8")
    assert "self.store.dispatch(" in src, \
        "HTTP 层没有走 store.dispatch —— 存在绕过幂等表的派发路径"
    assert "self.idem.lookup(" in src and "self.idem.remember(" in src, \
        "PlayerStore 没有消费幂等表（查/记都要有，只查不记等于永不重放）"

    mod, store = _rich_store()
    cmd = {"kind": "upgrade", "buildingId": "PR01"}
    first = store.dispatch("req-1", cmd)
    assert first["code"] == 0 and first["replayed"] is False, f"首次必须真执行: {first}"
    assert store.executions == 1, "首次必须执行一次"
    version_after_first = first["snapshot"]["fortress"]["version"]
    assert version_after_first == 1, "升级必须让 version 前进一步"

    replay = store.dispatch("req-1", dict(cmd))
    assert replay["replayed"] is True, "同键同体必须标记为重放"
    assert replay["code"] == 0, "重放要返回**首次**结果（不是重新执行后的新结果）"
    assert store.executions == 1, "重放不得再执行（executions 不许涨）"
    assert replay["snapshot"]["fortress"]["version"] == version_after_first, \
        "重放不得推进 version（否则客户端会以为又发生了一次变更）"
    assert len(replay["snapshot"]["buildQueue"]) == 1, "重放不得再插一条队列项"

    conflict = store.dispatch("req-1", {"kind": "upgrade", "buildingId": "HL01"})
    assert conflict["code"] == mod.ERROR_CODES["IDEMPOTENCY_KEY_REUSED"] == 2023, \
        "同键不同体必须明确拒 2023，不许静默返回首条结果"
    assert conflict["replayed"] is False
    assert store.executions == 1, "冲突不得执行"
    # 冲突之后首条语义仍然有效（否则玩家重试会被自己的冲突记录挡住）
    assert store.dispatch("req-1", dict(cmd))["replayed"] is True


def test_m1_dev_server_success_matches_authority_script():
    """dev_server 与 `authority.run_script` 在同一条脚本上必须**终态逐字段相等**。

    堵的事故：dev_server 里再写一套校验（"顺手加个资源检查"），
    于是 HTTP 后端与对拍脚本对同一条命令给出不同结果 —— 双端对拍从此失去意义。
    """
    mod, store = _rich_store()
    authority = _load("fortress_authority_parity", ROOT / "server" / "src" / "fortress" / "authority.py")
    start = copy.deepcopy(store.snapshot)

    ack1 = store.dispatch("req-a", {"kind": "upgrade", "buildingId": "PR01"})
    assert ack1["code"] == 0, f"升级应成功: {ack1['payload']}"
    queue_item = ack1["payload"]["queueItem"]
    qid = queue_item["queueId"]
    complete_at = queue_item["completeAt"]
    # 消耗从内容表读（M2-2A 起 PR01 Lv2 = 木材80/石料40，02 §1.3）。写死 200/100 是占位表的产物：
    # 它会让"按内容表扣费"这句话在表换了之后仍然绿（只是对着旧数字），或者红在无关位置。
    pr_lv2_cost = next(b for b in store.content["buildings"] if b["id"] == "PR01")["levels"][1]["cost"]
    assert ack1["snapshot"]["resources"]["wood"] == 10 ** 6 - pr_lv2_cost["wood"], \
        f"木材必须按内容表扣 {pr_lv2_cost['wood']}"
    assert ack1["snapshot"]["resources"]["stone"] == 10 ** 6 - pr_lv2_cost["stone"], \
        f"石料必须扣 {pr_lv2_cost['stone']}"

    ack2 = store.dispatch("req-b", {"kind": "claim", "queueId": qid}, now_ms=complete_at)
    assert ack2["code"] == 0, f"到点收取应成功: {ack2['payload']}"
    # 队列项**不删**、转 CLAIMED_EFFECTIVE(1) 留作历史；槽位释放的判据是"没有占槽状态"
    claimed = [q for q in ack2["snapshot"]["buildQueue"] if q["queueId"] == qid]
    assert len(claimed) == 1 and claimed[0]["status"] == 1, \
        "收取后队列项必须转 CLAIMED_EFFECTIVE（删掉会让历史缺失，停在 2 则槽位永久占用）"
    occupying = [q for q in ack2["snapshot"]["buildQueue"] if q["status"] in (0, 2)]
    assert occupying == [], f"收取后不得再有占槽项: {occupying}"
    pr01 = [b for b in ack2["snapshot"]["buildings"] if b["buildingId"] == "PR01"]
    assert pr01 and pr01[0]["level"] == 2, f"PR01 必须升到 Lv2: {pr01}"

    script = [
        {"op": "upgrade", "buildingId": "PR01", "atMs": DEV_NOW},
        {"op": "claim", "queueId": qid, "atMs": complete_at},
    ]
    expected = authority.run_script(store.content, start, script, default_now_ms=DEV_NOW)
    assert expected["steps"] == [{"ok": True, "code": 0}, {"ok": True, "code": 0}], \
        f"对拍脚本本身没跑通: {expected['steps']}"
    assert store.snapshot == expected["snapshot"], (
        "dev_server 终态与 authority.run_script 不一致 —— 服务端出现了第二套规则。"
        "差异字段: "
        + str([k for k in store.snapshot
               if store.snapshot.get(k) != expected["snapshot"].get(k)])
    )


def test_m1_dev_server_endpoint_to_kind_contract():
    """端点 ↔ 命令种类的对应必须显式且完备：不留「哪个端点能推什么」的空白。"""
    mod = _dev_mod()
    endpoints = set(mod.ENDPOINTS)
    assert set(mod.WRITE_ROUTES) | set(mod.UNIMPLEMENTED_ROUTES) | {"SNAPSHOT"} == endpoints, \
        "9 条端点必须被 WRITE_ROUTES / UNIMPLEMENTED_ROUTES / SNAPSHOT 恰好覆盖（新增端点要显式归类）"
    assert set(mod.WRITE_ROUTES) & set(mod.UNIMPLEMENTED_ROUTES) == set()
    # 2B 起多一条 research：研发是**独立写命令**（自己的错误码 2010~2013、自己的研位池），
    # 不是 upgrade 的变体。这里逐个点名而不是只数个数——`{"upgrade","cancel",...}` 少一个
    # 元素时的报错是"集合不相等"，看不出少了谁；而多一个端点没接线是 2B 最可能的回归。
    assert mod.WRITE_ROUTES == {
        "UPGRADE": "upgrade",
        "UPGRADE_CANCEL": "cancel",
        "UPGRADE_CLAIM": "claim",
        "PRODUCTION_CLAIM": "claimProduction",
        "TECH_RESEARCH": "research",
    }, "写端点必须逐条对应契约 F3 的写命令（collect 是客户端聚合，不该有端点）"
    # 端点不能反过来推别的命令：/upgrade 推 cancel 会让路由表变装饰
    assert "collect" not in set(mod.WRITE_ROUTES.values())
    assert "TECH_RESEARCH" not in set(mod.UNIMPLEMENTED_ROUTES), \
        "tech/research 自 2B 起已实现，留在未实现表里会让 e2e 拿到 501 而纯函数测试全绿"


def test_m1_dev_server_http_smoke():
    """HTTP 层最小往返：GET 快照 / 正常写 / 端点与命令种类不符 400 / 未实现 501 / 未知 404。"""
    import threading
    import urllib.error
    import urllib.request

    mod, store = _rich_store()
    mod.FortressHandler.store = store
    srv = mod.ThreadingHTTPServer(("127.0.0.1", 0), mod.FortressHandler)
    port = srv.server_address[1]
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()

    def post(path, payload):
        req = urllib.request.Request(
            "http://127.0.0.1:%d%s" % (port, path),
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"}, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read().decode("utf-8"))

    try:
        with urllib.request.urlopen("http://127.0.0.1:%d/fortress/snapshot" % port, timeout=10) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        assert resp.status == 200 and body["code"] == 0
        assert body["data"]["snapshot"]["fortress"]["version"] == 0, "初始版本应为 0"

        status, ok = post("/fortress/upgrade", {"requestId": "h-1",
                                                "cmd": {"kind": "upgrade", "buildingId": "PR01"}})
        assert status == 200 and ok["code"] == 0, f"正常写应 200/0: {status} {ok}"
        assert ok["data"]["replayed"] is False

        status, bad = post("/fortress/upgrade", {"requestId": "h-2",
                                                 "cmd": {"kind": "cancel", "queueId": 1}})
        assert status == 400, "端点与命令种类不符必须 400（否则 /upgrade 能推 cancel）"
        assert bad["code"] == mod.ERROR_CODES["INTERNAL"]

        status, unimpl = post("/battle/settle", {"requestId": "h-3",
                                                  "cmd": {"kind": "upgrade", "buildingId": "PR01"}})
        assert status == 501, "未实现端点必须 501，不许造'看起来能跑'的假事务"

        status, miss = post("/fortress/nope", {"requestId": "h-4", "cmd": {"kind": "upgrade"}})
        assert status == 404
        # 400/501/404 都不得污染状态：版本仍停在一次成功升级
        with urllib.request.urlopen("http://127.0.0.1:%d/fortress/snapshot" % port, timeout=10) as resp:
            after = json.loads(resp.read().decode("utf-8"))
        assert after["data"]["snapshot"]["fortress"]["version"] == 1, \
            "被拒的请求不得改动权威状态"
    finally:
        srv.shutdown()
        srv.server_close()
        th.join(timeout=5)



def test_top_bar_stamina_slot_is_not_a_resource():
    """体力是**顶栏首格**，但不是 `resources` 的一员（05 §K.1 顺序 + View 的独占刷新分支）。

    只读一眼不够：View 用 `if (cell.key === STAMINA_SLOT_KEY) continue;` 把体力格从通用
    刷新里排除；哪天 `content.resources` 真出现 `stamina` 键，那一格会被**静默忽略**
    （QA R3-03-c）。这条断言把「两者不能同时存在」钉在数据侧，改数据的人会先撞到这里。
    """
    content = json.loads(CONTENT.read_text(encoding="utf-8"))
    ids = [r["id"] for r in content["resources"]]
    assert "stamina" not in ids, "resources 不得包含 stamina：体力走上限/回复曲线，不进资源余额表"
    hotspots = json.loads(HOTSPOTS.read_text(encoding="utf-8"))
    first = hotspots["screenChrome"]["topBar"]["resources"][0]["key"]
    assert first == "stamina", "顶栏首格必须是体力（05 §K.1 顺序）；这个顺序就是契约"


# ── M2-2A ③ 旧存档 restore（M2_开工计划 §3 · 00 §7.1 原文判据）─────────────────
DEFAULT_SNAPSHOT_PY = ROOT / "server" / "src" / "fortress" / "default_snapshot.py"


def _legacy_save():
    """M1 时期的存档形状：没有 tech / stamina / capOfflineH / queueSlots 之外的新字段，
    建筑项里还带一个早期实验性的 bonus（M2C 之前谁也没写过它，但真机上存过别的怪键）。"""
    return {
        "fortress": {"level": 3, "version": 7, "lastSettledAt": 1_700_000_000_000},
        "storageCap": {"wood": 11400, "stone": 7000, "material": 4400,
                       "soul": 2200, "gold": 18000},
        "resources": {"wood": 500, "stone": 500, "material": 1000, "soul": 1000, "gold": 1000},
        "buildings": [
            {"buildingId": "HL01", "level": 3, "bonus": {"modifiers": [{"id": "x"}]}},
            {"buildingId": "PR01", "level": 2},
        ],
        "buildQueue": [],
    }


def test_m2_2a_legacy_save_restores_with_defaults():
    """缺字段走默认值，而不是报错（判据原文：旧存档不含 bonus/stamina/tech 仍能 restore）。

    这里盯的是**默认值的方向**，不只是"不报错"：
      · tech 缺省 = 未研任何科技（补成"全部已研"是凭空发科技）
      · stamina 缺省 = 0 点（补满是凭空发体力，M4 远征货币化后就是真金白银）
      · 锚点退回 fortress.lastSettledAt（否则"离线一月回来瞬间满体力"）
    补错方向同样能让"能 restore"这句话成立，所以三条都要点名。
    """
    mod = _load("default_snapshot_restore", DEFAULT_SNAPSHOT_PY)
    content = json.loads(CONTENT.read_text(encoding="utf-8"))
    out = mod.restore_snapshot(_legacy_save(), content, 1_731_000_000_000)

    assert out["tech"] == {"done": [], "researching": []}, "tech 缺省必须是空科研，不是全研"
    assert out["stamina"] == {"current": 0, "lastRegenAt": 1_700_000_000_000, "cards": {}}, \
        "stamina 缺省必须是 0 点 + 锚点退回 lastSettledAt"
    assert out["capOfflineH"] == 6, "capOfflineH 缺省按 §3.4 段 1（6h）重取，不是沿用旧值"
    assert out["queueSlots"] == {"base": 2, "paidExt": 0, "monthlyCard": 0, "total": 2}, \
        "queueSlots 缺省按内容表 base、权益位 0（权益是 service 层现算的，不落库）"
    assert [b["buildingId"] for b in out["buildings"]] == ["HL01", "PR01"], "建筑集合原样保留"
    assert "bonus" not in out["buildings"][0], "快照层不认 bonus（它属于内容表），陌生键必须丢掉"
    assert out["resources"]["material"] == 1000 and out["fortress"]["level"] == 3, \
        "资产与等级是玩家数据，绝不补默认值"

    # 幂等/不动点：restore 之后再 restore 必须一字不变（否则每次登录都在悄悄改档）
    assert mod.restore_snapshot(out, content, 1_731_000_000_000) == out, \
        "restore 必须是固定点：旧档 → 新档 → 再 restore 不变"

    # 缺 storageCap 时按 04 §2.1 用 content 重算（HL 取存档等级，粮仓/科技项按 0 退化）
    half = _legacy_save()
    del half["storageCap"]
    out2 = mod.restore_snapshot(half, content, None)
    wood = next(r for r in content["resources"] if r["id"] == "wood")
    expect = mod.round5(wood["capBase"] + wood["capIncPerKeepLevel"] * (3 - 1))
    assert out2["storageCap"]["wood"] == expect, \
        f"缺 storageCap 时按存档等级重算（期望 {expect}，实际 {out2['storageCap']['wood']}）"


def test_m2_2a_legacy_save_missing_assets_still_errors():
    """「缺失就补默认」只适用于能推出默认值的字段；玩家资产缺失必须**报错并点名**。

    反例才是这条改动的风险所在：如果 restore 对 resources/buildings 也 `or {}` / `or []`，
    旧档解析失败会变成"一个资源都没有的新号"——玩家会看到进度被清零，而日志里一句错都没有。
    """
    import pytest

    mod = _load("default_snapshot_restore_negative", DEFAULT_SNAPSHOT_PY)
    content = json.loads(CONTENT.read_text(encoding="utf-8"))
    for missing in ("fortress", "resources", "buildings"):
        bad = _legacy_save()
        del bad[missing]
        with pytest.raises(ValueError) as ei:
            mod.restore_snapshot(bad, content)
        assert missing in str(ei.value), f"报错必须点名缺了哪个字段（实际：{ei.value}）"
    bad_level = _legacy_save()
    bad_level["fortress"]["level"] = 0
    with pytest.raises(ValueError):
        mod.restore_snapshot(bad_level, content)
    bad_building = _legacy_save()
    bad_building["buildings"][0]["level"] = 0
    with pytest.raises(ValueError):
        mod.restore_snapshot(bad_building, content)


def test_m2_2a_dev_server_restores_legacy_save_and_accepts_commands():
    """恢复出来的快照必须**真的能用**：能过 authority 的校验并正常下单。

    只断言"restore 返回了 dict"等于没测——形状对但字段语义错（比如 queueSlots.total 写成 0）
    时，第一条命令就会撞 2004 队列满，而 restore 本身的断言全绿。
    """
    mod = _dev_mod()
    content = json.loads(CONTENT.read_text(encoding="utf-8"))
    store = mod.PlayerStore(content, now_ms=DEV_NOW, restored=_legacy_save())
    assert store.snapshot["fortress"]["level"] == 3, "恢复后要塞等级 = 存档里的 3"
    assert store.snapshot["tech"] == {"done": [], "researching": []}, "恢复后 tech 已补齐"

    ack = store.dispatch("legacy-1", {"kind": "upgrade", "buildingId": "PR01"}, now_ms=DEV_NOW)
    assert ack["code"] == 0, f"旧档恢复后必须能直接升级（否则 restore 只是形状对）: {ack['payload']}"
    assert ack["payload"]["queueItem"]["targetLevel"] == 3, "PR01 从 Lv2 升 Lv3"
    # 恢复不能绕过校验，两条都要成立：
    #   ① 无实例 = 未解锁（2001）：PR04 在 Lv3 存档里没有实例，补建要等要塞升到 3→4 的收取
    #   ② 要塞等级门槛（2002）：PR01 收成 Lv3 后，升 Lv4 需要要塞 ≥ 4，而恢复出来的要塞是 3
    ack2 = store.dispatch("legacy-2", {"kind": "upgrade", "buildingId": "PR04"}, now_ms=DEV_NOW)
    assert ack2["code"] == 2001, f"PR04 无实例 → 2001（未解锁），实际 {ack2['code']}"
    done = store.dispatch("legacy-3", {"kind": "claim", "queueId": ack["payload"]["queueItem"]["queueId"]},
                          now_ms=ack["payload"]["queueItem"]["completeAt"])
    assert done["code"] == 0, f"到点收取应成功: {done['payload']}"
    ack4 = store.dispatch("legacy-4", {"kind": "upgrade", "buildingId": "PR01"}, now_ms=DEV_NOW + 10 ** 6)
    assert ack4["code"] == 2002, f"要塞 3 级升 PR01 Lv4 必须 2002，实际 {ack4['code']}"
