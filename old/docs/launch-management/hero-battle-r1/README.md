# RH-HERO-BATTLE-R1 / step 1
Apply after A06-04 + Hero Merge R2. Additive internal module only; no existing files overwritten. No production enablement or DB migration. Existing story entry remains unchanged.

`prepare_owned_team` reads saved R2 team and current growth/equipment in the caller's transaction, checks revision, ownership, availability and active battle lock, maps ordered slots supplied by server, and returns canonical SHA-256 build snapshot. Hash is an integrity identifier, not a signature. Caller must persist snapshot in the battle ticket in the same transaction; not yet wired. No client stats accepted.

Next: define approved free-team scenario and slot/skill mapping, bind snapshot to immutable runtime content and replay, implement settlement to permanent instance IDs, then Cocos UI and end-to-end tests. Do not substitute existing fixed story units or enable battleInheritanceEnabled yet. Tests use fixture grants and direct growth mutation for projection verification, not production progression. No Creator/device verification.

Run: python -B -m unittest server.src.battle.test_hero_build_v1 server.src.assets.test_gacha_r2 -v
