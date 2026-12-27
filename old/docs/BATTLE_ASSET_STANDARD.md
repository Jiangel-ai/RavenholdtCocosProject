# Ravenholdt 战场资源开发规范 · v1

适用基线 DEV1173 / Cocos Creator 3.8.8 / 2D 正交战棋。本文是交给其他模型或美术开发者的唯一战场资源生产入口。它描述当前可运行的资源合同，不把离线预览当作 Creator 验收。

## 1. 工作边界：资源、表现、权威逻辑

| 层 | 文件 | 可做 / 不可做 |
|---|---|---|
| 制作源 | `tools/battle-assets/motions.json` | 骨骼层级、分件局部偏移、动作关键帧；不包含技能伤害、格子坐标、回合状态 |
| 编译 | `tools/battle-assets/compile.py` | 同源生成 Spine 动画和 cutout 采样数据；不修改纹理、UUID、角色注册、规则 |
| 运行资源 | `assets/resources/ravenholdt/` | PNG、Atlas、Spine JSON、rig.json、地图与特效；保留现有路径及 UUID |
| 角色绑定 | `assets/resources/story/character_presentations.json`、`GothicBattleArt.ts`、`CocosBattleCutout.ts`、`CocosBattleSpineActors.ts` | 已有角色换动作无需修改绑定；新增角色需由集成方显式登记模板 ID、资源路径及回退，不猜测显示名 |
| 表现 | `assets/scripts/BattleView/presentation/`、`TacticalMapView.ts` | 接收事件，播放动作、插值、转向、特效、飘字、暂停、快进；不另算伤害 |
| 权威 | `assets/scripts/Battle/Engine/V11/`、`Battle/Session/`、`server/` | 禁止资源制作方修改；本地及在线事件是唯一战斗事实 |

事件流：权威事件 → BattlePresentationDirector → BattleMotionRegistry / BattleSpineMotionAdapter → native Skeleton 或 CocosBattleCutout → 地图角色/特效。角色地图坐标由表现导演按事件插值；骨骼 root 是局部美术根，不能代替世界坐标。死亡保留到演出结束。阵法、绝学替换、形态切换冻结，追击禁用。

## 2. 美术交付合同

- 视觉：深铁黑、古铜、哥特暗色写实；沿用现有职业轮廓、配色、装备与原画。地图 128×128 Tile，角色参考高度 150px，默认朝右，脚底锚点在局部 (0,0)，Y 向上。地图实际显示比例由 cell/128 控制，水平转向由运行层统一镜像；不制作左右两份纹理。
- 分件：RGBA PNG、透明背景、无阴影烘焙到脚下；原画、可编辑分件与遮挡补绘分开。优先拆头、躯干、上臂、前臂、手、武器、披风、大腿、小腿、靴子。长袍角色允许只露靴子，但不要伪造可见膝盖。关节应有隐藏重叠区，禁止把腿、弓弦、手等残余像素留在披风/躯干上。保持同一角色的透视、光向、比例。
- 图集：四英雄使用 Spine 3.8.24 兼容 JSON/Atlas/PNG（当前仅 region attachment）；Atlas 非旋转、无裁切偏移、RGBA8888、2px 边缘扩展，保持现有图集页名。分件 PNG 必须与 Atlas region 像素完全一致。新纹理尺寸变化时同步 Cocos sprite-frame meta 的宽高、顶点与 UV，保留已有 UUID；新资源由 Creator 生成真实元数据，禁止伪造 Spine 导入记录。
- 资源命名：小写 ASCII `snake_case`，稳定角色 ID；slot 名必须与 PNG 文件名一致。不得把预览 GIF、测试日志、候选大图或历史交付文档放入 `assets/`。制作源放 `tools/battle-assets/`，历史输入留 `reference/`，只维护本文和工程总说明。
- 其他战场资源：现有 `battle-art/actor/` 是静态安全回退（256×256，脚底约 y=232，头顶约 y=25）；`battle-art/ground/` 是元素地面表现；`battle-fx-dev1169/` 为 256×256 透明 FX（arrow/slash/blood_slash/arcane/flame/ward/spark）。新 FX 先交付透明纹理和效果语义，不能由美术脚本直接生成伤害。地图、图块及 UI 保持当前 Tiled/Creator 路径、坐标和 UUID；新增地图走现有 `tools/export_tiled_battle_v11.py` 与 `validate_generated_battle_v11.js`，不得把装饰图层当作通行规则。

## 3. 当前正式路径与动作数据

