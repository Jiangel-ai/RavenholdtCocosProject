import http.client,json,tempfile,threading,unittest,shutil
from pathlib import Path
from ..assets.test_gacha_r2 import joint,g,uid
from .hero_session_http_v1 import PREFIX
from .hero_session_v1 import TTL_MS
from . import test_hero_session_v1 as fixtures

class LockTests(fixtures.SessionTests):
    def test_expiry_and_growth_lock(self):
        a=self.entry();self.assertTrue(self.g.snap()['battleLocked'])
        self.g.denied('BATTLE_BUILD_LOCKED',lambda:self.g.do(self.g.body('team',mode='story',slots=self.f.ids)))
        self.g.now+=TTL_MS
        self.assertFalse(self.g.snap()['battleLocked'])
        self.assertEqual('expired',self.s.resume(self.g.a,a['sessionId'])['status'])
        self.g.do(self.g.body('team',mode='story',slots=self.f.ids))
        self.assertNotEqual(a['sessionId'],self.entry('new')['sessionId'])

class HTTPTests(unittest.TestCase):
    def test_joint_listener(self):
        f=joint.JointTests();f.setUpClass();f.root=Path(tempfile.mkdtemp());self.addCleanup(shutil.rmtree,f.root)
        d=joint.studio.template(f.ctx);f.file=joint.studio.write_release(joint.studio.compile_draft(d,f.ctx),f.root/'releases');f.mp,f.ms=f.write_manifest(joint.manifest('cn',f.file.stem,fund_first_upgrade=True));s=f.service()
        repo=joint.JointStoryFortressPreview(s,reward_file=f.file,expected_sha=f.file.stem,manifest_file=f.mp,manifest_sha=f.ms,gacha_r2=True)
        token,a=joint.st.StoryTests.login(f,s,'hero-alice');other,_=joint.st.StoryTests.login(f,s,'hero-bob')
        server=joint.create_server(s,battle_preview=repo,browser_origin='http://localhost:7456',hero_battle_preview=True);t=threading.Thread(target=server.serve_forever,daemon=True);t.start();self.addCleanup(lambda:(server.shutdown(),server.server_close(),t.join(5)))
        def call(path,body,status=200,auth=token):
            c=http.client.HTTPConnection('127.0.0.1',server.server_address[1],timeout=30)
            try:
                c.request('POST',path,json.dumps(body),{'Content-Type':'application/json','X-RH-Realm':s.realm.id,'Authorization':'Bearer '+auth,'Origin':'http://localhost:7456'});r=c.getresponse();d=json.loads(r.read());self.assertEqual(r.status,status,d);return d['data']
            finally:c.close()
        snap=lambda:repo.gacha.snapshot(a)
        repo.ledger.apply(a,operation='fixture.hero',request_id=uid(),source='fixture.hero',source_ref=uid(),reason='test.only',content_version=repo.ledger.catalog.version,expected_revision=snap()['stateRevision'],lines=[{'kind':'heroGrant','templateId':x} for x in ('lorn','elia')])
        team=lambda:{'requestId':uid(),'expectedRevision':snap()['stateRevision'],'policySha256':g.POLICY_SHA,'command':{'type':'team','mode':'story','slots':[h['instanceId'] for h in snap()['ownedHeroes']]}}
        call('/v1/preview/gacha-r2/intent',team());body={'requestId':uid(),'expectedRevision':snap()['stateRevision']}
        e=call(PREFIX+'/entry',body);sid=e['sessionId'];self.assertEqual(e,call(PREFIX+'/entry',body))
        content=call(PREFIX+'/content',{'sessionId':sid});self.assertEqual(content['buildSha256'],e['buildSha256']);self.assertTrue(any(x['id']=='hero.build.preview.v1' for x in content['pack']['scenarios']));call(PREFIX+'/content',{'sessionId':sid},404,other);call(PREFIX+'/settle',{'sessionId':sid},409);call(PREFIX+'/settle',{'sessionId':sid},404,other);call(PREFIX+'/settle',{'sessionId':sid,'outcome':'victory'},400);call(PREFIX+'/resume',{'sessionId':sid},404,other);call(PREFIX+'/resume',{'sessionId':sid,'playerId':'x'},400)
        call('/v1/preview/gacha-r2/intent',team(),409)
        story={'requestId':uid(),'scenarioId':'story.0-1','expectedRevision':snap()['stateRevision']};call(joint.PREFIX+'/entry',story,409)
        cmd={'sessionId':sid,'sequence':0,'command':{'type':'endHero','unitId':'blue-1'}};b=call(PREFIX+'/action',cmd);self.assertEqual(b,call(PREFIX+'/action',cmd));self.assertEqual(b,call(PREFIX+'/resume',{'sessionId':sid}))
        self.assertEqual('forfeited',call(PREFIX+'/forfeit',{'sessionId':sid})['status']);call('/v1/preview/gacha-r2/intent',team())
        # Actual archived V11 combat; no terminal result injection.
        before=snap(); e=call(PREFIX+'/entry',{'requestId':uid(),'expectedRevision':before['stateRevision']}); sid=e['sessionId']
        for seq in range(40):
            if e['battle']['outcome']:break
            cmd={'sessionId':sid,'sequence':seq,'command':{'type':'endHero','unitId':e['battle']['controllable'][0]}}
            e=call(PREFIX+'/action',cmd)
        self.assertEqual(e['battle']['outcome'],'victory'); self.assertEqual(e['status'],'finished')
        after=snap(); self.assertFalse(after['battleLocked']); self.assertNotEqual(before['stateRevision'],after['stateRevision'])
        receipt=call(PREFIX+'/settle',{'sessionId':sid}); self.assertEqual(len(receipt['heroXp']),2);self.assertIsNotNone(receipt['asset'])
        self.assertEqual(e,call(PREFIX+'/action',cmd)); self.assertEqual(receipt,call(PREFIX+'/settle',{'sessionId':sid}));self.assertEqual(after,snap())
        iid=after['ownedHeroes'][0]['instanceId'];repo.growth.apply(a,request_id=uid(),expected_revision=after['stateRevision'],command={'type':'useEssence','heroId':iid,'count':1})
        e2=call(PREFIX+'/entry',{'requestId':uid(),'expectedRevision':snap()['stateRevision']});self.assertNotEqual(e['buildSha256'],e2['buildSha256'])
        call(PREFIX+'/forfeit',{'sessionId':e2['sessionId']});self.assertEqual(receipt,call(PREFIX+'/settle',{'sessionId':sid}))
        # Local-mode entry and terminal upload through the actual HTTP listener.
        body={'requestId':uid(),'expectedRevision':snap()['stateRevision']}
        local=call(PREFIX+'/pve-entry',body);lsid=local['sessionId'];self.assertEqual(local['mode'],'pve')
        call(PREFIX+'/entry',body,409)
        lc=call(PREFIX+'/content',{'sessionId':lsid})
        call(PREFIX+'/action',{'sessionId':lsid,'sequence':0,'command':{'type':'endHero','unitId':'blue-1'}},409)
        import subprocess
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/'fixture.json';out=Path(tmp)/'record.json'
            # Derive the first checkpoint from the trusted runtime, without committing it.
            from .hero_session_v1 import HeroSessions
            hs=HeroSessions(repo.gacha,repo.runtime)
            with s.txn() as db:
                row=hs._row(db,hs._player(db,a),lsid);first=hs._replay(json.loads(row['prepared']),[{'type':'endHero','unitId':'blue-1'}])
            p.write_text(json.dumps(dict(entry=local,content=lc,after={'battle':first})))
            subprocess.run(['node','tests/run-hero-pve-local.js',str(p),str(out)],check=True)
            record=json.loads(out.read_text())
        upload={k:record[k] for k in ('sessionId','buildSha256','commands','clientResult')};upload.update(clientState=record['state'],packSha256=lc['packSha256'],engineSha256=lc['engineSha256'])
        call(PREFIX+'/audit',upload,404,other);call(PREFIX+'/audit',dict(upload,clientResult='defeat'),409)
        before=snap();r=call(PREFIX+'/audit',upload);self.assertEqual(r['outcome'],'victory');after=snap();self.assertNotEqual(before['stateRevision'],after['stateRevision']);self.assertEqual(r,call(PREFIX+'/audit',upload));self.assertEqual(after,snap())
        story['expectedRevision']=snap()['stateRevision'];call(joint.PREFIX+'/entry',story)
        call(PREFIX+'/entry',{'requestId':uid(),'expectedRevision':snap()['stateRevision']},409)
