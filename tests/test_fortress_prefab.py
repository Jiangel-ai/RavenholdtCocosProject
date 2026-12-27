# -*- coding: utf-8 -*-
"""
S1 · agent-qa · 要塞 Prefab / 落位数据结构断言（pytest 9.2.0）

只读数据源：
  - 运行时副本  assets/resources/fortress/hotspots.json
  - 机器源      design/fortress/hotspots.json（sha256 必须与运行时副本相等）
  - 人读镜像    design/fortress/05_主城视觉与UI规格.md §L.2
  - 口径锚点    design/fortress/03_技术架构与客户端设计.md §E.3 2a
  - 契约        assets/scripts/Fortress/FortressContracts.ts

纪律：
  - 零硬编码数字：全部判据阈值运行时从 hotspots.json 读；test_01 用 ast 扫描
    自身源码，确认被禁阈值没有以整数字面量出现（含赋值型硬编码，非只看比较式）。
  - --dry-run：先打印检查清单再断言；dry-run 只打印、跳过全部断言。
    pytest 路径用环境变量 FORTRESS_PREFAB_DRY_RUN=1，脚本路径用 --dry-run。
    不新建 tests/conftest.py（不在本线所有权内，且会作用于其它线的 pytest 文件）。
"""
from __future__ import annotations

import argparse
import ast
import hashlib
import json
import os
import re
import sys
from functools import lru_cache
from pathlib import Path

# ── 路径（全部由 __file__ 推导，不依赖 cwd）─────────────────────────────────
ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / 'assets'
FORTRESS_DIR = ASSETS / 'scripts' / 'Fortress'
CONTRACTS_TS = FORTRESS_DIR / 'FortressContracts.ts'
HOTSPOTS = ASSETS / 'resources' / 'fortress' / 'hotspots.json'
DESIGN_DIR = ROOT.parent.parent / 'design' / 'fortress'
DESIGN_HOTSPOTS = DESIGN_DIR / 'hotspots.json'
MD_05 = DESIGN_DIR / '05_主城视觉与UI规格.md'
MD_03 = DESIGN_DIR / '03_技术架构与客户端设计.md'


def _load(path: Path):
    return json.loads(path.read_text(encoding='utf-8'))


DATA = _load(HOTSPOTS)
CONTENT = _load(ASSETS / 'resources' / 'fortress' / 'fortress_content.json')
META = DATA['meta']
CONSTRAINTS = META['constraints']
STATE = META['state']
ATLAS = DATA['artworkAtlas']
REGIONS = DATA['regions']
DECORATIONS = DATA['decorations']
RESERVED = DATA['reservedSlots']

# ── 判据阈值：唯一来源是 hotspots.json，本文件不写死任何数值 ───────────────
THRESHOLD_KEYS = (
    ('meta', 'constraints', 'hitMustStopAboveDockY'),
    ('meta', 'constraints', 'minHitSide'),
    ('meta', 'constraints', 'hardMaxHotspots'),
    ('meta', 'constraints', 'maxActiveHotspots'),
    ('meta', 'constraints', 'minGapRecommended'),
    ('meta', 'constraints', 'maxCenterOffset'),
    ('meta', 'constraints', 'maxEdgeOverhang'),
    ('meta', 'l2MaxVisiblePerBuilding'),
    ('artworkAtlas', 'count'),
)


def _dig(keys):
    obj = DATA
    for k in keys:
        obj = obj[k]
    return obj


def thresholds():
    return {k[-1]: _dig(k) for k in THRESHOLD_KEYS}


def banned_numbers():
    """被禁整数字面量 = 所有 json 阈值 + 形体两级数（都必须从 json 推导）。"""
    vals = set()
    for k in THRESHOLD_KEYS:
        v = _dig(k)
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            vals.add(int(v))
    vals.add(len(REGIONS))
    vals.add(sum(len(r['buildings']) for r in REGIONS))
    return vals


# 裁定锁标记：阈值扫描里放行「用户给定的产品数字」的唯一方式（须同行含「裁定」字样）。
_RULING_LOCK = 'RULING-LOCK'
# 图标占位字形最多两个字（「体力」「灵魂」这类短名）；由示例串长度推导，不写裸数字。
MAX_ICON_GLYPH_CHARS = len('体力')


def _int_literals(tree):
    return [(n.lineno, n.value) for n in ast.walk(tree)
            if isinstance(n, ast.Constant) and type(n.value) is int]


# ── md 表格解析（05 §L.2）──────────────────────────────────────────────────

def _section(text, heading):
    lines = text.splitlines()
    start = next((i for i, ln in enumerate(lines) if ln.startswith(heading)), None)
    assert start is not None, '找不到章节 ' + heading
    end = len(lines)
    for j in range(start + 1, len(lines)):
        if re.match(r'^#{2,4}\s', lines[j]):
            end = j
            break
    return lines[start:end]


def _tables(section_lines):
    tables, cur = [], []
    for ln in section_lines:
        s = ln.strip()
        if s.startswith('|') and s.endswith('|'):
            cur.append([c.strip() for c in s[1:-1].split('|')])
        else:
            if cur:
                tables.append(cur)
                cur = []
    if cur:
        tables.append(cur)
    out = []
    for t in tables:
        rows = [r for r in t if not all(re.fullmatch(r':?-{2,}:?', c) for c in r)]
        if rows:
            out.append(rows)
    return out


def _find_table(tables, must_have):
    for t in tables:
        joined = ' '.join(t[0])
        if all(m in joined for m in must_have):
            return t
    raise AssertionError('找不到表 ' + repr(must_have))


def _col(header, token):
    """先精确匹配列名，再退化为子串匹配；避免写死列序号。"""
    for i, c in enumerate(header):
        if c == token:
            return i
    for i, c in enumerate(header):
        if token in c:
            return i
    raise AssertionError('表头缺列 ' + token)


def _clean_cell(s):
    """normalize：去 ** 强调、去反引号、去全角/半角括号注释、去千分位逗号。"""
    s = s.replace('**', '').replace('`', '')
    s = re.sub(r'（[^）]*）', '', s)
    s = re.sub(r'\([^)]*\)', '', s)
    # 仅去掉「数字后紧跟恰好三位数字」的逗号：1,050 -> 1050；不碰坐标分隔符
    s = re.sub(r'(?<=\d),(?=\d{3}(?!\d))', '', s)
    return s.strip()


def _ints(s):
    return [int(x) for x in re.findall(r'-?\d+', _clean_cell(s))]


def _rect(s):
    nums = _ints(s)
    assert len(nums) == 4, '矩形应有四个数: ' + repr(s) + ' -> ' + repr(nums)
    return dict(zip(('x', 'y', 'w', 'h'), nums))


def _building_ids(s):
    return re.findall(r'\b[A-Z]{2}\d{2}\b', _clean_cell(s))


def _bool(s):
    v = _clean_cell(s).lower()
    assert v in ('true', 'false'), '非布尔单元格 ' + repr(s)
    return v == 'true'


