# 测试与门禁体系

> 现行门禁说明、命令速查与当前已知失败项。只记录稳定机制与最新状态；历史失败流水账与逐版验收记录见 `old/`（索引：[`docs/DOCUMENT_ARCHIVE.md`](DOCUMENT_ARCHIVE.md)）。

## 1. 体系总览

| 组成 | 规模 / 说明 |
|---|---|
| `package.json` scripts | **125 条**，覆盖核心 / 视图 / 要塞 / 剧情 / 工坊 / 战斗会话 / 演出 / 资产 / 地图 / 在线回归 |
| tsconfig | **22 份**：根 `tsconfig.json`（依赖 Creator 生成 `temp/tsconfig.cocos.json`）+ `tests/tsconfig.*.json` **21 份**；无头测试只用 `tests/` 下的配置 |
| `tools/engineering/gate.py` | 分层串行门禁：`build` 14 步、`quick` **24 步**、`full` **78 步**、`release` **82 步**；强制锁定 TypeScript **5.8.2**，遇首个失败即停，输出 `--report` |
| `tools/engineering/launch_gate.py` | G0 发布质量门禁，**25 步**，报告全部失败与依赖 `blocked` / `not_run`；需 `--confirm-disposable-copy` 且报告输出到工程外新目录；`productionApproved` 始终为 `false` |
| `tools/engineering/release_scenes.py` | 发布场景源输入隔离：固定 5 个正式场景 + 2 个 `developmentOnly` 场景（`assets/Boot.scene` 预览壳、`assets/scenes/DEV1220.scene`）的 UUID，stage 到工程外目录，省略两者，附 SHA-256 清单 |
| `tools/verify_final_project.js` | 严格源结构检查：5 个正式场景必须存在且逐一校验；只允许 `release-scenes.json` 里显式 `developmentOnly` 的场景共存（校验其 meta UUID 与 `_id` 一致），任何未知多余 scene 仍失败；另含 imports、prefab 引用、`.meta`；`--allow-pending-spine` 仅允许既有 12 个原生源缺 `.meta` |
| `tools/launch-management/audit_assets.py` | 资源完整性审计，`--require-complete` 强制完整媒体 |
| `tools/launch-management/audit_mainline.py` | 主线内容与事件审计（含 `storylines` 支线：`inspect_storylines` 输出 `storylines.summary` 与 `storylines.csv`），`--strict` 校验旧剧情事件预期 |
| `tools/engineering/verify-runtime.py`、`tools/runtime-archive.py` | 权威运行时字节基线（`--profile current` / A02 候选）与历史重放归档完整性 |
| `tools/architecture-audit/audit.py`、`tools/launch-management/{manage,verify_integration}.py` | 结构审计、58 项治理台账与 23 补丁链完整性核验（含合成治理补丁 order 35 / 36 / 37 与 `deleted` 删除语义） |

**门禁原则**：结构审计、无头类型检查、mock 纹理、真实 Creator 画面、生产服务验收是互不替代的层级；不得关闭检查、改测试桩、重写基线哈希或伪造 `.meta` 换取绿灯。

## 2. 当前质量门判定与已知失败项

**判定：FAIL —— 不可作为线上可发布版本。**

### 2.1 治理与基线漂移状态

