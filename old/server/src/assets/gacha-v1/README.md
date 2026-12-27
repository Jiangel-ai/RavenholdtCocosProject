# A06-04 英雄召唤与专属碎片（本地测试候选）

状态：`candidate_local_test_only`；`productionEnabled=false`。本目录实现英雄召唤的权威事务骨架，不代表抽卡商业化或正式概率已批准。

## 已实现范围

- 仅使用当前已有的四个英雄成长模板：`lorn`、`kai`、`veil`、`elia`。28名已审核角色是视觉资源目录，不等于28个已批准的英雄成长模板。
- 服务器端使用 `secrets.randbelow` 进行加权抽取；客户端只能提交池ID、抽取次数、请求UUID及预期玩家版本，不能提交英雄ID、随机种子或抽取结果。
- 每次抽取增加该英雄专属碎片。未拥有英雄达到测试策略门槛时，通过A06 `AssetLedger.apply_in_txn` 创建一个永久英雄实例；重复抽到已拥有英雄只增加碎片，不重复创建英雄。
- 单抽和十连均在同一事务中完成：测试凭证扣除、碎片变化、永久英雄解锁、玩家版本递增、资产回执、召唤回执及逐抽历史一并提交或回滚。
- 同请求同参数重试返回原回执；相同请求ID改变参数拒绝。支持按请求ID恢复回执。
- 正在进行权威战斗时禁止发起新召唤。已完成召唤的回执重试仍可恢复。
- 区服、奖励候选、联合清单、召唤策略和A06目录均写入数据库绑定；跨区/跨策略/跨版本打开会拒绝。

## 当前测试池（不是正式数值）

`data/test-pool.json` 被源码清单及托管发布候选哈希固定。当前仅供本地测试：

| 项目 | 测试值 | 正式状态 |
|---|---:|---|
| 测试召唤凭证 | `rh.test.gacha_ticket` | 不可用于正式服 |
| 单抽成本 | 1张 | 未批准 |
| 十连成本 | 10张 | 未批准 |
| 每抽碎片 | 10枚 | 未批准 |
| 解锁门槛 | 30枚 | 未批准 |
| 四名英雄权重 | 各25% | 未批准 |
| 保底 | 无 | 未设计/未批准 |
| 直接掉落完整英雄 | 否 | 正式方案待定 |

测试池不会自动赠送召唤凭证。测试凭证只能由可信测试夹具写入，不存在客户端自助发放接口。

碎片余额在解锁后继续保留，作为后续成长设计的候选库存；本轮不把它自动兑换为星级，也不改变现有洛恩升星成本。所有英雄的升星碎片成本、星级门槛及重复转化比例仍需A08/A06另行批准。

## HTTP候选接口

仅在显式绑定的国内/海外 `local-test` 联合剧情/要塞候选监听器中注册：

- `GET /v1/preview/gacha-v1/catalog`
- `GET /v1/preview/gacha-v1/snapshot`
- `POST /v1/preview/gacha-v1/draw`
- `POST /v1/preview/gacha-v1/receipt`

所有接口要求A01已验证Bearer会话、正确 `X-RH-Realm`，托管监听器还要求正确 `X-RH-Deployment`。不提供生产监听器，不提供支付或商城接口。

## 存储

- `rh_gacha_binding`：区服、奖励SHA、联合清单SHA、策略ID/SHA、A06目录版本及生产关闭标志。
- `rh_hero_fragment_balance`：玩家/英雄模板维度的专属碎片余额。
- `rh_gacha_receipt`：请求幂等及A06资产交易回执关联。
- `rh_gacha_history`：逐抽英雄、服务端roll值、碎片增量/余额、解锁结果及实例ID。
- `player_item`：测试召唤凭证余额，仍由统一A06资产账本扣除。
- `player_hero` / `player_hero_global`：解锁后永久英雄实例及初始成长状态。

## 测试

```sh
python -B -m unittest server.src.assets.test_gacha -v
python -B -m unittest server.src.fortress.test_story_fortress_v1 -v
```

以上为本地SQLite及真实loopback HTTP候选测试，不代表MySQL、生产环境、Creator UI、手机实机或正式商业化验收。
