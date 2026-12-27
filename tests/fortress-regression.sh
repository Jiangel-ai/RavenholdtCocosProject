#!/usr/bin/env bash
# S0-4: 回归入口包装。只做一件事 —— 把 TMPDIR 固定为纯 POSIX 路径。
# 原因：本机默认 TMPDIR 含 Windows 盘符，parity.sh 的 trap 'rm -f "$trace"' 会被
# safe-delete 拦截，导致回归停在第 3 步末尾、第 4 步 pytest 根本不执行（退出码 1）。
# 不修改原有回归脚本，也不改变它的任何输出。
set -u
export TMPDIR=/tmp
cd "$(dirname "${BASH_SOURCE[0]}")/.."
bash tests/run-v11-tactical-next-regression.sh
