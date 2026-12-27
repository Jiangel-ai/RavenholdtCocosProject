# DEV1211 视觉诊断及死亡贴地预览

基线 DEV1210。所有原始资源、动作采样、权威定义和服务器保持不变。阵法、绝学替换、形态切换冻结；追击禁用。本轮只修改独立检视工具，不改变正式 Cocos 战场渲染或角色绑定。

## 使用

按 DEV1210 手册启动本机 HTTP 服务并打开 `tools/battle-assets/showcase/`。选择 death 动作，拖到终点，在相同取景范围内比较“死亡贴地预览”开关。默认关闭；开启后，仅在动作后45%使用 smoothstep 逐步施加统一 Y 偏移，终点将身体轮廓最低点对齐 y=0，关闭立即还原。非死亡动作、原始关键帧、各分件相对位置、战斗位移均不变。死亡取景使用保守固定边界，避免播放过程中镜头缩放抖动。

“透明轮廓”显示 alpha>=32 像素单元的凸包，不代表精确不透明形状。身体支撑排除独立武器、盾、包及衣摆/披风分件；身体合并分件内的衣物无法分离。因此地线修正是近似身体对齐，不保证全部衣服/武器不穿地或所有人物真实重心正确。数据使用 rig 的本地显示坐标单位，不是世界物理距离。

持握距离为候选手部中心到武器凸包的最短距离；不同职业并非双手都应接触武器，远程共骨骼角色可能没有独立手分件。接缝间距为关联分件世界轴对齐包围盒的最短距离，正值是潜在分离，零值不证明纹理无缝。报告列出最大候选距离、对应动作/帧/分件、最接近候选手的最大距离及三名重武器角色左右手距离。只用于定位，不自动改写手部轨道或补绘贴图。完整诊断在 `visual-report.json`；所有视觉签核保持待完成。

## 重建与验证

```bash
python tools/battle-assets/showcase/build_visual_hulls.py --check
node tests/run-dev1211-visual.mjs
node tests/run-dev1210-viewer-mock.mjs
node node_modules/typescript/bin/tsc -p tests/tsconfig.view-run.json --pretty false
node tests/run-dev1210-showcase.mjs
```

若有经过审核的新美术，先使用 `build_visual_hulls.py` 重建索引，然后 `node tests/run-dev1211-visual.mjs --write` 更新诊断报告，再执行检查。需要 Pillow 与 Node。原始资源哈希逐项验证；诊断索引可复建。所有28类的9268采样帧、2828死亡插值检查、终点贴地及回退通过。实际 Chromium 导航仍被 ERR_BLOCKED_BY_ADMINISTRATOR 拦截。Creator 原生渲染、最终美术签核、正式注册、生产网络及 Full Gate 未执行。
