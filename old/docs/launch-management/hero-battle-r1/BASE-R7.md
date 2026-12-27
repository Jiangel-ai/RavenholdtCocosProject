# Base-R7 feature freeze candidate
Adds pve.essence, unlocked by training, reuses training map and combat. Server snapshots test reward policy: 10 XP per hero and two large essence items on victory; other stages unchanged. Existing ledger and progress transaction reused. No new schema. Candidate values only; no daily limit or stamina.
Stage test verifies locked entry, real local victory, audit, receipt policy, duplicate receipt and progress. TypeScript compilation passed. Full regression printed 8 tests OK, but outer execution timed out.
Remaining R8 gates: actual defeat/draw, reward quantity assertion, dynamic progress UI, content validation, task integration contract, device/Creator, migration and production security. No feature flag activation.
