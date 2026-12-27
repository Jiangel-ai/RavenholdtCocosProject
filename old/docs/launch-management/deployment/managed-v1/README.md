# A14-02｜签名托管环境验收合同（候选）

## Scope / 边界

现有 A01 Realm 仍为 `cn.local-test` / `global.local-test`，所有托管服务只绑定 `127.0.0.1`。新增 `development` / `test` 是本地部署隔离域，不是已部署的公共测试服务器；`staging` / `production` 两区均禁止签名启动。生产数据库、正式认证（短信/邮件）、TLS/反向代理、移动包签名、CDN、集中监控、发布权限及外部恢复环境未提供。禁止将参考服务暴露至公网。所有签名仅证明受信任公钥下的源码字节和部署合同，不构成制作人批准、资源完整性或安全审计通过。

两种本地模式：`identity`（两区账号/存档边界，开发测试身份）；`starter`（仅国内当前已交付的 A08-02-R2 三份候选，包含主线、奖励、要塞、养成、任务）。海外 `starter` 尚无对应地区审核文件，不借用国内文件。旧 A01 CLI、普通联合服务仍保留，不会自动接入托管库。

## 1. 私有工作区和密钥

使用可信的、只读或受操作系统写权限控制的源码副本。执行所有命令时使用 `python -B`，签名之前不要在签名目录保留 Python `__pycache__` / `.pyc`。输入白名单是 `server/`, `assets/`, `tools/`, `settings/`, `.creator/` 及根目录 `package.json`, `package-lock.json`, `project.json`, `tsconfig.json`；文档、缓存、测试构建目录不在签名范围内。没有签署 Python/Node 运行时、已安装依赖或最终手机制品。可信执行环境和操作员权限是前提，不防本地管理员/解释器/已经被篡改的启动器本身。签名后禁止修改受保护源码（验证/运行之间不提供 OS 级防竞争锁）。

以下为 PowerShell 路径示例（目录须事先创建，并仅允许当前受信任的操作员读写；Windows ACL 需人工配置和验证，POSIX 目录为 0700、私钥及数据库为 0600）。私钥、工作库、备份和候选签名均在工程外。签名私钥为原始 Ed25519 私钥，本地演练才允许用受权限保护的明文文件；真实 CI 应采用经批准的离线签名或 KMS/HSM，不能提交私钥。

```powershell
python -B -m server.src.online.managed_release keygen --out C:/private/rh-signing
```

将输出的公钥 SHA-256 通过可信渠道独立记录为 `$pin`。不要直接信任与不可信清单一起下载的任意公钥。四种独立的 32 字节随机密钥使用秘密注入服务配置，必须为小写64位十六进制字符串，不能使用示例值：

- `RH_MANAGED_TEST_CN_AUTH_SECRET`
- `RH_MANAGED_TEST_CN_PHONE_SECRET`
- `RH_MANAGED_TEST_CN_ENCRYPTION_SECRET`
- `RH_MANAGED_TEST_CN_BACKUP_SECRET`

其他域分别将 `TEST_CN` 替换为 `DEVELOPMENT_CN` / `TEST_GLOBAL` / `DEVELOPMENT_GLOBAL`。不继承旧 `RH_CN_*`。同一进程可见的跨域重复输入拒绝；跨进程独立密钥的实际配置由操作员负责。每种用途再按环境、地区、签名清单摘要独立派生。密钥不打印，不进入签名、URL、CLI 参数或交付工程。密钥轮换尚未实现，禁止直接替换既有数据库密钥。

## 2. 签署、校验和启动

```powershell
python -B -m server.src.online.managed_release sign --environment test --region cn --mode starter --key C:/private/rh-signing/signing.key --out C:/private/rh-test-cn.json
python -B -m server.src.online.managed_release verify --file C:/private/rh-test-cn.json --pub C:/private/rh-signing/signing.pub --pin $pin
python -B -m server.src.online.managed_release serve --file C:/private/rh-test-cn.json --pub C:/private/rh-signing/signing.pub --pin $pin --workspace C:/private/rh-data --port 8761
```

