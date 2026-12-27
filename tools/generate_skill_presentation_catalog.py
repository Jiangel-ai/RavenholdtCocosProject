#!/usr/bin/env python3
import json
from pathlib import Path
root=Path(__file__).resolve().parents[1]
source=root/'assets/resources/ravenholdt/battle-skill-presentations.json'
target=root/'assets/scripts/BattleView/presentation/GeneratedSkillPresentationCatalog.ts'
data=json.loads(source.read_text(encoding='utf-8'))
text='/** Generated from ravenholdt/battle-skill-presentations.json. Do not hand-edit. */\nexport const BUNDLED_SKILL_PRESENTATION_CATALOG = '+json.dumps(data,ensure_ascii=False,indent=2)+' as const;\n'
target.write_text(text,encoding='utf-8')
