# Ravenholdt 工程结构说明 · DEV1220

**版本：DEV1220，基线 DEV1219 | Cocos Creator 3.8.8 | 战场资源标准化版**

DEV1172 完成文件治理；DEV1173 统一动画制作源并重制动作、修复 Kai 分件；DEV1174 增加新角色生产工作区，伊莱静态及分件原型未绑定正式角色；DEV1175 新增赫克托独立静态资源及研究杖分件原型；DEV1176 新增玛蕾娜独立静态资源、佩剑及三片衣摆分件原型，并优化逐帧关节校验，仍不绑定正式角色。DEV1177 新增原有动作精确复用流程及隔离回归测试。DEV1178 生成马洛独立原画及18分件、瑟琳低分辨率临时概念提取及19分件，分别精确复用洛恩、赫克托动作；新造型、遮挡补绘、极端姿态与实机均待验收。正式资源路径及既有 UUID 保持不变；三机制冻结（阵法、绝学替换、形态切换），追击禁用。原生 Spine 实机、GPU、设备及生产网络仍未验收。

## 1. 工程入口与目录

将全部独立 ZIP 解压到同一**新目录**，打开其中 `RavenholdtCocosProject1/project.json`。不要覆盖旧工程，否则被删除的历史目录仍会留在磁盘。Cocos 3.8.8 首次打开时会重新生成 `temp/`、`library/`；旧机器绝对路径的临时配置已移出。`tsconfig.json` 依赖 Creator 生成的 `temp/tsconfig.cocos.json`，无头测试则使用 `tests/tsconfig.*.json`。

```text
RavenholdtCocosProject1/
├── README.md                     # 唯一根目录入口
├── assets/                       # 正式客户端资源（不移动、不改 UUID）
│   ├── scenes/                   # 5 个正式场景
│   ├── scripts/                  # TypeScript 业务、视图、表现
│   └── resources/                # 运行数据、地图、纹理、动画
├── server/                       # Python HTTP/SQLite、Node 权威重放
│   ├── src/{online,battle,db,fortress}/
│   ├── fixtures/                 # 服务端测试输入
│   └── runtime-archives/         # 历史重放运行时及指纹（必须保留）
├── tools/                        # 构建、工坊、地图及动画制作工具
│   ├── battle-assets/           # 正式动作源及 characters/ 新角色生产工作区
│   ├── story-studio/             # 本地剧情/技能工坊
│   ├── engineering/              # 分级门禁、字节校验、性能
│   └── architecture-audit/       # 结构审计
├── tests/                        # 核心、视图、HTTP、动画回归及夹具
├── reference/                    # 批准记录、历史输入、骨骼源及测试基线
├── docs/                         # 两份合并手册、迁移清单、验证记录
├── .story-studio/                # 原草稿及恢复备份，原样保留
├── node_modules/typescript/      # 锁定 5.8.2，支持离线回归
├── settings/、profiles/           # Creator 工程及编辑器设置
└── project.json、package*.json、tsconfig.json、Ravenholdt.tiled-project
```

## 2. 客户端场景与模块

| 场景（assets/scenes/） | 职责 |
|---|---|
| Fortress.scene | 要塞、账号英雄、背包、进入战斗或剧情 |
| BattlePreparation.scene | 出阵、技能装备、布阵 |
| Battle.scene | 战术地图、权威事件演出 |
| StorySelect.scene | 主线选择及解锁 |
| StoryDialogue.scene | 对白、ACG、剧情衔接 |

`assets/scripts/Entry/GameLauncher.ts` 是场景生命周期和装配入口；`LauncherRoutePolicy.ts` 负责路由约定。构建时包含五个场景，Fortress 为启动场景，场景名不改。

| 脚本目录（assets/scripts/） | 维护职责 |
|---|---|
| Battle/Engine/V11/ | 权威状态、伤害、反应、移动、目标、内容校验、快照 |
| Battle/Session/ | BattleSessionPort、读模型、事件日志、TacticalV11SessionAdapter |
| Battle/Online/ | 在线客户端、剧情/训练桥、在线会话适配 |
| BattleView/ | 地图、输入、布阵、HUD、战斗演出，不另算权威伤害 |
| Fortress/ | 要塞合同、状态、模拟、UI、在线网关 |
| HeroState/、Inventory/ | 英雄养成、装备、库存及界面 |
| Story/、Presentation/ | 剧情目录、对白、ACG及表现 |
| Layout/、OnlineAuth/ | UI布局、在线认证 |

数据流：输入 → BattleSessionPort → 本地 V11 或在线权威会话 → 事件批次及只读模型 → BattlePresentationDirector → 角色/地图/特效 → 界面。表现层不写入最终HP、奖励或权威坐标。

## 3. 正式资源与动画

| 资源路径（assets/resources/） | 用途 |
|---|---|
| v11packs/ | playtest-tactical、story-battles、DEV101候选、DEV113批准包；按版本使用 |
| story/ | story_catalog.json、dialogue_scripts.json、offline_battle_catalog.json、character_presentations.json |
| battle-maps/ | TMX/TSX及纹理；依赖路径不能随意重命名 |
| fortress/ | 要塞数据、prefabs及美术 |
| ravenholdt/battle-art/、portraits/、ui/、layout/ | 战斗静态美术、立绘、UI与布局 |
| ravenholdt/battle-spine-dev1163/、battle-spine-dev1164/ | 四英雄正式原生 Spine 源（含 DEV1173 动作及 Kai 修复） |
| ravenholdt/battle-cutout-dev1168/ | 四英雄同源分件及动作数据 |
| ravenholdt/battle-cutout-dev1169/ | 四类敌人及车夫的分件动画 |
| ravenholdt/battle-fx-dev1169/ | 箭矢及七种基础特效纹理 |

