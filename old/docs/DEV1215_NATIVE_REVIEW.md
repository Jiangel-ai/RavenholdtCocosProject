# DEV1215 · Creator 原生资源检视及权威身份交接

基线 DEV1214。新增独立检视组件，不引用任何战斗单位、技能、Session 或注册表。既有战场不会调用它。请在**独立的验收副本**中使用，切勿把测试场景加入正式发布构建。

## 1. 原生导入前及导入后检查

在工程根目录运行 `python tools/battle-assets/characters/prepare_dev1215_native.py`（Pillow 依赖与已有美术生产工具一致）。本命令只读；检查601个原始资源、573个PNG的解码、尺寸、透明轮廓非空、28套rig的文件合同、全 assets 元数据UUID重复与新资源 SpriteFrame 原始尺寸。元数据核对不能证明实际载入或画面正确。当前基线没有601个新资源的Creator元数据；两个新增TS模块也交由Creator导入。禁止手工伪造 `.meta`。

如需重新生成未填写的审核模板和检视合同，执行 `python tools/battle-assets/characters/prepare_dev1215_native.py --prepare`。该命令会覆盖候选目录内生成的 `preflight.json`、`review_intake.json` 及生成的TS数据；已填写的人工审核表必须另外保存，不要覆盖。文件变动后应重新签核资源，而非绕过原始哈希。

## 2. Creator 3.8.8 实际验收

1. 使用Creator 3.8.8打开验收副本，等待AssetDB完成导入并确认无导入错误。
2. 在Creator中新建一个空测试场景，添加 Canvas（UI_2D，含相机）；设置可视设计分辨率至少 640×480，推荐 1280×720。不要打开现有战斗场景并附加测试组件。
3. 在 Canvas 上添加 `Dev1215NativeReview` 组件（脚本位于 `assets/scripts/BattleView/presentation/`）。`actorNumber=0` 按28角色依次检查；设为1～28时只检查对应角色。`secondsPerPose` 默认0.25秒，人工检视建议1秒或更长。`previewGrounding=false` 展示原动作；第二次可设为true对比贴地候选，不能替代独立批准。
4. 预览场景。左侧静态图、右侧Cutout、下方头像与立绘，静态图与动态根共享脚底基线、采用128格尺度。每动作3个姿态；非待机采样进度0、0.5、1，待机为初始加两次0.125秒tick，第三姿态切换镜像。每个角色资源加载超时20秒时标记失败并继续后续角色。保存控制台 `DEV1215_REVIEW_ACTOR` 和 `DEV1215_REVIEW_RESULT` JSON 日志。
5. 记录真实版本、运行环境、截图/录屏及逐角色视觉决定。`loaded_and_exercised` 仅表示资源载入、尺寸及姿态调用完成，不证明GPU画面正确或性能达标。日志刻意保持 `visualApproval:false` 和 `nativeRenderVerified:false`，不自动授权。关闭Creator后再次运行只读预检。
6. 结束后删除验收副本或移除测试场景和组件；不把测试场景、自动生成的验收缓存或测试ID发布到生产。现有正式场景未修改。

## 3. 权威角色定义缺口

`tools/battle-assets/candidates/DEV1215-native/review_intake.json` 为28角色的不可发布交接表；所有正式决定、单位定义和证据字段为空。现有4个战斗包无精确对应身份，不以动作来源、相近名字或旧敌人ID作为身份。瑟琳（档案员）和塞弗林（剧情NPC）优先建议评估纯剧情展示，不自动视为不可战斗；其他26人用途待确认。

若选择战斗角色，请由内容维护者提供基于 `assets/scripts/Battle/Engine/V11/Contracts.ts` 的 `UnitDefinitionV11` 完整定义及目标权威包。必需字段包括 `id`, `baseElement`, `stats` (maxHp/atk/def/matk/mdef/critBp/resistances/moveRange/actionCount/moveCount), `resources`, `skillIds`, `reactionIds`；另核对正式名称、职业、性别、basicAttackSkillId、equippedSkillIds、skillSlotCapacity、weaponAttackBonus、terminalEffects 等适用字段。技能和反应必须使用经批准定义及现有校验流程，禁止从美术道具推导新机制。纯剧情展示不需要战斗属性，但仍要确认剧情身份、视觉与原生资源。不得直接将交接JSON当作运行包。

签核需分别提供：概念身份、实际角色用途、目标包与定义来源（战斗角色）、真实原生加载日志、逐角色截图/录屏、动作及静态切换质量、初始朝向、贴地候选独立决定。任何一项缺失都不得正式注册。当前 `NEW_ACTOR_ART_BINDINGS` 仍为空；DEV1209门禁未绕过。

## 4. 回归命令及边界

```bash
node node_modules/typescript/bin/tsc -p tests/tsconfig.dev1215-review.json
node tests/run-dev1215-native-review.js
python -m unittest tests.test_dev1215_native_preflight -v
```

测试桩使用实际PNG尺寸和rig JSON，验证28角色、601文件、1,344个姿态调用、缺失/尺寸异常/超时/销毁后回调及引用计数。它不模拟真实AssetDB/GPU。当前没有Creator可执行程序，原生元数据与视觉签核未执行；重武器及玛蕾娜纹理仍待视觉收尾。冻结阵法、绝学替换、形态切换；追击禁用；所有原有战斗规则、资源和动作保持不变。
