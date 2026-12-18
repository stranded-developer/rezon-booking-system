# Step 70 — Gift cards, postage and tracking, bulk codes

**Date:** 2026-12-15
**Decisions:** [D121–D125, D129, D130](../decisions/19-2026-12-15-website-update-quote.md).

**Done**

- Database: `20261216000100_gift_cards.sql` (products, orders, items, the gift card kind of referral code, and the rules for spending, posting, cancelling and giving back) and `20261216000200_billiards_happy_hour_midday.sql`.
- API: `/gift-cards` (list, postage quote, order, order link), `/admin/gift-*` (prices, orders, post, tracking, refund), Australia Post calculator (`services/postage.ts`), emails.
- Website: `/gift-cards` (choose, cart, address, postage, pay) and `/gift-cards/[ref]` (the one link).
- Back office: **Gift cards** (To post / All orders / Prices & postage). **Referral codes** makes up to 1000 codes or blank cards, with search, filter and CSV export.
- Till: a gift card is scanned in the same box as a referral code.

**Verified**: see [step 72](72-website-update-checks.md).

**Issues found and fixed**

- A saved cart was overwritten by an empty one when the page loaded.
- The last column of the CSV file said "undefined".
- Stripe changed its payment page, which broke the browser tests that pay by card. Both apps' tests now handle either page.

**Checked with the real Australia Post calculator** (2026-12-16, the owner's key, kept only in the git-ignored `.env.local`): from 2015, a 60 g parcel (1 card) costs $10.20 to Sydney, Melbourne, Perth and Darwin; to Melbourne, up to 20 cards is still $10.20 and 50 cards is $16.00.

**Not checked for real**

- Scanning a real MyPost Business label. The reader handles the barcode format Australia Post documents, and plain numbers.
