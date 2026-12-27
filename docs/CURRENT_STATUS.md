# 当前状态与决策汇总 · 鸦巢堡：暗潮余烬

> 适用范围：项目负责人与接手成员。本文档**只记录现行状态与已拍板决策**，不含逐版流水账、中间尝试或历史补丁日志；历史材料已归档，详见第 7 节。

## 1. 项目定位与当前阶段

- **项目**：Cocos Creator 3.8.8 线上 SLG / 战棋手游《鸦巢堡：暗潮余烬》。客户端 TypeScript，服务端 Python HTTP / SQLite + Node 权威重放。
- **当前基线**：`RH-A00-G1-INTEGRATED-005-CANDIDATE`（候选态，2026-12-27）。由父基线 `RH-DEV1220-P14-A00-G0-INTEGRATED-001` + 20 个原始补丁（order 15–34）+ 合成治理补丁 **order 35**（阶段 A：归档与文档漂移）+ **order 36**（多故事线 P1：发布与文档漂移）+ **order 37**（多故事线 P2：工坊校验与编辑器、运行时打磨与文档漂移）重放重建；三条合成补丁均为 `synthetic:true`、`file:null`（无原始 ZIP 实体、以 `files`+`archiveFiles` 行规范 JSON sha256 内容寻址，**不伪造 ZIP**）。
  - order 36 吸收：tracked **新增 7 / 变更 25 / 删除 0**（21 项 P1 工具·数据·运行时·测试变更 + 本轮 4 份文档 `docs/CURRENT_STATUS.md`、`docs/ENGINEERING_GATES.md`、`README.md`、`docs/PROJECT_STRUCTURE.md`）与 full-only 3 项 `profiles/v2/packages/*.json` 变更；`priorBaselineId=RH-A00-G1-INTEGRATED-003-CANDIDATE`，历史补丁 order 1–35、父基线与 `old/` 一律不改写。
  - order 37 吸收：tracked **新增 0 / 变更 10 / 删除 0**（P2 工坊 `core.js`·`public/app.js`·`p1-storyline.test.js`、运行时 `StoryModel.ts`·`StoryStageController.ts`·`StorySelectView.ts`、`tests/run-story-s35-side-line.js` 共 7 项 + 本轮文档 3 份 `docs/CURRENT_STATUS.md`、`docs/ENGINEERING_GATES.md`、`README.md`），无 full-only 项；`priorBaselineId=RH-A00-G1-INTEGRATED-004-CANDIDATE`，历史补丁 order 1–36、父基线与 `old/` 一律不改写。
  - 最新只读实测：`manage.py verify --details` 零漂移（`expected=actual=2692`、`diff={missing:0, added:0, changed:0}`）、`manage.py ledger` 58 项零错误、`verify_integration.py` 通过（23 补丁、`syntheticPatches=3`、tracked 419 次写入 / full 803 次、full 3314 文件、治理排除 21 项）。**候选基线登记不等于发布授权**。
- **阶段决策**：**继续候选迭代，不启动 G0 / G1 正式验收**。
- **发布标志**：`productionApproved=false`、`status=pending_acceptance_not_release`。治理基线不是正式发行批准，原 A/B/C 清理审批及前置任务批准继续保持原状；58 项原任务均未正式 accepted。

## 2. 已拍板的 10 项决策

| # | 事项 | 现行决策 |
|---|---|---|
| 1 | 28 角色绑定 | **选 A**：保留 `GothicBattleArt.ts` 中 28 条视觉别名，但**暂不认定正式战斗注册**；冻结新关卡 `actorVisuals`；按 DEV1209 补权威身份表、按 DEV1215 补 Creator 实机签核；同步刷新过期文档与阻断记录。当前正式包 `__actor__` 命中数为 **0**，28 条 `initialFacing` 全为 **1**。 |
| 2 | 基线漂移（用户决策时的归档前漂移快照：60 新增 + 21 修改、0 缺失） | **选 A**：登记新候选基线 `INTEGRATED-003-CANDIDATE`，保留父基线与 20 补丁历史不动，补 4 条跨所有者 / 受保护审批，刷新过时阻断项；**不得顺带把 A08 / A11 经济参数改为 approved**。（004 候选随后按同一机制以 order 36 吸收多故事线 P1 漂移；P2 后再以 order 37 登记 `RH-A00-G1-INTEGRATED-005-CANDIDATE`，历史补丁与父基线不改写，见第 1 节。） |
| 3 | G0 / G1 正式验收 | 继续候选迭代，**不启动正式验收**。 |
| 4 | DEV1143 旧指纹 | 维持旧指纹、**不改写历史哈希**；暂停线上权威结算，待 A02 新 profile 审批。 |
| 5 | 旧剧情事件 `s02-round2` / `s02-pursuer-attack` | 系测试内容，如有更完善可删除；**不恢复旧事件**，允许更新对应测试与 `audit_mainline.py --strict` 预期。 |
| 6 | 首发范围 | **必须先正式接入登录 SDK 与服务端战斗票据**，在线闭环为首要前置。 |
| 7 | 部署环境 | 工作区外**无正式部署**，无真实 DB / 认证 / HTTPS / CDN / 监控 / 签名包。 |
| 8 | 抽卡 / 经济 / 英雄获取 | 暂时维持测试态，`productionEnabled=false` 不变，等待 A08 / A11 审批。 |
| 9 | 全量门禁 | 已授权在**独立可丢弃副本**执行 `launch_gate.py` 与 `gate.py release`，**尚未实际执行**。 |
| 10 | Creator 实机 / 真机验收 | 由**人类验收**；目前不具备全量验收条件（`G1-06=blocked`、`visual_status=not_run`）。 |

