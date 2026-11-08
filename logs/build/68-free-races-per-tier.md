# Step 68 — Free races per tier: Silver 2, Gold 4, Diamond 8

**Date:** 2026-11-08
**Decisions:** [D119](../decisions/17-2026-11-08-free-races-per-tier.md).

**Done**

- Migration `20261108000100_free_races_per_tier.sql` sets Silver / Gold / Diamond to 60 / 120 / 240 free minutes a month. Locally it changes nothing (the seed already has these and runs after the migrations); on the live database it halves the 120 / 240 / 480 that had been set.
- `apps/pos/src/app/admin/tiers/page.tsx`: "Free races/mo" and "Roll-over cap (races)" instead of minutes, converted with the venue's session length (`/admin/settings`). Whole races only.
- New browser test `apps/pos/e2e/tiers-admin.spec.ts`. It uses its own inactive tier.
- Spec: `back-office.md` (Membership tiers row).

**Verified**

1. The migration, run on a local database with every tier doubled (120 / 240 / 480): back to Silver 60, Gold 120, Diamond 240; caps unchanged.
2. Browser test: an E2E tier with 60 / 600 minutes shows 2 races and a cap of 20; setting 4 races saves 120 minutes and leaves the cap at 600.
3. Booking-site browser test "membership page": Gold still reads "4 FREE RACES PER MONTH".
4. **Gate:** see the commit for this step.

**Issues found and fixed**

- **From step 67:** on a freshly reset database, Single and Double Session were not marked "can be booked for longer". The migration sets `extendable`, but the seed inserts the experiences after the migrations run, so they came in with the default (off). pgTAP file 21 failed on a fresh database; it had passed in step 67 only because that database wasn't reset. `seed.sql` now sets `extendable` for `quick_race` and `double_race`. The live database was never affected: the migration ran on experiences that already existed there, and the live API showed both as extendable after the deploy.