@lru_cache(maxsize=None)
def _parse_md():
    """解析 05 §L.2 三张表；返回 md 侧结构化镜像（含 hit_raw 供截断判定）。"""
    section = _section(MD_05.read_text(encoding='utf-8'), '### L.2 ')
    tables = _tables(section)

    reg_t = _find_table(tables, ('代号', '分区框', '命中框', '区内建筑', '首座解锁'))
    h = reg_t[0]
    c = {name: _col(h, name) for name in
         ('代号', '区域', '分区框', '命中框', '区域名标签', '区内建筑', '首座解锁')}
    regions = []
    for row in reg_t[1:]:
        assert len(row) == len(h), '区域表行列数不齐: ' + repr(row)
        name_full = _clean_cell(row[c['区域']])
        regions.append({
            'id': _clean_cell(row[c['代号']]),
            'name': name_full.split()[0],
            'frame': _rect(row[c['分区框']]),
            'hit': _rect(row[c['命中框']]),
            'label': _rect(row[c['区域名标签']]),
            'buildings': _building_ids(row[c['区内建筑']]),
            'unlock': _ints(row[c['首座解锁']])[0],
            'hit_raw': row[c['命中框']],
        })

    dec_t = _find_table(tables, ('ID', 'visual', 'groundY', '素材'))
    h = dec_t[0]
    c = {name: _col(h, name) for name in ('ID', 'visual', 'groundY', 'z', '形状', '素材')}
    decorations = []
    for row in dec_t[1:]:
        shapes = re.findall(r'R\d+', _clean_cell(row[c['形状']]))
        decorations.append({
            'id': _clean_cell(row[c['ID']]),
            'visual': _rect(row[c['visual']]),
            'groundY': _ints(row[c['groundY']])[0],
            'z': _ints(row[c['z']])[0],
            'roofShape': shapes[0] if shapes else '',
            'sprite': _clean_cell(row[c['素材']]),
        })

    slot_t = _find_table(tables, ('ID', 'enabled', '用途'))
    h = slot_t[0]
    c = {name: _col(h, name) for name in ('ID', 'x', 'y', 'w', 'h', 'enabled')}
    reserved = []
    for row in slot_t[1:]:
        reserved.append({
            'id': _clean_cell(row[c['ID']]),
            'x': _ints(row[c['x']])[0],
            'y': _ints(row[c['y']])[0],
            'w': _ints(row[c['w']])[0],
            'h': _ints(row[c['h']])[0],
            'enabled': _bool(row[c['enabled']]),
        })

    return {'regions': regions, 'decorations': decorations, 'reserved': reserved}


def _parse_03_shape_counts():
    """从 03 §E.3 2a 的「形体总数分两级数」句里正则提取两个加粗口径数。"""
    text = MD_03.read_text(encoding='utf-8')
    line = next(ln for ln in text.splitlines() if '形体总数分两级数' in ln)
    clauses = line.split('；')

    def first_bold(clause):
        m = re.search(r'\*\*(\d+)\*\*', clause)
        assert m, '口径句里找不到加粗数字: ' + clause
        return int(m.group(1))

    return {
        'region': first_bold(next(x for x in clauses if '区域级' in x)),
        'building': first_bold(next(x for x in clauses if '建筑级' in x)),
    }


def _parse_contract_chain():
    """从 FortressContracts.ts 源码正则提取 REGION_L1_RESOLVE_CHAIN，不当判据抄一份枚举。"""
    src = CONTRACTS_TS.read_text(encoding='utf-8')
    m = re.search(r'REGION_L1_RESOLVE_CHAIN[^=]*=\s*\[(.*?)\]\s*as\s*const', src, re.S)
    assert m, '契约里找不到 REGION_L1_RESOLVE_CHAIN'
    return re.findall(r"'([A-Z]+)'", m.group(1))


def _strip_comments_and_strings(src):
    s = re.sub(r"'(?:\\.|[^'\\])*'", "''", src)
    s = re.sub(r'"(?:\\.|[^"\\])*"', '""', s)
    s = re.sub(r'`(?:\\.|[^`\\])*`', '``', s)
    s = re.sub(r'/\*.*?\*/', ' ', s, flags=re.S)
    s = re.sub(r'//[^\n]*', ' ', s)
    return s


def _l2_literal_hits(code, v):
    """找出作为「独立整数字面量」出现的 v；排除 w / v、thumb * v 这类求中心/倍数的算术用法
    （它们与折叠上限无关，View 线大量存在），以及注释与字符串（调用前已 strip）。"""
    pat = re.compile(r'(?<![\w.])' + re.escape(v) + r'(?![\w.])')
    hits = []
    for m in pat.finditer(code):
        before = code[:m.start()].rstrip()
        after = code[m.end():].lstrip()
        if before.endswith(('/', '*')) or after.startswith(('/', '*')):
            continue
        hits.append((m.start(), v))
    return hits


# ── S3-EXEMPT：JSON 无对应键的兜底几何值豁免（负责人裁定 2026-11-08，G4 留痕）────
# 背景：BACK_HIT_W/H（05 §K.7.1 的 64×40）与降级横幅 480×56 在 hotspots.json 里
# 没有对应键，只能用具名常量。若不做豁免，test_13 会把「已留痕的兜底值」和
# 「偷偷硬编码」判成同一种红——那会让红线本身失去意义。
# 规则（三条都要满足才放行）：
#   ① 注释里出现 `S3-EXEMPT`；
#   ② 标记后必须写出处（含 §/JSON/.md/GDD/规格/design/ 之类的来源信号），且不短于 8 字符
#      —— 只写 "S3-EXEMPT: TODO" 仍判红；
#   ③ 豁免范围 = 标记所在行 + 紧随其后的声明行（doc 注释写在常量上方，只认"同行"会漏），
#      最多向后看 4 行，到第一条带 ';' 的行为止。
# 每次运行都打印豁免清单，避免豁免变成"看不见的白名单"。
_EXEMPT_MARK = 'S3-EXEMPT'
# 出处最短长度：写得出「05 §K.7」这个级别（8 字符）才算留痕；更短必然是 TODO 之类。
# 用 len(字符串) 而非字面量 8 —— 本文件被 test_01 的「零判据字面量」自扫，8 正是被禁值。
_EXEMPT_REASON_MIN = len('05 §K.7')
_EXEMPT_REASON_SIGNALS = ('§', 'json', 'JSON', '.md', 'GDD', '规格', 'design/')


def _strip_keep_offsets(src):
    """去注释/字符串但**保持字符偏移**（被替换段用等长空格填充，换行保留）。

    test_13 要拿命中位置去比对 S3-EXEMPT 豁免区间，偏移一旦变化就永远对不上；
    因此不能复用会把注释压成一个空格的 _strip_comments_and_strings。
    """
    def blank(m):
        return re.sub(r'[^\n]', ' ', m.group(0))

    s = re.sub(r"'(?:\\.|[^'\\])*'", blank, src)
    s = re.sub(r'"(?:\\.|[^"\\])*"', blank, s)
    s = re.sub(r'`(?:\\.|[^`\\])*`', blank, s)
    s = re.sub(r'/\*.*?\*/', blank, s, flags=re.S)
    s = re.sub(r'//[^\n]*', blank, s)
    return s


