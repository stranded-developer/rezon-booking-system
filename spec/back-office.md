# Back Office (inside the POS app, superadmin only)

**Every save** is validated by the API with the `packages/pricing` validators, then written together with an `audit_log` row (before/after):
- **Config tables** (venue settings, opening hours, resource types, resources, rate bands, happy hours, tiers, tier prices, referral codes, **experiences, experience promos, tournaments, site events**) are audited by a **database trigger in the same transaction**. The API sends the operator as `x-rg-actor` and an optional reason as `x-rg-reason-b64`. An update that changes nothing, or only bumps a referral code's use count, is not audited.
- **Member, refund and price actions** are single-transaction database functions that write their own audit rows.

The back office lives in the POS app under `/admin` and needs a superadmin operator. Retired rates and happy hours are hidden unless "Show retired" is on.

**Every price field** is labelled **"incl. GST"** and shows `GST $x.xx` (price ÷ 11) beside it.

## Screens

| Screen | Capabilities |
|---|---|
| **Resources** | Add/rename/deactivate resource types and resources. Per type: base hourly rate, minimum minutes. |
| **Rate bands** | Optional day/time overrides per resource type. Overlaps are rejected. |
| **Happy hours** | Name, resource types (or all), days, start/end, % off, on/off, **Edit** (D117). Overlaps on shared types/days are rejected. The same card lists **every package's automatic promotional price** (days, time, price, Edit). Editing one can give every package's price of the same name the same days and times (ticked by default), each keeping its own price (D117). |
| **Experiences** (D65, D66) | A named package: short code, name, what it runs on, fixed length (a whole number of sessions), flat price, tagline, bullet points, badges, button text (D98), on/off, and **where it's sold (D115): on the website, at the counter as a walk-in package paid up front, or both**, and **"Customers can book it for longer online" (D118)**. Per experience, any number of **promotional prices**: name, days, start/end, flat price, and whether the customer has to ask for it. **Overlaps are allowed on purpose** — the cheapest matching price wins — so nothing rejects them. |
| **Events & tournaments** (D68, D75, D127, D128) | Name, blurb, when it starts (venue time), spots, entry fee, publish/unpublish. Shows how many are signed up and how many spots are left, and lists who is in with their contact details. Spots cannot be cut below the number already signed up. **Add someone at the counter:** the server works the amount out from the tournament's own fee (with a member's discount), and staff choose cash, card terminal or no charge. Money goes on the open till and into the day's takings; "no charge" needs no till. Audited either way. Also: event or tournament, the page's text and photo, date or fee "to be announced" with an interest list (CSV), and the **winners** (place, first name, prize, photo). |
| **Member prices** (Experiences, D82) | Per experience, each tier's flat price. Empty means that tier's percentage off. A member pays the cheaper of this and any promotional price, never both. Audited. |
| **Home page tiles** (D87) | Three sections — under the hero, Book your event, Types of driving. Per tile: title, image (JPEG/PNG/WebP up to 5 MB, checked from its contents; replacing or removing one deletes the old file), order, on/off, delete; add a tile to a section. |
| **Games, tracks & cars** (D80) | Per game: name, what it's offered on (the simulators), order, on/off, and its **tracks** and **cars** as lists, one per line, in the order the website shows them. Saving a list makes it exactly what was sent: a name left out is removed, a repeated name is kept once. Bookings keep the names they were made with. All changes audited. |
| **What's on** (D69) | The website's pop-up and banner: title, a highlight line, a description, a button (label and link, both or neither), the dates to show between, whether it appears as a pop-up, a banner or both, on/off. |
| **Opening hours** | Per day: open/close or closed. |
| **Booking rules** | Booking window days (92 at launch, D104), online cutoff minutes, no-show hold, **arrive early** (D85), hold TTL, walk-in last-open minutes, **booking alerts to** (an email address for every confirmed online booking, D105), **bookings open from** (the first bookable date, D110). |
| **Membership tiers** | Name, discount %, monthly price, monthly free minutes, balance cap. Price change flow below. |
| **Members** | Search; view tier, status, period end and balance ledger. Actions: manual balance adjustment (±minutes, reason), reissue QR (revokes old; the new code is shown once for printing), **add a complimentary member** (no billing, reason required, optional end date, optional hours to start with). Its tier can be **No membership (hours only)** (D131): free hours, with no discount and no monthly free time. Tier change and cancel-at-period-end arrive with Stripe (Phase 5). |
| **Referral codes** | Generate (auto 6-char) or bulk generate N. Fields: type (% or $), value (a % code can be up to 100%, D120), max uses, optional expiry. Live usage `uses_count / max_uses`. Deactivate. Redemption list. **Bulk:** up to 1000 at once, exported as CSV (D129); the same form makes blank gift cards. Filter and search. |
| **Gift cards** (D121–D125, D136) | **To post:** copy the address, make the label on MyPost Business, scan the cards, scan the label; this starts the cards that aren't on yet, emails the customer the codes and points their link at Australia Post. **All orders:** correct a tracking number, refund an order not yet posted. **Prices & postage:** per card, a typed price or "follow the race session price", on/off sale; sender postcode and fallback postage. **By hand (D136):** Referral codes → Edit → Switch on, or the till's Gift card button; a reason is required and logged. |
| **Staff** | Add cashier/superadmin, set/reset PIN, deactivate. A superadmin can't deactivate themselves if they are the last active superadmin. |
| **Business details** (Venue & hours) | Business name, ABN (shown on receipts / tax invoices), variance threshold. |
| **Closed to online booking** (Venue & hours, D132) | One date or every week on a day (optional from/until dates), a time range (up to 24:00), everything or one kind (simulators, billiards), and a note for staff. Listed with how many bookings already made fall inside it (they are kept); remove to open the time again. The counter is not affected. Audited. |
| **Booking website** (Venue & hours, D58) | Address, phone, contact email, Instagram link and a short intro for the home page; an empty field is hidden. **Photos:** upload (JPEG/PNG/WebP up to 5 MB, file type checked from its contents), caption, reorder, remove; at most 12. All changes audited. |
| **Sales** | A day's closed and voided sessions: receipt reprint, **partial refund** (cash/card, reason, needs an open till), void (full refund of what's left, free minutes returned). |
| **Bookings** | Search, view, cancel with refund (policy amount pre-filled, override allowed with reason). Arrives with the booking site (Phase 6). A group (D106) shows as its lead ("Group of 3 · pays for all", cancelling it cancels everyone) and one row per other simulator ("With group ABC234", changed through the lead). **Move to another time** (D137): a confirmed booking keeps its code, link, length and payment, and its old time is free again; a group moves together; the customer is emailed. |
| **Shifts** | List, flagged shifts, shift report. |
| **Reports** | See below. |
| **Audit log** | Filter by actor, entity, action, date. Read-only. |

