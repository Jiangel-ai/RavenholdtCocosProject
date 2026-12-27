# G0 基线证据（本次重跑）

环境：合并归档副本，Node v22.16.0，项目内 TypeScript；无 Cocos Creator 实机/真实线上服务，媒体缺失已单列。

| 检查 | 命令 | 结果 |
|---|---|---|
| 类型编译 | `node node_modules/typescript/bin/tsc -p tests/tsconfig.view-run.json --pretty false` | exit 0 |
| 正式角色 | `node tests/run-approved-actors.js` | exit 0；28 registered, 448 battle motions, 28 story mounts；模拟纹理 |
| 双回合 | `node tests/run-story-turn-modes.js` | exit 0；STORY_TURN_MODES_OK 161 |
| 严格场景 | `node tools/verify_final_project.js` | exit 1；DEV1220.scene 不在5个正式场景清单 |
| 运行时 | `python tools/engineering/verify-runtime.py` | exit 1；AlternatingTurnController.ts, ContentValidator.ts, Contracts.ts, TacticalPlaytestController.ts 源指纹差异 |
| 剧情回归 | `node tests/run-story-s34-battle.js` | exit 1；0-2 达成胜利/4轮，旧事件断言 s02-round2 未通过；后续用例未执行 |
| 媒体核对 | `python tools/launch-management/audit_assets.py` | exit 0；28 rig 合同匹配、144 PNG块CRC通过、752缺图已报告；非真实视觉门禁 |
| 完整资源门禁 | 同上加 `--require-complete` | exit 1；预期的缺图阻断，不关闭门禁 |
| 源治理基线 | `python tools/launch-management/manage.py verify` | exit 0；2458路径字节一致 |
| 任务台账 | `python tools/launch-management/manage.py ledger` | exit 0；58任务，无循环或不合法责任登记 |

未执行全量测试、Creator导入与真机、在线生产、版权审批。未修复上述失败，分别交 A14/A02/A04/A13 负责；不能用治理基线代替上线批准。

治理及资源工具新增 10 项 unittest 均通过（真实基线、归属、漂移、冲突、保护、延期和循环依赖、实际资源扫描、PNG损坏与尺寸）；另执行 ZIP 正常登记通过、路径穿越拒绝、未登记/跨所有者拒绝、A10 延期 preflight 拒绝。初次安装本 A00/A13 联合治理补丁是 bootstrap：安装前留存用户本地 AGENTS.md、V2 和已有同名文件，安装后验证基线与台账；之后的业务补丁才按登记门禁办理。A13 状态 blocked 表示真图验收未完成，并不阻止交付只读审计报告。

## 2026-12-13 精简候选更新

新治理基线 `RH-DEV1220-P09-A00-G0-CLEAN-001`，详细证据在 `cleanup/validation.md`。本页上半部分是父基线历史证据，未改写历史结果。正式场景、权威运行时、旧剧情事件门禁重新执行仍失败。A01/A06 代码已纳入候选，不代表生产验收。

最新候选 `RH-DEV1220-P09-A00-G0-CLEAN-002`：根据更新审批移出 A 类 323 个文件；详见 `cleanup/validation.md`。上一候选的验证记录作为历史保留。

## A00-02 集成候选

当前 `RH-DEV1220-P14-A00-G0-INTEGRATED-001`：CLEAN-002 + A01-02/A01-03/A02-01/A05-01/A14-01，39 条前后哈希，37 个独立路径，2 个重叠文件精确顺序覆盖。新源基线 2502 项。历史记录不改；执行证据及未关闭门禁见 `integration/validation.md`。