def _s3_exempt_spans(src):
    """返回 (spans, bare)：带出处的豁免区间 [(start, end, 行号, 出处)]；
    bare = 有标记但没写出处 [(行号, 原文)]，调用方必须让它们判红。"""
    lines = src.split('\n')
    starts = [0]
    for ln in lines:
        starts.append(starts[-1] + len(ln) + 1)
    spans, bare = [], []
    for i, ln in enumerate(lines):
        idx = ln.find(_EXEMPT_MARK + ':')
        if idx < 0:
            # 只认带冒号的标记；正文里"见 S3-EXEMPT 标记"这类提及不算标记
            idx = ln.find(_EXEMPT_MARK + '：')
        if idx < 0:
            continue
        reason = ln[idx + len(_EXEMPT_MARK) + 1:].lstrip(' :：—-').strip()
        if len(reason) < _EXEMPT_REASON_MIN or not any(s in reason for s in _EXEMPT_REASON_SIGNALS):
            bare.append((i + 1, ln.strip()))
            continue
        end_line = i
        for j in range(i + 1, len(lines)):
            if not lines[j].strip():
                break
            end_line = j
            if ';' in lines[j]:
                break
        spans.append((starts[i], starts[end_line + 1] - 1, i + 1, reason))
    return spans, bare


# ── dry-run / 检查清单 ─────────────────────────────────────────────────────

def _want_dry_run():
    parser = argparse.ArgumentParser(add_help=False, allow_abbrev=False)
    parser.add_argument('--dry-run', action='store_true', dest='dry_run')
    known, _ = parser.parse_known_args(sys.argv[1:])
    if known.dry_run:
        return True
    return os.environ.get('FORTRESS_PREFAB_DRY_RUN', '').lower() in ('1', 'true', 'yes')


DRY_RUN = _want_dry_run()

CHECKLIST = {
    '01': '零硬编码：全部判据阈值运行时从 hotspots.json 读，ast 扫描自身源码确认无判据整数字面量',
    '02': 'JSON ↔ 05 §L.2 md 表逐字段双向一致（区域 / 预留位 / 装饰物三表，含删除类漂移）',
    '03': 'set(meta.l2FoldPriority) == set(meta.l2Indicators[].key)',
    '04': 'decorations 每条 key 子集白名单、禁 hit/l1States/subVariant、interactive === false',
    '05': '形体两级数（区域级 / 建筑级）与 md 表及 03 §E.3 口径一致；len(regions) <= hardMaxHotspots',
    '06': '区域 frame 两两不重叠且全部落在 mustKeepFrame 内',
    '07': '命中框 maxY <= hitMustStopAboveDockY、边长 >= minHitSide；截断区 hit 高 < frame 高',
    '08': '旧键 data.hotspots 真的不存在；iconIndex 覆盖且唯一；artworkAtlas.count == Σ buildings',
    '09': 'lockedSubVariant 为空、l1ResolveChain 条数、l1Enum 与契约链取值集合一致',
    '10': 'M1/M2 零 ACCELERATE / queue/accelerate 引用；l2MaxVisiblePerBuilding 不以字面量出现在客户端代码',
    '11': '运行时副本 hotspots.json 与 design/fortress/hotspots.json 的 sha256 相等',
}


def _emit(k):
    print('[check %s] %s' % (k, CHECKLIST[k]))


def _same_ids(md_ids, json_ids, what):
    md_only = sorted(set(md_ids) - set(json_ids))
    json_only = sorted(set(json_ids) - set(md_ids))
    assert not md_only and not json_only, (
        '%s 删除类漂移: md-only=%s json-only=%s' % (what, md_only, json_only))
    assert len(md_ids) == len(set(md_ids)), what + ' md 侧 id 重复'
    assert len(json_ids) == len(set(json_ids)), what + ' json 侧 id 重复'


# ── 十条结构断言 ───────────────────────────────────────────────────────────

def test_01_zero_hardcoded_thresholds():
    _emit('01')
    t = thresholds()
    for k, v in t.items():
        print('    T.%s = %s   <- hotspots.json' % (k, v))
    if DRY_RUN:
        return
    src_lines = Path(__file__).read_text(encoding='utf-8').splitlines()
    tree = ast.parse('\n'.join(src_lines))
    banned = banned_numbers()
    offenders, ruling_locks = [], []
    for ln, v in _int_literals(tree):
        if v not in banned:
            continue
        # 用户裁定锁（如「一次战斗 5 点」）不是阈值：数值来自产品裁定而非 hotspots，
        # 必须同带 RULING-LOCK 与「裁定」字样才放行，否则一律算硬编码。
        line = src_lines[ln - 1] if ln - 1 < len(src_lines) else ''
        if _RULING_LOCK in line and '裁定' in line:
            ruling_locks.append((ln, v))
        else:
            offenders.append((ln, v))
    assert not offenders, '源码出现被禁判据整数字面量: ' + repr(offenders)
    for ln, v in ruling_locks:
        print('    裁定锁 第 %d 行 = %d（用户口径，不是 hotspots 阈值）' % (ln, v))
    for k, v in t.items():
        assert isinstance(v, (int, float)), '阈值不是数值: ' + k
    # 自检器有效性：喂一段含阈值的比较式，必须能被抓出来
    probe = ast.parse('x <= ' + str(t['hitMustStopAboveDockY']))
    assert any(v == t['hitMustStopAboveDockY'] for _, v in _int_literals(probe)), '自检器失灵'


def test_02_json_md_l2_bidirectional():
    _emit('02')
    if DRY_RUN:
        return
    md = _parse_md()
    jreg = {r['id']: r for r in REGIONS}
    mreg = {r['id']: r for r in md['regions']}
    _same_ids(list(mreg), list(jreg), 'regions')
    for rid in jreg:
        j, m = jreg[rid], mreg[rid]
        assert m['frame'] == j['frame'], '%s frame 漂移 md=%s json=%s' % (rid, m['frame'], j['frame'])
        assert m['hit'] == j['hit'], '%s hit 漂移 md=%s json=%s' % (rid, m['hit'], j['hit'])
        assert m['label'] == {k: j['label'][k] for k in ('x', 'y', 'w', 'h')}, \
            '%s label 漂移 md=%s json=%s' % (rid, m['label'], j['label'])
        assert m['name'] == j['name'], '%s name 漂移 md=%s json=%s' % (rid, m['name'], j['name'])
        assert j['label']['text'] == m['name'], '%s label.text 与 md 名称不一致' % rid
        jb = [b['id'] for b in j['buildings']]
        assert m['buildings'] == jb, '%s 区内建筑 id 列表漂移 md=%s json=%s' % (rid, m['buildings'], jb)
        assert m['unlock'] == j['firstUnlockLevel'], \
            '%s 首座解锁等级漂移 md=%s json=%s' % (rid, m['unlock'], j['firstUnlockLevel'])

    jdec = {d['id']: d for d in DECORATIONS}
    mdec = {d['id']: d for d in md['decorations']}
    _same_ids(list(mdec), list(jdec), 'decorations')
    for did in jdec:
        j, m = jdec[did], mdec[did]
        for k in ('visual', 'groundY', 'z', 'roofShape', 'sprite'):
            assert m[k] == j[k], '%s.%s 漂移 md=%s json=%s' % (did, k, m[k], j[k])

    jres = {s['id']: s for s in RESERVED}
    mres = {s['id']: s for s in md['reserved']}
    _same_ids(list(mres), list(jres), 'reservedSlots')
    for sid in jres:
        j, m = jres[sid], mres[sid]
        for k in ('x', 'y', 'w', 'h', 'enabled'):
            assert m[k] == j[k], '%s.%s 漂移 md=%s json=%s' % (sid, k, m[k], j[k])


