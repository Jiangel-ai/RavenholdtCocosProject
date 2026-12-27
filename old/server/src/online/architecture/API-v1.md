# A01 API v1 共享合同候选

与现有 `/v1`、`{code,msg,data,serverTime}` 协议兼容。新增 realm 头及发现端点只在 `realm_server.py` 实装，不改旧客户端路由或旧测试入口。正式联调需 A00/A01/A02/A03/A06 审批后适配。所有生产规则标为目标，不等于当前已实现。

## 1. 路由与身份

- 客户端先从渠道配置中选固定受信 HTTPS origin（禁止任意用户输入服务器 URL），请求 `GET /v1/realm`，核对预期 `region/environment/realmId`、API 版本、允许的内容版本及区服目录。当前 discovery 只返回 `region/environment/realmId/shardId/apiVersion/productionReady`，本地测试仅一个 `s01`。正式目录及最低客户端版本是待实现合同。
- 其他请求携带 `X-RH-Realm`；该 header 仅用于匹配当前监听器，绝不据此连接另一个数据库或授予权限。生产采用服务端已认证的网关/内部服务上下文，并校验固定域。客户端请求中的 `accountId/playerId/realmId/region/environment/shardId/serverId` 不能作为身份或路由覆盖；业务对象 ID 必须逐次授权。当前参考拒绝上述顶层 body 字段，不代表生产所有嵌套资源授权已完成。
- 需要认证的路由使用 `Authorization: Bearer <accessToken>`。令牌不放 URL、日志、事件报表或非加密存储。客户端 refresh 按 realm 和受信 origin 隔离存于原生安全凭据库；切区不要自动沿用旧 token、缓存或未知结果写请求。
- 服务端只从已验证会话取 account；从本区账户/角色关联决定 player/shard。禁止信任手机区号、IP 推断、客户端报告的管理员角色。运维与玩家认证域分离。

## 2. 参考实现端点

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | /v1/realm | 无令牌、可省略 realm header；返回当前固定域 |
| POST | /v1/dev/test-login | 仅显式本地 test-auth；同名 subject 各区独立 |
| POST | /v1/auth/sdk/exchange | 501，未接正式 SDK |
| POST | /v1/auth/sms/request | 复用 OTP 合同；CLI 短信禁用，测试用内存 CaptureSMS |
| POST | /v1/account/phone/bind | token 所属账号，手机号及 OTP |
| POST | /v1/auth/phone/login | 绑定手机号 OTP、设备信号 |
| POST | /v1/account/device/bind | 已认证账号+OTP，返回设备会话 |
| POST | /v1/auth/session/refresh | 本区 refresh token+设备信号 |
| GET | /v1/account/device/list | 本区账号设备 |
| POST | /v1/account/device/revoke | 撤销账号设备及其会话 |
| POST | /v1/player/bootstrap | 幂等创建最小玩家档案 |
| GET | /v1/player/state | 本区玩家只读档案 |
| POST | /v1/auth/password/reset/confirm | 501，占位 |

新参考服务不暴露现有 battle/fortress/story/dev112/dev113 等路由。生产完整游戏 API 与版本合同由 A02/A06/A05 接入时确认。API v1 兼容扩展采用新字段；破坏性字段/语义变化需新版本与迁移窗口。

## 3. 会话策略候选

原实现保持 access 15min，绑定设备 refresh 30d 滚动有效，刷新时旧 access/refresh 同时失效，设备撤销使其所有会话失效，账号停用拒绝 access。测试身份不发 refresh，默认关闭测试登录。新库绑定地区、环境、分片、三类密钥与 test-auth 模式，不允许改开关复用已有库。正式模式在参考程序不可启动。多设备登录、全设备注销、会话绝对寿命、单设备会话策略、设备数量、refresh 重放处置、密钥轮换、账号找回/注销及原生 SDK 属于 A01-02 正式实现；建议允许多设备独立会话、对每个设备单独撤销，最终政策待确认。生产客户端必须串行 refresh；旧 refresh 被消费后若响应丢失，重新认证，不自动绕过认证。恢复账号不等于跨区迁移。

## 4. 错误与时钟

现行响应示例：`{"code":0,"msg":"ok","data":{},"serverTime":1795310000000}`。`serverTime` 为服务端 Unix UTC 毫秒，不是地区本地时间；队列/生产/冷却/奖励使用服务端时钟，客户端仅显示估算，生产要求时间同步及异常时钟告警。HTTP 状态与业务 code 同时检查，永远不解析 msg 作为授权逻辑；msg 可本地化。当前错误码表原定义见 `http_server.py`，新增 4600/4601 候选见 JSON，需 A00 审批防撞号。

| HTTP | code | 含义 |
|---|---|---|
| 400 | 4600 | REALM_REQUIRED |
| 403 | 4601 | REALM_MISMATCH |
| 401 | 1001 | AUTH_REQUIRED：未知/过期/撤销/跨区 token |
| 400 | 3003 | INVALID_REQUEST、请求身份覆盖等 |
| 404 | 3404 | NOT_FOUND：未提供路由或测试登录关闭 |
| 409 | 3001 | CONFLICT_VERSION（沿用现有业务合同） |
| 409 | 1002 | CONTENT_VERSION_MISMATCH（沿用现有业务合同） |
| 501 | 5101/5102 | SDK/密码流程未配置 |
| 5xx | 5000 等 | 服务异常；不要把未知结果当作失败并重新发奖 |

## 5. 写入事务和幂等（生产合同提案，A06/A02 会审）

业务命令带 `requestId`（UUID）、`expectedRevision`（现有十进制字符串）及必要的内容/规则版本；服务端取认证 realm/account/player、命令种类、规范化业务参数摘要。唯一键 `(realmId, playerId, operation, requestId)`，同键同参数重试返回已记录结果；同键不同参数拒绝；重试不得换 requestId，不得在跨区重试。对未知结果提供本区命令状态查询；客户端必须保存未决命令上下文直到明确终态，后续不能覆盖它。`player/bootstrap` 本身已采用事务及账号唯一约束，测试证明 12 次并发仅创建一次；其他业务不因本测试而自动幂等。

资产写入及流水、业务状态修订、幂等结果、需要的 outbox 记录需处于同一数据库事务（或经审批的等价可靠流程）；命令重放与发放边界由 A06/A02 审批。事务内不得等待外部 SDK、短信或支付网络调用；网关请求 ID 用于跟踪，不代替业务幂等 ID。支付渠道订单、事件 ID 和运营发放批次另建稳定唯一键；退款/回滚以反向流水处理，保留原记录。正式错误码、查询路径、重试/保存期限及清理机制在后续合同中冻结。