`rh-data` 是事先创建的私有根目录。启动器仅使用 `workspace/<environment>/<region>/<releaseSha256>/player.sqlite3`，拒绝任意数据库参数、链接文件、非本域库及已有未绑定数据库。`rh_managed_scope` 在新建 realm marker 同一事务内写入，每次服务连接和 A01 恢复校验都检查。密钥衍生、签名合同、数据库 scope 三重保护；不能用普通监听器重新打开。旧数据库不自动迁移。客户端通过 `GET /v1/realm` 获取 `deploymentScope`；所有其他 `/v1` 请求需提供完全一致的 `X-RH-Deployment`（普通旧监听器不接受该 header）。新版 `StoryPreviewClient` 自动发送并用 scope 隔离原凭据与战斗、英雄、要塞、任务 outbox；同一实例如果发现端点范围发生变化，拒绝继续。托管模式需要新版客户端，不能混用旧客户端。只允许联合模式的精确 `http://localhost:7456` 浏览器来源，仍需运行 Creator。真实联系人服务未接入；所有本地候选均显式启用开发测试身份。

## 3. 备份、恢复和版本回退演练

```powershell
python -B -m server.src.online.managed_release backup --file C:/private/rh-test-cn.json --pub C:/private/rh-signing/signing.pub --pin $pin --workspace C:/private/rh-data --name before-update
python -B -m server.src.online.managed_release rehearse --file C:/private/rh-test-cn.json --pub C:/private/rh-signing/signing.pub --pin $pin --workspace C:/private/rh-data --source before-update --name restore-check
```

继续使用 A01 一致性 SQLite backup + HMAC 清单、完整数据清点和恢复后身份失效流程。恢复到同域同版本下的新目录 `restore-restore-check/candidate.sqlite3`，不覆盖活动库、不自动激活、不向旧版本迁移玩家资产。备份含敏感信息，HMAC 不加密；仅在私有加密磁盘保存，异地备份、保留策略、轮换、正式 RPO/RTO 及恢复授权待审批。回退是用原源码副本、原签名清单、原密钥重启原版本原库；新版本数据独立保留。生产共享玩家库在线迁移/回退未实现。不会通过回退复制新版本玩家资产。

## 4. 资产版本、监控与 CI

```powershell
python -B -m server.src.online.managed_release assets --file C:/private/rh-test-cn.json --pub C:/private/rh-signing/signing.pub --pin $pin --out C:/private/rh-assets.json
python -B tools/engineering/managed_ci.py --out C:/private/rh-ci-report
```

`assets` 从经验证的签名文件导出全部 `assets/` 内容哈希及 `<environment>/<region>/<assetVersion>` 缓存命名空间，仅供规划/CDN制品验收；不是CDN上传，也不证明缺失图片存在。健康端点 `GET /__ops/health` 检查数据库 scope 与基本可读性，不是全部业务 readiness。`GET /__ops/metrics` 返回进程内 HTTP 状态类别计数、scope 和 `alertInternalErrors`（自启动以来有5xx即提示）；没有玩家 ID、IP、URL、请求内容、令牌、验证码或异常文本。该端点仅供本地演练，不可反代暴露；重启会清零，未配置持久化监控与告警接收方。

CI 会移除环境中的 RH/RAVENHOLDT 配置和若干解释器注入变量，运行专项、账号资产恢复回归、权威归档校验、治理结构检查、正式场景输入隔离及严格资源审计、锁定的 TypeScript 版本检查、客户端编译与部署隔离测试。没有锁定版本时可显式 `--allow-system-compiler` 生成额外开发证据，但锁定版本仍记为 blocked。任何 fail/blocked/not_run 均使报告最终 exit=1，`productionApproved` 永远为 false；不触发签名、部署或自动放行。使用真实 Creator 及设备的正式门禁仍需 A14-01 全量检查和 A14-03/04 验收。

## 5. 尚未解决

421 张原始图片缺失、历史运行时指纹/剧情事件合同差异、Creator/真机、完整工坊及生产部署仍为原有阻断。此模式不新增游戏内容、经济数值、角色动画、追击或冻结机制。A00/A01/A03/A14 合并审批待完成。所有配置为开发测试候选，正式发布必须由用户及相关负责人独立批准。
