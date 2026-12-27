import json, subprocess, tempfile, unittest
from pathlib import Path
from .test_hero_session_v1 import SessionTests

class AdapterTests(unittest.TestCase):
    def test_client_projection(self):
        f=SessionTests();self.addCleanup(f.doCleanups);f.setUp()
        entry=f.entry();sid=entry['sessionId'];content=f.s.content(f.g.a,sid)
        after=f.s.action(f.g.a,sid,sequence=0,command={'type':'endHero','unitId':'blue-1'})
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/'fixture.json';p.write_text(json.dumps(dict(entry=entry,content=content,after=after)))
            subprocess.run(['node','tests/run-hero-battle-session.js',str(p)],check=True)
            out=Path(tmp)/"terminal.json"
            subprocess.run(["node","tests/run-hero-pve-local.js",str(p),str(out)],check=True)
            record=json.loads(out.read_text())
            with f.s.service.txn() as db:
                row=f.s._row(db,f.s._player(db,f.g.a),sid)
                replay=f.s._replay(json.loads(row["prepared"]),record["commands"])
            self.assertEqual(replay["state"],record["state"])
            self.assertEqual(replay["outcome"],record["clientResult"])
            self.assertEqual(replay["outcome"],"victory")
            self.assertEqual(f.s.resume(f.g.a,sid)["sequence"],1)

    def test_pve_audit(self):
        f=SessionTests();self.addCleanup(f.doCleanups);f.setUp()
        entry=f.s.entry(f.g.a,request_id='pve',expected_revision=f.g.snap()['stateRevision'],mode='pve');sid=entry['sessionId'];content=f.s.content(f.g.a,sid)
        cmd={'type':'endHero','unitId':'blue-1'}
        f.g.denied('BATTLE_MODE_CONFLICT',lambda:f.s.action(f.g.a,sid,sequence=0,command=cmd))
        f.g.denied('BATTLE_NOT_FINISHED',lambda:f.s.settle(f.g.a,sid))
        with f.s.service.txn() as db:
            row=f.s._row(db,f.s._player(db,f.g.a),sid);after={'battle':f.s._replay(json.loads(row['prepared']),[cmd])}
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/'fixture.json';p.write_text(json.dumps(dict(entry=entry,content=content,after=after)))
            out=Path(tmp)/'terminal.json';subprocess.run(['node','tests/run-hero-pve-local.js',str(p),str(out)],check=True)
            record=json.loads(out.read_text())
            subprocess.run(["node","tests/run-hero-pve-transport.js",str(p),str(out)],check=True)
        args=dict(build_sha=entry['buildSha256'],pack_sha=content['packSha256'],engine_sha=content['engineSha256'],commands=record['commands'],outcome=record['clientResult'],client_state=record['state'])
        before=f.g.snap()
        f.g.denied('BATTLE_AUDIT_MISMATCH',lambda:f.s.audit(f.g.a,sid,**dict(args,client_state={})))
        f.g.denied('BATTLE_AUDIT_MISMATCH',lambda:f.s.audit(f.g.a,sid,**dict(args,commands=[cmd])))
        f.g.denied('BATTLE_AUDIT_MISMATCH',lambda:f.s.audit(f.g.a,sid,**dict(args,outcome='defeat')))
        f.g.denied('BATTLE_BUILD_INVALID',lambda:f.s.audit(f.g.a,sid,**dict(args,build_sha='fake')))
        f.g.denied('BATTLE_ILLEGAL_ACTION',lambda:f.s.audit(f.g.a,sid,**dict(args,commands=[{'type':'endHero','unitId':'foreign'}])))
        f.g.denied('NOT_FOUND',lambda:f.s.audit(f.g.account('other'),sid,**args))
        self.assertEqual(before,f.g.snap())
        receipt=f.s.audit(f.g.a,sid,**args);self.assertEqual(receipt['outcome'],'victory');self.assertEqual(len(receipt['heroXp']),2)
        after=f.g.snap();self.assertFalse(after['battleLocked']);self.assertNotEqual(before['stateRevision'],after['stateRevision'])
        self.assertEqual(receipt,f.s.audit(f.g.a,sid,**args));self.assertEqual(after,f.g.snap())
        f.g.denied('REQUEST_CONFLICT',lambda:f.s.audit(f.g.a,sid,**dict(args,commands=[cmd])))

    def test_multi_active_skill_audit(self):
        f=SessionTests();self.addCleanup(f.doCleanups);f.setUp()
        f.g.grant({'kind':'heroGrant','templateId':'kai'},{'kind':'heroGrant','templateId':'veil'})
        ids=[h['instanceId'] for h in f.g.snap()['ownedHeroes']]
        for n in (3,4):
            with self.subTest(n=n):
                f.g.do(f.g.body('team',mode='story',slots=ids[:n]))
                entry=f.s.entry(f.g.a,request_id='active'+str(n),expected_revision=f.g.snap()['stateRevision'],mode='pve')
                sid=entry['sessionId'];content=f.s.content(f.g.a,sid)
                with tempfile.TemporaryDirectory() as tmp:
                    p=Path(tmp)/'fixture.json';p.write_text(json.dumps(dict(entry=entry,content=content)))
                    out=Path(tmp)/'terminal.json';subprocess.run(['node','tests/run-hero-pve-multi.js',str(p),str(out)],check=True)
                    record=json.loads(out.read_text())
                args=dict(build_sha=entry['buildSha256'],pack_sha=content['packSha256'],engine_sha=content['engineSha256'],commands=record['commands'],outcome=record['clientResult'],client_state=record['state'])
                receipt=f.s.audit(f.g.a,sid,**args)
                self.assertEqual(receipt['outcome'],'victory');self.assertEqual(len(receipt['heroXp']),n)
                after=f.g.snap();self.assertEqual(receipt,f.s.audit(f.g.a,sid,**args));self.assertEqual(after,f.g.snap())

    def test_stage_progress(self):
        f=SessionTests();self.addCleanup(f.doCleanups);f.setUp()
        def enter(stage):return f.s.entry(f.g.a,request_id=stage,expected_revision=f.g.snap()['stateRevision'],mode='pve',stage_id=stage)
        f.g.denied('PVE_STAGE_LOCKED',lambda:enter('pve.bandit-chief'))
        f.g.denied('PVE_STAGE_LOCKED',lambda:enter('pve.essence'))
        for stage in ('pve.training','pve.bandit-chief','pve.essence'):
            entry=enter(stage);sid=entry['sessionId'];content=f.s.content(f.g.a,sid)
            with tempfile.TemporaryDirectory() as tmp:
                p=Path(tmp)/'fixture.json';p.write_text(json.dumps(dict(entry=entry,content=content)))
                out=Path(tmp)/'terminal.json';subprocess.run(['node','tests/run-hero-pve-multi.js',str(p),str(out)],check=True)
                record=json.loads(out.read_text())
            args=dict(build_sha=entry['buildSha256'],pack_sha=content['packSha256'],engine_sha=content['engineSha256'],commands=record['commands'],outcome=record['clientResult'],client_state=record['state'])
            if stage=='pve.bandit-chief':
                self.assertEqual(record['state']['storyState']['counts'].get('boss.reinforce'),1)
                reserve=next(u for u in record['state']['battle']['units'] if u['unitId']=='bandit.reinforcement.1')
                self.assertNotEqual(reserve.get('storyPresence'),'dormant')
            def quantity():
                return next((x['quantity'] for x in f.g.l.snapshot(f.g.a)['items'] if x['itemId']=='rh.consumable.ember_soul_essence_large'),0)
            before=quantity()
            receipt=f.s.audit(f.g.a,sid,**args);self.assertEqual(receipt['stageId'],stage)
            self.assertEqual(quantity()-before,2 if stage=='pve.essence' else 1)
            self.assertEqual(receipt['rewardPolicy'],'hero-essence-test-v1' if stage=='pve.essence' else 'hero-battle-test-v1')
            self.assertEqual(receipt,f.s.audit(f.g.a,sid,**args))
            self.assertEqual(quantity()-before,2 if stage=='pve.essence' else 1)
            self.assertEqual(next(x for x in f.s.progress(f.g.a)['stages'] if x['id']==stage)['wins'],1)
