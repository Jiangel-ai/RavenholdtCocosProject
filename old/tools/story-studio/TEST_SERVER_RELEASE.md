# A05-01 工坊 → 双地区本地测试服发布

本入口使用已有的剧情工坊「联合发布」，不增加另一个编辑器，不直接修改正式资源。请先阅读 `AGENTS.md` 和 `server/src/battle/architecture/studio-release/README.md`。当前仅用于 local-test；不得暴露到公网，不得用于真实玩家账号或奖励结算。

## 1. 在工坊生成候选版本

在工程根目录（Windows PowerShell 示例，Python 3.10+、Node 20+、TypeScript 5.8.2）：

```powershell
npm ci
npm run build:ravenholdt-v35-dev123
node tools/story-studio/server.js
```

使用终端输出的本地地址，进入原有联合发布页面：选择已发布内容或已保存草稿 → 联合编译 → 检查差异 → 明确确认发布。此操作生成 `.story-studio/joint-releases/versions/<工坊版本ID>/release.json` 与 `runtime/`，不会覆盖正式游戏资源。工坊已有草稿仍保留。若 `STORY_INVALID` 指出缺失 PNG，须从你的完整工程美术备份恢复原图；不要跳过资源门禁或用测试占位图正式发布。

## 2. 导入到独立验收存储

另开终端，设置绝对、私有且位于工程之外的存储目录。示例以 CN 为目标；GLOBAL 使用独立 `--region global`，其余命令一致。

```powershell
$store = 'D:\Ravenholdt-test-releases'
$source = '.story-studio/joint-releases/versions/<实际工坊版本ID>'
python -B -m server.src.battle.studio_release --store $store --region cn stage --source $source
python -B -m server.src.battle.studio_release --store $store --region cn status
```

`stage` 验证源 SHA-256、35 个工坊运行时 JS 与 A02 权威归档的对应字节、冻结字段、关卡和固定阵容，并用锁定的 A02 引擎启动全部候选主线关卡。仅保存不可变候选，不自动激活。记录输出的 `id`（测试服版本 ID，不等于工坊 ID）。`rulesChangedFromA02` 表示候选的全局规则与 A02 默认测试包不一致；不能视作正式数值审批。`candidateCounts` 为候选包中的定义数量。

## 3. 显式激活并导出客户端验收数据

```powershell
$id = '<stage返回的64位测试服版本ID>'
# 首次激活：expected 为 none。已有 active 时必须填 status 所示旧 ID。
python -B -m server.src.battle.studio_release --store $store --region cn activate --id $id --expected none --confirm
python -B -m server.src.battle.studio_release --store $store --region cn export --id $id --out 'D:\Ravenholdt-test-client-content'
```

导出目录必须不存在。内容包括战斗包、剧情目录、对白、地图注册表和关卡源摘要，以及逐文件 SHA-256 清单。不是完整客户端资源包，不包含 PNG、音频、地图实际文件、Cocos 场景或发布权限，不自动覆盖工程。A03 后续负责验证版本一致性并接入客户端。

## 4. 启动本地测试监听器

按 A01 文档配置本地区三项独立密钥环境变量（`RH_CN_AUTH_SECRET`、`RH_CN_PHONE_SECRET`、`RH_CN_ENCRYPTION_SECRET`；海外用 `RH_GLOBAL_` 前缀），不得使用真实生产密钥；命令本身不会提供或记录密钥。A01 的本地测试账号接口必须显式启用。

```powershell
python -B -m server.src.battle.studio_release --store $store --region cn serve --port 8785 --test-auth
```

只在 `127.0.0.1` 监听；账号注册/登录使用独立的开发身份，测试数据库位于 `<store>/cn/sessions/<测试服版本ID>.sqlite`。调用 A02 的 `/v1/preview/authority-v1/battle/*` 接口，携带 `X-RH-Realm: cn.local-test` 和有效开发账号令牌。不得将正式玩家数据库复制到此目录。新版本需要重新创建测试账号/档案，不跨版本迁移玩家资产。

## 5. 切换、回滚与进行中的战斗

先 `stage` 新版，再以当前 active 作为 `--expected` 激活。开启新版监听器（不同端口，仍使用同地区私有存储）；旧监听器继续服务已签发会话及重复请求，但不会接收新的入场请求。切换不自动改端口或将令牌迁移至另一版本。旧战斗可在原端口结束；若旧进程退出，可在当前新版仍生效时，以 `serve --id <旧测试服版本ID> --port <原端口> --test-auth` 重启旧监听器恢复。旧版本仍拒绝新入场，不必为恢复旧战斗回滚当前版本。

回滚与激活使用同一命令：目标是旧 ID，`--expected` 填现行 ID。历史版本目录和版本数据库不得删除。仅当确认旧进程、会话及留存要求均已处理，才能另行归档。服务异常退出留下 `publish.lock` 时，先确认该地区无发布、激活、入场操作及进程在使用锁，再由管理员手工清理；禁止盲目删除锁。

## 6. 验收

```powershell
python -B -m server.src.battle.runtime_v1 verify
python -B -m unittest server.src.battle.test_studio_release -v
# 真实工坊版本的端到端测试（需恢复实际美术资源并生成上面的工坊版本）
$env:RH_A05_STUDIO_FIXTURE = (Resolve-Path $source).Path
python -B -m unittest server.src.battle.test_studio_release.ReleaseTests.test_real_studio_joint_release -v
```

所有工具仅供本地验收。正式内容审批、完整资源验收、资产奖励、真实账号、客户端热更新、实际测试服务器部署、生产发布签名和权限仍需后续任务完成。现有编译器仍只支持已编译的 0-1 / 0-2 两节主线；新增关卡扩展由 A04/A05 后续协作，不擅自改变游戏机制。
