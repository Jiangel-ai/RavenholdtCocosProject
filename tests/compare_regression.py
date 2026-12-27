# -*- coding: utf-8 -*-
"""S0: 归一化回归 stdout 对照工具。

为什么不是纯 diff：pytest 的输出行含耗时（"29 passed in 0.13s"），
每次运行的秒数不同；npm run 还会额外插两行 banner 和一个空行。
把「逐字节一致」硬套上去，结果是每次都红——而为了让门禁变绿去删改输出，
等于制造一个假绿灯。所以只归一这两类噪声，其余一律逐行严格比对。

用法：
    python tests/compare_regression.py <基线文件> <本次输出文件> [--npm]
退出码 0 = 一致；1 = 有差异（打印 unified diff）；2 = 参数/文件错误。
"""
import io
import re
import sys
import difflib

TIME_RE = re.compile(r'\bin \d+(?:\.\d+)?s\b')


def load(path, npm=False):
    with io.open(path, encoding='utf-8') as f:
        lines = f.read().splitlines()
    if npm:
        lines = [ln for ln in lines if not ln.startswith('> ')]
        while lines and lines[0].strip() == '':
            lines.pop(0)
    return [TIME_RE.sub('in <t>s', ln) for ln in lines]


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    npm = '--npm' in sys.argv[1:]
    if len(args) != 2:
        print('用法: compare_regression.py <基线> <本次输出> [--npm]')
        return 2
    try:
        # --npm 必须同时作用于两个输入：否则「npm 输出 A vs npm 输出 B」会出现
        # 一边剥了 banner、一边没剥的假差异。对照工具自身必须对称。
        base, current = load(args[0], npm=npm), load(args[1], npm=npm)
    except OSError as exc:
        print('读取失败:', exc)
        return 2
    if base == current:
        print('REGRESSION_IDENTICAL %d lines' % len(base))
        return 0
    print('REGRESSION_CHANGED base=%d current=%d' % (len(base), len(current)))
    for line in list(difflib.unified_diff(base, current, 'baseline', 'current', lineterm=''))[:60]:
        print(line)
    return 1


if __name__ == '__main__':
    sys.exit(main())
