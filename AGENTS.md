# AGENTS.md · 鸦巢堡：暗潮余烬

> 接手工程的最小阅读路径、职责边界与现行红线。本文件不是策划案，也不是开发日志。历史说明与逐版记录已归档至 `old/`，逐条索引见 [`docs/DOCUMENT_ARCHIVE.md`](docs/DOCUMENT_ARCHIVE.md)。

## 1. 接手规则

1. **先定位，再读取。** 先读本文件与 [`README.md`](README.md)、[`docs/CURRENT_STATUS.md`](docs/CURRENT_STATUS.md)，再按第 4 节选择任务模块；只读入口、合同、目标函数 / ID、直接调用者和相关测试。大型 JSON 只取目标记录，不递归加载全工程、全部 PNG 或 `old/` 全部文档。
2. **按职责修改。** UI / 动画任务不改伤害、行动资格、奖励或存档；剧情内容任务不重写引擎；工坊任务不默认改线上服务。确需跨模块时说明接口与影响。
3. **区分源、产物、草稿、历史。** 正式资源 ≠ 候选，编译产物 ≠ 编辑源，离线发布 ≠ 线上批准，视觉别名 ≠ 正式战斗注册。历史文档与当前代码冲突时，以实际加载路径、注册表、登记基线及现行状态为准，不按旧文档回退。
4. **最小覆盖补丁。** 只交付实际修改及必要新增文件，保留工程根目录相对路径与既有 UUID；新增 Cocos 资源附对应 `.meta`（由 Creator 真实生成）。不打包整个工程、草稿、缓存、依赖或无关 PNG。删除 / 迁移无法由普通覆盖 ZIP 完成，需单独说明并确认。
5. **不确定先确认。** 未授权的新职业 / 数值 / 成长、玩法规则、线上权威、存档迁移、批量覆盖已审核资源或删除文件，先向用户确认。常规局部实现无需重复确认。
6. **正式派工入口。** 先读 `old/docs/launch-management/README.md`（历史治理入口，已原样归档）与 `docs/launch-management/{baseline,tasks,ownership}.json`；修改前执行 `python tools/launch-management/manage.py verify`，登记精确路径与跨所有者审批，再执行 `preflight`。治理基线不是正式发行批准。

## 2. 最小阅读路径

| 接手任务类型 | 必读顺序 |
|---|---|
| 所有接手者 | `README.md` → `AGENTS.md`（本文）→ `docs/CURRENT_STATUS.md` |
| 结构 / 模块 / 流程 | `docs/PROJECT_STRUCTURE.md` → 对应 `assets/scripts/` 入口 |
| 测试 / 门禁 / 验收 | `docs/ENGINEERING_GATES.md` → `package.json` scripts → `tools/engineering/gate.py` |
| 历史合同溯源 | `docs/DOCUMENT_ARCHIVE.md` → `old/<path>`（只读，不改字节） |
| 正式派工与审批 | `old/docs/launch-management/README.md`（历史治理入口，已原样归档）→ `baseline.json` / `tasks.json` / `ownership.json` / `integration/release-blockers.json` |

## 3. 现行冻结与红线（不可自行突破）

| 红线 | 具体要求 |
|---|---|
| 三机制冻结 | 阵法、绝学替换、形态切换保持冻结，除非用户明确要求不改变 |
| 追击禁用 | `followup` 追击追加攻击禁用；既有剧情追兵的 `enemyAI.kind=pursuit` 是移动 AI，不是追击追加攻击 |
| 范围延期 | PVP / 赛季延期，不占主线关键路径 |
| 28 角色绑定 | 保留 `GothicBattleArt.ts` 28 条视觉别名但**暂不认定正式战斗注册**；冻结新关卡 `actorVisuals`；正式包 `__actor__` 命中 0、28 条 `initialFacing` 全为 1；双签核前不写入权威映射 |
| 历史哈希 | 不改写 DEV1143 旧指纹、父基线、20 补丁历史、`old/` 内任何 md 及历史 handoff 哈希；暂停线上权威结算，待 A02 新 profile 审批 |
| 元数据 | 不伪造 `.meta`、UUID 或 Creator 导入结果；不手工伪造 `rigSha256` 或批准字段 |
| 审批 | 不自行 `approval`、不自行 accepted、不把 60 新增 + 21 修改（用户决策时的归档前漂移快照）顺带批准 A08 / A11 经济参数；`productionApproved=false` 与 `pending_acceptance_not_release` 保持原状 |
| 门禁 | 不关闭检查、不修改测试桩、不更新基线哈希来掩盖失败；不恢复旧剧情事件 `s02-round2` / `s02-pursuer-attack` |
| 生产边界 | 工作区外无正式部署；抽卡 / 经济 / 英雄获取维持 `productionEnabled=false`；G0 / G1 正式验收不启动；Creator 实机 / 真机由人类验收 |
| 归档 | `old/` 内 md 只作历史追溯，不得修改内容或哈希 |

### 10 项已拍板决策（逐条对齐）

