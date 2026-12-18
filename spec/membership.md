# Membership

## 1. Tiers

| Tier | Discount | Monthly (incl. GST) | Free play / month | Balance cap |
|---|---|---|---|---|
| Silver | 5% | $100 | 2 sessions (60 min) | 600 min |
| Gold | 10% | $200 | 4 sessions (120 min) | 1200 min |
| Diamond | 15% | $300 | 8 sessions (240 min) | 2400 min |

**Hours only (D131)** is a hidden fourth tier for someone given free hours without a membership: 0% off, $0, no monthly minutes. Only the back office can give it. It is never listed, sold or sent to Stripe. The receipt shows no discount line. Buying a tier later moves the same account to it, once paid, and keeps the hours.

A session is 30 minutes (D63). Free play is spent the way time is sold: a whole session then 15-minute steps on a booking, and 15-minute blocks at the counter.

All values are editable. Benefits are the discount and free play. There are **no booking privileges**: same 7-day window, same cutoff.

## 1b. How a membership is paid for

| Paid | How it works | Renews |
|---|---|---|
| **Online** (booking site or the counter's QR) | Stripe subscription, card kept by Stripe | Yes, monthly, with retries, until cancelled |
| **Online, 12-month plan** (the counter's QR or the website, D114/D116) | Stripe subscription at the same monthly price, card kept by Stripe | Monthly for **12 payments, then it stops by itself**. The member can't cancel it; staff can end it early in the back office |
| **At the counter** (D61) | Cash or card terminal at the till, 1/3/6/9/12 months at the tier's monthly price × months | **No** — it runs out |

**Monthly is the default (D116).** Wherever a plan is chosen (the till's *On their phone*, the website's membership page) monthly-until-cancelled is preselected, and the screen says that without the 12-month choice it renews every month with no end date. The back office labels each member *Monthly, until cancelled*, *12-month plan*, *Paid at the counter* (doesn't renew) or *Complimentary*.

**Why not the card terminal for a rolling membership?** The CommBank terminal isn't connected to Stripe and our system never sees the card, so nothing can charge it again next month. Anything that renews has to be paid with a card saved by Stripe: the customer types it once on their own phone from the counter's QR (D114).

**The 12-month plan (D114):** Stripe can't stop a member cancelling their card, so "12 months" means: 12 monthly charges, then it ends; no cancel button for the member, on our account page or in Stripe's portal; failed payments are handled as for any subscription (benefits pause, Stripe retries, then it ends). Mechanism: the Checkout puts `term_months: "12"` in the subscription's metadata; when the subscription is first synced, the API sets Stripe's `cancel_at` to the billing anchor + 12 months (the end of the 12th paid period) with no proration. `members.term_ends_at` records that date, and a `cancel_at` equal to it does **not** make the member `cancelling`. If staff end it early (cancel at period end) it is `cancelling` as usual; if they undo that, the 12-month end is put back.

A counter membership grants the free minutes for every month paid for at once (still capped), is recorded as a payment against the member on the open shift, and ends on its date: benefits stop, the balance freezes for 30 days and is then forfeited. Renewing early adds to the time already paid for. A membership billed through Stripe cannot be sold over the counter — it is changed in Stripe.

## 2. Stripe Billing setup

- **Per tier:** one Stripe Product, plus one monthly recurring AUD Price with tax behaviour **inclusive**.
- **Checkout Session** in `subscription` mode, used for both online and POS sign-ups. **Adaptive Pricing is disabled** so every customer pays the AUD price (a visitor abroad was otherwise shown and charged their local currency). The webhook refuses non-AUD membership invoices.
- **Customer Portal:** members can update their card, view invoices and cancel. Cancellation is set to **at period end**. A member on a 12-month plan gets a second portal configuration with **cancelling turned off** (D114). Plan switching is **disabled** in the portal; tier changes go through our app (§5).
- **Smart Retries** on, with Stripe's failed-payment emails on. After retries fail, Stripe **cancels the subscription**.
- **Invoices:** show business name and ABN, so each charge is a valid Tax Invoice (every tier is over $82.50).

## 3. State machine

```
pending ──checkout.session.completed──▶ active
active ──invoice.payment_failed──▶ past_due
past_due ──invoice.paid──▶ active
active ──customer.subscription.updated (cancel_at_period_end=true)──▶ cancelling
cancelling ──customer.subscription.updated (cancel_at_period_end=false)──▶ active
active | past_due | cancelling ──customer.subscription.deleted──▶ ended
ended ──new checkout within 30 days──▶ active   (balance restored — §4)
```

| Status | Discount | Use balance | QR at POS shows |
|---|---|---|---|
| pending | ❌ | ❌ | "Payment not completed" |
| active | ✅ | ✅ | ✅ name, tier, balance |
| past_due | ❌ | ❌ (frozen) | "Inactive — payment failed" |
| cancelling | ✅ until period end | ✅ | ✅ + "Ends {date}" |
| ended | ❌ | ❌ (frozen 30 days, then forfeited) | "Membership ended" |

## 4. Free-play balance

- **Ledger:** `member_balance_ledger`. Balance = sum of entries.
- **Grant:** on every `invoice.paid` for the subscription (first payment included). The allowance for that month is:
  ```
  grant = max(0, min(tier.monthly_free_minutes, tier.max_balance_minutes − balance))
  ```
  - It's idempotent: `stripe_invoice_id` is unique.
  - If the grant works out to 0 (already at the cap), no ledger row is written. The invoice counts as processed through its `stripe_events` row.
  - If `pending_tier_id` is set, the new tier is applied **before** the grant is calculated.
- **Use:** when an online booking is held (returned if the hold expires or is released), or at session close (POS).
  - The member chooses minutes, up to `min(balance, billed minutes)`.
  - Free minutes cover the **first** minutes of the session.
  - Written under a row lock on the member.
- **Return:** a customer cancellation ≥ 24h before start, or a venue cancellation at any time, returns the minutes used. A return may exceed the cap.
- **Adjust:** superadmin only, ± minutes with a reason. It is audited and may exceed the cap.
- **Forfeit:** a daily job finds members `ended` for more than `balance_forfeit_days` (30) with balance > 0 and writes `forfeit −balance`.
- **Rejoin within 30 days:** the existing member record is reactivated (same `member_no`, balance intact). After 30 days a rejoin keeps the same record, but the balance is 0.

## 5. Tier changes and cancellation

- **Upgrade/downgrade** (member account page, POS or back office):
  - On Stripe, update the subscription item price with `proration_behavior: none`, so the next invoice is at the new price.
  - Locally, set `pending_tier_id`. Until the next `invoice.paid`, the current tier's discount and allowance remain.
  - On `invoice.paid`, set `tier_id = pending_tier_id`, clear the pending tier, then grant.
- **Cancel:** set `cancel_at_period_end = true`. A member on a 12-month plan can't do this themselves (`fixed_term`); staff can (D114). Benefits continue until `current_period_end`, then the `customer.subscription.deleted` event moves the member to `ended`.
- **Tier price change by the admin:** see [back-office.md](./back-office.md#tier-price-change-flow). Existing members pay the new price from their next renewal and are emailed.

## 6. Identification

- **Online:** member login with **email + password** (Supabase Auth), with "Forgot password".
  - **Email confirmation is required** (D56).
  - On first use, a login is linked to the customer with the same email (any case), so counter-sold members and earlier guest bookings join the account. A new email gets a new customer.
  - Staff logins are refused on the booking site.
  - Counter-sold members get online access by signing up with the email they gave at the counter. The confirmation link signs them in and their membership is already there.
- **In venue:** a **member QR** containing `rg:m:<token>` (D57).
  - The token is `HMAC-SHA256(QR_TOKEN_SECRET, member id + qr_version)`, base64url. Only its sha256 is stored, and `qr_version` moves on whenever the hash changes.
  - It is shown on the member account page; an active member without a card gets one when the page loads. The cashier's **Print card** prints that same QR.
  - **Reissue** (member or superadmin) moves to the next version and every older QR stops working immediately.
- **POS fallback:** search the member by phone or email.

## 7. Webhooks handled by the API (`POST /webhooks/stripe`)

- The signature is verified.
- **Idempotency:** the event id is inserted into `stripe_events` first. A duplicate returns 200 and does nothing.
- Events are processed in a transaction. **Out-of-order safety:** state is re-read from the Stripe subscription object rather than trusting event order.

| Event | Action |
|---|---|
| `checkout.session.completed` (mode=subscription) | link customer + subscription, `active`, issue QR, send welcome email |
| `checkout.session.completed` (mode=payment) | confirm booking (see booking-site.md) |
| `checkout.session.expired` | expire booking hold |
| `invoice.paid` | apply pending tier → `active` → set `current_period_end` → grant minutes |
| `invoice.payment_failed` | `past_due` |
| `customer.subscription.updated` | sync `cancel_at_period_end` → `cancelling`/`active`, sync period end |
| `customer.subscription.deleted` | `ended`, `ended_at = now()` |
| `charge.refunded` | reconcile refund rows for Stripe-initiated refunds |

## 8. Implementation notes (Phase 5)

- **Catalog sync:** one Stripe Product per tier with a fixed id `rg_tier_<uuid>`, and a monthly AUD price with `tax_behavior: inclusive`, found by lookup key `rg_tier_<uuid>_<cents>`. Re-running creates nothing. Superadmins run it with **Sync with Stripe** on the tiers page. A tier price change syncs automatically and moves billed members to the new price with no proration.
- **Webhook events handled:**
  - `checkout.session.completed`
  - `invoice.paid`
  - `invoice.payment_failed`
  - `customer.subscription.created|updated|deleted`
- **Webhook processing:** every subscription is re-read from Stripe before being applied, so events can arrive in any order.
- **Counter card:** after activation the cashier can print the member's **first** card. Replacements are a back office reissue.
- **Emails** go through the console transport with `email_log` until Resend is set up.

## 9. Emails

- Welcome (set password + QR)
- Payment failed (in addition to Stripe's email: explains that benefits are paused)
- Membership ending / ended
- Price change notice
- QR reissued
