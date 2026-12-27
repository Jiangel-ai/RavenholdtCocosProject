"""Local-test persistent owned-team sessions and atomic terminal settlement."""
import json
from uuid import uuid4, uuid5, NAMESPACE_URL
from ..assets.ledger import canonical, fail
from .hero_battle_preview_v1 import prepare_preview, replay_preview, STAGES
from .authority_v1 import AuthorityPreview
from .runtime_v1 import IllegalIntent, RuntimeUnavailable

TEST_REWARD = {"id":"hero-battle-test-v1","xp":10,"item":"rh.consumable.ember_soul_essence_large","quantity":1}

RESOURCE_REWARD = dict(TEST_REWARD, id="hero-essence-test-v1", quantity=2)

TTL_MS = 30 * 60 * 1000

class HeroSessions:
    def __init__(self, gacha, runtime):
        self.gacha, self.runtime = gacha, runtime
        self.service = gacha.service
        if self.service.realm.environment != 'local-test' or not self.service.cfg.allow_test_auth:
            fail('NOT_FOUND',404)
        with self.service.txn() as db:
            db.execute('CREATE TABLE IF NOT EXISTS rh_hero_session_v1 (id TEXT PRIMARY KEY, player TEXT NOT NULL, entry_key TEXT NOT NULL, revision TEXT NOT NULL, prepared TEXT NOT NULL, commands TEXT NOT NULL, status TEXT NOT NULL, UNIQUE(player,entry_key))')
            if 'expires_at' not in {r[1] for r in db.execute('PRAGMA table_info(rh_hero_session_v1)')}:
                db.execute('ALTER TABLE rh_hero_session_v1 ADD COLUMN expires_at INTEGER NOT NULL DEFAULT 0')
                db.execute("UPDATE rh_hero_session_v1 SET status='expired' WHERE status='active'")
            db.execute("CREATE UNIQUE INDEX IF NOT EXISTS rh_hero_session_active_v1 ON rh_hero_session_v1(player) WHERE status='active'")
            db.execute("CREATE TABLE IF NOT EXISTS rh_hero_settlement_v1 (session_id TEXT PRIMARY KEY, receipt TEXT NOT NULL)")
            db.execute("CREATE TABLE IF NOT EXISTS rh_hero_pve_progress_v1 (player TEXT NOT NULL, stage TEXT NOT NULL, wins INTEGER NOT NULL, PRIMARY KEY(player,stage))")
    def progress(self,account):
        with self.service.txn() as db:
            p=self._player(db,account)
            wins=dict(db.execute('SELECT stage,wins FROM rh_hero_pve_progress_v1 WHERE player=?',(p,)).fetchall())
            return {'stages':[{'id':k,'wins':wins.get(k,0),'unlocked':v['requires'] is None or wins.get(v['requires'],0)>0} for k,v in STAGES.items()]}
    def _player(self,db,account):
        return str(self.gacha.ledger._player(db,account)[0])
    def _expire(self,db,p):
        db.execute("UPDATE rh_hero_session_v1 SET status='expired' WHERE player=? AND status='active' AND expires_at<=?",(p,self.service.now()))
    def _row(self,db,p,sid):
        self._expire(db,p)
        row=db.execute('SELECT * FROM rh_hero_session_v1 WHERE id=? AND player=?',(sid,p)).fetchone()
        if row is None: fail('NOT_FOUND',404)
        return row
    def _replay(self,prepared,commands):
        try:return replay_preview(self.runtime,prepared,commands)
        except IllegalIntent:fail('BATTLE_ILLEGAL_ACTION',409)
        except (RuntimeUnavailable,ValueError):fail('BATTLE_ENGINE_UNAVAILABLE',503)
    def _view(self,row):
        commands=json.loads(row['commands']); prepared=json.loads(row['prepared'])
        return {'sessionId':row['id'],'sequence':len(commands),'status':row['status'],'buildSha256':prepared['build']['sha256'],'battle':self._replay(prepared,commands),'rewardPolicy':prepared.get('rewardPolicy',{}).get('id','none'),'expiresAt':row['expires_at'],'mode':prepared.get('mode','online'),'stageId':prepared.get('stageId')}
    def entry(self,account,*,request_id,expected_revision,mode="online",deployment=None,stage_id=None):
        if stage_id is not None and (mode!="pve" or not isinstance(stage_id,str) or stage_id not in STAGES):fail("PVE_STAGE_INVALID",409)
        if mode not in ("online","pve"):fail("INVALID_REQUEST")
        if not isinstance(request_id,str) or not 1<=len(request_id)<=128 or not isinstance(expected_revision,str):fail('INVALID_REQUEST')
        with self.service.txn() as db:
            p=self._player(db,account)
            self._expire(db,p)
            old=db.execute('SELECT * FROM rh_hero_session_v1 WHERE player=? AND entry_key=?',(p,request_id)).fetchone()
            if old:
                if old['revision']!=expected_revision or json.loads(old['prepared']).get('mode','online')!=mode or json.loads(old['prepared']).get('deploymentRequest')!=deployment or json.loads(old['prepared']).get('stageId')!=stage_id:fail('REQUEST_CONFLICT',409)
                return self._view(old)
            if db.execute("SELECT 1 FROM rh_hero_session_v1 WHERE player=? AND status='active'",(p,)).fetchone():fail('BATTLE_ALREADY_ACTIVE',409)
            if db.execute("SELECT 1 FROM battle_session WHERE player_id=? AND status='active' AND expires_at>?",(p,self.service.now())).fetchone():fail('BATTLE_ALREADY_ACTIVE',409)
            if stage_id and STAGES[stage_id]["requires"] and not db.execute("SELECT 1 FROM rh_hero_pve_progress_v1 WHERE player=? AND stage=? AND wins>0",(p,STAGES[stage_id]["requires"])).fetchone():fail("PVE_STAGE_LOCKED",409)
            prepared=prepare_preview(self.gacha,db,account,expected_revision=expected_revision,runtime=self.runtime,mode=mode,deployment=deployment,stage_id=stage_id)
            prepared["rewardPolicy"]=dict(RESOURCE_REWARD if stage_id=="pve.essence" else TEST_REWARD)
            prepared["stageId"]=stage_id
            prepared["mode"]=mode
            prepared["deploymentRequest"]=deployment
            sid=str(uuid4());db.execute('INSERT INTO rh_hero_session_v1(id,player,entry_key,revision,prepared,commands,status,expires_at) VALUES(?,?,?,?,?,?,?,?)',(sid,p,request_id,expected_revision,canonical(prepared),'[]','active',self.service.now()+TTL_MS))
            return self._view(self._row(db,p,sid))
    def resume(self,account,sid):
        with self.service.txn() as db:return self._view(self._row(db,self._player(db,account),sid))
    def content(self,account,sid):
        with self.service.txn() as db:
            row=self._row(db,self._player(db,account),sid)
            prepared=json.loads(row['prepared'])
            self._replay(prepared,[])
            return {'sessionId':sid,'buildSha256':prepared['build']['sha256'],'packSha256':prepared['packSha256'],'pack':prepared['pack'],'engineSha256':prepared['engineSha256']}

    def action(self,account,sid,*,sequence,command):
        if type(sequence) is not int or not 0<=sequence<256:fail('INVALID_REQUEST')
        AuthorityPreview._validate_action(command)
        with self.service.txn() as db:
            p=self._player(db,account);row=self._row(db,p,sid);commands=json.loads(row['commands'])
            if json.loads(row['prepared']).get('mode','online')!='online':fail('BATTLE_MODE_CONFLICT',409)
            if sequence<len(commands):
                if commands[sequence]!=command:fail('REQUEST_CONFLICT',409)
                return self._view(row)
            if sequence!=len(commands):fail('BATTLE_SEQUENCE_CONFLICT',409)
            if row['status']!='active':fail('BATTLE_NOT_ACTIVE',409)
            commands.append(command); result=self._replay(json.loads(row['prepared']),commands)
            status='finished' if result['outcome'] else 'active'
            db.execute('UPDATE rh_hero_session_v1 SET commands=?,status=? WHERE id=?',(canonical(commands),status,sid))
            if status=='finished' and json.loads(row['prepared']).get('rewardPolicy')==TEST_REWARD:
                self._settle_in_txn(db,account,sid)
            return self._view(self._row(db,p,sid))
    def audit(self,account,sid,*,build_sha,pack_sha,engine_sha,commands,outcome,client_state):
        # The authenticated session ID references a server-owned immutable snapshot.
        if not isinstance(commands,list) or not 1<=len(commands)<=256 or outcome not in ('victory','defeat','draw'):
            fail('INVALID_REQUEST')
        for cmd in commands:
            AuthorityPreview._validate_action(cmd)
            if cmd['type'] not in ('act','endHero'):fail('INVALID_REQUEST')
            if len(canonical(cmd))>2048:fail('INVALID_REQUEST')
        with self.service.txn() as db:
            p=self._player(db,account);row=self._row(db,p,sid);prepared=json.loads(row['prepared'])
            if prepared.get('mode')!='pve':fail('BATTLE_MODE_CONFLICT',409)
            if (build_sha,pack_sha,engine_sha)!=(prepared['build']['sha256'],prepared['packSha256'],prepared['engineSha256']):fail('BATTLE_BUILD_INVALID',409)
            if row['status']=='finished':
                if json.loads(row['commands'])!=commands:fail('REQUEST_CONFLICT',409)
                if canonical(self._replay(prepared,commands)['state'])!=canonical(client_state):fail('BATTLE_AUDIT_MISMATCH',409)
                receipt=self._settle_in_txn(db,account,sid)
                if receipt['outcome']!=outcome:fail('REQUEST_CONFLICT',409)
                return receipt
            if row['status']!='active':fail('BATTLE_NOT_ACTIVE',409)
            result=self._replay(prepared,commands)
            if result['phase']!='finished' or result['outcome']!=outcome or canonical(result['state'])!=canonical(client_state):fail('BATTLE_AUDIT_MISMATCH',409)
            db.execute("UPDATE rh_hero_session_v1 SET commands=?,status='finished' WHERE id=?",(canonical(commands),sid))
            return self._settle_in_txn(db,account,sid)

    def forfeit(self,account,sid):
        with self.service.txn() as db:
            p=self._player(db,account);row=self._row(db,p,sid)
            if row['status']=='active':db.execute("UPDATE rh_hero_session_v1 SET status='forfeited' WHERE id=?",(sid,))
            return self._view(self._row(db,p,sid))

    def settle(self,account,sid):
        """Local test only. No client outcome, amount, or hero identifiers."""
        with self.service.txn() as db:
            return self._settle_in_txn(db,account,sid)

    def _settle_in_txn(self,db,account,sid):
        p=self._player(db,account); row=self._row(db,p,sid)
        old=db.execute('SELECT receipt FROM rh_hero_settlement_v1 WHERE session_id=?',(sid,)).fetchone()
        if old: return json.loads(old[0])
        if row['status']!='finished': fail('BATTLE_NOT_FINISHED',409)
        prepared=json.loads(row['prepared']); commands=json.loads(row['commands'])
        policy=prepared.get('rewardPolicy')
        if policy not in (TEST_REWARD, RESOURCE_REWARD) or (policy==RESOURCE_REWARD and prepared.get('stageId')!='pve.essence'): fail('BATTLE_REWARD_POLICY_UNAVAILABLE',409)
        outcome=self._replay(prepared,commands)['outcome']
        if outcome not in ('victory','defeat','draw'): fail('BATTLE_NOT_FINISHED',409)
        ledger=self.gacha.ledger; growth=self.gacha.growth
        growth._guard(db,p,write=True)
        build=prepared['build']; units=build['units']
        from hashlib import sha256
        if build['sha256']!=sha256(canonical({k:v for k,v in build.items() if k!='sha256'}).encode()).hexdigest() or build['playerId']!=p or build['realmId']!=self.service.realm.id: fail('BATTLE_BUILD_INVALID',409)
        ids=[u['heroInstanceId'] for u in units if u['ownership']=='permanent']
        if len(ids)!=len(units) or len(set(ids))!=len(ids): fail('BATTLE_BUILD_INVALID',409)
        rev=str(ledger._player(db,account)[1]); xp=[]; asset=None
        def key(label): return str(uuid5(NAMESPACE_URL,'rh.hero.settle:'+sid+':'+label))
        if outcome=='victory':
            for iid in ids:
                result=growth.award_xp_in_txn(db,account,request_id=key(iid),expected_revision=rev,hero_id=iid,amount=policy['xp'],source_ref=sid+':'+iid)
                xp.append(result); rev=result['stateRevision']
            asset=ledger.apply_in_txn(db,account,operation='hero.battle.test',request_id=key('asset'),source='hero.battle.test',source_ref=sid,reason='test.only',content_version=ledger.catalog.version,expected_revision=rev,lines=[{'kind':'stack','templateId':policy['item'],'delta':policy['quantity']}])
            rev=asset['stateRevision']
        stage=prepared.get('stageId')
        if outcome=='victory' and stage in STAGES:
            db.execute('INSERT INTO rh_hero_pve_progress_v1 VALUES(?,?,1) ON CONFLICT(player,stage) DO UPDATE SET wins=wins+1',(p,stage))
        receipt={'stageId':stage,'sessionId' :sid,'outcome':outcome,'rewardPolicy':policy['id'],'heroXp':xp,'asset':asset,'stateRevision':rev}
        db.execute('INSERT INTO rh_hero_settlement_v1 VALUES(?,?)',(sid,canonical(receipt)))
        return receipt
