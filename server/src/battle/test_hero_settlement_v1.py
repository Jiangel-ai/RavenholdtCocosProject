import unittest
from unittest.mock import patch
from . import test_hero_session_v1 as fixtures
from .hero_session_v1 import HeroSessions

class SettlementTests(fixtures.SessionTests):
    def finish(self,sid):
        # Explicit fixture: terminal outcome injection, not a real battle victory.
        with self.g.s.txn() as db: db.execute("UPDATE rh_hero_session_v1 SET status='finished' WHERE id=?",(sid,))
    def test_reward_retry_and_rollback(self):
        sid=self.entry()['sessionId']; self.g.denied('BATTLE_NOT_FINISHED',lambda:self.s.settle(self.g.a,sid)); self.finish(sid)
        before=self.g.snap()
        with patch.object(self.s,'_replay',return_value={'outcome':'victory'}):
            with patch.object(self.g.l,'apply_in_txn',side_effect=RuntimeError('fault')):
                with self.assertRaises(RuntimeError): self.s.settle(self.g.a,sid)
            self.assertEqual(before,self.g.snap())
            r=self.s.settle(self.g.a,sid)
        self.assertEqual(len(r['heroXp']),2); self.assertIsNotNone(r['asset'])
        self.assertEqual(r,HeroSessions(self.g.r,self.f.r).settle(self.g.a,sid))
        self.g.denied('NOT_FOUND',lambda:self.s.settle(self.g.account('other'),sid))
    def test_defeat_and_forfeit(self):
        sid=self.entry()['sessionId']; self.finish(sid); before=self.g.snap()
        with patch.object(self.s,'_replay',return_value={'outcome':'defeat'}): r=self.s.settle(self.g.a,sid)
        self.assertEqual(r['heroXp'],[]);self.assertIsNone(r['asset']);self.assertEqual(before,self.g.snap())
        sid=self.entry('next')['sessionId'];self.s.forfeit(self.g.a,sid);self.g.denied('BATTLE_NOT_FINISHED',lambda:self.s.settle(self.g.a,sid))

    def test_real_terminal_atomic_retry(self):
        e=self.entry();sid=e['sessionId']
        # Discover the terminal command from the immutable snapshot, rather than
        # assuming the random fixture always wins on command nine.
        with self.g.s.txn() as db:
            import json
            prepared=json.loads(self.s._row(db,self.s._player(db,self.g.a),sid)['prepared'])
        commands=[]
        for seq in range(40):
            cmd={'type':'endHero','unitId':e['battle']['controllable'][0]}
            result=self.s._replay(prepared,commands+[cmd])
            if result['outcome']:
                self.assertEqual(result['outcome'],'victory')
                break
            e=self.s.action(self.g.a,sid,sequence=seq,command=cmd)
            commands.append(cmd)
        else:self.fail('fixture did not reach terminal state')
        before=self.g.snap()
        with patch.object(self.g.l,'apply_in_txn',side_effect=RuntimeError('fault')):
            with self.assertRaises(RuntimeError):self.s.action(self.g.a,sid,sequence=seq,command=cmd)
        self.assertEqual(before,self.g.snap());self.assertEqual(e,self.s.resume(self.g.a,sid))
        terminal=self.s.action(self.g.a,sid,sequence=seq,command=cmd)
        self.assertEqual(terminal['battle']['outcome'],'victory')
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=4) as pool:
            receipts=list(pool.map(lambda _:HeroSessions(self.g.r,self.f.r).settle(self.g.a,sid),range(4)))
        self.assertTrue(all(r==receipts[0] for r in receipts));self.assertEqual(len(receipts[0]['heroXp']),2)
