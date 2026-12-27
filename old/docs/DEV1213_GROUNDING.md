# DEV1213 · 死亡贴地表现层接入与重点姿态复验

## 受控表现层接入

使用 DEV1211 的真实透明轮廓（alpha≥32）及原支持分件排除集合，生成 28 类角色的 13,311 个轮廓顶点。只在死亡动作最后 45% 计算同一平滑补偿；保持角色根节点、朝向、世界位置、行动时间轴、事件和所有原始采样数据。轮廓最低点是几何代理，不等于碰撞体或物理支撑面。

`NewActorArtBinding.deathGroundingApproved?: true` 为独立的表现层审核开关。只有通过既有角色身份、概念/视觉和导入门禁的明确新角色映射，且该开关为 true，挂载时才启用补偿；不填写则维持原始姿态。旧角色、未注册角色、Native Spine 路径不受影响。`NEW_ACTOR_ART_BINDINGS` 仍为空，不能使用测试 fixture ID 写入权威系统。撤销开关后重新挂载即可回退；不要在战斗进行中改变正式注册配置。

数据模块由 `node tools/battle-assets/showcase/build_runtime_grounding.mjs` 生成；`--check` 验证结果。生成阶段核对 rig 和分件 SHA-256；运行时以轻量 FNV 指纹核对角色、分件尺寸/顺序及死亡轨道，拒绝不匹配的骨骼数据。这不是安全哈希，不能替代发布前 PNG 哈希验证。新 TS 数据模块未伪造 .meta，首次 Creator 导入须生成实际元数据。该模块增加约 285 KB 源码；真实设备 CPU/内存仍待验收。

## 重点姿态复验

`showcase/compare/dev1213/`：四个既有最差衣摆样本按 4 像素/单位、alpha≥32 重测真实像素掩模。原始及 DEV1212 补偿后的像素交叠均为零。仅搜索不超过四个本地单位的衣摆平移；赫克托、埃德蒙、绯血贵族剑士达到 16 像素目标，玛蕾娜仅两像素。图和 JSON 是单姿态候选，不自动加入播放轨道，不重绘纹理，仍需人工视觉判断。

三个重武器角色各 303 个插值姿态评估既有 4 单位预算、1 单位残差及分件中心链代理。中心链不是人体骨骼 IK，不能证明实际不可达；格雷穆尔步兵及骸生者守卫均超出已有小幅补偿预算，暂保留原姿态。不得强行拉伸手臂或假称已完整双手持握。

## 复验命令

在工程根目录：

```bash
node tools/battle-assets/showcase/build_runtime_grounding.mjs --check
npm run typecheck:view
npm run build:fortress-view
node tests/run-dev1213-grounding.mjs
python tools/battle-assets/showcase/review_dev1213.py
node tools/battle-assets/showcase/review_grip_reach.mjs --check
```

另执行 DEV1210/1211/1212、DEV1207 挂载、DEV1168–1171、正式资源编译及 DEV1209/1208/1206 专项（后者需要实际 DEV1207 HD payload）。见 validation.json。所有挂载均为 Cocos stub；本轮没有运行 Creator、真实浏览器或 Full Gate。阵法、绝学替换、形态切换冻结；追击禁用；权威战斗包与服务器未改。
