# Step 71 — Events / Tournaments page, winners, front page

**Date:** 2026-12-15
**Decisions:** [D126–D128](../decisions/19-2026-12-15-website-update-quote.md).

**Done**

- Database: `20261216000300_events_tournaments_winners.sql`: events beside tournaments, page text and photo, details to be announced, interest list, winners.
- Website: `/tournaments` and a page per event from the designs, `/tournaments/winners`, and the front page's Events / Tournaments section in place of happy hour.
- Back office: **Events & tournaments**: the full editor, photo, interest list with CSV export, winners with photos.

**Verified**: see [step 72](72-website-update-checks.md).

**Issues found and fixed**

- Two database tests counted every winner in the database, so they failed on a used one. They now look only at their own rows.

**Not checked**

- An uploaded event photo showing on the website in a browser. The upload itself is tested. The three events show a rig picture until photos are added.
