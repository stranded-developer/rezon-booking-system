# Decisions 17 — 2026-11-09: free races left as they are

## D119 — Free play per tier stays as set in the back office; withdrawn change ✅ owner 2026-11-09

**Asked (2026-11-08):** "silver tier gives 2 free race per month gold is 4 free race per month and diamond is 8 free race per month". A change was built (commit 82a9ece) that set Silver / Gold / Diamond to 60 / 120 / 240 free minutes and had the back office ask in races of one 30-minute session.

**Then:** "revert it back to orignal 60 min per session right?", "basically revert the last change", "i dont want to change session times".

**Decision:** the change is reverted. The live tiers keep the free minutes the owner set in the back office (120 / 240 / 480 on 2026-11-08). The back office asks in minutes, as before. Session lengths are unchanged. The website still writes free play as "x FREE RACES PER MONTH", worked out as free minutes ÷ the 30-minute session (D97), so 120 minutes reads as 4.
