# A08-02-R2 starter tasks and reserve candidate

Local-test only, explicit opt-in on the A07 joint listener. No production, no automatic migration, no official balance changes. A05 review file remains an offline candidate; this new listener opt-in consumes only its verified task definitions. Equipment/item proposals never affect runtime. A new database is required; restart requires the same compiled review SHA, joint manifest, reward file and realm. Never delete binding rows to switch mode.

## Rules
- One-time claims: current server first-clear record or effective hall level, plus all prerequisite tasks already claimed. A ready task still requires explicit claim. No client reward amounts, target player or completion flags. Unexpired active battle blocks new claims. Zero-reward tasks still create one receipt and increment state revision once. Nonempty tasks use the existing A06 atomic ledger and increment once. Same request and payload return original receipt; new request on claimed task rejected. Task receipt and assets commit together. The sample has four tasks with zero additional rewards, so it does not duplicate lean starter grants.
- Candidate reserve policy: for material until hall 2, soul until hall 3, gold until hall 5, sum original unpaid hall upgrade costs. A paid active/pending-claim hall upgrade is deducted from the reserve. For each protected resource, reject writes that increase max(0, unpaid reserve - balance). A hall upgrade spends reserved funds while reducing unpaid cost. Full refunds allowed; partial refund blocked if it widens the deficit. Surplus can be spent; no reserve after the target level. Applied to normal fortress writes and trusted negative fortressResource asset rows. This is a conservative restriction, not a general economic proof or an automatic compensation source. Does not reserve materials which can already be produced; requires actual initial and second-stage grants and continued login/production. No changes to current production, research timing, prices, battle or frozen mechanisms.
- Review flags remain false in the compiled file. Explicit operator parameters enable only this local-test adapter; review compiler itself does not activate or approve tasks. No production migrations or live reward schedules.

## Start (from project root)
Use separate existing realm test secrets (`RH_CN_AUTH_SECRET`, `RH_CN_PHONE_SECRET`, `RH_CN_ENCRYPTION_SECRET`) and a new private SQLite database. The following three included files are compatible with CN only. PowerShell example:

```powershell
$base = 'server/src/fortress/starter-tasks-v1/data'
$reward = '90e6ac32fbc4587a56d795deae17baf53670f8decdc35e532ba23a18a99eeaf6'
$joint = 'd7ad4bc991be985cc4592bdd93720dfbb5ec97ff9061d0b7b58950972b6c84b4'
$review = '6b21ccfac02c6ba141e6bd1484fe3a400651216fea7af325a55748ac53632ce1'
python -B -m server.src.online.realm_server --region cn --db C:/private/rh-starter-cn.sqlite --port 8761 --test-auth --story-settlement-preview --story-reward-file "$base/$reward.json" --story-reward-sha $reward --story-fortress-file "$base/lean-manifest.json" --story-fortress-sha $joint --starter-review-file "$base/$review.json" --starter-review-sha $review --story-preview-origin http://localhost:7456
```

For global, generate a fresh review and manifest using A05 review compiler with `--region global`, and separate database/secrets. Never rename hash-named compiled review/reward files. Do not use the example in a production environment.

Enable `GameLauncher.onlineStoryPreview` in the test copy of Fortress scene. Log in with explicit dev identity; open 联网要塞 → 新手任务. UI displays the unpaid resource reserve and task status, can claim and recover persisted exact requests. The separate task outbox is scoped by existing fortress identity key plus review SHA. No token persisted; single-window outbox, server serializes multi-device writes. Existing standard joint mode has no task button, no reserve guard and no task API. A declined reserve command can be retried only as a new intent after refreshing; unknown responses keep original outbox. Actual Creator GUI and mobile remain unverified.

## API
- `GET /v1/preview/starter-tasks-v1/snapshot` read-only authenticated projection (realm, player, review SHA, revision, battle lock, tasks, reserve, resources).
- `POST /v1/preview/starter-tasks-v1/claim` strict JSON `{requestId,expectedRevision,taskId,reviewSha256}`. Result includes `assetReceipt` (null for empty tasks), `stateRevision`, `requestId`, `taskId`, `reviewSha256`; original replay is unchanged. Errors include STARTER_TASK_NOT_READY, STARTER_TASK_ALREADY_CLAIMED, STARTER_REQUEST_REUSED, STARTER_REVIEW_MISMATCH, STARTER_RESERVE_PROTECTED (fortress or trusted spend). Existing joint snapshot includes `starterTasks` or null.
- New tables rh_starter_task_binding and rh_starter_task_claim (unique player/task and player/request; optional deferred FK to asset receipt). Existing A06 ledger, A07 fortress balances, state head and story clears reused.

## Test
```bash
tsc -p tests/tsconfig.view.json
tsc -p tests/tsconfig.view-run.json
python -B -m unittest server.src.fortress.test_starter_tasks -v
python -B -m unittest server.src.fortress.test_economy_bridge server.src.assets.test_ledger server.src.battle.test_economy_review_studio server.src.fortress.test_story_fortress_v1 tests.test_a03_fortress_preview -v
```
Actual two battles to hall 5 use direct authority service, real A02 replay and SQLite with trusted clock advance; not full HTTP for both battles in this new mode. Separate HTTP/client view test uses synthetic first clear; mixed reward fixture deliberately grants extra 1 essence, 3 wood and 2 swords, not part of the bundled sample. Old A03-04 full HTTP tests remain passing. No production MySQL, complete device/browser visual or release gate certification. Cross-owner approval and cumulative baseline update remain pending. Existing old events, art gaps, timing and other blockers remain.
