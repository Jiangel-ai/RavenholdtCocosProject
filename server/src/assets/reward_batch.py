"""A06-03: internal, opt-in mixed victory rewards for isolated local-test DBs.
The trusted A02 caller proves replay outcome and participant/first-clear eligibility.
No HTTP endpoint, default reward table, or production activation is provided.
"""
import hashlib
import json
import uuid
from .ledger import MAX, canonical, fail, ident, number, request_uuid, revision
from .growth import GrowthService, exists
from server.src.economy.policy import load_policy, local_test_catalog

TABLE = 'rh_reward_batch_receipt'
SOURCE = 'story.battle'
DDL = '''CREATE TABLE rh_reward_batch_receipt (
    session_id TEXT PRIMARY KEY REFERENCES battle_session(session_id),
    player_id INTEGER NOT NULL REFERENCES player_profile(player_id),
    policy_id TEXT NOT NULL, payload_hash TEXT NOT NULL,
    asset_transaction_id TEXT REFERENCES rh_asset_receipt(transaction_id),
    result_json TEXT NOT NULL, created_at INTEGER NOT NULL,
    FOREIGN KEY(session_id) REFERENCES battle_settle_log(ticket_id) DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY(session_id) REFERENCES rh_story_candidate_receipt(session_id) DEFERRABLE INITIALLY DEFERRED)'''


