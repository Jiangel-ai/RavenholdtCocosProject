# 《鸦巢堡：暗潮余烬》V11 战斗底层 E0–E4 重构记录

- 基线：`RavenholdtCocosProject_P6-P7_refactor.zip`（Cocos Creator 3.8.8）。
- 性质：**保守重构，保持战斗语义、事件顺序、随机数、快照与 Cocos 战术 UI 行为一致。**
- 范围：E0 确定性基线、E1 条件判断统一、E2 公共效果执行、E3 声明式时机索引、E4 状态时钟调度。
- 不在本轮：E5 反应策略统一、E6 死亡／地形完全纳入通用事件总线、E7 完全新增触发时机协议、完整 Creator 真机验证。

## E0：先固定行为，再修改实现

测试 `tests/run-v11-e0e4-tests.ts`、只读金样本 `tests/fixtures/v11-e0-combat-golden.json` 在**代码重构前的 P6–P7 原版**生成。金样本涵盖：

1. **同一目标的三个独立 DOT 状态**：应用状态、攻击过程、DOT 触发顺序、持续时间变化、结束激活与整回合结算；以 SHA-256 固定完整权威快照 JSON（含 RNG、变化记录和事件内容），并列出完整事件类型序列。
2. **护卫替身死亡中断多段技能**：保留护卫的死亡与终止原因、事件顺序、单位生命与完整快照 SHA-256。

金样本默认只读校验。`--record-golden` 仅供维护既有基线时显式使用，不可在变更后随意重录以掩盖行为差异。

另补充以下专项断言：元素与标签条件、阈值条件、时机目录扩展、重复时机拒绝、按时机索引、不相关时机不触发、回滚／读档、状态到期的先后次序、新状态不加入当前枚举、第二 DOT 致死阻止第三 DOT、行动与激活结束不同触发时机、`next_eligible` 首次持续时间不递减等。

## E1：唯一条件判断入口

新文件：`assets/scripts/Battle/Engine/V11/conditions/ConditionEvaluator.ts`。

统一入口：

- `evaluateBattleConditionsV11(battle, conditions, targetId, hpLost)`：现有权威战斗的只读适配。
- `evaluateConditionsV11(conditions, context, query)`：可供未来扩展的纯条件引擎。

现有三个调用方：`ActionScheduler`、`ReactionScheduler`、`AuthoritativeBattle` 都不再拥有独立的 `conditionsMet()` 具体实现。

当前支持的三个 V11 条件保持原义：`unit.element`、`target.has_effect_tag`、`damage.hp_lost`。未知条件类型拒绝执行。新条件应先扩充内容数据协议与校验，再在**此处**增加处理器；不在三个调度器分别加入条件分支。

## E2：共享权威效果原语

新文件：`effects/CombatEffectExecutor.ts`。

- `executeDamageStepV11()`：共用伤害原语，支持主动技能、反击、DOT／被动来源、伤害来源 ID、合法伤害通道、叠层放大、时钟触发默认不重复五行优势。
- `executeSupportStepV11()`：共用治疗、附加状态、驱散、添加护盾、主动重新激活、显式打断等步骤。
- 保留特殊行为：护卫修改目标、攻击/反击窗口、连锁判定、多段攻击死亡终止、地形步骤和技能时序仍由原调度器负责；没有把不同种类的行动强行揉成单一循环。
- 所有原语在 `AuthoritativeBattleV11.execute()` 的权威事务中调用。UI 不直接调用效果执行器，预测仍使用既有可回滚的独立权威实例。

## E3：时机目录 + 静态定义索引 + 活实例检查

新文件：

- `triggers/CombatTimingRegistry.ts`：显式登记 V11 的六种**状态触发时机**：`holder.action_end`、`holder.activation_end`、`round.end`、`unit.damaged`、`effect.applied`、`effect.removed`，携带作用域、阶段、排序／死亡策略的元信息；为未来增加时机留出 `withTiming()`。
- `triggers/TriggerDefinitionIndex.ts`：在战斗实例构造时根据内容包内 `EffectDefinitionV11` 与 `SourceEffectDefinitionV11` 构建 `definitionId → eventType → trigger[]` 索引，保留定义顺序；没有按 Buff 实例注册 JS 闭包。
- `triggers/EffectTriggerResolver.ts`：通过索引找到候选触发定义，运行时再次读取权威持有者状态，执行条件并按调用方指定的边界处理连锁事件。

