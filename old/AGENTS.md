# AGENTS.md · 鸦巢堡：暗潮余烬

**用途：开发 Agent 的工程导航、职责边界和最小阅读路径。** 本文件不是完整策划案，也不是历代开发日志。接手任何任务时先读本文件第 1、2 节，再按第 3 节选择与任务相关的入口；不要求通读整个工程。

**适用基线：** RH-A00-G1-INTEGRATED-002-CANDIDATE / Cocos Creator 3.8.8。从 INTEGRATED-001 独立重建20个后续候选补丁（截至A14-02）。治理整合记录见 `docs/launch-management/integration/README.md`；原 A/B/C 清理审批继续有效。治理说明见 `docs/launch-management/README.md`；清理与恢复见 `docs/launch-management/cleanup/README.md`。本地后续修改以实际文件为准；不回退用户的新改动。此为缺原图的开发候选基线，不是发布验收。

## 1. 接手规则（所有 Agent 必读）

1.  **先定位，再读取。** 按第 3 节选择任务模块，只读入口、合同、目标函数/ID、直接调用者和相关测试。大型 JSON 只取目标记录；不要递归加载全工程、全部 PNG、历史文档和测试。
2.  **按职责修改。** UI/动画任务不改伤害、行动资格、奖励或存档；剧情内容任务不重写引擎；工坊任务不默认改线上服务。确需跨模块时说明接口及影响。
3.  **区分源、产物、草稿、历史。** 正式资源不等于候选，编译产物不等于编辑源，离线发布不等于线上批准。旧文档与当前代码冲突时，先核对实际加载路径、注册表和最新补丁，不按旧文档回退。
4.  **保护已确认成果。** 28 个角色已由用户审核，非动画任务不修改其动作或贴图。既有规则记录阵法、绝学替换、形态切换冻结，追击禁用；除非用户明确要求，不改变这些约束。
5.  **不确定先确认。** 未授权的新职业/数值/成长、玩法规则、线上权威、存档迁移、批量覆盖已审核资源或删除文件，应先向用户确认具体影响；常规局部实现无需重复确认。
6.  **最小覆盖补丁。** 只交付实际修改及必要新增文件，保留工程根目录相对路径和既有 UUID；新增 Cocos 资源附对应 `.meta`。不打包整个工程、草稿、缓存、依赖或无关 PNG。删除/迁移无法由普通覆盖 ZIP 完成，需单独说明并确认。

多 Agent 并行时，建议先记录预计修改文件和共享接口，交接时列出变更与验证结果；不覆盖其他 Agent 未合并的工作。本文职责划分是阅读导航，不是文件访问权限。

**正式派工入口（A00-01）：** 先读 `docs/launch-management/README.md`，确认 `baseline.json`、`tasks.json`、`ownership.json`；V2 开发规划是当前产品/任务依据。修改前执行 `python tools/launch-management/manage.py verify`，登记精确路径与跨所有者审批，再执行 `preflight`。A13 资源任务只读 `docs/launch-management/art/README.md` 及相关 CSV；归档缺图不等于需重绘。PVP/赛季延期，不占主线关键路径。治理基线不是正式发行批准。

## 2. 工程总览与当前状态（所有 Agent 必读）

工程根目录以 `project.json`、`package.json`、`assets/`、`tools/`、`server/` 同级为准。客户端 Cocos Creator 3.8.8 / TypeScript；工坊 Node.js + 浏览器 JS + Python；服务端 Python HTTP/SQLite + Node 权威重放。`package.json` 仍为 0.9.3，不能据此判断补丁是否齐全。

``` text
assets/scripts/      客户端、战斗权威、视图、表现
assets/scenes/       Cocos 场景及节点绑定
assets/resources/    运行内容包、地图、角色、UI
tools/story-studio/  剧情、关卡、角色、技能/状态、联合发布工坊
tools/battle-assets/ 动作源、分件制作、候选、编译、检视
tools/engineering/   构建门禁、字节校验、性能
server/              在线服务、数据库、权威重放
tests/               专项测试与回归基线
reference/           批准定义、历史合同、制作输入、测试基线
docs/、README.md      结构、技术参考、历史记录（按需查阅）
.story-studio/       用户草稿、备份、技能历史、联合发布版本（按需生成）
```

