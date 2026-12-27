# -*- coding: utf-8 -*-
"""tests/qa-m1-final-python.py · **QA 第三轮（终验）独立探针 —— 服务端侧**

只回答一个问题：`dev_server` 的幂等接线**真的拦住了重复**吗？以及"被拒的请求不改状态"
这条（团队最容易被 `return` 顺序写错的地方）在**四种拒绝路径**上都成立吗？

四条纪律：
  1. **不复用工程的 pytest**：本文件自己 import dev_server、自己起 socket、自己比快照。
     工程的 `test_m1_dev_server_*` 我读过了，但它和产品代码是同一批人写的——
     我要的是"同一件事的第二个独立观测"。
  2. **状态比较用全字段 deepcopy 等值**，不是比 version 一个字段：version 不变而队列被改了也是缺陷。
  3. **拒绝路径逐条查**：400（体不合法）/ 400（端点↔kind 不符）/ 501（未实现）/ 404（未知）/ 2023（幂等冲突）
     / 业务拒绝 2003、2007 —— 每条都要"快照不变 + 幂等表不增行"。
  4. **形状审计单独打印**（`QA_M1_FINAL_SHAPE`）：`dev_server` 自称回执走契约 F3 的 `CommandAck`，

     我用契约字段逐条比对。这一节是**观察**，不判红——它不属于"幂等是否拦住重复"这个问题，
     但必须留痕（见 M1_QA_报告 §10 的 R3-02）。

运行：python tests/qa-m1-final-python.py ；成功标志：`QA_M1_FINAL_PY_OK <断言数>`
"""

import copy
import importlib.util
import json
import sys
import threading
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEV_SERVER = ROOT / "server" / "src" / "fortress" / "dev_server.py"
CONTENT = ROOT / "assets" / "resources" / "fortress" / "fortress_content.json"
NOW = 1_700_000_000_000

assertions = 0
sections = {}
current = ["S0"]
shape_findings = []


def sec(name):
    current[0] = name


def ok(cond, label):
    """必须成立；不成立立刻抛（退出码 1）。"""
    global assertions
    if not cond:
        raise AssertionError(label)
    assertions += 1
    sections[current[0]] = sections.get(current[0], 0) + 1


def eq(actual, expected, label):
    ok(actual == expected, "%s（期望 %r，实际 %r）" % (label, expected, actual))


def shape(cond, label):
    """形状审计：只登记，不判红（写进报告，不把 bug 断言成正确）。"""
    shape_findings.append(("OK   " if cond else "SHAPE_FINDING ") + label)


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, str(path))
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


def dev_mod(tag):
    """每次一份新模块（FortressHandler.store 是类属性，跨用例会串）。"""
    return _load("qa_dev_server_" + tag, DEV_SERVER)


def rich_store(mod, now_ms=NOW):
    content = json.loads(CONTENT.read_text(encoding="utf-8"))
    store = mod.PlayerStore(content, now_ms)
    store.clock = lambda: now_ms
    # 默认快照资源全 0 → 一切升级都 2003，会把真正的分支盖住
    store.snapshot["resources"] = {r: 10 ** 6 for r in store.snapshot["resources"]}
    return store


def snap_of(store):
    """全字段深拷贝：比 version 一个字段会漏掉"队列被改但 version 没动"这一整类。"""
    return json.loads(json.dumps(store.snapshot, sort_keys=True))


def qa_ok(kind, **kw):
    cmd = {"kind": kind}
    cmd.update(kw)
    return cmd


