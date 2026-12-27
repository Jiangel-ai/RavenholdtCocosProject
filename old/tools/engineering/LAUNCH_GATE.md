# A14-01 G0 发布质量门禁（候选，非生产批准）

基础：CLEAN-002，依次合入 A01-02、A01-03、A02-01、A05-01；Python 3.10+、Node、项目锁定 TypeScript 5.8.2。旧 `gate.py`、`diagnose-gate.py`、`verify-runtime.py` 与历史哈希均保留。

## 执行方式

先创建**独立、干净、可丢弃的工程副本**，不要使用正在运行的工坊或真实数据库所在目录，不要携带生产凭据。备份原图后补齐缺失素材，按需 `npm ci`。清理该副本的测试编译产物，避免残留 JS 干扰。以下命令在副本根目录执行（示例 PowerShell）：

```powershell
python -B tools/engineering/test_launch_gate.py
python -B tools/engineering/launch_gate.py --confirm-disposable-copy --out D:\RH-QA\G0-run-001
```

报告路径必须是工程外的新目录。输出 `report.json` 和各项日志；单项失败不影响无依赖的其它检查，依赖失败标记 blocked，超时 exitCode=124。未运行项目列为 not_run。此工具不是生产授权工具，`productionApproved` 始终为 false；现阶段执行退出非零是预期的发布阻断，不得据此修改测试以求绿灯。原有完整 release 门禁仍须执行：`python -B tools/engineering/gate.py release --report ...`；也可使用 `diagnose-gate.py release --report ...` 收集失败。新工具不是旧全量门禁的替代品。

本轮新增的开发/正式场景源输入隔离：

```powershell
python -B tools/engineering/release_scenes.py inspect
python -B tools/engineering/release_scenes.py stage --out D:\RH-QA\scene-input-001
node tools/verify_final_project.js --root D:\RH-QA\scene-input-001
```

`release-scenes.json` 固定 5 个正式场景及 UUID、1 个开发场景及 UUID。stage 不修改原工程，拒绝未知场景、孤立场景 meta、UUID 不匹配、开发场景 UUID 引用、显式开发场景路由、符号链接以及已有目标目录；仅复制 Cocos 项目输入白名单，省略 DEV1220.scene 和其 meta，保留其他资产原字节。输出附带 SHA-256 清单。它不是完整工程，也不是安装包：无 Node 依赖、缓存、工坊、服务端、编辑器个人配置；仍包含被现有代码依赖的开发辅助脚本。Creator 导入、打包及实际 APK/IPA 场景/脚本/调试认证检查需另行完成。旧 `verify_final_project.js` 默认仍严格要求 5 场景；新 `--root` 仅允许针对独立输入副本执行相同检查。不要直接从开发工程打正式包。

## 门禁处理原则

| 检查 | 决策 |
|---|---|
| A02 新版权威归档 | 校验当前源码与 62 项归档；仅候选，不授权生产 |
| DEV131 历史归档 | 独立校验并保留 |
| DEV1143 旧 current 指纹 | 不重写旧哈希；漂移仍阻断，A00/A02 批准新正式 profile 后专项迁移 |
| 冻结机制 | 不更改阵法、绝学替换、形态切换；追击 followup 禁用；既有剧情追兵的 enemyAI.kind=pursuit 是移动 AI，不是追击追加攻击 |
| 旧剧情事件及账号回归 | 保留失败测试，交 A04/A05；不得擅自恢复或删除事件 |
| 资源完整性 | 不补占位 PNG；真实资源完整性单独强制检查 |
| 联网测试 | 本地账号、地区、资产、恢复、权威战斗及发布回归；不当作生产压力/安全认证 |
| 真实工坊联合版本 | 本工具默认不注入临时素材或从外部环境继承 fixture；专项真包测试未运行，另行验收 |

A14-01 不更改游戏业务、角色动画、剧情、伤害数值、冻结规则、历史运行时或生产开关。A00 合并审批待办；真实设备、签名、生产环境、完整资源、版权及发布全量验收待办。详见交付报告和 `launch-handoff.json`。
