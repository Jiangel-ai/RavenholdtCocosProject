# 开发规则与接口参考（合并版）

> DEV1172 整理：本册合并 DEV114-2 的策划、架构、战斗、技能、工坊、客户端、服务端、构建与术语手册。原正文为 DEV133 / DEV1143 时点的历史技术参考，不是 DEV1172 新验收。现行目录、动画及会话接入以 [工程结构说明](PROJECT_STRUCTURE.md) 为准；设计批准和生产上线仍分开。原文与旧索引在独立历史归档中。

## 使用说明
旧路径已按迁移清单更新；未留在主工程的历史来源标为归档原路径。历史命令、数字和限制不自动代表现行结果。旧版文档审计脚本已随历史资料移出，不应在新目录运行。

---

## 1. 游戏策划规则
### 1. 现行设计范围与口径

J01–J07 已按用户批准；细节见批准与变更表（本册对应章节或历史归档）。实际批准包仍为 `development_only`，生产门禁关闭。旧规则 profile 可保留不同公式，不将新版公式回灌到历史包。

### 2. 属性、攻击类型与元素

普通伤害使用有效 ATK。`matk` 是 Ravenholdt 兼容属性，不另设一套法术攻击成长。物理使用 DEF，魔法使用 MDEF。元素与攻击类型独立；元素克制闭环：圣光(holy) → 血(blood) → 深渊(abyss) → 火(fire) → 骨(bone) → 圣光；箭头为克制。优势1.30、劣势0.70、其他及任一无元素1.00。普通 RH35 伤害禁止暴击，抗性乘区停用；旧profile例外。百分比字段用基点（10000=100%）。

普通 RH35 伤害（不含后续防护）：

```text
max(1, floor(max(0, ATK × 元素倍率 − 对应防御) × 技能倍率 × 出伤倍率 × 入伤倍率))
```

一次最终向下取整，最少1点是进入防护前的伤害，不代表必损失1HP。实际HP扣减另算。例：ATK100、DEF50、无克制、连珠射击每段0.6 → 每段30，共三段90（若无护盾、死亡中断等）。固定伤害是显式兼容路径；穿透、任意固定+缩放的统一设计仍未冻结，不新增公式。

### 3. 行动、技能装备及力气

以现有交替行动/整轮调度为准，不新增AP、速度条、命中随机、暴击或独立部位HP。冷却提交时写入 `readyRound = 当前整轮 + CD + 1`，如第1轮释放CD1，第3轮可再用。整轮不等于一次人物行动。

职业技能同职业自动拥有；角色固有技能只归对应英雄。拥有不等于装备；普攻不占槽，被动占槽且不可主动施放。早期2槽，后续获授权才有3槽；不推导第三槽解锁等级。技能仅等级1。账号实际成长、装备强化、武器加成由原成长与装备表及解析器计算，不能由客户端提交最终攻击属性。锈武只降低武器来源的攻击加成（最低0），不扣裸攻击。

凯伊装备暮鸦穿心才启用3点力气槽。实际HP损失才产生力气：造成者的主动/反应/被动伤害每个有效单体段+1，多目标同次施法造成方最多+1；承受者每个有效HP损失包+1。DOT没有施加者归因，不给造成者力气；满盾无HP损失不加。暮鸦穿心消耗3点，不返还本次造成伤害的力气。资源上限3。详细引擎门禁见引擎（本册对应章节或历史归档）。

### 4. 对战、命中及状态

DUEL 为单体对战，可触发符合资格的护卫、先攻、普通反击与协力；NON_DUEL 不触发普通反击/对战护卫。护卫菱形范围按曼哈顿距离，护卫者在本次主攻击锁定。先攻与普通反击共享每整轮1次额度；合法对战即使被盾完全抵挡、特殊免疫或全段闪避，仍可在满足反击资格时反击；死亡、射程、控制、预算等会阻止。追击不再作为攻击阶段；多段连击仍支持。

普通攻击类防护处理顺序为确定性闪避 → 特殊伤害免疫 → 次数盾 → 数值盾 → HP；次数盾按伤害类别资格消耗。闪避不命中，特殊免疫不附加 J03 的减速；次数盾、数值盾仍可命中；HP_LOST 仅实际HP损失。DOT/地形不消耗普通攻击闪避。保护刷新 G05 尚未定，使用显式独立实例，不假定任意合并刷新。驱散按可驱散资格与严格 FIFO（最早进入队列优先）。状态计时为持有者行动结束、激活结束、整轮结束三类，永久状态不扣时；同次新施加状态按 next_eligible 规则。状态先结算，行动结束地形随后。具体算子和限额见引擎（本册对应章节或历史归档）。

### 5. 剧情、训练与奖励

42主线节按目录顺序，首节0-1无前置；0-1完成才解锁0-2，0-2完成才解锁1-1。仅0-1、0-2有实际战斗。解锁不等于存在战场；支线保持原条件。固定剧情阵容不允许随意替换为账号人物。

|模式|奖励边界|
|---|---|
|DEV112 候选|不发放正式奖励、不推进正式剧情|
|DEV113 本地批准剧情|每场结算20账户EXP；首次胜利额外80；当前等级×100为升级阈值；不发英雄EXP、物品、要塞资源|
|DEV113P 本地训练|2–4账号储备英雄；胜利仅参战英雄各120经验，失败/平局0，替补/放弃不领奖；经验阈值100+(当前等级−1)×50、等级上限65，源为既有开发表；无主线推进及账户EXP|

以上为独立测试库的已实现/验收规则，不是生产经济承诺。生产奖励、装备账本和账号迁移需外部验收。

### 权威来源与延伸阅读

- [RH35_DEV113_DOCS/review.dev113.approved.json](../reference/RH35_DEV113_DOCS/review.dev113.approved.json)
- RH35_DEV113_DOCS/ruleset.v3.5.json（历史原路径：`RH35_DEV113_DOCS/ruleset.v3.5.json`）
- [assets/resources/v11packs/story-dev113-approved.json](../assets/resources/v11packs/story-dev113-approved.json)
- [assets/scripts/Battle/Engine/V11/CombatMath.ts](../assets/scripts/Battle/Engine/V11/CombatMath.ts)
- [assets/scripts/Battle/Engine/V11/AuthoritativeBattle.ts](../assets/scripts/Battle/Engine/V11/AuthoritativeBattle.ts)
- [assets/scripts/Battle/Engine/V11/HeroGrowthResolver.ts](../assets/scripts/Battle/Engine/V11/HeroGrowthResolver.ts)
- [assets/scripts/Battle/Engine/V11/HeroBattleAssemblerRH.ts](../assets/scripts/Battle/Engine/V11/HeroBattleAssemblerRH.ts)
- RH35_DEV113P_DOCS/README.md（历史原路径：`RH35_DEV113P_DOCS/README.md`）
- [assets/resources/story/story_catalog.json](../assets/resources/story/story_catalog.json)
- docs/registry/story_index.csv（历史原路径：`docs/registry/story_index.csv`）

---

## 2. 工程架构
### 1. 分层与依赖方向

客户端表现与输入 → 应用流程 → 权威领域 → 数据合同；服务器以HTTP认证和数据库事务组织权威重放；Story Studio 通过编译器和内容校验器构建内容，不能直接改变账号或引擎规则。以下是实际目录，不是要求立即移动文件的理想架构。

|目录|职责|
|---|---|
|assets/scripts/Entry|GameLauncher Cocos 生命周期、场景及模式；LauncherRoutePolicy 纯路由和键|
|assets/scripts/Battle/Engine/V11|战斗权威状态、目标、行动、反应、快照、内容校验|
|assets/scripts/Battle/Online|OnlineBattleClient、DEV113剧情与训练桥|
|assets/scripts/BattleView|战斗UI、输入、地图、预演、表现|
|assets/scripts/HeroState 与 Inventory|英雄账号、装备计算、养成和界面|
|assets/scripts/Fortress|要塞合同、模拟、状态、UI及在线网关|
|assets/scripts/Story 与 Presentation|剧情目录、对白、ACG及表现|
|assets/resources|内容包、表、地图、剧情、素材；保持 UUID 和.meta|
|server/src/online、battle、db、fortress|HTTP/身份、重放、数据库、要塞权威|
|tools/story-studio|原剧情/ACG、技能状态、编译及本地发布|
|tools/engineering、architecture-audit、documentation|工程门禁、兼容、结构和文档治理|
|tests|核心TS、视图桩、HTTP/SQLite、浏览器、历史回归|

