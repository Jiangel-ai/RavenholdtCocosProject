# -*- coding: utf-8 -*-
"""鸦巢堡要塞 dev server（Python 标准库 http.server + sqlite3，零第三方依赖）。

04 §5：dev server = 真服务端的降级模式，**不是 Node mock**——启动即用同一份
SQLite 降级 DDL 自检、用同一个 content_validator 校验内容表；golden 单向对齐：
客户端只读匹配 fixtures/golden_v1.json。

**M1 收尾变更（2026-11-08 晚）**：9 条端点从「一律回同一份 default_snapshot」改为
**真实派发**——写命令走 `authority.py` 的纯函数，回执走契约 F3 的 `CommandAck` 形状，
并且**每条写命令都过幂等表**（`idempotency.py`）。改这一刀的直接原因不是"顺手加功能"：
`idempotency.py` 交付后**一个调用方都没有**，两条 pytest 还带 `skip` 守卫——
删掉它门禁只从 16 退到 14 仍绿，即"有文件、有断言、无接线"的假绿。
现在它有了唯一消费方（`PlayerStore.dispatch`），断言才有意义。

仍未实现（明确留白，不是遗忘）：`battle/settle`、`battle/entry`、`queue/accelerate`
三条回 `INTERNAL + "dev server 未实现（M3+）"`。`tech/research` 自 M2-2B 起**已实现**
（研发与升级共表、研位独立、到点自动生效），它的加入不是为了"功能更全"，而是因为
2B 的验收判据要求「升着建筑时开始研发」这条链路在**真 HTTP 往返**上可复现——
只在纯函数层测，`PlayerStore` 与幂等表的接线（研发也需要幂等键）就还是零覆盖。

预置 9 条端点，对齐 FortressContracts.ts 的 FORTRESS_ENDPOINTS：
  GET  /fortress/snapshot
  POST /fortress/upgrade
  POST /fortress/upgrade/cancel
  POST /fortress/upgrade/claim
  POST /fortress/production/claim
  POST /fortress/tech/research
  POST /battle/settle
  POST /battle/entry
  POST /fortress/queue/accelerate   ← 服务端 M3+ 预置，客户端 M1/M2 零引用（03 §H M1 验收⑤）
"""
import argparse
import copy
import json
import sqlite3
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

# 让「按文件路径 import」与「直接运行脚本」两种加载方式都能找到同目录的模块
sys.path.insert(0, str(Path(__file__).resolve().parent))
import authority as authority_mod
import idempotency as idem_mod
from content_validator import load_and_validate
from default_snapshot import create_default_offline_snapshot, restore_snapshot

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT = SCRIPT_DIR.parents[2]
CONTENT_PATH = ROOT / "assets" / "resources" / "fortress" / "fortress_content.json"
HOTSPOTS_PATH = ROOT / "assets" / "resources" / "fortress" / "hotspots.json"
SQLITE_SCHEMA_PATH = SCRIPT_DIR.parent / "db" / "sqlite_schema.sql"

# 对齐 FortressContracts.ts 的 FORTRESS_ENDPOINTS（9 条；字符串值逐字一致）
ENDPOINTS = {
    "SNAPSHOT": "GET /fortress/snapshot",
    "UPGRADE": "POST /fortress/upgrade",
    "UPGRADE_CANCEL": "POST /fortress/upgrade/cancel",
    "UPGRADE_CLAIM": "POST /fortress/upgrade/claim",
    "PRODUCTION_CLAIM": "POST /fortress/production/claim",
    "TECH_RESEARCH": "POST /fortress/tech/research",
    "BATTLE_SETTLE": "POST /battle/settle",
    "BATTLE_ENTRY": "POST /battle/entry",
    # M3+ 客户端禁止引用；服务端 M1 预置。qa grep 断言排除 FortressContracts.ts。
    "ACCELERATE": "POST /fortress/queue/accelerate",
}