`AuthoritativeBattle.runHolderTriggers()` 和状态时钟触发都已接入索引与解析器。索引是**可重建的派生数据**，不进入快照，不跟存档一起序列化。增删状态、驱散、死亡、读档只影响权威实例，下一次触发会重新检查；静态定义索引无需逐个注册／注销。

**时机目录和通用索引并不代表任意新事件会自动发出**。新增 `movement.before_leave` 等新时机时，还要：

1. 定义事件上下文和权威生产者（如 `MovementScheduler` 明确何处发出）；
2. 扩展 V11 `EffectTriggerV11` 类型、ContentValidator 中的允许值及关联校验；
3. 配置排序、可执行步骤、死亡和连锁边界的实现与测试。

本轮特意没有把普通 DOT 转化为可引发普通攻击反击的新伤害窗口，避免无意改变反应语义。

## E4：独立状态时钟调度

新文件：`effects/EffectDurationScheduler.ts`，核心入口 `advanceEffectClockV11(clock, tick, hooks)`。

从 `AuthoritativeBattle.tick()` 中抽离顺序控制，并通过严格的 mutation hooks 回调进入权威层更改状态；不把可变 `unit.effects` 数组作为独立状态复制给调度器。

原 V11 顺序得到保留：

1. 根据时钟首次有效条件、是否存在触发、是否在此时钟计时筛选状态，并按 `createdSequence`／`instanceId` 排序。
2. 对每个状态：校验仍存在及角色存活 → 按定义顺序触发 → **逐触发清空连锁事件** → 在适用时钟递减持续时间 → 到期移除 → **先清空移除连锁事件再处理下一个状态**。
3. 依次结算盾的时钟与消失。
4. 结算装备／来源授予的定时触发，最后再清空队列。

保留 `eligibleFromActionSequence`、`eligibleFromActivationTick`、`eligibleFromRoundTick`、`eligibleFromClockTick`、`stackScaling`、`applyElementRelationOnTick` 及死亡中止规则。`next_eligible` 可能**首次触发效果但不扣减持续次数**，按现有权威实现执行。主动技能行动结束与英雄激活结束仍是不同时机，直接待机不会虚构一次行动结束。

## 对外契约与依赖

- `TacticalPlaytestControllerV11`、`DeploymentSessionV11`、`BattleSnapshotV11`、`TacticalSaveV11` 的已有外部接口不变。
- `ruleset: 'unified-effects-v2'`、`schemaVersion: 11` 和现有战术存档版本保持不变。
- V11 内容资源 JSON 没有更改，`contentFingerprintV11` 对旧内容的值不变。
- Cocos 3.8.8 UI 与地图节点没有更改。本次只增加纯 TypeScript 战斗服务及其 Creator `.meta`。
- E5 中 `ReactionSchedulerV11` 仍保留独立的护卫、反击排序、次数扣减与 `afterDamageStep` 机制。

## 新增路径与测试

```text
assets/scripts/Battle/Engine/V11/
  conditions/ConditionEvaluator.ts
  effects/CombatEffectExecutor.ts
  effects/EffectDurationScheduler.ts
  triggers/CombatTimingRegistry.ts
  triggers/TriggerDefinitionIndex.ts
  triggers/EffectTriggerResolver.ts

tests/
  run-v11-e0e4-tests.ts
  fixtures/v11-e0-combat-golden.json
  test_v11_e0e4_architecture.py
```

所有新脚本及目录均带 Creator 3.8.8 `.meta` 文件。新模块在 V11 的 `index.ts` 中公开导出。

复现：

```bash
cd RavenholdtCocosProject
bash tests/run-v11-tactical-next-regression.sh
```

本次通过：核心与 UI TypeScript 编译；历史 V11 核心 551 项、地图状态 918 项、现版 UI mock 94 项、9 组地图/UI 几何快照 852 条记录一致、新 E0–E4 31 项断言、Python 资源／结构共 24 项。Creator 编辑器／Android／iOS 运行时尚待实际设备验证。

## 下一阶段（E5–E7）实施边界

E5：只迁移反应的共享触发发现与效果原语，护卫／反击窗口顺序和次数规则保持独立；必须做权威事件顺序对比。

E6：逐步将死亡、击杀、地形等事件纳入显式的阶段策略，不能把死亡后特许执行统一设成普通存活检查。

E7：引入新的触发时机生产者、数据 schema、时机能力限制与性能测量，增加大型状态集合测试。**在新增机制之前，不得仅因目录支持新 ID 就开始在内容包中配置未实现的新时机。**