### 2. DEV132 已落地的分层

`BattleAuthorityContracts.ts` 提供 `CombatEffectPortV11` 等共享类型，使效果、地形及终端处理不直接依赖具体权威类。StoryBattleContracts、HeroAccountContractsRH、StoryPresentationContracts、FortressContentContracts 分离类型并保留原导出名；LauncherRoutePolicy 提取场景名、开发模式及存档键。Python `battlefield_spatial.py` 独立空间检查，原 battlefield CLI 通过编译回调组织流程，compile_scenario 单向依赖空间模块。构建注入用 TypeScript AST 定位 `damage` 方法并校验签名；不接受任意源代码。四组静态依赖环从4降至0，但动态依赖不是全覆盖。`AuthoritativeBattle`、`ContentValidator`、`GameLauncher`、英雄/要塞大型流程保留未证明可安全拆分的运行逻辑。

### 3. 内容、运行时与历史票据

- 内容版本（contentVersion）、运行时profile（ravenholdtProfile.id）、规则协议ID及编译产物SHA256分别记录。不得用规则协议名代替真实引擎指纹。
- 旧V11 38个核心JS及2个装备JS保持与DEV132基线字节一致；DEV123独立运行时原33个模块，DEV132增2个纯类型模块，共35个。源码覆盖层只在隔离构建生效，不改旧生产/验收入口。
- 59个历史JS归档及3个重放入口可由可信运维按原引擎和内容指纹离线选择。POSIX/Windows六个别名；实际验证在Linux。未知指纹、不符文件或内容拒绝。尚无正式HTTP自动归档调度。
- 工坊联合发布内容与运行时按版本SHA256保存。当前指针与历史包分开，恢复不改旧票据、原批准包及账号。未对完整美术资源做版本快照。

### 4. 变更保护

Cocos 组件/资源必须保留 `.meta` 及UUID。移动/删除前检查场景、Prefab、动态加载、生成合同、历史票据和原审计清单；不能仅靠静态零引用删除。编译器字节基线异常时先检查工具版本及源变化，不覆盖旧基线。DEV133移出缓存但保留全部824个assets文件。日常重构使用分级门禁（本册对应章节或历史归档）。

### 权威来源与延伸阅读

- RH35_DEV131_DOCS/module_responsibility.csv（历史原路径：`RH35_DEV131_DOCS/module_responsibility.csv`）
- RH35_DEV132_DOCS/refactor_matrix.csv（历史原路径：`RH35_DEV132_DOCS/refactor_matrix.csv`）
- RH35_DEV132_DOCS/README.md（历史原路径：`RH35_DEV132_DOCS/README.md`）
- [assets/scripts/Battle/Engine/BattleAuthorityContracts.ts](../assets/scripts/Battle/Engine/BattleAuthorityContracts.ts)
- [assets/scripts/Entry/LauncherRoutePolicy.ts](../assets/scripts/Entry/LauncherRoutePolicy.ts)
- [tools/story-studio/battlefield_spatial.py](../tools/story-studio/battlefield_spatial.py)
- [tools/story-studio/runtime-overlay.dev123.js](../tools/story-studio/runtime-overlay.dev123.js)
- [server/src/online/runtime_fingerprint.py](../server/src/online/runtime_fingerprint.py)
- [server/runtime-archives/dev131-v11.json](../server/runtime-archives/dev131-v11.json)
- [tools/runtime-archive.py](../tools/runtime-archive.py)
- [RH35_DEV133_DOCS/runtime-baseline.json](../reference/RH35_DEV133_DOCS/runtime-baseline.json)

---

## 3. 战斗引擎
### 1. 执行入口和数据流

`parseBattleContentPackV11`（ContentValidator）是运行包的最终语义门；DTO 声明存在不代表每个profile都支持。部署 `DeploymentSession` 检查位置、人物与装备；`TacticalPlaytestController` 组织玩家/AI行动和剧情确认；`AuthoritativeBattleV11` 维护权威状态、事务、派生事件及快照，`ActionScheduler`/`MovementScheduler` 管理行动和移动；`CombatMath`/`StatResolver` 负责数值；`ReactionScheduler`/反应索引、效果执行器和时钟调度执行规则。视图只读取变化、事件和预演；不另算最终伤害。

一次根事务记录 `BattleTransactionV11`、`BattleEventV11` 和 `BattleChangeV11`；预算为每根事件深度16、事件数256、反应数64（批准包），超过或异常按权威事务回滚。业务无效果与异常不同：合法提交后空查询、位移截断、无可驱散对象通常保留已消耗的技能成本/CD，不能假装退款。

### 2. 对战顺序

```text
BEFORE 自身准备 → 护卫锁定 → 协力 before → 先攻 → 协力 during
→ PRIMARY 主攻击各段 → 普通反击 → 协力 after → AFTER
```

`PHASED_V1` 仅 BEFORE、PRIMARY、AFTER；旧合同中的 FOLLOWUP 是历史兼容枚举，新RH35 profile拒绝。多段每段完成防护、实际HP损失和派生事件后再下一段，死亡中断；协力 before/during 支援当前攻击者，during在首段前一次，after攻击实际防守者且双方仍存活，不新建递归对战。护卫近圈优先、同圈正北顺时针再稳定ID，整个主攻击使用锁定护卫者。反应政策 `ALLOW/DENY/IGNORE_DENY/CANCEL_IGNORE` 不凭空授予反应，不绕过硬资格；实际施放与反应授权须按对应profile校验。数值公式和防护顺序见策划规则（本册对应章节或历史归档）。

### 3. 目标与移动（开发能力，不是额外批准技能）

`TargetQueryRH35`：anchor=CASTER/SELECTED_UNIT/SELECTED_TILE，阵营相对于施术者（ally不含自身、friendly含自身），曼哈顿闭区间 range/null全场，HP比例用基点交叉乘法；effects/tags/categories 过滤为AND，排序键 distance/hp/hpRatio/maxHp/atk/def/mdef，稳定ID打破平局；limit 1..256 或null。每步骤固定中心和名单，逐目标在执行前（及伤害前置反应后）复核，不补位、不重排，下一步骤再查询。支持即时 NON_DUEL 的伤害、治疗、施加、驱散、期限盾和 PUSH/PULL 等允许组合；不是任意反应、持续施法或对战目标语言。

`movement.displace`：PUSH/PULL按固定正交轴，`axis_only`斜向不动，`dominant_axis_x_tie`主轴同差取X；距离1..32，遇边界、阻挡或占位截断，无碰撞伤害。SWAP 双方先原子换位再按顺序处理地形；TELEPORT 仅自身至选中合法格。`terrainEntry: trigger|ignore` 显式指定；强制移动受 move.forced 权限，不耗普通移动/额外移动，不增加自愿移动DOT计数，不触发普通移动剧情事件。对战只允许显式 PHASED AFTER/selected/ALWAYS 非传送位移；非对战按合同。参见原DEV82实施记录。

### 4. 状态实例、DOT、操作与次数

状态定义（EffectDefinitionV11）与运行时实例（EffectInstanceV11）分开；共享状态ID不会共享不同单位的实例剩余时间。`EffectDurationScheduler` 处理三种时钟、next_eligible；FIFO按创建次序驱散。数值盾有独立 ShieldInstance，不能把数值盾当成次数盾。

DOT `dotSnapshot` 保存施加时数值而非施加者身份。KEEP_FIRST/REPLACE_LATEST/PER_LAYER；动态层分子 `atkSnapshot × max(0, coefficientBp − movePenaltyBp × 自愿移动格数) + 当前持有者maxHP × holderMaxHpBp`，aggregate汇总后除10000取整，per_layer逐层独立取整；零值跳过。独立层时钟仅 PER_LAYER/add_stacks/refresh none，层与快照同寿命，达到上限按 keep_existing/replace_oldest，不能自动全层刷新。

`effect.manage` 仅有限、global、可驱散且显式 statusManipulation opt-in 的简单状态：REVERSE 显式反向ID，STEAL目标增益到自身，TRANSFER自身到目标；REDUCE_STACKS、EXTEND_DURATION、REDUCE_DURATION；同类冲突/免疫/不兼容跳过不删除源，不补选；不操作特殊保护、控制、反应授予、元素覆盖等受限状态。状态到零移除，独立层期限同步。INSTANCE额度状态不可转移/反转/偷取。

