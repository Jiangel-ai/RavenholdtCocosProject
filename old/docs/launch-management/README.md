# 正式开发治理入口 · A00-03

当前开发候选基线：`RH-A00-G1-INTEGRATED-002-CANDIDATE`。基于 INTEGRATED-001 原始三分卷及其后20个补丁独立重建；G0 和正式 G1 尚未获验收，禁止生产发布。原治理资料见 `history/RH-DEV1220-P14-A00-G0-INTEGRATED-001_governance.zip`，本轮验收见 `g1/README.md`。

接手先读根目录 `AGENTS.md`、V2 规划的对应 Agent 小节及 `tasks.json` 对应任务。58项原任务编号及依赖保留；子任务仅登记候选交付，不新增正式审批。`observedDeliveryFiles` 是交付历史，`pendingCrossOwnerFiles` / `pendingProtectedFiles` 不等于批准。写入路径、共享文件归属、受保护资源、前置任务需按原门禁获批；不能自行补齐 approved 字段。新增工作不得覆盖用户本地修改。阵法、绝学替换、形态切换冻结，追击禁用，PVP/赛季延期。

```bash
python -B tools/launch-management/manage.py verify --details
python -B tools/launch-management/manage.py ledger
python -B tools/launch-management/verify_integration.py
python -B tools/launch-management/verify_integration.py --patch-dir /path/to/original/patches
python -B tools/launch-management/manage.py owner assets/resources/story/story_catalog.json
python -B tools/launch-management/manage.py preflight A04-03 assets/resources/story/story_catalog.json
python -B tools/launch-management/audit_assets.py --require-complete
```

`manage.tracked` 的源哈希不包含媒体本体、治理文件、缓存或草稿。完整包另附逐文件校验表。`verify_integration` 校验父清单、原始补丁链及媒体等完整前置树（治理更新路径明确排除，由交付清单独立核验），不是签名或生产审批。不得在有用户新改动的工程上直接覆盖。旧运行时指纹保留；正式 A02 profile 与资源、经济、设备、真实身份及生产服务的门禁见 `integration/release-blockers.json`。回退应使用旧包和对应独立数据库，不自动迁移或覆盖数据。
