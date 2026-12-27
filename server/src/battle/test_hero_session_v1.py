import unittest
from . import test_hero_battle_preview_v1 as fixtures
from .hero_session_v1 import HeroSessions

class SessionTests(unittest.TestCase):
    def setUp(self):
        self.f=fixtures.PreviewTests();self.addCleanup(self.f.doCleanups);self.f.setUp()
        self.g=self.f.g;self.s=HeroSessions(self.g.r,self.f.r)
    def entry(self,key='entry'):
        return self.s.entry(self.g.a,request_id=key,expected_revision=self.g.snap()['stateRevision'])
    def test_restart_and_retry(self):
        a=self.entry();sid=a['sessionId'];self.assertEqual(a,self.entry())
        cmd={'type':'endHero','unitId':'blue-1'}
        b=self.s.action(self.g.a,sid,sequence=0,command=cmd)
        self.assertEqual(b,self.s.action(self.g.a,sid,sequence=0,command=cmd))
        self.assertEqual(b,HeroSessions(self.g.r,self.f.r).resume(self.g.a,sid))
        self.assertEqual(b['sequence'],1)
        self.g.denied('REQUEST_CONFLICT',lambda:self.s.action(self.g.a,sid,sequence=0,command={'type':'endHero','unitId':'blue-2'}))
    def test_isolation_and_forfeit(self):
        before=self.g.snap();a=self.entry();sid=a['sessionId'];other=self.g.account('other')
        self.g.denied('NOT_FOUND',lambda:self.s.resume(other,sid))
        self.g.denied('BATTLE_ALREADY_ACTIVE',lambda:self.entry('second'))
        self.g.denied('BATTLE_SEQUENCE_CONFLICT',lambda:self.s.action(self.g.a,sid,sequence=1,command={'type':'endHero','unitId':'blue-1'}))
        self.g.denied('BATTLE_ILLEGAL_ACTION',lambda:self.s.action(self.g.a,sid,sequence=0,command={'type':'endHero','unitId':'foreign'}))
        self.assertEqual(a,self.s.resume(self.g.a,sid))
        self.assertEqual('forfeited',self.s.forfeit(self.g.a,sid)['status'])
        self.assertEqual(before,self.g.snap());self.assertNotEqual(sid,self.entry('second')['sessionId'])
