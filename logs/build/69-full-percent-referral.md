# Step 69 — A percentage referral code can be 100% off

**Date:** 2026-11-29
**Decisions:** [D120](../decisions/18-2026-11-29-full-percent-referral.md).

**Done**

- Database: migration `20261129000100_referral_full_percent.sql` lets `referral_codes.discount_value` be up to 10000 basis points for percent codes (was below 10000).
- Pricing engine (`packages/pricing`): `priceSession` / `priceExperience` and `validateReferral` accept a 100% referral. Member and happy hour percentages are still capped below 100%.
- API: creating a referral code accepts `value` up to 10000 for percent codes.
- Back office: the new-code form accepts 100.
- Spec: `pricing.md`, `data-model.md`, `back-office.md` updated.

**Verified**

- Pricing tests: a 100% code on a 1-hour billiard session gives $0 total, $0 GST and a $27.00 discount; over 100% is refused; the random check now covers 0.01%–100%.
- Database test: a 100% code is allowed, 100.01% is refused.
- API tests: the back office can create a 100% code and not a 100.01% one; a booking with a 100% code quotes $0, is confirmed straight away without Stripe, and counts one use.
- Gate, run earlier the same day: typecheck, lint and tests "11 successful, 11 total"; `db:test` "Result: PASS" (568 tests).
- **Browser tests (POS and booking e2e) were not run for this step.** The owner asked to stop them and commit, as the screens barely changed (the new-code form now accepts 100).

**Issues found and fixed**

- An existing API test still expected 100% to be refused; updated to 100.01%.

**Still to do**

- The live (hosted) database needs this migration before 100% codes can be made there. Ask the owner before pushing it.
