import unittest
from ..assets import test_gacha_r2 as fixtures
from ..assets import gacha_r2 as g
from .hero_build_v1 import prepare_owned_team

class HeroBuildTests(unittest.TestCase):
    def setUp(self):
        self.f = fixtures.R2Tests()
        self.addCleanup(self.f.doCleanups)
        self.f.setUp()
        self.f.tickets(1)
        self.f.do(self.f.pool('draw',count=1))
        self.iid=self.f.snap()['ownedHeroes'][0]['instanceId']
    def save(self):
        self.f.do(self.f.body('team',mode='story',slots=[self.iid]))
    def build(self,rev=None,account=None):
        with self.f.s.txn() as db:
            return prepare_owned_team(self.f.r,db,account or self.f.a,mode='story',expected_revision=rev or self.f.snap()['stateRevision'],allowed_slots=['blue-1'])
    def test_snapshot_and_growth(self):
        self.save(); a=self.build(); self.assertEqual(a,self.build()); self.assertEqual(a['units'][0]['heroInstanceId'],self.iid)
        with self.f.s.txn() as db:
            p,_=self.f.l._player(db,self.f.a);h=self.f.growth._hero(db,p,self.iid);self.f.growth._write_hero(db,p,h,level=20,experience=0,star=1)
        b=self.build();self.assertNotEqual(a['sha256'],b['sha256']);self.assertNotEqual(a['units'][0]['stats'],b['units'][0]['stats']);self.assertEqual(b['units'][0]['level'],20)
    def test_empty_and_stale(self):
        self.f.denied('HERO_BATTLE_TEAM_INVALID',self.build);self.save();self.f.denied('CONFLICT_VERSION',lambda:self.build('0'))
    def test_foreign_and_unavailable(self):
        self.save();other=self.f.account('other');rev=self.f.r.snapshot(other)['stateRevision']
        with self.f.s.txn() as db:
            p,_=self.f.l._player(db,other);db.execute('INSERT INTO rh_gacha_r2_team VALUES(?,?,?)',(p,'story','["'+self.iid+'"]'))
        self.f.denied('HERO_NOT_OWNED',lambda:self.build(rev,other))
        with self.f.s.txn() as db:db.execute('UPDATE player_hero_global SET fatigue_until_ms=? WHERE hero_instance_id=?',(self.f.now+1000,self.iid))
        self.f.denied('HERO_BUILD_LOCKED',self.build)