`BattleView/presentation/` 下的 `BattlePresentationDirector.ts`、`BattleMotionRegistry.ts`、`CocosBattleSpineActors.ts`、`BattleSpineMotionAdapter.ts`、`CocosBattleCutout.ts`、`SkillPresentationRegistry.ts` 是动作接入主要入口。四英雄原生优先、分件回退、最后静态；非英雄使用分件。DEV1171 每格普通移动 0.36 秒、双倍速 0.18 秒，强制位移仍 0.20 秒。共九类角色、144个动作配置，尚未实现世界坐标脚底锁定。当前 `reference/` 的旧候选骨骼是回归输入，不是正式动画源；**不要执行旧 stage/build 工具覆盖现行资源**。

## 4. 服务端、工坊及参考数据

- 服务端入口：`server/src/online/http_server.py`；`dev113_repo.py` 读取批准记录，`dev113_training_repo.py` 读取训练源。仅修改两处文件的历史数据路径，批准数据哈希不变。`server/src/battle/` Node重放复用权威引擎；`server/src/db/` 保存数据库合同。历史运行时归档不能删除。
- 工坊：`npm run story:studio` 或 Windows `start_story_studio.bat`，访问 `http://127.0.0.1:4173/`。`tools/story-studio/public/` 为页面，`skill-library.js`、`joint-release.dev123.js` 等为本地编译/发布。保留 `.story-studio/` 原草稿和备份，升级前备份自己的本地修改；不把测试认证、工坊直接暴露公网。
- `reference/`：历史目录名保留是为了可追溯，内容仅保留批准、测试或生成工具仍需要的输入。DEV9/101 为候选与训练输入，DEV113/113P 为批准及工坊种子，DEV4/83P 为冻结规则，DEV1144/131/133 为字节与保护基线，DEV1158/1159/1161–1164 为源美术与骨骼测试夹具，DEV1168/1171 为静态回退及步态基线。`approved-definitions.json` 为测试使用的批准定义。旧版内部 provenance 字符串原样保留；迁移路径见 `cleanup_manifest.csv`。
- 旧版阶段报告、旧文档审计、重复预览与缓存不再随主工程交付。独立历史归档保留原路径和原字节，不是新工程依赖。原有规则与接口手册已合并为 `DEVELOPMENT_REFERENCE.md`（历史技术参考，现行结构以本册为准）。

## 5. 开发、测试与维护

在工程根目录执行（Node 20+、Python 3.9+，TypeScript 5.8.2；缺依赖时 `npm ci`；服务端 `python -m pip install -r server/requirements-p1b.txt`）。

| 命令 | 用途 |
|---|---|
| `npm run typecheck:view` | 无头视图类型检查 |
| `npm run build:ravenholdt-v35-dev122` | 核心 TS 编译，生成服务端重放所需 JS |
| `npm run build:fortress-view` | 无头视图运行构建 |
| `node tools/verify_final_project.js --allow-pending-spine` | 仅源结构审计；只允许既有12个原生源缺.meta，其他问题仍失败 |
| `npm run verify:final` | 严格结构检查，缺.meta仍失败 |
| `npm run test:engineering:release` | 正式连续门禁，包含真实Chromium本地工坊，不自动发布 |
| `npm run verify:runtime-bytes` | 已编译的权威运行时字节基线 |
| `npm run verify:legacy-runtime` | 历史重放归档完整性 |
| `python -m unittest tests.test_dev1171_gait -v` | 九类步态及四英雄同源数据验证 |

测试报告输出 `tests/.build-reports/`，编译产物 `tests/.build*/`，不随主工程交付。日常不再在根目录新建 DEV*_DOCS。新增说明更新本册；新增机器可读基线按职责进入 reference/ 或 tests/fixtures/。不删除动态资源、.meta、旧票据所需运行时或未发布草稿。真实 Creator 导入后应重新执行严格门禁；不要手工伪造 Spine 元数据。

## 6. 整理、升级及验收

- 推荐完整分卷解压到新目录；若使用增量补丁，先备份本地工程与草稿，关闭 Creator，按补丁 README 执行 dry-run。补丁对所有变更、删除逐文件核验旧 SHA-256，删除仅限清单中的历史资料、迁移源及旧缓存，不删除 assets、用户草稿或服务端运行时。补丁不是全文件系统事务，发生中断应从备份恢复。
- `cleanup_manifest.csv` 记录迁移、移出和引用调整；`validation.json` 记录本轮实际执行结果。历史归档可单独解压查阅，不要解压回主工程。
- 真实 Cocos 3.8.8 导入、两关 GPU/触控、角色动作自然度及设备性能、生产认证和网络仍需实机验收。源结构检查不是严格发布门禁，测试通过不代表生产上线。

## 战场资源统一制作入口（DEV1173）

见 [BATTLE_ASSET_STANDARD.md](BATTLE_ASSET_STANDARD.md)。`tools/battle-assets/motions.json` 为现有9类角色统一动作源，`compile.py` 同源生成13个运行 JSON，`review.py` 离线预览。旧版本动画构建脚本仅供历史回归，不得覆盖现行资源。