## Tier price change flow

1. The superadmin enters the new monthly price and confirms. The screen shows: "N active members will pay $X from their next renewal. They will be emailed."
2. The API creates a new Stripe Price, stores it in `tier_prices` and sets it as the tier's current price.
3. For each active/cancelling subscription on the tier, the API updates the subscription item to the new price with `proration_behavior: none`. This is a batched job that is safe to re-run. *(Until Stripe is connected, the local price and `tier_prices` history are updated and the API returns `stripeSyncPending: true`.)*
4. A **price change email** goes to each affected member, stating the new price and the renewal date it starts from.
5. New sign-ups use the new price immediately.

## Reports (Phase 7)

**Filters:** date range, resource type, resource. **Output:** on screen, plus CSV export.

**Revenue**
- revenue by day, resource type and resource
- tender split
- refunds

**Discounts**
- discounts by type: happy hour, membership (per tier), referral (per code), override

**Usage**
- utilisation %: billed minutes ÷ open minutes, per resource
- bookings: count, no-show rate, cancellations and refund amounts

**Membership**
- active members per tier, new, cancelled, past due
- monthly recurring revenue

**Free play**
- minutes granted / used / forfeited
- **outstanding balance liability** (total minutes held × average rate)

**Staff**
- shift summaries and variances
