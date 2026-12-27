# BASE-03：0-2 剧情事件回归（待策划审批，不是已修复）

依据 `tools/story-studio/scenarios/0-2.json`、`assets/resources/v11packs/story-battles.json`、`assets/resources/story/dialogue_scripts.json` 和 `tests/run-story-s34-battle.js`。

| 现行事件 | 触发器 | 表现 ID |
|---|---|---|
| s02-start | 战斗开始 | presentation-2 |
| s02-start-exit | 战斗开始 | presentation-1 |
| s02-pursuer-near | 任一追兵距任一主角三格以内 | supernear-1 |
| s02-escape-guide | 任一主角进入逃离区 | victory-1 |
| s02-time-warning | 回合达到8 | 1-1 |

旧测试仍要求 s02-round2 及 s02-pursuer-attack，两者均不在现行源及离线包中。重新执行原测试：模拟撤离，第4轮 victory，两角色 withdrawn，实际事件 `[s02-start,s02-start-exit,s02-escape-guide]`；旧 s02-round2 断言失败退出，后续故意拖延分支因此尚未执行完毕。不能将 s02-pursuer-attack 的缺失认定为已经复现的第二次运行时断言失败；它是静态合同缺失。回合8提示的文本为「10回合了！！」，应由制作人核对提示含义。其他现有提示也有待剧本验收。

## 建议决策（须批准）

A. 以现行五个事件为准（推荐，如这是最新设计）：保留机制，仅由 A04/A02 按已批准语义提交新测试，A14 合并；验证开始两段、接近、进入区域、回合8、超时、正常撤离、失败及重复触发保护。测试应覆盖触发语义而非简单去掉旧断言。旧历史版本仍保留历史合同。

B. 恢复旧事件：制作人给出两个旧事件的实际触发器、演出内容、优先级、次数及是否与现有提示并存；A04 修改源，A05 编译，A02/A14 验证，不能仅恢复名字。

C. 重新设计：先交 0-2 完整事件表，确定回合8/10文字、近身/攻击是否需要独立演出，再进行源与测试同步变更。

本轮选择：未批准任何方案；BASE-03 保持开放。