### DEV1178 角色工作区

`tools/battle-assets/characters/{marlow,serin}/` 各含静态资源清单、概念来源记录、基础分件和 `rig_draft/` 中的 `motions.json`、`rig.json`、`reuse_geometry.json`、`review.json`、`part_review.json`。瑟琳另存原始尺寸的 `concept_input_crop.png` 和 `concept_extract.png`、插值工作图 `concept_working.png`；不把生成展示板或其测试文字纳入工程。`build_dev1178_skins.py` 只生产指定离线角色，禁止覆盖旧角色。未改变 `assets/`、`server/` 或正式动作源。

### DEV1179 埃德蒙资源工作区

`tools/battle-assets/characters/greymoor/` 含独立母图、静态资源清单、概念来源与19个分件、20骨骼的离线原型；`build_dev1179_greymoor.py` 是本轮指定原画的可复现制作脚本，沿用 `build_dev1178_skins.build_parts` 和 `reuse_rig.py`，仅适配几何，不改动任何动作轨道。新增专项 `tests/test_dev1179_greymoor.py`。塞弗林、阿德里克保留 missing；瑟琳暂保留低分辨率原型。原有角色资源及 `assets/`、`server/` 字节一致。

### DEV1180 主祭资源工作区

`tools/battle-assets/characters/morn/` 含独立母图（原始文件字节保留）、静态资源、19个分件和20骨骼、16个动作/296帧的离线原型。`build_dev1180_morn.py` 复用赫克托轨道；共享 `build_parts` 新增可选 `occluded_legs`，缺省行为不变，避免长袍像素归属隐藏腿部。新测试 `tests/test_dev1180_morn.py` 验证来源哈希、动作、分件及绑定隔离。塞弗林及瑟琳高清母图仍待制作；不修改运行层、权威机制。

### DEV1181 隔离式美术升级

`tools/battle-assets/characters/stage_skin_upgrade.py` 读取独立美术、分件、几何和覆盖报告，在临时副本中重用 `prepare_static.py`、`reuse_rig.py`、`check.py`。输出到工程之外的新目录：`<actor>/`、`catalog_row.json`、`upgrade_manifest.json`（基线和候选文件 SHA-256、过时文件、原动作来源及检查结果）。不自动覆盖、不修改运行层。`tests/test_dev1181_skin_upgrade.py` 使用 Morn 真实分件作为隔离测试夹具，验证旧版资源不变，严禁将该夹具当作瑟琳新图。候选美术仍需视觉检查；后续确认来源后，由集成方根据基线哈希审核并替换原角色目录、更新台账和对应的历史专项测试。

DEV1182：塞弗林 `severin` 独立1024×1536 RGBA母图、18分件、20骨骼，精确复用赫克托16动作/296帧。保留 staff 骨骼但无武器贴图；角色仍为剧情NPC、未注册。累计8类离线原型128动作/2466帧（含瑟琳临时美术）；瑟琳高清源仍未取得，展示板排除。所有原角色验证报告一致，视觉和实机待验收。

DEV1183：流浪灰烬拾荒者 `salvager_wanderer` 独立1024×1536 RGBA母图、19分件、20骨骼，精确复用赫克托16动作/296帧。原 staff 骨骼挂载独立拾荒镐，持握侧按美术适配。累计9类离线原型144动作/2762帧（含瑟琳临时图）；未正式注册。灰脊联盟两类及瑟琳高清美术待制作。长柄镐重击/护卫伸出较远，遮挡补绘、极端姿态及实机待验收。23项角色专项测试通过（含上一版超时夹具）；9类47,250项关节检查通过，正式9角色13输出编译通过。TypeScript检查超时，历史JS回归本轮未执行。三机制冻结，追击禁用。

DEV1184：灰脊联盟重装护卫 `greycrest_guard` 独立1024×1536 RGBA母图、19分件（含独立披风）、19骨骼，精确复用洛恩16动作/394帧。原 sword 骨骼挂载重锤；盾牌保持独立挂点。累计10类离线原型160动作/3156帧（含瑟琳临时图），未正式注册。护卫逐帧7092项接缝检查、全10类54342项通过；原9类报告一致。角色专项24/25通过，隔离升级夹具本次超时；TypeScript及DEV1168—1171共1044项断言通过。遮挡补绘及披风块状接缝、死亡贴地仍需视觉验收。裂隙勘探员和瑟琳高清图待制作。三机制冻结，追击禁用。


### DEV1185 灰脊联盟裂隙勘探员

DEV1185：灰脊联盟裂隙勘探员 `greycrest_surveyor` 独立1024×1536 RGBA母图、19分件、20骨骼，精确复用赫克托16动作/296帧；staff 骨骼挂载长柄测量仪。累计11类离线原型176动作/3452帧（含瑟琳临时美术），未正式注册。新增5328项关节检查、全11类59670项通过；原10类报告一致。角色专项27/27通过，隔离升级夹具补测通过；TypeScript及DEV1168—1171共1044项断言通过。长柄装置重击横向伸展较大，衣摆、遮挡补绘和死亡姿态待视觉及实机验收。瑟琳高清母图仍待制作，本轮未尝试生成。阵法、绝学替换、形态切换冻结，追击禁用。


### DEV1186 鸦巢堡普通守卫

