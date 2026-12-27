# 《鸦巢堡：暗潮余烬》V11 战斗引擎 E5–E6 重构记录

版本：E5–E6，基线 `RavenholdtCocosProject_E0-E4_combat_refactor.zip`。本次仅调整 TypeScript 战斗底层与测试，未修改 Cocos UI、关卡资源、V11 schema、存档协议或现行战斗数值。

## 目标与边界

- E5：提取反应**定义发现、当前授予状态读取、动态条件/资格查询及确定性排序**；保留 `ReactionSchedulerV11` 对护卫目标改写、反应资源／使用次数、再次收集候选、反应窗口、连锁、死亡终止的控制。
- E6：将 `on_death`／`on_kill` 终结效果与地形进入、回合结束、持续时间到期拆为显式阶段执行器；继续在 `AuthoritativeBattleV11.execute()` 事务中修改权威状态。
- **不做**：将 DOT、普通地形伤害或所有生命损失自动转换为 `attack.hit`／`hp.lost` 反应窗口；没有升级 `EffectTriggerV11` 的六种事件，也没有把死亡终结动作改造成普通 Buff。
- 不是通用异步事件总线；目前反应排序、死亡反噬和地形效果依然有各自的策略入口。这是 E5/E6 的约定范围，E7 可在保留等价性的前提下进一步拓展新的时机生产者。

## E5 — 反应执行路径

```text
ReactionSchedulerV11
  ├─ ReactionTriggerIndexV11            静态：定义 ID → window/event
  │    └─ hasActiveListener(battle)      动态：查询活着的单位与当前 grant
  ├─ collectReactionCandidatesV11       动态：实际 grant、关联关系、距离、状态、权限、资源、使用次数
  │    └─ ConditionEvaluatorV11         E1 的条件判断入口
  ├─ ReactionExecutionPolicyV11         护卫优先 + 距离 + 顺时针 + 优先级 + 创建顺序 + ID
  └─ executeSteps                       事务内消费次数；护卫改目标；E2 共用效果；逐步 drain
```

文件：

- `reactions/ReactionTriggerIndex.ts`：只索引 `battle.pack.reactions` 的定义；不保存活体 grant、不注册 JS 事件回调，不参与存档。`hasActiveListener()` 每次根据当时的存活单位和 grant 判断。
- `reactions/ReactionTriggerResolver.ts`：`collectReactionCandidatesV11()` 在**权威事务内**执行，逐次从 `battle.getUnits()`、`getReactionGrants()`、`getReactionUsage()`、`checkPermission()` 查询。只创建临时候选列表。**必须在 battle.execute() 内调用**，因为每根行动的使用次数上下文依赖当前事务；本轮专门为此新增测试。
- `reactions/ReactionExecutionPolicy.ts`：提取原有 `compareSpatialReactionsV11()`、全序比较器 `compareReactionExecutionV11()` 和步骤目标决策 `reactionStepTargetV11()`。排序规则未改。
- `ReactionScheduler.ts`：仍然拥有 `run()`、`beforeDamageStep()`、`afterDamageStep()`、`onUnitEnteredTile()`、`consumeReaction()`、`withReactionContext()`、`flushTriggers()`。每执行一个反应后**重新收集、重新判断**，不能将一次扫描候选固定到整条链结算结束。

### 必须保留的反应规则

1. 护卫 `attack.redirect` 优先于普通护盾、反击；同类候选以曼哈顿距离、从正北顺时针、单位 ID，再按技能优先级和创建顺序作为平局规则，保持 V11 原版实现（不是简单按技能优先级排序）。
2. 护卫目标锁定、护卫者／施法者死亡造成的多段攻击终止、反伤死亡、协同反击的 `originReactionId` 限制不改。
3. `ReactionScheduler.afterDamageStep()` 只从原已定义的攻击/反应结算路径主动调用。DOT `battle.damage()`、地形 `battle.damage()` 不凭空产生普通攻击反击窗口。
4. `getReactionUsage` 每次使用原 `triggerEventId`，确保每触发事件次数限制行为等价。预览与提交都复用同一个候选检索函数。

## E6 — 终结时机

```text
AuthoritativeBattle.kill()
  ├─ 先结束施法、清理状态/护盾并发布 unit.died
  └─ withReactionContext(deathEventId)
      └─ resolveTerminalEffectsV11()
          ├─ on_death：亡者模板中的死亡反噬（允许亡者为伤害来源）
          └─ on_kill：击杀者模板中的击杀治疗（前提是击杀者仍存活）
```

