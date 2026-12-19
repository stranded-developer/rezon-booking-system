# Step 81 — Gift cards switched on by hand (D136)

**Date:** 2026-12-19

**Done**

- Migration `20261219000300_gift_card_switch_on.sql`: `gift_card_switch_on` (reason required, audit row `gift_card.switched_on` with the staff member, code and reason), `referral_codes.activated_by`, and `gift_order_post` now also accepts a card that is already on and leaves it as it was.
- API: `POST /pos/gift-cards/switch-on` (any staff member) and `POST /admin/gift-cards/switch-on` (owner). The "has been posted" email lists each card's code, length and expiry date.
- Till: a **Gift card** button: look a card up, switch a blank one on with a reason. Back office: **Switch on** in Referral codes → Edit. The status "Blank, not sold" is now "Blank".

**Issues found and fixed**

- The test database wasn't running when the types were regenerated, which emptied `database.types.ts` and made the typecheck fail. The file was restored and regenerated; the check script now refuses an empty result.

**Verified**

At the user's request, only the checks this change touches were run, not the whole gate:

- API typecheck; POS lint and production build.
- Database: the three gift card files, 53 tests, PASS. New `28_gift_card_switch_on.test.sql`, run as the API's role: every refusal, the reason, the audit row, the expiry date, and packing a card that is already on.
- API: gift card file, 25 passed (4 new): a cashier switches a card on and it is logged, it books a session with no order, the posted email lists both codes, and ordinary codes are refused.
- Browser: 2 passed: pack and post, and a cashier switching a card on at the till. Screens looked at.
- **Not run:** the other API, database and browser tests, and the booking site's checks (no booking site code changed).

**Live (2026-12-19, user approved):** `supabase db push` (only this migration), then `git push` (52824c4). All three Vercel deployments completed, the new Gift card window is in the live till's code, and the API is healthy. No live card was switched on to test it.

**Added after:** Pack & post step 1 has a button that opens MyPost Business's new parcel label page in a new tab. The address is still copied across by hand. Checked with POS typecheck and lint.