# 对齐 FortressContracts.ts 的 FORTRESS_ERROR_CODES（04 §2.8）
ERROR_CODES = {
    "OK": 0,
    "AUTH_REQUIRED": 1001,
    "CONTENT_VERSION_MISMATCH": 1002,
    "SESSION_EXPIRED": 1003,
    "BUILDING_NOT_UNLOCKED": 2001,
    "PREREQ_NOT_MET": 2002,
    "INSUFFICIENT_RESOURCE": 2003,
    "BUILD_QUEUE_FULL": 2004,
    "BUILDING_MAX_LEVEL": 2005,
    "ALREADY_UPGRADING": 2007,
    "QUEUE_NOT_CANCELLABLE": 2008,
    "QUEUE_NOT_FOUND": 2009,
    "TECH_NOT_FOUND": 2010,
    "TECH_PREREQ_NOT_MET": 2011,
    "TECH_ALREADY_RESEARCHED": 2012,
    "TECH_ALREADY_RESEARCHING": 2013,
    "BATTLE_TICKET_INVALID": 2014,
    "BATTLE_TICKET_EXPIRED": 2015,
    "BATTLE_TICKET_REPLAYED": 2016,
    "REWARD_OUT_OF_BOUNDS": 2017,
    "BATTLE_ENTRY_NONCE_INVALID": 2018,
    "NOTHING_TO_CLAIM": 2019,
    "NO_ACCELERATE_QUOTA": 2020,
    "ACCELERATE_ITEM_INVALID": 2021,
    "PRICE_CHANGED": 2022,
    # M1 修复轮 / QA D4：幂等键被复用但命令体不同（04 §2.8 已登记，语义见 idempotency.py）
    "IDEMPOTENCY_KEY_REUSED": 2023,
    "CONFLICT_VERSION": 3001,
    "RATE_LIMITED": 3002,
    "INTERNAL": 5000,
}

# 路由表：由 ENDPOINTS 单一来源构造，键 = (method, path)
ROUTE_TABLE = {}
for _name, _spec in ENDPOINTS.items():
    _method, _path = _spec.split(" ", 1)
    ROUTE_TABLE[(_method, _path)] = _name

# 端点 → 命令种类（与 FortressContracts.FortressCommandKind 逐字一致）。
# 只有**这里列出的**端点会真派发；collect 是客户端聚合命令，没有独立端点。
WRITE_ROUTES = {
    "UPGRADE": "upgrade",
    "UPGRADE_CANCEL": "cancel",
    "UPGRADE_CLAIM": "claim",
    "PRODUCTION_CLAIM": "claimProduction",
    # 2B 起实现：研发与升级共表（task_type=1），到点自动生效（不设收取）
    "TECH_RESEARCH": "research",
}

# 已预置但 dev server 不实现（M3+）：显式回错，不造"看起来能跑"的假事务
UNIMPLEMENTED_ROUTES = ("BATTLE_SETTLE", "BATTLE_ENTRY", "ACCELERATE")


def make_envelope(data, code=None, msg="ok"):
    """04 §2 通用响应包络 {code, msg, data, serverTime}。"""
    if code is None:
        code = ERROR_CODES["OK"]
    return {
        "code": code,
        "msg": msg,
        "data": data,
        "serverTime": int(time.time() * 1000),
    }


def build_snapshot_data(store):
    """快照数据（04 §2.1 SnapshotData）。M1 收尾起由 `PlayerStore` 供真值：

    - 读之前先 `advance_queue`：队列到点必须立刻可收取，这是**时间事实**，不是写操作；
      `lastSettledAt` 不动（产出只在 claim 结算，04 §2.4a）。
    - `settleDelta` 本轮恒空：dev server 不做离线产出结算（那是 claim 的职责），
      与客户端 `FortressDefaultSnapshot` + `settleProduction` 的分工一致。
    """
    store.advance_by_clock()
    return {
        "snapshot": copy.deepcopy(store.snapshot),
        "settleDelta": {},
        "contentVersion": store.content["version"],
    }


