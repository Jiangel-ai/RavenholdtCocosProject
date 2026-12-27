"""P2-B server-authoritative story catalog and replay authorization (SQLite dev version).

The catalog is public design metadata; unlocks come ONLY from authenticated DB player rows.
No localStorage, client-supplied completion, or story selection mutation.
"""
import json
from pathlib import Path
from .service import ServiceError

class StoryRepository:
    def __init__(self, service, catalog_path, acceptance_scenarios=None):
        self.service = service
        self.path = Path(catalog_path)
        self.catalog = json.loads(self.path.read_text(encoding='utf-8'))
        self.nodes = {}
        self.acceptance_scenarios=acceptance_scenarios or {}
        for book in self.catalog['books']:
            for chapter in book['chapters']:
                for section in chapter['sections']:
                    node = section['id']
                    if node in self.nodes: raise ValueError('duplicate story node: '+node)
                    self.nodes[node] = (book['id'], chapter['id'], section)
        self.mainline_predecessor={}
        previous=None
        side={q.get('sectionId') for q in self.catalog.get('sideQuests',[])}
        for node,(_,_,section) in self.nodes.items():
            if node in side:continue
            self.mainline_predecessor[node]=previous
            previous=node
        if not self.nodes or '0-1' not in self.nodes:
            raise ValueError('invalid story catalog')
    def _progress(self, db, account):
        self.service._require_account(db, account)
        player = db.execute('SELECT p.player_id, g.active_node_id FROM player_profile p '
             'JOIN player_progress g ON g.player_id=p.player_id WHERE p.account_id=?', (account,)).fetchone()
        if player is None: raise ServiceError('PLAYER_NOT_BOOTSTRAPPED',404)
        completed = {r['node_id'] for r in db.execute('SELECT node_id FROM player_story_clear WHERE player_id=?',
                                                      (player['player_id'],))}
        current=player['active_node_id']
        if self.acceptance_scenarios:
            predecessor=self.mainline_predecessor.get(current)
            if predecessor is not None and predecessor not in completed:current=None
        return current, completed
    def catalog_for(self, account):
        with self.service.read_db() as db:
            current, completed = self._progress(db, account)
        result = {'version':self.catalog['version'],'activeNodeId':current,'books':[]}
        if self.acceptance_scenarios:
            with self.service.read_db() as db:
                row=db.execute('SELECT x.account_level,x.account_experience FROM player_profile p LEFT JOIN dev113_account_story_xp x ON x.player_id=p.player_id WHERE p.account_id=?',(account,)).fetchone()
            level,xp=(row['account_level'] or 1,row['account_experience'] or 0)
            result['accountExperience']={'level':level,'experience':xp,'required':100*level}
        for book in self.catalog['books']:
            b={'id':book['id'],'title':book['title'],'chapters':[]}
            for chapter in book['chapters']:
                c={'id':chapter['id'],'index':chapter['index'],'title':chapter['title'],'sections':[]}
                for section in chapter['sections']:
                    sid=section['id']
                    status='cleared' if sid in completed else ('current' if sid==current else 'locked')
                    c['sections'].append({'id':sid,'title':section['title'],'status':status,
                      'hasDialogue':section.get('scriptId') is not None,
                      'battleReady':bool(self.acceptance_scenarios.get(sid) or section.get('battleScenarioId'))})
                b['chapters'].append(c)
            result['books'].append(b)
        return result
    def authorize(self, account, node_id):
        if not isinstance(node_id,str) or node_id not in self.nodes:
            raise ServiceError('STORY_NODE_UNKNOWN',404)
        with self.service.read_db() as db: current,completed=self._progress(db,account)
        if node_id!=current and node_id not in completed:
            raise ServiceError('STORY_NODE_LOCKED',403)
        section=self.nodes[node_id][2]
        return {'nodeId':node_id,'status':'cleared' if node_id in completed else 'current',
                'hasDialogue':bool(section.get('scriptId')),
                'battleReady':bool(self.acceptance_scenarios.get(node_id) or section.get('battleScenarioId')),
                'scenarioId':self.acceptance_scenarios.get(node_id) or section.get('battleScenarioId')}
