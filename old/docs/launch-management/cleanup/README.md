# A00-01 · 批准范围清理及新基线

当前基线 `RH-DEV1220-P09-A00-G0-CLEAN-002`，父基线 `RH-DEV1220-P09-A00-G0-CLEAN-001`。仅是截至 A06-01 的精简开发候选工程，不是正式上线版本。原始分卷及九个补丁按顺序纳入；`baseline.json` 保留其哈希，历史治理文件封存于 `../history/`。旧权威运行时指纹未修改，G0 的发布、资源及剧情阻断项仍有效。A00/A01/A06 仍是 review，并未宣布业务验收；A13/A04 未通过门禁的状态保留。

## 本次批准范围（2026-12-13）

- 移除 `library/`、`temp/`、`node_modules/`。制作人确认本地原始图片及缓存已有备份；交付包不重复附这些缓存。清理前在构建工作区生成完整外部备份 `Ravenholdt_Cleanup_Full_ABC_Backup.zip` 并逐文件验证哈希。
- 移出 `assets/scripts/BattleView/presentation/Dev1220ActorInspector.ts1` 及 `.meta`、`resource_check.json`、`.story-studio/backups/`、`.story-studio/conflict-backups/`、`.story-studio/scenario-backups/`。24个C类文件与323个A类文件另附 `Ravenholdt_Cleanup_AC_Archive.zip`（不在工程树内）；可用工具恢复。
- A类10处均批准：323个原测试编译产物和 Python 字节码缓存已移出；测试源码保留，运行前重新编译。其他所有非治理文件均保留原字节，包括 `.story-studio/draft.json`、正式角色、原 `.meta`、制作源、历史运行时及测试源码。没有生成新美术，也没有删减其他目录。
- `removed_files.json` 为被移出文件 SHA-256 和目录清单；`receipt.json` 为操作证据。治理基线只覆盖 manage.py 定义的源范围，媒体、缓存、草稿及治理自身另由交付清单验证。

## 使用交付的完整精简工程

把所有分卷放到同一目录，用支持分卷 ZIP 的解压器打开末尾 `.zip`，解压至全新目录，不要直接覆盖有后续改动的本地工程。旧工程完整保存。解压后工程根为 `RavenholdtCocosProject/`。由于原始上传归档缺少大量 PNG，此工程仍非完整美术包；在用户完整备份中按原路径补齐缺失图片，保留本包已有的新增分件及 `.meta`，避免覆盖新版资源。不得删除历史工程直至确认真实画面和后续本地改动已经保留。

1. 关闭旧工程及其服务；在新目录执行 `python tools/launch-management/manage.py verify` 和 `python tools/launch-management/manage.py ledger`。
2. 在新目录执行 `npm ci`，由 `package-lock.json` 安装 TypeScript 5.8.2。需联网或具备本地 npm 缓存；本次未验证联网重装。
3. 使用 Cocos Creator 3.8.8 打开工程，重新生成 `library/`、`temp/`，包括 `temp/tsconfig.cocos.json`，再预览及真实贴图验收。不要盲目复制旧缓存到新工程。
4. 按照实际使用的测试命令重新编译测试产物，例如 `npx tsc -p tests/tsconfig.core.json`、`npx tsc -p tests/tsconfig.view-run.json`。A 类产物已清理，必须先生成再运行依赖编译产物的测试。
5. 如本地有新修改或额外 .meta，先审查差异；不得通过自动刷新哈希掩盖问题。

## 对本地旧工程使用清理工具（可选）

推荐直接使用新解压工程，不必再清理旧工程。如果确实需要在原本地工程执行相同清理，先完整备份旧工程，关闭 Creator、工坊、服务端、测试及所有可能写入工程的程序。工具文件 `tools/launch-management/cleanup_approved.py` 可从新工程运行，显式指向本地旧工程根目录。Python 3.8+；只使用标准库。默认不删除任何内容。

```bash
python tools/launch-management/cleanup_approved.py --root "D:/OldRavenholdt" plan --details
# 核对清单、文件数和 planDigest，替换下列占位值，指定工程外的全新 ZIP 文件
python tools/launch-management/cleanup_approved.py --root "D:/OldRavenholdt" apply --backup "D:/Backups/RH_cleanup.zip" --expect PLAN_DIGEST --confirm-stopped --confirm-assets-backed-up
# 需要恢复时；如已有不同内容，停止而不覆盖
python tools/launch-management/cleanup_approved.py --root "D:/OldRavenholdt" restore --backup "D:/Backups/RH_cleanup.zip" --confirm-stopped
```

工具只接受固定批准路径，拒绝符号链接/Windows重解析点、硬链接、非普通文件、项目内备份、已存在备份名、路径穿越、备份哈希不符及计划变动；备份全部目标并核实后才逐文件移除，目录仅用 rmdir（未知新文件不会被递归删除）。不是跨进程锁或原子文件系统事务，运行时必须停止写入；异常时保留已验证的备份。只恢复批准范围，且不覆盖冲突文件。旧工程自行运行清理工具后，不会自动改写 A00 的旧基线或任务状态，应向 A00 提交真实差异后登记；本交付候选的基线已经单独完成登记。

恢复 A/C 类独立归档时同样使用 restore 并指定外部 `Ravenholdt_Cleanup_AC_Archive.zip`，不要直接覆盖正在使用的工坊草稿。恢复历史文件会改变当前精简基线中的部分源文件，须 A00 复核。
