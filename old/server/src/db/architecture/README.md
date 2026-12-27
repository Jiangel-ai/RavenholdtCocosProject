# A01-03 · 数据迁移、事务及恢复基础（候选交付）

基线 CLEAN-002 + A01-02。主线优先。仅本地 `cn.local-test` / `global.local-test`。本任务当前可验收的是 SQLite 恢复演练和 A01-02 加法迁移，不是已完成生产数据库切换。

## 1. 操作前置条件

- 使用已有的**明确绑定地区**的测试数据库，停止应用写入、通知/支付 worker、工坊发布等服务。工具支持 SQLite WAL 一致性备份，但整个恢复流程必须离线预演，不能把备份时的状态误作最新状态。禁止自动绑定旧无地区数据库。
- 每区使用独立数据目录、独立原密钥和独立备份完整性密钥。密钥从已有安全配置注入环境，不写进代码、命令历史、日志或补丁。沿用 A01-01/02 的 `RH_CN_AUTH_SECRET`、`RH_CN_PHONE_SECRET`、`RH_CN_ENCRYPTION_SECRET` 或 `RH_GLOBAL_...`。另配置 `RH_CN_BACKUP_SECRET` / `RH_GLOBAL_BACKUP_SECRET`（各至少 32 字节独立随机值）。`--test-auth` 必须与原库绑定一致，不得作为绕过手段。
- 使用私有、加密磁盘及受限制的目录。POSIX 的源目录与输出父目录须无组/其他用户权限（0700）；Windows 必须自行验证 ACL 和加密。备份工具本身**不加密整个数据库**；HMAC 只做完整性认证。快照、清单及恢复报告可能包含敏感数据或元信息，不得上传普通协作空间、写入游戏 assets 或提交 Git。不要公开真实账号库。
- 路径必须为绝对、规范路径，不能通过符号链接。目标目录必须不存在，父目录预先创建。工具不覆盖旧库、不替换生产入口、不删除用户文件。假定操作目录仅受信任操作者访问；不提供针对恶意本机管理员的防护。

## 2. 使用方法

在工程根目录执行。以下 Windows 路径为示例，替换为自己已存在的私有路径；GLOBAL 替换 `--region global` 及对应密钥。若原库使用测试登录，所有命令在子命令前加 `--test-auth`。

```powershell
python -B -m server.src.db.recovery --region cn --confirm-private-storage inspect --db D:/rh-private/cn/player.db
python -B -m server.src.db.recovery --region cn --confirm-private-storage backup --db D:/rh-private/cn/player.db --out D:/rh-private/cn/backup-001
python -B -m server.src.db.recovery --region cn --confirm-private-storage verify --backup D:/rh-private/cn/backup-001
python -B -m server.src.db.recovery --region cn --confirm-private-storage rehearse --backup D:/rh-private/cn/backup-001 --out D:/rh-private/cn/rehearsal-001
```

`inspect` 检查地区/三用途原密钥、SQLite integrity_check、外键、已知账号/资产 DDL、已知迁移历史，输出表名、列、记录数和行内容摘要，不输出原始玩家行。
`backup` 使用 SQLite Online Backup API，避免直接复制未合并 WAL 的主文件。签名清单最后写入；包含源地区/区服、时间、文件 SHA-256、表级数据和结构摘要。不接受已有输出目录。
`verify` 验证独立 HMAC、字节哈希、原密钥/地区和全表清单；拒绝附加 WAL/journal、跨区、损坏清单、错误密钥。
`rehearse` 复制经验证的快照至新目录，先以 `candidate.incomplete.sqlite3` 保存，事务内新增/登记 A01-02 表结构（若原表已经严格一致则仅登记），同时撤销所有未撤销会话、消费未消费的旧/新验证码并清除近期身份验证记录。业务表保持逐行摘要一致；任何非允许变更失败回滚。事务后复核，才改名为 `candidate.sqlite3` 并输出 `rehearsal.json`。无完整报告的目录不能视为成功；任何失败保留原源库和签名快照不变。重复迁移无二次 DDL。

候选报告一律 `productionReady=false, activationAllowed=false, reconciliationRequired=true`。这不是激活开关，不能自动替换运行中的数据库。恢复只用于独立预演；备份之后的账号禁用、注销、资产、已发货/退款订单、通知、战斗结算等可能不在快照中。必须做恢复水位、外部记录、历史会话/设备及资产对账，批准后才允许另行上线流程。严禁直接用旧备份回滚有真实经济数据的服务。旧发奖流水未被重新生成；恢复到备份时点后，备份内原有业务编号仍可幂等查询，但不代表备份之后的交易安全可重放。

## 3. 迁移边界

