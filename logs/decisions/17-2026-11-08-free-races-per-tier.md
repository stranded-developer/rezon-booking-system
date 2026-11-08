# Decisions 17 — 2026-11-08: free races per tier

## D119 — Silver 2, Gold 4, Diamond 8 free races a month; the back office sets them in races ✅ owner 2026-11-08

**Asked:** "silver tier gives 2 free race per month gold is 4 free race per month and diamond is 8 free race per month, both on the website display and the backend/actual functionality"

**What was found:** the system already counts a free race as one 30-minute session, and the spec and the local seed already had 2 / 4 / 8 (60 / 120 / 240 free minutes). The **live** tiers were set to twice that: 120 / 240 / 480 minutes, so the website showed 4 / 8 / 16 races and members got that much free play. The back office asked for the number as "Free min/mo", in minutes, which makes this easy to mistype.

**Decision:**
- The live tiers go back to **60 / 120 / 240 free minutes a month** (2 / 4 / 8 races), by a migration (`20261108000100_free_races_per_tier.sql`). The roll-over cap stays 600 / 1200 / 2400 minutes (ten months).
- *Membership tiers* in the back office asks for **"Free races/mo"** and **"Roll-over cap (races)"**. It stores minutes, as before: races × the session length.
- Free play members already hold stays theirs. The new amount is what each monthly top-up adds from now on.
