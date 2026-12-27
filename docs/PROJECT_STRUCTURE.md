# 工程结构与模块架构

> 现行结构说明。只描述当前目录、模块划分、主流程与资源组织；历史逐版记录见 `old/`（索引：[`docs/DOCUMENT_ARCHIVE.md`](DOCUMENT_ARCHIVE.md)）。当前状态与已拍板决策见 [`docs/CURRENT_STATUS.md`](CURRENT_STATUS.md)。

## 1. 完整目录结构

```text
RavenholdtCocosProject/
├── README.md / AGENTS.md          # 工程总览 / 接手规则与红线
├── project.json                   # Cocos Creator 3.8.8 工程入口
├── package.json / package-lock.json / tsconfig.json
├── DEV1220_check_resources.py / start_story_studio.bat / Ravenholdt.tiled-project
├── assets/
│   ├── scenes/                    # 5 个正式场景 + DEV1220.scene（developmentOnly；另有 assets/Boot.scene 预览壳）
│   ├── scripts/                   # 182 个 TypeScript 模块（见第 2 节）
│   └── resources/                 # 4 个 v11packs、story/、battle-maps/、fortress/、ravenholdt/
├── server/
│   ├── src/{online,battle,db,fortress,economy,assets}/
│   ├── fixtures/                  # 服务端测试输入
│   └── runtime-archives/          # 历史重放运行时与指纹（必须保留）
├── tools/
│   ├── story-studio/              # 剧情 / 关卡 / 技能 / 联合发布工坊
│   ├── battle-assets/             # 动作源、分件制作、候选、检视
│   ├── engineering/               # 分层门禁、字节校验、场景隔离、性能
│   ├── launch-management/         # 基线、台账、所有权、资源与主线审计
│   └── architecture-audit/        # 结构审计
├── tests/                         # 回归脚本、夹具、21 份 tsconfig.*.json
├── reference/                     # 批准定义、冻结规则、历史合同与制作输入
├── docs/
│   ├── CURRENT_STATUS.md / PROJECT_STRUCTURE.md / ENGINEERING_GATES.md / DOCUMENT_ARCHIVE.md
│   ├── cleanup_manifest.csv / validation.json
│   └── launch-management/         # 治理数据：baseline/tasks/ownership/blocker/gate-matrix 等
├── old/                           # 96 个历史 md 原样归档（保留原相对路径与 SHA-256）
├── profiles/ / settings/ / .creator/
├── .story-studio/                 # 用户草稿与备份（按需生成，默认不随补丁交付）
└── node_modules/typescript/       # 锁定 TypeScript 5.8.2
```

正式场景固定为 `Fortress.scene`（启动）、`BattlePreparation.scene`、`Battle.scene`、`StorySelect.scene`、`StoryDialogue.scene`；`assets/scenes/DEV1220.scene`（人工验收开发场景）与 `assets/Boot.scene`（编辑器预览壳，`GameLauncher` 无 `sceneRole`/`entryRoute`）在 `tools/engineering/release-scenes.json` 中登记为 `developmentOnly`，发布输入隔离工具 `tools/engineering/release_scenes.py` 显式省略两者；`tools/verify_final_project.js` 只允许该白名单内的 scene 与 5 个正式场景共存，未知多余 scene 仍失败。

## 2. 182 个 TypeScript 模块划分与三层架构

`assets/scripts/` 共 **182 个 `.ts` 文件**，按目录划分：

| 目录 | 数量 | 职责 |
|---|---:|---|
| `Battle/` | 55 | `Engine/V11/`（42）权威战斗状态、伤害、反应、移动、目标、部署、剧情事件、快照；`Session/`（6）会话端口与读模型；`Online/`（7）在线客户端与会话适配 |
| `BattleView/` | 47 | `presentation/`（15）角色外观 / 动作 / 技能演出；`map/`（5）、`input/`（4）、`deployment/`（4）、`core/`（4）、`combat/`（3）、`common/`（3）、`details/`（2）及主视图与坐标 / 布局入口 |
| `Fortress/` | 41 | `View/`（17）、`State/`（9）、`Visual/`（7）、`Simulation/`（3）、`Online/`（2）及合同 / 模块入口 |
| `Story/` | 12 | 剧情目录、阶段控制、对白、ACG、在线客户端、解锁与战斗触发 |
| `HeroState/` | 9 | 全局英雄状态、养成、装备目录与成长、英雄战斗桥、在线名册 |
| `Entry/` | 9 | `GameLauncher.ts`、`LauncherRoutePolicy.ts` 与默认关闭的本地测试壳客户端 / 视图 |
| `Layout/` | 3 | 安全区与屏幕布局服务 |
| `Inventory/` | 3 | 背包、持久化、远征存档 |
| `Presentation/` | 2 | 剧情同屏人物表现 |
| `OnlineAuth/` | 1 | `PhoneDeviceSdkPort.ts`（当前仅占位实现） |