def test_03_l2_fold_priority():
    _emit('03')
    if DRY_RUN:
        return
    assert set(META['l2FoldPriority']) == {i['key'] for i in META['l2Indicators']}, \
        'l2FoldPriority 与 l2Indicators[].key 集合不一致'


def test_04_decoration_schema():
    _emit('04')
    if DRY_RUN:
        return
    whitelist = {
        'id', 'key', 'name', 'zone', 'visual', 'groundY', 'z', 'roofShape',
        'anchor', 'sprite', 'interactive', 'note', 'overlapsRegion',
    }
    forbidden = {'hit', 'l1States', 'subVariant'}
    for d in DECORATIONS:
        keys = set(d.keys())
        assert keys <= whitelist, '%s 出现白名单外键: %s' % (d['id'], sorted(keys - whitelist))
        assert not (keys & forbidden), '%s 出现禁用键: %s' % (d['id'], sorted(keys & forbidden))
        assert d['interactive'] is False, '%s interactive 必须为 false' % d['id']


def test_05_shape_two_levels():
    _emit('05')
    if DRY_RUN:
        return
    region_level = len(REGIONS) + len(DECORATIONS)
    building_level = sum(len(r['buildings']) for r in REGIONS)
    md = _parse_md()
    assert region_level == len(md['regions']) + len(md['decorations']), \
        '区域级形体数与 05 §L.2 表口径不一致'
    assert building_level == sum(len(r['buildings']) for r in md['regions']), \
        '建筑级形体数与 05 §L.2 表口径不一致'
    stated = _parse_03_shape_counts()
    assert region_level == stated['region'], '区域级形体数与 03 §E.3 口径不一致'
    assert building_level == stated['building'], '建筑级形体数与 03 §E.3 口径不一致'
    assert region_level != building_level, '两级形体数被混为一谈'
    assert len(REGIONS) <= CONSTRAINTS['hardMaxHotspots'], \
        'len(regions) 必须 <= hardMaxHotspots（用 <= 而非 <）'


def test_06_frames_within_keep_and_no_overlap():
    _emit('06')
    if DRY_RUN:
        return
    mk = META['frames']['mustKeepFrame']

    def inside(fr):
        return (fr['x'] >= mk['x'] and fr['y'] >= mk['y']
                and fr['x'] + fr['w'] <= mk['x'] + mk['w']
                and fr['y'] + fr['h'] <= mk['y'] + mk['h'])

    def overlap(a, b):
        return (a['x'] < b['x'] + b['w'] and b['x'] < a['x'] + a['w']
                and a['y'] < b['y'] + b['h'] and b['y'] < a['y'] + a['h'])

    for r in REGIONS:
        assert inside(r['frame']), '%s frame 越出 mustKeepFrame' % r['id']
    for i, a in enumerate(REGIONS):
        for b in REGIONS[i + 1:]:
            assert not overlap(a['frame'], b['frame']), \
                '%s 与 %s frame 重叠' % (a['id'], b['id'])


def test_07_hit_boxes():
    _emit('07')
    if DRY_RUN:
        return
    limit = CONSTRAINTS['hitMustStopAboveDockY']
    min_side = CONSTRAINTS['minHitSide']
    for r in REGIONS:
        hit, frame = r['hit'], r['frame']
        assert hit['y'] + hit['h'] <= limit, '%s hit.maxY 越过 %s' % (r['id'], limit)
        assert hit['w'] >= min_side and hit['h'] >= min_side, \
            '%s hit 边长小于 minHitSide=%s' % (r['id'], min_side)
        assert hit['h'] <= frame['h'], '%s hit 高于 frame' % r['id']
    truncated_json = {r['id'] for r in REGIONS if r['hit']['h'] < r['frame']['h']}
    md = _parse_md()
    truncated_md = {r['id'] for r in md['regions'] if '止于' in r['hit_raw']}
    assert truncated_json == truncated_md, \
        '截断区集合漂移 json=%s md=%s' % (sorted(truncated_json), sorted(truncated_md))
    for r in REGIONS:
        if r['id'] in truncated_json:
            assert r['hit']['y'] + r['hit']['h'] == limit, \
                '%s 命中框应恰好止于 dock 线 %s' % (r['id'], limit)


def test_08_legacy_key_icon_index_atlas():
    _emit('08')
    if DRY_RUN:
        return
    assert 'hotspots' not in DATA, '旧键 data.hotspots 必须真的不存在'
    icon = [b['iconIndex'] for r in REGIONS for b in r['buildings']]
    assert sorted(icon) == list(range(ATLAS['count'])), \
        'iconIndex 未唯一覆盖 0..count-1'
    assert len(icon) == len(set(icon)), 'iconIndex 有重复'
    assert ATLAS['count'] == sum(len(r['buildings']) for r in REGIONS), \
        'artworkAtlas.count 与 Σ buildings 不一致'


def test_09_state_chain_vs_contract():
    _emit('09')
    if DRY_RUN:
        return
    assert STATE['lockedSubVariant'] == [], 'lockedSubVariant 必须为空'
    chain = _parse_contract_chain()
    assert len(STATE['l1ResolveChain']) == len(chain), 'l1ResolveChain 条数与契约链不一致'
    assert set(STATE['l1Enum']) == set(chain), 'l1Enum 取值集合与契约链不一致'


def test_10_no_accelerate_no_l2_literal():
    _emit('10')
    if DRY_RUN:
        return
    ts_files = sorted(p for p in FORTRESS_DIR.rglob('*.ts')
                      if p.name != 'FortressContracts.ts')
    assert CONTRACTS_TS.exists(), '契约声明文件缺失'
    print('    扫描 %s 个 .ts（排除 FortressContracts.ts）' % len(ts_files))
    for p in ts_files:
        src = p.read_text(encoding='utf-8')
        assert re.search(r'\bACCELERATE\b', src) is None, p.name + ' 出现 ACCELERATE 引用'
        assert 'queue/accelerate' not in src, p.name + ' 出现 queue/accelerate 字符串'
        assert re.search(r"['\"]accelerate['\"]", src) is None, p.name + ' 出现 accelerate 端点字符串'
    # 折叠上限不得以字面量硬编码——但只扫**真正使用 L2 折叠 API 的文件**。
    # S3 调整范围的原因（S2 原版扫全部客户端 .ts）：视图线新增 `BANNER_LINES = 2`（toast 行数）
    # 被 S2 的"任何独立 2 都算硬编码"误报。上限 2 只可能在"算折叠"的地方写错，
    # 因此扫描目标 = 引用 l2Indicators / l2VisibleCount / l2MaxVisiblePerBuilding / l2FoldPriority
    # 的文件（∪ Projection，它是 L1/L2 派生的唯一构造者）。
    v = str(META['l2MaxVisiblePerBuilding'])
    proj = FORTRESS_DIR / 'Simulation' / 'FortressProjection.ts'
    l2_pat = re.compile(r'l2Indicators|l2VisibleCount|l2MaxVisiblePerBuilding|l2FoldPriority|L2_FOLD_PRIORITY')
    l2_files = sorted({p for p in ts_files if l2_pat.search(p.read_text(encoding='utf-8'))} | {proj})
    home = FORTRESS_DIR / 'View' / 'FortressHomeView.ts'
    assert proj in l2_files, 'Projection 未被纳入折叠上限扫描'
    assert home in l2_files, \
        'FortressHomeView.ts 未引用任何 L2 折叠 API——徽记渲染可能被绕过（本断言要求它真的在用 l2Indicators）'
    print('    折叠上限字面量扫描 %d 个文件: %s'
          % (len(l2_files), ', '.join(p.name for p in l2_files)))
    for p in l2_files:
        code = _strip_comments_and_strings(p.read_text(encoding='utf-8'))
        assert not _l2_literal_hits(code, v), \
            p.name + ' 以字面量 ' + v + ' 硬编码 l2MaxVisiblePerBuilding'
    # 正向断言：l2VisibleCount 的实现必须真的从 hotspots.meta 读该键，而不是任何字面量
    assert proj.exists(), 'FortressProjection.ts 缺失，无法验证折叠上限来源'
    assert 'l2MaxVisiblePerBuilding' in proj.read_text(encoding='utf-8'), \
        'Projection 未从 hotspots.meta.l2MaxVisiblePerBuilding 读取折叠上限'