## 3. 当前实现能力边界

- **离线闭环可玩**：要塞 → 剧情 → 布阵 → V11 战棋 → 结算。属本地候选 / 演练链路，不代表线上权威结算已生效。
- **在线正式路径未接入**：
  - 登录 SDK 为占位实现（`PhoneDeviceSdkPlaceholder` 直接抛出 `PHONE_DEVICE_SDK_NOT_CONFIGURED`）；
  - 在线剧情战斗在 `GameLauncher.startBattle()` 被显式拦截，提示「尚需接入服务端战斗票据」，不执行本地测试战斗或伪造结算；
  - 完整在线体验仅存在于默认关闭的 `StoryPreviewView` 本地测试壳（`onlineStoryPreview=false`）。
- **内容完成度（多故事线 P1 后）**：
  - **42 节主线剧情**中 7 节（0-1、0-2、1-1、1-2、1-3、2-1、2-2）已绑定对白脚本并具备离线战斗内容，其余 35 节未绑定；`story_catalog.battleScenarioId` 仍全为 `null`（D3=A）、`approved_scenarios.json` 仍为 `[]`。
  - **新增 1 条支线** `storylines=[line.ash-road]`（`contentReady=true`，线级解锁 `chapterCompleted I-1`），共 2 节：`side.ash-road.1`（`completionKind=battle`，挂离线战斗 `story.side.ash-road.1` 与对白脚本）与 `side.ash-road.2`（`completionKind=dialogue`，纯剧情，前置 `sideQuestCompleted side.ash-road.1`）。
  - **8 个离线 scenario**：`story-battles.json` 含 7 主线 + `story.side.ash-road.1`（`contentVersion=story-s32-2e780e0cbb975b0d`、32 units；既有 7 场景与 30 unit 逐字段未变）；`offline_battle_catalog.json` 8 键（`catalogVersion=story-2026-11-22-v2`，既有 7 指纹逐字符不变 + `side.ash-road.1=7a2acf4d…`）；`TacticalMapRegistry.ts` `SCENARIO_MAPS` 9 键（含 `story.side.ash-road.1 → battle-maps/story-side-ash-road-1/story-side-ash-road-1`），HD 尾文 323B 逐字节保留（`HD_SCENARIO_MAPS` 仍仅 0-1 / 0-2，`HD_MAP_TILE_SIZE=128`）。
  - `story_catalog.json` / `dialogue_scripts.json` 版本 `story-2026-11-22-v2`；`accountVariables=[ash.road.bridge]`（`side.ash-road.1` 首次通关回写 `true`）；`dialogue_scripts.json` 9 个脚本键（既有 7 + `side.ash-road.1` + `side.ash-road.2`）。
  - 发布产物与备份：`story-battles.json` sha `bf91a6fd…`、`offline_battle_catalog.json` sha `68636044…`、`TacticalMapRegistry.ts` sha `b0e9096f…`；发布备份 `.story-studio/scenario-backups/1798367663578131800`（6 文件 manifest，可 `--restore` 演练）。
  - 5 张新图（含新支线图）仍复用本地背景副本，HD 背景仍仅 0-1 / 0-2 两套；要塞存在多处 placeholder / 空壳入口。
