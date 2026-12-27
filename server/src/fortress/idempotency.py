# -*- coding: utf-8 -*-
"""幂等表（服务端侧 Python 镜像）：键 = ``(request_id, 命令体指纹)``。

M1 修复轮 / QA D4（缺陷 D4、风险 R-01）。TS 侧唯一实现在
``assets/scripts/Fortress/State/Transport/FortressTransport.ts:commandFingerprint``
与 ``FortressMockServer.dispatch``；本文件是它的 Python 镜像，**规范形逐字相同**。

为什么需要它（而不是"等 M2 再写"）：
    本期的"服务端"是 TS mock，但 04 §5 定案真服务端形态是 Python。同一份客户端如果
    在两种后端下幂等语义不同，就是最难复现的一类线上问题。两端口径由**同一份 fixture**
    自证：``tests/fixtures/fortress/idempotency-fingerprints.json``——
    两端各写一条断言去读它，谁改了规范形谁红。

三条语义（与 TS 完全一致）：
    MISS      首次见到这个 request_id：执行命令、把首次结果记进表。
    REPLAY    同 request_id + **同体**：返回首次结果，**不重复生效**（04 §2 幂等约定）。
    CONFLICT  同 request_id + **不同体**：返回 ``2023 IDEMPOTENCY_KEY_REUSED``，
              **绝不静默返回首次结果**（否则第二条命令无声消失，客户端以为成功）。
              冲突回执**不覆盖**表里的首条记录：那个键的语义仍属于第一条命令。

零第三方依赖、零 IO（表在内存里）。真落库口径见 ``server/src/db/*_schema.sql`` 的
``idempotency_log.cmd_fingerprint``。
"""
import json

# 与 assets/scripts/Fortress/FortressContracts.ts 的 FORTRESS_ERROR_CODES 同值（04 §2.8 已登记）
IDEMPOTENCY_KEY_REUSED = 2023

# 三种判定结果（字符串常量而非 enum：与 TS 侧字符串字面量可以直接对拍，不必映射）
MISS = "miss"
REPLAY = "replay"
CONFLICT = "conflict"

# 参与规范形的字段，**必须**按字典序排列（与 TS 侧 parts.push 的顺序一致）。
# 新增命令字段时，两端都要插进这个字典序位置，否则规范形分叉、指纹比对会永远不相等
# ——那会让幂等静默失效（而不是报错），是最坏的失败模式。
_FINGERPRINT_FIELDS = ("buildingId", "kind", "queueId")


def command_fingerprint(cmd):
    """命令体 → 规范形字符串（不做哈希）。

    TS 侧等价实现：``JSON.stringify`` 逐字段拼接（键名按字典序、无空白、缺省字段省略）。
    Python 侧用 ``json.dumps(sort_keys=True, separators=(",", ":"))`` 得到**逐字相同**的串：
        {"kind": "cancel", "queueId": 7}  →  {"kind":"cancel","queueId":7}
    存原串而不是 digest 的理由：命令体只有 1~2 个字段，原串能直接读、能跨语言肉眼对拍。
    """
    body = {}
    for key in _FINGERPRINT_FIELDS:
        value = cmd.get(key)
        if value is not None:
            body[key] = value
    return json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


class IdempotencyTable(object):
    """内存幂等表：``request_id -> (fingerprint, response_code, response_body)``。"""

    def __init__(self):
        self._rows = {}

    def lookup(self, request_id, cmd):
        """返回 ``(outcome, entry)``；entry 仅 REPLAY 时非 None（= 首次结果）。"""
        row = self._rows.get(request_id)
        if row is None:
            return MISS, None
        if row["fingerprint"] != command_fingerprint(cmd):
            return CONFLICT, None
        return REPLAY, row

    def remember(self, request_id, cmd, response_code, response_body):
        """只记首次结果。已存在的键**绝不覆盖**（冲突方不得抢占这个键的语义）。"""
        if request_id in self._rows:
            return False
        self._rows[request_id] = {
            "fingerprint": command_fingerprint(cmd),
            "response_code": response_code,
            "response_body": response_body,
        }
        return True

    def size(self):
        return len(self._rows)
