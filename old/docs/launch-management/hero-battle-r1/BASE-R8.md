# Base-R8 — integration candidate / final handoff

Scope frozen at R7: permanent hero growth, 2–4 hero deployment, local V11 PVE, checkpoint, server replay, atomic reward and stage progress; training, boss, essence. No production enablement.

## Integration
Apply cumulative over A06-04 + Hero Merge R2, or incremental over R7. Back up project and SQLite database; finish pending sessions before updating both ends. Existing preview listener must be explicitly enabled in local-test; do not enable production inheritance. The cumulative manifest covers overlay files, not the entire base project.

## Contracts
Authenticated POST `/v1/preview/hero-battle-v1/` routes: pve-entry, content, resume, audit, forfeit, settle, progress. See hero_session_http_v1.py for exact fields. Server owns initial snapshot, content hashes, commands replay and receipt. UI must never grant assets based on local victory. Progress returns stage id, wins and unlocked. Task integration should consume authoritative receipt sessionId/stageId/outcome with idempotency by sessionId; no task mutation hook is implemented. Inventory and growth use existing ledger; castle refresh uses existing view exit path. Do not duplicate grants.

## R8 changes
Registry prerequisite validation (missing reference/cycle); real inventory delta assertions for all three stages and duplicate audit; repair brittle terminal rollback test to discover terminal command instead of hardcoded command nine. No protocol/schema change.

## Acceptance
See base-r8-test-log.txt. Client compilation and transport pass; PVE/HTTP 8 tests pass; growth/preview/settlement 37 tests pass after fixing test assumption. Story authority full suite timed out, not accepted. Defeat settlement fixture is synthetic, real defeat/draw remain unverified. Creator/device, production database, cross-device and offline cold-start, large payload/load, full task integration, dynamic unlock UI, full content reference validator and formal economy remain outstanding. Test-only resource rewards have no daily limit or cost. This is a source integration candidate, not a release-ready game. No ninth development round is implied; main integration owner must close release gates.
