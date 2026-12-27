# A04-01 主线内容生产入口（G0，待验收）

当前基线 `RH-DEV1220-P05-A00-G0-001`。先装 A00-01/A13-01 补丁，再装本补丁。基线源字节未修改。本轮为用户要求的下一步只读盘点及制作准备，不假定 A00-01 已经验收；后续 A04-02 仍须等台账前置任务通过。首发规模仍待定；异步 PVP 和赛季延期。

## 最小阅读路线

- A04 首先看本页与 `first_batch.md`；从 `sections.csv` 取任务相关行；需要完整触发器、胜负、奖励、引用时只看 `inventory.json` 中对应 section/event。不要把整份资源台账及全工程读入上下文。
- A13 接收 `first_batch.md` 的资源交接和 `brief_template.md`；结合 `../art/production_requests.csv` 对应 ART 编号，不按标题提前绘制正式图。
- A02/A14 查 `base03.md`；A05 查编译证据。A06/A08 查原奖励配置，不假定这是正式线上奖励。

运行（工程根目录，Python 3.8+）：

```bash
python tools/launch-management/audit_mainline.py
python tools/launch-management/audit_mainline.py --out docs/launch-management/mainline
python tools/launch-management/audit_mainline.py --strict
python tools/story-studio/compile_scenario.py
python -m unittest discover -s tools/launch-management -p 'test_*.py' -v
```

普通扫描检查已发布源、线性解锁前置、剧情与战斗绑定、源与产物的事件 ID/触发器/表现引用。`--strict` 还将旧回归引用缺失判为失败，目前预期非零。不进入草稿目录，不发布内容，不执行战斗，也不替代 A05 编译器或 A14 上线门禁。`--out` 仅写报告；每次刷新将覆盖生成的 inventory/sections，人工策划意见记录于其他文档。历史扫描以 sourceHashes 追踪。数据中的 `approvedForRelease=false` 表示本轮无上线验收证明，不代表制作人否定了既有剧情。后续通过人工审批及独立验收台账记录，而不是改脚本使所有行自动通过。

## 当前事实

第一卷「灰烬继承者」8章42节；2节有文本及离线战斗登记，1节空脚本，39节未绑定脚本。现有 catalog 中 `battleScenarioId` 为空，但 0-1/0-2 通过 `offline_battle_catalog.json` 另行登记；不能仅凭 catalog 字段断言没有战斗。第一卷之外的四卷未列章节。两个关卡源和编译产物的六个事件 ID、触发条件、表现引用一致。0-1 有一个未被关卡源事件绑定的 presentation-1，记录待核，不判定废弃。两节关卡均未显式覆盖 turnMode，沿用包默认机制，不擅自指定正式回合模式。

缺图源于精简归档：背景与地图存在，艾莉亚、洛恩立绘引用缺实际图片；不将缺图自动列为重绘需求。完整资源、版权及真机需要 A13/A14/A15 核对。两个现有节点的账号经验配置为 base 20 / firstClear 80，现有配置不等于已批准经济或实际线上发奖。

## 完成状态

A04-01 盘点已交付；BASE-03 策划预期、真实完整素材、连续主线在线闭环仍待。未制作新正式剧本、未改关卡/数值、未修掉旧断言、未改任何资源、未发布。A04-02 仍 queued，待 A04-01/A02-02/A05-01/A06-02 验收；A04 可先准备非正式分镜和资源清单，正式内容修改须登记并审批。所有涉及共享源、编译输出、资源的变更由对应 Agent 合并。
