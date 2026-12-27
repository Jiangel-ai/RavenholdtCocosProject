import hashlib
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

class BattleSessionContractTests(unittest.TestCase):
    def test_v11_engine_and_frozen_rule_sources_are_unchanged(self):
        manifest = json.loads((ROOT / 'reference/RH35_DEV1144_SESSION2A_DOCS/protected_source_hashes.json').read_text(encoding='utf-8'))
        self.assertGreaterEqual(len(manifest), 30)
        for rel, expected in manifest.items():
            # The historical manifest retains original paths and hashes.
            location = ROOT / ('reference/' + rel if rel.startswith(('RH35_DEV4_DOCS/', 'RH35_DEV83P_DOCS/')) else rel)
            actual = hashlib.sha256(location.read_bytes()).hexdigest()
            self.assertEqual(actual, expected, rel)

    def test_three_frozen_mechanisms_remain_frozen(self):
        frozen = json.loads((ROOT / 'reference/RH35_DEV4_DOCS/frozen_scope.dev4.json').read_text(encoding='utf-8'))
        self.assertEqual(set(frozen['frozen_mechanisms']), {'FORMATION', 'SKILL_REPLACE', 'FORM_CHANGE'})
        rows = (ROOT / 'reference/RH35_DEV83P_DOCS/development_scope.dev83p.csv').read_text(encoding='utf-8').splitlines()
        by_id = {row.split(',', 1)[0]: row for row in rows if row and not row.startswith('skill_id,')}
        for skill_id in ('LM-0052', 'LM-0053', 'LM-0076', 'TDJ-0018', 'TDJ-0019', 'TDJ-0021', 'TDJ-0022'):
            self.assertIn(',FROZEN,', by_id[skill_id])
        ruleset = (ROOT / 'old/reference/RH35_DEV83P_DOCS/README.md').read_text(encoding='utf-8')
        self.assertIn('追击禁用', ruleset)

    def test_session_contract_has_no_cocos_or_combat_outcome_inputs(self):
        session_root = ROOT / 'assets/scripts/Battle/Session'
        files = list(session_root.rglob('*.ts'))
        self.assertGreaterEqual(len(files), 5)
        for path in files:
            source = path.read_text(encoding='utf-8')
            self.assertNotRegex(source, r"from\s+['\"]cc['\"]")
            self.assertNotIn('sp.Skeleton', source)
        types = (session_root / 'contracts/BattleSessionTypes.ts').read_text(encoding='utf-8')
        intent = types.split('export type BattleIntent =', 1)[1].split('\n\nexport interface BattleSkillReadModel', 1)[0]
        for forbidden in ('pursuit', 'formation', 'skillReplace', 'formChange', 'damage:', 'hpAfter', 'hitChance'):
            self.assertNotIn(forbidden, intent)

if __name__ == '__main__':
    unittest.main(verbosity=2)
