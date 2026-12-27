# Ravenholdt · DEV1220 最终美术、动作与UI人工验收版

Cocos Creator 3.8.8；版本 DEV1220，基线 DEV1219。完整分卷解压到同一新目录，打开 `project.json`，等待 Creator 重新生成缓存后预览 `assets/scenes/Fortress.scene`。

- [工程结构说明（现行）](docs/PROJECT_STRUCTURE.md)
- [开发规则与接口参考（合并历史手册）](docs/DEVELOPMENT_REFERENCE.md)
- [文件整理清单](docs/cleanup_manifest.csv) · [本轮验证](docs/validation.json)

原有正式纹理、UUID、战斗规则与角色动作保持不变；新增表现层注册接口默认禁用。旧阶段资料已移出主工程，必要输入集中在 `reference/`。不要将历史归档覆盖回新工程。原生 Spine 及真实设备仍待验收。

战场资源开发：[`docs/BATTLE_ASSET_STANDARD.md`](docs/BATTLE_ASSET_STANDARD.md)；统一动作源 `tools/battle-assets/motions.json`，执行 `python tools/battle-assets/compile.py --check` 验证生成资源。

新增角色生产工作区：`tools/battle-assets/characters/`；伊莱、赫克托、玛蕾娜、马洛、瑟琳、埃德蒙、阿德里克离线分件及各16动作原型、28类角色台账。运行 `npm run test:character-production` 检查；未注册正式战斗角色。

DEV1177：新增 `characters/reuse_rig.py`，新角色优先复用现有动作轨道，重新测量基础骨骼和分件，不再逐角色重制16套动作。当时马洛、瑟琳缺独立参考母图；测试复制品未作为角色资源。

DEV1178：马洛独立原创1024×1536透明全身母图、18分件，精确复用洛恩16动作/394帧；瑟琳从生成的单人全身概念造型提取174×368原始像素临时素材，19分件，精确复用赫克托16动作/296帧，以书册替代研究杖可见分件。两者新造型未用户审核，瑟琳插值画布不等于独立高清母图；仅离线原型，不正式注册。当时5类原型80动作、1578帧。

复现与验收参见战场资源规范 DEV1178 小节；运行 `python -m unittest tests.test_character_production tests.test_character_reuse tests.test_dev1178_skin_reuse -v`。

DEV1179：埃德蒙·格雷穆尔 `greymoor` 独立1024×1536 RGBA母图、19分件、20骨骼，精确复用玛蕾娜16动作/296帧。现6类离线原型96动作/1874帧（含瑟琳临时图），仍未正式注册。塞弗林、阿德里克及瑟琳高清母图本轮未完成；阿德里克生成展示板不计入美术资产。新增造型未经用户审核，遮挡补绘与极端姿态需视觉及实机验收。

本轮回归：`python -m unittest tests.test_character_production tests.test_character_reuse tests.test_dev1178_skin_reuse tests.test_dev1179_greymoor -v`；详见 `docs/validation.json`。三机制冻结，追击禁用，正式运行资源未改。

DEV1180：阿德里克·莫恩 `morn` 独立1024×1536 RGBA母图、19分件、20骨骼，精确复用赫克托16动作/296帧。长袍可见像素归属衣摆，遮挡腿部由靴子近似纹理补绘。现7类离线原型112动作/2170帧（含瑟琳临时图），未正式注册。塞弗林及瑟琳高清母图尚未制作；新造型、长袍关节和极端姿态待视觉及实机验收。

本轮回归：`python -m unittest tests.test_character_production tests.test_character_reuse tests.test_dev1178_skin_reuse tests.test_dev1179_greymoor tests.test_dev1180_morn -v`；详见 `docs/validation.json`。三机制冻结、追击禁用，正式运行资源未改。

DEV1181：新增 `characters/stage_skin_upgrade.py`，已有精确复用的离线角色可以在隔离工作区更换独立美术及分件，不直接覆盖原资源。保留旧版文件哈希、原动作哈希和分件挂点合同，输出候选资源、台账行、旧文件清单及校验结果。使用阿德里克真实资源作为非交付测试夹具完成瑟琳候选复建；原瑟琳不变，测试夹具不作为新美术。本轮未取得合格的独立全身原画，塞弗林及瑟琳高清母图仍待制作。累计7类离线原型112动作/2170帧（含瑟琳临时美术）。

本轮回归：`python -m unittest tests.test_character_production tests.test_character_reuse tests.test_dev1178_skin_reuse tests.test_dev1179_greymoor tests.test_dev1180_morn tests.test_dev1181_skin_upgrade -v`（19项）；详见 `docs/validation.json`。不新增动作轨道、不改权威机制或运行资源。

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


