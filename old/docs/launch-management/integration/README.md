# A00-03 G1 候选整合

基线 `RH-A00-G1-INTEGRATED-002-CANDIDATE`；父基线 `RH-DEV1220-P14-A00-G0-INTEGRATED-001`。原始三分卷及20个补丁通过实际 ZIP 哈希、CRC、成员 SHA-256 及完整覆盖结果核对。补丁总计554次写入，其中191次为治理源跟踪范围，157个独立跟踪路径；最终跟踪源2648个，零漂移。父清单和历史治理原文保存在 `../history/RH-DEV1220-P14-A00-G0-INTEGRATED-001_governance.zip`。

- `merge-receipt.json`：两层精确哈希链，完整前置树与源跟踪树；本轮12个治理修改路径明确记录，完整交付另附校验表。
- `runtime-registry.json`：历史指纹与 A02 本地候选不变；无生产 profile。
- `decisions.json`：仅候选决策及原待审批记录；没有补写正式授权。
- `release-blockers.json`：正式阻断及关闭条件。
- `../g1/README.md`、`../g1/gate-matrix.csv`：本轮联调及验收限制。

运行 `python -B tools/launch-management/verify_integration.py --patch-dir /path/to/original/patches` 可重新核验20个原始补丁。无补丁目录时检查本地记录和实际树。任何业务源码漂移均拒绝核验；允许的治理更新仅由当前交付完整 SHA-256 表核验。正式源基线不代表正式发布；A00-03 为 review，原前置审批、资源、G0/G1阻断仍有效。回滚到新目录解压原 A14-02 或 INTEGRATED-001 与补丁链，不对玩家数据库执行自动迁移。