- **当前基线 `RH-A00-G1-INTEGRATED-005-CANDIDATE`**（`status=g1_local_candidate_pending_acceptance_not_release`、`productionApproved=false`，2026-12-27）：由父基线 `RH-DEV1220-P14-A00-G0-INTEGRATED-001` 的归档记录 + 20 个原始补丁（order 15–34）+ 合成治理补丁 **order 35**（阶段 A）+ **order 36**（多故事线 P1）+ **order 37**（多故事线 P2）重放重建；tracked **2692 文件** / 419 次写入，full **3314 文件** / 803 次写入，`uniquePaths=278`；58 项原任务均未正式 accepted，`preflight` 拒绝。
- **决策 2 落实（方案 A，2026-12-26 用户批准）**：`verify_integration.chain()` 的删除语义（行 `deleted: true`；`before` 必须为 64 位 SHA-256 且等于当前状态，删除不存在路径或 `before` 不匹配即硬失败；`after` 须缺省或 null，带 hex `after` 的矛盾行拒绝；`deleted` 非布尔拒绝）。**order 35** 为阶段 A 的**合成治理补丁**（`synthetic: true`、`file: null`、`reason` 说明；`sha256` = 其 `files`+`archiveFiles` 行规范 JSON 摘要，内容寻址，**无原始 ZIP 实体、不伪造 ZIP**），吸收 42 个 tracked 删除（移入 `old/` 的 md）+ 79 新增 + 65 变更，以及 15 个 full-only 删除与 3 个 full-only 变更（profiles）；4 条跨所有者 / 受保护审批（`server/src/online/realm_server.py`、`server/src/battle/authority_v1.py`、`server/runtime-archives/a02-authority-v1.json` / `.zip`）按候选/待验收口径登记于 `integration/decisions.json` 的 `fileApprovals`，原 `pendingFileApprovals` 保留；QA-001、QA-004 / QA-006 / QA-010 依据实测刷新（QA-002 / 003 / 005 / 008 / 009 / 011 / 012 等真实阻断保持 `open`）；保持 `pending_acceptance_not_release`、`productionApproved=false`，**未顺带 approved A08 / A11 经济参数**。
- **order 36（多故事线 P1 合成治理补丁，2026-12-27 用户批准，`synthetic: true`、`file: null`，无原始 ZIP 实体、不伪造 ZIP）**：吸收 P1 发布与文档改动 —— `files`（tracked）**32 行** = 新增 7 + 变更 25 + 删除 0（21 项 P1 工具·数据·运行时·测试变更 + 本轮文档 4 份），`archiveFiles`（full）**35 行** = 上述 32 + full-only 变更 3（`profiles/v2/packages/{preview,reference-image,scene}.json`）；`governanceChangedPaths` 19 → **21**（新增 `docs/launch-management/mainline/sample-v1/sample-evidence.json`、`tools/launch-management/audit_mainline.py`）。历史补丁 order 1–35、父基线 001、`priorBaselineId=RH-A00-G1-INTEGRATED-003-CANDIDATE` 与 `old/` 一律不改写。
- **order 37（多故事线 P2 合成治理补丁，2026-12-27 用户批准，`synthetic: true`、`file: null`，无原始 ZIP 实体、不伪造 ZIP）**：吸收 P2 工坊校验 / 故事线编辑器、运行时节点级 `contentReady` 打磨与文档改动 —— `files`（tracked）**10 行** = 新增 0 + 变更 10 + 删除 0（工坊 `core.js`、`public/app.js`、`tests/p1-storyline.test.js`、运行时 `StoryModel.ts` / `StoryStageController.ts` / `StorySelectView.ts`、`tests/run-story-s35-side-line.js` 共 7 项 + 文档 `docs/CURRENT_STATUS.md`、`docs/ENGINEERING_GATES.md`、`README.md` 3 份），`archiveFiles`（full）**10 行**（无 full-only 项）；`governanceChangedPaths` 保持 **21**（本轮只更新既有治理 JSON，未新增豁免路径）；`tools/story-studio/public/app.js` 首次进入补丁写集，`uniquePaths` 277 → **278**。历史补丁 order 1–36、父基线 001、`priorBaselineId=RH-A00-G1-INTEGRATED-004-CANDIDATE` 与 `old/` 一律不改写。
- **005 登记后只读实测**：`python -B tools/launch-management/manage.py verify --details` 零漂移（`expected=actual=2692`、`diff={missing:0, added:0, changed:0}`）；`verify_integration.py` → `result=candidate_integrity_ok`、`patches=23`、`syntheticPatches=3`、`patchMembers=419`、`fullPatchMembers=803`、`preGovernanceFiles=3314`、`governanceExceptions=21`、`uniquePaths=278`；`manage.py ledger` 58 项零错误。关键机制：`manage.py` 的 `tracked()` 只遍历 `TOP` + `ROOTS`（`assets`、`tools`、`server`、`tests`、`reference`、`settings`、`.creator`、`docs`），`old/` 不在 `ROOTS` 中，归档 md 按设计不进入治理哈希集合；媒体后缀（`.png` 等）同样不入 tracked 哈希。
- **删除条目表达（已拍板）**：删除以 `deleted: true` 行表达（`before` 为被删原 SHA-256，`after` 缺省 / null），链重放校验存在性后移除；`runtime-registry.json` 的 `RH-A02-AUTHORITY-V1-CANDIDATE.contentSha256=c9c78c33…` 为 publish 前快照记录字段（当前 `story-battles.json` 为 `bf91a6fd…`），不参与校验且不改写历史 profile。
- **归档 / P1 / P2 位移已登记**：阶段 A 归档位移（96 个历史 md 原样移入 `old/`）由 order 35 显式登记；多故事线 P1 的 tracked 新增 7 / 变更 25 与 3 个 full-only profiles 变更由 order 36 显式登记；多故事线 P2 的 tracked 变更 10（7 项实现 + 3 份文档）由 order 37 显式登记，均不再表现为漂移。
- **治理目录豁免依据**：`docs/launch-management/**` 与 `tools/launch-management/**` 被 `manage.tracked()` 排除（`SKIP_DIRS` 与目录排除规则），不在 tracked `files` 基线哈希集内，只以 `governanceChangedPaths` 形式参与 full 链核对（`tools/launch-management/audit_mainline.py`、`test_audit_mainline.py`、`test_verify_integration.py` 等治理工具及 `mainline/sample-v1/sample-evidence.json` 的改动即依此豁免，共 21 项），其通信内容仍由 005 的 `decisions.json` / `release-blockers.json` / `baseline.json` 显式记录。

