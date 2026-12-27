# A13-02 正式资源恢复候选

基准：A08-02-R2 累计精简工程（2932个文件，全部与交付SHA-256一致）。恢复331张原始PNG：DEV1220历史清单SHA-256、DEV1207批准角色资源清单的重叠条目及当前批准角色rig哈希一致；从用户已有 `Ravenholdt_Cleanup_Full_ABC_Backup.zip` 的 library PNG 提取，逐项核对原尺寸、当前SpriteFrame元数据和PNG CRC；不覆盖已有文件，不修改任何 `.meta`。全部475张现有PNG通过Pillow verify及实际解码。不是重新绘制或从预览合成原图。

恢复后：896项PNG引用中475项存在，421项缺失；492个批准角色分件中286个存在，28个角色仍各有缺件；28个rig/448组动作数据完整。两张主线地图依赖存在。现行主线仍缺Elia和Lorn立绘（8处引用）。另有108个UUID及尺寸相符但原始哈希未知的缓存候选，只作为独立审查归档，不能直接覆盖正式工程；其余313个无可用匹配（其中242个有已知原始哈希）。

## 重现恢复审计
在未恢复的A08-02-R2工程副本上，使用本轮工具（可从补丁单独提取）运行：

```sh
python -B tools/launch-management/recover_art.py --root . --backup /path/to/Ravenholdt_Cleanup_Full_ABC_Backup.zip --out ../a13-recovery
```

输出目录必须不存在且在工程外。工具只导出两个ZIP和CSV，不写工程。`verified-recovery.zip` 为已核验缺失图；`unverified-cache-candidates.zip` 中以 `UNVERIFIED_ONLY/` 隔离的图片不能作为批准原图。按清单核对后续恢复。不得删除 `.meta`，不得在未确认原图前清空备份。

## 重击演出复核
旧Cocos模拟测试在normal（当前0.5倍）经过0.35秒墙钟时仅推进0.175秒演出，未达到0.192秒接触时刻。原测试错误地认为已进入命中。现在显式验证五档速率、0.175秒仍处于施法、再推进0.04秒墙钟后出现两条斜线和实际伤害数字。只修改测试，不修改动画速度、表现或引擎。34项断言通过。真实贴图/GPU/Creator仍未验收。

## 验证
```sh
python -B tools/launch-management/test_recover_art.py -v
python -B tools/launch-management/test_audit_assets.py -v
python -B tools/launch-management/audit_assets.py --require-complete
 tsc -p tests/tsconfig.view-run.json
node tests/run-battle-presentation-cocos-mock.js
node tests/run-approved-actors.js
node tests/run-a13-02-actual-actors.js
```
严格资源门禁应继续失败，直至补齐原图。历史Phase4A缺技能图标、DEV1168缺实际分件，继续保留失败。合成纹理注册测试不能代替真实资源。正式资源批准、视觉验收及A00合并状态未变。无战斗机制或数值修改。