- 当前只针对 A01-01 已绑定的完整账号基础表或 A01-02 已完整安装账号表；无地区旧库、部分账号表/索引、部分或变更资产结构、未知迁移记录拒绝自动处理。A06-01 模块的 schema 仅只读检查，现存数据原样保留。不自动安装资产表，不做装备合并、重新发奖、改数值或旧剧情结算迁移。
- `rh_schema_migration` 记录 `a01-02-account-v1` 和真实 DDL 的摘要；与正常旧 SQLite setup 并存，不改变既有启动逻辑，不修改历史 SQL。后续新增 migration 要显式增加可识别版本/摘要并评审，不接受任意自报版本。
- 检查全部实际普通表（包括未知历史表、SQLite sequence）；保留 schema、原始 BLOB、NULL、整数与文本类型，按行摘要排序消除物理行序差异。虚拟表另审。当前每表排序内存成本随行数增长，不是大规模生产库导出器。SQLite 外键检查并不等同所有业务归属与经济对账，未声明外键的旧表还需模块负责人审查。
- 不改变原服务的 SQLite 事务执行方式，不引入 MySQL 依赖或生产连接配置，生产启动拒绝机制保留。

## 4. 生产库选型与迁移合同

MySQL 8 兼容关系库是原 ADR 的优先候选，不是批准选型。正式选型/版本/托管商、环境、连接池、RPO/RTO、容量预算和数据政策待制作人及 A00/A14/A15 批准。先完成接口与验收约束，避免未经批准的 SQL 方言移植。

运行 `python -B -m server.src.db.schema_review` 可复核 `schema-review.json`。使用合成空库组合历史/现行 DDL、账号、资产、战斗 feed 和验收表，不接触真实账号库。当前 45 张表：30 张能找到 MySQL 名称级提案、13 张缺少提案、2 张旧验收专用表待决定（不自动进入生产）。已有提案不等于字段、外键、索引、约束或方言已验证。详见机器清单。MySQL 生成列、部分唯一索引、JSON、大小写/排序规则、标识长度、auto_increment 和时间戳需专项核对。实际库仍需按真实 inventory 重新比对。

| 批次 | 数据责任 | 生产迁移要求 |
|---|---|---|
| M0 | A01 地区/迁移/账号/会话 | 先建区域隔离；保留主键、身份唯一、密文及查找 HMAC；真实密钥迁移与会话重新认证；旧测试身份不得进入生产 |
| M1 | A06 玩家/英雄/装备/库存/流水 | 保留源 ID、版本及请求/业务双唯一；逐项经济对账；旧装备冲突不得自动合并；不得双写旧结算 |
| M2 | A07 要塞与产出 | 保留生产结算游标和队列、科研/资源流水；生成列与唯一槽位等价验证 |
| M3 | A02/A05 主线、战斗、内容 | 绑定内容/引擎版本；历史重放、结算票据和 feed 游标；拒绝旧测试内容作为正式内容 |
| M4 | A01/A14 运维恢复 | 实库演练、时点恢复、事务对账、双区独立备份、监控及发布审批 |

事务合同：生产服务每次请求使用本区连接；调用层不得持有另一地区事务。所有共享经济写入与 A06 业务记录在同一事务内提交，统一先锁玩家状态版本行，再按批准的固定顺序锁业务会话/资源。数据库唯一约束负责最终幂等保护；同请求应在版本校验前查既有结果，不因响应丢失重复发放。错误或死锁重试整笔事务（限次、带抖动、保留同一请求和业务编号），不可只重试扣款或插流水。外部通知使用提交后的 outbox，禁止长事务内网络调用；未知 commit 结果先查业务流水。A02、A06、A07 必须共同审批锁顺序与迁移。MySQL DDL 通常涉及隐式提交，正式迁移采用可复核分步方案/影子库和独立迁移账号，不照搬本 SQLite DDL 回滚。

生产验收仍需：真实 MySQL 或获批替代库；完整生产 repository/driver 与连接池；并发事务及故障注入；真实数据迁移和约束/排序校验；备份加密、异地同区恢复、密钥轮换和恢复对账；实际双区测试服及压力测试；A01-02/A00 合并审批。不能将 45 表审计等同已迁移。

## 5. 验证与交接

```bash
python -B -m unittest server.src.db.test_recovery -v
python -B -m unittest server.src.online.test_account_service server.src.online.test_realm_boundary server.src.assets.test_ledger -q
python -B -m unittest discover -s tests -p 'test_online*.py' -q
python -B -m unittest discover -s tests -p 'test_p1b2*.py' -q
python -B tools/launch-management/manage.py ledger
```

仅合成测试数据，未使用真实玩家记录。交付为新增文件，回滚代码时只移出这些新增文件（已生成的外部备份按授权保存），不得删除用户原库或直接回滚已使用的 schema。A00 审核任务状态、哈希和文件所有权后登记下一基线；本次不修改共享台账。