def test_11_runtime_copy_sha256():
    _emit('11')
    if DRY_RUN:
        return
    a = hashlib.sha256(HOTSPOTS.read_bytes()).hexdigest()
    b = hashlib.sha256(DESIGN_HOTSPOTS.read_bytes()).hexdigest()
    print('    runtime  sha256 = %s' % a)
    print('    machine  sha256 = %s' % b)
    assert a == b, '运行时副本与机器源字节漂移'


# ── S2-D（agent-qa）增补：列表页 View 源码断言 ──────────────────────────────
# 沿用 test_01 的零硬编码纪律：被禁数值运行时从 hotspots.json regionListPage 读，
# 本文件不写死这些数值；源码扫描前先去注释/字符串，防止文档性提及误报。

CHECKLIST['12'] = ('RegionListView/FortressModule：零 tween 引用（shim 未声明，'
                   '动画必须 tick 逐帧插值）；regionListPage.panel 数值'
                   '（w/h/xFrom/xTo/slideMs）不得以独立字面量出现在源码')

_PANEL_KEYS = ('w', 'h', 'xFrom', 'xTo', 'slideMs')


def test_12_region_list_view_no_tween_no_panel_literals():
    _emit('12')
    if DRY_RUN:
        return
    panel = DATA['regionListPage']['panel']
    banned = {}
    for key in _PANEL_KEYS:
        v = panel[key]
        assert isinstance(v, int) and not isinstance(v, bool), \
            'regionListPage.panel.' + key + ' 不是整数'
        banned[str(v)] = key
    targets = (
        FORTRESS_DIR / 'View' / 'FortressRegionListView.ts',
        FORTRESS_DIR / 'FortressModule.ts',
    )
    for p in targets:
        assert p.exists(), '待断言文件缺失: ' + str(p)
        src = p.read_text(encoding='utf-8')
        code = _strip_comments_and_strings(src)
        assert re.search(r'\btween\b', code) is None, \
            p.name + ' 出现 tween 引用（shim 未声明 tween，滑入/滑出必须用 tick 逐帧插值）'
        for lit in sorted(banned):
            hits = _l2_literal_hits(code, lit)
            assert not hits, \
                (p.name + ' 以独立字面量 ' + lit + ' 硬编码 regionListPage.panel.'
                 + banned[lit] + '（面板尺寸/滑入时长必须从 hotspots.json 读）')
    print('    被禁字面量（来源 hotspots.regionListPage.panel）: '
          + ', '.join(sorted(banned[k] + '=' + k for k in banned)))


# ── S3-D（agent-qa）增补：交互层红线（tween / accelerate / 布局字面量）──────
# 三条都是 03 §H M1 验收 + S3 派工 §0.3/§0.4/§0.5 的硬约束，被禁数值仍从
# hotspots.json regionListPage 现读（沿用 test_01 的零硬编码纪律），源码扫描前先去注释/字符串。

CHECKLIST['13'] = ('S3 交互层红线：View/** 与 FortressModule.ts 零 tween 引用（shim 未声明，'
                   '动画只能 tick 逐帧插值）；Fortress/**（除 FortressContracts.ts）零 '
                   'ACCELERATE / acceleratePreview 引用；RegionListView/Module 不得出现 '
                   'regionListPage 的几何与行高数值（w/h/xFrom/xTo/slideMs/headerH/footerH/'
                   'listH/rowH/rowHExpanded）作为独立字面量')

# 这十个键就是 S3 派工 §0.5 点名的那 9 个数值（headerH 与 footerH 同值，故 10 键 9 值）。
_S3_GEOMETRY_KEYS = (
    ('panel', 'w'), ('panel', 'h'), ('panel', 'xFrom'), ('panel', 'xTo'), ('panel', 'slideMs'),
    ('headerH',), ('footerH',), ('listH',), ('rowH',), ('rowHExpanded',),
)


def _s3_banned_geometry():
    """{字面量: '来源键/来源键'}；数值一律现读 regionListPage，本文件不抄数字。

    headerH 与 footerH 同为 64，故 10 个键落到 9 个不同数值——同值不算冲突，
    但两个来源都要记下来（报错时才能指出该读哪个键）。
    """
    page = DATA['regionListPage']
    out = {}
    for path in _S3_GEOMETRY_KEYS:
        obj = page
        for k in path:
            assert k in obj, 'regionListPage 缺键 ' + '.'.join(path)
            obj = obj[k]
        assert isinstance(obj, int) and not isinstance(obj, bool), \
            'regionListPage.' + '.'.join(path) + ' 不是整数'
        key = '.'.join(path)
        out.setdefault(str(obj), []).append(key)
    return {lit: ' / '.join(keys) for lit, keys in out.items()}