1. **28 角色绑定选 A**：保留 28 条视觉别名，暂不认定正式战斗注册；冻结新关卡 `actorVisuals`；按 DEV1209 / DEV1215 补权威身份表与 Creator 实机签核；同步刷新过期文档与阻断记录。
2. **基线漂移（用户决策时的归档前漂移快照：60 新增 + 21 修改、0 项缺失）选 A**：登记 `RH-A00-G1-INTEGRATED-003-CANDIDATE`，保留父基线 `INTEGRATED-002-CANDIDATE` 与 20 补丁历史不动，补 4 条跨所有者 / 受保护审批，刷新 QA-004 / 006 / 010 等过时阻断；保持 `pending_acceptance_not_release`、`productionApproved=false`；不得顺带 approved A08 / A11。
3. **G0 / G1 正式验收**：不启动，继续候选迭代。
4. **DEV1143 旧指纹**：维持旧指纹，不改写历史哈希，暂停线上权威结算（待 A02 新 profile 审批）。
5. **旧剧情事件 `s02-round2` / `s02-pursuer-attack`**：系测试用内容，如有更完善可删除；不恢复旧事件，允许更新对应测试与 `audit_mainline.py --strict` 预期。
6. **首发范围**：必须先正式接入登录 SDK 与服务端战斗票据，在线闭环为首要前置。
7. **工作区外部署**：无正式部署，无真实 DB / 认证 / HTTPS / CDN / 监控 / 签名包。
8. **抽卡 / 经济 / 英雄获取**：暂时维持测试态，`productionEnabled=false` 不变。
9. **全量门禁**：已授权在独立可丢弃副本执行 `launch_gate.py`、`gate.py release`，本轮尚未执行。
10. **Creator 实机 / 真机验收**：由人类验收；目前不具备全量验收条件（`G1-06=blocked`、`visual_status=not_run`）。

### 归档后漂移实测口径（只读复核）

上述「60 新增 + 21 修改、0 项缺失」是**用户决策时的归档前漂移快照**；本次将 96 个历史 md 原样移入 `old/` 后，只读实测 `python -B tools/launch-management/manage.py verify --details` 结果为 `expected=2648`、`actual=2660`、`diff={missing:42, added:54, changed:44}`（`verify_integration.py` 与之一致，`manage.py ledger` 58 项零错误）。关键事实：`manage.py` 的 `tracked()` 只遍历 `TOP` + `ROOTS`（`assets`、`tools`、`server`、`tests`、`reference`、`settings`、`.creator`、`docs`），`old/` 不在 `ROOTS` 中，归档 md 按设计不进入治理哈希集合；42 个 `missing` 全部为已移入 `old/` 的历史 md（`baseline.json` 登记 44 个 md，另 2 个 `README.md`、`docs/PROJECT_STRUCTURE.md` 仍在原位并计入 `changed`）。登记 `RH-A00-G1-INTEGRATED-003-CANDIDATE` 吸收该漂移后即可恢复零漂移，但**不等同于发布授权**。

## 4. 代码模块导航表

约定：`S/` = `assets/scripts/`，`R/` = `assets/resources/`，`W/` = `tools/story-studio/`，`A/` = `tools/battle-assets/`。下表为文档缩写，不是代码 import 别名。

