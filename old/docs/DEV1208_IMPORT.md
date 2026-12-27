# DEV1208 · 角色导入与正式注册门禁

## 当前交付状态

完整包已经预置28类、601个原始PNG/JSON到 `assets/resources/ravenholdt`，含489个分件、28个rig、28个头像、28个立绘及28个战场静态图。原始资源哈希601/601，尚无新Creator元数据。未改任何原有assets/server文件。瑟琳和亡骸医师的高清候选已选入预置资源，但旧版生产目录和审核状态不变。当前28类角色的真实权威模板ID仍未分配，四个V11包的23个不同ID与候选角色的精确ID/名称均不匹配。测试ID仅供测试，不得正式注册。

## 原生导入步骤

1. 在新目录解压完整包，或者在干净DEV1207副本叠加增量包；不要重复安装载荷。保留基线备份。
2. 使用Creator 3.8.8打开 `project.json`，让AssetDB生成真实目录、JSON、PNG及spriteFrame元数据。检查控制台导入错误，抽查全部角色的资源路径、透明边缘和枢轴。不得自行生成伪造的meta。
3. 关闭Creator，在工程根目录执行：

```bash
python tools/battle-assets/characters/import_dev1208.py audit
```

报告按角色列出原始文件及元数据核验数、真实权威ID、审核/朝向缺口。元数据结构核验并不证明实际加载、真实渲染或设备性能。必须完成原生加载和视觉验收。

4. 权威内容维护者提供正式单位模板定义及ID，完成角色概念、视觉和实际导入确认后，复制 `tools/battle-assets/candidates/DEV1207-integration/approval_template.json` 为独立审核文件，填入对应ID、确认标记、朝向和审核说明。执行 `python tools/battle-assets/characters/import_dev1208.py audit --approval <审核文件>`。只读输出 `bindingCandidates`，不会写入源码。映射还须人工核对身份语义，不能仅因ID存在或动作模板相同而绑定。经审核后另行显式写入 `NEW_ACTOR_ART_BINDINGS` 并运行战场回归。当前该数组为空。

## 离线安全安装及回退

以下命令仅供在**没有预置资源的干净DEV1207副本**中使用（先把本工具复制到该副本）。使用解压后的DEV1207高清载荷目录；关闭Creator，确保没有其他进程写入项目。

```bash
python tools/battle-assets/characters/import_dev1208.py preflight --payload <HD载荷目录>
python tools/battle-assets/characters/import_dev1208.py install --payload <HD载荷目录>
python tools/battle-assets/characters/import_dev1208.py rollback
```

当前完整包已含安装日志，可在首次Creator导入前使用rollback移除这601个文件及30个新建目录。回退仅允许文件哈希全部一致且未生成任何相关元数据，遇到导入、文件编辑或额外目录内容会拒绝。导入后请先禁用新绑定，通过Creator资产管理器或干净备份回退；不要手工删除meta。程序可处理捕获到的复制异常；断电或强制终止不是原子事务，需从基线备份恢复。旧DEV1207 stage工具依旧拒绝目标路径冲突，应在干净基线副本重建载荷。旧资源变体切换与本轮整批预置回退是两个不同操作。

## 本轮验证

- 完整DEV1207工程副本执行安装→核验→回退→再次安装；601/601哈希。
- 8项新增专项、3项旧审核专项通过；实际预置资源Cocos stub挂载1087项断言通过。
- 正式动作编译9类13输出、TypeScript View及构建、历史四组1044断言通过。
- 真实Creator原生导入、正式权威模板定义、正式绑定、实机/生产网络/Full Gate未执行。
- 阵法、绝学替换、形态切换保持冻结；追击保持禁用。
