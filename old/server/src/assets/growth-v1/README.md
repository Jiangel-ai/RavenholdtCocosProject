# A06-02 英雄成长与装备权威事务（本地候选）

基线 INTEGRATED-001 + A08-01。覆盖补丁不安装数据库、不自动发放资产、不开放 HTTP。仅在显式启用测试认证的 A01 RealmService + A06 AssetLedger 上实例化；仍禁止未迁移的旧玩法写入器。使用可信测试账号，不对真实玩家库执行。A08 审计源必须验证成功。

## 接口与使用

```python
from server.src.assets.growth import GrowthService
# ledger: 已安装的 A06 AssetLedger；可信调用者提供目录及测试身份
# account_id: 服务端从验证后的会话取得，不能来自客户端 body
growth = GrowthService(ledger)
growth.install() # 增量表，无初始发放，重复安装不增 revision
state = growth.snapshot(account_id)
# request_id 必须为 canonical UUID，重试沿用原请求参数
result = growth.apply(account_id, request_id=request_id,
    expected_revision=state['stateRevision'],
    command={'type':'useEssence','heroId':owned_hero_uuid,'count':1})
```

| 命令 | 字段（除 type） | 规则 |
|---|---|---|
| useEssence | heroId, count | 现有烬魂精露·大，每个100XP，正整数，等级上限65，溢出经验丢弃；满级不扣药 |
| ascend | heroId | 仅既有洛恩3→4、4→5、5→6，英魂铭羽60/120/180；其余拒绝 |
| equip | equipmentId, heroId | 实例归属、职业、栏位、已实现品质校验；同栏冲突自动卸下，双手与副手冲突，跨英雄须先卸下 |
| unequip | equipmentId | 仅已穿戴实例 |
| enhance | equipmentId | 已实现装备统计、品质上限和非空正整数成本校验；默认不可用 |

英雄初始星级沿用 A06-01 / 既有服务默认 1 星。既有离线演示的3星种子不迁入；没有擅自批准1→2、2→3成本。用户已确认英雄主要通过召唤积攒专属碎片解锁；该成长模块不负责召唤，召唤见 `server/src/assets/gacha-v1/`，其概率、门槛、碎片升星成本仍待A08/A06审批。装备仅开放已实现数值的传说单手剑、小圆盾、长弓的测试操作；其他品质/模板保留但拒绝穿戴及强化。现有+16上限与历史+18提案差异仍待确认。

强化成本仅能在可信测试代码显式传给 `GrowthService(ledger, enhancement_costs={(templateId, quality, currentLevel): {itemId: positiveQuantity}})`，必须属于 A08 已登记背包道具且在可信目录中；不接受客户端输入、不提供默认成本，不将测试里的经验药剂当正式强化材料。具体费用、掉落与获取待 A08 审批。

## 数据与原子性

沿用 `player_hero.level`、`player_hero_global.star/experience`；已有其他扩展字段保留。增量 `rh_equipment_growth` 存放实例强化和穿戴归属，旧 `rh_owned_equipment` 的等级/强化约束保持不变，不进行破坏性改表。`AssetLedger.snapshot()` 在扩展存在时返回实际强化及穿戴字段；旧版本读取器未安装时保持原格式。已穿戴装备禁止 `equipmentSpend`，另有数据库触发器阻止直接消耗。`rh_growth_receipt` 保留变化前后、请求、来源、策略、成本交易号与回执。消费继续通过 A06 账本。每次成长命令仅增一次既有玩家 revision，内层 savepoint 保证成长、扣除、回执一并回滚；原请求重试返回原结果，改参数拒绝，旧 revision 拒绝。没有自动发奖、自动发装备、发碎片或修改技能、阵法、绝学、形态、追击。

## A02 / A03 联动边界

`apply_in_txn(db, account_id, ...)` 仅供持有本区写事务的可信业务调用。
`award_xp_in_txn(db, account_id, request_id=..., expected_revision=..., hero_id=..., amount=..., source_ref=...)` 为后续 A02 验证结果后的单英雄奖励入口。来源键必须由服务端稳定确定（例如战斗会话+英雄实例），不准将客户端提交的经验或来源直接转传；同一来源拒绝第二笔。当前不接入 A02/A05 预览奖励。每次调用增加一次 revision，多英雄及账号经验、战斗奖励、剧情结算仍须由 A02/A06 联审统一批次协调，不能逐次调用后声称整场只增加一次 revision。若需组合外层事务，外层必须回滚所有失败的业务操作。已存在 active battle_session 时拒绝成长变更；远征、伤势、疲劳中的英雄也保守锁定。跨 A05 独立候选数据库的锁定尚未联动。

A03 后续使用 GrowthService.snapshot 中英雄及装备实例、四维数值，不使用旧 hero_roster 的空 equipment_json 作为正式穿戴读模型。没有改客户端/UI/战斗组装器。真实战斗加载、技能、突破、完整属性组装、账号经验、认证 HTTP、正式奖励仍待后续任务。

## 安装/恢复与测试

```sh
python -B -m unittest server.src.assets.test_growth -v
```

24项新增测试，另有77项经济、资产、账号、区服和恢复回归通过。A01 恢复工具实际备份及恢复成长状态、成本及回执通过，但 A01 静态 MySQL 提案审计尚未登记新增两张表；待 A01/A00 统一迁移合同和验收，不能直接生产切换。全 A02 回归前5项通过，四种 HTTP 组合测试执行超时，剩余未验证。原发布阻断项依旧保留。
