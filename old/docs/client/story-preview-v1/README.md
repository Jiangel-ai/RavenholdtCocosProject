# A03-01 客户端联网主线导航（开发候选）

基于 INTEGRATED-001 + A08-01 + A06-02 + A02-02。本任务增加显式本地验收入口，不切换正式登录、要塞或战斗场景。不使用真实玩家数据库，不暴露公网。

## 启动

1. 从完整美术备份恢复缺失 PNG，保留现有资源 UUID 和已审核分件。安装锁定依赖 `npm ci`，用 Creator 3.8.8 打开工程。
2. 按 `server/src/battle/architecture/story-settlement-v1/README.md` 设置独立地区密钥（国内 RH_CN_AUTH_SECRET、RH_CN_PHONE_SECRET、RH_CN_ENCRYPTION_SECRET，海外 RH_GLOBAL_*；各自独立），使用全新私有测试数据库。以下为 Windows 命令示例，替换数据库路径和浏览器实际 Origin：

```powershell
python -B -m server.src.online.realm_server --region cn --db C:/private/rh-a03-cn.sqlite --port 8761 --test-auth --story-settlement-preview --story-preview-origin http://localhost:7456
```

海外使用 `--region global`、独立数据库、独立密钥和 `--port 8762`。浏览器 CORS 开关默认关闭，只有上述本地候选模式可以开启；必须精确匹配本机 Origin，无通配符、无跨区授权。非浏览器联调无需 CORS 参数。
3. 在**独立开发副本**的 Fortress 场景 GameLauncher 组件中临时勾选 `onlineStoryPreview`，启动浏览器预览。默认 false，补丁没有修改任何场景资产。结束验收后取消勾选；不得将 true 提交进正式场景或生产包。
4. 选择地区、对应 127.0.0.1 端口，使用独立开发测试身份登录；选择主线、阅读 scene/preBattle 对白、创建或恢复服务器战斗票据。会话面板可查询状态、在已结束时领取结算回执、确认放弃、保留会话返回大厅。重新登录同一测试身份可恢复服务器会话。当前没有玩家可操作的战棋界面，完整操作在 A03-02 接入。
5. 邮箱/手机号真实认证需要 A01 注入真实发送供应商以及平台实现 `installPreviewAccountPlatform`。平台必须提供 DeviceHashedSignals 和原生 Keychain/Keystore 的读取、写入、清除；禁止以 localStorage 实现真实凭据存储。测试登录是独立身份，不是认证失败的备用路径；联系方式账号当前不能进入 A02-02 仅接受测试身份的战斗路由。

## 接口边界

- `StoryPreviewClient` 调用 A01 联系方式认证、设备、注销申请/撤回、当前/全部设备退出和 token 续期合同。域名严格限制 127.0.0.1，发现接口须匹配地区及 local-test。Token 保持内存，联系方式刷新凭据仅通过安全平台端口持久化。测试身份无刷新凭据，过期后显式重新登录。
- `OnlineBattleClient` 新增独立 `/v1/preview/story-settlement-v1/battle` 前缀，锁定 policy、runtime、content 和 release；复用待确认操作队列，按地区隔离保存请求编号和请求体（不保存 token）。请求失败不回退离线存档。
- 服务器 `progress` 决定主线可用关卡；现阶段 0-1、0-2 可战，1-1 仅进度可达，不开放入场。客户端本地剧情文本仅显示，不作奖励/进度权威。
- 此入口不是正式发布 UI；没有手动布阵、战棋移动、攻击、技能、战斗演出、完整账号设置或要塞联动。正式设备/供应商与生产发布须独立验收。阵法、绝学替换、形态切换保持冻结，追击保持禁用。

## 测试

```sh
npm run typecheck:view
npm run build:fortress-view
node tests/run-final-scene-routing.js
python -B -m unittest tests.test_a03_story_preview -v
python -B -m unittest server.src.online.test_account_service server.src.online.test_realm_boundary -q
python -B -m server.src.battle.runtime_v1 verify
python -B tools/launch-management/manage.py ledger
```

HTTP 专项使用临时双地区数据库、合成验证码捕获和 Node fetch 注入，不验证真实邮件、短信、原生安全存储、Creator EditBox 或真机画面；未重跑完整发布门禁。本次实际编译器为系统 TypeScript 5.8.3，非锁定 5.8.2。

## 合并与回滚

A00 登记候选与新增路径，A01 审核监听器 CORS，A02 审核 OnlineBattleClient，A14 审核测试及发布隔离。保留现有治理台账及所有生产阻断项。回滚前停止独立监听器，备份测试数据库；恢复 3 个旧文件至 handoff 中前置哈希，移出本任务新增文件。不修改或删除真实玩家数据、剧情草稿、正式角色、旧运行时。