class PlayerStore(object):
    """单玩家内存存档（dev server 零持久化）。

    职责边界：**只**做「命令 → 幂等表 → 权威纯函数 → 新快照」这一段。
    业务规则一行都不在这里——全部委托 `authority.py`，避免服务端出现第二套规则。
    """

    def __init__(self, content, now_ms, idem=None, restored=None):
        self.content = content
        # `restored` = 一份（可能是 M1 时期的）存档 dict。M2-2A 起**旧档与新档走同一入口**：
        # 旧档经 restore_snapshot 补默认字段（tech/stamina/capOfflineH/storageCap/queueSlots），
        # 新档走 create_default_offline_snapshot。两者共用同一套退化口径，
        # 所以"旧档恢复"不是一条特判分支，而是同一条构造路径的另一个输入。
        self.snapshot = (restore_snapshot(restored, content, now_ms)
                         if restored is not None
                         else create_default_offline_snapshot(content, now_ms))
        self.idem = idem if idem is not None else idem_mod.IdempotencyTable()
        # 便于断言「同一条命令真的只执行了一次」（幂等命中时不得递增）
        self.executions = 0
        # 可替换时钟：测试注入固定值；生产路径走 time.time()
        self.clock = None

    # ── 时钟 ────────────────────────────────────────────────────────────────
    def now_ms(self):
        """唯一时钟。实现内 `time.time()` 只出现在这里（测试用 `store.clock = fn` 顶掉）。"""
        if self.clock is not None:
            return self.clock()
        return int(time.time() * 1000)

    def advance_by_clock(self):
        self.snapshot = authority_mod.advance_queue(self.snapshot, self.now_ms())

    # ── 派发 ────────────────────────────────────────────────────────────────
    def dispatch(self, request_id, cmd, now_ms=None):
        """一条写命令 → `CommandAck` 形状的 dict（契约 F3）。

        幂等三态（`idempotency.py` 语义，与 TS mock 逐字一致）：
          MISS     首次：执行、把**首次结果**记表
          REPLAY   同键同体：回首次结果 + **当前**权威快照，不再执行（`executions` 不涨）
          CONFLICT 同键不同体：`2023`，且**不覆盖**首条记录
        """
        if not isinstance(request_id, str) or not request_id:
            raise ValueError("requestId 必须是非空字符串（幂等键不允许缺省）")
        if not isinstance(cmd, dict) or not isinstance(cmd.get("kind"), str):
            raise ValueError("cmd 必须是含 kind 的对象")
        if now_ms is None:
            now_ms = self.now_ms()

        outcome, entry = self.idem.lookup(request_id, cmd)
        if outcome == idem_mod.CONFLICT:
            # payload 必须是 **CommandFailure** 形状（04 §2.8 / 契约 F3）：
            # 客户端判成功用 `payload !== null && payload.ok === true`，
            # 这里给 payload=None 或漏 `ok` 都会被判成"业务失败但没有原因"。
            fingerprint = idem_mod.command_fingerprint(cmd)
            message = "幂等键已用于另一条命令：本次=%s" % fingerprint
            return self._ack(
                request_id, idem_mod.IDEMPOTENCY_KEY_REUSED, message,
                {"ok": False, "code": idem_mod.IDEMPOTENCY_KEY_REUSED, "message": message},
                replayed=False)
        if outcome == idem_mod.REPLAY:
            body = entry["response_body"]
            return self._ack(
                request_id, entry["response_code"], body.get("message"),
                body.get("payload"), replayed=True)

        res = self._execute(cmd, now_ms)
        self.executions += 1
        if res.get("ok"):
            self.snapshot = res["snapshot"]
        # payload 就是 authority 的返回体：成功 = `*Success{ok:true, snapshot, ...}`，
        # 失败 = `CommandFailure{ok:false, code, message}`。**不做裁剪**——
        # F3 的联合类型里 `snapshot` 本来就在 payload 内，TS mock 也靠 `payload.snapshot`
        # 推进自己的权威副本（FortressMockServer:123）；裁掉它，换真时客户端就少一条路。
        payload = copy.deepcopy(res)
        code = ERROR_CODES["OK"] if res.get("ok") else res["code"]
        message = "ok" if res.get("ok") else res.get("message", "命令失败")
        ack = self._ack(request_id, code, message, payload, replayed=False)
        # 记的是**可重放的那部分**：ack.snapshot 每次现取，payload 原样回放（含首次的 ok 与快照）
        self.idem.remember(request_id, cmd, code, {"message": message, "payload": payload})
        return ack

    def _execute(self, cmd, now_ms):
        kind = cmd.get("kind")
        snap = self.snapshot
        content = self.content
        if kind == "upgrade":
            return authority_mod.upgrade_building(snap, content, cmd.get("buildingId"), now_ms)
        if kind == "cancel":
            return authority_mod.cancel_upgrade(snap, content, cmd.get("queueId"), now_ms)
        if kind == "claim":
            return authority_mod.claim_upgrade(snap, content, cmd.get("queueId"), now_ms)
        if kind == "claimProduction":
            return authority_mod.claim_production(snap, content, now_ms)
        if kind == "collect":
            return authority_mod.collect_all(snap, content, now_ms)
        if kind == "research":
            return authority_mod.research_tech(snap, content, cmd.get("techId"), now_ms)
        raise ValueError("未知命令种类：%r（仅 upgrade|cancel|claim|claimProduction|collect|research）"
                         % (kind,))

    def _ack(self, request_id, code, message, payload, replayed):
        return {
            "requestId": request_id,
            "code": code,
            "message": message,
            "snapshot": copy.deepcopy(self.snapshot),
            "payload": payload,
            "retryable": False,
            "replayed": replayed,
        }


