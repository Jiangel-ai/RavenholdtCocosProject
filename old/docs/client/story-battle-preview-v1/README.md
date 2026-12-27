# A03-02 权威主线战棋视图（开发候选）

前置：INTEGRATED-001 + A08-01 + A06-02 + A02-02 + A03-01。本文件补充并取代 A03-01 README 中“没有手动战棋”的限制；其余地区、身份、启动及原生安全存储限制仍然有效。仅 127.0.0.1 本地测试身份，不连接生产、不写离线存档，不改变正式场景。

## 使用

恢复本地完整原图（保留 UUID、现有审核素材），`npm ci` 后 Creator 3.8.8 打开工程副本。按 `docs/client/story-preview-v1/README.md` 配置地区独立密钥和私有测试库，启动 `--test-auth --story-settlement-preview --story-preview-origin http://localhost:7456`；浏览器 Origin 需与预览实际端口一致。仅临时勾选 Fortress/GameLauncher.onlineStoryPreview（正式必须 false）。选择地区，独立开发身份登录 → 主线 → 战前对白/提示 → 权威战棋。

操作沿用原 V11 视图：点击可控英雄、移动目标/技能、确认或待机；服务器确认后根据持久化事件队列演出。无本地战斗存档/奖励。初始恢复以当前服务器检查点为准，不重播整场。动画速度仍使用既有 0.5/1/2/3/5 倍、暂停、跳过；没有替换动画和角色资源。设置中“服务器同步／恢复连接”拉取权威状态，“退出／放弃战斗”提供保留票据或明确放弃。真实地图默认交替制，所以没有结束阵营回合按钮；仅阵营制且服务端当前蓝方可行动、未阻塞、无演出时显示并允许发送一次 `endFaction`。不会批量本地 endHero，也不会代为确认剧情。

战中事件使用已有脚本，候选验收中 bubble 也按显式对白确认处理（避免计时自动提交）；没有对白的事件显示明确确认。战后根据实际结果播放原有对白，显式结算后展示服务器回执中的账号经验、等级、首通和当前节点；响应丢失后复用原 outbox 请求，恢复原结算/放弃回执。未配置装备、英雄经验及材料不发放。1-1 仍未制作战斗。

## 安全边界

`StoryPreviewBattleView` 将 `OnlineBattleSessionAdapter` 绑定现有 `V11TacticalBattleView`。本地 V11 仅预测、投影；所有提交通过原服务器 step、请求编号、事件批次及检查点。校验归档原始内容/引擎指纹（既有 client ticket pin），并额外核验 JsonAsset 解析后排序 JSON 的 SHA-256；对白也独立锁定。候选浏览器须有 `crypto.subtle`、TextEncoder（localhost 安全上下文），原生适配尚未验收；不支持时明确拒绝，不降级到离线。若工坊内容或对白变动，须由 A05/A02/A03 重新锁定联合版本，不手改哈希以绕过校验。服务器状态与本地投影核对阶段、胜负、回合、行动方、可控单位及待确认事件。失败时锁住战斗 UI，并保留待确认请求；恢复前不继续提交。

## 测试

```sh
npm run typecheck:view
npm run build:fortress-view
python -B -m unittest tests.test_a03_battle_view -v
node tests/run-a03-end-faction.js
python -B -m unittest tests.test_a03_story_preview -v
python -B -m unittest server.src.battle.test_authority_v1.RuntimeTests.test_four_mode_first_side_combinations -v
node tests/run-final-scene-routing.js
node tests/run-story-turn-modes.js
node tests/run-approved-actors.js
python -B -m server.src.battle.runtime_v1 verify
```

本次实际使用系统 TypeScript 5.8.3。主线视图测试是 Cocos headless shim + 真实 loopback HTTP，调用实际交互控制器、点击剧情及结算按钮；不是 Creator GPU/手势/原生 Spine 验收。正向阵营按钮用独立合成视图/事件源，四种回合及先手组合由真实归档 runner 验证；未改变真实关卡模式。缺失原始 PNG 导致真实角色在本测试中走静态回退。历史 `run-battle-presentation-cocos-mock.js` 重击双斜线断言失败在上一版同样可重现；保留失败，不修改其预期。所有原发布阻断项继续有效。

## 合并回滚

待 A00 合并登记；A02 审核两个 Online 文件，A14 审核测试，A13/A14 完整媒体及实机验收。关闭本地验收入口、备份测试库，按 handoff 前置哈希恢复四个旧文件并移出新增文件；不删除任何正式数据、工坊草稿或角色资源。A03-01 已交付文档及历史回执原样保留。本任务未改 server、战斗引擎、场景、数值、剧情源及资源。阵法/绝学替换/形态切换保持冻结、追击继续禁用。
