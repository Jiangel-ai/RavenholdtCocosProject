# A03-03 · 联网英雄、装备、背包与奖励回执（候选）

## 安装与边界
基于 INTEGRATED-001 及后续全部补丁至 A08-02。使用覆盖补丁，不替换游戏资源、关卡、战斗规则、引擎归档、场景、正式经济数值或冻结机制。A01/A06 共享文件待合并审批。没有新数据库表。未启用正式英雄发放、装备强化成本、正式登录或生产网络。仅在 A06-03-R1 显式奖励候选监听器上开放养成 API；默认主线、无奖励及要塞监听器均不开放。仅开发身份；没有自动给新账号发英雄、道具或装备。

## 本地启动
在独立工程副本生成候选文件：

```powershell
python -B -m server.src.battle.economy_studio compile --draft server/src/battle/architecture/economy-studio/example-draft.json --out ../rh-reward-candidates
```

按 A01 配置地区密钥，使用新库或已经绑定同一奖励 SHA 的库：

```powershell
python -B -m server.src.online.realm_server --region cn --db C:/private/rh-a03-growth-cn.sqlite --port 8761 --test-auth --story-settlement-preview --story-reward-file C:/private/rh-reward-candidates/<SHA256>.json --story-reward-sha <SHA256> --story-preview-origin http://localhost:7456
```

路径、哈希、端口和 Origin 替换为真实值；海外使用独立库和密钥。Creator Fortress 场景 GameLauncher 勾选默认关闭的 `onlineStoryPreview`，浏览器预览，显式测试登录后选择「英雄／装备／背包」。新测试账号为空是预期行为；可使用已经有资产的同版本测试档。测试脚本的预置操作只存在于测试代码中，不是公开发放命令。

选择英雄页某实例，再选择装备页某实例。右侧按钮支持1/10个精露、已有规则的洛恩升星、穿戴及卸下。穿戴同栏可能自动替换；跨英雄转移需先卸下。未经批准的强化保持关闭。列表按5条分页，结算奖励明细按7条分页。只有实际到账的资产及成长回执会出现在结算页，未命中的概率项不显示为到账。经验／装备等实际属性不反向更改原固定剧情战斗角色。

## API
`GET /v1/preview/story-growth-v1/snapshot`: 同一个读事务返回 hero/equipment/items、实例标识、模板目录、价格开关、状态版本、战斗锁及身份/奖励版本信息。无写入和发放。未包含随机种子。

`POST /v1/preview/story-growth-v1/intent`: 必须带现有 Bearer、X-RH-Realm；只接受 `{requestId, expectedRevision, command}`。复用 A06 权威意图和原子回执。支持 useEssence、ascend、equip、unequip；enhance 在当前无价格策略下拒绝。禁止客户端指定身份、价格、经验数额、赠送物品、重置等级。战斗进行中拒绝新养成意图；已提交回执仍可重试。过期未清理的战斗需要先通过原战斗恢复入口处理。

## 请求恢复
先持久化非敏感意图，再发请求，校验原请求号、地区、策略、版本和操作类型后清除。网络/5xx/非可信响应保留原意图；明确4xx（400/404/409）拒绝清除原意图并刷新；认证失效重新登录。按 Origin、realm、playerId、profileCreatedAt、奖励 SHA 和养成策略隔离；不存令牌。请在同一浏览器预览窗口使用，localStorage 并非跨标签页分布式锁，服务端版本与事务仍是最终保护；不应同时开多个标签修改同一测试账号。退出后可用同身份重新登录，进入养成页点击恢复待确认操作。禁止直接删除待确认记录来重试。

## 验证
```powershell
tsc -p tests/tsconfig.view.json
tsc -p tests/tsconfig.view-run.json
python -B -m unittest tests.test_a03_growth_preview -v
```

本轮使用系统 TypeScript 5.8.3（工程锁定 5.8.2），4 个专项测试（真实 HTTP + 编译后视图运行时桩）、101 个基础回归、5 个选定回归通过。真实0-1通关及后续消耗/穿戴通过；升星使用明确测试预置3星实例，不是正式角色获取。未运行 Creator/手机实机、全量发布门禁或正式生产库，原阻断项保持。无正式角色图及新增素材。A07 主线与要塞共库仍待开发。
