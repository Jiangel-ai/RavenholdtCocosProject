"""M2-2B · 科技表逐节点对拍（门禁 [17] 的被测对象）

为什么要有这一份：
  `assets/resources/fortress/fortress_content.json` 的 `tech` 块是**生成出来的**——
  源头是 `design/fortress/01_要塞系统GDD.md §4.1/§4.2` 的策划表，中间落到
  `tests/fixtures/fortress/tech-tables.golden.json`，再由生成器派生进内容表。
  这条链上任何一次手改（补一个节点、改一个消耗、把 `requires` 抄错一行）都不会崩，
  只会让面板显示一个不该存在的科技，或者让 2011 判在错误的前置上——**静默错**。

判据（与 2A 的 16 栋逐格对拍同形）：
  ⓪ golden 与 content 的节点**集合相等**（不多不少，点名到 designId）；
  ① 逐节点 × 逐字段相等（name/tree/tier/requires/时长/消耗/效果/建筑资格）；
  ② 三棵树、层级解锁表、研位阈值表逐项相等。
每条断言的消息都点名「哪个节点、哪个字段、期望什么、实际什么」，不写"N 条通过"。

打印 `FORTRESS_TECH_TABLES_OK <检查的节点数>`，供门禁 [17] 读断言规模
（只判 exit code 的话，一个把断言删空的文件也能绿）。
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDEN_PATH = ROOT / 'tests' / 'fixtures' / 'fortress' / 'tech-tables.golden.json'
CONTENT_PATH = ROOT / 'assets' / 'resources' / 'fortress' / 'fortress_content.json'

# 逐节点比对的字段（`id` 单独作为键；`designId` 只存在于 golden，是给策划表对号用的）
NODE_FIELDS = ('name', 'tree', 'tier', 'researchDurationSec', 'cost', 'effect')


def _load():
    golden = json.loads(GOLDEN_PATH.read_text(encoding='utf-8'))
    content = json.loads(CONTENT_PATH.read_text(encoding='utf-8'))
    return golden, content['tech']


def test_tech_block_shape():
    """内容表的 tech 块形状：三棵树 / 层级解锁 / 研位阈值，与 golden 逐项相等。"""
    golden, tech = _load()
    assert [t['id'] for t in tech['trees']] == [t['id'] for t in golden['trees']], \
        'tech.trees 的 id 序列与策划表不一致（顺序即面板里的树顺序）'
    assert [t['name'] for t in tech['trees']] == [t['name'] for t in golden['trees']], \
        'tech.trees 的名称与策划表不一致'
    assert tech['tierUnlock'] == golden['tierUnlock'], \
        'tech.tierUnlock 与策划表不一致（T1..T5 的图书馆门槛）' \
        f'：期望 {golden["tierUnlock"]}，实际 {tech["tierUnlock"]}'
    assert tech['researchSlotsByLibraryLevel'] == golden['researchSlotsByLibraryLevel'], \
        'tech.researchSlotsByLibraryLevel 与策划表不一致（Lv1~9 一槽 / Lv10 起两槽）' \
        f'：期望 {golden["researchSlotsByLibraryLevel"]}，实际 {tech["researchSlotsByLibraryLevel"]}'
    assert len(tech['nodes']) == golden['totals']['nodes'], (
        'tech.nodes 数量与 golden.totals.nodes 不一致：'
        f'期望 {golden["totals"]["nodes"]}，实际 {len(tech["nodes"])}'
    )
    assert len(tech['trees']) == golden['totals']['trees'], (
        'tech.trees 数量与 golden.totals.trees 不一致：'
        f'期望 {golden["totals"]["trees"]}，实际 {len(tech["trees"])}'
    )


def test_tech_nodes_parity():
    """逐节点对拍：集合相等 + 每个字段相等 + 建筑资格不丢不多。"""
    golden, tech = _load()
    content_by_id = {}
    for node in tech['nodes']:
        assert node['id'] not in content_by_id, f'content.tech.nodes 出现重复 id：{node["id"]}'
        content_by_id[node['id']] = node

    golden_ids = [n['id'] for n in golden['nodes']]
    missing = [n['designId'] + '(' + n['id'] + ')' for n in golden['nodes'] if n['id'] not in content_by_id]
    assert not missing, 'content.tech.nodes 缺策划表里的节点：' + '、'.join(missing)

    extra = sorted(set(content_by_id) - set(golden_ids))
    assert not extra, (
        'content.tech.nodes 有策划表里不存在的节点：' + '、'.join(extra)
        + '（凭空多一个科技 = 面板上出现一个策划没设计的可研项）'
    )

    checked = 0
    for want in golden['nodes']:
        design_id = want['designId']
        got = content_by_id[want['id']]
        for field in NODE_FIELDS:
            assert got.get(field) == want[field], (
                f'{design_id} 的 {field} 与策划表不一致：期望 {want[field]!r}，实际 {got.get(field)!r}'
            )
        assert sorted(got.get('requires') or []) == sorted(want['requires']), (
            f'{design_id} 的前置科技与策划表不一致：'
            f'期望 {want["requires"]}，实际 {got.get("requires")}'
        )
        # 建筑资格：golden 有就必须一字不差地存在；golden 没有就不许出现在内容表里
        # （多一个 requiresBuilding = 玩家被一道策划没设的门卡住，而且 2011 的 message 会点名一座
        #  根本不该参与判断的建筑）。
        if 'requiresBuilding' in want:
            assert got.get('requiresBuilding') == want['requiresBuilding'], (
                f'{design_id} 的建筑资格与策划表不一致：'
                f'期望 {want["requiresBuilding"]}，实际 {got.get("requiresBuilding")}'
            )
        else:
            assert 'requiresBuilding' not in got, (
                f'{design_id} 不该有建筑资格，内容表却写了 {got["requiresBuilding"]}'
            )
        assert got.get('gameplayBonus') == want.get('gameplayBonus'), (
            f'{design_id} 的机器可读科技收益与策划表不一致：'
            f'期望 {want.get("gameplayBonus")}，实际 {got.get("gameplayBonus")}'
        )
        checked += 1

    print(f'FORTRESS_TECH_TABLES_OK {checked}')