| 角色 | 原生 Spine | 分件回退 |
|---|---|---|
| lorn | `battle-spine-dev1163/lorn/lorn.json` | `battle-cutout-dev1168/lorn/rig.json` |
| elia / kai / veil | `battle-spine-dev1164/<id>/<id>.json` | `battle-cutout-dev1168/<id>/rig.json` |
| enemy / bandit_leader / archer / pursuer / driver | 无（Cocos Sprite 分件） | `battle-cutout-dev1169/<id>/rig.json` |

以上均相对 `assets/resources/ravenholdt/`。保留版本化路径是为了不破坏已有资源加载和 UUID；不要另建 DEVxxxx 资源目录。原生优先、同源分件回退、最后静态；敌方直接使用分件。当前四英雄原生导入尚未真实验收。

`motions.json` 顶层 `schemaVersion:1`、`actors` 数组。每个 actor 有 `id`、`cutout`、`native`（可为 null）、`bones`、`slots`、`animations`。骨骼父节点必须先于子节点，`x/y` 为相对父节点的 setup 位移（参考像素），不支持 setup rotation、shear、mesh、IK constraint 等原生高级特性；离线 IK 必须烘焙为 rotate 关键帧。slot 含 `name,bone,x,y,width,height`，局部中心偏移和参考尺寸，数组顺序即绘制顺序。现有几何变更必须同步原生 attachments 和 cutout slots 后再编译。

单个动作示例（仅展示结构，不可直接替换完整角色动作）：

```json
{"duration":0.24,"steps":15,"bones":{"torso":{"rotate":[{"time":0,"angle":0},{"time":0.0576,"angle":8},{"time":0.144,"angle":-9},{"time":0.24,"angle":0}]}}}
```

- `duration` 秒，`steps` 为均匀采样区间数（2–399）；每轨从0到duration、时间严格递增；rotate 为角度偏移，translate 为局部 x/y 偏移，scale 为正的统一缩放倍率；仅线性插值。默认 rotate/translate=0、scale=1。角度相邻关键帧避免跨180°，不要让运行时最短路径插值反向。
- 编译输出 `rig.json` 的 `version:1`、`hero`、`slots`、`animations`；每帧按 slot 顺序排列 `[x,y,angle,sx,sy]`（骨骼层级已展开），长度=5×slot数。不要手改采样帧。四英雄的 native `animations` 同源生成；Atlas、skins、bones 不由动作编译器改写。
- 角色 slot 上限32，动作时长 0–5秒（必须大于0），帧数 2–400（编译器至少3帧）；每个分件尺寸大于0且小于512参考像素。正式9类角色每类16个动作，共144个。

## 4. 动作语义与可读性标准

| 动作 | 源时长（秒） | 姿态与关键帧要求 |
|---|---:|---|
| idle | 1.20 | 呼吸、头部/武器微动；首尾相同，禁止大幅原地滑动 |
| move | 0.36 | 双腿交替、抬脚落地、肩臂反向；25帧闭环，普通移动每格一周期 |
| attack | 0.24 | 起手蓄力、明确出手、收招；剑斩/弓射/斧击/矛刺轮廓不同 |
| attack_heavy | 0.32 | 比普攻更大蓄力、身体重心和武器行程 |
| cast | 0.24 | 法杖或法术书、手势与抬头；与普攻区分 |
| hit / hit_heavy | 0.16 / 0.22 | 快速后仰、肩臂受力、恢复；重击幅度更大 |
| displaced | 0.20 | 受力姿态，实际位移由权威事件驱动 |
| guard | 0.32 | 举盾或护身、屈膝压低重心；不要当作普通攻击 |
| reaction | 0.32 | 反应姿态；职业反击按现有事件映射到对应 attack/cast |
| heal | 0.48 | 受治疗者舒展、抬头、恢复；不重复施法动作 |
| status | 0.32 | 明显身体反馈，不修改状态持续时间 |
| death | 0.55 | 失衡倒地，局部落地、中心收敛；终帧保持，不回 idle |
| spawn / withdraw | 0.45 / 0.45 | 入场/退场，局部位移及统一缩放；不修改世界位置 |
| interact | 0.32 | 前倾、伸手/接触、回位 |

时序约束：英雄 attack/attack_heavy 出手峰值约60%，cast 50%；现有故事敌人攻击匹配峰值58%，reaction 60%。`BattlePresentationDirector` 依据权威事件切分出手、箭矢、命中及收招；源时长不是权威技能时间，运行时按 cue 的归一化进度播放。若需要修改出手比例或 cue 时长，必须由表现逻辑维护方同步修改并回归，资源模型不得自行更改。普通移动每格0.36秒；2倍速0.18秒，强制位移0.20秒。

