# 历史文档归档索引

> 本文件索引工程根 `old/` 中的 **96 个历史 `.md`**。全部文件以 `old/<原相对路径>` 原样归档，保留原目录结构与原始字节 / SHA-256，**未修改 `old/` 内任何文件内容或哈希**，使历史 handoff、交接清单与基线中的哈希仍可追溯。
>
> 现行口径以 [`README.md`](../README.md)、[`AGENTS.md`](../AGENTS.md)、[`docs/CURRENT_STATUS.md`](CURRENT_STATUS.md)、[`docs/PROJECT_STRUCTURE.md`](PROJECT_STRUCTURE.md)、[`docs/ENGINEERING_GATES.md`](ENGINEERING_GATES.md) 为准。历史文档与现行状态冲突时，不按旧文档回退用户的新改动。

## 引用修复与不改写范围

- 代码、HTML、`handoff.json` / `launch-handoff.json` 中对上述 md 的**路径字符串**已统一加 `old/` 前缀，共修复 33 个文件、95 处引用；哈希值本身未改。
- `tools/launch-management/manage.py` 的 `TOP` 列表保留根 `README.md`（由新写的现行 README 补齐）；`tools/launch-management/verify_integration.py` 中的 `AGENTS.md` 治理例外判断保持原样。
- 治理数据文件（`docs/launch-management/*.json`、`docs/launch-management/*.csv`、`docs/cleanup_manifest.csv`、历史 governance ZIP）未改写，仍登记原路径与历史哈希；其漂移由候选基线治理流程统一处理，不通过篡改历史数据消除。
- 标注 **［硬引用］** 的文件被现行脚本 / 测试 / `handoff.json` 按 `old/<path>` 直接读取或登记，删除或改名会破坏可追溯性与测试，必须保留。

## 1. 根目录历史说明（3）

| 归档路径 | 用途摘要 |
|---|---|
| `old/AGENTS.md` — **［硬引用］** | 旧版接手规则、模块导航与治理派工入口，已被现行 `AGENTS.md` 取代 |
| `old/README.md` | DEV1220 最终美术 / 动作 / UI 人工验收版历史说明与逐版汇总 |
| `old/Ravenholdt_Launch_Development_Plan_V2.md` — **［硬引用］** | 正式上线开发规划 V2.0（主线优先），历史产品 / 任务依据 |

## 2. 历史 DEV 与技术参考（17）

| 归档路径 | 用途摘要 |
|---|---|
| `old/docs/BATTLE_ASSET_STANDARD.md` | 战场资源与动作 / 分件制作规范 v1 |
| `old/docs/DEV1208_IMPORT.md` | 角色原始资源预置、 Creator 导入与正式注册门禁说明 |
| `old/docs/DEV1209_AUTHORITY.md` | 28 角色权威身份核对与绑定保护流程 |
| `old/docs/DEV1210_SHOWCASE.md` | 独立浏览器角色动作检视入口与验证方式 |
| `old/docs/DEV1211_VISUAL.md` | 透明凸包、持握 / 接缝视觉诊断与死亡贴地预览 |
| `old/docs/DEV1212_REFINE.md` | 重武器与衣摆角色局部表现补偿及静态 / 待机对照 |
| `old/docs/DEV1213_GROUNDING.md` | 死亡贴地表现层接入与重点姿态复验说明 |
| `old/docs/DEV1214_ACTOR_ROLLBACK.md` | 新角色静态 / 动态表现切换、朝向保持与回退保护 |
| `old/docs/DEV1215_NATIVE_REVIEW.md` | Creator 原生检视组件、601 资源预检与 28 角色签核交接表 |
| `old/docs/DEV1216_BATTLE_LAB.md` | 独立战斗演练候选（26 单位、7 组 2v2）的生成与验收说明 |
| `old/docs/DEV1217_STORY_SKILL_LAB.md` | 剧情展示与技能表现候选演练说明 |
| `old/docs/DEV1219_ROSTER.md` | 统一角色合同、候选模板 ID 与拟正式绑定候选 |
| `old/docs/DEV1220_MANUAL_ACCEPTANCE.md` | DEV1220 人工验证手册（美术 / 动作 / UI） |
| `old/docs/DEVELOPMENT_REFERENCE.md` | 合并版历史开发规则与接口参考（按需查单节） |
| `old/docs/PROJECT_STRUCTURE.md` | DEV1220 时期工程结构说明，已被现行结构文档取代 |
| `old/docs/V11_COMBAT_E0-E4_REFACTOR.md` | V11 战斗底层 E0–E4 重构记录 |
| `old/docs/V11_COMBAT_E5-E6_REFACTOR.md` | V11 战斗引擎 E5–E6 重构记录 |

## 3. 客户端预览、重构与执行方案（10）

