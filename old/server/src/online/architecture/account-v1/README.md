# A01-02 账号登录及管理合同候选（CLEAN-002）

任务 A01-02，负责人 A01。以 `RH-DEV1220-P09-A00-G0-CLEAN-002` 为开发基线，承接 A01-01 的 `cn.local-test` / `global.local-test` 独立账号、密钥、数据库及会话。交付为本地隔离开发候选，不是生产认证系统，待 A00 审查合并。保持主线优先，不改变游戏角色、剧情、资产和权威引擎。

## 1. 本次实装与明确边界

- `account_service.py`：统一密码无关验证码注册/登录/绑定、账户状态、当前会话退出、全设备退出、注销申请/撤回。保留旧 `account`、`account_phone`、`trusted_device`、`auth_session`、`player_profile` 身份；邮箱为增量表。已绑定手机号的旧账号可经新手机号登录恢复原档案，不迁移/复制永久资产。不自动合并两账号，不允许凭一个新联系方式覆盖已绑定的联系方式。两地区同联系方式仍是不同账号。
- 注册和登录明确区分。注册只创建新账号，登录只找回已验证的既有账号。绑定须持有最近五分钟内通过新验证码流程验证的同一会话，并验证新联系方式；续期不刷新近期验证时点。客户端不得通过 `accountId` / `playerId` 指定身份。全设备退出及注销申请/撤回也须近期验证。已有两个联系方式可任用其一登录。若所有已绑定联系方式不可用，留人工找回通道设计，不提供跳过验证、自动合并、强制更换的接口。
- 本地测试监听器 `realm_server.py` 默认使用 `AccountService`，旧 `RealmService` 实例及旧非地区监听器保留供现有测试使用。新监听器的四个旧 OTP 写入路由返回 410/4610 `USE_CONTACT_AUTH`，不允许绕开近期验证；旧 SDK exchange/password reset 保持 501。已登录的旧设备会话可按原合同续期，但敏感新操作须重新通过新验证码登录。没有改变旧手机号 SDK 接口类型和旧账户数据库表。
- 邮箱和手机号真实认证供应商**均不配置**。`ContactCodeDelivery.send_code(address,code,purpose)` 是邮件供应商端口，短信复用现有 `send_code(phone,code,purpose)` 接口；`DisabledEmail` / `DisabledSMS` 默认失败关闭（503/5302）。真实渠道须适配 register/login/bind 三种模板、配置超时、安全日志与独立密钥。`CaptureEmail`、`CaptureSMS` 只用于进程内自动化测试，无取验证码 HTTP 接口，无固定验证码，不向客户端返回验证码。现有可选云 SMS SDK 不自动接入。真实外部认证、原生安全存储、登录 UI/路由与生产游戏服务联调另行完成。
- `PhoneDeviceSdkPort.ts` 新增 `RealmContactAuthClient`、联系人及会话类型和 `RealmAuthWire` 注入端口；调用者绑定配置的地区 origin，wire 必须真实发送地区头和 Authorization，使用安全传输。客户端不自造登录成功，不保存验证码/令牌。调用者串行化 refresh，并通过原生 Keychain/Keystore 按地区隔离保存 refresh credential，access token 留内存；切换地区前退出并清除原地区凭据。现有 `PhoneDeviceSdkPlaceholder` 不变，现有 UI 不自动接入新端口。
- 注销**只接受申请及撤回**，重复请求幂等，不执行物理删除、不冻结资产、不撤销支付记录、不自动禁用账号。状态 API 明示待处理；不得向用户显示注销完成。正式注销处理、身份审核、支付/审计保留规则、数据删除/匿名化及地区合规需 A01/A06/A11/A15 联审后实现。

## 2. 账号策略候选

ASCII 邮箱，去首尾普通空格、统一小写（不做别名/加号/Gmail 点号折叠）；手机号采用 E.164，暂不强制 +86，不按号码决定地区。此邮箱大小写策略、每账号每类一个联系方式及多设备共存为本次候选默认，不是发行已审批规则。同一设备再次通过验证码登录会替换该设备旧会话，其他设备保持登录。保留原 Access Token 15 分钟、Refresh Token 30 天滚动及单次轮换，失效旧 token。设备信号是客户端提供的哈希，不能当成可信硬件证明；可信设备和风险接口沿用原服务。真实 CAPTCHA、平台证明、请求总限流、反短信轰炸、异常通知、凭据轮换、客服核验与安全审计待生产化。验证码及审计记录保留期限、定时清理任务尚未批准；不得把测试库当长期生产存储。

验证码：6 位随机数，5 分钟过期，单次消费，5 次错误后失效；同联系人跨目的发送间隔 60 秒，每小时最多 5 次，单 IP 每小时最多 20 次（邮件/手机合计；失败投递计入）。验证码只存按用途/地区/挑战 ID 分域的 HMAC 摘要；邮件原文加密、独立哈希用于唯一性；手机号复用原加密和查找规则。新挑战使该联系人旧挑战失效。发送接口不依账号存在与否返回不同业务结果；只有证明成功后才返回注册冲突或登录结果。发送失败或重复提交不创建账号。限流仅本地 SQLite 实现，固定 IP 不能代表正式反滥用能力，未来须增加网关级与全局/账号级策略。

## 3. HTTP 合同

以 `GET /v1/realm` 查询地区；其余请求携带 `X-RH-Realm: cn.local-test` 或 `global.local-test`，受保护接口使用 `Authorization: Bearer <accessToken>`。请求 Content-Type JSON；禁止外部指定 region/realmId/accountId/playerId 等身份或路由字段。响应仍为 `{code,msg,data,serverTime}`，时间毫秒，认证响应 `Cache-Control: no-store`。