- **多故事线 P2 能力（2026-12-27，无头 / 数据层闭环；未 publish、未改数据）**：
  - 工坊「多故事线（支线）」编辑器（`tools/story-studio/public/app.js`）：新建 / 删除线（`line.<kebab>` + `SL-<kebab>-0`）、改线标题、线级与节点级 `contentReady` 开关、条件编辑复用既有账号条件编辑器（保存写回 `line.unlockConditions`）、追加章（`SL-<线名>-<k>`）、末尾追加节点自动分配 `side.<线名>.<max n+1>` 并串上「前一节」前置（默认 `completionKind='battle'`、`battleScenarioId=null`、`battle`/`dialogue` 可切换，切 `dialogue` 时 `battleScenarioId` 置 `null`）；删除整线被条件引用、删除节点 / 整线被脚本内容占用时拒绝；支线节点可在左侧树选中并按既有流程编对白脚本；legacy `allSections()`（主线绑定候选 / 引用检查）仍只列主线节，legacy `sideQuests` 区保留不动。
  - 工坊校验（`tools/story-studio/core.js`）：线级 `unlockConditions` 自引用本线（`sideQuestCompleted line.xxx` 或裸前缀 `side.<线名>`，含 `and`/`or` 递归）报 error；**节级** `contentReady` 必须为布尔值（缺省视为 true），线级校验原样保留。
  - 运行时（`assets/scripts/Story/{StoryModel,StoryStageController,StorySelectView}.ts`）：线级 `contentReady=false` 整线不进篇列表（对玩家不可见）；节级 `contentReady=false` 且未完成 → `locked`、`battleReady=false`、视图显示「🔒 内容制作中」，战斗结算 `settleLocalStoryBattle` 与纯剧情 `completeLocalDialogueNode` 抛 `STORY_CONTENT_NOT_READY`（不发奖、不写完成记录）；**已完成单调保留**（暂停节仍 `✓ 已完成`、可重玩结算）；前置节未完成的锁定节显示「🔒 未开放（需先完成 <前一节标题>）」；篇列表线标签带进度 `n/m`；`StoryNotice` 追加支线提示（已完成剧情可重玩 · 支线为可选内容）；`describeConditions` 覆盖 13 种条件 kind（含 `and`/`or` 递归）。
- **角色资产与权威身份**：28 角色视觉审核已完成，448 组动作、**902 项媒体**（新增支线背景 1 项）与 492 个分件齐备；但权威身份表、正式战斗注册与 Creator 实机签核未闭环，正式包 `__actor__` 命中为 0，生产绑定为 0。28 条视觉别名仅作表现层映射，不推导职业、数值或技能。
- **持续冻结约束**：阵法、绝学替换、形态切换冻结；追击禁用；PVP / 赛季延期，不占主线关键路径。

## 4. 质量门判定

**FAIL —— 不可作为线上可发布版本。**

关键阻塞项：

1. **治理零授权（保留）**：58 项原任务均未正式 accepted，`preflight` 拒绝；父基线 G0 / G1 未验收。`RH-A00-G1-INTEGRATED-005-CANDIDATE` 已按方案 A 机制登记为零漂移候选（`deleted` 删除语义 + 合成治理补丁 order 35 / 36 / 37；4 条跨所有者 / 受保护审批仅按候选/待验收口径记录于 `integration/decisions.json` 的 `fileApprovals`），登记不代表生产批准。
2. **保留 2 项门禁阻断**：DEV1143 旧指纹漂移、线上权威 / 生产前置；不得关闭检查或改测试换绿灯。已按决策消解的中间态：
   - 治理基线漂移（004 登记后 `verify` / `ledger` / `verify_integration` 均通过）；
   - 旧剧情事件测试预期（`run-story-s32.js` 73、`run-story-s34-battle.js` 39、`run-story-s32-compiler.js` 49 均通过，未恢复 `s02-round2`、`s02-pursuer-attack`）；
   - 工坊全量回归（**86/86** 全过，发布后复跑；审计单测 9/9；`run-story-s35-side-line.js` 98、`run-story-s35-account.js` 40、`run-story-s35-route.js` 15、`run-story-s34-account.js` 15、`run-p2b-story.js` 36、`npm run test:story-s35` 整链通过；DEV101 `RH35_DEV101_PASS 117`）；
   - 多故事线 P2（轻量收口，未重跑全套、未 publish）：工坊 node 测试 **88/88**（`p1-storyline.test.js` 14 项）、`run-story-s35-side-line.js` **114**、`run-story-s35-route.js` 15、`npm run typecheck:view` 与 `npm run build:fortress-view` 通过；其余 P1 证据保持有效（详见 `docs/ENGINEERING_GATES.md` §2.3）。