### 2.2 门禁实测状态（2 项保留阻断 + 3 项已按决策消解）

1. **治理基线漂移（已消解）**：`INTEGRATED-005-CANDIDATE` 已登记：`manage.py verify --details` 零漂移（`expected=actual=2692`、`diff={missing:0, added:0, changed:0}`），`verify_integration.py` 通过（23 补丁、`syntheticPatches=3`、tracked 419 次写入 / full 803 次、full 3314 文件、治理排除 21 项），`manage.py ledger` 58 项零错误；`deleted` 删除语义 + 合成治理补丁 order 35 / 36 / 37 为方案 A；4 条跨所有者 / 受保护审批仅候选/待验收口径登记；**58 项任务未正式 accepted，治理零授权仍保留**（见 2.1）。
2. **DEV1143 旧指纹漂移（保留）**：4 个 V11 文件不匹配；按决策维持旧指纹、不改写历史哈希，暂停线上权威结算，待 A02 新 profile 审批。
3. **旧剧情事件测试预期（已按决策 5 更新）**：不恢复 `s02-round2` / `s02-pursuer-attack`；`run-story-s34-battle.js`（39 检查）与 `run-story-s32.js`（73 检查）已按当前已发布事件集更新并跑通，`run-story-s32-compiler.js` 49 断言通过；`audit_mainline` 的 `base03.missingCurrentIds=[]`（`decision=no_missing_ids_only`：stage A 更新 legacy 探针后，旧事件缺失历史信号自此消失，已由 QA 观察 C5 记录）。
4. **工坊全量回归（已消）**：P2 后复跑 `node --test --test-concurrency=1 tools/story-studio/tests/*.test.js` **88 pass / 0 fail**（含 `p1-storyline.test.js` 14 项；P1 时为 86 pass / 12 项）；DEV101 回归在 8 场景下 `RH35_DEV101_PASS 117 assertions`。
5. **线上权威 / 生产前置（保留）**：无正式登录 SDK、服务端战斗票据、真实 DB / 认证 / HTTPS / CDN / 监控 / 签名包；`preflight` 拒绝，生产服务阻断。

### 2.3 正面证据与实机缺口

