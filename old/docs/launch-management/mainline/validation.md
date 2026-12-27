# A04-01 验证证据与合并说明

开发基线 RH-DEV1220-P05-A00-G0-001；先装 A00-01/A13-01 联合补丁，再装本补丁。无游戏源或资源变动。A00 同步更新 `ownership.json` 和 `tasks.json`，不把本地合并视作已验收；A04-01 保持 blocked，A04-02 仍 queued。若本地台账有新进展，先比较并合并 A04-01 记录和新增所有权规则，不直接覆盖别的任务状态。`file_owners.csv` 为上一基线快照，未重写；当前规则优先。

| 检查 | 本轮结果 |
|---|---|
| `manage.py verify` | 2458 个基线文件一致，无增删改 |
| `manage.py ledger` | 58 项任务合法 |
| `python -m unittest discover -s tools/launch-management -p 'test_*.py' -v` | 14 项通过（含4项新增） |
| `audit_mainline.py` | 42 节；6 个源/编译事件；结构错误 0 |
| `audit_mainline.py --strict` | 预期失败：旧测试引用两个现行缺失事件 ID |
| `python tools/story-studio/compile_scenario.py` | 成功，未发布；manifest 与当前 offline_battle_catalog.json 完全相同 |
| `node tests/run-story-s35-route.js` | S35_ROUTE_OK 15；精简归档缺图警告仍存在 |
| `node tests/run-story-s34-battle.js` | 第4轮撤离胜利后旧 s02-round2 断言失败，保留失败，不修改旧测试 |

`candidate`（本次只读编译）：`82b7faede458449a435b196ab0f63defadac7261144335b76495d92aaf517b6d`。

未执行生产部署、线上真实流程、Creator 画面验收、设备性能、全门禁；编译通过不等于剧情正式验收。已知 BASE-01/02/04/05 保持开放。回滚：备份旧台账和所有权文件后覆盖；如需回滚本次治理补丁，恢复那两文件、移除本次新增的 mainline 目录和两个 Python 文件；不需回滚任何业务源。若新任务已引用本目录，先协调 A00，不直接删除。