- `terminal/TerminalEffectResolver.ts`：定义 `TerminalTimingV11 = 'unit.death' | 'unit.kill'`，筛选相应模板定义，并按原内容顺序执行。每一项执行前重新查询击杀者生命状态；亡者无需通过普通 Buff 的存活检查。
- `effects/CombatEffectExecutor.ts` 增加 `executeFixedDamageV11()`：为终结反噬和地形瞬时伤害提供共享、确定性的原语。**保持原始请求的每个字段和事件语义**：
  - 反噬：固定物理伤害、忽略抗性、`origin: passive`，不携带 step ID。
  - 地形进入伤害：使用地形通道、不忽略抗性、保留 `terrain.enter.<id>` 步骤 ID，采用原默认来源。
- `kill()` 的事件、`withReactionContext()` 父子关联、深度／事件数量约束仍由权威事务负责。死亡反噬递归致死后，正常剩余攻击和击杀恢复仍遵循原策略。

## E6 — 地形时机

`terrain/TerrainEffectResolver.ts` 负责：

1. `terrainAffectsV11`：敌方／友方／全体作用范围判定，移动能力惩罚也用此统一函数。
2. `executeTerrainEntryV11`：移动者进入格子后，先按地形附加状态，再检查存活及作用关系、施加即时伤害；不另外打开普通 `attack.hit` 反应窗口。
3. `executeTerrainRoundEndV11`：Y→X 稳定排序地形；逐个读取**当时仍存活**的占位者，执行原 `onRoundEndEffectId`；运行于单位 `round.end` 状态时钟**之前**。
4. `advanceTerrainRoundDurationV11`：保留 `eligibleFromRoundTick` 首次计时规则和 `flatMap` 顺序。到期、持续时间变化事件仍由权威类提供的 hooks 记录，且与状态时钟顺序一致。

**不会**以动态监听器代替地形快照，不在地形模块中复制权威状态；地形实例仍存于 `AuthoritativeBattleV11.state.terrains`。

## 确定性回归与测试

E5/E6 修改前，将 `tests/run-v11-e5e6-parity-tests.ts` 放到**原样 E0–E4 工程**编译运行（仅增加测试入口），生成只读 `tests/fixtures/v11-e5e6-combat-golden.json`。在本工程相同动作下逐字段检查以下结算及 SHA-256：

- 协同反击：`retaliate → assist_counter → assist_counter`，权威快照和事务事件顺序。
- 护卫被击杀且反噬反杀施法者：`caster_dead`、终结事件、权威快照。
- 护卫被击杀且击杀者治疗：`guard_killed`、治疗到 90、快照。
- 地形进入：`onEnterEffectId`、固定伤害、地形持续时间、到期、完整事件序列和移动前后快照。

新增 `tests/run-v11-e5e6-unit-tests.ts`：定义索引、活体 grant、权限查询、读档后重查、拥有者死亡后失效、反应目标策略、终结时机筛选、地形阵营、首次时钟、到期与不修改输入实例。

执行：

```bash
bash tests/run-v11-tactical-next-regression.sh
```

在本次开发环境通过：TypeScript 核心及统一 UI 编译；原有 V11 核心 551 项；E0–E4 31 项；E5–E6 金样本 7 项（含 3 个快照恢复断言）及专项 33 项；地图/状态 918 项；UI mock 94 项；9 阶段 852 个节点几何记录一致；Python 共 29 项。

**测试边界**：未执行 Cocos Creator 编辑器、Android 和 iOS 的真实运行、触摸或帧耗时测试；自动化结果不等于真实平台验收。此前旧 UI mock 仍为历史用例，现行主回归使用当前浮层 UI 测试。

## E7 后续边界（本轮未做）

- 新时机（如 `movement.before_leave`、`healing.applied`）必须同时定义数据契约、生产者、时序/死亡策略和测试，不能仅向时机目录添加一个字符串。
- 反应、DOT、终结效果可能具有不同的触发资格及结算窗口；通用调度不得无条件将所有伤害转换为 `attack.hit`。
- 若后续优化候选索引，应先做权威状态与事件序列金样本；不能让缓存成为另一份可修改的权威状态。
