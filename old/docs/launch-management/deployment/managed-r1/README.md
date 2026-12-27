# A14-02-R1 — 离线迁移及签名发布证据（候选）

基线 `RH-A00-G1-INTEGRATED-002-CANDIDATE`。开发/测试仍为本地 SQLite 参考环境，国内外独立。预发布、生产继续拒绝启动。没有生产账号库、MySQL 实例、真实身份供应商、云主机或部署授权。下列工具不连接外部服务、不激活数据库、不替换服务器、不晋升 G1，不改游戏数值。

## 1. 从签名托管备份做逻辑迁移预演
沿用 managed-v1 README 创建签名、私有加密工作区及四个独立秘密；先停相关本地服务并创建备份。以下为 PowerShell 示例，`$pin` 从可信渠道记录，不是任意下载公钥的指纹。

```powershell
python -B -m server.src.online.managed_release backup --file C:/private/test.json --pub C:/private/keys/signing.pub --pin $pin --workspace C:/private/rh-data --name before-migration
python -B -m server.src.db.managed_migration plan --file C:/private/test.json --pub C:/private/keys/signing.pub --pin $pin --workspace C:/private/rh-data --name before-migration --out C:/private/migration-plan.json
python -B -m server.src.db.managed_migration logical --file C:/private/test.json --pub C:/private/keys/signing.pub --pin $pin --workspace C:/private/rh-data --name before-migration --out C:/private/shadow-check
```

`plan` 从已验证的实际快照读取表、列、PK、FK、索引、SQLite DDL 特征，按现有 MySQL 提案的表名比对，不输出原始玩家行。不把匹配表名当作兼容性。表数/记录数/哈希属于私有运维数据；只在私有加密盘保存。`logical` 创建全新 SQLite 影子库，DDL 重建、参数化分批插入，保留显式及隐式行身份、sequence、schema 与数据摘要，重建索引/视图/触发器，再查完整性和外键。拒绝生成列、未知内部表和不可确认的 rowid 模式，人工专审；全表校验使用现有 A01 工具，随表行数增加内存用量。SQLite 加载阶段暂时关闭外键以容纳循环依赖，提交前强制全库 foreign_key_check；不是 MySQL 的等价事务实现。

完整加载后撤销旧登录、消费旧验证码、清除近期验证记录。除认证允许表外全部业务表逐行摘要一致。源备份再次认证，`report.json` 最后写入；无完整报告一律视为失败，不使用影子库。影子库仍绑定同一测试部署和原密钥；不能跨地区或跨发布版本导入，不能直接搬入活动库，不能成为生产数据。旧业务回执不重发。备份/影子含敏感数据，HMAC 不加密；Windows ACL、磁盘加密由操作员验收。报告与数据迁移仅供可信操作员及本地参考环境，不能防恶意管理员或被篡改的解释器。

## 2. 签名 CI 证据包

```powershell
python -B tools/engineering/release_evidence.py run --file C:/private/test.json --pub C:/private/keys/signing.pub --pin $pin --key C:/private/keys/signing.key --out C:/private/evidence-test --allow-system-compiler
python -B tools/engineering/release_evidence.py verify --out C:/private/evidence-test --pub C:/private/keys/signing.pub --pin $pin
```

`run` 先校验签名源码，运行当前受信任本地 CI，检查必需门禁及日志，再次验证源码，使用同一已固定公钥对应私钥签署 evidence 清单。真实 CI 不通过也可封存证据：命令成功表示封存成功，不表示发布放行。`verify` 验证源码签名、部署摘要、清单签名、完整日志集合和逐文件哈希、报告状态。缺失/增加/篡改日志、源码漂移、错误公钥拒绝。签名范围沿用 managed-v1；测试工具和本地执行环境可信，不防本地操作者伪造证据；文档/测试 fixture 部分不在原签名范围、安装依赖及解释器不封装，真实远程 CI 应独立身份、只读构建制品及 KMS/HSM，不能以该本地演练替代。仅导出源码签名、证据日志、公钥及报告，不导出私钥或数据库。CI 增加真实联合库逻辑迁移和证据专项。保留外部三项门禁为 not_run；所有发布审批始终 false。

## 3. 正式环境执行顺序（待基础设施）

- 两区各自选型并创建 VPC、MySQL 8 候选或获批替代库、专用网络、最小权限的应用/迁移/只读审计账号；正式认证、HTTPS、秘密服务、备份存储、监控与发布服务分别独立。禁止将本地监听器反代到公网。
- 按本轮实际表清单审核每个 MySQL 提案、缺失表及 SQL 特征，优先修复延迟 FK（MySQL 不支持同等延期语义）、部分唯一索引、类型/排序规则、身份密文和查找 HMAC；再实现 repository/连接池、事务锁顺序、并发回归与新环境账号密钥轮换，不可直接执行 SQLite DDL。
- 先创建隔离影子生产型库（无真实用户），执行版本化 DDL、样本导入、逐表/业务流水对账、故障注入、密钥轮换及恢复；确认真实迁移批次、停写窗口和外部订单/通知对账；独立批准后才允许切换，不能把旧快照直接覆盖上线库。
- 真正的 CI runner、制品库、签名授权、审批人、发布策略及回退方案需要受信任外部系统。正式移动包、CDN/监控和灾备演练保持待验收。

## 4. 用户最新排期

A13-02-R1（美术恢复）与 A04-03（第一章正式剧情）延期至后期，不删除任务或资源，不提前关闭对应发布门禁。优先推进基础设施、英雄获取、联网编队、要塞业务、远征及跨玩法经济。A06-04 英雄获取方向为抽卡积攒英雄专属碎片，满足阈值后解锁英雄；参考用户指定的《天地劫》手游方向，不声称复刻其具体规则。概率、保底、碎片阈值、重复抽取、币种及付费方案未批准，不在本任务实现。阵法、绝学替换、形态切换保持冻结，追击保持禁用。
