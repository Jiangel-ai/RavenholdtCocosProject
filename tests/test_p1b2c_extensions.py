"""P1-B2+C: add resources/buildings via content, no asset schema redesign."""
import copy
import unittest
import test_p1b2_fortress as harness
SQL, FIX = harness.SQL, harness.FIX
from online.fortress_repo import FortressRepository
from online.service import ServiceError
from fortress.content_validator import validate_content

class ExtensionTests(unittest.TestCase):
    def setUp(self):
        self.h=harness.TestFortressTransactions('test_locked_and_no_implicit_dev_initial_snapshot')
        self.h.setUp()
        self.h.s.setup(FIX/'sqlite_schema_baseline.sql', SQL/'p1a_sqlite.sql',
                       SQL/'p1b_identity_sqlite.sql', SQL/'p1b2_fortress_sqlite.sql',
                       SQL/'p1b2c_content_sqlite.sql')
        self.h.unlock_and_provision(self.h.a,starting_level=2)
    def tearDown(self):self.h.tearDown()
    def extended(self):
        updated=copy.deepcopy(self.h.content)
        updated['version']+=1
        updated['resources'].append({'id':'aether','name':'以太','visible':True,
                                     'capBase':110,'capIncPerKeepLevel':25})
        updated['buildings'].append({'id':'FX99','name':'扩展工坊','maxLevel':2,
            'unlockRequires':{'fortressLevel':3},'levels':[{'level':1},
             {'level':2,'cost':{'aether':10},'buildDurationSec':60}]})
        return updated
    def test_catalog_additive_migration_state_and_replay_safety(self):
        new=self.extended()
        self.assertEqual(validate_content(new),[])
        account=self.h.a
        old_state=self.h.s.player_state(account)
        old_resource=old_state['fortressSnapshot']['resources']['wood']
        self.h.cfg.fortress_content_version=new['version']
        r=FortressRepository(self.h.s,new,hotspots={'regions':[{'id':'custom',
            'buildings':[{'id':'FX99'}]}]})
        catalog=r.catalog(account)
        self.assertEqual(catalog['resources'][-1]['id'],'aether')
        self.assertEqual(catalog['buildings'][-1]['regionId'],'custom')
        # Explicit migration mandatory. Reading does not change schema or player assets.
        self.assertEqual(self.h.s.player_state(account)['stateRevision'],old_state['stateRevision'])
        with self.assertRaises(ServiceError) as err:
            r.write(account,'/v1/fortress/collect',{
                'requestId':'e2b523bb-d66b-4c64-8240-bae795843ff2',
                'expectedRevision':old_state['stateRevision'],
                'expectedContentVersion':new['version'],'cmd':{'kind':'collect'}})
        self.assertEqual(err.exception.code,'CONTENT_VERSION_MISMATCH')
        result=r.migrate_additive_content(account,self.h.content)
        self.assertEqual(result['contentVersion'],new['version'])
        self.h.s.fortress_repo=r
        state=self.h.s.player_state(account)
        self.assertEqual(int(state['stateRevision']),int(old_state['stateRevision'])+1)
        self.assertEqual(state['fortressSnapshot']['resources']['aether'],0)
        self.assertEqual(state['fortressSnapshot']['resources']['wood'],old_resource)
        self.assertEqual(state['fortressSnapshot']['storageCap']['aether'],135)
        self.assertNotIn('FX99',[b['buildingId'] for b in state['fortressSnapshot']['buildings']])
        with self.h.s.read_db() as db:
            pid=state['playerId']
            self.assertEqual(db.execute('SELECT COUNT(*) FROM fortress_content_migration WHERE player_id=?',
                                        (pid,)).fetchone()[0],1)
        with self.assertRaises(ServiceError):r.migrate_additive_content(account,self.h.content)
    def test_approved_extension_building_auto_unlock(self):
        new=self.extended()
        # The migration can expressly authorize building placement for eligible
        # players. Without authorization the extension stays locked.
        new['buildings'][-1]['unlockRequires']['fortressLevel']=2
        self.h.cfg.fortress_content_version=new['version']
        r=FortressRepository(self.h.s,new)
        r.migrate_additive_content(self.h.a,self.h.content,grant_eligible_buildings=True)
        self.h.s.fortress_repo=r
        snap=self.h.s.player_state(self.h.a)['fortressSnapshot']
        self.assertIn('FX99',[b['buildingId'] for b in snap['buildings']])
        self.assertEqual(next(b['level'] for b in snap['buildings'] if b['buildingId']=='FX99'),1)
        with self.h.s.read_db() as db:
            self.assertEqual(db.execute("SELECT level FROM building_instance WHERE building_id='FX99'").fetchone()[0],1)
    def test_fail_closed_non_additive_changes(self):
        new=self.extended()
        old=self.h.content
        bad=copy.deepcopy(new);bad['resources'][0]['capBase']+=1
        with self.assertRaises(ValueError):FortressRepository.validate_additive_content(old,bad)
        bad=copy.deepcopy(new);bad['buildings']=bad['buildings'][1:]
        with self.assertRaises(ValueError):FortressRepository.validate_additive_content(old,bad)
        bad=copy.deepcopy(new);bad['version']=old['version']
        with self.assertRaises(ValueError):FortressRepository.validate_additive_content(old,bad)

if __name__=='__main__':unittest.main()
