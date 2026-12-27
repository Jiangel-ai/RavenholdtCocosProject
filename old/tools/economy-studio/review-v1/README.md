# A05-02-R1 装备属性、新手任务及阶段奖励审核工坊

只读审核扩展，与 A05-02 的运行奖励候选格式分离。没有任务执行器、领取接口、玩家数据库写入、资产授予、自动发布或运行属性修改。仅支持 A02 默认权威内容与 A07 联合候选，地区必须明确指定。

## 本地使用

从工程根目录：

```sh
python -B -m server.src.battle.economy_studio compile --draft server/src/battle/architecture/economy-studio/example-draft.json --out ../rh-reward-candidates
```

下列命令中的 `REWARD` 为上一步输出的完整 SHA-256 文件路径，而非文件内容。输出文件不得已存在（编译的不可变文件可重复生成相同字节）。

```sh
python -B -m server.src.battle.economy_review_studio catalog --reward-file REWARD --region cn --out ../review-catalog.json
python -B -m server.src.battle.economy_review_studio template --reward-file REWARD --region cn --out ../review-draft.json
python -B -m server.src.battle.economy_review_studio example --reward-file REWARD --region cn --out ../review-example.json
node tools/story-studio/server.js
```

打开 `http://127.0.0.1:4173/economy-review.html`（或原经济工坊中的新入口），导入同一地区、同一奖励版本的目录与草稿。表单支持首通五种资源、四个未实现装备的属性提案、两种已登记道具的数值／说明提案，以及一次性任务图。输入变更保存在页面内存，重新导入会替换当前草稿；离开页面前请主动下载。客户端校验只用于辅助编辑，权威校验以 Python 为准。0 资源表示省略该项。

```sh
python -B -m server.src.battle.economy_review_studio compile --reward-file REWARD --region cn --draft ../economy-review-draft.json --out ../review-releases
python -B -m server.src.battle.economy_review_studio verify --reward-file REWARD --region cn --file REVIEW --out ../verified.json
python -B -m server.src.battle.economy_review_studio export-manifest --reward-file REWARD --region cn --file REVIEW --out ../joint.json
```

`REVIEW` 是上一步编译的完整 SHA-256 文件路径。编译候选本身不能作为 A05 奖励文件使用；只有显式导出的 A07 原格式 `joint.json` 可供独立联合测试服使用（`--story-fortress-file` / `--story-fortress-sha`），需新数据库和显式启用参数，不能自动激活。任务和属性提案不会随该清单导出。两关原奖励版本须同时匹配。

## 合同

- 属性：现有3种已实现装备只读。4种未实现装备允许填写 HP/ATK/PDEF/MDEF 基础属性与各自16位掩码，按现行最高位先行算法生成+0至+16参考值；不赋予任何品质、掉落、装备资格，不写入实际属性表。特殊效果不在本轮范围。
- 道具：现有两种模板，只允许候选经验值或洛恩3/4/5星升星成本及说明，不增加效果类别、未知模板、货币或体力药剂。实际 A06 成本与经验不变。
- 任务：`newbie.*` 唯一 ID；条件为0-1/0-2首通或大厅1–5级，支持前置任务图。每任务为一次性固定奖励设计，允许空奖励引导；只使用已登记物品、五种资源及已实现装备品质。拒绝循环、缺失前置、未知字段、重复奖励和超过100条展开资产行。无日常重置、随机任务奖励、直接英雄经验或客户端资格。拓扑通过不等于任务可达性或经济闭环。
- 预算：主线首通资产、联合首通资源、所有一次性任务分别统计，合计为分项上界（随机奖励不同分项不一定同时出现；不包括重复胜利、英雄经验和账号经验）。任务是额外奖励，非自动抵扣。示例采用 A08 精简启动方案，四个任务均无额外奖励，避免重复发放；不解决自由消费导致的金币缺口。
- 绑定：A08 审计、原奖励 SHA、地区、要塞内容及热点指纹；首通资产与资源合计不超过100行。审核编译结果另有独立 SHA。未批准的值不可写入运行系统。

## 验证

```sh
python -B -m unittest server.src.battle.test_economy_review_studio -v
node tools/economy-studio/test-review-editor.js
python -B tools/economy-studio/test_review_browser.py --chromium /usr/bin/chromium
```

最后一项需要本地 Python Playwright 与 Chromium（非工程运行依赖）。本次环境 Chromium 导航被管理员策略拦截，保留脚本待实际浏览器复验；DOM 事件模拟及 HTTP 静态访问通过。原有完整发布门禁未重跑。
