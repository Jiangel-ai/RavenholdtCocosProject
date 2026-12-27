Overlay on A06-04 + Hero Merge R2. Includes Step1 through Step8B. Back up project and database. Local-test only. See STEP8B.md.

HB-PVE-01A: isolated local candidate only; existing UI unchanged. Compile hero-battle-client before AdapterTests.

HB-PVE-02A: isolated pve-entry/audit routes; see HB-PVE-02A.md. Existing UI unchanged.

HB-PVE-02B1: client transport candidate; see HB-PVE-02B1.md. Existing UI unchanged.

Base R1: overlay cumulative on A06-04 + Hero Merge R2; incremental on 02B1. Candidate UI only.

Base R2: incremental on Base R1; deploy client/server together, finish pending old audits before upgrade. See BASE-R2.md.

Base R3: incremental on Base R2; no protocol changes. See BASE-R3.md.

Base-R4: update client and server together; PVE entry accepts optional deployment array. Finish active battles before upgrade.

## Base-R5
Apply over Base-R4 or use cumulative over A06-04 + Hero Merge R2. No protocol or DB changes. See BASE-R5.md.

Base-R6: apply over A06-04 + Hero Merge R2; update client/server together. New progress table created on startup. See BASE-R6.md.

Base-R7: overlay R6; cumulative over A06-04 + Hero Merge R2. Sync client/server. See BASE-R7.md.

Base-R8 final integration candidate: overlay R7 or cumulative over A06-04 + Hero Merge R2. No protocol/schema change from R7. See BASE-R8.md and base-r8-test-log.txt; production enablement prohibited pending acceptance.
