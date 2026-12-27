"""Synthetic keys only; real local HTTP, SQLite and signed source verification."""
from contextlib import closing
import hashlib
import http.client
import json
import os
from pathlib import Path
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import threading
import unittest
import uuid
from unittest.mock import patch
from . import managed_release as m
from .realm_boundary import Realm, RealmService, realm_config
from .account_service import AccountService
from .providers import DisabledSMS
from .http_server import DDL_BASE, DDL_P1A, DDL_P1B
from .service import ServiceError
from ..db import recovery


def env_for(e,r):
    return {f'RH_MANAGED_{e.upper()}_{r.upper()}_{k}':hashlib.sha256(f'fixture:{e}:{r}:{k}'.encode()).hexdigest() for k in m.PURPOSES}


class ManagedTests(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup);self.root=Path(t.name).resolve()
        self.pin=m.keygen(self.root/'keys');self.key=self.root/'keys/signing.key';self.pub=self.root/'keys/signing.pub'
        self.base=self.root/'work';self.base.mkdir(mode=0o700)
        self.src=self.root/'source';self.src.mkdir()
        for n in m.INPUTS:
            p=self.src/n
            if n.endswith('.json'):p.write_text('{}')
            else:p.mkdir();(p/'fixture.txt').write_text(n)

    def signed(self,e='test',r='cn',mode='identity',name='manifest',root=None):
        root=root or self.src; f=self.root/name
        rid=m.sign(e,r,mode,self.key,f,root);p,rid2=m.verify(f,self.pub,self.pin,root);self.assertEqual(rid,rid2)
        return p,rid,f

    def setup_service(self,p,rid,env=None):
        s=m.credentials(p,rid,env or env_for(p['environment'],p['region']));_,path=m.workspace(self.base,p,rid,create=True);realm,cfg=m.config(p,rid,path,s)
        service=AccountService(realm,cfg,DisabledSMS());service.setup(DDL_BASE,DDL_P1A,DDL_P1B);return service,s

    def test_matrix_and_nonlocal_sign_refusal(self):
        rows=m.matrix();self.assertEqual(len(rows),8);self.assertEqual(sum(x['localExecution'] for x in rows),4);self.assertFalse(any(x['productionApproved'] for x in rows))
        for e in ('staging','production'):
            with self.assertRaisesRegex(ValueError,'NONLOCAL_DEPLOYMENT_BLOCKED'):m.sign(e,'cn','identity',self.key,self.root/e,self.src)
            self.assertFalse((self.root/e).exists())
        with self.assertRaisesRegex(ValueError,'STARTER_GLOBAL'):m.sign('test','global','starter',self.key,self.root/'global',self.src)

    def test_signature_pin_and_tamper(self):
        p,rid,f=self.signed();e=json.loads(f.read_bytes());e['payload']['region']='global';f.write_bytes(m.canonical(e))
        with self.assertRaisesRegex(ValueError,'INVALID_SIGNATURE'):m.verify(f,self.pub,self.pin,self.src)
        with self.assertRaisesRegex(ValueError,'UNTRUSTED_SIGNING_KEY'):m.verify(f,self.pub,'0'*64,self.src)

    def test_source_changed_added_removed(self):
        _,_,f=self.signed();q=self.src/'assets/fixture.txt';q.write_text('changed')
        with self.assertRaisesRegex(ValueError,'SOURCE_INVENTORY_MISMATCH'):m.verify(f,self.pub,self.pin,self.src)
        q.write_text('assets');extra=self.src/'server/extra';extra.write_text('extra')
        with self.assertRaisesRegex(ValueError,'SOURCE_INVENTORY_MISMATCH'):m.verify(f,self.pub,self.pin,self.src)
        extra.unlink();q.unlink()
        with self.assertRaisesRegex(ValueError,'SOURCE_INVENTORY_MISMATCH'):m.verify(f,self.pub,self.pin,self.src)

    def test_duplicate_json_and_no_overwrite(self):
        _,_,f=self.signed();original=f.read_bytes()
        with self.assertRaises(FileExistsError):m.sign('test','cn','identity',self.key,f,self.src)
        self.assertEqual(f.read_bytes(),original)
        f.write_bytes(b'{"payload":{},"payload":{},"signature":""}')
        with self.assertRaisesRegex(ValueError,'DUPLICATE_JSON_KEY'):m.verify(f,self.pub,self.pin,self.src)

    def test_path_and_bytecode_protection(self):
        p,rid,_=self.signed();bad=self.root/'bad';bad.mkdir(mode=0o755)
        if os.name=='posix':
            with self.assertRaises(ValueError):m.workspace(bad,p,rid,create=True)
        (self.src/'server/__pycache__').mkdir()
        with self.assertRaisesRegex(ValueError,'BYTECODE'):m.inventory(self.src)
        if os.name=='posix':
            (self.src/'server/__pycache__').rmdir();(self.src/'server/alias').symlink_to(self.key)
            with self.assertRaisesRegex(ValueError,'SYMLINK'):m.inventory(self.src)
            with self.assertRaises(ValueError):m.sign('test','cn','identity',self.key,self.src/'out',self.src)

    def test_secret_missing_duplicate_and_cross_scope(self):
        p,rid,_=self.signed();e=env_for('test','cn');self.assertEqual(len(set(m.credentials(p,rid,e))),4)
        with self.assertRaises(ValueError):m.credentials(p,rid,{})
        keys=list(e);bad={**e,keys[1]:e[keys[0]]}
        with self.assertRaises(ValueError):m.credentials(p,rid,bad)
        with self.assertRaisesRegex(ValueError,'CROSS_SCOPE'):m.credentials(p,rid,{**e,'RH_MANAGED_DEVELOPMENT_GLOBAL_AUTH_SECRET':e[keys[0]]})

    def test_dev_test_and_region_token_and_database_isolation(self):
        p,rid,_=self.signed();d,dr,_=self.signed('development',name='dev');g,gr,_=self.signed('test','global',name='global')
        test,ts=self.setup_service(p,rid);dev,ds=self.setup_service(d,dr);glob,gs=self.setup_service(g,gr)
        token=test.dev_login('dev','same')['accessToken'];aid=test.verify_access(token);test.bootstrap(aid)
        for s in (dev,glob):
            s.dev_login('dev','same')
            with self.assertRaises(ServiceError):s.verify_access(token)
        _,badcfg=m.config(d,dr,Path(test.cfg.db_path),ds)
        with self.assertRaisesRegex(ValueError,'Managed database scope'):AccountService(dev.realm,badcfg,DisabledSMS())
        legacy=realm_config(test.realm,test.cfg.db_path,auth_secret=ts[0],phone_secret=ts[1],encryption_secret=ts[2],test_auth=True)
        with self.assertRaisesRegex(ValueError,'Managed database scope'):RealmService(test.realm,legacy,DisabledSMS())
        with self.assertRaisesRegex(ValueError,'Managed database scope'):recovery.inspect(Path(test.cfg.db_path),test.realm,legacy)

    def test_marker_removed_or_changed_on_open_connection(self):
        p,rid,_=self.signed();s,_=self.setup_service(p,rid)
        with closing(sqlite3.connect(s.cfg.db_path)) as db,db:db.execute("UPDATE rh_managed_scope SET scope='wrong'")
        with self.assertRaises(ValueError):s.connect()
        with closing(sqlite3.connect(s.cfg.db_path)) as db,db:db.execute('DROP TABLE rh_managed_scope')
        with self.assertRaises(ValueError):s.connect()

    def test_db_symlink_and_hardlink_rejected(self):
        if os.name!='posix':self.skipTest('POSIX file links')
        p,rid,_=self.signed();s,_=self.setup_service(p,rid);path=Path(s.cfg.db_path)
        os.link(path,self.root/'alias')
        with self.assertRaises(ValueError):m.workspace(self.base,p,rid)
        (self.root/'alias').unlink();path.rename(self.root/'original');path.symlink_to(self.root/'original')
        with self.assertRaises(ValueError):m.workspace(self.base,p,rid)

    def test_backup_restore_and_cross_release_refusal(self):
        p,rid,_=self.signed();s,keys=self.setup_service(p,rid);token=s.dev_login('dev','backup')['accessToken'];aid=s.verify_access(token);s.bootstrap(aid)
        e=env_for('test','cn');m.backup_or_restore(p,rid,self.base,'backup','first',env=e);m.backup_or_restore(p,rid,self.base,'rehearse','one','first',e)
        folder,_=m.workspace(self.base,p,rid);restored=folder/'restore-one/candidate.sqlite3';_,cfg=m.config(p,rid,restored,keys);r=AccountService(s.realm,cfg,DisabledSMS())
        with self.assertRaises(ServiceError):r.verify_access(token)
        self.assertEqual(r.player_state(aid)['progress']['activeNodeId'],'0-1');self.assertEqual(s.verify_access(token),aid)
        (self.src/'assets/fixture.txt').write_text('new release');p2,r2,_=self.signed(name='second');s2,k2=self.setup_service(p2,r2)
        with self.assertRaises(ValueError):recovery.verified_manifest(folder/'backup-first',s2.realm,s2.cfg,k2[3])
        self.assertEqual(s.verify_access(token),aid)
        # Rollback to exact old source and signed descriptor; data stays in its original workspace.
        (self.src/'assets/fixture.txt').write_text('assets');self.assertEqual(m.verify(self.root/'manifest',self.pub,self.pin,self.src)[1],rid)
        self.assertEqual(self.setup_service(p,rid)[0].verify_access(token),aid)

    def test_asset_cache_namespace_and_no_publish(self):
        p,rid,_=self.signed();d,dr,_=self.signed('development',name='dev');a=m.asset_manifest(p,rid);b=m.asset_manifest(d,dr)
        self.assertEqual(a['assetVersion'],b['assetVersion']);self.assertNotEqual(a['cacheNamespace'],b['cacheNamespace']);self.assertFalse(a['cdnPublished'])
        (self.src/'assets/fixture.txt').write_text('new');n,nr,_=self.signed(name='new');self.assertNotEqual(a['assetVersion'],m.asset_manifest(n,nr)['assetVersion'])

    def test_http_health_metrics_redaction_and_failure_alert(self):
        p,rid,_=self.signed();s,_=self.setup_service(p,rid);server=m.monitored_server(s,0);thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        self.addCleanup(lambda:(server.shutdown(),server.server_close(),thread.join(5)))
        def call(path,method='GET',body=None):
            with closing(http.client.HTTPConnection('127.0.0.1',server.server_address[1],timeout=5)) as c:
                c.request(method,path,body,{'X-RH-Realm':s.realm.id,'X-RH-Deployment':m.scope_name(p,rid),'Authorization':'Bearer secret-token','Content-Type':'application/json'});r=c.getresponse();return r.status,json.loads(r.read())
        self.assertEqual(call('/__ops/health')[0],200);self.assertEqual(call('/secret-phone-1234567')[0],404)
        with patch.object(s,'read_db',side_effect=RuntimeError('secret-error')):self.assertEqual(call('/__ops/health')[0],503)
        report=call('/__ops/metrics')[1];self.assertTrue(report['alertInternalErrors']);self.assertIn('4xx',report['requestsByStatusClass']);self.assertNotIn('secret',json.dumps(report));self.assertEqual(server.server_address[0],'127.0.0.1')

    def test_actual_cli_starter_start_restart(self):
        p,rid,f=self.signed(mode='starter',root=m.ROOT);e={**os.environ,**env_for('test','cn')};e['PYTHONDONTWRITEBYTECODE']='1'
        # Explicit fixture secrets, no credential persisted in the test logs.
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        cmd=[sys.executable,'-B','-m','server.src.online.managed_release','serve','--file',str(f),'--pub',str(self.pub),'--pin',self.pin,'--workspace',str(self.base),'--port',str(port)]
        def call(path,method='GET',body=None,token=None):
            headers={'X-RH-Realm':'cn.local-test','X-RH-Deployment':m.scope_name(p,rid),'Content-Type':'application/json'}
            if token:headers['Authorization']='Bearer '+token
            with closing(http.client.HTTPConnection('127.0.0.1',port,timeout=15)) as c:
                c.request(method,path,None if body is None else json.dumps(body),headers);r=c.getresponse();return r.status,json.loads(r.read())
        def start():
            proc=subprocess.Popen(cmd,cwd=m.ROOT,env=e,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
            try:
                for _ in range(100):
                    if proc.poll() is not None:raise AssertionError(proc.communicate()[0].decode())
                    try:
                        if call('/__ops/health')[0]==200:return proc
                    except OSError:pass
                    time.sleep(.1)
                raise AssertionError('startup timeout')
            except BaseException:proc.kill();proc.communicate();raise
        def stop(proc):proc.terminate();proc.communicate(timeout=10)
        proc=start()
        try:
            status,r=call('/v1/dev/test-login','POST',{'provider':'dev','subject':'managed-fixture'});self.assertEqual(status,200);token=r['data']['accessToken']
            self.assertEqual(call('/v1/player/bootstrap','POST',{},token)[0],200)
            self.assertEqual(call('/v1/preview/starter-tasks-v1/snapshot',token=token)[0],200)
            gacha_status,gacha_catalog=call('/v1/preview/gacha-v1/catalog',token=token)
            self.assertEqual(gacha_status,200);self.assertFalse(gacha_catalog['data']['pool']['productionEnabled'])
            gacha_state=call('/v1/preview/gacha-v1/snapshot',token=token)[1]['data']
            self.assertEqual(gacha_state['currency']['quantity'],0)
            self.assertEqual(call('/v1/realm')[1]['data']['deploymentScope'],m.scope_name(p,rid))
            with closing(http.client.HTTPConnection('127.0.0.1',port,timeout=5)) as c:
                c.request('GET','/v1/player/state',headers={'X-RH-Realm':'cn.local-test','Authorization':'Bearer '+token});self.assertEqual(c.getresponse().status,403)
            with closing(http.client.HTTPConnection('127.0.0.1',port,timeout=5)) as c:
                c.request('GET','/v1/player/state',headers={'X-RH-Realm':'cn.local-test','X-RH-Deployment':'development.cn.'+'0'*64,'Authorization':'Bearer '+token});self.assertEqual(c.getresponse().status,403)
            with closing(http.client.HTTPConnection('127.0.0.1',port,timeout=5)) as c:
                c.request('OPTIONS','/v1/player/state',headers={'Origin':'http://localhost:7456','Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'X-RH-Deployment,X-RH-Realm,Authorization'});r=c.getresponse();self.assertEqual(r.status,204);self.assertIn('X-RH-Deployment',r.getheader('Access-Control-Allow-Headers'))
            from ..battle.story_settlement_v1 import PREFIX
            req=lambda:str(uuid.uuid4())
            st=call(PREFIX+'/progress',token=token)[1]['data'];entry=call(PREFIX+'/entry','POST',{'requestId':req(),'scenarioId':'story.0-1','expectedRevision':st['stateRevision']},token)[1]['data']
            commands=json.loads((m.ROOT/'tests/fixtures/dev132-campaign-commands.json').read_text())['story01']['commands']
            for i,command in enumerate(commands):
                status,out=call(PREFIX+'/action','POST',{'requestId':req(),'sessionId':entry['sessionId'],'expectedStep':i,'command':command},token);self.assertEqual(status,200,out)
            self.assertEqual(out['data']['battle']['outcome'],'victory')
            body={'requestId':req(),'sessionId':entry['sessionId'],'expectedStep':len(commands)}
            status,receipt=call(PREFIX+'/settle','POST',body,token);self.assertEqual(status,200,receipt);self.assertEqual(receipt['data']['fortressProgress']['resources']['gold'],300)
        finally:stop(proc)
        proc=start()
        try:
            self.assertEqual(call('/v1/preview/starter-tasks-v1/snapshot',token=token)[0],200)
            self.assertEqual(call(PREFIX+'/settle','POST',body,token)[1]['data'],receipt['data'])
        finally:stop(proc)
        # Real joint DB snapshot/recovery retains settlement and binding; never auto-activate.
        e2=env_for('test','cn');m.backup_or_restore(p,rid,self.base,'backup','joint',env=e2);m.backup_or_restore(p,rid,self.base,'rehearse','joint','joint',e2)
        folder,_=m.workspace(self.base,p,rid);path=folder/'restore-joint/candidate.sqlite3';keys=m.credentials(p,rid,e2);realm,cfg=m.config(p,rid,path,keys);restored=AccountService(realm,cfg,DisabledSMS())
        with self.assertRaises(ServiceError):restored.verify_access(token)
        with restored.read_db() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM rh_story_candidate_receipt').fetchone()[0],1)


if __name__=='__main__':unittest.main()
