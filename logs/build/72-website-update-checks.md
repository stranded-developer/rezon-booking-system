# Step 72 — Checks for the website update (steps 70 and 71)

**Date:** 2026-12-15

Run on a separate, throwaway local database, because another project was using this computer's usual Supabase ports. Turbo needs `--env-mode=loose` for that set-up, or the API tests can't find the database.

**Verified**

- `turbo run typecheck lint test --force`: "11 successful, 11 total" (API 325 tests, pricing 132).
- Database tests: "Result: PASS" (23 files, 611 tests), on a used database.
- Booking site browser tests: **26 passed**, including real payments in the Stripe sandbox (a gift card, a booking and its refund, a membership).
- Back office browser tests: **10 passed**, including both Stripe membership tests. `package` and `pos-smoke` skip themselves outside 10:00–20:45 Sydney time, so they were run separately: the throwaway database was set to open all day, with temporary copies of the two tests without the skip line. **Both passed.** The real tests and hours were not changed.
- Screens looked at by eye on desktop and phone sizes.

**To do before going live**

1. `supabase db push` **before** deploying. First see [step 69](69-full-percent-referral.md): its migration was applied by hand and must be marked as applied.
2. Set `AUSPOST_API_KEY` on the API project.
3. Confirm the postcode and the fallback postage (D123).

**On hold (2026-12-16):** checked and ready, but the user wants to schedule the go-live for a later date. Not committed, not pushed, live database unchanged. Order on the day: rerun the checks, mark `20261129000100` as applied, `supabase db push`, then push the code straight after.
