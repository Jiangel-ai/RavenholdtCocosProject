# A02-01：联网战斗权威运行时（候选、仅本地验收）

开发基线：CLEAN-002 + A01-02 + A01-03。主线优先，未开展 PVP 或赛季。此补丁是待 A00/A01/A14 会审的候选；不等于批准正式运行时、线上内容、玩家永久奖励或生产部署。原 DEV131 归档、DEV1143 指纹、DEV133 基线、旧 replay 路径、工坊产物、剧情源和角色资产均保留。

## 1. 两套不同的版本合同

- `server/runtime-archives/a02-authority-v1.{json,zip}` 是新增不可变候选包，内含 60 个编译 JS、专用 runner 和实际 `story-battles.json` 原字节（共62项）。引擎 SHA 由不含内容文件的规范化路径→SHA-256 映射派生，不依赖操作系统路径分隔符；内容 SHA 单独固定。包本体、成员和当前 TS/runner/内容源均校验。构建使用锁定 TS 5.8.2；Node v22.16.0 验证；其他 Node 版本及 Windows 实机待验证。哈希不是签名，生产发布仍须 A05/A14 批准、签名、访问控制。
- `tools/runtime-archive.py verify` 仍验证 DEV131 的59个历史文件及其旧式指纹；两张历史主线已通过原始归档重放。严禁用新指纹替换旧票据、把旧日志自动当作新版本重放。当前 `tools/engineering/verify-runtime.py` 仍检查 DEV1143，在双回合变更的四个源文件处失败；A00/A14 审批新版本及更新正式门禁后才可关闭 BASE-02。本次只提供新候选验证入口。
- 新包启动时校验源和归档，将已验证内容载入内存；每次 replay 在独立临时目录执行原字节，测试编译产物被删除也不影响运行。活跃票据绑定引擎、内容、账号内容 release 及测试策略；不匹配拒绝继续，不能自动改价、换引擎或覆盖历史数据。历史操作员可显式使用已保存的 Runtime(archive, manifest) 与原始指令重放；不可使用未经验证的客户端快照。多版本线上路由和历史内容保留策略留待正式发布管线。

```sh
python -B -m server.src.battle.runtime_v1 verify
python -B tools/runtime-archive.py verify
# 可复现构建，必须指定新的空输出目录；不覆盖归档
python -B -m server.src.battle.runtime_v1 build --out ../rh-a02-rebuild
python -B -m unittest server.src.battle.test_authority_v1 -v
```

构建默认使用 `npm ci` 后的 `node_modules/typescript/bin/tsc`（必须5.8.2）；可用 `--compiler` 指向已核实的同版本编译器。不要把外部临时输出目录压进正式工程。此次两次独立构建的 zip 和 manifest 字节完全一致。

## 2. 地区验收入口

沿用 A01 规定的独立地区数据库、认证、密钥及 `X-RH-Realm` 头。默认不启用战斗。按 `server/src/online/architecture/README.md` 设置各地区独立密钥，使用新建的临时测试数据库（不要接玩家正式数据），同时显式指定 `--test-auth --battle-preview`：

```sh
python -B -m server.src.online.realm_server --region cn --db /absolute/private/cn-test.db --port 8877 --test-auth --battle-preview
python -B -m server.src.online.realm_server --region global --db /absolute/private/global-test.db --port 8878 --test-auth --battle-preview
```

Windows 使用相应绝对路径。仅 127.0.0.1、local-test、dev 身份可进入；正式邮箱/手机号身份本轮未开放。无 `--battle-preview` 时新增路由返回404。禁止暴露公网。初始化仅复用已有 P2 session/log 及 feed schema。旧 P2/DEV112/DEV113/训练端点不随此监听器开放。测试会话与真实业务禁止共享数据库；关闭预览之前应正常结束或放弃测试会话，不删除其他票据和历史日志。