`action.manage`：冷却增加/减少/重置只操作指定已装备且 cooldownMutable 主动技能（原普攻例外）；不重置次数、充能、资源。REACTIVATE 仅同队已激活存活目标，每接收者每整轮最多1次，到轮末失效；EXTRA_MOVE 每激活最多2次，遵循移动权限、范围及FIFO，不赠送攻击。额度 `q:` group 按单位+ACTION/ROUND/BATTLE，业务成功才消耗。

`triggerQuota` 默认ADMISSION预占以防递归：ROOT_ACTION 是一次 execute 根事务而非持续施法/整次激活；ROUND/BATTLE可与同组行动额度共享；INSTANCE仅状态实例，刷新不清计数，移除清理。SUCCESS只支持同步单治疗实际HP增加、已装备命中附状态成功及治疗驱散至少一项；无效果退款，复杂多效果/反应不支持。额度不能绕过原硬限额。状态时钟不因额度不足停住。

### 5. 预演、存档与扩展流程

`TacticalPlaytestController` 使用克隆权威状态执行命令，包含第三方护卫/反击等受影响单位；不预测尚未发生的AI行动。`SnapshotCodec` 及权威恢复校验内容版本/场景、状态实例、计数、资源、冷却等；在线还校验票据的引擎和内容SHA256，并以合法命令重放为准，不接受玩家本地快照覆盖。旧profile、原存档和归档按各自版本运行。

新增算子前应同时考虑 Contracts、ContentValidator、权威执行、快照、预演、UI、回放及编译白名单。保留冻结机制，任意脚本、通用新反应、地形编辑和蓄力/持续施法不属于当前工坊开放子集；详见技能协议（本册对应章节或历史归档）。

### 权威来源与延伸阅读

- [assets/scripts/Battle/Engine/V11/Contracts.ts](../assets/scripts/Battle/Engine/V11/Contracts.ts)
- [assets/scripts/Battle/Engine/V11/ContentValidator.ts](../assets/scripts/Battle/Engine/V11/ContentValidator.ts)
- [assets/scripts/Battle/Engine/V11/AuthoritativeBattle.ts](../assets/scripts/Battle/Engine/V11/AuthoritativeBattle.ts)
- [assets/scripts/Battle/Engine/V11/ActionScheduler.ts](../assets/scripts/Battle/Engine/V11/ActionScheduler.ts)
- [assets/scripts/Battle/Engine/V11/MovementScheduler.ts](../assets/scripts/Battle/Engine/V11/MovementScheduler.ts)
- [assets/scripts/Battle/Engine/V11/ReactionScheduler.ts](../assets/scripts/Battle/Engine/V11/ReactionScheduler.ts)
- [assets/scripts/Battle/Engine/V11/TargetQueryRH35.ts](../assets/scripts/Battle/Engine/V11/TargetQueryRH35.ts)
- [assets/scripts/Battle/Engine/V11/DisplacementRH35.ts](../assets/scripts/Battle/Engine/V11/DisplacementRH35.ts)
- [assets/scripts/Battle/Engine/V11/SnapshotCodec.ts](../assets/scripts/Battle/Engine/V11/SnapshotCodec.ts)
- [assets/scripts/Battle/Engine/V11/effects/EffectDurationScheduler.ts](../assets/scripts/Battle/Engine/V11/effects/EffectDurationScheduler.ts)
- RH35_DEV3_DOCS/README.md（历史原路径：`RH35_DEV3_DOCS/README.md`）
- RH35_DEV4_DOCS/README.md（历史原路径：`RH35_DEV4_DOCS/README.md`）
- RH35_DEV56_DOCS/README.md（历史原路径：`RH35_DEV56_DOCS/README.md`）
- RH35_DEV567_DOCS/README.md（历史原路径：`RH35_DEV567_DOCS/README.md`）
- RH35_DEV81_DOCS/README.md（历史原路径：`RH35_DEV81_DOCS/README.md`）
- RH35_DEV82_DOCS/README.md（历史原路径：`RH35_DEV82_DOCS/README.md`）
- [RH35_DEV83P_DOCS/README.md](../reference/RH35_DEV83P_DOCS/README.md)

---

## 4. 技能与状态协议
### 1. 合同及版本

正式批准的策划定义来源是 `story-dev113-approved.json`，内容版本 `rh-v35-dev113-story-approved-1`，运行profile `ravenholdt-v35-dev9`，仍为 `development_only`。原始16的名称/归属取自批准审核记录；以下表格由实际内容读取，完整无损定义见[approved-definitions.json](../reference/approved-definitions.json)（是文档摘录，**不是可直接载入的 BattleContentPack**）。实际执行以原包为准。

|层|字段与约束|
|---|---|
|SkillDefinitionV11|kind=skill, id稳定, tags, requiredCapabilities, targeting(mode/team/minRange/maxRange/lock), area, timeline, interrupt, initialCosts/upkeepCosts, cooldownRounds/cooldownStart, steps；可选 combatRelation/attackPlan/passive 等按profile|
|SkillStepV11|id、kind、timing、target；条件、phase、hitGate、targetQuery按允许组合；damage用scaling/defense/flags，基点整数；heal用flat/stat/coefficientBp；effect.apply只能引用已有effectId|
|EffectDefinitionV11|kind=unit_effect、id、category、tags、dispel、cleansePriority、stacking、duration、modifiers、triggers、grantReactionIds；高级字段如DOT、保护、控制、反应策略需权威校验|
|UnitDefinitionV11|基础属性、元素、职业、skillIds、basicAttackSkillId、equippedSkillIds、skillSlotCapacity、reactionIds、strength等；职业授予不自动装备|
|BattleContentPackV11|schemaVersion、ruleset、projectId、contentVersion、rules、units/skills/effects/reactions/sourceEffects/equipment/scenarios/terrains及profile、professionSkillGrants|

### 2. 原创16技能实际参数

CD单位整轮，射程为曼哈顿距离；`null`表示无元素/无范围对象，不是未确认参数。被动CD0和self 0–0是合同占位，不是可主动施法。具体效果顺序、条件、flag请查无损定义。

| 技能 | 稳定ID | 归属 | 类型 | CD | 射程/阵营 | 对战 | 步骤/被动 | 范围 | 资源消耗 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 护卫 | rh.lorn.guard | PROFESSION/warrior | active | 2 | 0–0 self | — | 施加 rh.effect.lorn.guard  | null | [] |
| 猛击 | rh.lorn.bash | PROFESSION/warrior | active | 1 | 1–1 enemy | DUEL | 1.3× physical/CASTER_EFFECTIVE | null | [] |
| 断路重斩 | rh.lorn.road_sunder | HERO/lorn | active | 1 | 1–1 enemy | DUEL | 1.5× physical/blood; 施加 rh.effect.move_reduced LANDED | null | [] |
| 守路誓言 | rh.lorn.guard_oath | HERO/lorn | passive | 0 | 0–0 self | — | {"upgradeReaction":{"fromReactionId":"rh.react.lorn.guard2","toReactionId":"rh.react.lorn.guard3","requiresEquippedSkillId":"rh.lorn.guard"}} | null | [] |
| 射击 | rh.kai.shot | PROFESSION/ranger | active | 1 | 1–3 enemy | DUEL | 1.3× physical/CASTER_EFFECTIVE | null | [] |
| 连珠射击 | rh.kai.barrage | PROFESSION/ranger | active | 3 | 1–3 enemy | DUEL | 0.6× physical/CASTER_EFFECTIVE; 0.6× physical/CASTER_EFFECTIVE; 0.6× physical/CASTER_EFFECTIVE | null | [] |
| 截路箭 | rh.kai.block_arrow | HERO/kai | active | 1 | 1–3 enemy | DUEL | 1.5× physical/fire; 施加 rh.effect.move_reduced LANDED | null | [] |
| 暮鸦穿心 | rh.kai.raven_pierce | HERO/kai | active | 3 | 1–3 enemy | DUEL | 1.8× physical/fire | null | [{"resourceId": "strength", "amount": 3}] |
| 能量冲击 | rh.veil.energy_blast | PROFESSION/mage | active | 1 | 1–3 enemy | DUEL | 1.3× magic/CASTER_EFFECTIVE | null | [] |
| 锈武 | rh.veil.rust_weapon | PROFESSION/mage | passive | 0 | 0–0 self | — | {"onHitApplyEffectId":"rh.effect.veil.rusted"} | null | [] |
| 余烬扇流 | rh.veil.ember_fan | HERO/veil | active | 2 | 1–3 enemy | NON_DUEL | 0.7× magic/fire | {"shape": "diamond", "radius": 1} | [] |
| 灰烬熔解 | rh.veil.ash_melt | HERO/veil | active | 3 | 1–3 enemy | DUEL | 1.7× magic/fire | null | [] |
| 治疗 | rh.elia.heal | PROFESSION/priest | active | 0 | 0–3 friendly | — | 治疗1×atk | null | [] |
| 驱散 | rh.elia.dispel | PROFESSION/priest | passive | 0 | 0–0 self | — | {"onHealCleanse":{"maxCount":2,"tagsAny":[]}} | null | [] |
| 行旅祝祷 | rh.elia.travel_prayer | HERO/elia | active | 2 | 0–3 friendly | — | 治疗0.4×atk; 施加 rh.effect.elia.prayer_atk  | {"shape": "diamond", "radius": 1} | [] |
| 圣烛照影 | rh.elia.candle_reflection | HERO/elia | active | 1 | 1–3 enemy | DUEL | 1.3× magic/holy | null | [] |