3. **生产基础设施全缺**：无真实 DB / 认证 / HTTPS / CDN / 监控 / 签名包，登录 SDK 与服务端战斗票据未接入，无真机与打包验收。
4. **实机验收全缺**：`G1-06=blocked`、`visual_status=not_run`；28 角色权威身份表与 Creator 实机逐角色签核未闭环；5 张新图无专属 HD 背景。

单项与流程口径：

- **多故事线 P1 独立 QA 复验：PASS（0 阻断、10 项非阻断）**，限定「离线 / 无头数据层闭环 + 发布产物」；运行期实机项（Creator 内进支线关、TMX / 背景渲染、`catalogVersion` v2 缓存刷新）**未验证且不属其可验证范围**，不改变 `G1-06=blocked` / `visual_status=not_run`（C7 / C8 已在 P2 修复、C10 仅 headless 部分覆盖，见第 5 节第 8 条）。
- **`studio_release.py` 支线 id 放宽**属**候选级**改动（正则不误放行已独立验证），**待 A05 会审**，不构成批准。
- **`sample-evidence.json`**（主线样板链签署证据）因 P1 改动了 5 个 `sourceHashes` 项与 `runtime.contentSha256` 客观失效，按用户 2026-12-27 决定 **标记 `supersededBy=P1` 登记失效、不重签**；`test_mainline_sample.py` 保持原有 stale 判定，未弱化。
- 全量 `launch_gate.py` 与 `gate.py release` 仍待在独立可丢弃副本执行。

已具备的正面证据：

- 资源完整性 **902 / 902 PNG**（0 缺失、0 无效、0 缺 `.meta`），分件 **492 / 492** 齐备，28 角色 rig 合同 28/28 通过，剧情直接引用无缺失（`issues=[]`）；
- 锁定 **TypeScript 5.8.2** 已安装，治理台账 58 项零结构错误；
- **28 条视觉别名已写入** `GothicBattleArt.ts`（`initialFacing` 全为 1），视觉审核已完成；
- **离线内容闭环**：`story-battles.json` 8 scenarios / 32 units、`offline_battle_catalog.json` 8 条（既有 7 指纹逐字符未变）、`TacticalMapRegistry.ts` 9 键且 HD 表逐字节保留；审计 `audit_mainline` summary `42/7/0/35/7/0`、`storylines.summary={lines:1,nodes:2,battle:1,dialogue:1,errors:0}`、`structuralErrors=[]`，`audit_assets --require-complete` exit 0（`compiled_offline=7`、`media_without_meta=0`、`media 902/902`）；
- **场景策略收口**：`release-scenes.json` = 5 个正式场景 + 2 个 `developmentOnly`（`assets/Boot.scene` 预览壳、`assets/scenes/DEV1220.scene`）；`release_scenes.py inspect` 通过、`npm run verify:final` 输出 `FINAL_PROJECT_OK scenes=7`、stage 后 `--root` 审计 `FINAL_PROJECT_OK scenes=5`；
- 离线闭环可玩，`productionApproved=false` 与 `pending_acceptance_not_release` 标志一致，未出现越权生产绑定。

## 5. 后续开发方向

与已确认决策一致，按下列顺序推进（不启动 G0 / G1 正式验收）：