| 归档路径 | 用途摘要 |
|---|---|
| `old/docs/client/story-battle-preview-v1/README.md` — **［硬引用］** | A03-02 权威主线战棋视图开发候选说明 |
| `old/docs/client/story-fortress-preview-v1/README.md` | A03-04 联网要塞与养成导航开发候选说明 |
| `old/docs/client/story-growth-preview-v1/README.md` — **［硬引用］** | A03-03 联网英雄、装备、背包与奖励回执候选说明 |
| `old/docs/client/story-preview-v1/README.md` — **［硬引用］** | A03-01 客户端联网主线导航开发候选说明 |
| `old/docs/refactor/P0-P3_状态所有权与交接.md` | V11 战术视图 P0–P3 状态所有权与阶段交接现况 |
| `old/docs/refactor/P0-P3_迁移与验收报告.md` | V11 战术视图重构 P0–P3 迁移与验收报告 |
| `old/docs/refactor/P0_baseline.md` | 用户上传工程基线 P0 与旧测试诊断 |
| `old/docs/refactor/P4-P5_模块状态迁移与验收报告.md` | V11TacticalBattleView P4–P5 状态迁移与验收报告 |
| `old/docs/refactor/V11_P4_P5_模块拆分与回归报告.md` | V11 战术 UI P4/P5 模块拆分与回归报告 |
| `old/docs/refactor/V11_模块与状态拆分执行方案_V1.0.md` | V11TacticalBattleView 模块与状态拆分执行方案 V1.0 |

## 4. 上线治理、主线与英雄批次（41）

| 归档路径 | 用途摘要 |
|---|---|
| `old/docs/launch-management/README.md` | A00-03 正式开发治理入口与核验命令 |
| `old/docs/launch-management/art/README.md` | A13-01 正式资源审查及主线生产需求 |
| `old/docs/launch-management/art/recovery-v1/README.md` | A13-02 正式资源恢复候选说明 |
| `old/docs/launch-management/cleanup/README.md` | A00-01 批准范围清理与新基线说明 |
| `old/docs/launch-management/cleanup/validation.md` | A/B/C 精简候选验证记录 |
| `old/docs/launch-management/deployment/managed-r1/README.md` | A14-02-R1 离线迁移与签名发布证据（候选） |
| `old/docs/launch-management/deployment/managed-v1/README.md` — **［硬引用］** | A14-02 签名托管环境验收合同（候选） |
| `old/docs/launch-management/g1/README.md` | A00-03 G1 本地候选验收与新基线说明 |
| `old/docs/launch-management/hero-battle-r1/BASE-R1.md` | PVE UI 路由候选：新入口走 pve，旧会话保留在线适配器 |
| `old/docs/launch-management/hero-battle-r1/BASE-R2.md` | 检查点与终局审计候选 |
| `old/docs/launch-management/hero-battle-r1/BASE-R3.md` | 英雄成长集成候选 |
| `old/docs/launch-management/hero-battle-r1/BASE-R4.md` | 2–4 英雄、六格候选地图与有序布阵校验 |
| `old/docs/launch-management/hero-battle-r1/BASE-R5.md` | 复用 V11 技能、冷却轮次 HUD 与终局指令 / 经验回执测试 |
| `old/docs/launch-management/hero-battle-r1/BASE-R6.md` | 关卡选择、训练前置、首领增援与 20 回合上限的本地候选 |
| `old/docs/launch-management/hero-battle-r1/BASE-R7.md` | 资源副本、配置校验与集成合同功能冻结候选 |
| `old/docs/launch-management/hero-battle-r1/BASE-R8.md` | 集成候选与最终交接（回归、战败 / 平局、并发、迁移清单） |
| `old/docs/launch-management/hero-battle-r1/HB-PVE-01A.md` | 隔离本地执行候选说明 |
| `old/docs/launch-management/hero-battle-r1/HB-PVE-02A.md` | 服务端审计协议候选说明 |
| `old/docs/launch-management/hero-battle-r1/HB-PVE-02B1.md` | 候选客户端传输、待审持久化与重试说明 |
| `old/docs/launch-management/hero-battle-r1/INSTALL.md` | Step1–Step8B 叠加安装与备份说明 |
| `old/docs/launch-management/hero-battle-r1/README.md` | RH-HERO-BATTLE-R1 Step1：拥有队伍快照与构建哈希候选 |
| `old/docs/launch-management/hero-battle-r1/STEP2.md` | 内部本地预演探针（prepare_preview / replay_preview） |
| `old/docs/launch-management/hero-battle-r1/STEP3.md` | 持久化本地测试会话仓库候选 |
| `old/docs/launch-management/hero-battle-r1/STEP4.md` | 显式 opt-in 的预览会话 HTTP 路由与 30 分钟 TTL |
| `old/docs/launch-management/hero-battle-r1/STEP5.md` | 本地结算候选说明 |
| `old/docs/launch-management/hero-battle-r1/STEP6.md` | 终局指令与测试奖励回执原子提交候选 |
| `old/docs/launch-management/hero-battle-r1/STEP7.md` | 本地测试客户端传输候选 |
| `old/docs/launch-management/hero-battle-r1/STEP8.md` | 检查点会话桥（仅本地测试） |
| `old/docs/launch-management/hero-battle-r1/STEP8B.md` | Cocos 预览入口与检查点视图绑定 |
| `old/docs/launch-management/hero-merge-r2/README.md` — **［硬引用］** | A06-04 / A03-05 / A08-03 R2 实际工程集成说明 |
| `old/docs/launch-management/integration/README.md` | A00-03 G1 候选整合说明与 20 补丁链 |
| `old/docs/launch-management/integration/validation.md` | G1 候选整合验证记录 |
| `old/docs/launch-management/mainline/README.md` | A04-01 主线内容生产入口（G0，待验收） |
| `old/docs/launch-management/mainline/base03.md` | BASE-03：0-2 剧情事件回归（待审批，非已修复） |
| `old/docs/launch-management/mainline/brief_template.md` | 单节主线制作交接模板 |
| `old/docs/launch-management/mainline/first_batch.md` | 首批连续主线制作建议方案 |
| `old/docs/launch-management/mainline/sample-r1/README.md` — **［硬引用］** | A04-02-R1 真实 HTTP 战败重试补验 |
| `old/docs/launch-management/mainline/sample-v1/README.md` — **［硬引用］** | A04-02 连续联网主线候选验收 |
| `old/docs/launch-management/mainline/sample-v1/next-chapter-briefs.md` — **［硬引用］** | 第一章前三节候选制作简报（未批准、不发布） |
| `old/docs/launch-management/mainline/validation.md` | A04-01 验证证据与合并说明 |
| `old/docs/launch-management/validation.md` | G0 基线证据重跑记录 |

