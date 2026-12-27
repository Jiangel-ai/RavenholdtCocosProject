# A06-01｜统一资产事务（本地测试候选）

基于 `RH-DEV1220-P05-A00-G0-001` + A00/A13 + A04-01 + A01-01 补丁。此目录为新增、未接入 HTTP 或正式生产启动的内部 Python 业务模块。A00 尚未接受基线；A01-01 也尚未正式合并。先在副本执行测试，待 A00/A01/A06/A08 会审合同后合并。本模块不承诺旧线上玩法已迁移，不是正式资产系统上线批准。

## 入口

- `ledger.py`: `Catalog`（可信服务端版本化目录）、`AssetLedger`（安装、读、写、回执查询）。
- `test_ledger.py`: 临时双地区 SQLite 库测试，不读取真实玩家库。
- `contract.json`: 机器可读候选合同，供 A02/A05/A07/A08 等会审。
- `migration.md`: 现有数据归属及后续切换、对账、回滚门禁。
- `handoff.json`: 写入范围、校验哈希、任务与依赖交接。

```sh
python -m unittest server.src.assets.test_ledger -v
python -m unittest server.src.online.test_realm_boundary -v
python -m unittest discover -s tests -p 'test_online*.py' -q
python -m unittest discover -s tests -p 'test_p1b2*.py' -q
tsc -p tests/tsconfig.core.json
python -m unittest tests.test_global_hero_roster -q
```

## 服务端接口

使用 A01 的 `RealmService`，先完成原 `setup` 与账号 `bootstrap`，显式构造服务端目录和 `AssetLedger`，然后 `install()`。无需执行旧 DDL 修改；安装重复执行不会发放资产或增加 revision。只能本地测试，不可对外开放。`Catalog` 必须由调用方注入批准版本，不提供正式默认目录和初始资源；下面例子仅用于隔离测试，**不是策划批准的物品发放/消耗数值，也不定义英雄召唤池、概率、门槛或付费规则**。英雄碎片召唤方向见下方 A06-04。

```python
from uuid import uuid4
from server.src.assets.ledger import AssetLedger, Catalog

catalog = Catalog('test-v1', {'test.material': 'item'}, {'lorn'},
                  {'rh.equipment.sword_1h': {'legendary'}})
ledger = AssetLedger(realm_service, catalog)  # 已初始化的 A01 本地测试服务
ledger.install()
account_id = realm_service.verify_access(access_token)  # 服务端验证，不接受 body 的 accountId
state = ledger.snapshot(account_id)
# 下列 ID、内容版本、奖励及发放资格均由业务服务端确定，非玩家请求参数。
# request_id/source_ref 在调用之前持久化，重试继续使用同一 ID 和原参数。
receipt = ledger.apply(account_id, operation='test.settle', request_id=str(uuid4()),
    source='test.battle', source_ref='test-session-001', reason='test.reward',
    content_version='test-v1', expected_revision=state['stateRevision'],
    lines=[{'kind':'stack', 'templateId':'test.material', 'delta':3}])
```

正式联动采用 `apply_in_txn(db, account_id, ...)`，必须由 `RealmService.txn()` 外层 BEGIN IMMEDIATE 持有同一个本区数据库。业务方先检查身份、资格、关卡/订单最终状态、内容版本和固定奖励，再与结算状态一起提交；不要先单独 `apply()` 再修改剧情进度。函数内 savepoint 保证本批次失败不留下部分资产；外层调用方仍须正确回滚业务状态。禁止在事务内调用短信、支付或外部网络。生产事务与 outbox 由 A01-03 继续实现。

## 合同语义

| 类型 | 储存 | 变更 |
|---|---|---|
| stack | 既有 `player_item` | 有符号整数 delta，正为发放、负为扣除；同一批次同一 ID 只能一行；item/currency 分类由目录决定 |
| heroGrant | 既有 `player_hero` | 服务端生成 UUID 实例，等级 1；不自动赋予技能/星级/XP/突破，也不将外观 ID 当英雄 |
| equipmentGrant | 新 `rh_owned_equipment` | UUID，明确批准品质，1级、强化0；暂时只支持未穿戴的新装备 |
| equipmentSpend | 同上 | 按归属和模板消费单一实例，保留 consumed_at 墓碑，不物理删除 |