class FortressHandler(BaseHTTPRequestHandler):
    """GET 回当前权威快照；POST 走 `PlayerStore.dispatch`（幂等表 + authority 纯函数）。"""

    store = None

    def _reply(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self):
        """读请求体。空体按空对象处理（GET 无体；POST 缺体由调用方判非法）。"""
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return None
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            return "__INVALID_JSON__"

    def _route(self, method):
        path = urlparse(self.path).path
        name = ROUTE_TABLE.get((method, path))
        # 请求体必须**先读完**再决定回什么：BaseHTTPRequestHandler 在未消费 body 的情况下
        # 关闭连接，客户端会收到 RST（实测表现为 RemoteDisconnected，而不是干净的 404）。
        # 这条不是理论风险——第一版就是先判路由再读体，`POST /fortress/nope` 直接炸。
        body = self._read_json_body() if method == "POST" else None

        if name is None:
            self._reply(
                make_envelope({"error": "unknown endpoint"},
                              code=ERROR_CODES["INTERNAL"], msg="unknown endpoint"),
                status=404,
            )
            return

        if method == "GET":
            self._reply(make_envelope(build_snapshot_data(self.store)))
            return

        if name in UNIMPLEMENTED_ROUTES:
            self._reply(
                make_envelope(None, code=ERROR_CODES["INTERNAL"],
                              msg="端点 %s 在 dev server 尚未实现（M3+）" % name),
                status=501,
            )
            return

        if body == "__INVALID_JSON__" or not isinstance(body, dict):
            self._reply(
                make_envelope(None, code=ERROR_CODES["INTERNAL"], msg="请求体必须是 JSON 对象"),
                status=400,
            )
            return
        request_id = body.get("requestId")
        cmd = body.get("cmd")
        expected_kind = WRITE_ROUTES[name]
        if not isinstance(cmd, dict):
            self._reply(
                make_envelope(None, code=ERROR_CODES["INTERNAL"],
                              msg="缺少 cmd（%s 期望 kind=%s）" % (name, expected_kind)),
                status=400,
            )
            return
        if cmd.get("kind") != expected_kind:
            # 端点与命令种类必须一致：否则 /upgrade 可以推动 cancel，路由表就成了装饰
            self._reply(
                make_envelope(None, code=ERROR_CODES["INTERNAL"],
                              msg="端点 %s 只接受 kind=%s，收到 %r"
                                  % (name, expected_kind, cmd.get("kind"))),
                status=400,
            )
            return
        try:
            ack = self.store.dispatch(request_id, cmd)
        except ValueError as exc:
            self._reply(make_envelope(None, code=ERROR_CODES["INTERNAL"], msg=str(exc)),
                        status=400)
            return
        # 包络 code/msg 与 ack.code/msg 相同（04 §2：业务码只有一处真相）
        self._reply(make_envelope(ack, code=ack["code"], msg=ack["message"]))

    def do_GET(self):
        self._route("GET")

    def do_POST(self):
        self._route("POST")

    def log_message(self, fmt, *args):
        pass  # 静默，避免污染回归/验收输出