| 方法 | 路径 | 请求字段 | 响应 data |
|---|---|---|---|
| POST | /v1/auth/contact/request | channel(email/phone), purpose(register/login/bind), identifier | challengeId, accepted, expiresInSec, retryAfterSec |
| POST | /v1/auth/contact/verify | 同上 + challengeId, code；注册/登录加 device，可选 integrity | 会话 token/有效期/deviceId/riskLevel；bind 返回 bound, channel |
| GET | /v1/account/status | 无 | realmId, phoneBound, maskedPhone, emailBound, closureRequested |
| POST | /v1/auth/session/refresh | refreshToken, device，可选 integrity | 原合同轮换令牌 |
| POST | /v1/auth/session/logout | {} | revoked |
| POST | /v1/auth/session/logout-all | {} | revoked |
| GET | /v1/account/device/list | 无 | devices |
| POST | /v1/account/device/revoke | deviceId | revoked |
| POST | /v1/account/closure/request | {} | closureRequested, deletionPerformed=false |
| POST | /v1/account/closure/cancel | {} | closureRequested=false, deletionPerformed=false |
| POST | /v1/player/bootstrap | {} | 既有档案初始化/恢复 |
| GET | /v1/player/state | 无 | 既有权威档案 |

绑定的 request/verify 必须带同一会话当前 access token；同一 session 内 refresh 后仍可验证，只要原验证未超时。`device` 复用 `DeviceHashedSignals` 完整字段并由服务端检查指纹摘要。绑定不接受 device 参数。账号状态不返回邮箱原文及手机号全号。注销不是实际删除。错误码见 `contract.json`，沿用原 A01-01 数值分配并新增 1120–1123/5302/4610（待合同冻结）。

## 4. 开发环境

根目录 `python -m pip install -r server/requirements-p1b.txt`（仅在本地需要时）。按 `../README.md` 生成不同的 RH_CN_* / RH_GLOBAL_* 密钥及绝对数据库路径，并按原启动方式启动：

```sh
python -m server.src.online.realm_server --region cn --db /absolute/private/cn.sqlite3 --port 8877
python -m server.src.online.realm_server --region global --db /absolute/private/global.sqlite3 --port 8878
```

两者均只监听 127.0.0.1；默认禁用测试身份及真实投递，不加 `--test-auth`。使用原有经显式启用的测试身份仅限测试（独立绑定库），不能给新验证码流程提供敏感操作所需的近期证明。生产/staging 模式仍禁止。真实邮件和短信尚未接通，普通请求验证码将返回 503，这是预期安全行为。不要通过打印 OTP、固定 OTP、开放 test-login 或公开监听来测试正式登录。用以下测试即可复现完整流程：

```sh
python -B -m unittest server.src.online.test_account_service -v
python -B -m unittest server.src.online.test_realm_boundary server.src.assets.test_ledger -q
python -B -m unittest discover -s tests -p 'test_online*.py' -q
python -B -m unittest discover -s tests -p 'test_p1b2*.py' -q
tsc --strict --target ES2020 --module commonjs --noEmit assets/scripts/OnlineAuth/PhoneDeviceSdkPort.ts
```

## 5. 增量数据和合并

五张新表：rh_account_email、rh_account_challenge、rh_verified_session、rh_account_closure、rh_account_audit（另有索引）；由 `AccountService.setup` 在现有 SQLite 基线上以单一事务增量创建，幂等重启，旧账号、档案、资产不重建。生产 MySQL DDL、备份恢复/迁移方案及压测留 A01-03；禁止将未绑定数据库自动贴地区标签。新账号路径依赖增量表，旧代码回滚会丧失邮件登录入口，故有真实数据后不能直接撤回认证代码：先停止写入、备份并审查版本兼容。开发副本回滚仅恢复变更文件和删除新代码，不自动 DROP 数据表、不删数据库。保留 A01-01 原架构合同和历史交接文件。

A00 先比对 `handoff.json` 的输入/输出哈希与 CLEAN-002，检查与其他 Agent 的重叠修改。用户已派发 A01-02；A00/A01-01 仍 review，前置依赖未 accepted。当前只交独立候选补丁，不修改 `tasks.json`、`ownership.json`、基线或历史运行时。A00 待审批后登记写入范围、联审 API 和默认策略、运行门禁、更新新基线。A03 后续接入 UI，A01-03 生产数据存储/安全、A01-04 地区认证与合规、A06/A11/A15 注销和支付相关联审。

## 6. 验证结果与遗留

Python 3.13.5、cryptography 46.0.4、TypeScript 5.8.3。本地执行 22 新账号测试 + 9 地区隔离 + 16 资产事务 + 14 旧账号 HTTP + 19 要塞/联网 = 80 项通过；新 TS 文件 strict 独立编译通过；58 项任务台账结构校验通过。全工程视图类型检查仍有 3 个 `.node` 类型桩错误（TacticalMapView.ts:196；CocosBattleCutout.ts:106,180），与未修改 CLEAN-002 的错误逐行相同；未更改表现层或测试桩。此前正式场景、运行时指纹、剧情事件、资源缺失门禁未处理。未执行生产数据库迁移、真实短信/邮箱、TLS、真实手机、原生存储、实机 UI、公开服务安全测试、灾备演练或实际账号删除。任务状态建议 review，非 accepted。