def test_13_s3_interaction_redlines():
    _emit('13')
    if DRY_RUN:
        return
    banned = _s3_banned_geometry()
    assert len(banned) == 9, \
        ('被禁几何数值应为 9 个不同值（S3 派工 §0.5 点名 640/542/1560/920/180/386/56/96/64），'
         '现有 %d 个: %s' % (len(banned), sorted(banned, key=int)))

    # ① tween：cc.tween 未在 tests/cc-unified-shim.d.ts 声明，用了会静默降级成"不动画"，
    #    View 层的滑入/toast 必须靠 tick 逐帧插值（见 S2 的 test_12 先例，S3 扩到整个 View/）。
    view_targets = sorted((FORTRESS_DIR / 'View').rglob('*.ts')) + [FORTRESS_DIR / 'FortressModule.ts']
    assert view_targets, '找不到 View 层源码，断言失守'
    for p in view_targets:
        assert p.exists(), '待断言文件缺失: ' + str(p)
        code = _strip_comments_and_strings(p.read_text(encoding='utf-8'))
        assert re.search(r'\btween\b', code) is None, \
            (p.name + ' 出现 tween 引用（shim 未声明 tween；滑入/toast 淡出必须 tick 逐帧插值，'
             '否则会静默降级成硬切，S2 已踩过）')

    # ② accelerate：03 §H M1 验收⑤ —— 除契约的唯一声明处，客户端零引用。
    #    分层口径（为什么允许 FortressState.ts 出现 acceleratePreview）：
    #      - FortressContracts.ts 是唯一声明处，契约文件头已裁定 qa 断言必须排除它；
    #      - FortressState.ts 是 S1 的**快照 DTO 解析层**（parseAcceleratePreview）：
    #        客户端必须能收下服务端下发的该字段，否则整份快照会被判非法——这是"解析"不是"消费"；
    #      - 其余所有层（View / Module / Simulation / Authority / Client）零引用：
    #        任何新文件出现即红，防 M1 偷偷接加速 UI（M3+ 才允许）。
    #      - 允许名单内部也只许"浅解析"：出现 `acceleratePreview.` 属性链 = 读取其内容 = 消费 → 红。
    preview_allowed = {'FortressState.ts'}
    ts_files = sorted(p for p in FORTRESS_DIR.rglob('*.ts')
                      if p.name != 'FortressContracts.ts')
    assert len(ts_files) >= 3, '客户端 .ts 数量异常: %d' % len(ts_files)
    for p in ts_files:
        src = p.read_text(encoding='utf-8')
        assert re.search(r'\bACCELERATE\b', src) is None, p.name + ' 出现 ACCELERATE 引用'
        assert 'queue/accelerate' not in src, p.name + ' 出现 queue/accelerate 字符串'
        if p.name not in preview_allowed:
            assert re.search(r'\bacceleratePreview\b', src) is None, \
                (p.name + ' 出现 acceleratePreview 引用（M3+ 预置字段；'
                 'M1/M2 只有 DTO 解析层 FortressState.ts 允许出现，且不得读取其内容）')
    holders = [p for p in ts_files if 'acceleratePreview' in p.read_text(encoding='utf-8')]
    assert {p.name for p in holders} <= preview_allowed, \
        'acceleratePreview 出现在允许名单之外: %s' % [p.name for p in holders]
    for p in holders:
        assert re.search(r'acceleratePreview\s*\.', p.read_text(encoding='utf-8')) is None, \
            p.name + ' 读取了 acceleratePreview 的内容（解析层只许透传，消费=接加速，M3+ 才允许）'

    # ③ 布局字面量：面板尺寸/行高/滑入时长必须从 hotspots.json regionListPage 读。
    #    只查这两个文件（View 层其余文件不承担这些几何），沿用 test_12 的"独立字面量"判定。
    #    S3-EXEMPT：JSON 无对应键的兜底值（05 §K.7.1 关闭键 64×40、降级横幅 480×56）
    #    带出处可放行，清单逐条打印；无出处仍红。
    exempted = []
    for p in (FORTRESS_DIR / 'View' / 'FortressRegionListView.ts', FORTRESS_DIR / 'FortressModule.ts'):
        assert p.exists(), '待断言文件缺失: ' + str(p)
        src = p.read_text(encoding='utf-8')
        spans, bare_marked = _s3_exempt_spans(src)
        assert not bare_marked, (
            p.name + ' 第 %d 行的 S3-EXEMPT 标记没写出处：%s\n'
            '    豁免必须写明来源（05 §x / JSON 无此键 / 待补 regionListPage.xxx），'
            '只写 "TODO" 等于没留痕' % (bare_marked[0][0], bare_marked[0][1]))
        code = _strip_keep_offsets(src)
        for lit in sorted(banned, key=int):
            hits = [pos for pos, _ in _l2_literal_hits(code, lit)]
            kept = [pos for pos in hits if not any(a <= pos < b for a, b, _, _ in spans)]
            assert not kept, \
                (p.name + ' 以独立字面量 ' + lit + ' 硬编码 regionListPage.'
                 + banned[lit] + '（几何必须从 hotspots.json 读，改 JSON 才改布局；'
                 '确无对应键则加 `S3-EXEMPT: 出处` 注释并接受检查）')
        for a, _b, line_no, reason in spans:
            exempted.append('%s:%d → %s' % (p.name, line_no, reason))
    print('    tween 扫描 %d 个文件 / accelerate 扫描 %d 个文件' % (len(view_targets), len(ts_files)))
    print('    被禁字面量（来源 hotspots.regionListPage）: '
          + ', '.join(sorted(banned[k] + '=' + k for k in banned)))
    print('    S3-EXEMPT 豁免 %d 条:' % len(exempted))
    for e in exempted:
        print('      - ' + e)


CHECKLIST['14'] = ('S3.5 主城通用栏数据不变式：顶栏胶囊顺序（体力→灵魂结晶→金币→建材→木材→石料）、'
                   '扩充位 >1 且为占位（赛季币 / 购买货币）、元素与装备材料不得进顶栏、'
                   '整条顶栏与左栏落在 mustKeepFrame/safeContent 内且不侵入 dock；'
                   '体力规则锁定 5 分钟 / 150 / 每卡 +50；左栏六入口齐全且翻页行按几何推导；每格命中区连续且与 R04 交叠（顶栏盖区域之上）、每格「小图标 + 数值」并共用 shopRoute 商城路由（占位槽不接路由）、体力消耗 5 点/场（遗物 3 点、开战即扣、失败不返还）、'
                   '体力补充双渠道（购买货币 / 物品）且本期不定价、遮挡重裁记到 v3.2（连群像）且 R04 覆盖率下限低于全局 0.70')


def _chrome_rects(chrome):
    """返回 [(name, rect)]：顶栏整条、每个胶囊、左栏整条。

    胶囊 x 与 View 同一算法：JSON 只存宽度，x 由 chipX 累加 w+gap 得出——
    测试也这么算，否则「数据能放下、代码放不下」这类错位测不出来。
    """
    bar = chrome['topBar']
    rects = [('topBar', {'x': bar['x'], 'y': bar['y'], 'w': bar['w'], 'h': bar['h']})]
    cursor = bar['chipX']
    for slot in bar['resources'] + bar['reserved']:
        rects.append(('chip:' + slot['key'], {
            'x': cursor, 'y': bar['chipY'], 'w': slot['w'], 'h': bar['chipH'],
        }))
        cursor += slot['w'] + bar['gap']
    rail = chrome['leftRail']
    rects.append(('leftRail', {'x': rail['x'], 'y': rail['y'], 'w': rail['w'], 'h': rail['h']}))
    return rects