# ─────────────────────────────────────────────────────────────────────────────
# P1 · 幂等接线：同键同体只生效一次；同键不同体 2023 且不抢占首条
# ─────────────────────────────────────────────────────────────────────────────
def section_p1():
    sec("P1")
    mod = dev_mod("p1")
    store = rich_store(mod)
    before = snap_of(store)

    ack1 = store.dispatch("r-1", qa_ok("upgrade", buildingId="PR01"))
    eq(ack1["code"], 0, "P1.1 首次升级成功（code=0）")
    eq(ack1["replayed"], False, "P1.2 首次不是重放")
    eq(store.executions, 1, "P1.3 首次真的执行了 1 次（executions=1）")
    after_first = snap_of(store)
    ok(after_first != before, "P1.4 首次执行确实改了权威快照（否则「只前进一次」无从验证）")
    version1 = after_first["fortress"]["version"]
    queue1 = len(after_first["buildQueue"])
    eq(version1, before["fortress"]["version"] + 1, "P1.5 首次执行 version +1")
    eq(queue1, len(before["buildQueue"]) + 1, "P1.6 首次执行队列 +1")

    # 同键同体连发两次（第二发）
    ack2 = store.dispatch("r-1", qa_ok("upgrade", buildingId="PR01"))
    eq(ack2["replayed"], True, "P1.7 同 requestId + 同体 → replayed=true")
    eq(ack2["code"], ack1["code"], "P1.8 重放返回**首次**业务码")
    eq(store.executions, 1, "P1.9 重放不再执行（executions 仍是 1）")
    after_replay = snap_of(store)
    eq(after_replay["fortress"]["version"], version1, "P1.10 重放不推进 version")
    eq(len(after_replay["buildQueue"]), queue1, "P1.11 重放不再插队列项")
    eq(after_replay, after_first, "P1.12 重放前后权威快照逐字段相等（不只是 version）")
    eq(store.idem.size(), 1, "P1.13 幂等表恰好 1 行（重放不新增）")

    # 同键不同体
    conflict = store.dispatch("r-1", qa_ok("upgrade", buildingId="HL01"))
    eq(conflict["code"], 2023, "P1.14 同 requestId + 不同体 → 2023")
    eq(conflict["replayed"], False, "P1.15 冲突不是重放（不许静默回首次结果）")
    eq(store.executions, 1, "P1.16 冲突不执行命令")
    eq(snap_of(store), after_first, "P1.17 冲突不改任何权威状态")
    eq(store.idem.size(), 1, "P1.18 冲突不新增幂等记录")

    # 冲突之后，首条语义必须仍然有效
    again = store.dispatch("r-1", qa_ok("upgrade", buildingId="PR01"))
    eq(again["replayed"], True, "P1.19 冲突之后同键同体仍命中重放（首条没被抢占）")
    eq(store.executions, 1, "P1.20 首条语义仍有效且仍未重复执行")

    # 第三条：另一个 requestId 才能真的再执行一次
    ack3 = store.dispatch("r-2", qa_ok("upgrade", buildingId="HL01"))
    eq(ack3["code"], 0, "P1.21 新 requestId → 正常执行（幂等不等于全局去重）")
    eq(store.executions, 2, "P1.22 executions=2")
    eq(len(snap_of(store)["buildQueue"]), queue1 + 1, "P1.23 队列 +1（第二次真的插进去了）")