### 三层架构

```text
输入 / 命令
   ↓
【适配层】BattleSessionPort / TacticalV11SessionAdapter / Battle/Online/*
   ↓
【权威层】Battle/Engine/V11/* 或 服务端权威会话（Node 重放 / Python HTTP）
   ↓   只读模型 + 事件批次
【表现层】BattlePresentationDirector → BattleView/* → GothicBattleArt / CocosBattleCutout / CocosBattleSpineActors → HUD / 地图 / 特效
```

- **权威层**：唯一决定最终 HP、伤害、行动资格、奖励与权威坐标。表现层不另算伤害、不写最终 HP / 奖励 / 权威坐标。
- **适配层**：`BattleSessionPort` 是视图与权威之间的命令 / 读模型 / 事件批次边界；离线走本地 V11 适配器，在线走在线会话适配器。
- **表现层**：`BattlePresentationDirector` 统一视觉时钟与事件演出；`BATTLE_ANIMATION_RATES` 提供 0.5（默认）/ 1 / 2 / 3 / 5 倍速与暂停 / 跳过，不改变权威结算。
- **在线与离线可能加载不同内容包**，不得用离线草稿替代服务端批准内容。

## 3. 游戏主流程（三条路径）

### 3.1 离线闭环（当前可玩）

`Fortress.scene` → 剧情选择 / 对白 → `BattlePreparation.scene` 布阵 → `Battle.scene` 本地 V11 战棋 → 结算 → 返回要塞。
该链路属本地候选 / 演练能力，不代表线上权威结算已生效；42 节主线中 7 节已绑定对白脚本并具备可离线战斗内容，另有 1 条支线 `line.ash-road` 2 节（`side.ash-road.1` 战斗 + `side.ash-road.2` 纯剧情），合计 8 个离线 scenario；要塞仍存在 placeholder / 空壳入口。

### 3.2 在线正式路径（未接入）

设计链路为：登录 SDK → 服务端账号 / 区服 → 服务端战斗票据 → 在线剧情与战斗会话 → 权威结算 → 资产 / 成长回执。
当前实现状态：
- `S/OnlineAuth/PhoneDeviceSdkPort.ts` 的 `PhoneDeviceSdkPlaceholder` 抛出 `PHONE_DEVICE_SDK_NOT_CONFIGURED`；
- `GameLauncher.startBattle()` 显式拦截在线剧情战斗，提示「尚需接入服务端战斗票据」，不执行本地测试战斗或伪造结算；
- 服务端权威结算因 DEV1143 旧指纹漂移暂停（不改写旧哈希，待 A02 新 profile 审批）。

**正式接入登录 SDK 与服务端战斗票据是首发首要前置**（已拍板决策 6）。

### 3.3 本地测试壳（默认关闭）

`Entry/StoryPreviewView.ts` 等组成的 `StoryPreviewView` 测试壳（`onlineStoryPreview=false`，由 `GameLauncher` 在开发参数开启时装载），用于本地联调在线体验；另有 `DEV1220.scene` 与 `Dev1220ReviewHub` 人工验收副本入口。两者均不是生产路由，不写入正式场景或权威数据。

## 4. 关键脚本职责表

| 模块 / 脚本 | 职责 |
|---|---|
| `S/Entry/GameLauncher.ts`、`LauncherRoutePolicy.ts` | 场景生命周期、装配与正式路由；在线剧情战斗票据门禁 |
| `S/Battle/Engine/V11/AuthoritativeBattle.ts`、`CombatMath.ts`、`EffectiveDamagePolicyRH.ts` | 权威战斗状态、伤害与事件 |
| `S/Battle/Engine/V11/ActionScheduler.ts`、`MovementScheduler.ts`、`AlternatingTurnController.ts` | 行动、移动、阵营制 / 敌我交替制回合 |
| `S/Battle/Engine/V11/ContentValidator.ts`、`SnapshotCodec.ts`、`StoryBattleRules.ts` | 内容校验、存档恢复、剧情事件 / 援军 / 胜负 |
| `S/Battle/Session/BattleSessionPort.ts`、`BattleReadModelProjector.ts` | 会话命令边界与只读模型投影 |
| `S/BattleView/V11TacticalBattleView.ts`、`core/TacticalSceneCoordinator.ts` | 战术视图装配与交互协调 |
| `S/BattleView/presentation/GothicBattleArt.ts` | 角色模板 → 外观映射；保留 28 条视觉别名（`NEW_ACTOR_ART_BINDINGS`），**暂不认定正式战斗注册** |
| `S/BattleView/presentation/CocosBattleSpineActors.ts`、`CocosBattleCutout.ts`、`BattlePresentationDirector.ts` | Spine / Cutout / 静态回退、动作播放、死亡贴地补偿与演出调度 |
| `S/Story/StoryStageController.ts`、`StoryCombatTriggers.ts`、`StoryACGPlayer.ts` | 剧情阶段、战前 / 战中 / 战后触发与 ACG 播放 |
| `S/HeroState/GlobalHeroStateRH.ts`、`HeroBattleBridgeRH.ts` | 账号永久成长与战斗装配桥接（区分剧情临时成长和战斗快照） |
| `S/Fortress/FortressModule.ts`、`FortressContracts.ts`、`State/` | 要塞合同、状态与模拟 |
| `S/OnlineAuth/PhoneDeviceSdkPort.ts` | 登录 SDK 端口（占位未配置） |
| `server/src/online/http_server.py`、`service.py` | Python HTTP 服务入口、区服与业务路由 |
| `server/src/battle/replay_v11.js`、`server/src/online/runtime_fingerprint.py` | Node 权威重放与运行时指纹 |