## 5. 服务端接口与架构、参考规则（21）

| 归档路径 | 用途摘要 |
|---|---|
| `old/reference/RH35_DEV83P_DOCS/README.md` — **［硬引用］** | V3.5 DEV83P 冻结规则与原创 16 技能范围（测试直接读取） |
| `old/server/src/assets/README.md` — **［硬引用］** | A06-01 统一资产事务（本地测试候选） |
| `old/server/src/assets/gacha-v1/README.md` — **［硬引用］** | A06-04 英雄召唤与专属碎片（本地测试候选） |
| `old/server/src/assets/growth-v1/README.md` — **［硬引用］** | A06-02 英雄成长与装备权威事务（本地候选） |
| `old/server/src/assets/migration.md` — **［硬引用］** | A06-01 数据迁移与业务切换方案（待审批） |
| `old/server/src/assets/reward-batch-v1/README.md` — **［硬引用］** | A06-03 多资产与多英雄经验原子批次（开发候选） |
| `old/server/src/battle/architecture/authority-v1/README.md` — **［硬引用］** | A02-01 联网战斗权威运行时（候选、仅本地验收） |
| `old/server/src/battle/architecture/story-reward-release-v1/README.md` — **［硬引用］** | A06-03-R1 显式主线奖励候选接入 |
| `old/server/src/battle/architecture/story-settlement-v1/README.md` — **［硬引用］** | A02-02 主线权威结算候选（仅隔离本地测试） |
| `old/server/src/battle/architecture/studio-release/README.md` — **［硬引用］** | A05-01 工坊至本地测试服发布合同（候选） |
| `old/server/src/db/architecture/README.md` — **［硬引用］** | A01-03 数据迁移、事务及恢复基础（候选交付） |
| `old/server/src/economy/README.md` — **［硬引用］** | A08-01 全局经济目录及奖励合同（待审批候选） |
| `old/server/src/economy/longitudinal-v1/README.md` — **［硬引用］** | A08-02 长期成长及经济平衡模拟（只读候选） |
| `old/server/src/economy/starter-review-v1/README.md` — **［硬引用］** | A08-02-R1 新手经济候选与科技时点复核 |
| `old/server/src/fortress/economy-v1/README.md` — **［硬引用］** | A07-01 要塞权威经济联动（本地候选） |
| `old/server/src/fortress/starter-tasks-v1/README.md` | A08-02-R2 starter tasks 与储备候选 |
| `old/server/src/fortress/story-fortress-v1/README.md` — **［硬引用］** | A07-01-R1 剧情 / 要塞联合本地测试候选 |
| `old/server/src/online/architecture/ADR-001.md` — **［硬引用］** | 正式后端架构与双地区隔离提案 |
| `old/server/src/online/architecture/API-v1.md` — **［硬引用］** | A01 API v1 共享合同候选 |
| `old/server/src/online/architecture/README.md` — **［硬引用］** | A01-01 国内外独立账号及区服架构交接 |
| `old/server/src/online/architecture/account-v1/README.md` — **［硬引用］** | A01-02 账号登录及管理合同候选（CLEAN-002） |

## 6. 工具、工坊与门禁（4）

| 归档路径 | 用途摘要 |
|---|---|
| `old/tools/economy-studio/README.md` — **［硬引用］** | A05-02 经济工坊说明（页面与 handoff 引用） |
| `old/tools/economy-studio/review-v1/README.md` — **［硬引用］** | A05-02-R1 装备属性、新手任务及阶段奖励审核工坊（页面与 handoff 引用） |
| `old/tools/engineering/LAUNCH_GATE.md` — **［硬引用］** | A14-01 G0 发布质量门禁说明（launch-handoff 引用） |
| `old/tools/story-studio/TEST_SERVER_RELEASE.md` — **［硬引用］** | A05-01 工坊至双地区本地测试服发布说明 |
