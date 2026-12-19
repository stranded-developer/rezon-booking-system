# Step 79 — Gift cards with a code of your own (D134)

**Date:** 2026-12-19

**Done**

- Migration `20261219000100_custom_gift_card_codes.sql`: a gift card's code may be 4–20 letters, numbers or dashes; made codes keep the 6-character rule.
- API: `code` on `POST /admin/referral-codes/gift-cards` (one card; 409 `code_exists`); the code lookup and posting accept the longer codes.
- Back office: "Your own code (optional)" in Generate gift cards. Till: tries a code-like entry as a code, then a member search.

**Verified**

- turbo typecheck, lint, tests: 11 successful (API 344, pricing 134). Database: 26 files, 673 tests, PASS.
- API: 2 new tests (made in capitals, duplicate refused with the message, bad formats refused, posted with an order, then usable).
- Pushed at the user's request ("push immediately") before the back office browser tests finished; they passed afterwards (2 passed).
