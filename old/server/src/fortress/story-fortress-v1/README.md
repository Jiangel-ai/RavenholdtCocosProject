# A07-01-R1 joint story / fortress local-test candidate

No production activation or migration. This mode uses one realm-scoped SQLite DB, one player_state_head, and the existing A02/A06/A07 authority services. It requires both a compiled A05 reward candidate and an independent region/content/hash-bound joint manifest. Normal story, reward-only and fortress-only modes retain their prior boundaries. Never open an existing player database in this mode. If a first setup is interrupted, restore or recreate the isolated test database; do not remove binding rows.

## Candidate assumptions
- A first victory at 0-1 initializes an existing A07 level-one fixture (zero resource inventory, existing initial stamina and queue defaults) and unlocks fortress. 0-2 first clear can also carry fixed fortressResource grants. No resources on repeat/defeat/draw/forfeit. These are candidate contracts, not approved rules.
- `firstClearResources` is a separate operator manifest, not a new default A05 drop table. Only wood, stone, material, soul, gold, positive integer amounts <= 1,000,000. The combined maximum A06 batch may not exceed 100 lines. No duplicate currency inventory. The two sample manifests are bound to the canonical compiled A05 example draft, CN region. The first-upgrade example funds only the existing HL01 Lv2 cost; it does NOT solve progression to Lv5. The zero example grants no fortress resources.
- Manifest canonical SHA-256 is pinned in DB and battle tickets. The A05 reward SHA, A02 policy/engine/content and fortress content/hotspots are also checked. To switch any of them, use a new private test DB; no migration across candidate releases. Existing A03 growth policy ID includes the joint manifest via catalog version.
- Unlock, normalized fortress rows, all assets and heroes, story progress, account XP, draw record and settlement receipt commit in one outer transaction; one state revision. The unlock record has deferred references to both settlement records. Successful fortress mutations are blocked while an unexpired battle is active; read-only query and prior idempotent receipts remain available. Resource ledger remains the one fortress balance source. No client grant route.

## Run from project root (PowerShell; paths are illustrative)
Set the same `RH_CN_AUTH_SECRET`, `RH_CN_PHONE_SECRET`, `RH_CN_ENCRYPTION_SECRET` private environment values required by A01. For global use separate `RH_GLOBAL_*` secrets, manifest and database.

```powershell
python -B -m server.src.battle.economy_studio compile --draft server/src/battle/architecture/economy-studio/example-draft.json --out ../rh-reward-candidates
python -B -m server.src.fortress.story_fortress_v1 --region cn --reward-sha <REWARD_SHA> --out ../joint.json --fund-first-upgrade
python -B -m server.src.online.realm_server --region cn --db C:/private/rh-joint-cn.sqlite --port 8761 --test-auth --story-settlement-preview --story-reward-file C:/private/rh-reward-candidates/<REWARD_SHA>.json --story-reward-sha <REWARD_SHA> --story-fortress-file C:/private/joint.json --story-fortress-sha <JOINT_SHA> --story-preview-origin http://localhost:7456
```
Replace placeholders with actual compiled file path and canonical hashes printed by tools. Without `--fund-first-upgrade`, generator emits zero grants. Operator may edit candidate amounts then compute the canonical SHA with `studio.sha(studio.canonical(obj))`; validation occurs at startup. Do not change the file for an already-bound DB. No separate fixture seed or automatic hero grants in this mode.

A06-04 now adds the local-test-only hero summon routes on this same joint listener: `GET /v1/preview/gacha-v1/catalog`, `GET /v1/preview/gacha-v1/snapshot`, `POST /v1/preview/gacha-v1/draw`, and `POST /v1/preview/gacha-v1/receipt`. The signed source candidate pins the test pool; the joint A06 catalog version also includes the policy hash so an older two-hero catalog database cannot be silently reopened. Only the four existing growth templates are in this test pool. The test ticket is not automatically granted, and no production currency or paid summon exists. See `server/src/assets/gacha-v1/README.md`. Use test login/bootstrap, story routes and A03 growth routes as before. Existing `GET /v1/fortress/catalog`, `GET /v1/fortress/snapshot`, `POST /v1/fortress/upgrade`, `/upgrade/claim`, `/upgrade/cancel`, `/production/claim`, `/tech/research`, `/collect` are enabled on the SAME listener; writes use UUID, expectedRevision, expectedContentVersion and existing cmd contract. Request details in `server/src/fortress/economy-v1/README.md` and `server/src/online/fortress_repo.py`. Browser CORS remains exact opt-in loopback origin. The settlement response adds `fortressProgress` (unlocked, newlyUnlocked, jointManifestSha256, resources at settlement time); retry returns the original receipt even after resources are spent. Read a fresh snapshot for current balances. A03 reward detail renders actual credited fortress resources and unlock line; full fortress navigation is not integrated. The standalone A07 audit CLI intentionally does not open this combined DB; trusted operator can use `preview.fortress.reconcile(account_id)` on an explicitly bound service.

## Tests
```bash
python -B -m unittest server.src.fortress.test_story_fortress_v1 -v
tsc -p tests/tsconfig.view.json
tsc -p tests/tsconfig.view-run.json
node tests/run-a07-joint-receipt.js
```
Real two-stage HTTP victory: owned hero seeded by trusted test fixture, first clear unlock and resource grants, building upgrade and claim (test advances server clock, reauthenticates), 0-2 victory and synthetic 25 gold second grant, restart and original receipt recovery. Defeat/draw and failure injection branches may use synthetic replay results; separate prior A04 tests cover real defeats. No production MySQL, mobile or Creator GUI certification, no new official balance. Old launch blockers remain open.
