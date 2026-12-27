# DEV1210 独立角色动作检视

基线：DEV1209。所有28类角色使用已预置的601个原始资源；不创建权威模板、战斗单位或正式绑定，不修改任何 `assets/`、`server/` 文件。阵法、绝学替换、形态切换保持冻结，追击继续禁用。

## 启动

在完整工程根目录执行（仅监听本机）：

```bash
python -m http.server 8765 --bind 127.0.0.1
```

打开 `http://127.0.0.1:8765/tools/battle-assets/showcase/`。无需 Creator、服务器战斗会话或网络依赖。不要直接双击 HTML，因为模块和 JSON 需要 HTTP。停止时按 Ctrl+C。

左侧搜索角色，中央选择动作、播放/暂停、速度、循环、反向、分件边框及进度拖动，右侧查看立绘、头像、静态图和审核状态。舞台使用全动作保守边界自动取景，地线为原始坐标 y=0；不修改姿态、武器位置和贴地效果。该页面只读，不写入审核，不分配战斗 ID。浏览器 Canvas 根据现有 CocosBattleCutout 的分件顺序、坐标、最短角插值及缩放绘制，不是 Creator 原生场景，也不调用实际权威战斗事件。

## 验证

```bash
node node_modules/typescript/bin/tsc -p tests/tsconfig.view-run.json --pretty false
node tests/run-dev1210-showcase.mjs
node tests/run-dev1210-viewer-mock.mjs
python tests/test_dev1210_browser.py
```

前两个 JS 测试分别覆盖现有 Cocos stub 的姿态数值对照以及 DOM/Canvas stub 的页面控制和绘制调用。Python 浏览器测试需要 Playwright 与 Chromium；本轮 Chromium 导航遭环境管理员策略拦截，未完成真实浏览器测试，不视为通过。实际浏览器、Creator 原生渲染、最终视觉签核、设备性能、权威角色定义、正式注册及 Full Gate 仍待完成。页面自动取景只为检视，不属于视觉缺陷修复。全角色静态图、动作帧与现有注册门禁保持不变。
