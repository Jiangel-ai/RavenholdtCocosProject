# A06-04 / A06-04-R1 / A03-05 / A08-03 — R2 actual project integration

本补丁以用户上传的 A06-04 七个 ZIP 分卷为唯一工程基准，所有 3310 个成员经 CRC、解压后 SHA-256 核验；未提供另行发布的 A06-04 校验表，故以实际上传字节为准。R2 独立候选19个文件已按其交付 SHA 核验，只复用纯规则模块，不接入 `reference_store.py` 或独立库存。原冻结机制、权威引擎归档、原美术/剧情资源未改动。

## 运行

**仅本地开发候选。新数据库必需，不自动迁移旧 A06-04 碎片池数据库。** 保留旧 `starter` 和旧 `/v1/preview/gacha-v1` 模式用于历史测试；新模式使用 `starter-r2` 及 `/v1/preview/gacha-r2`。同一个旧数据库不得切换模式。使用新签名后新建工作区版本；国内签名候选目前已验证，海外仍需地区绑定奖励文件。不要用现有正式数据。

沿用 `docs/launch-management/deployment/managed-v1/README.md` 的私有密钥、公钥指纹 `$pin`、四个独立环境秘密和工作目录。示例（PowerShell，路径须位于工程外，目录及密钥权限按原规则）：

```powershell
python -B -m server.src.online.managed_release sign --environment test --region cn --mode starter-r2 --key C:/private/rh-signing/signing.key --out C:/private/rh-r2-cn.json
python -B -m server.src.online.managed_release verify --file C:/private/rh-r2-cn.json --pub C:/private/rh-signing/signing.pub --pin $pin
python -B -m server.src.online.managed_release serve --file C:/private/rh-r2-cn.json --pub C:/private/rh-signing/signing.pub --pin $pin --workspace C:/private/rh-data --port 8761
```

直接 loopback CLI 亦可：在原本显式 joint + starter 启动命令追加 `--gacha-r2` 并指向全新数据库。原始旧 CLI 不追加该参数则保持旧模式。两种启动都拒绝生产，托管 R2 不接受旧 `/gacha-v1` 路由。

Creator 验收副本的 Fortress 场景启用 `GameLauncher.onlineStoryPreview`，测试身份登录后，在大厅及已解锁要塞可见「酒馆／召唤／编队（R2）」。只有服务器发现接口明确公布 R2 能力才显示。四类池、五个测试期（UP两期）、心愿选择、免费新手预览与二次确认、英雄/碎片、已有成本的升星、编队草稿、召唤历史、原请求恢复均已接入。**新账号无自动召唤券；目前可真实通关0-2后免费使用新手池，普通召唤仅可通过可信测试夹具授券。** 不提供公开自助授券、付费或金币兑换接口。

## 规则及事务

- 79/19/2%，连续40次无SR后每次SR增加0.5个百分点，先扣R后扣S，公式第236抽到100%；不另设硬保底。各期独立，旧期到期拒绝新操作但可重放原回执。十连无S时仅升级最后一个R，SR不减少；全10SR暂保留，需最终确认。连续十次单抽不补S。
- 首次永久英雄、重复专属5/10/60；专属主动解锁5/10/60；同一批按结果顺序判定拥有。原A06 `player_item` 是唯一碎片与券库存，洛恩使用现有 `rh.material.soulfeather.lorn`，其他三个测试专属及万能碎片为本地候选 item ID。所有扣券、碎片、英雄授予、保底、版本、回执同事务，不使用独立参考库存。
- 新手资格读取真实 `player_story_clear` 的0-2（暂定章节），恰好一名SR及至少一名S，免费重抽只更新最新草稿/版本，不发资产；一次确认原子发放。心愿首抽成功锁定；双心愿SR均分；单心愿/UP歪后必中。
- 四个实际成长模板仅用于测试映射：Kai=R, Veil=S, Lorn/Elia=SR。这不是用户批准的稀有度，也不是正式名单。27人名单模板及完整校验器（5 R/10 S/12 SR，其中4剧情SR排除所有池、冻结首发R/S）已保留；在实际名单和成长模板获批前不得加载正式卡池。占位时期为2020–2030/2030–2040，仅验证换期，不是运营时间表。
- 在线永久英雄初始1星、1级，保持原 A06-04；最高6星/65级。原可用升星成本仅洛恩3→4=60、4→5=120、5→6=180。本轮允许在这些已配置成本中使用万能碎片，其他英雄及1→2/2→3不擅自补价。满星兑换费率待定，不开放。原离线演示初始3星不覆盖线上初始1星。
- 主线/远征/PVP编队草稿各自保存，最多4个已有且可用英雄（测试上限），禁止重复实例/模板及他人英雄。当前投影按照原 hero-growth-v1.3 的32位成长掩码及已批准装备加成，未加入未经权威绑定的突破/科技加成。**战斗入场仍固定 A02 档案中的0-1/0-2；不接受客户端自报属性，不以草稿替换剧情角色。自由编队战斗装配、临时角色区分及新权威内容签名仍待后续开发。**

## 验证

```sh
python -B -m unittest server.src.assets.test_gacha_r2 -v
tsc -p tests/tsconfig.view.json
tsc -p tests/tsconfig.view-run.json
# POSIX: R2_CLIENT_BUILD="$(realpath tests/.build-view-run)" python -B -m unittest server.src.assets.test_gacha_r2.JointR2Tests -v
# PowerShell: $env:R2_CLIENT_BUILD=(Resolve-Path tests/.build-view-run).Path; python -B -m unittest server.src.assets.test_gacha_r2.JointR2Tests -v
python -B -m server.src.battle.runtime_v1 verify
python -B -m server.src.economy.summon_r2_economy --out ../r2-economy
```

真实两关22条权威战斗HTTP、免费十连资格/确认、结算/回执重启、Cocos模拟视图真实HTTP的丢响应重试、跨账号、原四维公式校验、装备投影通过。真实Creator、设备、锁定TS5.8.2、完整正式门禁未验收。原治理源仍存在累计候选漂移，未晋升基线；缺失美术及正式剧情延期，PVP赛季后期。

经济表使用已核验的国内奖励样例：两关当前无召唤券/碎片奖励。100次/情景、24行，模拟新手十连后每日0/1/2/3券及0/0/1/2目标已拥有SR碎片（远征假设），不模拟正式升星/付费、不发放任何资源。实际远征尚未开发，参数不构成经济批准。
