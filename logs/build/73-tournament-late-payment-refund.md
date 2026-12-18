# Step 73 — A late tournament payment's refund can no longer be lost

**Date:** 2026-12-16
**Decisions:** none. This brings tournaments in line with how bookings already behave ([booking-site.md](../../spec/booking-site.md), "Late payment").

**Why**

An outside code review pointed this out, and we confirmed it in the code. If someone paid for a tournament entry after their spot's hold had ended, the API tried to refund them. If Stripe refused that refund, the error was thrown away and the payment event was marked as done. Stripe would never send it again, so the person would have paid without an entry and without a refund, and nobody would know. Bookings in the same situation already failed loudly and were retried.

**Done**

- API, `services/tournaments.ts`: a late payment (`hold_expired` or `amount_mismatch`) is refunded in full. If the refund fails, the error now goes back to Stripe, the event stays unprocessed and Stripe sends it again. The refund's idempotency key (`tournament-refund-<entry>`) means a retry never refunds twice.
- A successful refund is audited as `tournament.payment_refunded` (reason, Stripe refund id, amount, payment intent), and the customer gets a `tournament_payment_refunded` email, as bookings do. Before this step there was no record and no email.
- A paid checkout with no payment to refund now fails loudly instead of being ignored.
- Spec: `data-model.md`, the `tournament_confirm` row.
- New test file `apps/api/test/tournament-payments.integration.test.ts`, the first test of paid tournament entries through the Stripe webhook.

**Verified**

- New tests (2): an on-time payment confirms the entry with no refund. For a late payment, Stripe refuses the refund on the first delivery, so the webhook answers 502 and the event stays unprocessed. The second delivery refunds exactly once with the per-entry key, writes one audit row and sends one email (to the payer, showing $20.00). A third delivery is a duplicate and refunds nothing.
- The test catches the old bug: with the old "swallow the error" code put back temporarily, the late-payment test failed (`expected 200 to be 502`); with the fix it passes.
- Full gate in one run: typecheck, lint and tests "11 successful, 11 total" (API: 21 files, 327 tests); `db:test` "Result: PASS" (611 tests); POS build + e2e: 10 passed, 2 skipped; booking build + e2e: 23 passed, 3 skipped. The skipped ones are the real-Stripe tests (`E2E_STRIPE` and `stripe listen` not run); this change isn't on their path. The opening hours were still the seeded ones afterwards.

**Issues found and fixed**

- The local database was missing the three newest migrations (gift cards, billiards happy hour midday, events and winners, from the uncommitted step 70–72 work). Applied with `supabase migration up --local`, without a reset.
- That first run with missing tables crashed the gift card test's clean-up before it put the opening hours back, so later tests kept 10:00–21:00 as "the original" and a database test failed. The seeded hours were restored by hand, and the gift card test's clean-up now restores the opening hours and venue settings first, and copes with a setup that failed part-way.
- The booking site's gift card e2e expected the $12.00 set postage whenever the *test runner* had no Australia Post key, but the API it runs against reads its own `.env.local`, which has one, so the site rightly showed Australia Post's $10.20. The test now also checks the API's `.env.local` for a key (whether one is set, never its value).
- Another project's local Supabase (Pantrio) held the same ports. It was stopped with its data kept, at the owner's request.

**Not built yet**

- Next from the same review: emails that failed, or got stuck as "queued", are never sent again, and day-before reminders are sent one at a time within a 60-second limit.
