# A06-03-R1 — 显式主线奖励候选接入

仅用于 A01 local-test、显式 test-auth、回环监听器。无生产授权，无公共发奖或英雄创建 HTTP API。默认 A02/A03/A05 监听器保持原样。先覆盖 A05-02 后再覆盖本补丁。当前只接入 A02 默认锁定内容（0-1、0-2），不是任意工坊联合候选包的生产路由。

## 本机试验（PowerShell）

在工程根目录使用原 A01 地区环境变量（密钥见 server/src/online/architecture/README.md），生成一个候选文件：

```powershell
python -B -m server.src.battle.economy_studio compile --draft server/src/battle/architecture/economy-studio/example-draft.json --out ../rh-reward-candidates
# 将上一命令返回的完整文件路径和其 64 位十六进制文件名分别填入下列参数。
python -B -m server.src.online.realm_server --region cn --db C:/private/rh-a06-r1-cn.sqlite --port 8761 --test-auth --story-settlement-preview --story-reward-file C:/private/rh-reward-candidates/<SHA256>.json --story-reward-sha <SHA256> --story-preview-origin http://localhost:7456
```

将示例路径和 SHA 替换为实际值，数据库必须全新；文件名、文件实际摘要、A08 审计、A02 引擎及内容摘要均需匹配。可使用原 A03 开发入口测试，非空奖励返回字段 `rewardRelease` 和 `rewardBatch`，UI 尚未展示所有字段。默认测试登录不会自动授予拥有英雄，未拥有的剧情角色不领英雄经验。专项测试中的永久英雄通过可信 Python A06 ledger 测试操作预置，非正式英雄获取规则。请勿连接已有账号库或对公网开放。海外另建 global 库及独立端口、密钥。默认权威包的候选文件自身不含地区字段，可经操作员分别显式选择，但数据库强绑定地区和候选 SHA。

## 规则

- 仅显式允许表中四个固定角色位置：0-1 的 `rh.lorn` / `rh.elia`，0-2 的对应剧情变体。每个角色只映射当前玩家唯一已有的同模板英雄实例；未拥有则跳过，同模板多实例则拒绝入场。车夫及所有其他 NPC 无奖励资格。锁定时检查现有远征/伤病状态；结算再查归属和模板。拥有英雄的成长属性不注入固定剧情战斗。
- 每张票据固定候选 SHA、参战映射、服务器生成的 256-bit 随机种子。入场/恢复不会返回种子；客户端不能提交这三项。首通判定以同一结算事务的已有通关记录为准。随机算法复用 A05 的 SHA-256 拒绝采样，使用私有高熵种子，不使用客户端或可预测请求编号。事务回滚后重新计算得到相同抽取结果；回执只在提交后可见。每个池一次抽取，无保底；放弃/过期不发奖。失败和平局保存空抽取回执。
- 非空资产及英雄经验由 A06 RewardBatch 处理，保留原状态版本 +1、唯一来源及延迟外键保护。抽取记录包含候选摘要、阶段、池索引、资产行、英雄实例及经验。空奖励也保存结算抽取回执（主动放弃无抽取）。
- 数据库 `rh_story_reward_release_binding` 锁定地区及候选 SHA，`rh_story_reward_roll` 通过延迟外键关联主线回执及战斗结算。禁止在已有普通主线库启用或在已绑定库切换版本，禁止使用默认监听器打开该库。初始化中断留下不完整标记时拒绝重启；请用新隔离库或按 A01 恢复流程处理。保留旧库、旧候选文件与旧运行时，不能删除标记强制切换。多版本共用正式玩家进度仍未解决。
- 工坊候选中的强化成本在本监听器不启用；没有新的强化、资产或英雄获取接口。生产随机服务、密钥/备份隔离、数据库迁移、实际参战编队及非空奖励 UI 均待后续。不得修改冻结阵法、绝学替换、形态切换及禁用追击攻击机制。

## 测试

```powershell
python -B -m unittest server.src.battle.test_story_reward_release_v1 -v
```

专项中 0-1 走实际 HTTP + 5 条权威指令，0-2 走 17 条真实权威引擎指令（前置首通为合成胜利）；其余事务分支部分为合成结果。不能据此宣称生产或者 Creator 实机验收。
