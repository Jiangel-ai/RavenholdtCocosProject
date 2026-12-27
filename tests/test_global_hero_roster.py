"""P3 global roster: server never trusts a client award, SQLite commits XP with rewards."""
import json
import tempfile
import unittest
from pathlib import Path
from . import test_p2_battle as fixture_data
from online.battle_repo import BattleRepository

class GlobalHeroRosterTests(unittest.TestCase):
    def setUp(self):
        self.fixture=fixture_data.BattleTest('test_roster_ownership_and_dev_gate')
        self.fixture.setUp()
        self.addCleanup(self.fixture.tearDown)
        self.s=self.fixture.service
        self.s.setup(fixture_data.SQL/'sqlite_schema.sql',fixture_data.SQL/'p1a_sqlite.sql',fixture_data.SQL/'p1b_identity_sqlite.sql',
            fixture_data.SQL/'p1b2_fortress_sqlite.sql',fixture_data.SQL/'p1b2c_content_sqlite.sql',
            fixture_data.SQL/'p2_battle_sqlite.sql',fixture_data.SQL/'p3_hero_global_sqlite.sql')
        self.manifest_path=Path(self.fixture.tmp.name)/'global-hero.manifest.json'
        manifest=json.loads(fixture_data.DEV_MANIFEST.read_text())
        manifest['heroXpRequiredByLevel']=[100]*64  # TEST-only, not approved game growth
        manifest['scenarios'][0]['heroExperience']={'victory':170,'defeat':0,'draw':0}
        self.manifest_path.write_text(json.dumps(manifest))
        self.s.battle_repo=BattleRepository(self.s,fixture_data.CONTENT,self.manifest_path)
        self.fixture.repo=self.s.battle_repo
    def test_online_roster_read_owned_only_and_exposes_full_state(self):
        heroes=self.s.hero_roster(self.fixture.a)['heroes']
        self.assertEqual([h['instanceId'] for h in heroes],['guardian.1','mage.1'])
        self.assertEqual(heroes[0]['level'],1)
        self.assertEqual(heroes[0]['experience'],0)
        self.assertEqual(heroes[0]['star'],1) # no invented global rank from legacy record
        self.assertEqual(heroes[0]['expedition']['injury'],'healthy')
        self.assertEqual(self.s.hero_roster(self.fixture.b)['heroes'],[])
    def test_authoritative_victory_xp_levels_and_exactly_once(self):
        ticket=self.fixture.play_victory()
        self.assertEqual(self.s.hero_roster(self.fixture.a)['heroes'][0]['experience'],0)
        from uuid import uuid4
        request={'sessionId':ticket,'requestId':str(uuid4()),'expectedStep':len(fixture_data.WIN)}
        # A new release's XP curve must not rewrite an already-issued ticket.
        self.fixture.repo.hero_xp_curve=[900]*64
        first=self.fixture.repo.settle(self.fixture.a,request)
        self.assertEqual(first['heroProgress'][0]['experienceAwarded'],170)
        self.assertEqual(first['heroProgress'][0]['newLevel'],2)
        self.assertEqual(first['heroProgress'][0]['experienceRemaining'],70)
        self.assertEqual(first['heroProgress'][1]['newLevel'],2)
        self.assertEqual(self.fixture.repo.settle(self.fixture.a,request),first)
        heroes=self.s.hero_roster(self.fixture.a)['heroes']
        self.assertEqual([(h['level'],h['experience']) for h in heroes],[(2,70),(2,70)])
        self.assertEqual(self.s.hero_roster(self.fixture.b)['heroes'],[])
    def test_rollback_includes_xp_on_receipt_failure(self):
        ticket=self.fixture.play_victory()
        from uuid import uuid4
        req={'sessionId':ticket,'requestId':str(uuid4()),'expectedStep':len(fixture_data.WIN)}
        old=self.fixture.repo._remember
        def injected(*args):
            if args[3]=='/v1/battle/settle':raise RuntimeError('injected rollback')
            return old(*args)
        self.fixture.repo._remember=injected
        with self.assertRaisesRegex(RuntimeError,'injected rollback'):
            self.fixture.repo.settle(self.fixture.a,req)
        self.assertEqual(self.s.hero_roster(self.fixture.a)['heroes'][0]['experience'],0)
        self.fixture.repo._remember=old
        ret=self.fixture.repo.settle(self.fixture.a,req)
        self.assertEqual(ret['heroProgress'][0]['newLevel'],2)
    def test_authority_rejects_xp_without_curve_or_unsafe_amounts(self):
        manifest=json.loads(self.manifest_path.read_text())
        manifest.pop('heroXpRequiredByLevel')
        self.manifest_path.write_text(json.dumps(manifest))
        with self.assertRaisesRegex(ValueError,'curve required'):
            BattleRepository(self.s,fixture_data.CONTENT,self.manifest_path)
        manifest['heroXpRequiredByLevel']=[100]*64
        manifest['scenarios'][0]['heroExperience']['victory']=-10
        self.manifest_path.write_text(json.dumps(manifest))
        with self.assertRaisesRegex(ValueError,'experience per outcome'):
            BattleRepository(self.s,fixture_data.CONTENT,self.manifest_path)
