# A00-03 · G1 本地候选验收与新基线

**开发候选通过完整性核验，正式 G1 不予放行。** 本地验收使用签名的国内 starter 模式、真实 HTTP、锁定 A02 权威引擎、SQLite 与可信测试时钟。正式身份供应商、原图、设备、审批等条件未满足。候选基线 ID `RH-A00-G1-INTEGRATED-002-CANDIDATE`，不是生产发布或正式 G0/G1 accepted。

## 本轮实际证据

- 前置 A14-02 累计包 SHA/CRC、3285个文件逐项核对一致。独立验证 INTEGRATED-001 三分卷及2778成员、串行20个覆盖 ZIP 554次写入，重建3285文件完全一致。治理源2648项零漂移；源范围191次写入、157个独立路径。原历史治理归档保留。治理新增和更新另由完整交付清单核验。
- `test_g1_http.py` 在新治理工具树上重新签名并执行：真实0-1(5指令)、0-2(17指令)均胜利；四项任务领取及重试；已拥有测试洛恩/艾莉亚获得实际首通经验，实际到账精露用于成长，预置测试单手剑穿戴；正常大厅升级、保护拒绝非必要金币支出、大厅5级及首次6小时720金币，任务和资源对账；1-1解锁但内容尚不可战斗。托管 HTTP 监听重启，原结算回执与版本不变；备份恢复含两条结算和四条任务记录，旧令牌失效。英雄/装备通过可信夹具预置，不是正式英雄获取或保证随机装备掉落。时钟推进不代表真实数天试玩。
- 62项选定业务回归（托管13、主线要塞13、启动经济12、奖励批次24）；15项治理专项，最终G1新增1项。A02运行时62文件、源台账58任务；系统TS5.8.3类型检查、视图编译与A14客户端部署隔离通过。
- 初次G1专项对建筑重试要求全回执相等，实际合同标记 replayed 并返回当前快照；第二次对资源不足误期望200，实际HTTP409/业务2003；修正测试而不修改服务端。最终完整G1路线复跑通过。客户端实际画面、真实手机、完整工坊和正式身份未验收。

## 复验

```bash
python -B tools/launch-management/manage.py verify --details
python -B tools/launch-management/manage.py ledger
python -B tools/launch-management/verify_integration.py --patch-dir /path/to/patches
python -B tools/launch-management/test_g1_http.py -v
python -B -m unittest server.src.online.test_managed_release server.src.fortress.test_story_fortress_v1 server.src.economy.test_starter_review server.src.assets.test_reward_batch -v
python -B -m unittest discover -s tools/launch-management -p 'test_verify_integration.py' -v
python -B -m unittest discover -s tools/launch-management -p 'test_manage.py' -v
python -B tools/launch-management/audit_assets.py --require-complete
python -B tools/launch-management/audit_mainline.py --strict
```

## 正式阻断

421张PNG缺失，28名角色仍缺分件；8处剧情立绘引用；旧DEV1143四文件指纹不符；旧0-2事件 s02-round2/s02-pursuer-attack 未匹配；工坊全量复验尚未执行；锁定TS5.8.2未安装；正式身份/自由编队、正式经济规则、真实设备及生产服务未验收。原G0、跨所有者和受保护资源审批未关闭；`preflight A00-03` 仍拒绝（review及A00-02未accepted）。不自动审批、不改变原玩法、资源或数值。无数据迁移。详细见 `gate-matrix.csv`、`../integration/release-blockers.json`。