def main(argv=None):
    ap = argparse.ArgumentParser(
        description="鸦巢堡要塞 dev server（真服务端降级模式，非 Node mock；04 §5）",
        epilog="预置端点（对齐 FortressContracts.ts FORTRESS_ENDPOINTS，共 9 条）：\n  "
               + "\n  ".join(ENDPOINTS.values())
               + "\n其中 POST /fortress/queue/accelerate 为服务端 M3+ 预置，客户端零引用。",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    ap.add_argument("--port", type=int, default=8765,
                    help="监听端口，默认 8765；传 0 = 由系统分配空闲端口（e2e 断言用，避免端口冲突）")
    ap.add_argument("--fixture", default=None, help="可选：快照覆盖 fixture JSON 路径")
    ap.add_argument("--content", default=str(CONTENT_PATH), help="内容表路径")
    args = ap.parse_args(argv)  # --help 在此直接 SystemExit(0)，不占端口、不校验

    # 03 §G.3 fail-fast：内容表校验失败（含规则 8 跨文件三源一致性，
    # S2 §2.4：hotspots.firstUnlockLevel ↔ content.unlockRequires 逐栋相等）
    # / DDL 自检失败一律拒绝启动
    try:
        content = load_and_validate(args.content, str(HOTSPOTS_PATH))
    except Exception as exc:
        print(f"[dev_server] 内容表校验失败，拒绝启动: {exc}", file=sys.stderr)
        return 2
    try:
        conn = sqlite3.connect(":memory:")
        conn.executescript(SQLITE_SCHEMA_PATH.read_text(encoding="utf-8"))
        conn.close()
    except Exception as exc:
        print(f"[dev_server] SQLite 降级 DDL 自检失败，拒绝启动: {exc}", file=sys.stderr)
        return 2
    try:
        hotspots = json.loads(HOTSPOTS_PATH.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"[dev_server] hotspots.json 读取失败，拒绝启动: {exc}", file=sys.stderr)
        return 2
    fixture_override = None
    if args.fixture:
        try:
            fixture_override = json.loads(Path(args.fixture).read_text(encoding="utf-8"))
        except Exception as exc:
            print(f"[dev_server] --fixture 读取失败，拒绝启动: {exc}", file=sys.stderr)
            return 2

    store = PlayerStore(content, int(time.time() * 1000))
    if isinstance(fixture_override, dict) and isinstance(fixture_override.get("snapshot"), dict):
        # 浅合并（M0 遗留能力，仅供人工对照；不参与业务判定）
        store.snapshot.update(fixture_override["snapshot"])
    FortressHandler.store = store
    server = ThreadingHTTPServer(("127.0.0.1", args.port), FortressHandler)
    # 真端口：--port 0 时由系统分配，必须报出来（e2e 脚本按 listening port=<n> 解析，
    # 不要让人去猜 8765 是否被占——那会让测试变成"偶尔失败"）
    bound_port = server.server_address[1]
    print(f"[dev_server] listening port={bound_port}", flush=True)
    print(f"[dev_server] 监听 127.0.0.1:{bound_port}；9 条端点就绪"
          f"（{len(WRITE_ROUTES)} 条真实派发 + 幂等表，{len(UNIMPLEMENTED_ROUTES)} 条 M3+ 留白）；"
          f"Ctrl+C 退出", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