可读性：在150px实际参考尺寸检查，而不是只放大看骨骼。每个非移动动作至少一个清晰主姿态和可见肢体变化；不能只平移/缩放整图。DEV1173 采用每分件最大中心位移与旋转弧长合成的代理指标（非视觉质量评分）；新动作不得低于同角色旧版，死亡以贴地和不飞出格为优先例外。动作幅度不能靠把衣服甩离身体获得。优先关节自然、武器持握连续、轮廓清楚。Kai 步态两膝同向弯曲8–55°，25帧四关节纹理覆盖均须非零；其它角色不得照搬该角度范围而不看自身 setup pose。

## 5. 给其他模型的执行步骤

1. 从 DEV1173 或更新基线开始。先读本文、`motions.json` 对应 actor、正式 rig/Atlas 以及原画；确认任务是修改动作还是新资源。不要运行旧 `build-*dev116x.py` / `stage-*` / `strengthen-walk-dev1171.py` 覆盖正式资源。
2. 修改现有动作：只改 `motions.json` 对应 actor 的目标轨道，保留其余角色和动作。修改纹理：先做完整分件和接缝检查，更新对应原生 atlas/attachments、cutout PNG/slot尺寸和原 meta，保持 UUID；再同步 canonical geometry。新角色需交付模板ID、静态图、分件、骨骼、16动作、注册映射变更建议，由集成方接入；当前注册并非任意新角色自动发现。
3. Python 3 + NumPy（编译）；Pillow（预览/测试）；SciPy（仅 Kai 历史分件修复）。从工程根目录执行：

```bash
python tools/battle-assets/compile.py --actor kai
python tools/battle-assets/compile.py --check
python tools/battle-assets/review.py /tmp/kai.gif --actors kai --motions move attack cast hit guard heal death --gif
python -m unittest tests.test_battle_asset_pipeline tests.test_dev1171_gait tests.test_dev1168_assets tests.test_dev1169_assets -v
node node_modules/typescript/bin/tsc -p tests/tsconfig.view-run.json --pretty false
node tests/run-dev1168-animation.js
node tests/run-dev1169-enemy-animation.js
node tests/run-dev1170-combat-timing.js
node tests/run-dev1171-walk.js
```

4. 交付动作源、生成资源、变更清单、测试结果和实际资源渲染预览。报告哪些文件未改，哪些角色未验收。不要将“骨骼数/关键帧数/测试桩通过”当作实机画面完成。
5. Creator 3.8.8 实机验收：打开工程，等待真实 Spine 导入；控制台 `[Ravenholdt battle animation]` 应报告 `native` 或 `cutout`，不能静默停留 `static`。检查两关正常/2倍速/暂停/跳过、左右转向、连续移动、攻击/箭矢/命中、护卫、治疗、死亡、资源释放及设备性能。原生导入失败时保留诊断，不伪造 .meta。在线验证需使用真实生产或指定测试服务，不能用本地 HTTP 冒充。

## 6. 本轮特殊修复与后续限制

Kai 的 `repair_kai_parts.py` 是针对历史源分件的可复现一次性修复，不是通用自动拆图工具。它将误归披风的下肢残留像素重新分配给相邻腿部，补齐膝/踝小范围覆盖并重打 Atlas；修改后的源几何已在 `motions.json` 中。重复制作时先备份，勿在已有手工新纹理上运行。九类角色除 Kai move 外，其他8个 move 保持 DEV1172 完全一致；135个非 move 重制。所有资源仍使用 region/cutout，不提供可编辑 .spine 工程；敌方武器与手臂未独立拆分、长袍腿部被遮挡、复杂动作仍可能暴露接缝。没有 Creator 实机证据前，不承诺所有动作达到最终视觉品质。

## 7. 可直接交给其他模型的任务模板

你负责 Ravenholdt 的战场美术资源，不负责权威战斗规则。请先读取本规范、现有角色原画、对应 `motions.json` actor 及正式资源，严格保持 150px 参考高度、右朝向、脚底锚点和稳定 ID。按需求只修改指定角色的指定动作或分件；动作从同一份骨骼轨道生成原生 Spine 和 cutout，禁止手改生成帧、伪造原生导入 meta、覆盖其它角色或改变技能数值。制作时检查动作峰值、关节覆盖、武器持握、首尾及实际尺寸辨识度。运行本规范中的编译、预览和测试命令，提供可复现源数据、运行资源、差异清单和实际资源 GIF。未实际运行 Creator 的项目标为待实机验收。新增角色请提交明确模板ID和资源映射需求，不自行改权威规则。

## 8. DEV1174 新角色生产工作区（尚未运行接入）

`tools/battle-assets/characters/catalog.json` 是28类角色的生产台账，独立于正式9类角色的 `motions.json`。审核、静态资源、分件原型、正式模板绑定是四个不同状态；不得把概念图或离线 rig 计为正式战场角色。当前18类概念已认可，21号V2及第四批9类待审；烬誓使用炭黑、焦褐、熔铜、烈焰橙，火星/余烬后续独立FX。未审核角色禁止进入静态生产。

