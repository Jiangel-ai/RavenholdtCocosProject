# A01-01 · 国内外独立账号及区服架构交接

状态：设计候选＋本地隔离参考实现已交付，待 A00/制作人审批及合并；不是生产服。依赖基线 RH-DEV1220-P05-A00-G0-001，已叠加 A00/A13 及 A04-01 管理文件。主线优先、全程联网、国内外独立账号及区服是已确认决策；数据库、云、认证渠道、实际区服数量仍待审批。

## 阅读入口

- `ADR-001.md`：生产架构与隔离边界、选型候选、阶段验收。
- `API-v1.md` / `realm-contract.json`：A02/A03/A05/A06/A11/A14/A15 的共享合同候选（非冻结接口）。
- `handoff.json`：A00 合并前的任务登记提案及前置哈希，不覆盖共享台账。
- `realm_boundary.py` / `realm_server.py`：最小可执行隔离边界；复用原账号服务，未加载战斗/要塞/剧情业务路由。
- `test_realm_boundary.py`：本轮专项测试；老测试仍保留。

## 一键验证（无需云账号、短信、正式数据库）

工程根目录，使用已有 Python 3 环境（需要 `server/requirements-p1b.txt` 中的 cryptography；缺依赖先安装）。

```sh
python -m unittest server.src.online.test_realm_boundary -v
python -m unittest discover -s tests -p 'test_online*.py' -v
```

第一条在临时目录启动两套回环 HTTP 监听器（随机端口），使用测试身份和内存短信替身，自动清理。第二条验证原有账号及 HTTP 实现没有被新边界破坏。不存在对真实手机号发短信的行为。

## 手动启动两套本地参考服务（Windows PowerShell 示例）

不要在生产环境或公网执行。先选独立的私人数据目录；每个地区使用三份独立高熵秘密，不要把秘密、数据库、WAL 或备份提交到工程。以下命令生成一次性本地测试密钥；只在全新测试目录使用。同一库重启必须恢复原六个密钥，切换 test-auth 开关需要另建新库。生产密钥轮换机制尚未实现。

```powershell
$root = Join-Path $env:TEMP ('rh-a01-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path "$root\cn", "$root\global" | Out-Null
foreach ($region in @('CN','GLOBAL')) {
  foreach ($purpose in @('AUTH_SECRET','PHONE_SECRET','ENCRYPTION_SECRET')) {
    $secret = python -c "import secrets; print(secrets.token_urlsafe(48))"
    [Environment]::SetEnvironmentVariable("RH_${region}_${purpose}", $secret, 'Process')
  }
}
# 启动两个子进程继承本地测试环境变量（两区生产进程不能共享 secret scope）。
$cn = Start-Process python -ArgumentList @('-m','server.src.online.realm_server','--region','cn','--db',('"'+$root+'\cn\accounts.db"'),'--port','8877','--test-auth') -PassThru
$global = Start-Process python -ArgumentList @('-m','server.src.online.realm_server','--region','global','--db',('"'+$root+'\global\accounts.db"'),'--port','8878','--test-auth') -PassThru
```

在两服务启动后执行（不要把 token 输出到日志）：

```powershell
Invoke-RestMethod http://127.0.0.1:8877/v1/realm
Invoke-RestMethod http://127.0.0.1:8878/v1/realm
$body = @{provider='dev';subject='same-subject'} | ConvertTo-Json
$auth = Invoke-RestMethod http://127.0.0.1:8877/v1/dev/test-login -Method Post -Headers @{'X-RH-Realm'='cn.local-test'} -ContentType 'application/json' -Body $body
$headers = @{'X-RH-Realm'='cn.local-test';Authorization=('Bearer '+$auth.data.accessToken)}
Invoke-RestMethod http://127.0.0.1:8877/v1/player/bootstrap -Method Post -Headers $headers -ContentType 'application/json' -Body '{}'
# 预期 401：即使将 header 改成海外 realm，也不能用国内令牌。
$headers['X-RH-Realm']='global.local-test'
Invoke-RestMethod http://127.0.0.1:8878/v1/player/state -Headers $headers
# 试验完毕后在启动窗口停止进程；仅对本次启动的进程使用下面的命令。
Stop-Process -Id $cn.Id,$global.Id
```

CLI 仅监听 127.0.0.1，未配置短信 SDK，默认关闭测试登录，不支持 CORS，不接受 production/staging。不是新的正式客户端登录入口。Windows 命令示例未在 Windows 实机执行；自动化测试在当前 Linux 环境执行。

## 实际验证

- 新增 9 项专项：同名账号独立、跨区/过期 access token、错误库及三种错误密钥、旧库拒绝自动绑定、备份跨区拒绝与同区恢复、手机号散列及 refresh/撤销、双 HTTP 监听器及路由边界、并发 bootstrap 幂等、非本地环境及关闭测试身份拒绝。
- 原有 `test_online_http.py`、`test_online_identity.py` 共 14 项通过。
- 未进行生产数据库、云环境、真实 SDK、支付回调、完整联网游戏流程、真机、压测、实网安全或生产灾备验收。SQLite 同区备份测试不等于生产灾备；测试恢复保留原会话，生产恢复需撤销会话及对账。
- 当前 A00-01 状态为 review，A01-01 为 ready。预检按治理规则拒绝未接受依赖及未登记写文件。此补丁是独立候选交付，不更改 `tasks.json`、基线哈希及门禁，不宣称已批准合并。先用 `handoff.json` 由 A00 登记并确认，再执行治理预检。