DEV1186：鸦巢堡普通守卫 `ravenholdt_guard` 独立1024×1536 RGBA母图、19分件、19骨骼，精确复用洛恩16动作/394帧；spear 挂载 sword 骨骼，盾牌独立。累计12类离线原型192动作/3846帧（含瑟琳临时美术），未正式注册。新增7092项关节检查、全12类66762项通过；原11类报告一致。角色专项28/29通过，隔离升级夹具超时；TypeScript及DEV1168—1171共1044项断言通过。长矛攻击横向跨度大，死亡姿态浮空、盾后手臂补绘及接缝待视觉和实机验收。瑟琳高清母图本轮未尝试，格雷穆尔重装步兵待制作。阵法、绝学替换、形态切换冻结，追击禁用。


### DEV1187 格雷穆尔重装步兵

DEV1187：格雷穆尔重装步兵 `greymoor_infantry` 独立1024×1536 RGBA母图、17分件、19骨骼，精确复用凯伊16动作/394帧；axe 挂载 weapon 骨骼。累计13类离线原型208动作/4240帧（含瑟琳临时美术），未正式注册。新增6304项关节检查、全13类73066项通过；原12类报告一致。新增角色专项2/2通过；其余专项未重跑（上一版隔离升级夹具超时仍待补测）。TypeScript及DEV1168—1171共1044项断言通过。披风补绘接缝、重击时副手姿态、死亡贴地与武器持握语义待视觉和实机验收。瑟琳高清母图本轮未尝试，阵法、绝学替换、形态切换冻结，追击禁用。

### DEV1188 格雷穆尔军用弩手

DEV1188：格雷穆尔军用弩手 `greymoor_crossbow` 独立1024×1536 RGBA母图、9分件、8骨骼，精确复用 Archer 16动作/394帧。弩与持械手共用 weapon_arm 骨骼，分件补绘使用实际持握中心（可选 joint_centers；旧配置不变）。累计14类离线原型224动作/4634帧（含瑟琳临时美术），未正式注册。新增3152项关节检查、全14类76218项通过；原13类报告一致。新增角色专项2/2通过，历史专项套件未重跑，隔离升级夹具仍待补测。正式9角色13输出编译、TypeScript及DEV1168—1171共1044项断言通过。弩机装填、弩矢释放及死亡贴地尚需视觉和实机验收，瑟琳高清母图和圣庭骑士仍待制作。阵法、绝学替换、形态切换冻结，追击禁用。

复现：`python tools/battle-assets/characters/build_dev1188_crossbow.py <独立母图路径>`（仅用于尚无该角色资源的 DEV1187 副本；先同步可选 joint_centers 支持）。新增专项：`python -m unittest tests.test_dev1188_crossbow -v`。


### DEV1189 圣庭庇护骑士

DEV1189：圣庭庇护骑士 `sanctum_knight` 独立1024×1536 RGBA母图、19分件、19骨骼，精确复用洛恩16动作/394帧；mace 挂载 sword 骨骼，盾牌独立。累计15类离线原型240动作/5028帧（含瑟琳临时美术），未正式注册。新增7092项关节检查、全15类83310项通过；原14类报告一致。新增专项2/2通过；历史专项未全量重跑，隔离升级夹具仍待补测。正式9角色13输出编译、TypeScript及DEV1168—1171共1044项断言通过。新造型未用户审核，披风及盾后手臂补绘、死亡浮空待视觉和实机验收。瑟琳高清母图本轮未尝试生成。阵法、绝学替换、形态切换冻结，追击禁用。

复现：`python tools/battle-assets/characters/build_dev1189_knight.py <独立母图路径>`（仅用于尚无该角色的 DEV1188 副本）。新增专项：`python -m unittest tests.test_dev1189_knight -v`。


### DEV1190 绯血贵族剑士

DEV1190：`crimson_duelist` 独立1024×1536 RGBA母图、19分件、20骨骼，精确复用玛蕾娜16动作/296帧。累计16类离线原型256动作/5324帧（含瑟琳临时美术），未正式注册。新增5328项关节检查、全16类88638项通过；原15类报告一致。新增专项2/2通过；历史专项未全量重跑，隔离升级夹具仍待补测。正式9角色13输出编译、TypeScript及DEV1168—1171共1044项断言通过。新造型未用户审核；衣摆补绘、刺剑与现有挥击动作差异、死亡姿态及实机待验收。瑟琳高清母图及亡骸记忆学者、独立深渊研究者未制作。三机制冻结，追击禁用。

复现：`python tools/battle-assets/characters/build_dev1190_duelist.py <独立母图路径>`（仅用于尚无该角色的 DEV1189 副本）。新增专项：`python -m unittest tests.test_dev1190_duelist -v`。

### DEV1191 亡骸记忆学者

DEV1191：亡骸记忆学者 `ossuary_scholar` 独立1024×1536 RGBA母图、19分件、20骨骼，精确复用赫克托16动作/296帧；staff 挂载记忆杖。累计17类离线原型272动作/5620帧（含瑟琳临时美术），未正式注册。新增5328项关节检查、全17类93966项通过；原16类报告一致。新增专项2/2通过；历史专项未全量重跑，隔离升级夹具仍待补测。正式9角色13输出编译、TypeScript及DEV1168—1171共1044项断言通过。新造型未用户审核，长袍遮挡补绘、记忆杖运动范围及死亡贴地待视觉和实机验收。瑟琳高清母图及独立深渊研究者本轮未制作。阵法、绝学替换、形态切换冻结，追击禁用。

