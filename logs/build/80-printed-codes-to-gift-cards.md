# Step 80 — Printed codes become blank gift cards (D135)

**Date:** 2026-12-19

**Done**

- Migration `20261219000200_codes_to_gift_cards.sql`: `gift_order_post` keeps a card's own expiry (three years only without one) and refuses an expired card (`gift_card_expired`); then the unused $58/$93/$116 one-use codes made 1–3 Dec 2026 become 60/90/120-minute blank gift cards, with one audit log row listing them all.
- Found on the live database (read only, 2026-12-19): 102 to convert: 52 × $58, 25 × $93, 25 × $116, expiring 2 Dec 2027 (4), 31 Dec 2027 (96), 1 Jan 2028 (1) or never (1). The audit row lists every code.

**Verified**

- The migration run on the test database over sample codes: the 3 matching ones converted with their codes and dates kept; used, switched off, made earlier, two-use, percentage and other amounts left alone; one audit row.
- `27_gift_card_codes_expiry.test.sql`, 10 checks (own codes, duplicates, expired card refused, date kept, three years without one). Database: 27 files, 683 tests, PASS.

**Live (2026-12-19, user approved):** `supabase db push` (only this migration), then `git push` (4144bf0). Read back from the live database: gift cards 52 × 60 min, 25 × 90 min, 25 × 120 min, none posted, expiry dates kept (one 90-minute card has none). The used, switched-off and other codes are unchanged. API healthy.