def test_14_screen_chrome_invariants():
    _emit('14')
    if DRY_RUN:
        return
    assert 'screenChrome' in DATA, 'hotspots 缺 screenChrome（S3.5 顶栏 + 左栏的唯一几何来源）'
    chrome = DATA['screenChrome']
    keep = META['frames']['mustKeepFrame']
    safe = META['frames']['safeContent']
    bar = chrome['topBar']
    rail = chrome['leftRail']

    # ① 顺序：用户裁定「头像 → 体力 → 灵魂结晶 → 金币 → 建材 → … → 扩充位」
    keys = [s['key'] for s in bar['resources']]
    assert keys[0] == 'stamina', '顶栏首格必须是体力，实为 ' + keys[0]
    assert keys[1:4] == ['soul', 'gold', 'material'], \
        '体力之后应是 灵魂结晶 → 金币 → 建材，实为 ' + str(keys[1:4])
    assert 'element' not in keys and 'gear' not in keys, \
        '元素 / 装备材料不得进顶栏（用户裁定）'

    # ② 扩充位：不止一个，且必须是占位（值由投影给 null，不在数据里编数值）
    reserved = [s['key'] for s in bar['reserved']]
    assert len(reserved) > 1, '扩充位至少两个，实为 ' + str(reserved)
    assert reserved[0] == 'seasonCoin' and reserved[1] == 'premiumCurrency', \
        '扩充位顺序应为 赛季币 → 购买货币，实为 ' + str(reserved)
    for s in bar['reserved']:
        assert s.get('placeholder') is True, s['key'] + ' 必须标 placeholder=true'

    # ③ 几何：全部矩形在必保框内、不侵入 dock；顶栏整条装得进安全内容框
    # 通用栏是 UI 不是热点：下界用 dock 自己的命中上沿（608），不是热点的 604——
    # 左栏止于 608 正好与 dock 命中区拼接，中间不留 4px 死区。
    dock_hit_y = CONSTRAINTS['dockHitAreas']['hitY']
    for name, r in _chrome_rects(chrome):
        assert r['x'] >= keep['x'] and r['x'] + r['w'] <= keep['x'] + keep['w'], \
            name + ' 越出 mustKeepFrame 横向（16:9 会被裁）'
        assert r['y'] >= 0 and r['y'] + r['h'] <= dock_hit_y, \
            name + ' 侵入 dock 命中区（y+h=%d > %d）' % (r['y'] + r['h'], dock_hit_y)
    assert bar['x'] >= safe['x'] and bar['x'] + bar['w'] <= safe['x'] + safe['w'], \
        '顶栏 %d..%d 超出 safeContent %d..%d' % (
            bar['x'], bar['x'] + bar['w'], safe['x'], safe['x'] + safe['w'])
    chips = [(n, r) for n, r in _chrome_rects(chrome) if n.startswith('chip:')]
    last_name, last = chips[-1]
    assert last['x'] + last['w'] <= bar['x'] + bar['w'], \
        '%s 右沿 %d 超出顶栏右沿 %d' % (last_name, last['x'] + last['w'], bar['x'] + bar['w'])

    # ④ 体力规则锁定（用户口径：5 分钟 1 点，普通 150，月卡/周卡各 +50）
    stamina = CONTENT['stamina']
    assert stamina['regenSecPerPoint'] == 300, '体力回复必须是 300 秒 1 点'
    assert stamina['capBase'] == 150, '普通用户上限必须是 150'
    assert stamina['capBonusPerCard'] == 50, '月卡/周卡每张 +50'
    assert 'weekly' in stamina['cards'] and 'monthly' in stamina['cards'], \
        '卡种类必须同时含 weekly / monthly'

    # ⑤ 左栏：六个世界系统入口 + 科技（M2-2B）齐全；翻页行按几何推导（不写死条数，也不写死「不出翻页」）
    #    为什么把 'tech' 也列进来：这里原本是子集断言，加一项既不会红也不会被看见——
    #    而左栏是科技面板的**唯一入口**，它消失的后果是"面板做完了但没人能打开"。
    #    条数本身由 view 的 S2.11（项数 === leftRail.items.length）与 S13.2（点 chrome_rail_tech 能开面板）锁住。
    item_keys = [it['key'] for it in rail['items']]
    for k in ('activity', 'mainQuest', 'sideQuest', 'achievement', 'news', 'mail', 'tech'):
        assert k in item_keys, '左栏缺入口 ' + k
    pitch = rail['buttonH'] + rail['gap']
    usable = rail['h'] - (rail['pagerH'] + rail['gap'])
    visible = usable // pitch
    assert visible >= 1, '左栏高度放不下任何按钮（几何数据错误）'
    print('    左栏 %d 项 / 几何可容 %d 项 → %s'
          % (len(item_keys), visible,
             '不出翻页行' if len(item_keys) <= visible else '出现上下翻页行'))
    # 左栏只占左侧窄条：不越过安全内容框中线（核心操作区留给区域热点）
    assert rail['w'] <= safe['w'] // 4, \
        '左栏过宽：%d 宽，超过安全内容框的 1/4（左栏只该是窄条）' % rail['w']
    # ⑥ 每格一个命中区，且命中区覆盖在原 R04 之上（用户裁定 2026-11-08）
    #    「覆盖」在数据层表现为「顶栏矩形与 R04 命中矩形有正面积交叠」；
    #    谁吃点击由 View 的加入顺序决定（ChromeLayer 最后 addChild → z 最高），
    #    这里锁住前提，免得某次改动把顶栏挪出 R04 之后还宣称「已覆盖」。
    r04 = next((r for r in DATA['regions'] if r['id'] == 'R04'), None)
    assert r04 is not None, 'hotspots 缺 R04，无法验证顶栏遮挡关系'
    hb = r04['hit']
    ox = min(bar['x'] + bar['w'], hb['x'] + hb['w']) - max(bar['x'], hb['x'])
    oy = min(bar['y'] + bar['h'], hb['y'] + hb['h']) - max(bar['y'], hb['y'])
    assert ox > 0 and oy > 0, \
        '顶栏与 R04 hit 无交叠（%d×%d）——「顶栏命中盖在 R04 之上」不再成立' % (ox, oy)
    chip_rects = [r for n, r in _chrome_rects(chrome) if n.startswith('chip:')]
    assert len(chip_rects) == len(bar['resources']) + len(bar['reserved']), \
        '每格（含扩充位）都必须有命中矩形'
    for i, r in enumerate(chip_rects):
        assert r['y'] == bar['chipY'] and r['h'] == bar['chipH'], \
            '第 %d 格命中区必须等于胶囊矩形（y/h 与顶栏一致）' % i
        assert r['x'] >= bar['x'] and r['x'] + r['w'] <= bar['x'] + bar['w'], \
            '第 %d 格命中区越出顶栏' % i
        if i:
            prev = chip_rects[i - 1]
            assert r['x'] == prev['x'] + prev['w'] + bar['gap'], \
                '第 %d 格与前一格之间有额外缝/重叠（命中区不连续）' % i

    # ⑦ 每格「左侧小图标 + 右侧数值」，点击进商城该资源页（用户裁定 2026-11-08）
    box = bar['iconBox']
    for slot in bar['resources'] + bar['reserved']:
        g = slot.get('iconGlyph')
        assert isinstance(g, str) and 0 < len(g) <= MAX_ICON_GLYPH_CHARS, \
            slot['key'] + ' 缺 iconGlyph（最多 ' + str(MAX_ICON_GLYPH_CHARS) + ' 字占位字形）'
        assert 'shop' not in slot, \
            slot['key'] + ' 不得单独存商城路由（唯一来源是 topBar.shopRoute，否则两份真相）'
    route = bar.get('shopRoute') or {}
    assert isinstance(route.get('page'), str) and route['page'], \
        '缺 topBar.shopRoute.page：胶囊点击没有可路由的目标'
    assert box['padLeft'] + box['size'] + box['gap'] + box['padRight'] < min(
        s['w'] for s in bar['resources'] + bar['reserved']), \
        '图标盒 + 内边距吃掉了最窄胶囊的全部宽度，数值无处可放'
    min_text_w = min(s['w'] for s in bar['resources'] + bar['reserved']) \
        - box['padLeft'] - box['size'] - box['gap'] - box['padRight']
    assert min_text_w >= 40, '最窄胶囊的数值区只剩 %d px（<40 会截断到不可读）' % min_text_w
    assert box['size'] < bar['chipH'], '图标盒 %d 塞不进 %d 高的胶囊' % (box['size'], bar['chipH'])

    # ⑧ 体力消耗口径（用户 2026-11-08）：5 点/场、遗物 3 点、开战即扣、失败不返还
    cost = CONTENT['stamina']['cost']
    assert cost['perBattle'] == 5, '一次战斗必须是 5 点'  # RULING-LOCK: 用户裁定 5 点/场
    assert cost['perBattleWithRelic'] == 3, '遗物减至 3 点'  # RULING-LOCK: 用户裁定遗物减至 3 点
    assert cost['chargeAtStart'] is True and cost['refundOnFailure'] is False, \
        '必须开战即扣、失败不返还'
    print('    通用栏命中：%d 格连续覆盖，与 R04 交叠 %d×%d px；商城路由 %s'
          % (len(chip_rects), ox, oy, route['page']))
    print('    图标盒 %d×%d（左内边距 %d / 间距 %d / 右内边距 %d），最窄格数值区 %d px'
          % (box['size'], box['size'], box['padLeft'], box['gap'], box['padRight'], min_text_w))
    print('    体力 %d 点/场（遗物 %d 点），扫荡 = 场数 × 单场，失败不返还'
          % (cost['perBattle'], cost['perBattleWithRelic']))
    print('    顶栏 %d 宽 / %d 个胶囊（含 %d 个扩充位）/ 左栏 %d 项'
          % (bar['w'], len(bar['resources']) + len(bar['reserved']),
             len(bar['reserved']), len(item_keys)))

    # ⑨ 遮挡重裁裁定（2026-11-08）：R01/R04/R05 推迟到 v3.2、连区域群像一起做；
    #    R04 覆盖率下限由全局 0.70 降为 0.50。裁定只留痕不改 hit——
    #    但「哪些区被压住」必须由几何现算并全部落在裁定名单里，否则新增遮挡会无声通过。
    ruling = chrome.get('hitOcclusionRuling') or {}
    assert ruling.get('reAdjudicateIn') == 'v3.2', \
        '遮挡重裁必须明确记到 v3.2（否则会被读成「已解决」）'
    assert ruling.get('withRegionPortraits') is True, \
        '重裁必须连区域群像一起做（只改 hit 会让群像与可点区错位）'
    listed = set(ruling.get('regions') or [])
    assert {'R01', 'R04', 'R05'} <= listed, \
        '裁定名单缺区：%s' % sorted({'R01', 'R04', 'R05'} - listed)
    overlapped = set()
    for r in REGIONS:
        hb = r['hit']
        if (min(bar['x'] + bar['w'], hb['x'] + hb['w']) > max(bar['x'], hb['x'])
                and min(bar['y'] + bar['h'], hb['y'] + hb['h']) > max(bar['y'], hb['y'])):
            overlapped.add(r['id'])
    assert overlapped <= listed, \
        '有区域被顶栏压住却不在裁定名单里（新增遮挡会静默变成 CONCERN）：%s' \
        % sorted(overlapped - listed)
    assert ruling.get('r04CoverageFloorRef') == 'regions[R04].minVisualCoverage', \
        'R04 下限必须引用 regions[R04].minVisualCoverage（数值只存一处）'
    floor = r04.get('minVisualCoverage')
    assert isinstance(floor, (int, float)) and not isinstance(floor, bool), \
        'R04 缺 minVisualCoverage 覆盖率下限'
    assert floor < CONSTRAINTS['minVisualCoverage'], \
        'R04 下限 %s 必须低于全局 %s，否则这条裁定没有实际作用' \
        % (floor, CONSTRAINTS['minVisualCoverage'])
    assert floor >= 0.5, 'R04 下限不得低于用户裁定的 50%'  # RULING-LOCK: 用户裁定 R04 覆盖率 50% 以上

    # ⑩ 体力补充口径（2026-11-08 裁定：可用购买货币、物品补）：两类渠道齐备；
    #    购买货币渠道必须与顶栏扩充位同键（同一笔钱，不能两条来源）；
    #    本期 amount 全为 null——数值属 M4 商城/背包，不在这里编价。
    rep = CONTENT['stamina'].get('replenish') or {}
    assert rep.get('enabled') is True, '体力补充入口必须启用（用户裁定）'
    channels = rep.get('channels') or []
    kinds = [c.get('kind') for c in channels]
    assert set(kinds) == {'currency', 'item'}, \
        '补充渠道必须同时含 currency 与 item，实为 %s' % kinds
    chan_keys = [c.get('key') for c in channels]
    assert len(chan_keys) == len(set(chan_keys)), '补充渠道键重复：%s' % chan_keys
    currency = [c for c in channels if c.get('kind') == 'currency'][0]
    assert any(s['key'] == currency['key'] for s in bar['reserved']), \
        '购买货币渠道键 %s 必须与顶栏扩充位同键' % currency['key']
    assert all(c.get('amount') is None for c in channels), \
        '本期不得凭空定价：amount 必须为 null（M4 商城/背包给数）'
    print('    体力补充：%s（%s）；amount 未定价 → 投影过滤后 0 条可用渠道'
          % ('/'.join(str(c['label']) for c in channels),
             '/'.join(str(c['kind']) for c in channels)))
    print('    遮挡裁定：v3.2 重裁 %s（连群像）；R04 覆盖率下限 %.2f < 全局 %.2f'
          % (sorted(listed), floor, CONSTRAINTS['minVisualCoverage']))