**战斗架构：** 输入/视图 → `BattleSessionPort` → 本地 V11 权威引擎或在线会话适配器 → 只读模型与事件批次 → `BattlePresentationDirector` → 动作/地图/投射物/特效/HUD。表现层不另算最终伤害、奖励或权威坐标。在线和离线可能加载不同内容包。

正式路由场景为 `Fortress`、`BattlePreparation`、`Battle`、`StorySelect`、`StoryDialogue`；另有 `DEV1220.scene` 人工验收场景。路由与装配从 `assets/scripts/Entry/GameLauncher.ts`、`LauncherRoutePolicy.ts` 查起。

### 现行状态（后续补丁已改变旧 DEV1220 文档的描述）

- **角色：** 28 个正式视觉资源，448 组动作；不是 28 个已经设计完毕的独立战斗职业/技能/成长模板。13 斧砍、14 弩射、22 弓射，22 有独立拉弦手臂分件。
- **演出：** 默认 0.5 倍速，可切换 0.5 / 1 / 2 / 3 / 5 倍，保留暂停、跳过；死亡为重受击 → 短硬直 → 闪白 → 透明度递减 → 粒子消散。
- **工坊：** 28 人可用于剧情动态人物、关卡单位外观、技能预览及本地联合发布；外观选择不改战斗模板数值和技能。
- **回合：** 单关可选阵营制、敌我交替制及每轮先手；未配置沿用旧机制。阵营制目前逐个结束角色行动，无一键结束阵营回合。双模式实装范围是离线剧情战斗，不等于在线已支持。

**验证边界：** 用户已完成角色视觉审核，历次补丁有无头/模拟测试记录；本次文档未重新执行 Creator 实机、GPU、设备、生产网络或全量门禁。之前记录的一项旧剧情测试引用已不存在的事件 ID，需复现确认。传给 Agent 的精简工程可能缺少 PNG 或 Creator 缓存，先核对实际资源，不伪造贴图或元数据。

## 3. 按任务选择最小阅读范围（只读相关小节）

本节约定：`S/` = `assets/scripts/`；`R/` = `assets/resources/`；`W/` = `tools/story-studio/`；`A/` = `tools/battle-assets/`。这些是文档缩写，不是代码 import 别名。

### 3.1 战斗规则、回合、AI、技能、状态

**先读：** `S/Battle/Engine/V11/Contracts.ts`、`ContentValidator.ts` 中与任务有关的合同；`TacticalPlaytestController.ts` 对应入口。回合问题优先 `AlternatingTurnController.ts`；伤害/权威事件优先 `AuthoritativeBattle.ts`、`CombatMath.ts`、`EffectiveDamagePolicyRH.ts`。

| 细分任务 | 再查这些文件（同一 V11 目录） |
| --- | --- |
| 行动、移动、范围、位移 | `ActionScheduler.ts`、`MovementScheduler.ts`、`GridPathfinder.ts`、`SkillArea.ts`、`DisplacementRH35.ts` |
| 技能效果、状态、持续时间 | `EffectRules.ts`、`effects/CombatEffectExecutor.ts`、`effects/EffectDurationScheduler.ts`、`conditions/ConditionEvaluator.ts` |
| 反应、触发、目标 | `ReactionRules.ts`、`ReactionScheduler.ts`、`reactions/`、`triggers/`、`TargetQueryRH35.ts` |
| 部署、剧情事件、援军、胜负 | `DeploymentSession.ts`、`StoryBattleRules.ts`、`BattlefieldUnitPresence.ts`、`TacticalPlaytestController.ts` |
| 存档恢复、权威状态 | `SnapshotCodec.ts`、控制器的 `save` / `restore`，必要时 `S/Battle/Session/` |