| 任务域 | 最小入口 |
|---|---|
| 启动与场景路由 | `S/Entry/GameLauncher.ts`、`LauncherRoutePolicy.ts`；5 个正式场景在 `assets/scenes/` |
| 战斗权威规则 / 回合 / AI / 技能 | `S/Battle/Engine/V11/Contracts.ts`、`ContentValidator.ts`、`AuthoritativeBattle.ts`、`CombatMath.ts`、`ActionScheduler.ts`、`MovementScheduler.ts`、`AlternatingTurnController.ts`、`EffectRules.ts`、`ReactionRules.ts`、`StoryBattleRules.ts`、`SnapshotCodec.ts` |
| 战斗会话与适配层 | `S/Battle/Session/BattleSessionPort.ts`、`contracts/BattleSessionTypes.ts`、`BattleReadModelProjector.ts`、`TacticalV11SessionAdapter.ts`；`S/Battle/Online/` |
| 战斗视图 / HUD / 布阵 / 触控 | `S/BattleView/V11TacticalBattleView.ts`、`core/TacticalSceneCoordinator.ts`、`combat/`、`deployment/`、`input/`、`map/`、`details/` |
| 角色外观与动作表现 | `R/story/approved_actor_catalog.json`、`S/BattleView/presentation/GothicBattleArt.ts`（`NEW_ACTOR_ART_BINDINGS`）、`CocosBattleSpineActors.ts`、`CocosBattleCutout.ts`、`BattleMotionRegistry.ts`、`BattlePresentationDirector.ts`、`A/motions.json`；制作源 `A/compile.py`、`A/characters/` |
| 剧情 / 对白 / ACG | `R/story/story_catalog.json`、`dialogue_scripts.json`、`character_presentations.json`、`S/Story/StoryModel.ts`、`StoryStageController.ts`、`StoryDialogueView.ts`、`StoryACGPlayer.ts`、`S/Presentation/` |
| 关卡与地图编译链 | `W/scenarios/<node>.json`、`W/public/scenario.js`、`W/server.js`、`W/compile_scenario.py`、`R/battle-maps/`、`R/v11packs/`、`S/BattleView/map/TacticalMapRegistry.ts` |
| 技能 / 工坊 / 联合发布 | `W/public/skill-library.html`、`W/skill-library.js`、`tools/compile-rh-dev122.ts`、`W/joint-release.dev123.js`、`W/build-runtime.dev123.js`；本地服务 `127.0.0.1:4173` |
| 英雄养成 / 装备 / 背包 | `S/HeroState/GlobalHeroStateRH.ts`、`HeroDevelopmentAccountRH.ts`、`EquipmentCatalogRH.ts`、`S/Inventory/ScopedInventory.ts`；服务端 `server/src/assets/gacha.py`、`server/src/assets/gacha-v1/` |
| 要塞 / 全局 UI | `S/Fortress/FortressModule.ts`、`FortressContracts.ts`、`State/`、`Simulation/`、`View/`、`Visual/`、`R/fortress/`；`S/Layout/` |
| 在线服务 / 权威重放 / 数据库 | `server/src/online/http_server.py`、`service.py`、`dev113_repo.py`、`dev113_training_repo.py`、`server/src/battle/replay_v11.js`、`server/src/online/runtime_fingerprint.py`、`server/src/db/`；客户端 `S/OnlineAuth/PhoneDeviceSdkPort.ts`、`S/Battle/Online/`、`S/Fortress/Online/` |
| 构建、门禁与审计 | `package.json`、`tests/tsconfig.*.json`、`tools/engineering/{gate,launch_gate,verify-runtime,release_scenes}.py`、`tools/verify_final_project.js`、`tools/architecture-audit/`、`tools/launch-management/{manage,audit_assets,audit_mainline}.py` |

默认跳过（不等于删除）：`node_modules/`、`library/`、`temp/`、`tests/.build*/`、大型 PNG / 音频 / 全量 `rig.json`、无目标问题的 `*.meta` / `*.scene` / `*.prefab`、`old/`、`A/candidates/` 旧制作稿、`.story-studio/backups/`、`server/runtime-archives/`。注意 `Dev1217LabData.ts`、`Dev1215ReviewData.ts` 等带 DEV 的模块仍被正式表现层导入，不能用 `DEV*` 通配符排除代码。

## 5. 验证入口速查

在工程根目录执行（完整说明与当前失败项见 [`docs/ENGINEERING_GATES.md`](docs/ENGINEERING_GATES.md)）：

| 命令 | 用途 |
|---|---|
| `npm run typecheck:view` | 无头视图类型检查 |
| `npm run build:ravenholdt-v35-dev122` | 核心 TS 编译（生成服务端重放所需 JS） |
| `npm run build:fortress-view` | 无头视图运行构建（多数 JS 测试依赖 `tests/.build-view-run/`） |
| `npm run test:battle-smoke` | 战斗规则回归 |
| `npm run story:studio` | 启动本地剧情 / 技能工坊（`127.0.0.1:4173`） |
| `npm run verify:final` | 严格源结构检查（缺 `.meta` 仍失败） |
| `npm run verify:runtime-bytes` / `verify:legacy-runtime` | 权威运行时字节基线 / 历史重放归档完整性 |
| `npm run test:engineering:quick` / `full` / `release` | 分层工程门禁（24 / 78 / 82 步） |
| `python -B tools/engineering/launch_gate.py --confirm-disposable-copy --out <工程外目录>` | G0 发布质量门禁（仅在独立可丢弃副本执行） |
| `python -B tools/launch-management/manage.py verify --details` / `ledger` | 治理基线与 58 项任务台账核验 |
| `python -B tools/launch-management/verify_integration.py` | 父清单与 20 补丁链完整性核验 |

## 6. 文档归档指引

- 工程原有全部历史 `.md` 已原样移入 `old/<原相对路径>`，保留原目录结构、原始字节与 SHA-256，以支持历史 handoff 哈希追溯；不得修改 `old/` 内任何文件。
- 历史引用已在代码、HTML、handoff.json 中统一加 `old/` 前缀；治理数据文件（`docs/launch-management/*.json`、`docs/cleanup_manifest.csv` 等）保持原样，不改写其登记的旧路径与哈希。
- 查历史合同 / 设计依据时，先查 [`docs/DOCUMENT_ARCHIVE.md`](docs/DOCUMENT_ARCHIVE.md) 的分类索引与硬引用标注，再按 `old/<path>` 只读打开。
- 现行口径以 `README.md`、`AGENTS.md`、`docs/CURRENT_STATUS.md`、`docs/PROJECT_STRUCTURE.md`、`docs/ENGINEERING_GATES.md` 及实际代码 / 登记基线为准。
