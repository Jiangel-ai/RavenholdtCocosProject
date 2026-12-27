# A/B/C 精简候选验证（2026-12-13）

- 以原始分卷、九次补丁至 A06-01 和上一清理候选 CLEAN-001 为基准。原工作工程未修改。批准路径共 19 处（A 10、B/C 9），4,936 个文件，176,481,080 bytes；其中 A 类 323 个文件、4,771,580 bytes。原清单路径和大小逐项一致。全量外部 ZIP 和 A/C 独立归档均逐文件 SHA-256 校验通过。清理工具仅按批准路径操作，测试副本中再生成的缓存不进入交付树。
- 与原工程逐文件核对：非批准文件误删 0，非治理文件内容改动 0，当前 `.story-studio/draft.json` 字节不变。已审核角色、原 `.meta`、制作源、历史运行时和测试源码保留。批准 A 类不属于源码基线；CLEAN-002 相对 CLEAN-001 的跟踪源码哈希无变化。历史治理快照保留。
- `python -B tools/launch-management/manage.py verify`：2470/2470，missing=0、added=0、changed=0；`python -B tools/launch-management/manage.py ledger`：58 项，无错误。A00/A01/A06 仍是 review，未批准的业务门禁未降级。
- `python -B -m unittest discover -s tools/launch-management -p 'test_*.py' -q`：23/23（含9项清理工具专项，覆盖预览、备份恢复、冲突、链接、ZIP路径、备份位置、计划漂移及未批准同级路径保留）。
- 独立验证副本使用全局 TypeScript 5.8.3（非锁定版本5.8.2），从无批准编译产物状态重新编译 `tests/tsconfig.core.json` 与 `tests/tsconfig.view-run.json`，均通过。`node tests/run-approved-actors.js`：28角色、448动作、28剧情挂载通过（模拟纹理）；`node tests/run-story-turn-modes.js`：161项；`node tests/run-story-s35-route.js`：15项通过（部分缺图回退）。
- `python -B -m unittest server.src.assets.test_ledger server.src.online.test_realm_boundary -q`：25/25。
- 既有门禁仍失败：正式场景检查存在 DEV1220 开发场景；四个权威运行时指纹不一致；0-2旧剧情事件断言。未改写测试或哈希绕过门禁。
- 未执行 Creator 真实资源导入、全量测试、生产部署或联网 npm ci。上传归档本来缺少原始 PNG，本包为完整的精简代码工程及归档内已有资源，不是完整美术或正式发行版。用户本地后续修改需自行比对并保留。
