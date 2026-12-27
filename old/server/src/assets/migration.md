# A06-01｜数据迁移与业务切换方案（待 A00/A01/A02/A07/A08 审批）

## 实际工程源与所有权

| 当前对象 | 真实读取/写入位置 | 迁移策略 |
|---|---|---|
| 玩家 ID/revision | `server/src/db/p1a_sqlite.sql`；`online/service.py` | 复用；不另建账号或 revision |
| 背包 | `player_item`；`online/service.py::_get_state`；`online/battle_repo.py::_credit` | 不复制、不重发历史资产；停旧写入后，以现有数量作为起点；后续奖励进入统一 ledger |
| 英雄 | `player_hero`、`player_hero_global`；`online/service.py::hero_roster`、`online/battle_repo.py::_credit_hero_xp`、`online/dev113_training_repo.py` | 保留原实例 ID、等级及成长；A06-02 负责成长写入与技能/装备迁移，不能以 heroGrant 方式重新发放旧英雄 |
| 旧装备 | `dev113p_equipment`（验收专用）、`player_hero_global.equipment_json`（旧表示）、`HeroState/EquipmentCatalogRH.ts` | 不直接复制或合并；先判定所有权、重复实例、已穿戴位置、已批准品质和增强等级；本模块发现非空旧装备即拒绝 |
| 要塞资源 | `fortress_resource`、`resource_ledger`、`fortress_storage_cap`；`online/fortress_repo.py::_persist`、`online/battle_repo.py::_credit` | 保留现行容量/生产/资源流水规则，A07/A06 同审统一适配；禁止将相同余额另建为 player_item，防重复结算；本轮不改这些写入 |
| 战斗结算 | `online/battle_repo.py`、`online/dev113_repo.py`、`online/dev113_training_repo.py` | A02 冻结权威运行时后，把最终胜负/奖励/剧情进度与资产批次放入同一服务端事务。已有战斗 receipt 必须纳入迁移的重复发奖检查 |
| 临时背包 | `Inventory/ScopedInventory.ts`、`Inventory/ExpeditionSave.ts` | 不自动导入账号；远征/队伍/单位库存与账号隔离，未来 A09 审批边界 |

## 迁移步骤（正式环境尚未实现）

1. A00 登记本目录所有权及接口；A01 确认生产 SQL 方言、事务隔离、锁顺序、唯一键约束、schema 版本与备份恢复策略。两区分别操作；禁止跨区重标数据库。先冻结旧写入路径、支付回调及运营发奖，处理未决命令。
2. 在各区独立脱敏副本上，扫描 `player_item` 的非整数/负余额/安全整数溢出、重复 ID、孤儿行，核查英雄实例所有权及装备重复/内嵌表示，记录现行 revision 与旧发奖收据。任何异常需人工批准纠正，不静默补发。给所有既存资产生成只读期初对账记录（未来迁移脚本任务），不把期初余额再执行 grant。
3. 显式迁移新增表；本轮 `install()` 只适用于本地 A01 参考库，安装在同一事务执行 DDL，完整 schema 复验，拒绝部分表及非空旧装备。旧余额原地保留、不增加 revision；现有旧历史流水不会伪造为新回执。
4. A02/A07/A06-02 完成全部正式写入路径的统一接入及迁移历史发奖防重。业务标识从权威票据、支付订单、邮件或任务唯一事件导出，支付/全局发放还需要独立全局去重表。必须证明旧接口不能再绕开 ledger。当前只靠本地候选不挂载 legacy repo 的保护，不能防其他程序/DBA 直接写库。
5. 对账核对每个玩家的期初 + 新流水 = 当前余额，装备 UUID、英雄 UUID 与原归属一致，抽查交易和业务结算原子性；在真实候选数据库做并发、断线、异常、备份恢复演练。A14/A01 验收后再打开正式流量。新账本审计及期初对账自动化属于后续任务，不宣称已完成。

## 回滚边界

代码尚未启用时，可撤回新增模块而不改变旧表；不要删除实际已产生交易的表。正式启用后不得简单回滚至旧程序继续发奖；先停止写入，核实备份与新账本差额，保留交易、旧收据、业务事件关联，使用经审批的正向修复或反向事务；不得重用请求 ID、删除账本、用跨区备份覆盖或通过 SQL 直接清零。生产故障恢复及退款冲正尚未实装。

## 各 Agent 下一步

- A01：评审身份上下文、错误码映射、正式事务及迁移设施；不把 SQLite 测试端口暴露生产。
- A08：批准物品/货币分类、英雄/装备目录、唯一性和奖励/消耗规则，不使用 `test.*` 配置。
- A02：提供可信结算事件与版本、旧收据映射，按 `apply_in_txn` 统一业务结算；先完成运行时指纹问题。
- A07：设计要塞 cap/资源 ledger 的原子适配，保持原产出规则。
- A06-02/03：成长、穿戴、强化、英雄快照和全路径接入；未获审批不自动补发技能或切换旧装备。
- A05/A03：待合同冻结后制作数据配置工具及只读背包/回执 UI；不提供客户端直接发奖能力。
