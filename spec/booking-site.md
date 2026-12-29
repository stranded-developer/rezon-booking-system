# Booking Site — `raceground.vercel.app`

Public, mobile-first, with a **light look** (D59): light background, RACEGROUND wordmark and the lime flag accent. Every time is shown in **venue time (Sydney)** regardless of the visitor's device timezone. Every price is shown incl. GST.

## 1. Pages

| Route | Purpose |
|---|---|
| `/` | Venue intro, photos, address, phone, email and Instagram (all edited in the back office, D58), opening hours, rates, Events / Tournaments, membership teaser, "Book now". No happy hour here (D126) |
| `/book` | Timetable + booking flow |
| `/booking/[ref]` | Booking status / confirmation (access via signed link) |
| `/booking/[ref]/cancel` | Cancellation with refund preview (signed link) |
| `/membership` | Tiers, join. Joining online is account first: sign up → confirm email → log in → pay (D60). Guests booking a session never need an account. |
| `/login`, `/forgot-password`, `/reset-password` | Member auth |
| `/account` | Member: tier, status, renewal date, balance + ledger, QR, bookings, change tier, manage billing (Stripe Portal). A 12-month plan (D114) shows when its last payment covers until, and has no Cancel button. |
| `/tournaments`, `/tournaments/[slug]` | Events and tournaments, a page each: sign up, or register interest while details are to come (D127). **Signing up (D133):** a guest gives their full name and email (both required, no phone) and presses *Register* (free) or *Register & pay $X*, which goes straight to Stripe; the terms are accepted by registering (a line under the button, no tick-box). A logged-in member signs up in one press. `/tournaments/[ref]?token` is an entry |
| `/tournaments/winners` | Every winner, first names only (D128) |
| `/gift-cards` | Choose a session and quantity, address, postage from Australia Post, pay on Stripe (D121, D123). Add to cart scrolls on to the address form |
| `/gift-cards/[ref]` | The order's one link: on its way, then Australia Post's tracking once posted (D125) |
| `/terms`, `/privacy`, `/refund-policy` | Legal |

## 2. Availability

The timetable is a grid per resource type for a chosen date, with a column per **session start** (:00 and :30 for a 30-minute session) from open to close (D90).

**A start time is offered only if:**
- it is on the session grid of the venue's clock: minutes since midnight are a whole number of sessions, so :00 and :30 (D90)
- the date is within `max(today, bookings_open_from) … today + booking_window_days` (venue-local dates, inclusive; D110: before `bookings_open_from` → `not_open_yet`)
- `start ≥ now + online_cutoff_minutes`
- `start ≥ open_time` and `end ≤ close_time` on that date, and the day isn't closed
- no `held` (unexpired), `confirmed` or `arrived` booking overlaps on that resource
- no **closed time** (`booking_blocks`, D132) for that kind of thing overlaps it. A closed time shows as taken on every resource; the quote and the hold refuse it with `time_blocked`. It only stops online bookings: walk-ins and bookings already made are not affected.

**Walk-ins don't block online availability.** A walk-in has no end time, so staff get the POS alert and must wrap up the walk-in before the booking.