# ─────────────────────────────────────────────────────────────────────────────
# P2 · 业务拒绝 / 结构拒绝都不许改状态
# ─────────────────────────────────────────────────────────────────────────────
def section_p2():
    sec("P2")
    mod = dev_mod("p2")
    store = rich_store(mod)

    # 业务拒绝 2003：资源不足（把资源清零）
    store.snapshot["resources"] = {r: 0 for r in store.snapshot["resources"]}
    before = snap_of(store)
    rows_before = store.idem.size()
    poor = store.dispatch("b-1", qa_ok("upgrade", buildingId="PR01"))
    eq(poor["code"], 2003, "P2.1 资源不足 → 2003")
    eq(snap_of(store), before, "P2.2 业务拒绝不改权威状态")
    eq(store.idem.size(), rows_before + 1, "P2.3 业务拒绝**会**进幂等表（与 TS mock 同口径：retryable=false 即记）")
    # 重放这条业务拒绝：返回首次结果、不重新执行（"重放"不等于"重试"）
    replay = store.dispatch("b-1", qa_ok("upgrade", buildingId="PR01"))
    eq(replay["replayed"], True, "P2.4 业务拒绝的重放仍是重放")
    eq(replay["code"], 2003, "P2.5 重放返回首次业务码 2003")

    # 业务拒绝 2007：已有升级任务
    store.snapshot["resources"] = {r: 10 ** 6 for r in store.snapshot["resources"]}
    store.dispatch("b-2", qa_ok("upgrade", buildingId="PR01"))
    mid = snap_of(store)
    busy = store.dispatch("b-3", qa_ok("upgrade", buildingId="PR01"))
    eq(busy["code"], 2007, "P2.6 同一建筑再升级 → 2007")
    eq(snap_of(store), mid, "P2.7 2007 不改权威状态（队列没有多一项）")

    # 结构拒绝：未知 kind（命令层直接调）
    before = snap_of(store)
    raised = False
    try:
        store.dispatch("b-4", qa_ok("no-such-kind"))
    except ValueError:
        raised = True
    ok(raised, "P2.8 未知 kind 直接抛 ValueError（不静默吞掉）")
    eq(snap_of(store), before, "P2.9 未知 kind 不改权威状态")
    eq(store.idem.size(), 3, "P2.10 未知 kind 不进幂等表（异常发生在 remember 之前）")

    # requestId 缺省 / 非字符串：必须拒绝，不许"当新键随便跑一次"
    for bad in ("", None, 123):
        raised = False
        try:
            store.dispatch(bad, qa_ok("upgrade", buildingId="PR01"))
        except ValueError:
            raised = True
        ok(raised, "P2.11 requestId=%r 被拒绝（幂等键不允许缺省）" % (bad,))
    eq(snap_of(store), before, "P2.12 非法 requestId 不改权威状态")

    # 端点↔kind 的对照表必须完备（不接受"没有归类"的端点）
    eq(set(mod.WRITE_ROUTES) | set(mod.UNIMPLEMENTED_ROUTES) | {"SNAPSHOT"}, set(mod.ENDPOINTS),
       "P2.13 9 条端点被 WRITE / UNIMPLEMENTED / SNAPSHOT 恰好覆盖")
    eq(set(mod.WRITE_ROUTES) & set(mod.UNIMPLEMENTED_ROUTES), set(), "P2.14 两类路由不相交")
    eq(set(mod.WRITE_ROUTES.values()), {"upgrade", "cancel", "claim", "claimProduction"},
       "P2.15 写端点只对应四种写命令（collect 是客户端聚合，无端点）")


