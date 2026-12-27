# A03-04 联网要塞与养成导航（开发候选）

基于 INTEGRATED-001 及累计补丁至 A05-02-R1。只扩展 `GameLauncher.onlineStoryPreview` 验收大厅；正式 Fortress 美术场景、离线工坊、正式启动路径不变。无新数据库表、无资产发放入口、无战斗/经济数值变更；阵法、绝学替换、形态切换冻结，追击禁用。自由编队尚无权威业务合同，保持关闭。

## 启动
使用 A07-01-R1 的联合服务器（详见 `server/src/fortress/story-fortress-v1/README.md`）。生成 A05 奖励文件及联合清单，沿用地区密钥；例如（占位符必须替换）：

```powershell
python -B -m server.src.online.realm_server --region cn --db C:/private/rh-a03-04-cn.sqlite --port 8761 --test-auth --story-settlement-preview --story-reward-file C:/private/<REWARD_SHA>.json --story-reward-sha <REWARD_SHA> --story-fortress-file C:/private/joint.json --story-fortress-sha <JOINT_SHA> --story-preview-origin http://localhost:7456
```

仅使用独立新联合库或已绑定完全相同清单的联合库。Creator Fortress 场景的 GameLauncher 启用默认关闭的 `onlineStoryPreview`。显式测试身份登录，点击「联网要塞」；首次胜利0-1前显示锁定提示。解锁后可切换建筑、施工／研究队列及科技；每页4条。可查看五种当前余额、下一等级费用、施工状态、科技效果，申请升级/研发、收取资源、领取已完工建筑、一键收取及二次确认取消。刷新是只读，不隐式收取；剩余秒数及取消返还率以快照时刻为准，实际结算以服务器当前时刻为准。科技研究到期显示生效，实际持久化由原权威写入路径完成。客户端仅做展示和少量余额/前置提示，服务器仍负责所有条件及价格校验。可以返回主线大厅、打开养成或继续主线。新账号不会自动获得英雄；自由编队、未定价强化仍关闭。

## API 与请求恢复
新增只读 `GET /v1/preview/story-fortress-v1/snapshot`，仅联合候选监听器允许；返回同一 SQLite 读事务内的身份、地区、联合清单 SHA、状态版本、内容版本、服务器时钟、锁定状态、建筑与科技目录及现有要塞投影；未解锁时 snapshot=null。保留原六个要塞写接口与事务。所有写意图先持久化请求编号、期望状态版本、内容版本及命令，随后发送；明确的原请求回执或确认的提交前拒绝清空队列，响应丢失、异常/不明结果继续保留；重新登录同一身份、打开要塞并点「恢复待确认操作」。存储按地址、地区、playerId、profileCreatedAt、清单SHA、内容版本隔离，不保存令牌。单窗口验收，不提供跨标签页锁；服务端幂等/版本仍是最终保护。遇到损坏/被外部修改的待确认队列时拒绝继续，不自动删除。不允许任意指定账号、资源或时钟。

## 验证
```powershell
tsc -p tests/tsconfig.view.json
tsc -p tests/tsconfig.view-run.json
python -B -m unittest tests.test_a03_fortress_preview -v
python -B -m unittest server.src.fortress.test_story_fortress_v1 server.src.fortress.test_economy_bridge tests.test_a03_growth_preview tests.test_p1b2_fortress -v
```
四项专项及47项关联回归通过。0-1真实权威HTTP、取消及丢失升级响应恢复、重登后领取完工、生产、一键收取、养成导航通过；研发专项使用合成首通及可信资助，再通过真实升级事务到Lv.5，经视图提交研发；推进测试服务器时钟并重新登录后验证生效。未解锁科技的拒绝也通过。使用系统TS5.8.3及Cocos运行时桩，非Creator真实画面或手机测试。服务器原生时钟及正式数值未修改。原资源缺失、旧剧情合同、重击特效及全量门禁等阻断继续保留。A00/A01跨所有权文件待合并审核。
