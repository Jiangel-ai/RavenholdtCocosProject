# A05-02 经济工坊（候选，只读发布）

从工程根目录运行 `python -B -m server.src.battle.economy_studio template --out ../economy-draft.json`。另执行 `python -B -m server.src.battle.economy_studio catalog --out ../economy-catalog.json` 导出目录。使用剧情工坊原有本地服务器打开 `/economy-studio.html`，导入该文件、编辑、下载新草稿。浏览器不是权威校验器，不保存服务器文件。

`python -B -m server.src.battle.economy_studio compile --draft ../economy-draft.json --out ../economy-releases`

输出以完整 SHA-256 为文件名的 JSON（可重复编译，不覆盖不同内容）；`verify --file <文件>` 重新核验；`preview --file <文件> --scenario story.0-1 --phase first --seed example` 只计算候选奖励。`budget --file <文件>` 输出每个奖励阶段的精确期望及最大数量（分项上界，不代表同时获得）。

若要绑定 A05-01 已 stage 的实际地区内容，在上述所有命令（template/compile/verify/preview/budget）末尾增加 `--store <A05版本仓库根目录> --region cn --release <完整版本ID>`。工具通过原 Store.load 核验该版本，不改变 active.json、不写玩家库、不启用奖励。历史版本仍可独立读取。默认绑定 A02 权威候选（不绑定地区，不能作为地区版发布件）。

固定奖励、每个掉落池一次权重抽取（含空奖）、首通/重复奖励分别配置；首通配置为总量，不叠加重复配置。失败/平局/放弃没有奖励。英雄 XP 表达为每个经可信服务端确认的参战拥有英雄的经验，不含实例ID；下一轮 A06-03-R1 必须完成参与资格、首通原子验证及随机结果持久化才可接入实际结算。预演 seed 不是生产随机数接口。账号经验只登记 A08 策略引用，不可编辑。A05 内容版本与 A02 默认包可能不同；该引用不代表 A08 默认策略已经批准适用于 A05 版本。装备、物品定义只读引用 A08；新增模板、成本、数值及未实现装备属性需独立审批。强化候选成本必须为正数、已登记材料，缺失仍不可强化。任务/远征/PVP/活动奖励未实现，不允许未知字段。全部配置均未批准，不自动发放、不变更冻结机制。