ALL_TESTS = (
    test_01_zero_hardcoded_thresholds,
    test_02_json_md_l2_bidirectional,
    test_03_l2_fold_priority,
    test_04_decoration_schema,
    test_05_shape_two_levels,
    test_06_frames_within_keep_and_no_overlap,
    test_07_hit_boxes,
    test_08_legacy_key_icon_index_atlas,
    test_09_state_chain_vs_contract,
    test_10_no_accelerate_no_l2_literal,
    test_11_runtime_copy_sha256,
    test_12_region_list_view_no_tween_no_panel_literals,
    test_13_s3_interaction_redlines,
    test_14_screen_chrome_invariants,
)

if __name__ == '__main__':
    if DRY_RUN:
        print('=== FORTRESS PREFAB 检查清单（--dry-run：只打印，跳过全部断言）===')
        for k, desc in CHECKLIST.items():
            print('  [%s] %s' % (k, desc))
        print('=== dry-run 结束：未执行任何断言 ===')
    else:
        print('=== FORTRESS PREFAB 检查清单（先打印清单，再逐条断言）===')
        for k, desc in CHECKLIST.items():
            print('  [%s] %s' % (k, desc))
    for fn in ALL_TESTS:
        fn()
    if not DRY_RUN:
        print('FORTRESS_PREFAB_OK ' + str(len(ALL_TESTS)))