**回合机制合同：** 工坊源使用 `turnMode: "faction" | "alternating"` 和 `firstSide: "blue" | "red"`。编译到 scenario 的 `turnMode`、`firstPicker.defaultTeamId`，每轮固定先手（工坊当前输出 `alternateByRound: false`）。运行时 scenario 配置优先于 pack profile；未配置时沿用 pack profile 或 legacy 路径。阵营制由一方完成全部行动再换边；敌我交替制双方各选择一名尚未行动的角色轮流行动，一方用尽名额后另一方完成剩余行动。不是速度排序或 CT 行动条。死亡、援军、非战斗 NPC、额外行动、轮次事件、存档需一起验证。先查 `tests/run-story-turn-modes.js`。

**跨模块条件：** 改共享权威引擎时，检查服务端重放和运行时指纹。其他任务不默认读取美术、要塞或 ACG。

### 3.2 战斗操作、HUD、地图交互与布阵界面

**先读：** `S/BattleView/V11TacticalBattleView.ts` 的目标函数，`core/TacticalSceneCoordinator.ts`、`core/TacticalFeaturePort.ts`；命令和读模型查 `S/Battle/Session/BattleSessionPort.ts`、`contracts/BattleSessionTypes.ts`、`BattleReadModelProjector.ts`。

- HUD、技能按钮、预览：`S/BattleView/combat/{BattleHUD,BattleInteractionController,BattlePredictionPanel}.ts`。
- 部署与出阵：`S/BattleView/deployment/` 下 `DeploymentController.ts`、`DeploymentHUD.ts`、`HeroRosterPanel.ts`、`HeroConfigPanel.ts`。
- 坐标、触控、拖拽、缩放：`S/BattleView/input/`、`map/TacticalMapProjection.ts`、`map/TacticalMapView.ts`、`TacticalViewportV12.ts`、`TacticalTouchCoordinatesV11.ts`。
- 详情、布局：`S/BattleView/details/`、`TacticalUILayoutV11.ts`、`common/`；涉及全局安全区再读 `S/Layout/`。

**边界：** UI 不自行修改权威状态；通过会话接口提交命令。改触控不改地图规则，改 HUD 不改回合调度。优先 `test:battle-session-ui-runtime` 或与具体手势/布阵相关的测试。

### 3.3 战斗动画、角色美术、技能演出

**先读：** `R/story/approved_actor_catalog.json`（编号、actor ID、模型、立绘、头像、动作、SHA-256），只取目标角色记录。再读 `R/ravenholdt/battle-cutout-characters/<actor>/rig.json` 的目标动作。不要遍历 28 份完整 rig。

| 目标 | 入口 |
| --- | --- |
| 角色模板 → 外观映射 | `S/BattleView/presentation/GothicBattleArt.ts`（`NEW_ACTOR_ART_BINDINGS`、`registeredActorArt`、`unitActorArtId`） |
| 挂载、原生 Spine / Cutout / 静态回退 | `S/BattleView/presentation/CocosBattleSpineActors.ts` |
| 分件采样、闪白、死亡粒子 | `S/BattleView/presentation/CocosBattleCutout.ts`；地图回退效果在 `S/BattleView/map/TacticalMapView.ts` |
| 动作语义、播放、进度 | `S/BattleView/presentation/BattleMotionRegistry.ts`、`BattleSpineMotionAdapter.ts`、`BattlePresentationDirector.ts` |
| 技能表现、投射物、命中特效 | `S/BattleView/presentation/SkillPresentationRegistry.ts`、`GeneratedSkillPresentationCatalog.ts`、`R/ravenholdt/battle-skill-presentations.json` |
| 工坊和浏览器检视 | `W/public/actor-library.js`、`presentation-preview.js`、`cutout-preview.js`；`A/showcase/viewer.mjs` |
| 制作源、编译、候选 | `A/motions.json`、`motion-overrides-dev1220.json`、`compile.py`、`characters/`、`candidates/DEV1207-integration/registration_manifest.json`（按需） |