- 正面证据（P1 后实测，2026-12-27）：
  - 资源：**902 / 902 PNG**（0 缺失、0 无效、0 缺 `.meta`，新支线背景已计入）、492 / 492 分件齐备、28 角色 rig 合同 28/28、剧情直接引用无缺失（`issues=[]`）；
  - 治理：锁定 TypeScript 5.8.2 已安装、治理台账 58 项零结构错误、`verify_integration.py` 通过（`INTEGRATED-005-CANDIDATE`，23 补丁含合成 order 35 / 36 / 37，零漂移）；
  - 离线内容与审计：`story-battles.json` 8 scenarios / 32 units（`contentVersion=story-s32-2e780e0cbb975b0d`）、`offline_battle_catalog.json` 8 键（`catalogVersion=story-2026-11-22-v2`）、`TacticalMapRegistry.ts` 9 键 + HD 表逐字节保留；`audit_mainline` summary `42/7/0/35/7/0`、`storylines.summary={lines:1,nodes:2,battle:1,dialogue:1,errors:0}` 且 `structuralErrors=[]`、`side.ash-road.1 registeredOffline=true`、`audit_assets --require-complete` exit 0（`compiled_offline=7`、`media 902/902`）；
  - 回归：工坊 86/86、审计单测 9/9、`run-story-s35-side-line.js` 98、`run-story-s35-account.js` 40、`run-story-s34-account.js` 15、`run-story-s35-route.js` 15、`run-story-s34-battle.js` 39、`run-story-s32.js` 73、`run-story-s32-compiler.js` 49、`run-p2b-story.js` 36、DEV101 117、`npm run test:story-s35` 整链 RC=0；
  - 多故事线 P2（2026-12-27 轻量收口；未重跑全套、未 publish、未 spawn QA）：工坊 `tests/*.test.js` **88/88**（`p1-storyline.test.js` 14 项，新增线级自引用与节级 `contentReady` 断言）、`node tests/run-story-s35-side-line.js` → `S35_SIDE_LINE_OK 114`（含 C8 `snapshot().variables['ash.road.bridge']===true` 与节级 / 线级 `contentReady` 12a–12d 断言）、`node tests/run-story-s35-route.js` → `S35_ROUTE_OK 15`、`npm run typecheck:view` 与 `npm run build:fortress-view` 通过；工坊编辑器无头冒烟 45/45 为**工程外**脚本（`_RH_sample_plan/tools/p2a/app_smoke.js`，不入仓库 `tests/`）；`run-story-s35-account.js` / `s34-*` / `s32*` / `run-p2b-story.js` / DEV101 本轮未重跑，沿用上一条 P1 证据；未新增 tracked 测试 / 脚本；
  - 发布 / 审计证据链：发布 candidate `e37a2584…`、备份 `.story-studio/scenario-backups/1798367663578131800`（可 `--restore` 演练，副本幂等）、审计输出 `D:/Project/rh-audit-storylines`（`sections.csv` 43 行、`storylines.csv` 3 行）；
  - 场景策略：`release_scenes.py inspect` 与 `npm run verify:final`（`FINAL_PROJECT_OK scenes=7`）通过；离线闭环可玩；28 条视觉别名已写入 `GothicBattleArt.ts`（`initialFacing` 全为 1）且正式包 `__actor__` 命中 0；
  - 多故事线 P1 独立 QA 复验 **PASS（0 阻断、10 项非阻断）**，限定「离线 / 无头数据层闭环 + 发布产物」；C7 / C8 / C10 等按用户决定留 P2（见 `docs/CURRENT_STATUS.md` §5 第 8 条）。
- 实机缺口：`G1-06=blocked`、`visual_status=not_run`；Creator 3.8.8 导入 / GPU / 双回合真机 / 打包验收由**人类验收**（决策 10）；支线关实机进入、TMX / 背景渲染、`catalogVersion` v2 缓存刷新均**未验证**；5 张新图（含支线图）仍无专属 HD 背景。
- `sample-evidence.json` 已按用户 2026-12-27 决定标记失效（`supersededBy=P1`、不重签）；`test_mainline_sample.py` 保持原 stale 判定（未弱化；本轮环境缺 `cryptography` 未实跑，属静态可判定必红）。
- 全量门禁 `launch_gate.py` 与 `gate.py release` 已授权在**独立可丢弃副本**执行，但**本轮尚未执行**（决策 9）。

## 3. 命令速查

在工程根目录执行；Node 20+、Python 3.9+，缺依赖时 `npm ci`，服务端按需 `python -m pip install -r server/requirements-p1b.txt`。