class RewardBatch:
    """One player revision for nonempty assets and/or multiple existing heroes' XP.
    Must execute inside the A02 outer BEGIN IMMEDIATE after authoritative replay.
    Only the isolated story-settlement candidate database is supported. A fixture
    reward policy ID is mandatory, and must not masquerade as the A08 empty plan.
    """
    def __init__(self, growth, *, fixture_policy_id):
        if not isinstance(growth, GrowthService):
            raise TypeError('GrowthService required')
        ident(fixture_policy_id)
        if not fixture_policy_id.startswith('a06-fixture-') or len(fixture_policy_id) == len('a06-fixture-'):
            raise ValueError('Explicit test reward policy required')
        self.growth, self.ledger, self.service = growth, growth.ledger, growth.service
        self.policy_id = fixture_policy_id
        self.story_policy = load_policy()
        self.allowed = local_test_catalog(environment=self.service.realm.environment)

    def _binding(self, db):
        self.ledger._guard_db(db)
        if db.execute('PRAGMA foreign_keys').fetchone()[0] != 1:
            raise ValueError('Foreign key enforcement required')
        if not all(exists(db,t) for t in ('rh_story_candidate_binding','battle_session','battle_settle_log','rh_story_candidate_receipt')):
            raise ValueError('Dedicated story settlement database required')
        rows = db.execute('SELECT realm_id,release_id,policy_id,engine_sha,content_sha FROM rh_story_candidate_binding').fetchall()
        p = self.story_policy
        wanted = (self.service.realm.id, self.service.cfg.content_release, p['policyId'], p['engineSha256'], p['contentSha256'])
        if len(rows) != 1 or tuple(rows[0]) != wanted:
            raise ValueError('Reward batch story database binding mismatch')
        if not self.service.cfg.allow_test_auth:
            raise ValueError('Test authentication required')

    @staticmethod
    def _schema(db):
        row = db.execute('SELECT sql FROM sqlite_master WHERE type=\'table\' AND name=?', (TABLE,)).fetchone()
        if not row or ' '.join(row[0].split()) != ' '.join(DDL.split()):
            raise ValueError('Reward batch schema missing or mismatched')

    def install(self):
        # Verify the purpose before installing any additive tables.
        with self.service.txn() as db:
            self._binding(db)
        self.growth.install()
        with self.service.txn() as db:
            self._binding(db)
            if not exists(db, TABLE):
                db.execute(DDL)
            self._schema(db)

    def _normalize(self, lines, hero_xp):
        if not isinstance(lines, (list, tuple)) or not isinstance(hero_xp, (list, tuple)) or len(hero_xp) > 28:
            fail('REWARD_BATCH_INVALID_LINES')
        assets = self.ledger._normalize(lines) if lines else []
        for line in assets:
            t = line['templateId']
            if line['kind'] == 'stack':
                number(line['delta'], 1)
                if self.allowed.stacks.get(t) != 'item' or self.ledger.catalog.stacks.get(t) != 'item':
                    fail('REWARD_BATCH_TEMPLATE_NOT_ALLOWED')
            elif line['kind'] == 'equipmentGrant':
                if line['quality'] not in self.allowed.equipment.get(t, ()) or line['quality'] not in self.ledger.catalog.equipment.get(t, ()):
                    fail('REWARD_BATCH_TEMPLATE_NOT_ALLOWED')
            elif line['kind']=='fortressResource':
                from server.src.fortress.story_fortress_v1 import JointFortressRepository
                from server.src.fortress.economy_bridge import RESOURCE_IDS
                number(line['delta'],1)
                if type(self.service.fortress_repo) is not JointFortressRepository or t not in RESOURCE_IDS:
                    fail('REWARD_BATCH_TEMPLATE_NOT_ALLOWED')
            else:
                fail('REWARD_BATCH_GRANTS_ONLY')
        heroes = []
        seen = set()
        for row in hero_xp:
            if not isinstance(row, dict) or set(row) != {'heroId', 'amount'}:
                fail('REWARD_BATCH_INVALID_HERO_XP')
            h = request_uuid(row['heroId'])
            if h in seen:
                fail('REWARD_BATCH_DUPLICATE_HERO')
            seen.add(h)
            heroes.append({'heroId': h, 'amount': number(row['amount'], 1)})
        if not assets and not heroes:
            fail('REWARD_BATCH_EMPTY')
        # Equipment lines can repeat to grant distinct instances; preserve their order.
        return assets, sorted(heroes, key=lambda h: h['heroId'])

    def apply_victory_in_txn(self, db, account_id, *, session_id, expected_revision,
                             outcome, asset_lines, hero_xp):
        """Trusted replay caller only. `outcome` is not independently proven here.
        `hero_xp` must be resolved from authoritative participant ownership by A02;
        fixed story NPCs are not automatically owned hero instances. No player input.
        On error, caller MUST roll back its surrounding account/story/battle writes.
        This method's savepoint also protects its own changes if caller catches an error.
        """
        if not db.in_transaction:
            raise ValueError('Outer write transaction required')
        if outcome != 'victory':
            fail('REWARD_BATCH_VICTORY_REQUIRED', 409)
        request_uuid(session_id)
        rev = revision(expected_revision)
        assets, heroes = self._normalize(asset_lines, hero_xp)
        self._binding(db)
        self._schema(db)
        p, current = self.ledger._player(db, account_id)
        self.growth._guard(db, p)
        if not db.execute("SELECT 1 FROM account_identity WHERE account_id=? AND provider='dev'", (account_id,)).fetchone():
            fail('REWARD_BATCH_TEST_IDENTITY_REQUIRED', 403)
        ticket = db.execute('SELECT * FROM battle_session WHERE session_id=? AND player_id=?', (session_id, p)).fetchone()
        if not ticket:
            fail('REWARD_BATCH_SESSION_NOT_OWNED', 404)
        policy = self.story_policy
        if (ticket['content_release_id'] != self.service.cfg.content_release or
            ticket['engine_sha256'] != policy['engineSha256'] or ticket['content_sha256'] != policy['contentSha256'] or
            ticket['scenario_id'] not in policy['rules'] or ticket['mode'] != 'dev_test' or
            json.loads(ticket['reward_spec_json']).get('storySettlementPolicy') != policy['policyId']):
            fail('REWARD_BATCH_TICKET_MISMATCH', 409)
        payload = {'sessionId': session_id, 'expectedRevision': expected_revision,
                   'fixturePolicyId': self.policy_id, 'storyPolicyId': policy['policyId'],
                   'growthPolicyId': self.growth.policy_id, 'catalogVersion': self.ledger.catalog.version,
                   'engineSha256': ticket['engine_sha256'], 'contentSha256': ticket['content_sha256'],
                   'scenarioId': ticket['scenario_id'], 'assetLines': assets, 'heroXp': heroes, 'outcome': outcome}
        digest = hashlib.sha256(canonical(payload).encode()).hexdigest()
        old = db.execute(f'SELECT payload_hash,result_json FROM {TABLE} WHERE session_id=? AND player_id=?', (session_id, p)).fetchone()
        if old:
            if old[0] != digest:
                fail('REWARD_BATCH_IDEMPOTENCY_CONFLICT', 409)
            return json.loads(old[1])
        if ticket['status'] != 'active' or ticket['expires_at'] <= self.service.now():
            fail('REWARD_BATCH_SESSION_NOT_ACTIVE', 409)
        if db.execute('SELECT 1 FROM battle_settle_log WHERE ticket_id=?', (session_id,)).fetchone():
            fail('REWARD_BATCH_SOURCE_ALREADY_SETTLED', 409)
        if current != rev:
            fail('CONFLICT_VERSION', 409)
        if rev >= MAX:
            fail('ASSET_REVISION_OVERFLOW', 409)
        # Reject an orphan/legacy asset or XP receipt rather than replaying it into a new batch.
        if db.execute('SELECT 1 FROM rh_asset_receipt WHERE player_id=? AND ((source=? AND source_ref=?) OR (operation=? AND request_id=?))',
                      (p, SOURCE, session_id, 'reward.batch', session_id)).fetchone():
            fail('REWARD_BATCH_SOURCE_ALREADY_SETTLED', 409)
        xp_keys = []
        for h in heroes:
            iid = h['heroId']
            child = str(uuid.uuid5(uuid.UUID(session_id), 'reward.batch.hero:' + iid))
            ref = session_id + ':' + iid
            if db.execute('SELECT 1 FROM rh_growth_receipt WHERE player_id=? AND (request_id=? OR (source=? AND source_ref=?))',
                          (p, child, 'growth.xp', ref)).fetchone():
                fail('REWARD_BATCH_SOURCE_ALREADY_SETTLED', 409)
            self.growth._available(self.growth._hero(db, p, iid))
            xp_keys.append((h, child, ref))
        now = self.service.now()
        db.execute('SAVEPOINT rh_reward_batch_apply')
        try:
            # Reuse the existing ledger for all asset changes; it owns the single bump.
            asset = None
            if assets:
                asset = self.ledger.apply_in_txn(db, account_id, operation='reward.batch',
                    request_id=session_id, source=SOURCE, source_ref=session_id, reason='reward.batch.fixture',
                    content_version=self.ledger.catalog.version, expected_revision=expected_revision, lines=assets)
            else:
                if db.execute('UPDATE player_state_head SET revision=?,updated_at=? WHERE player_id=? AND revision=?',
                              (rev+1, now, p, rev)).rowcount != 1:
                    fail('CONFLICT_VERSION', 409)
            changes = []
            for h, child, ref in xp_keys:
                # Only the active, caller-verified battle may award XP here. Ordinary
                # GrowthService intents stay locked while an active battle exists.
                change, costs = self.growth._change(db, p, {'type':'awardXp', **h})
                if costs:
                    raise RuntimeError('Unexpected reward XP cost')
                result = {'realmId':self.service.realm.id, 'requestId':child,
                          'policyId':self.growth.policy_id, 'source':'growth.xp', 'sourceRef':ref,
                          'revisionBefore':expected_revision, 'stateRevision':str(rev+1),
                          'change':change, 'costs':[], 'costTransactionId':None, 'createdAt':now,
                          'batchSessionId':session_id, 'fixturePolicyId':self.policy_id}
                child_hash = hashlib.sha256(canonical({'batchPayloadHash':digest, 'heroXp':h}).encode()).hexdigest()
                db.execute('INSERT INTO rh_growth_receipt VALUES(?,?,?,?,?,?,?,?)',
                           (p, child, 'growth.xp', ref, child_hash, canonical(result), None, now))
                changes.append(result)
            result = {'previewOnly':True, 'productionEnabled':False, 'realmId':self.service.realm.id,
                      'sessionId':session_id, 'fixturePolicyId':self.policy_id, 'storyPolicyId':policy['policyId'],
                      'revisionBefore':expected_revision, 'stateRevision':str(rev+1), 'createdAt':now,
                      'assetReceipt':asset, 'heroReceipts':changes}
            db.execute(f'INSERT INTO {TABLE} VALUES(?,?,?,?,?,?,?)',
                       (session_id, p, self.policy_id, digest, asset['transactionId'] if asset else None, canonical(result), now))
            db.execute('RELEASE rh_reward_batch_apply')
            return result
        except BaseException:
            db.execute('ROLLBACK TO rh_reward_batch_apply')
            db.execute('RELEASE rh_reward_batch_apply')
            raise