**当前正式 28 人使用 Cutout 采样分件，不是全部原生 Spine。** 用户口头称 Spine 动画时，先区分实际加载格式。旧四英雄原生资源位于 `R/ravenholdt/battle-spine-dev1163/`、`battle-spine-dev1164/`；旧英雄和敌人分件位于 `battle-cutout-dev1168/`、`battle-cutout-dev1169/`。不要误改旧资源来修正式 28 人。

16 个动作键：`idle`、`move`、`attack`、`attack_heavy`、`cast`、`hit`、`hit_heavy`、`displaced`、`guard`、`reaction`、`heal`、`status`、`death`、`spawn`、`withdraw`、`interact`。动作语义和骨骼/插槽 ID 不随意重命名。13 = `greymoor_infantry`，14 = `greymoor_crossbow`，22 = `ember_marksman`；22 的 `body_shoot.png`、`draw_upper.png`、`draw_forearm.png` 及 `.meta` 是正式分件，不能遗漏。

**保护规则：** 正式 rig 是已审核的运行版本。旧轨道不能无损重建所有修正；`A/compile.py` 已增加批准 rig 哈希检查及保留逻辑。不要执行旧 `stage_*` / `build_*` / `import_*` 脚本直接覆盖正式资源，也不要为通过检查随意重写 `rigSha256`。确需修改已批准动作时，应隔离候选、比较变化、同步相关注册/清单、经复审后更新哈希。`A/characters/catalog.json` 和候选清单属于制作/历史台账，不替代正式目录。

**倍速合同：** `BATTLE_ANIMATION_RATES` 中 `normal=0.5`、`x1=1`、`fast=2`、`x3=3`、`x5=5`；`paused`、`skip` 为控制状态。统一视觉时钟，不能在各渲染器重复乘速率；不改变权威结算。

视觉验收需真实贴图；模拟纹理不能验证关节、遮挡或持握自然度。

### 3.4 剧情内容、对白、ACG、人物表现

**先读：** `R/story/story_catalog.json` 的目标章节/节点，`dialogue_scripts.json` 的目标脚本；`S/Story/StoryModel.ts`、`StoryStageController.ts`。

- 对白/同屏人物：`S/Story/StoryDialogueView.ts`、`StoryPresentationContracts.ts`；人物注册 `R/story/character_presentations.json`，挂载 `S/Presentation/{CharacterPresentation,CocosCharacterPresentation}.ts`。
- ACG：`S/Story/StoryACGPlayer.ts`、`StoryACGContract.generated.ts`；工坊 `W/public/acg-*.js`、`W/build-acg-client.js`。生成合同通过对应构建工具更新，不只改生成 TS。
- 战前/战中/战后剧情、解锁：`S/Story/StoryCombatTriggers.ts`、`AccountStoryState.ts`、`StoryStageController.ts`；路由需要时再读 `S/Entry/GameLauncher.ts`。
- 工坊编辑、校验、保存：`W/core.js`、`server.js`、`public/app.js`、`public/story-layout.js`；角色目录 `W/character_library.json`、`R/story/approved_actor_catalog.json`。

**边界：** 保留节点 ID、剧情事件 ID、`presentationId` 和战斗关卡 ID 的引用关系。改对白不需要读取全部战斗技能；改战中事件须核对对应关卡规则。在线剧情解锁和奖励另走 `StoryOnlineClient.ts`、服务端批准内容，不能用离线草稿替代。

### 3.5 关卡工坊、地图、剧情战斗配置

**先读：** `W/public/scenario.js`（表单与草稿）、`W/server.js` 的 `/api/scenario*`、`W/compile_scenario.py`（编译/校验/发布）。正式关卡规则源是 `W/scenarios/<node>.json`，当前归档有 `0-1.json`、`0-2.json`；先读取目标关卡，不通读全部剧情。

