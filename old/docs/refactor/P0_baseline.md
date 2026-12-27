# P0：用户上传工程基线与旧测试诊断

## 1. 基线来源

- **唯一输入**：`RavenholdtCocosProject.zip`（本轮用户最新上传）。不使用历史 V15 压缩包覆盖用户修复。
- 输入 ZIP SHA-256：`61ecc08c085ef6dd270f3c31ba6e09d6fb9c2909d254969a96bf829125bd7a81`。
- 原始 `assets/scripts/BattleView/V11TacticalBattleView.ts` SHA-256：`c9bef92eb8bb452fecf02cfeeae8b40f4f98b310765c4b458c2098868e874335`。
- 本地初始 Git commit（仅作为迁移核对用）：`863cd4f66397802df26ff5fe86716d20882a3a29`。
- 实施版本：Cocos Creator **3.8.8** / TypeScript。工程入口 `GameLauncher.ts` 不改。

## 2. 初始代码检查

- 原始大类：**2,297 行**，包含部署/战斗混合渲染、地图和 UI 创建、输入/拖放、预测、详情、地图 pan；详见执行方案 V1.0。
- `renderDeployment()` 标注 `@deprecated`：在最新工程的 `assets/scripts` 内检索，只有该函数定义；其旧 `attachDrag()/drop()` 仅被废弃部署 UI 引用。
- 当前实际部署 UI 使用 `renderDeploymentOverlay()`、`attachDeployDrag()/dropDeploy()`。不得误删它们。
- `captureDrag()/releaseDragCapture()` 是现行地图 pan 和部署拖放的共享全局输入捕获，不属于废弃代码。
- Cocos Creator 的旧布局/纯函数模块已存在，继续复用：`TacticalUILayoutV11.ts`、`TacticalCombatPresentationV11.ts`、`TacticalAreaPresentationV11.ts`、`TacticalInspectionPreviewV11.ts`、`TacticalTouchCoordinatesV11.ts`。

## 3. 修改**之前**的真实测试基线

命令：`bash tests/run-v11-tactical-next-regression.sh`（原版）

| 测试 | 原始上传工程结果 | 备注 |
|---|---|---|
| `tsc` 核心编译 | 通过 | TypeScript |
| `tsc` Cocos UI 编译 | 通过 | 头less `cc` 类型桩 |
| Stage7 核心 | 136 项通过 | 原有 |
| Stage8 布局 | 93 项通过 | 原有 |
| Stage9 表现 | 107 项通过 | 原有 |
| Stage10 范围地形 | 83 项通过 | 原有 |
| Stage10 坐标 | 12 项通过 | 原有 |
| Deployment Fix | 24 项通过 | 原有 |
| Tactical Next Core | 43 项通过 | 原有 |
| Combat Reaction Core | 53 项通过 | 原有 |
| 四份旧 Cocos UI mock | **全部失败** | 依赖旧版 `V11Roster...`、`V11RosterDropFrame` 等固定列表节点 |

以上核心测试合计 **551 项**。原始命令在旧 UI mock 第一份上退出 1；详细堆栈留在 `P0_baseline_test.log`。

四份旧 UI mock 在原始上传版本分别失败：

1. `run-v11-stage10-ui-mock.js`：缺失预期旧触摸节点，读取 `null.touch`。
2. `run-v11-stage10-drag-coordinates-mock.js`：缺失预期旧节点，读取 `null.getComponent`。
3. `run-v11-tactical-next-ui-mock.js`：缺失预期旧触摸节点，读取 `null.touch`。
4. `run-v11-combat-reaction-ui-mock.js`：断言找不到旧节点 `V11RosterDropFrame`。

**分类：已失效的旧测试 UI 契约，不等价于用户当前 Cocos 运行时存在对应失败。** 这些旧文件全部保留，并可通过 `tests/run-v11-legacy-ui-contracts.sh` 手工复查；当前有效行为迁移到 `tests/run-v11-p0p3-ui-mock.js` 和基线几何快照（见 P3）。

## 4. 人工测试边界

当前环境可以编译源码、运行 JS/TS 仿真及资源检查，但没有实际 Cocos Creator GUI / 安卓 / iOS 设备，因此**不能声明真机触控、节点遮挡和动态布局已通过**。用户上传的既有修复必须在 Creator 中作为后续验收依据。具体人工检查见 `P0-P3_迁移与验收报告.md`。
