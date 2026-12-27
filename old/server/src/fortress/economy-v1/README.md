# A07-01 要塞权威经济联动（本地候选）

基于 INTEGRATED-001 及 A08-01 至 A06-03-R1 的十个补丁。仅 local-test、独立地区数据库、显式 test-auth。现有要塞规则 `authority.py`、内容与 TS 源不修改。正常账号启动不会创建要塞、不会发放初始资源；不接通实际主线奖励库，不承诺正式要塞解锁条件。

## 本地使用（PowerShell）

先按 A01 说明配置地区的三种不同密钥（RH_CN_AUTH_SECRET、RH_CN_PHONE_SECRET、RH_CN_ENCRYPTION_SECRET，每种至少32字节；海外使用 RH_GLOBAL_*），将下列路径替换为私有目录下的新数据库绝对路径。测试档只允许 dev 身份。

```powershell
# 显式创建一级合成测试档；可去掉 --fund-first-upgrade 以获得零库存。
python -B -m server.src.fortress.economy_bridge seed --region cn --db C:/private/rh-a07-cn.sqlite --subject a07-demo --confirm-test-fixture --fund-first-upgrade
python -B -m server.src.online.realm_server --region cn --db C:/private/rh-a07-cn.sqlite --port 8761 --test-auth --fortress-economy-preview
# 对账建议在停服后的同一数据库运行；不修改余额、不自动修复。
python -B -m server.src.fortress.economy_bridge audit --region cn --db C:/private/rh-a07-cn.sqlite --subject a07-demo
```

`--fund-first-upgrade` 是人工明确指定的合成验收资助（引用 HL01 Lv2 的原始配置：建材120、灵魂结晶60、金币300），不是正式新手礼包。重复 seed 不会补发；错误会拒绝。当前 HTTP 监听器仅回环，未接入 Creator 浏览器 CORS 或手机实机，禁止公开暴露。使用原有 `/v1/dev/test-login` 与 `/v1/player/bootstrap`，所有业务请求携带 X-RH-Realm 和 Bearer token。

## 客户端只允许原有要塞业务

GET `/v1/fortress/catalog`、`/v1/fortress/snapshot`、`/v1/player/state`；POST `/v1/fortress/upgrade`、`/v1/fortress/upgrade/cancel`、`/v1/fortress/upgrade/claim`、`/v1/fortress/production/claim`、`/v1/fortress/tech/research`、`/v1/fortress/collect`。原有 requestId（规范小写 UUIDv4）、expectedRevision、expectedContentVersion、cmd。时间仅由服务端提供；拒绝客户端自定义时间或身份。重放保持旧业务结果，快照使用当前权威数据；状态版本冲突要求重新读取。服务端时间倒退时禁止成功的资源写入。正常收取规则、取消返还、科技研究、队列和生产公式不变（仓储上限是单次产出增量上限，并非库存总量上限）。

## 内部 A06 联动（无 HTTP 发奖）

`repo.ledger.apply` 或可信事务内 `apply_in_txn` 支持 `{'kind':'fortressResource','templateId':'gold','delta':300}`，五种资源仅存于 `fortress_resource`，不属于 `player_item`。可与 A08 已登记的背包道具、装备行混合；使用锁定 A08 catalog、账号归属、来源幂等及同一 `BEGIN IMMEDIATE`。由上游可信业务确定资格及数值，不能将此内部接口直通客户端。每个批次仅增加一次 player_state_head revision，有资源变化时 fortress.version 也仅增加一次，不推进生产游标。原有要塞命令仍走其资源流水和命令回执；批次中的每个资源行同时写资源流水与资产流水，`rh_fortress_asset_link` 通过延迟外键绑定资产行，脱离资产行不能单独提交。无自动批准转换规则、材料价格或资产来源。

## 校验与限制

`python -B -m unittest server.src.fortress.test_economy_bridge -v`。`reconcile` 逐资源检查从测试档初始余额零起的流水连续性、当前余额与跨账本链接，不自动修复。已有普通主线、奖励主线、旧要塞库不能自动合并或迁移，旧的资产与要塞写入保护仍保留。正式战斗产出要塞资源和正式初始档仍待配置与共同数据库设计；酒馆、锻造所、医疗、体力权益及生产环境待后续。新增两表需 A01 迁移审核。保持冻结阵法、绝学替换、形态切换及禁用追击；不改数值、内容、角色资源。原发布阻断继续有效。