``` text
Tiled TMX（空间数据） + scenarios/<node>.json（关卡规则）
+ story_catalog / dialogue_scripts（剧情引用）
+ R/ravenholdt/m34-training-battle.json（基础战斗定义）
                ↓ compile_scenario.py
R/v11packs/story-battles.json + R/story/offline_battle_catalog.json
+ S/BattleView/map/TacticalMapRegistry.ts
```

- Tiled 独占地图空间数据：`R/battle-maps/<map>/*.tmx`。检查 `W/battlefield.py`、`battlefield_spatial.py`、`tools/export_tiled_battle_v11.py`，按需查 `tools/check_tactical_tilemap_v11.py`。不要手改编译产物来调整地图坐标、阻挡或出生点。
- 关卡规则负责回合模式、先手、固定单位、援军、AI、事件、胜负、临时成长、单位外观等。`actorVisuals` 是 `unitId → actor ID` 的映射，仅允许固定关卡单位（含符合条件的敌军/NPC/援军），不改变账号候选槽。
- 外观编译在成长/覆盖之后复制原模板，生成带 `__story__...__actor__<actor>` 的模板 ID；保持原数值、技能及单位实例 ID。`GothicBattleArt.ts` 解析外观别名。
- 新字段要贯通表单、保存/加载、Python 编译白名单、TS 合同/校验、运行时和必要测试。不要只在页面加下拉框。
- `story-battles.json`、离线目录和地图注册表是编译输出；常规内容变更应改源再编译。`story-dev113-approved.json` 是另一条批准内容路径，不能被离线编译覆盖。

新增权威机制时再扩展至 3.1。

### 3.6 技能/状态工坊、角色工坊、联合内容发布

工坊共享 `W/server.js` 本地服务，默认 `127.0.0.1:4173`，不是线上后台。

| 功能 | 最小入口 |
| --- | --- |
| 技能/状态编辑 | `W/public/skill-library.html`、`skill-library-ui.js`、`W/skill-library.js`、`rule-catalog.dev122.js` |
| 技能编译/实战预览 | `W/skill-preview.dev122.js` → `tools/compile-rh-dev122.ts` → V11 引擎 |
| 正式角色检视 | `W/public/actor-library.html`、`actor-library.js`、`presentation-preview.js`、`cutout-preview.js` |
| 联合发布、版本回滚、重放 | `W/public/joint-release.html`、`joint-release-ui.js`、`W/joint-release.dev123.js`、`build-runtime.dev123.js`、`runtime-overlay.dev123.js` |

技能草稿基于 `reference/RH35_DEV113P_DOCS/studio_seed.dev113p.json`，有批准源哈希、草稿 revision、引用校验及冻结规则；不要把草稿当作正式批准技能，也不要通过改哈希绕过保护。需要新增算子时，应同时检查引擎实现和工坊合同。

**区分两类发布：** `compile_scenario.py --publish` 会写入离线正式关卡产物，并按流程备份；DEV123 联合发布则在 `.story-studio/joint-releases/versions/<hash>/` 保存不可变内容与运行时快照，原子切换 `active.json`，不直接写入游戏正式资源，`productionEnabled` 为 false。不要将联合发布成功误报为 Creator 已加载新包或服务器已上线。测试默认用编译/预览或临时副本，真实发布和回滚需明确确认。

### 3.7 英雄养成、装备、背包、账号

**先读：** `S/HeroState/GlobalHeroStateRH.ts`、`HeroDevelopmentAccountRH.ts`、`HeroRosterStorageRH.ts`，以及目标功能合同。装备查 `EquipmentCatalogRH.ts`、`EquipmentGrowth16RH.ts`；背包查 `S/Inventory/{ScopedInventory,InventoryPersistence,ExpeditionSave}.ts`；UI 查 `HeroRosterViewRH.ts`、`HeroCollectionLayoutRH.ts`。