- `characters/<id>/portrait_source.png`：已经去背景的独立全身制作源；不得用组合原画裁切放大冒充独立高清母图。
- `prepare_static.py`：从1024×1536 RGBA制作源按明确脚底中点、头像裁切框生成四种规格及SHA-256清单；不自动去背景、不覆盖已存在的角色、不改变运行资源。
- `characters/eli/rig_draft/`：17分件、18骨骼、16动作的离线原型。使用现有编译器采样；遮挡区域采用相邻材质近似填补，不是人工精修。`build_eli_rig.py` 仅适用于当前伊莱母图，不得照搬到其他角色。
- `check.py`：检查台账、尺寸、RGBA、哈希、静态脚底、动作同源采样、逐帧关节重叠；当前禁止运行绑定，后续正式接入时应明确升级状态合同。关节覆盖只证明非完全分离，不证明自然或无穿模。
- `preview.py`：输出150px及1.65倍离线动作GIF。不得将其称为Creator实机录像。

```bash
# 仅示例：将坐标替换为实际已审核独立母图的测量值
python tools/battle-assets/characters/prepare_static.py /path/to/hector_rgba.png --actor hector --foot-x 512 --avatar-box 256 0 768 512
python tools/battle-assets/characters/build_eli_rig.py
python tools/battle-assets/characters/check.py
python tools/battle-assets/characters/preview.py /tmp/eli.gif --gif
python -m unittest tests.test_character_production -v
```

伊莱未获得权威角色模板ID，不新增技能、不绑定现有剧情角色、不改变原有9类正式战场资源。后续需人工修整遮挡纹理、审核动作、明确模板映射，再由集成方生成真实Creator元数据并运行验收。纯剧情NPC不强制拥有战斗职业。

### DEV1175 生产工作区更新

- 02号赫克托已取得独立透明母图，按脚底中点 x=425、头像裁切框 (235,0,747,512) 生成静态资源。原始独立母图保存在 `characters/hector/portrait_source.png`；清单记录 SHA-256。没有使用组合图裁切或将生成的汇总看板视为资源。
- `build_hector_rig.py` 只适用于该母图，明确19分件、20骨骼、研究杖右手挂点、左右衣摆及背包；16动作，双腿IK移动。长衣及握杖遮挡区域是近似补绘，仍需美术精修。攻击、施法等仅为动作语义，不代表已赋予权威职业或技能。
- `check.py` 依角色采用不同连接对：伊莱14对，赫克托17对；各296帧。新增隔离目录重复构建测试，检查赫克托22份生成文件字节一致。`preview.py` 扩宽长兵器预览画布并使用13个预览采样（正式数据采样数不变）。
- 当前2类静态资源、2类离线原型，18类概念已审核；正式注册仍为0。不得把离线原型加入现有剧情或战斗配置。

```bash
python tools/battle-assets/characters/build_hector_rig.py
python tools/battle-assets/characters/check.py
python tools/battle-assets/characters/preview.py /tmp/hector.gif --actor hector --gif
python -m unittest tests.test_character_production -v
```

### DEV1176 生产工作区更新

- 03号玛蕾娜独立透明母图已制作，脚底中点 x=530，头像裁切框 (280,0,792,512)。独立全身图未使用组合图裁切。服装磨损比概念设定略重，后续可精修。
- `build_marena_rig.py` 仅适用于当前母图：19分件、20骨骼、左侧持剑手挂点、左右及后衣摆独立控制。16类动作基于既有剑士语义调整，突出挥剑及指挥手势；未赋予权威职业或技能。遮挡区域仍为近似补绘，死亡姿态武器可能越过地面线，待视觉精修。
- `check.py` 将全画布 alpha 检测改为局部包围矩形，保留原画布坐标、插值、阈值及交集定义。原两名角色完整检测报告与DEV1175一致，新增裁切、旋转、缩放等5组与全画布参考实现逐像素比较测试。
- 当前3类静态资源、3类离线原型，48动作、888帧、14,208项关节覆盖检测。18类概念已审核，10类待审，正式注册0。

```bash
python tools/battle-assets/characters/build_marena_rig.py
python tools/battle-assets/characters/check.py
python tools/battle-assets/characters/preview.py /tmp/marena.gif --actor marena --gif
python -m unittest tests.test_character_production -v
```

### DEV1177 动作复用优先（继续有效）