复现：`python tools/battle-assets/characters/build_dev1191_scholar.py <独立母图路径>`（仅用于尚无该角色的 DEV1190 副本）。新增专项：`python -m unittest tests.test_dev1191_scholar -v`。


### DEV1192 独立深渊研究者

DEV1192：`abyss_researcher` 独立1024×1536 RGBA母图、19分件、20骨骼，精确复用赫克托16动作/296帧；staff 挂载测量杖。累计18类离线原型288动作/5916帧（含瑟琳临时美术），未正式注册。新增5328项关节检查、全18类99294项通过；原17类报告一致。新增专项2/2通过；历史角色专项未全量重跑，隔离升级夹具仍待补测。正式9角色13输出编译、TypeScript及DEV1168—1171共1044项断言通过。长袍隐藏腿部近似补绘、测量杖运动范围和死亡贴地待视觉与实机验收。瑟琳高清母图本轮未尝试；剩余10类概念待审核，不伪造批准。阵法、绝学替换、形态切换冻结，追击禁用。

复现：`python tools/battle-assets/characters/build_dev1192_abyss.py <独立母图路径>`（仅用于尚无该角色的 DEV1191 副本）。新增专项：`python -m unittest tests.test_dev1192_abyss -v`。

### DEV1193 瑟琳高清候选与脚底锚点

独立1024×1536 RGBA瑟琳母图及19分件、20骨骼、16动作/296帧候选位于 `tools/battle-assets/candidates/DEV1193-serin/`；使用 `characters/build_dev1193_serin.py` 及既有隔离工具生成。旧瑟琳原型及台账保持原字节，候选未应用、待视觉审核。静态缩放后按真实alpha轮廓底边对齐锚点，避免半透明末行消失导致偏差；不重新生成旧资源。圣庭巡行医师和巡察审查官文字方案位于 `candidates/DEV1193-sanctum-brief.json`，未取得独立美术图，不改变审核状态。候选全量隔离校验通过，瑟琳5328项关节检查，专项及相关回归7/7，正式9角色13输出编译、TypeScript、历史动画1044项断言通过。实际视觉及Creator验收仍待完成；阵法、绝学替换、形态切换冻结，追击禁用。

### DEV1194 圣庭巡行医师独立候选

`tools/battle-assets/candidates/DEV1194-sanctum-healer/`：1024×1536 RGBA独立母图、19分件、20骨骼，精确复用 `draft:hector` 16动作/296帧，5328项逐帧关节检查通过。`characters/build_dev1194_healer.py` 只在一次性隔离工作区临时设置生产资格，真实台账保持待审核、未制作、未注册，禁止直接应用候选。候选的古金饰边及花饰比文字初稿华丽，长袍遮挡补绘及死亡贴地需视觉审核；巡察审查官仍为文字候选，瑟琳高清候选未替换旧资源。专项2/2，现行18类原型99294项检查报告与DEV1193一致，正式9角色13输出编译、TypeScript及历史1044项断言通过。无新动作轨道、无运行资源变更；阵法、绝学替换、形态切换冻结，追击禁用。Creator/GPU/设备/生产网络/全量门禁未验收。

复现：`python tools/battle-assets/characters/build_dev1194_healer.py <独立原画PNG> <新的候选目录> <预览输出PNG>`；检查：`python -m unittest tests.test_dev1194_healer_candidate -v`。


### DEV1195 圣庭巡察审查官独立候选

`tools/battle-assets/candidates/DEV1195-sanctum-examiner/`：1024×1536 RGBA 独立母图、19分件、20骨骼，精确复用 `draft:hector` 16动作/296帧，5328项逐帧关节检查通过。审查杖独立挂载，卷宗随空闲手分件运动。仅在一次性隔离工作区临时设置生产资格；真实台账不变，候选待审核、未注册。医师候选回归2/2、审查官专项2/2，现行18类原型99294项检查报告与DEV1194一致，正式9角色13输出编译、TypeScript及历史1044项断言通过。绯血封印术士本轮未制作；瑟琳高清候选未应用。长袍补绘、杖的横向跨度/预览裁切和死亡贴地待验收。阵法、绝学替换、形态切换冻结，追击禁用。Creator/GPU/设备/生产网络/全量门禁未验收。

复现：`python tools/battle-assets/characters/build_dev1195_examiner.py <独立原画PNG> <新的候选目录> <预览输出PNG>`；检查：`python -m unittest tests.test_dev1195_examiner_candidate tests.test_dev1194_healer_candidate -v`。

### DEV1198（合并 DEV1196–1198）批量候选资源与合同预检

基线 DEV1195。合并范围：绯血封印术士、绯血契约执行者、烬誓重斧猎人、烬誓荒野猎手、烬誓烈焰技师、亡骸生命研究医师。实际交付 `candidates/DEV1198-crimson-sealer/`（独立1024×1536 RGBA 原画；19分件、20骨骼；精确复用 `draft:hector` 16动作/296帧；5328项关节覆盖）。生成原图中的独立法术光环在工作图中按明确Alpha掩膜排除，原图及来源哈希保留。`candidates/DEV1198-batch-plan.json` 记录全部6角色的真实台账身份、设计方案、原模板骨骼/插槽/动作哈希及预期采样数；其余5类独立原画未取得（图像生成误为汇报板，均排除），仅完成模板合同预检和文字设计，不计为资源完成。真实台账与正式运行层不变；候选未审核、未应用。累计21类独立高清美术及离线原型（含瑟琳高清候选、3个未审核新角色候选），336动作/6804帧（不重复统计瑟琳升级）。18类现行报告99294项一致；本轮专项8/8（封印术士、批次合同、医师、审查官各2项），正式9角色13输出编译、TypeScript及历史1044项断言通过。历史专项未全部重跑；Creator/GPU/设备/生产网络/Full Gate未验收。遮挡补绘、杖在护卫姿态裁切和死亡贴地待视觉检查。阵法、绝学替换、形态切换冻结，追击禁用。