战斗接入查 `S/HeroState/HeroBattleBridgeRH.ts`、`S/Battle/Engine/V11/{HeroBattleAssemblerRH,HeroGrowthResolver,StatResolver}.ts`，数据按需查 `R/ravenholdt/hero-growth-v1.3.json` 等实际加载源。在线账号查 `OnlineHeroRosterRH.ts`、`S/Battle/Engine/HeroAccountContractsRH.ts` 及服务端相关仓库。英雄召唤/碎片查 `server/src/assets/gacha.py`、`gacha_preview.py`、`gacha-v1/` 合同及 `server/src/db/a06_gacha_mysql8_proposal.sql`。

**边界：** 区分账号永久成长、剧情临时成长和战斗快照。不要把外观 ID 当作英雄成长 ID。当前抽卡只允许显式本地测试候选，测试池/测试凭证/概率/门槛均未获正式批准；真实付费、保底、池子轮换、碎片升星成本需 A08/A11 审批。只改养成 UI 不应修改技能或服务器奖励；数值调整须核对用户设计与批准定义。

### 3.8 要塞、主界面、全局 UI

**先读：** `S/Fortress/FortressModule.ts`、`FortressContracts.ts`、`FortressContentContracts.ts`；业务查 `State/`、`Simulation/`；界面查 `View/`、`Visual/`。要塞资源查 `R/fortress/fortress_content.json`、`fortress_art_layout.json`、`hotspots.json`、`prefabs/` 中目标项。全局布局和安全区查 `S/Layout/`，场景装配查 `S/Entry/`。

在线要塞通过 `S/Fortress/Online/` 与服务端 `server/src/online/fortress_repo.py`、`server/src/fortress/` 交互。修改通用布局或导航时，验证其他正式场景。

### 3.9 在线服务、权威重放、数据库

**先读：** `server/src/online/http_server.py`、`service.py` 中目标路由；剧情/训练查 `dev113_repo.py`、`dev113_training_repo.py`，战斗查 `battle_repo.py`、`battle_event_feed.py`，剧情进度查 `story_repo.py`。客户端入口 `S/Battle/Online/`、`S/Story/StoryOnlineClient.ts`、`S/Fortress/Online/`；认证查 `S/OnlineAuth/PhoneDeviceSdkPort.ts`。

重放查 `server/src/battle/replay_v11.js`、`replay_dev112.js`、`replay_dev113p.js` 中实际使用的版本，以及 `server/src/online/runtime_fingerprint.py`。数据库查 `server/src/db/` 对应版本 SQL，区分 SQLite 现行合同与 MySQL proposal。批准记录在 `reference/RH35_DEV113_DOCS/` 等实际引用路径；不要擅自重写批准哈希、旧票据、归档运行时或数据库迁移历史。

**边界：** 保留服务端权威、幂等、事件游标、会话恢复、批准内容和运行时指纹。离线新功能不自动进入线上白名单；改共享引擎时需验证重放兼容。工坊、测试认证、开发服务不得直接暴露公网。

### 3.10 构建、工程维护、回归、资源导入

**先读：** `package.json` 的目标 scripts、对应 `tests/tsconfig.*.json`，以及 `tools/engineering/gate.py`、`verify-runtime.py`、`tools/verify_final_project.js` 中目标检查。结构审计 `tools/architecture-audit/`；历史重放归档校验 `tools/runtime-archive.py`、`server/runtime-archives/`。

只有在资源导入/场景绑定问题时才读取目标 `.meta`、场景或 `settings/`、`profiles/`。不要通过关闭检查、修改无关测试桩、伪造 UUID、更新基线哈希来掩盖问题。历史脚本名称含 DEV 不等于无用，先核对调用方再决定是否迁移或删除。

## 4. 默认跳过清单（跳过阅读 ≠ 删除）