护卫授予2次/轮的菱形2格护卫反应；守路誓言需同时装备护卫才升级到3次。治疗可含自身，驱散在治疗目标上逐人按资格移除最多2个减益，满HP治疗也适用；具体定义以批准包为准。原16仅等级1，不生成2级以上。职业攻击的 `CASTER_EFFECTIVE` 继承**元素**，与攻击物理/魔法继承不是同一字段。

### 3. 独立4状态及基础攻击

| ID | 显示名 | 类别 | 时钟 | 期限 | 可驱散 | 叠层 |
| --- | --- | --- | --- | --- | --- | --- |
| rh.effect.lorn.guard | 护卫状态 | buff | round_end | 2 | False | {"mode": "unique_refresh", "scope": "global", "maxStacks": 1, "refresh": "reset"} |
| rh.effect.move_reduced | 移动力降低 | debuff | holder_action_end | 1 | True | {"mode": "unique_refresh", "scope": "global", "maxStacks": 1, "refresh": "reset"} |
| rh.effect.veil.rusted | 锈武 | debuff | round_end | 2 | True | {"mode": "unique_refresh", "scope": "global", "maxStacks": 1, "refresh": "reset"} |
| rh.effect.elia.prayer_atk | 攻击提升 | buff | round_end | 2 | True | {"mode": "unique_refresh", "scope": "global", "maxStacks": 1, "refresh": "reset"} |

护卫授予 `rh.react.lorn.guard2`，减速修正 `stat.moveRange` −1，锈武 `weaponAttackPenalty` 5，祝祷 `stat.atk` +5；均采用 global unique_refresh，startPolicy next_eligible。5条技能引用（含锈武被动）见引用表（历史原路径：`docs/registry/skill_status_references.csv`）。

| 基础攻击ID | 攻击类型 | 元素 | 射程 | 倍率 |
| --- | --- | --- | --- | --- |
| rh.basic.lorn | physical | blood | 1–1 | 1.0 |
| rh.basic.kai | physical | fire | 2–3 | 1.0 |
| rh.basic.veil | magic | fire | 1–2 | 1.0 |
| rh.basic.elia | magic | holy | 1–2 | 1.0 |
| story.bandit.slash | physical | null | 1–1 | 1.0 |
| story.s33.arrow | physical | null | 1–3 | 1.0 |

J07 取消剧情NPC基础攻击旧固定+1和半防御，保留原人物属性、射程和倍率；平衡不是已经验收的结论。

### 4. 新技能编辑与攻击类型

新建/复制默认 `attackKindMode: CASTER_ATTACK_KIND`；旧批准定义标记 EXISTING_EXPLICIT，可显式 physical/magic 覆盖。权威来源为实际施术者基础攻击定义，不按职业猜测；未解析/混合不静默使用物理。新包侧车 `studioAttackKindModes` 参与内容指纹，DEV123独立运行时在提交伤害时解析，固定伤害、DOT、地形和非主动反应保持原规则。原16不自动改写。现有游戏默认入口尚不加载联合发布版。

### 5. 已开放子集

| 能力 | 位置 | 支持配置 | 限制 |
| --- | --- | --- | --- |
| damage | 主动步骤；已有状态触发路径 | 普通伤害物理/魔法继承、固定伤害、元素独立 | DUEL/PHASED/NON_DUEL及query门禁；DOT独立 |
| heal | 主动步骤；状态触发 | 攻击比例/固定值 | 合法目标、计数及事件上下文 |
| effect.apply | 主动步骤；状态触发；命中被动 | 已有状态ID、时钟覆盖 | 禁止内嵌状态；保护覆盖按引擎 |
| effect.cleanse | 主动步骤；状态触发；治疗被动 | 类别、标签、最多数量 | FIFO、可驱散状态 |
| shield.add | 主动步骤；状态触发 | 数值、期限 | query不支持current_step |
| movement.displace | 主动步骤 | PUSH/PULL/SWAP/TELEPORT | 原DEV82范围、方向、免疫、地形规则；无新位移机制 |
| action.manage | 主动步骤 | CD增减/重置、再行动、额外移动 | 原DEV567显式配额及CD mutable资格 |
| effect.manage | 主动步骤 | 状态反转/偷取/转移/减层/期限增减 | 原DEV56有限全局可驱散opt-in；reverseMap已有状态ID |
| target.query | 主动步骤目标 | 中心、阵营、距离、HP比例、状态/标签、排序、上限 | 原DEV81固定候选与复核 |
| conditions | 步骤/状态触发条件 | unit.element / target.has_effect_tag / damage.hp_lost | 原上下文；普通无query伤害不允许任意条件 |
| status.trigger | 独立状态定义 | 6种事件、已有五种触发步骤 | 适用目标self/selected；原事件/预算规则 |
| status.protection | 独立状态定义 | 闪避、次数盾、特殊免疫 | 原计数防护独立实例约束 |
| status.dotSnapshot | 独立状态定义 | 快照、层数、动态系数 | 原DOT专用固定零模板及触发约束 |
| status.reaction | 独立状态定义 | 已有反应授予、反应政策 | 不新增反应定义、不绕过资格 |
| passive | 已装备被动 | 命中状态/治疗驱散/已有升级；配额 | 仅原已实现被动类型；不是任意事件语言 |
| attackKindMode | 技能草稿与预演适配器 | CASTER_ATTACK_KIND/physical/magic/EXISTING_EXPLICIT | 基础攻击类型明确唯一；不改变固定伤害/DOT/元素；非正式发布 |
| 冻结/未开放 | 不可编译或暂不编辑 | 阵法、绝学替换、形态切换、追击、任意脚本、通用新反应、地形、蓄力/持续施法 | 保持原门禁 |

注册表是人工对照合同和测试的受控子集，不是自动枚举全部引擎能力。技能草稿结构校验允许空白，不代表权威编译通过。JSON配置例见[实际批准包](../assets/resources/v11packs/story-dev113-approved.json)、原工坊示例草稿（历史原路径：`RH35_DEV122_DOCS/example-draft.dev122.json`）；草稿与运行包禁止混用。

### 权威来源与延伸阅读

- [assets/resources/v11packs/story-dev113-approved.json](../assets/resources/v11packs/story-dev113-approved.json)
- [RH35_DEV113_DOCS/review.dev113.approved.json](../reference/RH35_DEV113_DOCS/review.dev113.approved.json)
- docs/registry/approved_skill_index.csv（历史原路径：`docs/registry/approved_skill_index.csv`）
- docs/registry/approved_status_index.csv（历史原路径：`docs/registry/approved_status_index.csv`）
- docs/registry/skill_status_references.csv（历史原路径：`docs/registry/skill_status_references.csv`）
- [assets/scripts/Battle/Engine/V11/Contracts.ts](../assets/scripts/Battle/Engine/V11/Contracts.ts)
- [assets/scripts/Battle/Engine/V11/ContentValidator.ts](../assets/scripts/Battle/Engine/V11/ContentValidator.ts)
- [tools/story-studio/rule-catalog.dev122.js](../tools/story-studio/rule-catalog.dev122.js)
- RH35_DEV122_DOCS/operator_matrix.dev122.csv（历史原路径：`RH35_DEV122_DOCS/operator_matrix.dev122.csv`）
- [tools/story-studio/runtime-overlay.dev123.js](../tools/story-studio/runtime-overlay.dev123.js)