- 优先选择已有最接近武器、服装和体态的角色模板；后续不为每个角色单独编写16套动作。复制现有16个动作的 duration、steps、骨骼轨道及全部关键帧，保持完全一致。仅调整 setup 骨骼局部 x/y、分件尺寸、挂点和绘制顺序；不需要的装备骨骼可保留但不挂可见分件。不得直接复制别的角色纹理充当新角色。
- 马洛候选 `runtime:lorn`（剑盾）；瑟琳候选 `draft:hector`（长衣/上身结构，档案道具按原画适配，不赋予研究杖或技能）。实际母图不符合时改选现有合适模板，不默认新增动作。纯剧情NPC按用途决定是否做分件或完整动作。
- `reuse_rig.py` 接收已通过静态入库的角色、明确的 donor、geometry JSON（`bones`、`slots`、`jointPairs` 三字段）、分件PNG目录。bones 保留模板名称、父子关系及顺序，只改局部位置；slots 使用正式合同格式，可按实际可见分件增减；jointPairs 记录要逐帧检查的可见接缝，每个可见 slot 都须被覆盖。未使用的装备骨骼允许保留空挂点。坐标仍是150px、Y向上、脚底原点。动作源只读，生成文件只写离线目录，先执行采样和关节重叠检查，不覆盖旧角色。输出 review 记录模板及动作 SHA-256；实际源像素覆盖未测量，须美术另行验收。
- 仅在现有模板确实不能满足姿态或兵器的情况下，另行提出局部适配建议，不在本轮偷偷修改模板动作。当前未批准任何新的关键帧。
- DEV1177 当时无马洛、瑟琳独立母图或对应概念图，维持 `missing`，没有将赫克托复制为瑟琳。隔离测试中的真实赫克托素材副本仅验证采样等价，不交付为新角色。DEV1177 的3类静态、3类原型、48动作及正式9类角色保持不变。

```bash
# 先使用真实独立母图完成 prepare_static.py，再准备人工测量的 geometry.json 与分件
python tools/battle-assets/characters/reuse_rig.py --actor marlow --donor runtime:lorn --geometry /path/to/marlow_geometry.json --parts /path/to/marlow_parts
python tools/battle-assets/characters/check.py
python -m unittest tests.test_character_production tests.test_character_reuse -v
```

### DEV1178 新角色换皮及临时美术边界

- 马洛 `marlow` 的已审核台账身份为剑盾守卫，瑟琳 `serin` 为档案员；原工程未提供具体外貌。本轮原创暗铁甲/古铜边/暗红垂布/剑盾，与紫灰长衣/米灰内袍/书册/档案包的造型细节不等于用户审核通过。保留台账既有身份审核状态，在 `concept_provenance.json` 单独标注新造型待审核。
- 马洛使用生成的独立1024×1536 RGBA全身母图，18个可见分件、19骨骼（保留无可见分件的cape骨骼），`runtime:lorn` 的全部16个动作、394帧。按实际画面测量局部挂点，剑盾分离。挥剑重复剑刃已做一次分件修正；盾侧遮挡纹理、死亡离地姿态仍待视觉修复。
- 瑟琳的生成结果为概念展示板，未得到合格独立高清母图。仅使用其中单人全身造型的174×368像素区域，遮罩去背景，保存原始裁切、原尺寸透明提取图及522×1104插值工作图；1024×1536母图画布为归一化临时图，不是原生高清细节。不得以其替代最终独立原画验收；展示板的示意动画和完成数字不纳入工程或验证。19分件、20骨骼，`draft:hector` 16个动作、296帧。`book`绑定既有`staff`骨骼，`satchel`绑定既有`pack`骨骼，不新增研究杖或技能。长袍下隐藏腿部以近似靴料补绘，无可见膝甲。
- `build_dev1178_skins.py` 是本轮两张指定美术的可复现分件脚本，不是通用自动拆图。分件与遮挡区域以局部掩膜和最近邻纹理近似补绘；`part_review.json` 记录可见源像素归属和补绘统计，覆盖不等于美术质量。按需使用Python、NumPy、Pillow、SciPy、OpenCV（仅瑟琳临时提取），正式动画编译器不增加依赖。复用动作SHA-256严格相等，脚底坐标、Y向上、150px合同保持。
- 现行工作区5类静态资源与5类离线原型（其中瑟琳为临时质量），80动作/1578帧，26,234项逐帧关节覆盖检查；新增32动作/690帧、12,026项关节覆盖检查，新增原始动作轨道0。原3类原型不改，正式9类角色144动作不改。两角色均未正式注册，`templateId=null`，未创建Creator导入记录。新角色优先批量换皮，动作轨道冻结；不要因个别姿态不完美新做16套动作。