前缀 `/v1/preview/authority-v1/battle`，各 POST 限定字段，拒绝客户端身份、状态、胜负、奖励、运行时、pack路径等覆盖。`Authorization: Bearer ...` + `X-RH-Realm: cn.local-test`（海外为 `global.local-test`）。先经 A01 dev 登录、bootstrap。所有 requestId 为新的 UUID v4；网络不确定时原请求完整重试，不更换 requestId；`expectedRevision`/`expectedStep` 由服务器返回值更新。`active` 用于重连，`presentation-sync` 从 cursor 恢复演出而不是相信客户端状态。各 API 字段见 contract.json。

实际内容为当前 0-1 / 0-2 离线工坊编译包，只允许固定剧情出阵。为了单关验收允许测试身份直接选择任一地图，不代表正式主线已经解锁；没有正式账号出阵、前置剧情授权、账号经验、首通奖励、任何物品或资源发放。两张真实关卡继承内容中的 alternating 默认值，阵营模式/敌我先手的四种组合使用测试进程中单独合成的临时配置验证，正式地图和脚本未改变。正式剧情 0-2 旧事件断言待 A04/制作人审批（BASE-03），本次没有恢复旧事件。

## 3. 一键结束阵营回合

新增意图 `{ "type": "endFaction" }`，只在 faction、玩家行动且有可行动角色时接受。优先结束当前锁定行动者，然后按确定性 unitId 顺序依次复用现有 `endHero`。在轮次改变、切换方、战斗结束或遇到阻塞性剧情时停止；不替玩家确认剧情、不跨越到下一轮、不触发敌我交替模式的批量行动。若中间剧情阻塞，已合法结束的行动仍在本次事务记录中，确认剧情后可再次发送新意图。整个命令仅作为一个已提交 step，任何未提交的失败不会增加步骤或演出序号。新返回字段 turnMode/expectedTeam/pendingStory/controllable 供 A03 绑定；实际 HUD 按钮和客户端新路由尚待 A03 接入。其他行动和演出接口不改旧版。

## 4. A06 正式奖励接入合同（未开放）

现阶段 `previewOnly:true`、`rewardPolicy:none`，结算只保存战斗日志、结果、回执；不写账号永久资产、不推进正式剧情。A06 的 `apply_in_txn` 已在独立合成测试中和 battle_session 状态一起回滚验证；不是正式发奖集成。后续正式端点必须先由 A04/A05/A08 审批地图授权、内容版本、奖励目录与首通/重复规则，再执行：

1. 服务端验证地区与账号、票据归属、版本、行动日志、步骤和最终胜负；只接受 intent。禁止客户端传 reward、outcome 或覆盖数值。
2. 在同一 `RealmService.txn()` 内根据已锁定奖励合同检查首通/重复资格。使用 A06 `apply_in_txn(db, account_id, ...)`，固定业务来源，例如首通按节点和批准奖励规则、可重复奖励按会话/事件。具体唯一键与首通跨内容版本策略需审批；客户端 requestId 不作唯一业务事件依据。
3. 同一外层事务记录战斗结算、剧情进度、A06 回执及资产流水；一次资产批次由 A06 递增 revision 一次，不再调用旧 `_credit` 或额外重复递增。无资产变更时另由业务合同决定 revision。任一步失败全部回滚，返回失败，不产生假成功。重试先查询原回执，使用原 requestId，禁止另发奖励。
4. A06 当前不支持正式英雄经验成长或要塞资源；这些禁止通过另一个旧奖励通道绕开，需 A06/A07/A08 补合同。生产 MySQL、权限、并发压力、版本签名、内容发布、真实手机/测试服完整主线仍未验证。

## 5. 合并与回滚

按 handoff.json 的文件前置哈希审查，`realm_server.py` 属 A01，仅增加默认关闭的接口挂载；新增归档属 A02 受保护范围，须 A00/A14 批准。A00-01 尚 review，禁止自行更改任务台账或正式旧指纹。本轮没有其他源码改动。若拒绝补丁，关闭预览监听器，恢复原 `realm_server.py` 并移出新增候选文件；若已有预览票据，保留该版本归档及数据库/备份，禁止删除真实数据。新运行时不适合生产：每次命令重放历史、启动 Node、临时解包且有256步上限；生产性能/持久化进程及上限策略需后续评审。