现有英雄扩展表不由本模块写入；当前 `hero_roster` 的缺省读取行为保持原样。英雄重复获取政策、技能、品质数值、强化和穿戴、英雄经验及要塞资源上限仍需审批，不能从测试目录推导正式规则。所有永久资产最终必须统一，但本轮只覆盖上述四类变更。未支持物品批次号细分、锁定、装备转移、英雄删除、退款反向流水以及付款事件全局唯一性。交易 UUID 即本次原子批次 ID；后续批次业务应引用它。

- 一批最多100条，非零整数数量及余额上限 `2^53-1`，与 TS 安全整数兼容；拒绝浮点、布尔值、负余额、溢出和重复 stack/实例扣除行。ID 为受限 ASCII 标识，最多128字符；requestId 为标准小写 UUID；revision 为正十进制字符串。
- 唯一请求 `(realm, player, operation, requestId)`：数据库天然按 realm 隔离。同键原始规范化参数（包括 expectedRevision、顺序、来源、原因、版本）返回旧回执；同键改参数拒绝。先查回执，再校验当前 revision/catalog；故成功重试不因后续成长或目录切换失效。失败不记录成功回执，调用方只可在确认失败后重新构造命令。
- 独立业务唯一键 `(realm, player, source, sourceRef)`：即使改 requestId/operation，同一来源事件也不再发放。冲突后通过 `receipt_for_source()` 获取已提交回执。业务事件 ID 必须服务端固定生成；例如按关卡首通节点、可重复战斗会话、邮件领取事件区别；具体奖励规则由 A08/A04 批准。不同账号的同一支付订单/全局事件去重需业务方额外保证，不能依赖此玩家级键。
- 一次成功批次递增现有 `player_state_head.revision` 一次；流水含 before/after、delta、实例 ID、原因、来源、版本、服务器 UTC 毫秒、回执编号。receipt 返回历史结果而不是当前余额；界面刷新使用 snapshot。查询仅从已认证账号解析玩家 ID。跨区、跨账号和错误事务连接拒绝或返回不存在。
- 内部 `ServiceError` 字符串错误码供 A01 API 映射候选；没有公开 grant/spend 路由，不接收玩家提交的奖励清单。服务端函数本身不判断某个关卡是否打完/是否付费；这是可信业务调用者的责任，不可直接把客户端 JSON 转传。

## 验收证据

16 项资产专项、9 项地区隔离、14 项账号/HTTP、19 项要塞/联网、4 项旧英雄成长测试通过，共62项 Python 测试；核心 TS 编译通过。旧英雄成长测试第一次以 discovery 调用因相对 import 失败，改为模块调用后发现缺少生成的 Node 适配器，执行 core TS 编译后 4 项均通过。未更改旧测试。测试验证临时 SQLite、不是正式 MySQL 或云部署；尚未执行 Creator 真机、正式发布门禁和真实玩家存档迁移。


## A06-04 英雄召唤与专属碎片（本地测试候选）

`gacha.py` / `gacha_preview.py` 提供仅供显式本地测试联合候选使用的英雄碎片召唤服务。只接入当前四名英雄成长模板，使用 A06 统一资产账本扣除测试召唤凭证；每抽产出英雄专属碎片，达到测试门槛时通过 `heroGrant` 创建永久英雄。十连在同一事务中完成，玩家版本只递增一次，保留逐抽历史及幂等回执。

测试策略固定在 `gacha-v1/data/test-pool.json`，无保底、无直接英雄掉落；所有概率、成本和碎片数量均为未批准测试参数。生产禁用，真实支付、正式池子、升星碎片成本与A08/A11审批分离。详见 `gacha-v1/README.md`。
