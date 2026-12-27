import unittest,tempfile,copy,json
from pathlib import Path
from manage import ROOT, DOC, tracked, compare, digest, owner, validate_ledger, normalized, load

class GovernanceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.b=load(ROOT/DOC/'baseline.json');cls.rules=load(ROOT/DOC/'ownership.json')['rules'];cls.ledger=load(ROOT/DOC/'tasks.json')
    def test_real_baseline(self):
        self.assertEqual(digest(self.b['files']),self.b['sourceDigest']);self.assertEqual(compare(self.b['files'],tracked(ROOT)),dict(missing=[],added=[],changed=[]))
    def test_ledger(self):self.assertEqual(validate_ledger(self.ledger,self.rules,self.b),[])
    def test_drift(self):
        with tempfile.TemporaryDirectory() as d:
            r=Path(d);(r/'assets').mkdir();(r/'assets/x.ts').write_text('before');(r/'assets/x.png').write_bytes(b'image');(r/'assets/x.png.meta').write_text('metadata');a=tracked(r);self.assertNotIn('assets/x.png',a);self.assertIn('assets/x.png.meta',a);(r/'assets/x.ts').write_text('after');(r/'assets/x.png.meta').unlink();(r/'assets/y.ts').write_text('new');self.assertEqual(compare(a,tracked(r)),dict(missing=['assets/x.png.meta'],added=['assets/y.ts'],changed=['assets/x.ts']))
    def test_path_owner(self):
        for path,expected in [('assets/resources/story/approved_actor_catalog.json.meta','A13'),('assets/resources/story/story_catalog.json','A04'),('assets/resources/v11packs/story-battles.json','A05'),('assets/resources/battle-maps/story-0-1/story-0-1.tmx.meta','A04'),('assets/resources/battle-maps/story-0-1/background-hd.png','A13'),('server/src/online/fortress_repo.py','A07'),('assets/scripts/Battle/Engine/V11/Contracts.ts','A02'),('assets/scripts/HeroState/GlobalHeroStateRH.ts','A06'),('unregistered/new.ts','UNASSIGNED')]:self.assertEqual(owner(path,self.rules)['owner'],expected)
    def test_bad_paths(self):
        for p in ['../x','/x','C:/x','a\\b','a//b','a/./b']:
            with self.assertRaises(ValueError):normalized(p)
    def test_collision_and_protection(self):
        l=copy.deepcopy(self.ledger);a=next(t for t in l['tasks'] if t['id']=='A04-01');b=next(t for t in l['tasks'] if t['id']=='A13-01');f='assets/resources/story/approved_actor_catalog.json';a.update(status='in_progress',writeFiles=[f]);b.update(status='in_progress',writeFiles=[f]);err=validate_ledger(l,self.rules,self.b);self.assertTrue(any('cross-owner' in x for x in err));self.assertTrue(any('collision' in x for x in err));self.assertTrue(any('protected' in x for x in err))
    def test_deferred_pvp_and_cycle(self):
        l=copy.deepcopy(self.ledger);a=next(t for t in l['tasks'] if t['id']=='A00-01');a['dependencies']=['A00-02'];b=next(t for t in l['tasks'] if t['id']=='A10-01');b['status']='ready';err=validate_ledger(l,self.rules,self.b);self.assertTrue(any('cycle' in x for x in err));self.assertTrue(any('PVP' in x for x in err))
if __name__=='__main__':unittest.main()