复现：`python tools/battle-assets/characters/build_dev1198_sealer.py <独立原画PNG> <新的候选目录> <预览输出PNG>`；验证：`python -m unittest tests.test_dev1198_sealer_candidate tests.test_dev1198_batch_plan tests.test_dev1194_healer_candidate tests.test_dev1195_examiner_candidate -v`。


### DEV1199 绯血契约执行者及合并批次续产

基线 DEV1198。`tools/battle-assets/candidates/DEV1199-crimson-executor/`：独立1024×1536 RGBA原画、19分件、20骨骼；精确复用 `draft:marena` 16动作/296帧、5328项逐帧关节检查。黑铁轻甲、暗绯红披肩与独立契约长剑；未审核、不注册。`candidates/DEV1199-batch-status.json` 记录六角色累计状态：封印术士、契约执行者两名已产出；烬誓三类、亡骸生命研究医师四名仍待独立原画；本轮重斧猎人的展示板排除。原DEV1198合同作为历史快照保留。现有18类台账与所有既有候选保持不变。累计22类独立高清美术及离线原型（包含瑟琳高清候选及4名未审核新角色候选），352动作/7100帧，不重复计瑟琳升级。候选与合同专项10/10，原18类99294项关节检查报告与DEV1198完全一致，正式9角色13输出编译、TypeScript和历史1044项断言通过（Cocos stub）。长衣遮挡补绘、披风接缝、死亡贴地和武器显示范围待视觉验收。历史专项未全跑、Creator原生Spine/设备/生产网络/Full Gate未验收。阵法、绝学替换、形态切换冻结，追击禁用。

复现：`python tools/battle-assets/characters/build_dev1199_executor.py <独立原画PNG> <新的候选目录> <预览输出PNG>`；专项：`python -m unittest tests.test_dev1199_executor_candidate -v`。


### DEV1200 烬誓重斧猎人候选

基线 DEV1199。`candidates/DEV1200-ember-axe-hunter/` 包含独立1024×1536 RGBA 原画、17分件、19骨骼，精确复用 `runtime:kai` 16动作/394帧，6304项逐帧关节覆盖通过。余烬橙、熔铜、焦褐皮革，V2复审状态保持不变。`candidates/DEV1200-batch-status.json`：合并批次3/6完成；荒野猎手、烈焰技师、亡骸生命研究医师待独立原画。荒野猎手生成结果不合格，未纳入。累计23/28类原型（含候选），368动作/7494帧，不重复计瑟琳升级。真实台账及正式运行资源不变。候选及合同专项12/12；现行18类99294项检查报告一致；正式9角色13输出、TypeScript、历史1044项断言通过（Cocos stub）。双手持斧副手脱离、遮挡补绘和死亡贴地待验收。历史专项未全跑；Creator原生Spine、设备、生产网络、Full Gate未验收。阵法、绝学替换、形态切换冻结；追击禁用。

复现：`python tools/battle-assets/characters/build_dev1200_axe.py <独立原画PNG> <新候选目录> <预览PNG>`；验证：`python -m unittest tests.test_dev1200_axe_candidate -v`。

## DEV1201 烬誓荒野猎手候选

DEV1201：烬誓荒野猎手 `ember_marksman` 独立1024×1536 RGBA母图、8分件、8骨骼；精确复用 `runtime:archer` 16动作/394帧，2758项关节覆盖检查通过。反曲弓与持械手臂共用 weapon_arm，弓弦及拉弓手势、死亡贴地、遮挡补绘仍待视觉验收。候选目录 `tools/battle-assets/candidates/DEV1201-ember-marksman/`；复现脚本 `characters/build_dev1201_marksman.py SOURCE OUTPUT PREVIEW`。真实台账及正式运行资源不变，合并批次4/6完成；烈焰技师和亡骸生命研究医师待独立原画，错误生成的另一版弓手及组合展示图排除。累计24/28类原型（含候选），384动作/7888帧，不重复统计瑟琳高清候选。候选及合同专项14/14通过，现行18类99294项报告一致，正式9角色13输出、TypeScript、历史1044项断言（Cocos stub）通过；历史专项未全部重跑，Creator原生Spine、设备、生产网络及Full Gate未验收。阵法、绝学替换、形态切换冻结；追击禁用。


## DEV1202 烬誓烈焰技师候选