---

## 5. Story Studio使用手册
### 1. 启动及工作区

在可信本地工程根目录运行：

```bash
npm run build:ravenholdt-v35-dev123
npm run story:studio
```

访问 `http://127.0.0.1:4173/`，技能/状态页 `/skill-library.html`，联合发布 `/joint-release.html`。本地 HTTP 监听127.0.0.1；可配置 STORY_STUDIO_PORT，合法1024–65535。服务写入接口要求 X-Story-Studio:1；若带 Origin 必须匹配本地来源。此门禁不是生产身份认证。不要开放公网或启动多个服务共享同一草稿目录。

### 2. 剧情、ACG、素材与关卡

在原页面选择书、章、节、阶段及台词，保存草稿后校验。主线稳定ID和线性前置不能任意删除，支线仍独立；已解锁不等于有战场。最多三名同屏角色，角色表情库保存素材引用；旧单立绘/插图与cast互斥，切换需确认。表情库修改不会自动改写既有台词快照，使用同步当前表情。资源上传有白名单、文件头、大小与路径检查；新素材需Creator导入及.meta，禁止随意覆盖现有素材。ACG 59项已接入工坊及客户端候选路径；独立通道、时间轴、预设、scope phase/stop、持续音频等使用原合同；动态模型接入仍冻结，不保证真实设备渲染。使用预览和生成合同检查，不以网页效果代替Cocos真机。

战场编辑选择已有TMX地图、单位及坐标、布阵、触发/目标/胜败和演出；空间检查由 battlefield_spatial.py 执行，compile_scenario.py 使用原Tiled与TS内容校验。0-1、0-2是已有实际战斗；不自动生成未开发关卡。原剧情发布可写剧情目录/对白；原关卡发布还写原剧情包、离线目录及地图注册表，保留备份和源指纹。旧发布不等同技能联合发布。

### 3. 技能和状态草稿操作

1. 打开技能/状态页，初次读取从批准包提取的16技能、4状态，基线哈希不符则拒绝。使用搜索及归属筛选。
2. 新建或复制技能，保留稳定ID；新建/复制默认继承施术者攻击类型；原批准技能保持 EXISTING_EXPLICIT。等级1、目标、射程、CD、资源、主动/被动和步骤。复杂条件只开放已有算子；不能手写脚本。
3. 在独立状态库新建/复制状态，配置标签、时钟、叠层、属性、驱散与受支持高级字段。技能通过 effectId 选已有状态；共享状态修改影响所有引用，需要不同数值则复制新ID并切换对应技能。批准20项不可删除，被引用状态不可删除；新草稿可删但不能留下断链。
4. 添加、删除、上下移动步骤；查询范围、阵营、HP比例、排序、限制；配置条件和触发计数。参考技能状态协议（本册对应章节或历史归档）与战斗引擎（本册对应章节或历史归档）。高级JSON也经过字段白名单。未开放任意装备条件、任意新反应、地形编辑、持续施法、冻结三机制及追击。
5. 校验草稿（允许空白未完成）→ 权威编译（必须完整合法）→ 预演（无需先保存，可调整HP、攻击、防御、元素、位置、护卫及预置状态）。六个测试人物、8×5测试场；检查完整事件和变化。DEV122预演请求内存执行，不写正式包；服务子进程有并发门禁及8秒超时。
6. 保存草稿，记录 expectedRevision 与 sourceFingerprint；旧窗口保存冲突409时重载/比较后重试，不覆盖别人修订。导入不自动保存；导出当前草稿。保留最近20个保存前快照，恢复修订0回批准基线并产生新修订。保存上限约1 MiB序列化长度，最多256技能/256状态、32步骤/属性修正，系编辑器限制而非正式玩法上限。

草稿在 `.story-studio/skill-library/draft-history.json`，单进程原子替换；`.story-studio/draft.json`、`scenario-drafts/` 为原剧情草稿。当前工程自带较早的剧情草稿，与已发布线性目录基线冲突，不要直接覆盖。先用原工坊冲突处理，再尝试 saved 来源。

### 4. 联合编译、发布、回滚与重放

联合发布页默认 storySource=published，保持原草稿；saved 选择全部已保存剧情和关卡草稿，存在冲突时拒绝。先保存技能状态，联合编译检查原批准迁移、职业授予、人物归属、槽位、力气、状态/反应ID、剧情演出、地图和引擎合同；查看新旧差异和候选指纹。勾选确认再发布，服务重编译并比较候选与活动版本；源变化必须重新编译。新技能不自动装备/发放给真实账号。

本地版本存 `.story-studio/joint-releases/versions/<SHA256>/release.json` 和对应 `runtime/`，活动指针 `active.json` 原子替换。先暂存版本再重命名，失败不切换指针，历史版本即备份；发布/恢复有排他 publish.lock，异常退出后仅在确认无发布进程时移除锁。历史恢复仅切换指针，不覆盖原正式资源和草稿。新版本保留地图规则、对白和资源引用但不复制完整美术；旧Cocos默认入口、旧HTTP及生产仍未接入该本地版。

历史列表选择版本，重放剧情0-1、0-2或训练，固定剧情不能额外装配；训练允许合法装配。最多128命令、16条装备操作，重放保存再恢复比较状态。选剧情包及 story.0-1 的实际示例：

```json
{"equip":[],"commands":[{"type":"act","unitId":"story.0-1.lorn","kind":"cast","options":{"skillId":"rh.lorn.bash","target":{"kind":"unit","unitId":"bandit.leader.1"},"autoApproach":true}}]}
```

这是一条重放示例，不代表完整通关；不提交客户端HP或胜败，也不发奖。

### 5. 实际接口摘要

| 方法 | 路径 | 请求/边界 |
| --- | --- | --- |
| GET | /api/bootstrap | 原目录、对白、草稿 |
| POST | /api/draft | 原剧情草稿 |
| POST | /api/validate | 校验原剧情 |
| POST | /api/publish | 原剧情发布（非技能） |
| POST | /api/draft/resolve-conflict | 原剧情冲突处理 |
| GET | /api/scenario | node查询参数；关卡/草稿 |
| POST | /api/scenario/draft | 保存关卡草稿 |
| POST | /api/scenario/compile | 原关卡候选 |
| POST | /api/scenario/publish | 原关卡发布 |
| POST | /api/scenario/restore | confirm:true、backupId |
| GET | /api/battlefields | 地图列表 |
| GET | /api/battlefield | file合法TMX路径 |
| GET | /api/assets | 素材列表 |
| GET | /api/characters | 角色库 |
| GET | /api/presentations | 演出库 |
| GET | /api/skill-library | 草稿、历史、差异与引用 |
| GET | /api/skill-library/rules | 白名单目录 |
| POST | /api/skill-library/validate | data |
| POST | /api/skill-library/save | data/expectedRevision/sourceFingerprint |
| POST | /api/skill-library/restore | revision/expectedRevision/sourceFingerprint |
| POST | /api/skill-library/compile | data |
| POST | /api/skill-library/preview | data/config |

| 方法 | 路径 | 输入 | 结果 |
| --- | --- | --- | --- |
| GET | /api/joint-release | 无 | 当前版本及历史摘要 |
| POST | /api/joint-release/compile | storySource: published 或 saved | 只读候选ID、输入及运行时指纹、差异 |
| POST | /api/joint-release/publish | candidate, expectedActive, storySource, confirm:true | 重编译并比较候选；不可变内容/运行时归档；活动指针 |
| POST | /api/joint-release/restore | id, expectedActive, confirm:true | 仅切换本地版本指针 |
| POST | /api/joint-release/replay | id, pack, scenarioId, equip, commands | 归档引擎执行、真实状态与恢复校验；无正式奖励 |

独立 `/api/skill-library/publish` 不存在，技能发布必须走 joint-release；旧CSV中该行是未开放占位。详细异常以 server.js、skill-library.js、joint-release.dev123.js 为准。原工坊功能保持；发布前备份本地工程，勿在运行游戏生产账号的目录试验。

### 权威来源与延伸阅读