```bash
# 分层 gate.py（24 / 78 / 82 步；--list 可查看计划，--report 输出 JSON）
python tools/engineering/gate.py quick --list
python tools/engineering/gate.py full --list
python tools/engineering/gate.py release --list
npm run test:engineering:quick
npm run test:engineering:full
npm run test:engineering:release

# G0 发布质量门禁（必须独立、干净、可丢弃副本；报告输出到工程外）
python -B tools/engineering/test_launch_gate.py
python -B tools/engineering/launch_gate.py --confirm-disposable-copy --out <工程外目录>
python -B tools/engineering/release_scenes.py inspect
python -B tools/engineering/release_scenes.py stage --out <工程外目录>

# 结构、运行时与资源审计
npm run verify:final
node tools/verify_final_project.js --allow-pending-spine
npm run verify:runtime-bytes
npm run verify:legacy-runtime
python tools/launch-management/audit_assets.py --require-complete
python tools/launch-management/audit_mainline.py --strict

# 治理核验
python -B tools/launch-management/manage.py verify --details
python -B tools/launch-management/manage.py ledger
python -B tools/launch-management/verify_integration.py

# 常用局部回归
npm run typecheck:view
npm run build:ravenholdt-v35-dev122
npm run build:fortress-view
npm run test:battle-smoke
npm run test:story-studio
```

`gate.py` 与 `launch_gate.py` 遇失败即返回非零；在当前候选态下**失败是预期的发布阻断**，不得据此改测试求绿灯。`launch_gate.py` 是增量 G0 套件，不替代 `gate.py release`。

## 4. 验收边界与现行决策约束

| 决策 | 对门禁 / 验收的影响 |
|---|---|
| G0 / G1 正式验收不启动 | 治理基线保持候选态；`productionApproved=false`、`pending_acceptance_not_release` |
| DEV1143 旧指纹 | 维持旧哈希，线上权威结算暂停；BASE-02 仍阻断 |
| 旧剧情事件 | 不恢复 `s02-round2` / `s02-pursuer-attack`；`run-story-s32.js` / `run-story-s34-battle.js` 已按当前已发布事件集更新并跑通，`audit_mainline` 的 `base03` 记录保留 |
| 多故事线 P1 复验（2026-12-27） | 独立 QA **PASS（0 阻断、10 非阻断）**，限定「离线 / 无头数据层闭环 + 发布产物」；C7 / C8 / C10 按用户决定留 P2；`sample-evidence.json` 标记 `supersededBy=P1` 不重签，`test_mainline_sample.py` 保持 stale 判定；`studio_release.py` 支线 id 放宽为**候选级、待 A05 会审** |
| 多故事线 P2 收口（2026-12-27，轻量） | C7 已修（`core.js` 线级自引用禁令 + 节级 `contentReady` 布尔校验）、C8 已补（`ash.road.bridge===true` 断言）、C10 仅 headless 部分覆盖（`GameLauncher.afterStoryScene` 场景路由仍留待后续）；工坊 88/88、side-line 114；**未重跑全套、未 publish、未 spawn QA、未新增 tracked 测试**；线级 / 节级 `contentReady` 暂停语义已在运行时落地但仅在测试内存副本验证，实机 `not_run` |
| 场景策略（C1） | 正式发布场景固定 5 个；`assets/Boot.scene`（编辑器预览壳）与 `assets/scenes/DEV1220.scene` 仅登记为 `developmentOnly`，stage 时省略，不得被代码/资源 UUID 引用 |
| 抽卡 / 经济 / 英雄获取 | 维持测试态，`productionEnabled=false`；A08 / A11 不随基线登记放行 |
| 全量门禁 | 已授权在独立可丢弃副本执行，本轮尚未执行 |
| Creator 实机 / 真机 | 由人类验收，`G1-06=blocked`、`visual_status=not_run`；无头通过不代表实机通过 |
| 工作区外部署 | 无真实 DB / 认证 / HTTPS / CDN / 监控 / 签名包；任何生产发布检查均不构成上线授权 |

现行状态与 10 项决策汇总见 [`docs/CURRENT_STATUS.md`](CURRENT_STATUS.md)；工程总览见 [`README.md`](../README.md)。
