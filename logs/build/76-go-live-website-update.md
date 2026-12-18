# Step 76 — Go-live of the website update and hours-only accounts (steps 70–75)

**Date:** 2026-12-18, about 11:30 Sydney time (the venue opens at 12:00). Approved by the user on 2026-12-17: "go live with the aupost updates etc NOW".

**Done**

1. Commit `0a1844f` (steps 70–75) after the checks in [step 75](75-hours-only-members.md).
2. Live database (Racegrounds): `20261129000100` marked as applied (it had been applied by hand, see [step 69](69-full-percent-referral.md)); a dry run listed only the five new migrations; then `supabase db push`: `20261216000100` to `000400` and `20261217000100` applied.
3. `git push origin main` (9957eb6..0a1844f) straight after, so Vercel rebuilt the API, website and back office. The new API was answering within a minute.

**Verified on the live sites (no orders placed, no data changed)**

- API `/health` ok. `/public/config` lists Silver, Gold and Diamond only (the Hours only tier is hidden).
- `/public/gift-cards`: 1 hour $58, 1.5 hours $93, 2 hours $116. **On sale now.**
- A postage quote for one card to 2000 NSW: $10.20 from Australia Post (`shippingSource: auspost`), so `AUSPOST_API_KEY` works on Vercel.
- `/public/tournaments`: Racegrounds Cup, Community Race Night and Hot Lap Challenge, register interest only.
- Website `/`, `/gift-cards`, `/tournaments`, `/membership`, `/account` answer. The home page shows Events / Tournaments and Gift cards, and no happy hour (only the page's search description still mentions it).
- Back office `/admin/gift-cards` and `/admin/members` answer (a made-up `/admin` page gives 404, so they are the new version).

**Still for the owner**

- Take gift cards **off sale** (Gift cards → Prices & postage) until printed cards are in stock, then print a sample and place one real order.
- Unpublish the three events if they shouldn't show yet; add photos.
- MyPost Business: tick "Set as default sender address".