# ─────────────────────────────────────────────────────────────────────────────
# P3 · 真 HTTP 往返（socket）：重复请求 / 四种拒绝 / 状态不被污染
# ─────────────────────────────────────────────────────────────────────────────
def section_p3():
    sec("P3")
    mod = dev_mod("p3")
    store = rich_store(mod)
    mod.FortressHandler.store = store
    srv = mod.ThreadingHTTPServer(("127.0.0.1", 0), mod.FortressHandler)
    port = srv.server_address[1]
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()

    def post(path, payload, raw=None):
        data = raw if raw is not None else json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(
            "http://127.0.0.1:%d%s" % (port, path), data=data,
            headers={"Content-Type": "application/json"}, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read().decode("utf-8"))

    def get_snapshot():
        with urllib.request.urlopen("http://127.0.0.1:%d/fortress/snapshot" % port, timeout=10) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))

    try:
        status, body = get_snapshot()
        eq(status, 200, "P3.1 GET /fortress/snapshot 200")
        eq(body["data"]["snapshot"]["fortress"]["version"], 0, "P3.2 初始 version = 0")

        cmd = {"kind": "upgrade", "buildingId": "PR01"}
        st1, b1 = post("/fortress/upgrade", {"requestId": "h-1", "cmd": cmd})
        eq(st1, 200, "P3.3 首次写 200")
        eq(b1["code"], 0, "P3.4 首次写业务码 0")
        eq(b1["data"]["replayed"], False, "P3.5 首次不是重放")
        v1 = b1["data"]["snapshot"]["fortress"]["version"]
        q1 = len(b1["data"]["snapshot"]["buildQueue"])
        eq(v1, 1, "P3.6 首次 version=1")

        # 同键同体再发（HTTP 层，模拟"客户端没收到回执又重发"）
        st2, b2 = post("/fortress/upgrade", {"requestId": "h-1", "cmd": cmd})
        eq(st2, 200, "P3.7 重发 200（幂等不是错误）")
        eq(b2["data"]["replayed"], True, "P3.8 HTTP 层第二次 replayed=true")
        eq(b2["data"]["snapshot"]["fortress"]["version"], v1, "P3.9 HTTP 重放不推进 version")
        eq(len(b2["data"]["snapshot"]["buildQueue"]), q1, "P3.10 HTTP 重放不再插队列项")

        # 同键不同体
        st3, b3 = post("/fortress/upgrade", {"requestId": "h-1",
                                             "cmd": {"kind": "upgrade", "buildingId": "HL01"}})
        eq(b3["code"], 2023, "P3.11 HTTP 层同键不同体 2023")
        st4, b4 = get_snapshot()
        eq(b4["data"]["snapshot"]["fortress"]["version"], v1, "P3.12 2023 不改状态（version 仍 1）")

        # ── 四种拒绝路径：状态与幂等表都不得变 ────────────────────────────────
        snap_before = json.loads(json.dumps(store.snapshot, sort_keys=True))
        rows_before = store.idem.size()

        st, b = post("/fortress/upgrade", {"requestId": "d-1",
                                           "cmd": {"kind": "cancel", "queueId": 1}})
        eq(st, 400, "P3.13 端点↔kind 不符 → 400")
        st, b = post("/battle/settle", {"requestId": "d-2", "cmd": cmd})
        eq(st, 501, "P3.14 未实现端点 → 501")
        st, b = post("/fortress/nope", {"requestId": "d-3", "cmd": cmd})
        eq(st, 404, "P3.15 未知端点 → 404")
        st, b = post("/fortress/upgrade", None, raw=b"not-json")
        eq(st, 400, "P3.16 非法 JSON 体 → 400")
        st, b = post("/fortress/upgrade", {"requestId": "d-5"})
        eq(st, 400, "P3.17 缺 cmd → 400")
        st, b = post("/fortress/upgrade", {"cmd": cmd})
        eq(st, 400, "P3.18 缺 requestId → 400")

        eq(json.loads(json.dumps(store.snapshot, sort_keys=True)), snap_before,
           "P3.19 六条拒绝路径都没有改动权威状态")
        eq(store.idem.size(), rows_before, "P3.20 六条拒绝路径都没有新增幂等记录")

        # 业务拒绝也走 HTTP：2003
        store.snapshot["resources"] = {r: 0 for r in store.snapshot["resources"]}
        snap2 = json.loads(json.dumps(store.snapshot, sort_keys=True))
        st, b = post("/fortress/production/claim", {"requestId": "d-7",
                                                    "cmd": {"kind": "claimProduction"}})
        ok(st == 200 and b["code"] in (0, 2019), "P3.21 产出领取端点可达（200，业务码 %r）" % b["code"])
        check = store.snapshot
        eq(check["resources"], snap2["resources"], "P3.22 领取端点不凭空造资源（资源仍是 0）")

        # 合法升级后 GET 仍能看到真值（不是"写进另一个地方"）
        store.snapshot["resources"] = {r: 10 ** 6 for r in store.snapshot["resources"]}
        st, b = post("/fortress/upgrade", {"requestId": "h-9",
                                           "cmd": {"kind": "upgrade", "buildingId": "PR01"}})
        eq(st, 200, "P3.23 新 requestId 可再次升级")
        st, b = get_snapshot()
        eq(b["data"]["snapshot"]["fortress"]["version"], 2, "P3.24 GET 读到的就是写进去的（version=2）")
    finally:
        srv.shutdown()
        srv.server_close()
        th.join(timeout=5)


