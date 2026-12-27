# -*- coding: utf-8 -*-
"""生成 server/fixtures/golden_v1.json（04 §5 golden 单向对齐）。

server 是唯一权威：每条 case 的 expect 由本文件按 S1 派工 §2.1.1 的同一公式
**独立算出**，不是从 TS 抄来的。客户端 FortressSimulation.computeSettle 只读匹配，
不匹配 = 客户端错，不得反向改 golden 让两边一致（04 §5 单向对齐）。
固定随机种子 random.seed(20261108)，零第三方依赖。
"""
import json
import math
import random
from pathlib import Path

SEED = 20261108
GENERATED_BY = "server/generate_golden.py"


def compute_settle(inp):
    """S1 §2.1.1 唯一公式（时间钳制在先、容量钳制在后，向下取整一次）。"""
    elapsed = min(max(inp["serverNow"] - inp["lastSettledAt"], 0),
                  max(inp["capOfflineMs"], 0))
    produces = inp["produces"]
    cap = inp.get("cap", {})
    percent_bp = inp.get("percentBp", {})
    delta = {}
    capped = {}
    for r, rate in produces.items():
        raw = rate * elapsed / 3600000 * (10000 + percent_bp.get(r, 0)) / 10000
        f = math.floor(raw)
        c = math.floor(cap.get(r, 0))
        d = min(f, c)
        delta[r] = d
        capped[r] = max(f - d, 0)
    return {
        "delta": delta,
        "capped": capped,
        "nextLastSettledAt": inp["serverNow"],
    }


def build_cases():
    """7 条 fixture（04 §5 覆盖清单），固定种子生成互不相同的 input。"""
    random.seed(SEED)
    t = [random.randint(1_700_000_000_000, 1_800_000_000_000) for _ in range(7)]

    cases = [
        {
            "id": "overflow",
            "label": "溢出（大档打短任务，raw 远超仓储上限）",
            "input": {
                "lastSettledAt": t[0], "serverNow": t[0] + 3_600_000,
                "capOfflineMs": 21_600_000,
                "produces": {"wood": 360}, "cap": {"wood": 100}, "percentBp": {},
            },
        },
        {
            "id": "cap",
            "label": "封顶（离线时长被 capOfflineMs 钳制，仓储充足无溢出）",
            "input": {
                "lastSettledAt": t[1], "serverNow": t[1] + 7_200_000,
                "capOfflineMs": 3_600_000,
                "produces": {"wood": 100, "stone": 50},
                "cap": {"wood": 10000, "stone": 10000}, "percentBp": {},
            },
        },
        {
            "id": "rounding",
            "label": "四舍五入方向（raw 非整数，验证 floor 而非 round）",
            "input": {
                "lastSettledAt": t[2], "serverNow": t[2] + 3_600_000,
                "capOfflineMs": 21_600_000,
                "produces": {"wood": 360}, "cap": {"wood": 100000},
                "percentBp": {"wood": 333},
            },
        },
        {
            "id": "remain_zero",
            "label": "剩余时长=0（serverNow == lastSettledAt，elapsed=0）",
            "input": {
                "lastSettledAt": t[3], "serverNow": t[3],
                "capOfflineMs": 21_600_000,
                "produces": {"wood": 360}, "cap": {"wood": 100}, "percentBp": {},
            },
        },
        {
            "id": "remain_negative",
            "label": "剩余时长为负（serverNow < lastSettledAt，elapsed 钳为 0）",
            "input": {
                "lastSettledAt": t[4], "serverNow": t[4] - 1_000,
                "capOfflineMs": 21_600_000,
                "produces": {"wood": 360}, "cap": {"wood": 100}, "percentBp": {},
            },
        },
        {
            "id": "cross_day",
            "label": "跨日（elapsed 跨过 86400000ms 每日刷新点）",
            "input": {
                "lastSettledAt": t[5], "serverNow": t[5] + 90_000_000,
                "capOfflineMs": 172_800_000,
                "produces": {"wood": 360}, "cap": {"wood": 1_000_000}, "percentBp": {},
            },
        },
        {
            "id": "concurrent_claim",
            "label": "并发收取（双份 produces 合并结算，wood 溢出）",
            "input": {
                "lastSettledAt": t[6], "serverNow": t[6] + 3_600_000,
                "capOfflineMs": 21_600_000,
                "produces": {"wood": 720, "stone": 240},
                "cap": {"wood": 500, "stone": 1000}, "percentBp": {},
            },
        },
    ]
    for c in cases:
        c["expect"] = compute_settle(c["input"])
    return cases


def main():
    doc = {
        "version": 1,
        "generatedBy": GENERATED_BY,
        "cases": build_cases(),
    }
    out = Path(__file__).resolve().parent / "fixtures" / "golden_v1.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[generate_golden] 已写出 {out}（version={doc['version']}，cases={len(doc['cases'])}）")
    for c in doc["cases"]:
        print(f"  - {c['id']}: expect={json.dumps(c['expect'], ensure_ascii=False)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
