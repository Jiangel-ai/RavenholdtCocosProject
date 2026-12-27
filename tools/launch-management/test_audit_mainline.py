import json
import shutil
import tempfile
import unittest
from pathlib import Path
from audit_mainline import inspect, write_reports, ROOT, STORY, PACK, SOURCES


class MainlineAudit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = inspect(ROOT)

    def test_inventory(self):
        r=self.report
        self.assertEqual(r['summary'], {'sections':42,'withText':7,'emptyScript':0,'unbound':35,'registeredOffline':7,'approvedForRelease':0})
        self.assertEqual(r['structuralErrors'],[])
        self.assertEqual([s['section'] for s in r['sections'][:5]],['0-1','0-2','1-1','1-2','1-3'])
        self.assertTrue(all(s['onlineAcceptance']=='not_run' and not s['approvedForRelease'] for s in r['sections']))

    def test_event_contract(self):
        r=self.report
        self.assertEqual(r['base03']['missingCurrentIds'],[])
        new_nodes=('1-1','1-2','1-3','2-1','2-2')  # 6 = 0-1(1) + 0-2(5)；每个新节点 3 条事件
        self.assertEqual(len(r['events']),6+len(new_nodes)*3)
        self.assertTrue(all(e['presentInSource'] and e['presentInPack'] for e in r['events']))
        self.assertEqual(next(e for e in r['events'] if e['event']=='s02-time-warning')['trigger']['round'],8)

    def test_export_roundtrip(self):
        with tempfile.TemporaryDirectory() as td:
            out=Path(td);write_reports(out,self.report)
            self.assertEqual(json.loads((out/'inventory.json').read_text(encoding='utf-8')),self.report)
            self.assertEqual(len((out/'sections.csv').read_text(encoding='utf-8-sig').splitlines()),43)

    def test_storylines(self):
        s=self.report['storylines']
        self.assertEqual(s['summary'],{'lines':1,'nodes':2,'battle':1,'dialogue':1,'errors':0})
        rows={r['section']:r for r in s['nodes']}
        self.assertEqual(set(rows),{'side.ash-road.1','side.ash-road.2'})
        self.assertEqual(s['lines'][0]['id'],'line.ash-road')
        self.assertEqual(rows['side.ash-road.1']['completionKind'],'battle')
        self.assertEqual(rows['side.ash-road.1']['textStatus'],'has_text')
        self.assertEqual(rows['side.ash-road.1']['map'],'battle-maps/story-side-ash-road-1/story-side-ash-road-1.tmx')
        self.assertEqual(rows['side.ash-road.2']['completionKind'],'dialogue')
        self.assertEqual(rows['side.ash-road.2']['prerequisites'],['side.ash-road.1'])
        self.assertIsNone(rows['side.ash-road.2']['scenarioId'])
        self.assertIn('tools/story-studio/scenarios/side.ash-road.1.json',self.report['sourceHashes'])
        self.assertIn('assets/resources/battle-maps/story-side-ash-road-1/story-side-ash-road-1.tmx',self.report['sourceHashes'])
        with tempfile.TemporaryDirectory() as td:
            out=Path(td);write_reports(out,self.report)
            self.assertEqual(len((out/'storylines.csv').read_text(encoding='utf-8-sig').splitlines()),3)

    def test_storyline_rules_detected(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td)
            for name in self.report['sourceHashes']:
                target=root/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(ROOT/name,target)
            path=root/(STORY+'story_catalog.json');data=json.loads(path.read_text(encoding='utf-8'))
            secs=data['storylines'][0]['chapters'][0]['sections']
            secs[0]['id']='side.other.1';secs[1]['unlockConditions']=[{'kind':'sideQuestCompleted','id':'side.ash-road.9'}]
            path.write_text(json.dumps(data),encoding='utf-8')
            errs=';'.join(inspect(root)['structuralErrors'])
            self.assertIn('side.other.1: side node ID does not match line line.ash-road',errs)
            self.assertIn('side.ash-road.2: side sections must unlock in line order',errs)

    def test_invalid_links_detected(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td)
            for name in self.report['sourceHashes']:
                target=root/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(ROOT/name,target)
            path=root/(STORY+'story_catalog.json');data=json.loads(path.read_text(encoding='utf-8'))
            node=data['books'][0]['chapters'][0]['sections'][1];node['unlockConditions']=[{'kind':'storyCompleted','id':'no-such-node'}];node['scriptId']='missing-script';path.write_text(json.dumps(data),encoding='utf-8')
            path=root/(SOURCES+'0-2.json');data=json.loads(path.read_text(encoding='utf-8'));data['events'][0]['presentationId']='missing-presentation';path.write_text(json.dumps(data),encoding='utf-8')
            errs=';'.join(inspect(root)['structuralErrors']);self.assertIn('missing/forward story prerequisite',errs);self.assertIn('missing script',errs);self.assertIn('missing presentation',errs)

if __name__=='__main__':unittest.main()