DEV1203：亡骸生命研究医师 `ossuary_physician` 采用此前三联概念图的右侧完整单人造型，原始裁切502×831，手工轮廓、插值1024×1536；不是独立高清母图，技术候选待高清升级。19分件、20骨骼，精确复用 `draft:hector` 16动作/296帧，5328项关节检查通过。候选目录 `tools/battle-assets/candidates/DEV1203-ossuary-physician/`。从随包原始裁切复现34个候选文件，哈希全部一致。合并批次技术候选6/6（独立高清5/6），累计26/28类技术原型、416动作/8480帧（不重复统计瑟琳候选）；独立高清25/28。骸生者守卫与深渊异化者完成模板预检，分别采用 runtime:kai 与 runtime:enemy，尚无新美术。候选合同专项20/20，原18类99294项报告一致、正式9角色13输出、TypeScript、历史1044项断言通过。真实台账、正式运行资源不变。三机制冻结，追击禁用。Creator原生实机、网络与Full Gate仍未验收。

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

## DEV1208：原始资源预置版（尚未经过 Creator 原生导入）

完整包及增量包已在 `assets/resources/ravenholdt/` 预置 DEV1207 高清载荷的601个原始 PNG/JSON；不需要再次叠加 DEV1207 导入包。未生成任何 `.meta`，原有正式绑定仍为空。首次打开 Creator 3.8.8 后须等资源数据库导入完成，并执行下述只读审核。详情见 [DEV1208 集成操作手册](docs/DEV1208_IMPORT.md)。

## DEV1209 权威身份核对

详见 [DEV1209 权威身份核对](docs/DEV1209_AUTHORITY.md)。正式映射仍为空，原生验收待执行。


DEV1210：独立浏览器角色动作检视，28类实际预置资源、448动作、9268采样帧；启动和验证见 [DEV1210_SHOWCASE.md](docs/DEV1210_SHOWCASE.md)。本轮浏览器导航被环境策略拦截；数值对照和 DOM/Canvas 测试桩通过，未完成原生视觉验收。冻结机制及权威身份不变。

DEV1211：独立检视器增加透明凸包、持握/接缝诊断、默认关闭的死亡贴地预览；不修改正式运行资源。参见 [DEV1211_VISUAL.md](docs/DEV1211_VISUAL.md)。

DEV1212：三名重武器与四名衣摆角色可选局部补偿；28组静态／待机对照及7组补偿前后图。默认关闭，不修改运行资源；详见 [DEV1212_REFINE.md](docs/DEV1212_REFINE.md)。

DEV1213：死亡贴地补偿接入 Cocos Cutout 表现层；独立审核开关默认关闭，正式绑定仍为空，原始资源与权威逻辑不变。四个接缝关键样本重做像素接触候选，三名重武器评估有限补偿预算。参见 [DEV1213_GROUNDING.md](docs/DEV1213_GROUNDING.md)。

DEV1214：新角色静态／动态会话内回退、朝向保持、异步挂载与身份变更保护；玛蕾娜隔离纹理候选尚未达接触阈值。详见 [DEV1214 表现切换说明](docs/DEV1214_ACTOR_ROLLBACK.md)。正式绑定仍为空，原生验收未执行。

DEV1215：新增独立 Creator 检视组件、601资源元数据／尺寸预检及28角色权威身份和视觉签核交接表；不修改正式绑定和既有战场。详见 `docs/DEV1215_NATIVE_REVIEW.md`。原生验收待执行。


### DEV1216 独立战斗演练

用户负责离线和原生验收，本轮新增26个演练单位、7组2对2战斗、2类剧情展示建议。使用 `python tools/battle-assets/characters/stage_dev1216_lab.py --dest ../Ravenholdt_DEV1216_REVIEW_ONLY` 创建独立副本，详见 [DEV1216 操作说明](docs/DEV1216_BATTLE_LAB.md)。正式角色绑定仍为空，不修改现有战斗引擎、四个权威包、技能规则或原始美术。演练属性及用途为待签核假设，不可发布。

## DEV1217

剧情展示与技能表现候选：见 [`DEV1217_STORY_SKILL_LAB.md`](docs/DEV1217_STORY_SKILL_LAB.md)。复用 DEV1216 战斗包；在隔离副本中安装3组剧情演示与78组模板/技能动作映射，正式注册不变。用户负责完整离线及原生验收。

## DEV1219（跳过 DEV1218）
统一角色合同、候选模板ID及独立演练生成；详见 `docs/DEV1219_ROSTER.md`。DEV1220 为人工验证前最后一次计划开发。正式注册仍为空，完整离线及原生验收由用户负责。

## DEV1220 最终人工验收
本阶段最后一次计划开发。仅美术、动作、UI，不调整人物数值或权威规则。
在干净工程根目录执行 `python tools/battle-assets/characters/stage_dev1220_final.py --dest ../Ravenholdt_DEV1220_REVIEW`，打开独立副本、新建 Canvas 场景并挂载 `Dev1220ReviewHub`。可追加 `--grounding-preview`（独立新目录）对照死亡贴地。详见 [人工验证手册](docs/DEV1220_MANUAL_ACCEPTANCE.md)。禁止生产发布；删除副本回退。