1. **维持 005 候选登记**：`RH-A00-G1-INTEGRATED-005-CANDIDATE` 已按方案 A 机制登记（`deleted` 删除语义 + 合成治理补丁 order 35 / 36 / 37，零漂移）；后续任何变更须经用户批准后以新增补丁登记，不改写历史补丁与父基线；新关卡 `actorVisuals` 继续冻结；
2. **同步澄清文档口径**：本轮已刷新 `docs/CURRENT_STATUS.md`、`docs/ENGINEERING_GATES.md`、`README.md`（P1 时另刷新 `docs/PROJECT_STRUCTURE.md`）；A08 / A11 经济参数保持未审批；
3. **补 28 角色权威身份表**（DEV1209），明确目标权威包、稳定 ID、用途与完整单位定义；
4. **由人类执行 Creator 实机签核**（DEV1215），在独立验收副本留存取证；
5. **权威身份 + 实机双签核后逐条启用并回归**，不批量放行、不绕过门禁；
6. **并行推进正式登录 SDK + 服务端战斗票据接入**（首发首要前置，打通在线闭环）；
7. **在独立可丢弃副本执行全量门禁**（`launch_gate.py` 与 `gate.py release`）；
8. **P1 遗留（用户 2026-12-27 决定留 P2；P2 已按「尽量减少验证」做轻量收口，未重跑全套、未 publish）**：
   - **C7（P2 已修）**：`core.js` 线级 `unlockConditions` 引用本线线 id（`sideQuestCompleted line.ash-road`）或裸前缀 `side.<线名>` 现报 error（含 `and`/`or` 递归，`p1-storyline.test.js` 增 2 条断言）；既有「不得引用本线节点」检查保留；
   - **C8（P2 已补）**：`tests/run-story-s35-side-line.js` 断言 `snapshot().variables['ash.road.bridge']===true` 且 `variableEquals` 条件 API 可读；
   - **C10（仅 headless 部分覆盖）**：已断言纯剧情对话节选中态前置（`completionKind==='dialogue' && scenarioId===null`）与完成后重新 `showStorySelection` 可渲染、线变 `completed`；**`GameLauncher.afterStoryScene` 的场景路由分支仍需 Cocos 场景 / 组件宿主，留待后续路由层用例**；
   - **C1 / C4 文案缺口（未做）**：`draw`（和局）无专属文案、无失败原因提示，`side.ash-road.1` `postBattleResults` 仅 `victory` → 仍并入战败 / 和局文本批次；
   - `studio_release.py` 支线 id 候选级放宽 → **待 A05 会审**；
   - 5 张新图（含支线图）无专属 HD 背景；
   - **实机 / 运行期未验证**：Creator 3.8.8 内进入支线关、TMX / `background.png` 渲染、`catalogVersion` v2 缓存刷新、`resources.load('battle-maps/story-side-ash-road-1/story-side-ash-road-1')` 路径加载；P2 的线级 / 节级 `contentReady` 暂停与 `STORY_CONTENT_NOT_READY` 仅在测试内存目录副本中验证（已发布 `story_catalog.json` 仍是单线且节点无 `contentReady` 字段）；
   - 打包卫生、DEV101 旧文案、`visual_status=not_run` 实机验收继续由人类处理；
   - `sample-evidence` 失效已登记（保持 `supersededBy=P1`、不重签），若后续需要「主线样板链有有效签署证据」的强口径，需另行审批重签。

## 6. 已知风险与缓解

| 风险 | 缓解措施 |
|---|---|
| 改写历史哈希会破坏父基线可追溯性与补丁链 | 不改写 DEV1143 旧指纹、父基线与 20 个原始补丁及合成补丁 order 35 历史；暂停线上权威结算，待 A02 新 profile 审批后专项迁移 |
| 为追求绿灯关闭检查或篡改测试 | 保留 2 项真实阻断（DEV1143 旧指纹 / 线上权威与生产前置）+ 治理零授权；旧剧情事件仅在已批准决策 5 范围更新并实际复跑（s32 / s34 / s32-compiler 全过）；`sample-evidence` 保持 stale 判定不弱化；删除经 `deleted` 语义显式登记，不改写历史补丁 |
| 治理锁链与归档位移冲突 | 父基线 001 与 20 个原始补丁记录保持原样；42 个移入 `old/` 的 md 不还原、不改历史哈希；以 `deleted` 删除语义 + 合成治理补丁 order 35（阶段 A）、order 36（多故事线 P1）与 order 37（多故事线 P2）在候选基线内吸收，不伪造 ZIP、不改写历史 |
| 基线登记顺带放行数值 / 经济 | A08 / A11 审批与新候选基线登记严格分离；抽卡 / 经济 / 英雄获取维持 `productionEnabled=false`；`studio_release.py` 放宽仅候选级、待 A05 会审 |
| 无头测试与测试桩被误当作实机通过 | 实机签核必须由人类在 Creator 3.8.8 独立副本完成；P1 QA 的 PASS 限定离线 / 无头数据层 + 发布产物，运行期实机项列明未验证；视觉审核、`loaded_and_exercised`、几何指标均不能替代 GPU / 真机 / 双回合验收 |
| 视觉别名被误当作正式战斗注册 | 正式包 `__actor__` 命中为 0、生产绑定为 0，冻结 `actorVisuals`；双签核前不写入权威映射 |

## 7. 文档归档说明

工程原有 **96 个 `.md`** 已原样移入 `old/`（保留相对路径与哈希），不再作为现行口径覆盖主工程。现行入口为工程根目录与本目录的说明文件，详见 `docs/DOCUMENT_ARCHIVE.md`。历史文档与现行状态冲突时，以本文档、现行代码及登记基线为准，不回退用户的新改动。