DEV1202：烬誓烈焰技师 `ember_technician` 独立1024×1536 RGBA原画（烟雾Alpha，保留原始编码），手工多边形轮廓提取工作图，排除独立悬浮能量球；女性工匠造型待审。19分件、20骨骼，精确复用 `draft:hector` 16动作/296帧，5328项逐帧关节检查通过。候选目录 `tools/battle-assets/candidates/DEV1202-ember-technician/`，真实台账及正式运行资源不变。批次5/6完成，亡骸生命研究医师待原画；累计25/28类原型（含候选），400动作/8184帧，不重复统计瑟琳高清候选。专项16/16，现行18类99294项报告一致，正式9角色13输出、TypeScript、历史1044项断言（Cocos stub）通过。手工轮廓、遮挡补绘及死亡贴地待视觉验收；历史专项未全跑；Creator原生Spine、设备、生产网络和Full Gate未验收。阵法、绝学替换、形态切换冻结；追击禁用。

复现：`python tools/battle-assets/characters/build_dev1202_technician.py SOURCE OUTPUT PREVIEW`；专项：`python -m unittest tests.test_dev1202_technician_candidate -v`。


DEV1203：`tools/battle-assets/characters/build_dev1203_physician.py`、`candidates/DEV1203-ossuary-physician/`、`candidates/DEV1203-batch-status.json`、`candidates/DEV1203-remaining-contracts.json`；医师仅临时候选（502×831原始裁切、插值1024×1536），非独立高清；真实台账及正式运行资源保持不变。两项角色预检不代表美术生产完成。

## DEV1204 骸生者守卫候选

DEV1204：骸生者守卫 `ossuary_sentinel` 独立1024×1536 RGBA原画、17分件/19骨骼，精确复用凯伊16动作/394帧，6304项关节覆盖通过。候选目录 `tools/battle-assets/candidates/DEV1204-ossuary-sentinel/`；战戟挂载 weapon，历史分件名 axe 不变。披风补绘条带、单手持戟与死亡贴地仍待视觉验收。深渊异化者独立原画及亡骸医师高清升级未完成。整体27/28离线原型（26类独立高清含候选），432动作/8874帧。专项22/22，现行18类99294项报告一致，正式9角色13输出、TypeScript、四组历史1044项断言（Cocos stub）通过。真实角色台账、冻结机制及正式运行资源不变；原生Spine、设备、生产网络、Full Gate待验收。复现：`python tools/battle-assets/characters/build_dev1204_sentinel.py SOURCE OUTPUT PREVIEW`。专项：`python -m unittest tests.test_dev1204_sentinel_candidate -v`。

## DEV1205 · 深渊异化者候选及资源汇总

`abyss_altered` 独立1024×1536原画，保留原图及清理 Alpha<=10 的工作图；7分件、8骨骼，精确复用 `runtime:enemy` 16动作/394帧、2364项关节覆盖。晶体手臂固定挂载 `weapon_arm`，不启用形态切换及追击。生成脚本 `tools/battle-assets/characters/build_dev1205_altered.py`，输入候选内 `concept_original.png`，输出新候选目录及预览。`tools/battle-assets/candidates/DEV1205-resource-inventory.json` 汇总28类实际原型，27类独立高清美术，医师仍为DEV1203临时素材，瑟琳高清候选未应用。索引不等于审核及注册。新造型、简化骨骼、接缝、死亡贴地及实机仍待验收。

## DEV1206 · 28类角色美术审核准备

亡骸生命研究医师 `ossuary_physician` 独立1024×1536原画，人工轮廓提取，19分件、20骨骼，原赫克托16动作/296帧、5328项关节覆盖。保留DEV1203临时候选。打开 `tools/battle-assets/candidates/DEV1206-review/index.html` 查看28类角色、四组总览、448个动作代表姿态的实际离线渲染。`resource_inventory.json` 记录选定资源和待审状态，`replacement_readiness.json` 记录瑟琳及医师新旧资源哈希、原动作与挂点合同；不自动覆盖、批准或注册。现行台账、运行文件和冻结机制不变。视觉、原生渲染、设备、生产网络及Full Gate待验收。

复现：`python tools/battle-assets/characters/build_dev1206_review.py <不存在的输出目录>`；医师使用 `build_dev1206_physician_hd.py <concept_original.png> <不存在的候选目录> <预览路径>`。

## DEV1207 · 角色集成接口与导入载荷

DEV1206 的28类选定高清源已实际导出为导入载荷，每套601文件（489分件、28 rig、28静态图、28头像、28立绘），448动作/9268帧；旧版回退只改变瑟琳与亡骸医师各23文件。导入载荷另包，不直接放入 `assets/`；工程内保留可复现脚本及哈希清单。四个现行 `v11packs` 战斗包共23个不同单位ID（含克隆），28类新角色台账的 templateId 均为空，未找到以美术ID或 rh.美术ID 为精确ID的单位。不得按名称、阵营或动作 donor 猜测权威模板。

`GothicBattleArt.ts` 增加显式 `NEW_ACTOR_ART_BINDINGS`（发布默认空数组），`CocosBattleCutout.ts` 允许固定的28个新角色资源路径，`CocosBattleSpineActors.ts` 根据显式映射直接进入现有 Cutout 加载器。静态图沿用原地图表现缓存。旧英雄与故事敌人保留原路径。绑定需要唯一真实模板ID、角色ID、初始朝向和概念/视觉/Creator导入确认。测试 fixture ID 只存在测试脚本，不进入发布配置。

从工程根目录执行：

```bash
python tools/battle-assets/characters/stage_dev1207_integration.py /tmp/rh_hd
python tools/battle-assets/characters/stage_dev1207_integration.py /tmp/rh_prior --prior
node node_modules/typescript/bin/tsc -p tests/tsconfig.view-run.json --pretty false
node tests/run-dev1207-registration.js /tmp/rh_hd
node tests/run-dev1207-registration.js /tmp/rh_prior
```

