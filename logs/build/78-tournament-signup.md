# Step 78 — Tournament sign-up: full name, email, straight to payment (D133)

**Date:** 2026-12-18

**Done**

- `tournament-signup.tsx`: Full name + Email address (required, email checked), no phone, no tick-box, button "Register" / "Register & pay $X", terms line under it.

**Verified**

- Website type check and lint clean.
- `events-tournaments.spec.ts`: 8 passed, with `E2E_STRIPE=1` and `stripe listen`. New test: a guest gives name and email, presses "Register & pay $25.00", pays on Stripe's test page, comes back to "You're in", and the entry is confirmed in the database. The free sign-up test also checks that a bad email keeps the button off.
- Screen looked at.

**Live (2026-12-19, user approved):** pushed `525f868`; website only, no database change. The website answers after the push.
