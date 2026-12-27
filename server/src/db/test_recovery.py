"""Synthetic offline migration / snapshot / recovery rehearsal only."""
from pathlib import Path
import json
import sqlite3
import tempfile
import unittest
from contextlib import closing
from unittest.mock import patch

from server.src.online.account_service import AccountService
from server.src.online.test_account_service import CaptureEmail
from server.src.online.test_realm_boundary import signals
from server.src.online.realm_boundary import Realm, RealmService, realm_config
from server.src.online.http_server import DDL_BASE, DDL_P1A, DDL_P1B
from server.src.online.providers import CaptureSMS
from server.src.online.service import ServiceError
from server.src.assets.ledger import AssetLedger, Catalog
from server.src.assets.test_ledger import key, stack, hero, equip
from . import recovery as r


class RecoveryTest(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory(); self.addCleanup(t.cleanup); self.root=Path(t.name).resolve()
        self.realm=Realm('cn'); self.secret='d'*48
        self.s=self.build(self.realm,self.root/'source.db')
    def cfg(self,realm,path,auth='a'*48):
        return realm_config(realm,path,auth_secret=auth,phone_secret='b'*48,encryption_secret='c'*48,test_auth=True)
    def build(self,realm,path,cls=AccountService):
        cfg=self.cfg(realm,path)
        s=cls(realm,cfg,CaptureSMS()); s.setup(DDL_BASE,DDL_P1A,DDL_P1B)
        return s
    def backup(self,s=None,folder='backup'):
        s=s or self.s
        return r.backup(Path(s.cfg.db_path),self.root/folder,s.realm,s.cfg,self.secret)
    def restore(self,folder='backup',out='recovered',s=None):
        s=s or self.s
        return r.rehearse(self.root/folder,self.root/out,s.realm,s.cfg,self.secret)
    def test_full_asset_and_identity_restore(self):
        self.s.email=CaptureEmail()
        req=self.s.request_challenge('email','register','player@example.test','local')
        t=self.s.verify_challenge('email','register','player@example.test',req['challengeId'],self.s.email.sent[-1][1],signals('a'),'local')
        aid=self.s.verify_access(t['accessToken']); self.s.bootstrap(aid)
        l=AssetLedger(self.s,Catalog('test-v1',{'test.material':'item'},{'lorn'},{'rh.equipment.sword_1h':{'legendary'}})); l.install()
        args=dict(operation='test.reward',request_id=key(),source='test.story',source_ref=key(),reason='test.reward',content_version='test-v1',expected_revision='1',lines=[stack(17),hero(),equip()])
        receipt=l.apply(aid,**args); old=l.snapshot(aid)
        m=self.backup(); report=self.restore()
        self.assertTrue(report['migrationApplied']); self.assertFalse(report['activationAllowed'])
        self.assertEqual(report['invalidatedAuth']['auth_session'],1)
        candidate=AccountService(self.realm,self.cfg(self.realm,self.root/'recovered'/'candidate.sqlite3'),CaptureSMS(),CaptureEmail())
        candidate.setup(DDL_BASE,DDL_P1A,DDL_P1B)
        with self.assertRaises(ServiceError): candidate.verify_access(t['accessToken'])
        with self.assertRaises(ServiceError): candidate.refresh(t['refreshToken'],signals('a'),'local')
        other=AssetLedger(candidate,l.catalog); other.install()
        self.assertEqual(other.snapshot(aid),old)
        self.assertEqual(other.apply(aid,**args),receipt)
        self.assertEqual(r.inspect(self.s.cfg.db_path,self.realm,self.s.cfg),m['inventory'])
    def test_wal_and_uncommitted_data(self):
        with closing(self.s.connect()) as writer:
            writer.execute('PRAGMA wal_autocheckpoint=0')
            writer.execute('CREATE TABLE extra (id INTEGER PRIMARY KEY, data BLOB)')
            writer.execute('INSERT INTO extra VALUES(1,?)',(b'\x00\xff',))
            writer.execute('BEGIN IMMEDIATE'); writer.execute('INSERT INTO extra VALUES(2,?)',(b'not committed',))
            m=self.backup(); self.assertEqual(m['inventory']['tables']['extra']['rows'],1)
            writer.execute('ROLLBACK')
        self.restore()
        with r.read_db(self.root/'recovered'/'candidate.sqlite3') as db:
            self.assertEqual(db.execute('SELECT * FROM extra').fetchall(),[(1,b'\x00\xff')])
    def test_old_schema_and_idempotent_migration(self):
        old=self.build(self.realm,self.root/'old.db',RealmService)
        aid=old.verify_access(old.dev_login('dev','old-user')['accessToken']); old.bootstrap(aid)
        self.backup(old); first=self.restore(s=old)
        self.assertTrue(first['migrationApplied']); self.assertEqual(first['after']['tables']['player_profile'],first['before']['tables']['player_profile'])
        cfg=self.cfg(self.realm,self.root/'recovered'/'candidate.sqlite3')
        r.backup(Path(cfg.db_path),self.root/'backup2',self.realm,cfg,self.secret)
        second=r.rehearse(self.root/'backup2',self.root/'recovered2',self.realm,cfg,self.secret)
        self.assertFalse(second['migrationApplied'])
    def test_cross_realm_and_wrong_key(self):
        self.backup(); gl=self.build(Realm('global'),self.root/'global.db')
        with self.assertRaises(ValueError): self.restore(s=gl)
        with self.assertRaises(ValueError): r.verified_manifest(self.root/'backup',self.realm,self.cfg(self.realm,self.root/'source.db','z'*48),self.secret)
        with self.assertRaises(ValueError): r.verified_manifest(self.root/'backup',self.realm,self.s.cfg,'x'*48)
    def test_tampered_manifest(self):
        self.backup(); p=self.root/'backup'/'manifest.json'; m=json.loads(p.read_bytes()); m['payload']['createdAtMs']+=1; p.write_text(json.dumps(m))
        with self.assertRaisesRegex(ValueError,'authentication'): self.restore()
    def test_tampered_database(self):
        self.backup(); p=self.root/'backup'/'snapshot.sqlite3'
        with p.open('ab') as f: f.write(b'changed')
        with self.assertRaisesRegex(ValueError,'checksum'): self.restore()
    def test_no_overwrite_and_no_missing_source_creation(self):
        self.backup()
        with self.assertRaises(FileExistsError): self.backup()
        with self.assertRaises(FileExistsError): self.restore(out='backup')
        missing=self.root/'absent.db'
        with self.assertRaises(ValueError): r.backup(missing,self.root/'unused',self.realm,self.s.cfg,self.secret)
        self.assertFalse(missing.exists())
    def test_incomplete_schema_and_foreign_keys(self):
        with self.s.txn() as db: db.execute('DROP INDEX rh_challenge_ip_time')
        with self.assertRaisesRegex(ValueError,'divergent'): self.backup()
        self.s.setup(DDL_BASE,DDL_P1A,DDL_P1B)
        with closing(sqlite3.connect(self.s.cfg.db_path)) as db:
            db.execute('INSERT INTO player_item VALUES(999,\'orphan\',1,1)');db.commit()
        with self.assertRaisesRegex(ValueError,'Foreign key'): self.backup()
    def test_partial_asset_schema_rejected(self):
        with self.s.txn() as db: db.execute('CREATE TABLE rh_asset_receipt (wrong TEXT)')
        with self.assertRaisesRegex(ValueError,'asset schema'): self.backup()
    def test_rollback_after_failed_migration(self):
        self.backup()
        def fail(db, now): raise RuntimeError('injected')
        with patch.object(r,'invalidate_auth',fail), self.assertRaises(RuntimeError): self.restore()
        self.assertFalse((self.root/'recovered'/'rehearsal.json').exists())
        m=r.verified_manifest(self.root/'backup',self.realm,self.s.cfg,self.secret)
        self.assertFalse((self.root/'recovered'/'candidate.sqlite3').exists())
        self.assertEqual(r.inspect(self.root/'recovered'/'candidate.incomplete.sqlite3',self.realm,self.s.cfg),m['inventory'])
    def test_pending_codes_invalidated(self):
        self.s.email=CaptureEmail(); req=self.s.request_challenge('email','register','player@example.test','local'); code=self.s.email.sent[-1][1]
        self.backup(); report=self.restore(); self.assertEqual(report['invalidatedAuth']['rh_account_challenge'],1)
        s=AccountService(self.realm,self.cfg(self.realm,self.root/'recovered'/'candidate.sqlite3'),CaptureSMS(),CaptureEmail())
        with self.assertRaises(ServiceError): s.verify_challenge('email','register','player@example.test',req['challengeId'],code,signals('a'),'local')
    def test_unexpected_sidecar_rejected(self):
        self.backup(); (self.root/'backup'/'snapshot.sqlite3-wal').touch()
        with self.assertRaisesRegex(ValueError,'sidecar'): self.restore()
    def test_unknown_migration_rejected(self):
        with self.s.txn() as db:
            r.migrate_account(db); db.execute('UPDATE rh_schema_migration SET ddl_sha256=\'wrong\'')
        with self.assertRaisesRegex(ValueError,'migration history'): self.backup()
    def test_production_mode_rejected(self):
        with self.assertRaises(ValueError): Realm('cn','production')
    def test_row_types_and_order(self):
        with self.s.txn() as db:
            db.execute('CREATE TABLE extra (value)'); db.executemany('INSERT INTO extra VALUES(?)',[(1,),('1',),(1.0,),(None,),(b'1',)])
        before=r.inspect(self.s.cfg.db_path,self.realm,self.s.cfg)['tables']['extra']
        with self.s.txn() as db:
            db.execute('DELETE FROM extra'); db.executemany('INSERT INTO extra VALUES(?)',[(b'1',),(None,),(1.0,),('1',),(1,)])
        self.assertEqual(before,r.inspect(self.s.cfg.db_path,self.realm,self.s.cfg)['tables']['extra'])
        with self.s.txn() as db: db.execute('DELETE FROM extra WHERE typeof(value)=\'blob\'');db.execute('INSERT INTO extra VALUES(\'1\')')
        self.assertNotEqual(before,r.inspect(self.s.cfg.db_path,self.realm,self.s.cfg)['tables']['extra'])

class SchemaReviewTest(unittest.TestCase):
    def test_generated_inventory_matches_checked_in_report(self):
        from .schema_review import review
        actual=review()
        expected=json.loads((Path(__file__).parent/'architecture'/'schema-review.json').read_text(encoding='utf8'))
        self.assertEqual(actual,expected)
        self.assertEqual(actual['counts'],{'existing_proposal_unverified':34,'missing_proposal':13,'legacy_acceptance_review':2})
    def test_proposal_coverage_does_not_unlock_production(self):
        from .schema_review import review
        result=review(); rows={r['table']:r for r in result['tables']}
        self.assertFalse(result['productionReady'])
        self.assertEqual(rows['rh_asset_receipt']['status'],'missing_proposal')
        self.assertEqual(rows['dev113p_equipment']['status'],'legacy_acceptance_review')
        self.assertEqual(rows['account']['status'],'existing_proposal_unverified')

if __name__=='__main__': unittest.main()
