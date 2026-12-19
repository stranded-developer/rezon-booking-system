# POS — `raceground-pos.vercel.app`

Runs in Chrome on a laptop or desktop at the counter, with a USB 2D QR scanner and a 4G failover router. It is online-only.

## 1. Device login and staff switching

- **Device login:** a staff member signs in with email + password (Supabase Auth). The device stays signed in.
- **Operator:** every action is attributed to the current **operator**, chosen on a lock screen by tapping your name and entering a **4-digit PIN**.
  - The operator switches back to the lock screen after **1 hour idle** (D94) or on "Lock".
  - PINs are verified by the API. 5 wrong attempts lock that staff PIN for 5 minutes (`pin_locked_until`), and the lockout is audited.
- **Back office screens** require an operator with role `superadmin`.

## 2. Shifts (one shared till — D46)

- **One till:** at most **one open shift venue-wide**. Any PIN-signed-in operator can take payments on it, and each payment records its staff member. Opener and closer are both recorded.
- **No shift, no payments.** Someone must **open the shift** (declare opening float) before any cash or card payment. A $0 close (free play or prepaid booking) doesn't need a shift.
- The shift can't be closed while any session is open.
- **During the shift:** cash sales and refunds create `cash_movements` automatically. Paid-in and paid-out need a reason.
- **Close shift** shows:
  - **Expected cash** = float + cash sales − cash refunds + paid-in − paid-out. Staff enter the **counted cash**.
  - The **POS card total**. Staff enter the **CommBank terminal end-of-day total**.
  - The variance for each. If either is over `cash_variance_threshold_cents`, the shift is **flagged** for superadmin review.
- **Shift report** (printable and emailable):
  - session count and gross
  - discounts, split by happy hour / membership / referral / override
  - free minutes used
  - tender split and both variances

## 3. Floor view

A grid of resource tiles grouped by type. Each tile shows:
- **State:** Free · In use (walk-in) · In use (booking) · Booked soon · Overdue
- **Running timer** from `opened_at`, computed on the client using a server-corrected clock. The floor refreshes every **10 s** by polling (passive requests). Supabase Realtime can replace polling later if more than one terminal is used.
- **Live running price:** the pricing engine runs in the browser with base rates and happy hour only. It's an estimate; the API computes the real charge at close.
- **Next booking:** "Next booking 16:00 · Jane S."
- **Alerts:**
  - 10 min before a booking starts on a tile with a walk-in running
  - at `close − 15 min` and at close for any open session
  - a booked session running past its end time (**Overdue**)

## 4. Sessions

### Open a walk-in
- **Blocked when:**
  - the resource already has an open session (DB unique index)
  - `now > close_time − walkin_last_open_minutes`
  - the venue is closed today
- **Warning (not blocking):** a booking starts on this resource within 60 minutes. The dialog shows "Free until 16:00".