- tools/story-studio/README.md（历史原路径：`tools/story-studio/README.md`）
- [tools/story-studio/server.js](../tools/story-studio/server.js)
- [tools/story-studio/core.js](../tools/story-studio/core.js)
- [tools/story-studio/skill-library.js](../tools/story-studio/skill-library.js)
- [tools/story-studio/skill-preview.dev122.js](../tools/story-studio/skill-preview.dev122.js)
- [tools/story-studio/joint-release.dev123.js](../tools/story-studio/joint-release.dev123.js)
- [tools/story-studio/compile_scenario.py](../tools/story-studio/compile_scenario.py)
- [tools/story-studio/battlefield_spatial.py](../tools/story-studio/battlefield_spatial.py)
- RH35_DEV121_DOCS/README.md（历史原路径：`RH35_DEV121_DOCS/README.md`）
- RH35_DEV122_DOCS/README.md（历史原路径：`RH35_DEV122_DOCS/README.md`）
- RH35_DEV123_DOCS/README.md（历史原路径：`RH35_DEV123_DOCS/README.md`）
- RH35_DEV123_DOCS/studio_api_matrix.dev123.csv（历史原路径：`RH35_DEV123_DOCS/studio_api_matrix.dev123.csv`）
- S3-5_Stage7_ACG_交接.md（历史原路径：`S3-5_Stage7_ACG_交接.md`）
- [assets/scripts/Story/StoryACGContract.generated.ts](../assets/scripts/Story/StoryACGContract.generated.ts)

---

## 6. 客户端开发
### 1. 场景与路由

GameLauncher 保留每个正式场景唯一组件，LauncherRoutePolicy 提取场景名和纯路由。五场景见总览（本册对应章节或历史归档）。要塞进入剧情选择/对白；已有场景进入布阵或战斗；原战术入口仍在。StoryStageController、StorySelectView、StoryDialogueView 负责剧情阶段与表现；StoryACGPlayer 及生成合同驱动ACG；不直接提交战斗结果。进入在线模式先取得现有认证会话，显式flag只选择路径，不创建会话。

### 2. 实际内容版本与测试开关

| 模式 | 内容版本 | profile | 批准标记 | 边界 |
| --- | --- | --- | --- | --- |
| 旧战术 | 11.0-tactical-no-mana-usage | 旧V11无profile | — | 旧默认战术 |
| 旧剧情 | story-s32-4fb71015f66745f2 | ravenholdt-m1-provisional | development_only | 旧剧情入口 |
| DEV101候选 | rh-v35-dev101-story-candidate-1 | ravenholdt-v35-dev9 | development_only | 独立候选；无正式奖励 |
| DEV113批准 | rh-v35-dev113-story-approved-1 | ravenholdt-v35-dev9 | development_only | 设计批准；仅显式验收入口 |
| 训练基础 | rh-m34-four-hero-equipment-training-dev-20261123 | ravenholdt-m1-provisional | development_only | 训练模板；非生产账号账本 |

|开发入口|浏览器 localStorage key（值1）|前置与效果|
|---|---|---|
|DEV111候选离线|ravenholdt.dev.v35.storyPreview|离线、已解锁0-1/0-2；无奖励，独立.dev111|
|DEV113批准离线|ravenholdt.dev.v35.approvedStory|离线、不强制在线；独立.dev113，无奖励|
|DEV113剧情在线验收|ravenholdt.dev.v35.onlineAcceptance|已有127.0.0.1测试认证会话、0-1/0-2；固定人物|
|DEV113P在线训练|ravenholdt.dev.v35.onlineTraining|已有127.0.0.1测试会话、无剧情选择；2–4人自由布阵|

例如在 Creator Web Preview **同来源**控制台：

```javascript
localStorage.setItem('ravenholdt.dev.v35.approvedStory','1');
location.reload();
```

退出测试并完成/保存或明确放弃会话后，`localStorage.removeItem('ravenholdt.dev.v35.approvedStory')` 再刷新。其他flag同理，不同时混用。默认仍用旧入口。候选交接 `ravenholdt.v11.battle.handoff.dev111`、离线存档 `ravenholdt.v11.tactical.dev111.story.0-1`；批准后缀.dev113；勿在布阵交接中途改flag。工坊联合发布不是此客户端的第五个运行模式。

### 3. UI、输入与预演

TacticalPlaytestController 负责权威操作资格；V11TacticalBattleView、BattleView下core/input/map/combat/deployment/details分别承担渲染、触控坐标、地图、战斗、布阵及详情。DEV111统一技能中文名、职业/固有/被动标记，显示锁定槽、CD、力气消耗、禁用原因；菱形高亮由已有范围算法处理。状态显示期限/层数/次数盾/闪避/数值盾，不能混用；新版多人物预演使用克隆权威引擎的完整反应链，第三方护卫纳入结果，面板分页；预测只覆盖当前命令和派生事件。

### 4. 在线操作、恢复与训练

OnlineBattleClient 的白名单前缀为旧 /v1/battle、/v1/dev113/battle、/v1/dev113/training。Dev113BattleBridge 固定剧情，Dev113TrainingBridge 使用服务器冻结的 deploymentPack。客户端只提交 intent（act/endHero/ackStory），移动、cast、wait/continue/interact 使用现有options合同；移动后待机在联网模式须再次确认，不自动送第二条命令。服务器成功响应后才更新真实状态；预测不一致锁定输入并恢复。HTTP不确定结果保存原route/body/requestId，重试同一字节，不新建请求号；确定性拒绝另行处理。重新登录后查询 active 获取权威状态；本地存档不得覆盖在线状态。保留票据返回或确认放弃；不能误把关闭界面等同放弃。

训练选择可信测试账号中的2–4名角色及坐标，重复人物/占位/越界/超槽/越权装备拒绝。账号库存、成长、装备由服务端读取和重算；现有本地训练装备表非生产账本。未复核英雄、远征/受伤/疲劳人物及不允许的装备不可入场；新测试库不自动送角色。奖励见策划规则（本册对应章节或历史归档）。

### 5. 开发与验收

新增Cocos组件时生成唯一.meta，保留原UUID；不要直接重命名序列化脚本。可执行 `npm run typecheck:view`、`npm run test:scene-routing`、`npm run test:ravenholdt-v35-dev111`、`npm run test:ravenholdt-v35-dev113` 和训练测试。桩测试、网页预演、结构检查和实际Creator/GPU/手机是不同层级。真机触控、音频、美术和公网连接尚需外部测试。

### 权威来源与延伸阅读

- [assets/scripts/Entry/GameLauncher.ts](../assets/scripts/Entry/GameLauncher.ts)
- [assets/scripts/Entry/LauncherRoutePolicy.ts](../assets/scripts/Entry/LauncherRoutePolicy.ts)
- [assets/scripts/Battle/Online/OnlineBattleClient.ts](../assets/scripts/Battle/Online/OnlineBattleClient.ts)
- [assets/scripts/Battle/Online/Dev113BattleBridge.ts](../assets/scripts/Battle/Online/Dev113BattleBridge.ts)
- [assets/scripts/Battle/Online/Dev113TrainingBridge.ts](../assets/scripts/Battle/Online/Dev113TrainingBridge.ts)
- [assets/scripts/BattleView/V11TacticalBattleView.ts](../assets/scripts/BattleView/V11TacticalBattleView.ts)
- [assets/scripts/Battle/Engine/V11/TacticalPlaytestController.ts](../assets/scripts/Battle/Engine/V11/TacticalPlaytestController.ts)
- [assets/scripts/Story/StoryStageController.ts](../assets/scripts/Story/StoryStageController.ts)
- [assets/scripts/Story/StoryACGPlayer.ts](../assets/scripts/Story/StoryACGPlayer.ts)
- RH35_DEV111_DOCS/README.md（历史原路径：`RH35_DEV111_DOCS/README.md`）
- RH35_DEV113_DOCS/README.md（历史原路径：`RH35_DEV113_DOCS/README.md`）
- RH35_DEV113P_DOCS/README.md（历史原路径：`RH35_DEV113P_DOCS/README.md`）
- docs/registry/content_version_index.csv（历史原路径：`docs/registry/content_version_index.csv`）

---

## 7. 服务器开发
### 1. 本地服务与安全边界

`server/src/online/http_server.py` 使用 ThreadingHTTPServer 绑定127.0.0.1；认证/账号由 service.py 和 providers.py，数据仓库使用SQLite事务；Node重放复用TS权威引擎，不另写Python伤害。此HTTP demo 不直接对公网部署。生产身份SDK、TLS、日志脱敏、正式装备账本及数据库迁移仍待验收。

