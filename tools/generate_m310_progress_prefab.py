"""M3-10: build a standalone, editor-editable growth/ascension dialog.
Existing prefab UUIDs remain untouched; uses M3-9's verified serialization pattern.
"""
import json
from generate_m39_detail_prefabs import SOURCE,make,L,B
entries=[L('ProgressTitle',0,224,630,56,31),L('ProgressLevel',0,170,610,45,24),
 L('ProgressStars',0,129,640,44,23),L('ProgressStatsHeader',0,91,640,38,20)]
for i in range(4):
 y=49-i*48
 entries += [L(f'ProgressStatName_{i}',-190,y,200,42,21),L(f'ProgressStatValue_{i}',145,y,330,42,22)]
entries += [L('ProgressFootnote',0,-156,645,48,19),B('ProgressConfirm',154,-218,220,54,20),
 B('ProgressClose',0,-218,220,54,20)]
if __name__=='__main__':
 make('HeroProgressContentRH','a4e9a01a-3fa9-4ad5-9e09-311ce7f6d906',720,550,entries,json.loads(SOURCE.read_text(encoding='utf8')))
