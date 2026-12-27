# DEV1217 剧情展示与技能表现演练

## 使用范围

基线 DEV1216。此版不修改正式 `assets/`、`server/`，正式角色注册仍为空。26类演练单位、七组2对2场景、单位数值、技能ID、费用、范围、元素、效果、反应、战斗规则全部保留。演练副本不可发布，也不可覆盖回原工程。

## 安装及运行

在未演练的 DEV1217 工程根目录执行：

```bash
python tools/battle-assets/characters/stage_dev1217_lab.py --dest ../Ravenholdt_DEV1217_REVIEW_ONLY
```

工具先核验输入哈希，然后生成独立副本，在副本中安装 DEV1216 战斗演练和 DEV1217 额外组件、源模板技能表现映射及静态剧情注册项。不会写入原工程。打开副本的 Creator 3.8.8，完成实际资源导入，建立两个独立空白 Canvas 场景（建议横屏 1280×720）：

- 战斗：挂载 `Dev1216BattleLab`，`scenarioNumber=1..7`；已有 `startImmediately`、`staticOnly` 可用。演练包及 ID 保留 DEV1216 命名，便于历史记录对照。
- 剧情：挂载 `Dev1217StoryLab`，`scenarioNumber=0` 显示三场景选择菜单，1/2/3 直接开始瑟琳/塞弗林/双人展示；完成或跳过返回菜单。复用原对话推进、历史、自动、暂停、说话人变暗及布局。七句为 dev_demo，不是官方台词。只展示静态高清立绘，不注册战斗身份，不写剧情进度，不启动网络。

角色技能配置在 `tools/battle-assets/candidates/DEV1217-lab/skill_plan.json`。78个显式映射覆盖26角色各1普攻+2职业技能。按实际源单位模板 ID（去除既有剧情/装备克隆后缀）和实际技能 ID 同时匹配；未匹配返回原 profile。改变的仅 `casterMotion`：五个重武器角色普攻改重击、战士护卫改 guard、主祭治疗改 heal，游侠弹幕改 attack_heavy；其余依现有动作。保留原 profile 的 label、palette、targetMotion、impactStyle、castSeconds、impactSeconds 及其他字段；不会生成额外伤害事件，不等同于正式角色专属技能。动作切换可能影响视觉节奏和关键姿态，需本地验收。敌我方身份、伤害、技能触发、阵法、绝学替换、形态切换及追击均未更改。

剧情双人布局按横屏制作；狭窄竖屏尚未设计/验收。角色用途、职业和技能均为演练假设，不代表最终批准。

## 最小开发检查（可复现）

在演练副本中：

```bash
node node_modules/typescript/bin/tsc -p tests/tsconfig.dev1217-lab.json --pretty false
node tests/run-dev1217-lab-smoke.js
```

检查全部78对映射、旧单位和未知技能回退、实际事件导演的重武器普通攻击与伤害反馈、三场剧情页面推进与说话人高亮、菜单回退和销毁。SpriteFrame 为 Cocos 桩，使用真实 PNG 尺寸，不是 GPU 验收。完整离线/Creator/实机、视觉签核和平衡性由用户执行。本版不重复跑 Full Gate。删除独立演练副本即回退。