```bash
# 仅在DEV1177新副本中，用从交付包另行复制出的制作输入重建；不得覆盖已生成目录。
python tools/battle-assets/characters/build_dev1178_skins.py --actor marlow /path/to/marlow/portrait_source.png
python tools/battle-assets/characters/build_dev1178_skins.py --actor serin /path/to/serin/concept_input_crop.png
python tools/battle-assets/characters/check.py
python -m unittest tests.test_character_production tests.test_character_reuse tests.test_dev1178_skin_reuse -v
python tools/battle-assets/characters/preview.py /tmp/marlow.gif --actor marlow --motions idle move attack guard hit death --gif
python tools/battle-assets/characters/preview.py /tmp/serin.gif --actor serin --motions idle move interact hit death --gif
```

### DEV1179 既有剑士模板复用

- 埃德蒙·格雷穆尔 `greymoor` 台账身份为贵族剑士；深灰蓝刺绣长衣、浅色领巾、单手佩剑为原创造型假设，不改变身份或权威技能。独立母图1024×1536 RGBA；19分件、20骨骼，精确复用 `draft:marena` 16个动作/296帧，5,328项关节覆盖检查通过。遮挡补绘采用近似纹理，剑刃边缘、衣摆和死亡贴地仍待实机视觉检查。
- 6类离线原型96动作/1874帧，31,562项关节覆盖检查。原有5类原型保持字节一致；瑟琳仍为低分辨率临时美术，塞弗林、阿德里克未制作；不将生成展示板内的示意素材、虚构测试或完成状态作为正式资源。
- 使用原DEV1178生产函数及复用工具，不新增动画原型、正式绑定、运行资源或Creator导入元数据。

```bash
# 仅在DEV1178副本中，目标仍为missing时执行；拒绝覆盖。
python tools/battle-assets/characters/build_dev1179_greymoor.py /path/to/greymoor/portrait_source.png
python tools/battle-assets/characters/check.py
python -m unittest tests.test_character_production tests.test_character_reuse tests.test_dev1178_skin_reuse tests.test_dev1179_greymoor -v
python tools/battle-assets/characters/preview.py /tmp/greymoor.png --actor greymoor
```

### DEV1180 长袍角色复用

- 阿德里克·莫恩 `morn` 台账身份主祭，灰白祭服、深色长袍、古铜仪式杖为原创设计假设。独立1024×1536 RGBA，19分件、20骨骼；精确复用 `draft:hector` 16动作/296帧，5328项关节覆盖通过。动作接口不赋予正式职业或技能。
- 对长袍角色允许 `occluded_legs=True`：可见袍料不得分配给遮挡腿部；隐藏腿部仅采用靴子纹理近似补绘，不伪造可见膝盖。原有角色缺省行为保持不变。保留原始输入PNG编码字节及SHA-256，不将重新编码视为原始字节一致。
- 7类离线原型112动作/2170帧，36890项关节覆盖；塞弗林和瑟琳高清母图仍待制作。长袍接缝、杖持握和死亡贴地仍待视觉验收。

```bash
# 仅在DEV1179副本中，目标仍为missing时执行；拒绝覆盖。
python tools/battle-assets/characters/build_dev1180_morn.py /path/to/morn/portrait_source.png
python tools/battle-assets/characters/check.py
python -m unittest tests.test_character_production tests.test_character_reuse tests.test_dev1178_skin_reuse tests.test_dev1179_greymoor tests.test_dev1180_morn -v
python tools/battle-assets/characters/preview.py /tmp/morn.png --actor morn
```

### DEV1181 已有离线角色美术升级（现行补充）

- 对已有精确复用的角色，保持原动作轨道、动作时长、骨骼层级以及分件名称和所挂骨骼；只替换独立原图、分件、局部几何。继续使用现有生产和采样工具，不新建动作库。
- `stage_skin_upgrade.py` 要求真正独立的1024×1536 RGBA PNG、实际分件 PNG、测量后的 `reuse_geometry.json` 和 `part_review.json`（可见像素分配计数、遮挡补绘说明），另提供脚底横坐标、正方形头像裁切框及来源说明。禁止用展示板、放大低清素材冒充独立高清图；程序只能检查尺寸、透明度、覆盖报告计数及一致性，不能证明原画的实际清晰度、语义或美术质量。
- 候选生成于隔离工作区，校验全部28类角色台账、全部已制作角色与原动作一致性后，输出到工程之外的新目录。原角色、台账、运行层和权威逻辑不改。候选记录旧文件哈希及应移除的历史输入；不要直接叠加候选目录而保留失效文件。后续由集成方确认美术来源与视觉、核对旧文件哈希、更新台账和相关测试后替换，禁止将离线候选当作正式运行资产。
- DEV1181 未取得合格的独立新母图；塞弗林仍缺资源，瑟琳原临时美术未动。累计7类离线原型112动作/2170帧，原报告36890项覆盖一致。