## 5. 资源与配置组织

### 5.1 四个现行 v11packs

`assets/resources/v11packs/` 固定 4 个战斗包：`playtest-tactical.json`、`story-battles.json`、`story-dev101-candidate.json`、`story-dev113-approved.json`。四个包共 23 个不同单位 ID（含克隆），正式包 `__actor__` 命中为 **0**；28 条视觉别名仅作表现层映射，不推导职业、数值或技能。`story-dev113-approved.json` 是另一条批准内容路径，不能被离线编译覆盖。

### 5.2 Tiled + scenario → 编译链

```text
Tiled TMX/TSX（独占地图空间数据，R/battle-maps/）
+ W/scenarios/<node>.json（关卡规则：回合模式、先手、单位、援军、AI、事件、胜负、actorVisuals）
+ R/story/story_catalog.json、dialogue_scripts.json（剧情引用）
+ R/ravenholdt/m34-training-battle.json（基础战斗定义）
        ↓ tools/story-studio/compile_scenario.py
R/v11packs/story-battles.json + R/story/offline_battle_catalog.json
+ S/BattleView/map/TacticalMapRegistry.ts
```

关卡规则源在 `W/scenarios/`，`story-battles.json`、离线目录与地图注册表是编译产物；常规内容变更改源再编译，不手改产物来调整坐标、阻挡或出生点。当前**冻结新关卡 `actorVisuals`**；角色身份表与正式战斗注册需按 DEV1209 / DEV1215 双签核后逐条启用。

### 5.3 `.meta` 与 UUID

Cocos 场景 / 资源的 `.meta` 与 UUID 由 Creator 3.8.8 真实生成并冻结；新增资源必须经 Creator 导入生成元数据，不得伪造 `.meta` 或篡改既有 UUID。资源预置目录 `R/ravenholdt/battle-cutout-characters/`、`battle-spine-dev1163/`、`battle-spine-dev1164/`、`battle-cutout-dev1168/`、`battle-cutout-dev1169/`、`battle-fx-dev1169/` 构成现行 28 角色 448 动作 / 902 媒体 / 492 分件的视觉资产；已审核 rig 受保护，禁止执行旧 `stage_*` / `build_*` / `import_*` 脚本覆盖正式资源。

### 5.4 数据库：SQLite 现行 vs MySQL 提案

- **现行**：Python HTTP 服务使用 SQLite 合同（`server/src/db/`），包含区服 / 账号 / 资产 / 战斗 / 恢复的本地与托管实现；无工作区外正式 DB。
- **提案**：`server/src/db/a06_gacha_mysql8_proposal.sql` 及 `docs/launch-management/deployment/managed-r1/mysql-gap-review.csv` 记录 MySQL 8 迁移评估，尚未审批、未上线。

### 5.5 服务端权威重放与历史归档

`server/src/battle/replay_v11.js` 及 `replay_dev112.js` / `replay_dev113p.js` 复用 V11 权威引擎；`server/src/online/runtime_fingerprint.py` 与 `tools/engineering/verify-runtime.py` 校验运行时字节；`server/runtime-archives/` 保存历史重放归档与指纹，**必须保留**。DEV1143 旧 `current` 指纹因 4 个 V11 文件漂移而阻断，按已拍板决策维持旧指纹、不改写历史哈希，暂停线上权威结算，待 A02 新 profile 审批后专项迁移。

## 6. 现行约束与文档入口

- 阵法、绝学替换、形态切换冻结；追击禁用；PVP / 赛季延期；抽卡 / 经济 / 英雄获取维持 `productionEnabled=false`；无工作区外正式部署。
- 现行入口：[`README.md`](../README.md)、[`AGENTS.md`](../AGENTS.md)、[`docs/CURRENT_STATUS.md`](CURRENT_STATUS.md)、[`docs/ENGINEERING_GATES.md`](ENGINEERING_GATES.md)。
- 历史结构说明、DEV 逐版记录与接口手册见 `old/`（索引：[`docs/DOCUMENT_ARCHIVE.md`](DOCUMENT_ARCHIVE.md)），只作溯源，不作为现行口径。