### Open a walk-in package (D115)
- A free table's dialog offers **Open time (pay at the end)** — the walk-in above — or one of the **packages** sold at the counter for that kind of table (e.g. 30 min / 1 hour / 2 hours), each set in the back office (Experiences, "At the counter").
- **Paid now, before the table starts:** priced exactly as online (`priceExperience`): promotional prices such as Happy Hour (cheapest wins, by the time it starts), prices the customer asks for (student), a member's flat price or percentage, free play in **whole sessions**, or a referral code. Cash or card terminal, on the open till. The API refuses the sale if the price changed since the till showed it (`quote_changed`).
- **Refused when:** any walk-in would be; it would run **past closing time**; a booking (held, confirmed or arrived) on that table starts before it would end.
- The tile shows "<package> until 17:00". At the end the **time-up pop-up** appears (as for a booking) and **closing takes nothing more**, however late (D48). Closing early refunds nothing.
- A receipt is printed at payment. **Void** (superadmin) refunds what was paid and returns the free play.
- **Or paid at the end (D116):** the package screen has **Pay now / Pay at the end**. Paid at the end, the table starts at once with the package's end time (same refusals as above) and no money or receipt. The tile shows "<package> until 17:00 ≈ $list price" and the dialog "(pay at the end)". **Close & pay** charges the package's price **at its start time** (so Happy Hour counts if it started in Happy Hour), with the member card, free play (whole sessions, up to the package's length), a student price or a referral code given then, plus the usual price override. Running over still costs nothing more. Void refunds nothing (nothing was paid).

### Open from a booking (arrival handoff)
- **Today's bookings** list: search by ref, name, email or phone, or scan the booking QR (`rg:b:<ref>`).
- **Mark arrived** → a session opens with `kind = booking` and `booking_id` set. It is **already paid**, so closing charges nothing unless there's an overstay.
- **Late arrival:** the session still ends at the booked end.
- **No-show:** available once `now ≥ start + no_show_hold_minutes`. Marks the booking `no_show` and frees the resource. No refund.

### Close a session
1. **Customer identification** (optional, one only):
   - **Scan member QR** (`rg:m:<token>`), or search a member by phone or email. The POS shows name, tier, status and balance.
     - The **cashier must confirm the member's name** with the customer.
     - If the member is not `active`, the POS shows "Inactive — payment failed" or "Membership ended" and gives no discount or balance.
   - **Or enter/scan a referral code or gift card** (`rg:r:<code>`). This field is hidden once a member is attached, and the member field is hidden once a code is applied. Either can be cleared, which is audited.
2. **Use free play?** Shown if a member has balance: "Use up to N min" (defaults to the maximum usable).
3. The **engine quotes** the total and the POS shows the full explanation. The quote **freezes the close time** (D47).
   - Payment must be completed within **2 minutes**, otherwise the POS re-quotes.
   - The POS sends the total it displayed, and the API refuses the close (`quote_changed`) if the total is now different.
4. **Manual override** (optional): new amount + reason.
   - A cashier also needs a **superadmin PIN** on the same screen.
   - Writes `price_overrides` and `audit_log`.
5. **Tender:** Cash (enter amount given → change shown) · Card (CommBank terminal, optional terminal receipt no.) · Free (total $0).
6. **Commit (API, single DB transaction):**
   - close the session and save `pricing_snapshot`
   - write the payment
   - write the ledger `use` entry
   - increment the referral use (with row lock) and write the redemption
   - write the cash movement and the audit entry
7. **Receipt:** print (browser print, 80 mm layout) and/or email.
   - Shows the explanation, GST, business name and ABN.
   - Receipts over $82.50 are titled **"Tax Invoice"**.

### Booking time is up (no overstay charge — D48 revised)
- Booked sessions are prepaid. Closing one records **nothing to pay**, however late. Member discounts, referral codes and free play only apply to walk-ins.
- When a booking's end time passes, the floor shows a **time-up pop-up** for that table ("Booking ended at 17:00 (5 min ago). Ask the customer to finish and close the table.") with **Close table** and **Remind me in 2 min**. The same pop-up appears for any table still open after closing time. The tile shows **Overdue** until it's closed.

### Void
Superadmin only, with a reason. It is audited. If a payment was taken, a refund is required.

## 5. Selling a membership at the counter

The cashier chooses how the customer pays: **on their phone** (a Stripe subscription that renews) or **at the counter** (cash or card terminal, which runs out).

### 5a. On their phone — a subscription

1. Enter customer name + email (+ phone), pick a tier and a plan: **monthly until cancelled**, or **12 months, paid monthly** (12 payments then it stops; the member can't cancel it — D114).
2. The API creates a Stripe Checkout Session (subscription mode) linked to that customer.
3. The **POS shows a QR** code of the Checkout URL. The customer scans it with their phone and pays there.
4. The POS polls the member's status and shows **"Active ✓"** when the webhook lands.
5. The customer receives the welcome email: a set-password link and their member QR.

### 5b. At the counter — paid up front (D61)

1. Pick a tier, the number of months (**1, 3, 6, 9 or 12**) and cash or card terminal. The price is the tier's monthly price × the months and cannot be edited.
2. Enter a name and an email **or** phone, or sell to an existing member.
3. Taking the payment does all of it in one go: the membership period, the money on the open till (cash also goes in the drawer), the free minutes for every month paid for (capped by the tier), and the member card.
4. **Nothing renews.** The screen says so and shows the date it runs until. Selling again before that date adds to the time already paid for.
5. Needs an open till. A membership already billed through Stripe can't be sold this way; it is changed in Stripe.

When the period ends, the daily job marks the membership ended; the counter treats it as inactive from the exact moment it lapses. The balance then freezes for 30 days and is forfeited, as with any ended membership.

## 6. Refunds at the POS

Superadmin only.
- **Cash or terminal payments:** the refund is recorded and staff refund on the terminal or from the drawer.
- **Stripe payments:** the refund is made through the Stripe API.

All refunds need a reason and are audited.

## Gift card button (D136)

Any staff member can look up a card by scanning or typing it, and switch on a blank one with a reason (logged with their name). It takes no payment.
