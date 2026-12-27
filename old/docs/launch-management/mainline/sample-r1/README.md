# A04-02-R1：真实 HTTP 战败重试补验

前置：INTEGRATED-001 + A08-01 + A06-02 + A02-02 + A03-01 + A03-02 + A04-02 + A06-03。仅测试和文档补丁；不改动游戏代码、历史测试、剧情、权威归档或正式门禁。

## 运行

在工程根目录执行（Python 及 Node 已安装）：

```sh
python -B tools/launch-management/test_mainline_sample.py MainlineTest.test_01_real_http_failure_retry -v
python -B tools/launch-management/test_mainline_sample.py MainlineTest.test_02_real_http_failure_retry -v
python -B tools/launch-management/verify_mainline_sample.py --out ../a04-r1-replay
python -B tools/launch-management/audit_mainline.py --strict
```

前两项互相独立，可分别运行。各自创建临时 CN 数据库、真实本地 HTTP 监听器、测试账号；0-2 测试必须实际通关 0-1 才能进入，不直接写进度。复用 A04-02 已记录的原始指令作为输入，而非先生成失败路线再执行一次。校验源码哈希和运行时身份；每次合法 HTTP 行动均由未替换的 A02 权威运行时重放并比对轮次、状态、单位位置和生命、剧情队列及次数。真实失败后检查零奖励、剧情不变、版本 +1、重复回执、非法再次结算、无活动会话、下一关仍不可进入，重启服务后检查回执及进度一致，再用新票据挑战获胜。0-2 另外检查三种非法剧情指令。

原先单个长测试的覆盖范围被两个独立测试取代；新增的 0-2 前置通关是独立账号真实通关。原来的 A04-02 README 和历史报告仍保留当时未完成状态，本补丁补充最新证据。运行时回合 8 警告及第 10 个完整回合结束超时仅由独立合成路线核验；不把它作为真实原配置 HTTP 覆盖。默认奖励合同只有候选账号经验，无正式资产奖励。

## 遗留合同

严格审计仍退出非零，旧测试期待 `s02-round2`、`s02-pursuer-attack`，现行内容缺少这两个 ID；不得改测试期待以关闭 QA-003。现行 `s02-time-warning` 在第8轮触发，但文字为“10回合了！！”。候选文案及事件合同见 A04-02；仍需正式确认。阵法、绝学替换、形态切换冻结，追加攻击追击禁用；剧情追兵移动 AI 保留。实机、资源、生产门禁仍未验收。

## 回滚

恢复上一轮的 `tools/launch-management/test_mainline_sample.py`（A04-02 补丁），移出本 `sample-r1` 目录即可。未更改数据表或生产服务。