**Durations** are whole **sessions** (30 minutes, `venue_settings.session_minutes`) up to the time remaining until close: 30, 60, 90 … There is no maximum. 15 or 45 minutes can only be bought by walking in (D90, replacing D63's 15-minute steps).

**Longer simulator sessions (D118).** A package ticked *Customers can book it for longer online* (`experiences.extendable`; Single and Double Session at launch) also has **How long?**: from its own length in whole sessions, until the simulator's next booking or closing (for a group, what every simulator is free for). The request sends `durationMinutes` with `experienceKey`. The time is made of the type's extendable online packages: one of exactly that length if there is one, otherwise the longest first (`splitIntoPackages`), each priced at its own start time. Happy hour, member prices and a student price apply per package, and the quote's explanation has one line per package. A package that isn't extendable refuses any other length (422).

The customer picks a resource type, then a specific resource or "any available" (the API assigns the lowest-sorted free one).

## 3. Booking flow

```
1. Choose type → date → start → duration → (resource)
2. Details: name + (email or phone, at least one)
3. "Are you a member?"
     No  → optional referral code → apply → live quote
     Yes → log in (email + password)
           → member status must be active/cancelling, else "membership inactive" and continue as non-member
           → discount shown; if balance > 0: "Use free play? [0 … min(balance, duration)] min"
           → live quote
4. Review: full explanation (segments, discount, free minutes, total, GST) + policy summary + accept terms
5. "Pay" → API POST /bookings/hold
     - in one transaction: expire stale holds, insert booking `held` (exclusion constraint guards
       the slot), reserve referral use (count includes live holds), take free minutes (ledger `use`),
       hold_expires_at = now + 30 min + 10 min grace
     - if total > 0 → create Stripe Checkout (mode=payment, AUD, expires_at = hold_expires_at,
       customer_email prefilled if given) → redirect
     - if total = 0 → confirm immediately (step 6) without Stripe
6. Confirm (webhook checkout.session.completed, or immediate for $0), in one transaction:
     booking → confirmed; payment row; referral uses_count++ + redemption
7. Confirmation page + email with .ics invite, booking QR (rg:b:<ref>), cancel link
```

**Quote freshness.** The quote is recalculated on the server at hold time. If the price changed since the customer saw it (for example an admin edit), the customer is shown the new total before Stripe.

**Contact without email.** Stripe Checkout collects an email for the receipt, and that email is saved to the customer for the confirmation. A $0 booking with phone only shows the confirmation on screen only, and the page says so.

**Hold expiry.** On `checkout.session.expired`, or when a later hold finds it stale, the booking becomes `expired`, the slot frees up, free minutes are returned and any reserved referral use is released. A payment that arrives for an already expired hold is refunded in full.

### Referral code checks (server)

A gift card goes in the same box (D121): simulators only, one person, up to its length. A logged-in member can use one too, instead of their member price (D124).
- The code exists, is active, and is not past `valid_until`.
- `uses_count + live held reservations < max_uses`.
- The customer is not logged in as a member.

## 4. Cancellation and refund policy

Customers cancel through the signed link in their email.

| Cancelled by | When | Refund | Free minutes | Referral use |
|---|---|---|---|---|
| Customer | ≥ 24 h before start | 100% | Returned | Not restored |
| Customer | < 24 h before | Cancel not offered; no refund (D101, the owner's terms) | — | — |
| No-show | 15 min after start, marked at POS | None | Not returned | Not restored |
| Venue (fault, closure) | Any time | 100% | Returned | Not restored |

- Refunds go to the original card through the Stripe Refunds API. The amount is based on the **amount paid** (`total_cents`).
- Stripe keeps its processing fee on refunds.
- **Late arrival:** the session ends at the booked end time.
- **Overstay:** not charged. Staff are prompted to end the session when the booking time is up.
- A superadmin can issue any refund, full or partial, with a reason. It is audited.

## 5. Emails

| Email | When |
|---|---|
| Booking confirmation + .ics + booking QR + cancel link | On confirm |
| Reminder | Daily job (~09:00 Sydney) for every confirmed booking tomorrow (D54) |
| Cancellation + refund amount | On cancel |

## 6. API implementation notes (Phase 6b)

- **Times are sent as venue date + wall time** (`date`, `startTime`, `durationMinutes`), never device-local instants. A time that doesn't exist on a DST change day is refused.
- **Availability** returns, per session start (:00 and :30) from the cutoff to close: how many resources are free and the longest length on each (up to the next booking or close). Unexpired holds block; expired ones don't, even before cleanup.
- **"Any available"** tries resources in sort order and takes the first free one.
- **Checkout:** payment mode, AUD, **cards only** (so a completed checkout is always paid), Adaptive Pricing off, expires about 1 minute after the 30-minute hold time (Stripe's minimum). The database hold lasts 10 minutes longer.
- **Booking link token:** 32 random bytes; only its sha256 is stored. It is carried in the Checkout session metadata so the webhook can email the link.
- **Late payment:** if the hold is gone (or the amount differs) when `checkout.session.completed` arrives, the full payment is refunded through Stripe, audited, and the customer is emailed. Retries never refund twice (idempotency key per booking).
- **Customer cancel:** refund quote → Stripe refund (idempotency key per booking + amount; an earlier refund made for this cancel is reused) → `booking_cancel` with the refund id → email.
- **Emails** (console transport until Resend): confirmation with `.ics` invite, check-in code `rg:b:<ref>` and link; cancellation with refund amount; late-payment refund. **Booking alert to the venue** (D105): every confirmed online booking is emailed to `venue_settings.booking_alert_email` (back office; racegrounds@gmail.com) with the code, what, when, setup, paid, and the customer's name, email and phone. Empty = none.

## 7. Website implementation notes (Phase 6c)

- **`apps/booking`** (Next.js App Router, port 3000) reads only the public API. It never holds a secret and never computes a charge: every price on screen comes from `POST /public/quote`, and the API re-prices at hold time.
- **The look** (D88, replacing D76): the owner's mockup — lime on near-black with violet glows and bands, **Garet Heavy (850)** for headings, buttons and the small wide-spaced lime labels, **Garet Book (300)** for text (D93), sizes measured from the owner's video (D92: 14px text on a phone), the owner's RACEGROUNDS logo image (step 46; the same image heads the POS). The header is one inset bar with a menu on phones. The home page follows the mockup section by section, with the rig turning through the owner's seven renders. The name customers read is **Racegrounds** (D89). The whole site works at phone width.
- **Experience cards** (D98, home page and `/book`, one component): the owner's three mockups — near-black card, white name, the tagline in lime capitals, a length pill (or the badges: the first green, the rest grey), the price as **"FROM $29.00 · 30 min, normally $35.00"** (D112, D113, replacing D98's big normal price), then a violet **happy-hour box** with its price and hours (the cheapest promotional price that applies by itself), ticked lines, and a lime button with the experience's button text.
- **Happy hour shown where it sets the price** (D99): each start time in happy hour carries a violet **Happy hour** tag next to its spots left; in happy hour the summary and the pay step show a highlighted "Happy Hour price $29.00 ~~$35.00~~". Both come from the API (`slots[].happyHour`, `quote.happyHour`: name, price, normal price), which works them out with the pricing engine for a guest; a member's own cheaper price wins instead, and a price the customer asks for (student) is not happy hour.
- **Pick your game, track and car** (D80) only for bookings of 60 minutes or more (D111): a 30-minute session starts on what's set up. The API refuses a pick on anything shorter (`pickGameFromMinutes` in the config).
- **Groups on the simulators** (D106): for a simulator session the time step has "How many people?" (1 up to the number of simulators); only start times with that many free spots can be picked, and no simulator is chosen (they're given side by side). Price = per-person price × people (Happy Hour and a member's price for everyone; free play covers the member's own place; a referral comes off the total once), one payment, one booking code. The API holds a simulator each (`not_enough_spots` if they've gone), the database links them to the lead, and checking the lead in at the counter checks everyone in. Billiards stays one table per booking.
- **Arrive-early notice** (D100): on the pay step, above the terms box and the Pay button, a lime band in big capitals: "Please come 15 minutes before your booking time to choose cars, tracks and games" (the minutes are the back office's arrive-early setting, D85).
- **Home page** renders per request (`connection()`), so a change in the back office shows immediately. Photos come from Supabase Storage and are resized by Next.
- **Booking flow** on one page: type → day → start → length → (resource) → details → live quote → terms → pay. The chosen time, length and quote are keyed to the current choice, so a stale price can never be shown or paid.
- **Errors the customer can hit** are handled: the price changed (shows the new total and asks again), the slot was taken (reloads the timetable), a used-up or unknown referral code, no email or phone given.
- **After Stripe:** the success URL returns to `/booking/<ref>?token=…&paid=1`, which polls for up to a minute while the webhook confirms. The cancel URL returns with `&abandoned=1`, which releases the hold straight away.
- **The booking page and cancel page need the link token**; without it, or with a wrong one, they say "Booking not found".
- **Legal pages:** `/terms` is the owner's terms and conditions (D102, `apps/booking/src/lib/terms.ts` from `assets/brand/tnc.txt`), with the arrive-early minutes from the back office. The privacy page is still the draft below.

**Round of 2026-10-01 (D81–D87)**
- **Bottom bar** on every page, fixed to the bottom of the screen: *Book now* → `/book`, *Events* → `/tournaments`, *Explore* → the top of the home page, scrolling up if already there (D96). Under the booking panel and pop-up; the page is padded so the footer is never hidden.
- **Clothing** in the top bar after Contact → `/clothing`: a coming-soon banner and empty catalogue tiles until the collection is ready (D86).
- **Home page**: under the hero, the 2×2 tile grid and an "8 Simulators · Explore" bar; then **Book your event** (every tile → `/book`) in place of the four how-it-works steps; then **Types of driving** (not links). All from `site_tiles` (D87).
- **Membership page**: the owner's poster — "Membership / Promo price", each tier's card with the RG badge, "$48 / Month", the free races per month in heavy bold, written "x FREE RACES PER MONTH" (D97), with the price per race, the poster's lines, "% off next bookings", and a **Race price** block with the tier's flat member prices. Gold keeps "Most popular". The old "What you'd pay" table is gone (D84).
- **Before you arrive** (D85): arrive `arriveEarlyMinutes` early; the session starts and ends at the booked time and arriving late does not extend it; the spot is held `noShowHoldMinutes`. On Pay, the booking page, the terms and both emails.
- Experiences show their member price as "Gold member price" on the booking (D82).

**The Details step of the booking panel (D79, D80)**
- **"Are you a member?"** is asked first, before anything is filled in, to anyone not logged in. *Yes, log in* goes to `/login?next=/book?experience=<key>&date=<date>&time=<HH:MM>` (or `type=<key>` for something booked by the hour); after logging in the panel reopens **on Details at the same day and time**, now at member prices. If that time went in the meantime, it goes back to the times and says so. *No, continue as a guest* hides the question for the rest of the booking. The login page only follows a `next` that is a path on this site.
- **Which simulator:** the VR rigs are listed with the others, and the hint says they are the same price (D77).
- **"Would you like to pick your game, track and car?"** sits under "Any of these apply?" and above the name. Ticked, it shows three searchable dropdowns: Game, then Track and Car from that game only (empty until a game is chosen; changing the game clears them). All optional. The choice is shown on Pay as "Your setup", sent with the hold as ids, checked by the API and stored by name. It appears on the booking page, the confirmation email, the back office Bookings page and the till's Today's bookings. It never changes the price.

**Member area (6c-3)**
- Supabase Auth in the browser (email + password). The API is called with the member's token, and it decides everything: the site never assumes a discount.
- **Sign up → confirm email → log in.** The confirmation link signs the member in and lands on the account. A login before confirming is refused with "Please confirm your email first" (D56).
- **Forgot password** always answers the same way, so the form can't be used to find out who has an account.
- **The booking flow with a member logged in:** the tier and discount are shown, the referral field is hidden (they never combine), and free play is offered in whole sessions up to `min(balance, length booked)` (D90). **Free minutes are never spent unless the member picks an amount** — the default is none.
- A signed-in customer without an active membership books with their account details, and the API's `memberNotice` explains that member pricing doesn't apply.
- **Account page:** member number, status, renewal date, discount, free-play balance and history, the member QR (re-showable, D57, with "get a new code"), bookings with cancel, tier change, cancel/resume, and the Stripe Customer Portal for card and invoices. A venue-managed (complimentary) membership says to ask at the counter.
- **Joining online** (D60): pick a tier → account first → Stripe Checkout in subscription mode → back to the account, which shows the membership as soon as the webhook lands. The membership page offers two plans (D114, D116): **Monthly, until you cancel** (chosen unless they pick otherwise) and **12 months, paid monthly**, with the note "Same monthly price on both plans. If you don't choose the 12-month plan, your membership renews every month, with no end date, until you cancel." The account shows "Plan: Monthly — renews every month until you cancel" or the 12-month line. **Counter-only packages (D115)** are never listed or bookable online.

## 8. Legal pages content (drafted in Phase 7)

- **Terms:** the owner's text, RACEGROUNDS PTY LTD, ABN 64 700 493 723, 16 sections (D102). Section 3 (no refund inside 24 hours) is the policy in §4 above (D101); sections 4 and 12 use the arrive-early setting (15 minutes). The cancellation policy page sums up §4 and links to the terms.
- **Privacy policy:** name, email and phone collected. Payments are handled by Stripe, and no card data is stored.