| 文件/目录 | 何时才读取 |
| --- | --- |
| `node_modules/`、`library/`、`temp/`、`build/`、`tests/.build*/` | 依赖、Creator 导入或构建问题；产物可重建，不作为主要编辑源 |
| 大型 PNG、图集、音频、字体、所有角色 `rig.json` | 美术/表现任务的目标资源；不要批量加载进上下文 |
| `*.meta`、`*.scene`、`*.prefab` | UUID、导入、节点绑定或布局问题；按目标文件查 |
| `A/candidates/`、`A/characters/` 的旧制作稿 | 需要溯源、复现或重新制作某角色时；不要直接用旧稿替换正式版本 |
| `reference/`、`docs/DEV*.md`、长篇 README 历史章节 | 查明确的批准定义、合同、基线、制作来源或历史行为时 |
| `.story-studio/backups/`、`conflict-backups/`、`scenario-backups/` | 用户明确要求恢复、排查草稿冲突或发布回滚时 |
| `server/runtime-archives/`、旧版本重放代码 | 历史票据、回放或指纹问题；必须保留，不当成缓存 |
| `DEV1220_check_resources.py`、`resource_check.json`、`S/BattleView/presentation/Dev1220*`、`Dev1215*` | 角色验收、检视器或相关诊断；先确认是否仍被正式代码引用 |

最后一行尤其注意：某些带 DEV 的数据模块仍被正式表现层导入，例如 `Dev1217LabData.ts`、`Dev1215ReviewData.ts`。不能用 `DEV*` 通配符全局排除代码。遇到 `Dev1220ActorInspector.ts1` 类似的旁支文件时，也先查实际 import 和编译范围，不擅自清理。

### 推荐搜索方法（示例，按环境调整）

``` sh
# 只查战斗回合相关的 TS 源
rg -n 'turnMode|firstPicker|completeActor' assets/scripts/Battle/Engine/V11

# 只查工坊与编译器中外观字段的传递
rg -n 'actorVisuals|approvedActors' tools/story-studio/public/scenario.js tools/story-studio/server.js tools/story-studio/compile_scenario.py

# 跨模块排查时仍限制在源目录和文本扩展名
rg -n -g '*.ts' -g '*.js' -g '*.py' '目标符号' assets/scripts tools/story-studio server/src
```

没有 `rg` 时使用 IDE 定向搜索或等价命令。先查命中行，再读函数上下文；不要把搜索命中扩展成整目录内容。以上是阅读策略，不应据此新增全局 `.gitignore` 或删除文件。

## 5. 开发与验证命令（按任务选择）

在工程根目录执行。原工程文档要求 Node 20+、Python 3.9+、TypeScript 5.8.2；实际依赖以锁文件和工具要求为准。缺 Node 依赖时 `npm ci`；服务端任务按需安装 `server/requirements-p1b.txt`。动画制作可能另需 NumPy/Pillow，浏览器测试可能需要 Chromium。Creator 根 `tsconfig.json` 依赖生成的 `temp/tsconfig.cocos.json`，无头测试应使用 `tests/tsconfig.*.json`，不要手工伪造 Creator 缓存。

| 任务 | 建议命令（不是每次全部执行） |
| --- | --- |
| 视图类型检查 | `npm run typecheck:view` |
| 核心权威编译 | `npm run build:ravenholdt-v35-dev122` |
| 战斗规则回归 | `npm run test:battle-smoke` |
| 双回合模式专项 | `npm run build:fortress-view` 后 `node tests/run-story-turn-modes.js` |
| 正式 28 人注册/动作专项 | `npm run build:fortress-view` 后 `node tests/run-approved-actors.js` |
| 战斗演出/会话 | `npm run test:battle-presentation-cocos-mock`；`npm run test:battle-session-ui-runtime` |
| 工坊启动 | `npm run story:studio`（或 `node tools/story-studio/server.js` / `start_story_studio.bat`） |
| 剧情/关卡编译检查 | 先 `npm run build:ravenholdt-v35-dev122`，再 `npm run compile:story`（不加 `--publish`） |
| 工坊单项 | `node --test tools/story-studio/tests/s34-presentation.test.js` 等目标文件；全工坊 `npm run test:story-studio` |
| 技能/联合发布专项 | `npm run test:ravenholdt-v35-dev122` 或 `npm run test:ravenholdt-v35-dev123` |
| 地图/触控 | `npm run test:tilemap` 或相关专项 |
| 装备/养成 | `npm run test:ravenholdt-m32`、`npm run test:ravenholdt-m33`、`npm run test:ravenholdt-m34`（按任务） |
| 要塞 | `npm run build:fortress` 后 `npm run test:fortress`；UI `npm run test:fortress-view` |
| 在线/恢复 | `npm run test:ravenholdt-v35-dev113`、`npm run test:ravenholdt-v35-dev113p` 或 `npm run test:battle-phase5b1b2` |
| 结构与发布门禁 | `npm run verify:final`；`npm run test:engineering:quick` / `full` / `release`（按范围） |
| 权威字节及历史运行时 | `npm run verify:runtime-bytes`、`npm run verify:legacy-runtime` |

