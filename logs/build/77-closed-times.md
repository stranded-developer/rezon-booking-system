# Step 77 — Closing times to online booking (D132)

**Date:** 2026-12-18

**Done**

- Migration `20261218000100_booking_blocks.sql`: `booking_blocks` table (audited, no public access), `booking_blocks_on`, `booking_block_clashes`, and a trigger that refuses a `held` booking inside a closed time, so every online booking path is covered.
- API: availability marks closed times as taken on every resource of the kind; the quote refuses them with `time_blocked`; `GET/POST/DELETE /admin/booking-blocks`.
- Back office: **Closed to online booking** card on Venue & hours (list with "N bookings already made in this time", add, remove), and the table in the Audit log filter.

**Verified**

- Database: `26_booking_blocks.test.sql`, 26 checks: inside, overlapping, around, adjacent, next week, weekly in and out of range, other kind, up to midnight, existing booking counted and kept, table rules, anon refused, and the trigger run as `service_role` (the API's own login).
- API: 4 tests (one day, every week, muddled requests refused, removing opens the time again; audited).
- Back office browser test adds a closed time, checks it is saved and listed, and removes it. The screen was looked at.

**Issues found and fixed**

- The check first failed for the API's own database login (permission on the helper functions). The database tests ran as the owner and didn't notice; they now also run the check as `service_role`.

**Live (2026-12-18, user approved)**

- `supabase db push`: only `20261218000100_booking_blocks.sql` (dry run first), then `git push` (1acca97..9f63ff1).
- Checked: the new API answers `/admin/booking-blocks` (401 without login, so it is there); `/public/availability` still lists times (23 on a day a week ahead, all free), so the new database lookup works on the live database; website and back office answer, and the back office page was rebuilt right after the push.
- Not checked from here: the card itself (the back office needs a login). Nothing was added to the live list.