```bash
python tools/battle-assets/characters/stage_skin_upgrade.py --actor serin --source /path/to/new_source.png --geometry /path/to/reuse_geometry.json --parts /path/to/parts --part-review /path/to/part_review.json --foot-x 512 --avatar-box 352 0 672 320 --output /tmp/serin_candidate --description "Independent art; measured geometry"
# 上面脚底和头像框仅为调用示例，实际使用时从新母图测量。
python -m unittest tests.test_dev1181_skin_upgrade -v
```

### DEV1182 剧情NPC资源复用

塞弗林的长衣、档案包与短发为原创美术假设，身份仍为剧情NPC。复用 `draft:hector` 完整层级和16动作，不为不用武器的NPC制作假武器；`staff` 骨骼保留但不绑定可见分件。18分件、20骨骼、296帧及5032项接缝覆盖检查；遮挡近似填充、衣摆与死亡姿势仍待视觉验收。原始PNG字节及哈希保留。瑟琳高清图生成失败，旧临时原型保持不变。

```bash
# 只在目标仍缺资源的DEV1181副本执行
python tools/battle-assets/characters/build_dev1182_severin.py /path/to/severin/portrait_source.png
python tools/battle-assets/characters/check.py
python -m unittest tests.test_dev1182_severin -v
python tools/battle-assets/characters/preview.py /tmp/severin.png --actor severin
```


### DEV1183 拾荒镐角色复用

DEV1183：流浪灰烬拾荒者 `salvager_wanderer` 独立1024×1536 RGBA母图、19分件、20骨骼，精确复用赫克托16动作/296帧。原 staff 骨骼挂载独立拾荒镐，持握侧按美术适配。累计9类离线原型144动作/2762帧（含瑟琳临时图）；未正式注册。灰脊联盟两类及瑟琳高清美术待制作。长柄镐重击/护卫伸出较远，遮挡补绘、极端姿态及实机待验收。23项角色专项测试通过（含上一版超时夹具）；9类47,250项关节检查通过，正式9角色13输出编译通过。TypeScript检查超时，历史JS回归本轮未执行。三机制冻结，追击禁用。

在缺少目标角色的隔离工作区执行：

```bash
python tools/battle-assets/characters/build_dev1183_salvager.py /path/to/portrait_source.png
python tools/battle-assets/characters/check.py
python -m unittest tests.test_dev1183_salvager -v
```

不将离线持杖轨道映射为权威技能；不改变正式角色绑定。

### DEV1184 重锤盾牌角色复用

DEV1184：灰脊联盟重装护卫 `greycrest_guard` 独立1024×1536 RGBA母图、19分件（含独立披风）、19骨骼，精确复用洛恩16动作/394帧。原 sword 骨骼挂载重锤；盾牌保持独立挂点。累计10类离线原型160动作/3156帧（含瑟琳临时图），未正式注册。护卫逐帧7092项接缝检查、全10类54342项通过；原9类报告一致。角色专项24/25通过，隔离升级夹具本次超时；TypeScript及DEV1168—1171共1044项断言通过。遮挡补绘及披风块状接缝、死亡贴地仍需视觉验收。裂隙勘探员和瑟琳高清图待制作。三机制冻结，追击禁用。

在目标缺失的隔离工作区执行：
```bash
python tools/battle-assets/characters/build_dev1184_guard.py /path/to/portrait_source.png
python tools/battle-assets/characters/check.py
python -m unittest tests.test_dev1184_guard -v
```
不将复用的剑击轨道视为新增权威重锤技能。


### DEV1185 灰脊联盟裂隙勘探员

DEV1185：灰脊联盟裂隙勘探员 `greycrest_surveyor` 独立1024×1536 RGBA母图、19分件、20骨骼，精确复用赫克托16动作/296帧；staff 骨骼挂载长柄测量仪。累计11类离线原型176动作/3452帧（含瑟琳临时美术），未正式注册。新增5328项关节检查、全11类59670项通过；原10类报告一致。角色专项27/27通过，隔离升级夹具补测通过；TypeScript及DEV1168—1171共1044项断言通过。长柄装置重击横向伸展较大，衣摆、遮挡补绘和死亡姿态待视觉及实机验收。瑟琳高清母图仍待制作，本轮未尝试生成。阵法、绝学替换、形态切换冻结，追击禁用。

复现（目标目录必须缺失，在隔离副本中运行）：
```bash
python tools/battle-assets/characters/build_dev1185_surveyor.py /path/to/portrait_source.png
python tools/battle-assets/characters/check.py
python -m unittest tests.test_dev1185_surveyor -v
```
测量仪动作接口不代表新增权威技能。


