# Step 68 — Free races per tier: built, then reverted; a fresh database's extendable packages

**Date:** 2026-11-09
**Decisions:** [D119](../decisions/17-2026-11-09-free-races-kept.md).

**Done**

- Commit 82a9ece (free races 2 / 4 / 8, set in races in the back office) reverted at the owner's request. Its migration was removed before being pushed to the live database by this repo.
- Kept from it: `seed.sql` sets `extendable` on `quick_race` and `double_race`. The step 67 migration sets it, but the seed inserts the experiences after the migrations, so a freshly reset local database had them off and pgTAP file 21 failed. The live database was never affected.

**Verified**

- Gate: see the commit for this step.
