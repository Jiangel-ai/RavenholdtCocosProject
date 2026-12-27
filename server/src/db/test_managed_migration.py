"""Signed synthetic fixture; real archived 0-1 battle and actual joint database."""
import json
import sqlite3
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch
from . import managed_migration as mm,recovery as r
from ..online import managed_release as m
from ..online.test_managed_release import env_for
from ..online.account_service import AccountService
from ..online.providers import DisabledSMS
from ..online.http_server import DDL_BASE,DDL_P1A,DDL_P1B
from ..online.service import ServiceError
from ..battle.story_settlement_v1 import RELEASE
from ..fortress.story_fortress_v1 import JointStoryFortressPreview
from ..fortress.starter_tasks import StarterTasks

def req():return str(uuid.uuid4())

class MigrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp=tempfile.TemporaryDirectory();cls.addClassCleanup(tmp.cleanup);cls.root=Path(tmp.name).resolve();cls.pin=m.keygen(cls.root/'keys');cls.pub=cls.root/'keys/signing.pub';cls.manifest=cls.root/'manifest.json';cls.rid=m.sign('test','cn','starter',cls.root/'keys/signing.key',cls.manifest);cls.p,_=m.verify(cls.manifest,cls.pub,cls.pin);cls.keys=m.credentials(cls.p,cls.rid,env_for('test','cn'));base=cls.root/'work';base.mkdir(mode=0o700);cls.folder,path=m.workspace(base,cls.p,cls.rid,create=True);cls.realm,cls.cfg=m.config(cls.p,cls.rid,path,cls.keys);cls.cfg.content_release=RELEASE
        cls.service=AccountService(cls.realm,cls.cfg,DisabledSMS());cls.service.setup(DDL_BASE,DDL_P1A,DDL_P1B)
        cls.repo=JointStoryFortressPreview(cls.service,reward_file=m.ROOT/m.CANDIDATES['reward'][0],expected_sha=m.REWARD,manifest_file=m.ROOT/m.CANDIDATES['joint'][0],manifest_sha=m.JOINT,starter_review_file=m.ROOT/m.CANDIDATES['review'][0],starter_review_sha=m.REVIEW)
        cls.token=cls.service.dev_login('dev','migration-fixture')['accessToken'];cls.aid=cls.service.verify_access(cls.token);cls.service.bootstrap(cls.aid)
        l=cls.repo.ledger;l.apply(cls.aid,operation='fixture.seed',request_id=req(),source='fixture.seed',source_ref=req(),reason='test.only',content_version=l.catalog.version,expected_revision='1',lines=[{'kind':'heroGrant','templateId':'lorn'},{'kind':'equipmentGrant','templateId':'rh.equipment.sword_1h','quality':'legendary'}])
        e=cls.repo.entry(cls.aid,{'requestId':req(),'scenarioId':'story.0-1','expectedRevision':'2'});cmds=json.loads((m.ROOT/'tests/fixtures/dev132-campaign-commands.json').read_text())['story01']['commands']
        for i,cmd in enumerate(cmds):v=cls.repo.action(cls.aid,{'requestId':req(),'sessionId':e['sessionId'],'expectedStep':i,'command':cmd})
        assert v['battle']['outcome']=='victory';cls.receipt=cls.repo.settle(cls.aid,{'requestId':req(),'sessionId':e['sessionId'],'expectedStep':len(cmds)})
        cls.task=StarterTasks(cls.repo).claim(cls.aid,{'requestId':req(),'expectedRevision':cls.receipt['stateRevision'],'taskId':'newbie.first_clear','reviewSha256':m.REVIEW})
        cls.backup=cls.folder/'backup-first';cls.original=r.backup(path,cls.backup,cls.realm,cls.cfg,cls.keys[3]);cls.kw=(cls.realm,cls.cfg,cls.keys[3])
    def test_actual_schema_and_gap(self):
        report=mm.plan(self.backup,*self.kw);rows={x['table']:x for x in report['tables']};self.assertIn('rh_starter_task_claim',rows);self.assertIn('rh_reward_batch_receipt',rows);self.assertIn('rh_managed_scope',rows);self.assertGreater(report['counts']['missingProposals'],0);self.assertTrue(any('deferred_fk_requires_redesign' in x['flags'] for x in rows.values()));self.assertFalse(report['mysqlExecuted']);self.assertNotIn(self.token,json.dumps(report));self.assertNotIn("migration-fixture",json.dumps(report))
    def test_logical_transfer_actual_joint(self):
        out=self.root/'shadow';report=mm.logical_transfer(self.backup,out,*self.kw);self.assertTrue(report['businessTablesUnchanged']);self.assertFalse(report['activationAllowed']);self.assertEqual(report['tablesVerified'],len(self.original['inventory']['tables']));self.assertEqual(r.sha(self.backup/'snapshot.sqlite3'),self.original['sha256']);_,cfg=m.config(self.p,self.rid,out/'shadow.sqlite3',self.keys);s=AccountService(self.realm,cfg,DisabledSMS())
        with self.assertRaises(ServiceError):s.verify_access(self.token)
        self.assertEqual(self.service.verify_access(self.token),self.aid)
        with s.read_db() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM rh_story_candidate_receipt').fetchone()[0],1);self.assertEqual(db.execute('SELECT COUNT(*) FROM rh_starter_task_claim').fetchone()[0],1);self.assertEqual(db.execute("SELECT amount FROM fortress_resource WHERE resource_id='gold'").fetchone()[0],300)
        self.assertEqual(r.inspect(out/'shadow.sqlite3',self.realm,cfg)['schemaSha256'],self.original['inventory']['schemaSha256'])
        print('MIGRATION_ACTUAL',json.dumps(report,sort_keys=True))
    def test_wrong_key_and_cross_release(self):
        with self.assertRaises(ValueError):mm.plan(self.backup,self.realm,self.cfg,'z'*64)
        keys=m.credentials(self.p,'f'*64,env_for('test','cn'));realm,cfg=m.config(self.p,'f'*64,Path(self.cfg.db_path),keys)
        with self.assertRaises(ValueError):mm.plan(self.backup,realm,cfg,keys[3])
    def test_corrupt_snapshot(self):
        import shutil
        folder=self.root/'corrupt';shutil.copytree(self.backup,folder);p=folder/'snapshot.sqlite3'
        with p.open('ab') as f:f.write(b'bad')
        with self.assertRaises(ValueError):mm.plan(folder,*self.kw)
    def test_no_overwrite_and_no_project_output(self):
        out=self.root/'exists';out.mkdir();(out/'keep').write_text('keep')
        with self.assertRaises(FileExistsError):mm.logical_transfer(self.backup,out,*self.kw)
        self.assertEqual((out/'keep').read_text(),'keep')
        with self.assertRaises(ValueError):mm.logical_transfer(self.backup,m.ROOT/'never-create',*self.kw)
    def test_failed_transfer_not_finalized(self):
        out=self.root/'failed'
        with patch.object(r,'invalidate_auth',side_effect=RuntimeError('fixture fault')),self.assertRaises(RuntimeError):mm.logical_transfer(self.backup,out,*self.kw)
        self.assertFalse((out/'shadow.sqlite3').exists());self.assertFalse((out/'report.json').exists());self.assertEqual(r.sha(self.backup/'snapshot.sqlite3'),self.original['sha256'])
    def test_no_symlink_or_sidecar(self):
        import shutil
        folder=self.root/'sidecar';shutil.copytree(self.backup,folder);(folder/'snapshot.sqlite3-wal').write_bytes(b'bad')
        with self.assertRaises(ValueError):mm.plan(folder,*self.kw)
        (folder/'snapshot.sqlite3-wal').unlink();(folder/'snapshot.sqlite3').unlink();(folder/'snapshot.sqlite3').symlink_to(self.backup/'snapshot.sqlite3')
        with self.assertRaises(ValueError):mm.plan(folder,*self.kw)

if __name__=='__main__':unittest.main()