### DEV1186 鸦巢堡普通守卫

DEV1186：鸦巢堡普通守卫 `ravenholdt_guard` 独立1024×1536 RGBA母图、19分件、19骨骼，精确复用洛恩16动作/394帧；spear 挂载 sword 骨骼，盾牌独立。累计12类离线原型192动作/3846帧（含瑟琳临时美术），未正式注册。新增7092项关节检查、全12类66762项通过；原11类报告一致。角色专项28/29通过，隔离升级夹具超时；TypeScript及DEV1168—1171共1044项断言通过。长矛攻击横向跨度大，死亡姿态浮空、盾后手臂补绘及接缝待视觉和实机验收。瑟琳高清母图本轮未尝试，格雷穆尔重装步兵待制作。阵法、绝学替换、形态切换冻结，追击禁用。

复现（目标目录必须缺失，在隔离副本中运行）：
```bash
python tools/battle-assets/characters/build_dev1186_guard.py /path/to/portrait_source.png
python tools/battle-assets/characters/check.py
python -m unittest tests.test_dev1186_guard -v
```
矛盾复用仅为离线表现，不增加权威技能。


### DEV1187 格雷穆尔重装步兵

DEV1187：格雷穆尔重装步兵 `greymoor_infantry` 独立1024×1536 RGBA母图、17分件、19骨骼，精确复用凯伊16动作/394帧；axe 挂载 weapon 骨骼。累计13类离线原型208动作/4240帧（含瑟琳临时美术），未正式注册。新增6304项关节检查、全13类73066项通过；原12类报告一致。新增角色专项2/2通过；其余专项未重跑（上一版隔离升级夹具超时仍待补测）。TypeScript及DEV1168—1171共1044项断言通过。披风补绘接缝、重击时副手姿态、死亡贴地与武器持握语义待视觉和实机验收。瑟琳高清母图本轮未尝试，阵法、绝学替换、形态切换冻结，追击禁用。

复现（目标目录必须缺失，在隔离副本中运行）：
```bash
python tools/battle-assets/characters/build_dev1187_infantry.py /path/to/portrait_source.png
python tools/battle-assets/characters/check.py
python -m unittest tests.test_dev1187_infantry -v
```
战斧复用仅为离线表现，不增加权威技能。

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


## DEV1203 亡骸生命研究医师临时候选

采用此前三联概念图右侧完整单人造型（裁切坐标 1034,0,1536,831），原始502×831像素，排除文字和底部统计。手工轮廓提取、等比1.78倍插值至1024×1536画布；保留原始裁切、原始尺寸透明图及来源哈希。不得标记独立高清母图或美术通过。19分件/20骨骼/16动作/296帧，精确复用赫克托；5328项关节覆盖通过。复现：`python tools/battle-assets/characters/build_dev1203_physician.py tools/battle-assets/candidates/DEV1203-ossuary-physician/ossuary_physician/concept_input_crop.png <新候选目录> <预览PNG>`；34个候选文件逐字节重建通过。专项：`python -m unittest tests.test_dev1203_physician_candidate tests.test_dev1203_remaining_contracts -v`。合并批次6类技术候选，其中1类临时美术；整体26/28原型，独立高清25/28。余下骸生者守卫复用凯伊 weapon，深渊异化者复用普通敌人 weapon_arm（固定晶体手臂，不启用形态切换），均待独立原画。关节重叠不代表视觉品质；长袍接缝、遮挡补绘、观察器杖首边缘、死亡贴地需统一验收。阵法、绝学替换、形态切换冻结；追击禁用。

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

## DEV1208：原始资源实际预置与正式注册门禁

28类角色601个 PNG/JSON 已实际写入 `assets/resources/`，包含瑟琳及亡骸医师高清候选；旧离线资源保留。当前未生成 `.meta`，也未批准任何新角色正式映射。新增导入工具只接受与基线登记清单完全一致的高清载荷，拒绝覆盖、越界和哈希异常，支持 Creator 未导入前按安装日志回退；导入后须使用 Creator/版本控制，不直接删除元数据。审核读取实际四个 V11 战斗包、原始资源及 `.meta`，检查 spriteFrame 子资源和UUID重复，审核/映射/朝向缺失时不生成绑定候选。审核报告并不等同原生导入证明。实际命令及边界见 `docs/DEV1208_IMPORT.md`。冻结机制及追击禁用状态不变。

## DEV1209 权威身份核查

见 [DEV1209 权威身份核对](DEV1209_AUTHORITY.md)。原始资源与动作不变；旧审核工具新增身份名称检查，未有原生证据及权威签核时不放行绑定。