# ─────────────────────────────────────────────────────────────────────────────
# P4 · 形状审计（观察，不判红）：ack 是否真的符合契约 F3 的 CommandAck
# ─────────────────────────────────────────────────────────────────────────────
def section_p4():
    """形状审计（观察，不判红）。

    契约 F3（`FortressContracts.CommandAck`）：
      成功 payload = `UpgradeSuccess` 等（含 `ok: true` + `snapshot`）；
      业务失败 payload = `CommandFailure`（含 `ok: false`）；
      只有**传输失败**才是 `payload = null`。
    客户端的判定式（`FortressClient.ts:139-146`）是 `ok = payload !== null && payload.ok === true`。
    所以"payload 里有没有 ok 字段"不是风格问题：缺了它，客户端会把成功读成失败。
    """
    sec("P4")
    mod = dev_mod("p4")
    store = rich_store(mod)

    ack = store.dispatch("s-1", qa_ok("upgrade", buildingId="PR01"))
    payload = ack.get("payload")
    shape(isinstance(payload, dict), "P4.1 成功回执 payload 是对象（契约 F3 要求 UpgradeResult）")
    shape(isinstance(payload, dict) and payload.get("ok") is True,
          "P4.2 成功回执含 payload.ok === true（实际 keys=%r）"
          % (sorted(payload.keys()) if isinstance(payload, dict) else payload,))
    shape(isinstance(payload, dict) and isinstance(payload.get("snapshot"), dict),
          "P4.3 成功回执 payload 内含 snapshot（UpgradeSuccess 的必填字段）")
    shape(ack.get("retryable") is False, "P4.4 成功回执 retryable=false")

    store.dispatch("s-2", qa_ok("upgrade", buildingId="PR01"))          # 2007（PR01 已在升级）
    c = store.dispatch("s-2", qa_ok("upgrade", buildingId="HL01"))      # 2023（同键不同体）
    shape(c.get("code") == 2023, "P4.5 同键不同体回执 code=2023")
    shape(c.get("payload") is None or (isinstance(c.get("payload"), dict) and c["payload"].get("ok") is False),
          "P4.6 2023 回执的 payload 是 CommandFailure 或 null（实际 %r）" % (c.get("payload"),))

    store2 = rich_store(dev_mod("p4b"))
    store2.snapshot["resources"] = {r: 0 for r in store2.snapshot["resources"]}
    fail = store2.dispatch("s-3", qa_ok("upgrade", buildingId="PR01"))
    fp = fail.get("payload")
    shape(isinstance(fp, dict) and fp.get("ok") is False,
          "P4.7 业务失败回执含 payload.ok === false（CommandFailure 的判别字段，实际 keys=%r）"
          % (sorted(fp.keys()) if isinstance(fp, dict) else fp,))
    shape(store.idem.size() == 2, "P4.8 成功 + 业务拒绝各占一行（失败命令也进幂等表，与 TS mock 同口径）")

    # 把 dev_server 的回执真的喂给客户端的判定式，看它读出什么
    def client_says_ok(a):
        p = a.get("payload")
        return (p is not None) and (p.get("ok") is True)

    shape(client_says_ok(ack),
          "P4.9 用客户端判定式读这份成功回执 → ok=%r（True 才表示「成功被认成成功」）"
          % (client_says_ok(ack),))
    shape(fail.get("retryable") is True,
          "P4.10 dev_server 没有 transport 失败路径（retryable 恒 false）；"
          "HTTP 掉线时 retryable=true 的回执只能由客户端/传输层合成（M2-2D 要显式定这条）")


def main():
    section_p1()
    section_p2()
    section_p3()
    section_p4()
    print("QA_M1_FINAL_PY_SECTIONS " + " ".join("%s=%d" % (k, v) for k, v in sorted(sections.items())))
    for line in shape_findings:
        print("QA_M1_FINAL_SHAPE " + line)
    print("QA_M1_FINAL_PY_OK %d" % assertions)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except AssertionError as exc:
        print("QA_M1_FINAL_PY_FAIL %s" % exc)
        raise SystemExit(1)