审核和导入：先确认 `DEV1207-integration/approval_template.json`，权威内容维护者提供真实 templateId；仅导入已确认的资源，保持路径，将载荷 `resources/` 的内容导入工程 `assets/resources/`，由 Creator 3.8.8 真实生成元数据；核验导入路径及图像，随后由集成方将明确批准的条目写入 `NEW_ACTOR_ART_BINDINGS`。不得伪造 .meta 或将测试 fixture 当正式 ID。回退先清空新增映射，再在备份/版本控制下选择旧载荷，并在 Creator 内重新导入；既有UUID不变。当前导入和正式绑定均未执行。

实测：高清、旧版载荷 Cocos stub 各1087断言通过，28个实际 cutout 及其16动作、转向、缺件降级、延迟回调和引用释放；TypeScript及编译9角色13输出通过，历史动画1044断言通过，DEV1206审核3/3通过。最终视觉确认、原生Creator导入、设备、生产网络及Full Gate仍待验收。冻结机制不改，追击禁用。

## DEV1208 预置资源与导入门禁

新增601个运行目录原始文件（不含 Creator 元数据），以 `DEV1208-import-journal.json` 记录安装范围。旧有正式文件及UUID保持字节一致。新增 `characters/import_dev1208.py` 安装/回退/审核工具与 `candidates/DEV1208-integration/import_audit.json`。原 DEV1207 stage 工具的碰撞保护保留；如需重新生成旧版载荷，使用尚未预置的 DEV1207 工程副本，不在当前预置工程中强行重建。详情见 `docs/DEV1208_IMPORT.md`。

## DEV1209

新增 `characters/audit_dev1209.py` 与 `candidates/DEV1209-authority-audit.json`，详情见 [权威身份核对](DEV1209_AUTHORITY.md)。

DEV1210：`tools/battle-assets/showcase/` 为独立只读浏览器动作检视入口，复用现有预置资源；`tests/run-dev1210-showcase.mjs`、`tests/run-dev1210-viewer-mock.mjs` 和 `tests/test_dev1210_browser.py` 为数值、页面测试桩及待执行原生浏览器测试。

DEV1211：`showcase/build_visual_hulls.py`、`visual-hulls.json`、`visual.mjs`、`visual-report.json` 和 `tests/run-dev1211-visual.mjs` 为只读视觉诊断及死亡贴地预览实现、数据与回归，参见 `DEV1211_VISUAL.md`。

DEV1212：`showcase/refine.mjs`、`refine-report.json`、`build_compare.py`、`compare/` 和 `tests/run-dev1212-refine.mjs`；默认关闭的预览补偿、实际资源同尺度对照、数据与回归，参见 `DEV1212_REFINE.md`。

DEV1213：`CocosBattleCutout.ts` 使用生成的 `CocosBattleGroundingData.ts`，由 `NewActorArtBinding.deathGroundingApproved` 独立批准后挂载；`showcase/build_runtime_grounding.mjs`、`review_dev1213.py`、`review_grip_reach.mjs`、`compare/dev1213/` 和 `tests/run-dev1213-grounding.mjs` 提供可复验数据。参见 [DEV1213_GROUNDING.md](DEV1213_GROUNDING.md)。

DEV1214：新增 `docs/DEV1214_ACTOR_ROLLBACK.md`、`tests/run-dev1214-actor-rollback.js` 及 `showcase/compare/dev1214/` 隔离纹理候选，受控静态/动态切换接入实际表现层，冻结机制和权威定义保持不变。

DEV1215：新增独立 Creator 检视组件、601资源元数据／尺寸预检及28角色权威身份和视觉签核交接表；不修改正式绑定和既有战场。详见 `docs/DEV1215_NATIVE_REVIEW.md`。原生验收待执行。


## DEV1216 独立演练

`tools/battle-assets/candidates/DEV1216-lab/` 保存26个演练单位、7组场景、角色用途草案、独立组件源码模板及输入哈希合同。`characters/stage_dev1216_lab.py` 只在新副本安装独立组件、美术映射及运行资源，正式工程保持不变。`tests/tsconfig.dev1216-lab.json` 与 `run-dev1216-lab-smoke.js` 仅在演练副本执行。参见 `docs/DEV1216_BATTLE_LAB.md`。

## DEV1217

剧情展示与技能表现候选：见 [`DEV1217_STORY_SKILL_LAB.md`](DEV1217_STORY_SKILL_LAB.md)。复用 DEV1216 战斗包；在隔离副本中安装3组剧情演示与78组模板/技能动作映射，正式注册不变。用户负责完整离线及原生验收。

## DEV1219（跳过 DEV1218）
统一角色合同、候选模板ID及独立演练生成；详见 `docs/DEV1219_ROSTER.md`。DEV1220 为人工验证前最后一次计划开发。正式注册仍为空，完整离线及原生验收由用户负责。

## DEV1220 最终表现层验收入口
`tools/battle-assets/candidates/DEV1220-final/` 保存验收专用组件源码模板与合同；`stage_dev1220_final.py` 生成独立副本。统一菜单调用 7 战斗、3 剧情、28×16 手动动作检视。仅副本增加 seekReviewProgress、选配战场死亡贴地；原始工程权威资源保持不变。人工验收见 `docs/DEV1220_MANUAL_ACCEPTANCE.md`。
