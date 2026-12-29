# Step 82 — Moving a booking (D137); gift card cart scrolls to the form

**Date:** 2026-12-29

**Done**

- Migration `20261229000100_move_booking.sql`: `bookings.move_count`, `booking_move_options` (free start times on a day) and `booking_move` (moves the booking and its group in one step, audited).
- API: `GET /admin/bookings/:id/move-options`, `POST /admin/bookings/:id/move`; a "booking moved" email with an updated calendar invite. A moved booking gets a day-before reminder for its new date.
- Back office → Bookings → open one → **Move to another time**.
- Website → Gift cards: **Add to cart** scrolls to "Post it to".

**Verified**

- Database: `29_move_booking.test.sql`, 27 checks; 727 in all, PASS.
- API: 349 tests pass, one of them new (move, old time free again, customer's link, email, second move, past time refused). Pricing 134. Typecheck, lint and both builds pass.
- Browser: POS 11 passed, 2 skipped; booking site 23 passed, 4 skipped (the skipped ones need `stripe listen` or the real Stripe). Moving a booking and the scroll at phone size are in them. Both screens were looked at.

**Issues found and fixed**

- None in the product. Playwright's browser had to be installed on this Mac.

**Not live yet.** Going live needs `supabase db push` first, then `git push`.