命令已对照 `package.json` 和测试源，本次未重跑。旧专项可能仍断言验收前的注册状态或旧动作；对照最新合同后判断失败原因，不盲目回退代码或忽略失败。修改历史基线须说明理由。

`npm run build:fortress-view` 生成 `tests/.build-view-run/`，许多 JS 测试依赖该目录；`build:ravenholdt-v35-dev122` 生成 `tests/.build/`；DEV123 构建使用 `tests/.build-dev123/`。运行测试前避免使用其他 Agent 留下的过期编译产物。结构审计、无头类型检查、模拟纹理、真实 Creator 画面、生产服务验收是不同层级，不能相互替代。

## 6. 交付与交接检查

每次开发完成后，向用户说明：

- 实现了什么、涉及哪些模块，修改文件清单或覆盖补丁；是否触及其他 Agent 的共享接口。
- 哪些正式源、生成产物、注册表、元数据需要同步，是否需要重新导入、编译或在工坊发布；默认不执行用户未授权的发布/恢复。
- 实际运行的命令、通过/失败情况；缺资源、缺依赖、旧基线冲突、未实机验证等限制。不要用“已全面通过”代替未运行的测试。
- 任何未经明确指示而采用的设计假设，以及需要用户确认的事项。补丁默认不含 `.story-studio/` 用户数据，不重置现有剧情和存档。

维护本文件：新增模块、改变入口/正式源/生成链路、修改跨模块合同或批准状态时，更新对应小节；不把每次细节修复写成冗长历史日志。若本地已比本说明更新，先修正导航再继续使用，避免其他 Agent 按旧路径开发。

## 7. 进一步参考（按需查阅）

- `docs/PROJECT_STRUCTURE.md`：原工程结构与历史迁移；其中 DEV1220 前后的未注册、旧播放节奏等描述已被后续补丁改变。
- `docs/DEVELOPMENT_REFERENCE.md`：历史技术规则与接口参考；只查任务所需章节。
- `docs/BATTLE_ASSET_STANDARD.md`：动画/分件制作标准；现行 28 人批准 rig 保护优先于旧生成流程。
- `docs/DEV1220_MANUAL_ACCEPTANCE.md`、`docs/DEV1219_ROSTER.md`：验收和角色台账的历史背景；不是当前正式注册状态的依据。
- `package.json`、实际加载器、内容校验器、最新专项测试：确认现行接口、命令及运行路径的直接入口。

**版本核对标记：** `R/story/approved_actor_catalog.json` 中应有 28 条批准记录；`BattlePresentationDirector.ts` 应含五档 `BATTLE_ANIMATION_RATES`；`compile_scenario.py` 应接受 `actorVisuals`、`turnMode`、`firstSide`；`AlternatingTurnController.ts` 应支持 `wholeFaction`；`tests/run-approved-actors.js` 与 `tests/run-story-turn-modes.js` 应存在。若缺失，先确认是否漏覆盖补丁或本地架构已经更新，不直接执行旧脚本重建。