在工程根目录执行：

```bash
python -m pip install -r server/requirements-p1b.txt
npm run build:engineering
```

配置独立测试环境变量：RAVENHOLDT_OTP_PEPPER、RAVENHOLDT_PHONE_HMAC_KEY 各至少32字节，独立 Fernet RAVENHOLDT_PHONE_ENC_KEY（不要提交真实值或使用生产密钥）。使用全新测试DB，任选其一，勿同时启动两个开发模式：

```bash
python -m server.src.online.http_server --test-auth --dev113 --db dev113-test.sqlite3 --port 8877
```

DEV112候选改用 `--dev112` 及独立DB。`--dev113` 强制 `--test-auth`、显式db且不得同时DEV112。若网页预览跨端口，按实际客户端来源配置 `--dev-cors-origin`，只接受准确的loopback Origin（例如 http://localhost:7456，示例端口需以真实预览为准）。`--test-auth`、测试登录和工坊不得公开部署。没有生产数据库凭据或正式部署环境时不执行生产迁移。

### 2. 接口分层

|方法|接口|用途|
|---|---|---|
|POST|/v1/dev/test-login|仅允许测试认证的登录|
|POST|/v1/auth/sdk/exchange|SDK登录；未配置返回对应错误|
|POST|/v1/auth/sms/request|短信请求及限流|
|POST|/v1/account/phone/bind、/v1/auth/phone/login|绑定及登录|
|POST|/v1/account/device/bind、/v1/auth/session/refresh|设备与会话|
|GET|/v1/account/device/list|已绑定设备|
|POST|/v1/account/device/revoke|撤销设备|
|POST|/v1/auth/password/reset/confirm|当前未配置，501|
|POST|/v1/player/bootstrap|玩家初始化|
|GET|/v1/player/state、/v1/heroes/roster|账号及英雄数据|
|GET|/v1/story/catalog|账号剧情授权状态|
|POST|/v1/story/authorize|仅nodeId；验证解锁|
|GET|/v1/fortress/catalog、/v1/fortress/snapshot|要塞合同和快照|
|POST|/v1/fortress/*|仓库验证具体写入路由|

旧 `/v1/battle/{entry,action,settle,forfeit}` POST、`/v1/battle/active` GET 保持历史契约，不能当作DEV113新包路由。响应是原整数code封装，成功code=0，HTTP和业务错误均需处理；认证以Bearer对应账号为准，不接受客户端指定玩家身份。

#### DEV112 候选路径（仅测试账号、无正式奖励）

| 方法 | 路径 | 请求字段 | 作用 |
| --- | --- | --- | --- |
| POST | /v1/dev112/battle/entry | requestId;scenarioId;expectedRevision | Bearer dev账号；服务端剧情授权；固定剧情人物 |
| POST | /v1/dev112/battle/action | requestId;sessionId;expectedStep;command | 只接受intent；ackStory、act、endHero；服务器重放 |
| GET | /v1/dev112/battle/active | 无 | 账号、内容、引擎、发布版本绑定 |
| POST | /v1/dev112/battle/settle | requestId;sessionId;expectedStep | 终局由服务器判定；候选不发奖 |
| POST | /v1/dev112/battle/forfeit | requestId;sessionId | 候选不改变正式账号 |
| POST | /v1/dev112/heroes/migrate-skills | requestId;expectedRevision;heroInstanceId | 已有原创人物；不自动装备或授予固有技能 |
| POST | /v1/dev112/heroes/equip-skills | requestId;expectedRevision;heroInstanceId;equippedSkillIds | 实际拥有、职业/角色资格、槽位、战斗锁定 |

#### DEV113 已批准剧情验收路径

|方法|路径|字段|
|---|---|---|
|POST|/v1/dev113/battle/entry|requestId, scenarioId, expectedRevision|
|GET|/v1/dev113/battle/active|无|
|POST|/v1/dev113/battle/action|requestId, sessionId, expectedStep, command|
|POST|/v1/dev113/battle/settle|requestId, sessionId, expectedStep|
|POST|/v1/dev113/battle/forfeit|requestId, sessionId|

#### DEV113P 训练路径

| 方法 | 路径 | 输入 | 权威处理 |
| --- | --- | --- | --- |
| POST | /v1/dev113/training/entry | requestId,scenarioId,expectedRevision,deployment[{heroInstanceId,position}] | 服务器库存、坐标、2–4人、装备与成长组装；冻结快照 |
| GET | /v1/dev113/training/active | 无 | 返回当前训练票据及权威回放状态 |
| POST | /v1/dev113/training/action | requestId,sessionId,expectedStep,command | 验证命令，重放，事务记录 |
| POST | /v1/dev113/training/settle | requestId,sessionId,expectedStep | 仅服务器判断胜败，参战英雄训练经验原子结算 |
| POST | /v1/dev113/training/forfeit | requestId,sessionId | 放弃，释放会话，无经验 |
| POST | /v1/dev113/training/migrate-skills | requestId,expectedRevision,heroInstanceId | 显式补齐职业技能，不重复授予 |
| POST | /v1/dev113/training/equip-skills | requestId,expectedRevision,heroInstanceId,equippedSkillIds | 校验已拥有技能和2/3槽、战斗锁定 |

已保存技能库存显式 migrate-skills 补齐同职业技能，不自动装备、不授予别人固有技能、不解锁第三槽；equip-skills 验证拥有、槽及战斗锁定。当前只有批准四英雄训练模板，装备种子来自可信测试夹具 tests/test_dev113p_server.py，不开放任意发放/数值注入。

### 3. 持久化及票据

原数据库初始化由 sqlite_schema、P1A身份/账号、P1B身份、P1B2要塞、P1B2C内容、P2战斗和P3英雄SQLite DDL；DEV113另有账户经验DDL、DEV113P测试装备实例DDL。MySQL proposal 是历史提案，不是完成的生产迁移。训练装备按 player_id + equipped_hero_id 绑定，旧数值equipment_json非空须与目录重算一致。

战斗票据绑定账号、sessionId、scenarioId、contentVersion、contentSha256、engineSha256、contentReleaseId、step、expiresAt（原24小时）。训练还冻结参战人物、装备、属性及部署包/输入指纹，重启不重新按变更库存算历史伤害。服务器检查已有活动会话、关卡授权、步骤、输入、身份及内容/引擎指纹，再执行重放。重复 requestId 同内容返回已保存结果；同ID不同命令、过期步骤、伪造HP/胜败、跨账号请求拒绝。返回合法快照供客户端更新。未结束不能结算；胜败由引擎决定，票据与结算唯一约束防止重复发奖，失败事务回滚。候选、剧情及训练奖励边界见策划规则（本册对应章节或历史归档）。

### 4. 历史恢复及故障排查

使用服务器保存的合法命令恢复，不以本地快照为准。内容/引擎指纹不匹配拒绝。离线运维可使用 [runtime-archive.py](../tools/runtime-archive.py) 的 verify/replay；从可信票据取得 engineSha256、contentSha256，输入包含 contentPath、scenarioId、commands 的可信JSON。训练 pinnedPack 需服务器规范化JSON指纹；roster模式另需growth-sha。归档不能替代正式HTTP结算，不接受玩家任意文件。备份SQLite应使用实际备份接口及独立副本，验证恢复后的票据和回放，再决定迁移；不跨生产/测试数据库复制认证密钥或状态。

### 5. 开发测试

`npm run test:ravenholdt-v35-dev112`、`npm run test:ravenholdt-v35-dev113`、`npm run test:ravenholdt-v35-dev113p`；测试包含真实HTTP/SQLite、跨账号、重放、断线、重复结算、回滚、三/四人训练。全量门禁包含35组服务端回归（DEV133历史记录）。无真实部署、生产认证和手机验收。

### 权威来源与延伸阅读

- [server/requirements-p1b.txt](../server/requirements-p1b.txt)
- [server/src/online/http_server.py](../server/src/online/http_server.py)
- [server/src/online/service.py](../server/src/online/service.py)
- [server/src/online/battle_repo.py](../server/src/online/battle_repo.py)
- [server/src/online/dev112_repo.py](../server/src/online/dev112_repo.py)
- [server/src/online/dev113_repo.py](../server/src/online/dev113_repo.py)
- [server/src/online/dev113_training_repo.py](../server/src/online/dev113_training_repo.py)
- [server/src/db/sqlite_schema.sql](../server/src/db/sqlite_schema.sql)
- [server/src/db/dev113_account_xp_sqlite.sql](../server/src/db/dev113_account_xp_sqlite.sql)
- [server/src/db/dev113p_equipment_sqlite.sql](../server/src/db/dev113p_equipment_sqlite.sql)
- [server/src/battle/replay_v11.js](../server/src/battle/replay_v11.js)
- [server/src/battle/replay_dev112.js](../server/src/battle/replay_dev112.js)
- [server/src/battle/replay_dev113p.js](../server/src/battle/replay_dev113p.js)
- [tests/test_dev113p_server.py](../tests/test_dev113p_server.py)
- RH35_DEV112_DOCS/server_api_matrix.csv（历史原路径：`RH35_DEV112_DOCS/server_api_matrix.csv`）
- RH35_DEV113P_DOCS/server_api_matrix.dev113p.csv（历史原路径：`RH35_DEV113P_DOCS/server_api_matrix.dev113p.csv`）

---

## 8. 构建测试与部署
### 1. 环境与构建策略

Cocos Creator 3.8.8；Node20+、Python3.9+，锁定 TypeScript 5.8.2。DEV133实测 Node22.16.0/Python3.13.5/Linux x64。包内有TS依赖；若缺失用 npm ci，禁止用任意系统tsc替代字节校验。服务端按 requirements-p1b 安装 cryptography；Playwright/Chromium 只在浏览器测试需要，CHROMIUM_PATH 可配置。没有Creator本体时不能完成GPU验收。

### 2. 统一命令与用途

|命令|用途|
|---|---|
|npm run build:engineering|核心、视图、独立运行时构建，40+35 JS字节校验，59归档校验、结构、ACG/布局生成同步|
|npm run test:engineering:quick|build + 架构、归档、AST、DEV101/102、路线及界面关键回归|
|npm run test:engineering:full|quick + 33历代DEV核心、12 Smoke、要塞及工坊、35服务端|
|npm run test:engineering:release|full + 三组Chromium工坊及确定性性能测量（本地发布级，不自动发布）|
|npm run benchmark:engineering|先build，再实际性能测量|
|npm run verify:runtime-bytes|核对原编译字节基线|
|npm run verify:legacy-runtime|原运行时归档检查|
|npm run verify:final|Cocos场景/导入/Prefab等静态校验|
|npm run test:ravenholdt-v35-dev133|新增工程工具及quick|
|npm run build:ravenholdt-v35-dev123|构建联合发布独立运行时|
|npm run story:studio|本地工坊|

```bash
python tools/engineering/gate.py release --list
npm run build:engineering
npm run test:engineering:quick
```

发布级本地回归可记录JSON：`python tools/engineering/gate.py release --report ../gate-release.json`。失败立即停止，先查具体步骤；运行前关闭正在使用构建目录的服务。`node tools/story-studio/build-acg-client.js --check`、`node tools/story-studio/build-layout.js --check` 只读检查生成物。完整命令见105条实际NPM命令（历史原路径：`docs/registry/command_index.csv`），历史命令存在不代表建议每次全跑。

### 3. DEV133历史验收与性能基线

75/75门禁步骤；33个历代核心脚本、12 Smoke、69工坊、35服务端、3 Chromium测试。子测试包含在编排步骤内，不重复累加。DEV114文档阶段不把历史结果冒充重新执行。以下数据来自 DEV133 性能表；每项重复确定性哈希校验，非真机及公网延迟：

| 测量 | 样本 | 中位ms | P95ms |
| --- | --- | --- | --- |
| story01_controller_full | 30 | 165.77 | 213.96 |
| studio_compile_16 | 30 | 3.65 | 7.57 |
| studio_preview_bash | 30 | 11.92 | 19.68 |
| server_replay_story01_node_process | 10 | 318.59 | 346.02 |

本地0-1战斗与独立Node重放结果哈希一致。性能样本不是与更早版本的加速比较；不提供硬实时承诺。

### 4. 升级与回滚

建议完整包新目录解压，保留旧工程/用户草稿/独立SQLite备份。DEV133特殊缓存删除补丁需提取 apply_patch.py 后先 --dry-run 核对旧SHA256、路径白名单及payload，再应用；整批不是文件系统事务。后续纯文档补丁不需要删除工具；按每轮补丁清单覆盖。若本地源码、草稿有变，勿强制覆盖旧版，先做差异合并。移出的 Cocos 缓存备份仅用于旧版救援，不作为新导入依赖。保留所有正式资源与.meta。回滚客户端工程须同时考虑旧内容版本、引擎和账号DB；工坊本地恢复活动指针不等于回滚生产游戏。

### 5. 文档与发布门禁

历史命令（仅适用于原版目录，已随旧资料归档）：`python tools/documentation/audit_dev1141.py --verify`、`python tools/documentation/verify_dev1142.py`。

文档审计验证来源哈希、目录、链接、技能/状态和冲突映射，不能代替运行测试。外部发布仍需：Creator 3.8.8 实际重新导入及GPU、目标手机触控和表现、生产认证/TLS/正式装备库存、数据库迁移及回滚、工坊新内容的Cocos/正式服务器入口验证、真实美术资源版本策略。不得开启测试认证或未经批准生产奖励。

### 权威来源与延伸阅读

- [package.json](../package.json)
- [package-lock.json](../package-lock.json)
- [tools/engineering/gate.py](../tools/engineering/gate.py)
- [tools/engineering/verify-runtime.py](../tools/engineering/verify-runtime.py)
- [tools/engineering/benchmark.cjs](../tools/engineering/benchmark.cjs)
- [tools/engineering/apply-cache-aware-patch.py](../tools/engineering/apply-cache-aware-patch.py)
- RH35_DEV133_DOCS/README.md（历史原路径：`RH35_DEV133_DOCS/README.md`）
- RH35_DEV133_DOCS/performance.csv（历史原路径：`RH35_DEV133_DOCS/performance.csv`）
- RH35_DEV133_DOCS/gate_matrix.csv（历史原路径：`RH35_DEV133_DOCS/gate_matrix.csv`）
- RH35_DEV133_DOCS/test_results.txt（历史原路径：`RH35_DEV133_DOCS/test_results.txt`）
- [RH35_DEV133_DOCS/runtime-baseline.json](../reference/RH35_DEV133_DOCS/runtime-baseline.json)

---

## 9. 统一术语（DEV114-2）
|术语|统一含义|
|---|---|
|设计批准|用户确认具体玩法方案；不自动授权生产部署|
|development_only|内容运行时开发标记；与设计批准并存|
|内容版本|contentVersion，用于区分配置；不等于工程DEV标签|
|profile|ravenholdtProfile.id，实际引擎规则门禁；不等于历史协议ruleset_id|
|指纹|SHA256绑定实际文件或规范化数据；不能只比较版本字符串|
|整轮/ROUND|交替调度中的整轮；CD与每轮反应计数使用该时钟|
|行动/激活|holder_action_end 与 holder_activation_end 各自独立，不和round_end混用|
|根事务/ROOT_ACTION|一次execute及派生事件，不等同整个激活或跨事务施法|
|物理/魔法|攻击类型 attackKind，选择DEF/MDEF|
|元素|attackElement，圣光/火/血/骨/深渊/null，独立于攻击类型|
|CASTER_EFFECTIVE|职业普通攻击技能继承施术者有效元素|
|CASTER_ATTACK_KIND|新技能默认继承释放者基础攻击定义的物理或魔法类型|
|拥有/装备|职业技能授予拥有资格，装备占技能槽；不自动装备|
|DUEL/NON_DUEL|单体对战/非对战，反应窗口不同|
|LANDED/HP_LOST|命中/实际HP损失，盾命中并不保证HP损失|
|状态定义/实例|共享ID的配置与每个持有者实际期限/层/计数的运行数据|
|次数盾/数值盾|按合格伤害包扣次数/按伤害值消耗盾量|
|预演|克隆权威执行，不提交真实状态、不预测未知未来AI|
|候选/本地发布|可验证的草稿编译/独立版本指针切换；不发真实账号技能|
|历史归档|不可变原始资料与运行时，离线重放需指纹匹配|
|门禁|本地构建与测试步骤；不代表真实设备及生产上线|

