# DEV1214 · 新角色静态／动态表现切换与回退

## 实际表现层接入

`V11TacticalBattleView.setRegisteredActorAnimationEnabled(enabled: boolean): boolean` 是会话内的表现层回退接口（尚无面向玩家的新设置按钮）。仅对通过已有正式身份、概念、视觉、Creator 导入门禁的新增角色映射生效。默认开启动态表现；传 `false` 时，撤销这些角色的动作句柄、销毁动态节点并释放其分件引用，恢复地图静态图或原文字占位。传 `true` 时重新加载并从待机开始，只有完整挂载后才隐藏静态图。命令忙碌、有未播完的表现事件或无 actor manager 时返回 false，不执行切换。重新 bind 会创建新的表现会话；设置不写入存档。

新角色静态图使用完整透明画布（`Sprite.trim=false`），与已有 256px 画布的脚底锚点及 Cutout 缩放合同一致。仅镜像静态图节点，保持名字占位、交互区、足底标识、血条和权威坐标。角色同一身份回退及重新挂载时保持最后水平朝向。注册身份、初始朝向或独立死亡贴地批准发生变化时，旧动态挂载不能继续复用；旧回调被拒绝。正式映射是静态配置，不支持在运行中编辑注册表；静态美术映射改变需要正常地图重绘。生产绑定依然为空。旧角色、旧 Native Spine、旧资源 UUID、战斗包及服务端无变更。

## 重点纹理候选

`tools/battle-assets/showcase/compare/dev1214/` 中的玛蕾娜后衣摆隔离纹理由原 121×310 PNG 的透明边缘进行受限邻近色补绘：仅在 DEV1213 治疗 t=0.5625 的躯干邻近区域，最多 8 个源纹理像素，保持原有 alpha≥32 像素及画布不变。104 个源像素变化，实际 4 px/unit 栅格交叠从 2 增至 13，未达到 16 目标。保留候选和对照图，不替换运行纹理，不自动使用单姿态偏移；仍需专业纹理与视觉收尾。三名重武器残差继续保留，不强行移动或拉伸手臂。

## 验证

```bash
node node_modules/typescript/bin/tsc -p tests/tsconfig.view.json --pretty false
node node_modules/typescript/bin/tsc -p tests/tsconfig.view-run.json --pretty false
node tests/run-dev1214-actor-rollback.js
node tests/run-dev1213-grounding.mjs
python tools/battle-assets/showcase/build_dev1214_seam_candidate.py
```

新专项用真实 PNG/rig、28 个隔离 fixture ID、现有缓存及地图可见性/深度方法、Cocos stub。覆盖主动回退、成功重新挂载、过期加载、超时、缺失资源、父节点迁移、朝向、缩放、身份更换、旧角色保护及命令/事件边界；不等同于 Creator/GPU 实测。修正了测试桩 Node.addChild 跨父节点迁移时错误地脱离旧父节点自身而不是子节点的问题；实际 Creator 使用自身 Node 接口，不改引擎。重新执行历史动画、静态图集成、城堡 View、角色挂载、检视器数值及贴地回归，见 `docs/validation.json`。真实浏览器/Creator/Full Gate 未执行。

阵法、绝学替换、形态切换冻结，追击禁用。未分配权威模板、未改变技能或数值、未伪造元数据。
