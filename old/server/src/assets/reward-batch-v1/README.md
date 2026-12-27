# A06-03 · 多资产与多英雄经验原子批次（开发候选）

适用基线 INTEGRATED-001，依次安装 A08-01、A06-02、A02-02、A03-01、A03-02、A04-02。此补丁不自动初始化数据库、不配置正式奖励、不开放 HTTP 写入接口，不改变旧无奖励测试服及正常 A02-02 结算的空资产策略。

## 事务接入

`RewardBatch(growth, fixture_policy_id='a06-fixture-…')` 仅用于明确隔离的 A02-02 本地测试数据库，依赖已验证的 A08 目录及 A01 地区绑定。`install()` 先检查数据库用途、地区、测试认证及外键开启，再安装 A06 表与新增批次表；不会发放资产。禁止将其接入真实账号库或旧 A02/A05 无奖励验收库。通常不必调用 install，现有监听器不实例化本模块。

在 `StorySettlementPreview._commit_settlement_revision` 内部接入点，A02 已验证身份、票据、权威重放、胜负、首次通关资格，已写入账号经验和剧情进度但尚未提交。隔离测试代码可以用下述入口代替（不是追加）现有 revision 增量：

```python
batch.apply_victory_in_txn(db, account_id,
    session_id=verified_session_uuid,
    expected_revision=server_revision_before_settlement,
    outcome=verified_outcome,
    asset_lines=trusted_fixture_asset_lines,
    hero_xp=trusted_fixture_owned_hero_awards)
```

- `db` 必须为同一区域 `RealmService.txn()` 的外层写事务。调用者必须传播错误并整体回滚。不得直接从客户端 JSON 转发任何参数，包括结果、经验、资产、来源、英雄实例、版本和首通标志。
- `asset_lines` 沿用 A06-01 的 `stack`（正整数增量）及 `equipmentGrant`（每条独立装备实例），最多 100 条；只允许 A08 已登记的测试背包物品与具备已实现数值的装备品质。不允许发英雄、扣资产、要塞金币/资源、未注册货币、测试代币、未配置装备。重复 stack ID 拒绝；重复装备模板合法、实例 UUID 不同。
- `hero_xp` 为 `[{"heroId": "<owned instance UUID>", "amount": positiveInt}]`，最多 28 个不同英雄，按实例 ID 规范化排序。拒绝未拥有、疲劳/远征/伤势锁定、未配置模板；使用原经验曲线及满级溢出规则。至少一种奖励非空。普通成长接口仍保留战中锁定。
- 现有固定剧情角色并不等于玩家长期持有英雄。正式参加战斗的实例映射、奖励资格、首通预算、掉落、版本锁定策略仍须 A02/A06/A08 审核；模块不独立证明胜利或参加资格，也不会将 A08 的空计划自动变成非空。仅真实权威结果的可信调用者可在此接入。示例金额只存在测试代码中。

## 状态版本与回执

有资产时由原 `AssetLedger.apply_in_txn` 更新唯一一次 `player_state_head.revision`；纯英雄经验时由批次模块更新。英雄经验复用原成长计算及写入函数，不调用会额外增加版本的单英雄入口。每个英雄写 `rh_growth_receipt`，来源 `growth.xp`、sourceRef `sessionId:heroId`，UUIDv5 子请求固定；资产回执来源 `story.battle`、sourceRef/sessionId/requestId 固定，操作 `reward.batch`。批次回执 `rh_reward_batch_receipt` 唯一 session_id，绑定原 A08 策略、fixture 策略、引擎/内容指纹、目录、成长策略及原始版本与奖励明细的摘要。相同规范化请求返回原回执，改参数拒绝。已经存在的旧来源回执拒绝重建；已完成的批次关闭整个规范化战斗来源，即使批次仅包含资产或仅包含 XP。旧可信业务必须遵守上述来源键，不能使用别的任意 source 绕过。

新增表对 `battle_session`、`player_profile`、`rh_asset_receipt` 有外键，同时对 `battle_settle_log` 和 `rh_story_candidate_receipt` 的会话键有延迟外键。A02 必须在同一外层事务写入两个结算记录，否则提交失败。内层 savepoint 保护全部资产和多英雄写入，即使调用者捕获异常；外层事务保护账号经验、剧情、战斗状态、请求缓存与批次。当前 SQLite 参考实现要求外键开启，不是生产数据库适配器。

正常 `StorySettlementPreview` 的新接入点默认只更新 revision 并返回 None，现有 HTTP 响应、账号经验、剧情和奖励关闭行为保持不变。`rewardBatch` 字段仅存在于显式注入测试接入点的结果；资产/英雄明细在该字段中，不映射到旧 credited/heroProgress 字段。未来 A03 要设计正式非空奖励显示及读取合同。

## 验收

```sh
python -B -m unittest server.src.assets.test_reward_batch -v
```

24 项专项包含真实 0-1 权威胜利后注入测试奖励、资产与英雄组合、全事务故障回滚、8 次并发重复整场结算、纯资产/纯 XP、无孤儿回执、来源冲突、地区/身份/版本、恢复副本复验。战败/平局及部分分支使用合成结果。另有 110 项旧回归通过（其中 9 项原 A02 结算）。完整正式门禁、A04-02-R1、真实参加英雄映射、A01 生产迁移、正式奖励配置及实机未完成。新增表需 A01 登记，A02 接入点及 A06/A08 策略需 A00 联审。原有冻结机制与资源未修改。
