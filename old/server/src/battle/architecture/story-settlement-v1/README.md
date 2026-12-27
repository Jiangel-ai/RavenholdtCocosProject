# A02-02 主线权威结算候选（仅隔离本地测试）

基线 INTEGRATED-001 + A08-01 + A06-02。新增独立主线结算监听器；A02 无奖励验收及 A05 工坊发布验收入口保持无奖励。禁止将此服务暴露公网，禁止挂载真实玩家或任何已有验收数据库。

## 启动

先为对应地区设置 `RH_CN_AUTH_SECRET`、`RH_CN_PHONE_SECRET`、`RH_CN_ENCRYPTION_SECRET`（海外为 `RH_GLOBAL_*`）；每项使用不同的至少 32 字节的秘密，不将密钥写入工程。创建独立私有目录，使用全新数据库文件。示例（PowerShell，替换为实际绝对路径）：

```powershell
python -B -m server.src.online.realm_server --region cn --db C:/private/rh-story-cn.sqlite --port 8761 --test-auth --story-settlement-preview
```

海外用 `--region global`、独立数据库及端口。已有候选数据库重启须使用同一地区、密钥、版本和模式。首次初始化被中断时，如果绑定存在但缺表，工具拒绝继续；保留故障副本，重新创建空测试库，不执行自动补救或生产迁移。

## 接入

使用现有 A01 本地开发测试登录及 bootstrap 接口；所有游戏请求使用 Authorization Bearer 和 X-RH-Realm。新前缀 `/v1/preview/story-settlement-v1/battle`；`GET progress` 返回 stateRevision、activeNodeId、clearedNodeIds、accountProgress、availableScenarios、nextContentReady。`entry/action/active/presentation-sync/settle/forfeit` 复用 A02 的请求合同。进场必须携带 `expectedRevision`；操作、结算使用 `expectedStep`。同一请求超时重试时保存原 requestId 和原请求体。已经结算的会话换新 requestId 会被拒绝；可通过 progress 查看最新状态。旧无奖励路由不会在本监听器开放。

0-1/0-2 使用 A02 固定内容及固定剧情单位，不将这些单位当作账号英雄。0-2 需要 0-1 首通；首通推进 0-2 / 1-1，1-1 尚未具备权威战斗内容，不开放该关入场。已通关节点可重复挑战，且不会倒退当前进度。A08 候选胜利首通100、重复20、失败/平局0账号经验，放弃不发奖，不结算首通。账号等级沿用原有 100*当前等级经验要求。

## 事务与审批

- 使用 A02 重放验证结果，服务器发出的票据固定内容、运行时及 A08 policyId。A08 数据漂移导致结算失败，不自动重定价；已有 A05 历史版本仍只支持无奖励验收。
- 复用 `dev113_account_story_xp`（仅此独立候选库）、`player_story_clear`、`player_progress`、`player_state_head`、战斗会话及回执。新增 `rh_story_candidate_binding` 与 `rh_story_candidate_receipt`；后者唯一 session_id，并有每玩家每节点首通唯一索引。账号经验、首通、进度、唯一回执、战斗状态及请求回执处于同一个 SQLite 外层事务，版本只增一次。
- A08 的 `assetLines=[]`、`heroXp=null`。本任务不产生资产或英雄奖励、不调用旧直接发奖逻辑，不向 A06 发送空交易。未来获批的非空奖励须扩展正式原子批次接口并以 `AssetLedger.apply_in_txn` 和 A06 英雄成长接口组成同一事务，协调唯一状态版本，不能把本候选函数当成正式通用发奖服务。本实现遇到非空规则直接拒绝。
- 全程不开放阵法、绝学替换、形态切换、追击，不变更引擎或内容归档。
- A01 审核 realm_server.py 共享改动，A00 登记新增文件及候选任务，A08 审批正式经济规则，A01/A06/A02 另行评审生产数据迁移与跨内容版本的共用账号状态。客户端尚未连接此接口。生产数据库、真实奖励、跨版本主线资产结算及正式发布不在本次范围。

## 验证

```sh
python -B -m unittest server.src.battle.test_story_settlement_v1 -v
python -B -m server.src.battle.runtime_v1 verify
python -B tools/launch-management/manage.py ledger
```

## 回滚

先停止此独立监听器，备份其数据库并记录对应版本。恢复两处被修改文件的原哈希版本，移出本任务新增源码及文档；不要将候选库交给旧无奖励监听器或生产服务。无需也不应删除已有历史运行时或原图。真实玩家数据不参与本次试验。
