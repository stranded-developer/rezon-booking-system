# Step 75 — Free hours without a membership (D131)

**Date:** 2026-12-17

**Done**

- Migration `20261217000100_hours_only_members.sql`: one hidden tier, "Hours only" (`hours_only`), which the database won't allow a discount, a price or monthly minutes on. `admin_create_member` takes the hours as well and puts them in the balance ledger with the reason.
- If the person is already a customer (a guest who booked, an ended membership), the account is added to the same record instead of making a second one.
- Buying a membership afterwards, online or at the counter, moves the same account to the paid tier and keeps the hours. Online that happens only when the first invoice is paid.
- Pricing: someone with 0% off no longer gets a "member discount −$0.00" line or a "member price".
- Back office: the new choice and **Hours to give** on Add complimentary member, and the choice in Change tier for complimentary members.
- Website: the account page shows "Your free hours" and links to the memberships; the membership page lets them join.
- The hidden tier is left out of the website, the till, Memberships & prices and the Stripe product sync.

**Verified**

- Database: 31 new checks (`25_hours_only.test.sql`): started buying but never paid, paid for a different tier, bought at the counter, guest who had booked before, ended member, duplicates.
- API: 4 new tests: created with 90 minutes, duplicate refused, never listed or sellable, full price online with no discount line, free minutes used, moved to Gold and back.
- Pricing: 2 new tests. The old "accepts a 0% member tier" test expected a $0.00 discount line; it now expects none.
- Back office browser test fills in the form and checks the balance.
- Run on 2026-12-17/18 (the throwaway database): turbo typecheck, lint and tests "11 successful" apart from runs cut short by the laptop sleeping; pricing 134, API 338 (337 in one run, then the remaining PIN test file 26/26 on its own); database 25 files, 647 tests, PASS; back office browser tests 10 passed, website 24 passed, then the 2 Stripe website tests again after the fix below: both passed; the two opening-hours till tests (run as temporary copies, venue set open all day): both passed.
- The owner asked to rerun only what had not passed, instead of the whole set again in one run.

**Issues found and fixed**

- **After paying for a membership, the account page could stay on "Waiting for your first payment"** until refreshed, when the customer got back before Stripe's confirmation. This was there before this step; the browser test caught it by one second. The page now looks again every 3 seconds for up to a minute, including for someone moving up from hours only.
