# Data Model — Supabase Postgres

Conventions:
- Primary keys are `uuid` unless noted.
- All instants are `timestamptz` (stored in UTC).
- Wall-clock times are `time`, local to `venue_settings.timezone`.
- Money is `integer` cents, and percentages are `integer` basis points.
- Every table has `created_at timestamptz default now()`. Mutable config tables also have `updated_at`.
- Soft-delete uses `active boolean`. Rows referenced by money records are never hard-deleted.

## Venue configuration

```
venue_settings            -- single row (id = 1)
  timezone                 text      'Australia/Sydney'
  business_name            text      null until provided
  abn                      text      null until provided
  booking_window_days      int       92 (about 3 months, D104; back office up to 365)
  bookings_open_from       date null '2026-11-07': the first date that can be booked online (D110); null = from today
  booking_alert_email      text null 'racegrounds@gmail.com': every confirmed online booking is emailed here (D105)
  online_cutoff_minutes    int       30
  no_show_hold_minutes     int       15
  hold_ttl_minutes         int       30     -- matches Stripe Checkout minimum expiry
  walkin_last_open_minutes int       15     -- no walk-in opens within 15 min of close
  cash_variance_threshold_cents int  2000
  balance_forfeit_days     int       30
  address                  text      null   -- booking site home page (D58), ≤ 300 chars
  phone                    text      null   -- '+61 2 9000 0000' style
  contact_email            citext    null
  intro                    text      null   -- ≤ 1000 chars
  instagram_url            text      null   -- https://(www.)instagram.com/<name> only

venue_photos                         -- booking site photos (D58), at most 12 (API)
  storage_path  text unique        '<uuid>.jpg|png|webp' in the public Storage bucket `venue-photos`
  caption       text null          ≤ 200 chars
  sort          int

opening_hours
  day_of_week   smallint  1..7 (ISO), unique
  open_time     time
  close_time    time      check (close_time > open_time)
  closed        boolean   default false

booking_blocks                    -- times closed to online booking (D132)
  resource_type_id → resource_types null   -- null = everything
  on_date      date null          -- one day, or …
  day_of_week  smallint null 1..7 -- … every week (exactly one of the two)
  from_date, until_date date null -- every week only; null = no limit
  start_time, end_time  time      -- end > start, may be 24:00
  note         text ≤ 200
```
Checked by a `before insert` trigger on `bookings` (status `held`, i.e. every online booking) → `RG:time_blocked`. `booking_blocks_on(type, date)` gives the API a day's blocks; `booking_block_clashes()` counts upcoming bookings inside each. Service role only.

## Resources and rates

```
resource_types
  key            text unique     'billiard' | 'sim'   ('vr' exists switched off: its rigs became sims, D77)
  name           text            'Billiard Table'
  base_rate_cents int  check ≥ 0
  min_minutes    int   check > 0
  sort, active

resources
  resource_type_id → resource_types
  label          text            'Table 1', unique per type
  sort, active

rate_bands                        -- optional overrides of base rate (none at launch)
  resource_type_id → resource_types
  days_of_week   smallint[]      values 1..7
  start_time, end_time           check (end_time > start_time)
  rate_cents     int check ≥ 0
  active

happy_hours
  name           text
  resource_type_ids uuid[] null   -- null = all types
  days_of_week   smallint[]
  start_time, end_time
  discount_bp    int check (discount_bp > 0 and discount_bp < 10000)
  active
```
Overlap rules for rate bands and happy hours are enforced by the API using `packages/pricing` validators. Array overlaps are awkward as DB constraints.

### Experiences (D65, D66)

An **experience** is a named package with a fixed length and a flat price, sold instead of a length of time. Online, simulators (VR rigs included, D77) are sold this way and billiards keeps the hourly rate. **At the counter (D115)** any experience marked `at_counter` is a **walk-in package**, paid up front; a walk-in can still be open time, charged by the hour at the end.

```
experiences
  key              text unique      'quick_race' | 'leaderboard_challenge' | 'double_race'
  resource_type_id → resource_types
  name             text             'Quick Race'
  tagline          text null        'Your first lap starts here.' (printed in capitals)
  bullets          text[]           the lines on the card
  badges           text[]           'Most popular', 'Save over 20%'
  button_label     text null        'Book your first race'; null = 'Book <name>' (D98)
  minutes          int  check (> 0 and minutes % 15 = 0)
  price_cents      int  check ≥ 0   -- flat, for the whole experience, incl. GST
  sort, active
  online           boolean default true   -- listed and bookable on the website
  at_counter       boolean default true   -- sold at the counter as a walk-in package, paid up front (D115)
  extendable       boolean default false  -- can be booked online for longer, made of the type's extendable packages (D118)

experience_promos                    -- flat promotional prices; the cheapest match wins
  experience_id  → experiences (on delete cascade)
  name           text              'Happy Hour' | 'Student'
  days_of_week   smallint[]        values 1..7
  start_time, end_time             check (end_time > start_time); '24:00' allowed as an end
  price_cents    int check ≥ 0
  claimed        boolean           true = only applies if the customer asks for it
  sort, active
```

### Member prices (D82)

```
experience_member_prices             -- a tier's flat price for an experience
  experience_id → experiences (on delete cascade)
  tier_id       → membership_tiers (on delete cascade)
  price_cents   int check ≥ 0
  unique (experience_id, tier_id)
```
Never combined with a promotional price: the member pays the cheapest single price (pricing.md §9.2). An experience with no row for a tier falls back to the tier's percentage off the list price. Public read (the membership page shows them), audited. The launch values live in `private.seed_launch_member_prices()`.

### Home page tiles (D87)

```
site_tiles
  section     text check in ('highlights', 'events', 'driving')
  title       text
  image_path  text null               -- in the `venue-photos` bucket, under tiles/
  sort, active
```
Anyone reads what is on; only the API writes; audited. A tile without an image shows a placeholder.

### Games, tracks and cars (D80)

What a customer can ask to drive when booking a simulator. **A preference for staff, never a price.** Edited in the back office; audited like every other configuration table.

```
games
  resource_type_id → resource_types   what it is offered on (the simulators)
  name             text                unique per resource type
  sort, active

game_tracks / game_cars                one list each per game
  game_id  → games (on delete cascade)
  name     text                        unique per game
  sort, active
```

A game can list **up to 1000 tracks and up to 1000 cars** (D95). The limit is the API's (the back office sends the whole list on each save); the database has none.

`private.seed_launch_games()` holds the launch list in one place: the migration calls it for a venue that already exists, `seed.sql` for a fresh install. It does nothing if the venue already has games.

**Overlap is allowed on `experience_promos`, on purpose.** The cheapest matching price wins, so an overlap is how "the student price is not included in Happy Hour" is expressed. There is no validator rejecting it.

## People

```
staff
  auth_user_id   uuid unique → auth.users
  display_name   text
  role           text check in ('superadmin','cashier')
  pin_hash       text            -- scrypt (N=16384, r=8, p=1, 16-byte salt) of the 4-digit PIN
  pin_failed_count int, pin_locked_until timestamptz
  active

customers                          -- guests and members
  auth_user_id   uuid null unique → auth.users   -- only members have logins
  name           text
  email          citext null
  phone          text null
  check (email is not null or phone is not null)
  stripe_customer_id text null unique
```

## Membership

```
membership_tiers
  name                 text unique       'Silver' | 'Gold' | 'Diamond'
  discount_bp          int check 0 ≤ x < 10000
  monthly_price_cents  int check ≥ 0      -- incl. GST
  monthly_free_minutes int check ≥ 0
  max_balance_minutes  int check ≥ 0
  perks                text[]            -- listed on the site, not enforced (D67)
  monthly_free_tournaments int check ≥ 0 -- Diamond 1, the others 0 (D68, D84)
  hours_only           bool               -- the one hidden "Hours only" tier; everything else on it must be 0 (D131)
  stripe_product_id    text
  stripe_price_id      text               -- current price; old prices kept in tier_prices
  sort, active

tier_prices                                -- history, one row per Stripe Price
  tier_id → membership_tiers
  amount_cents, stripe_price_id unique, effective_from timestamptz

members
  customer_id      → customers unique
  member_no        text unique            'RG-000123'
  tier_id          → membership_tiers
  pending_tier_id  → membership_tiers null  -- applied on next invoice.paid
  status           text check in ('pending','active','past_due','cancelling','ended')
  qr_token_hash    text unique            -- sha256 of the random token; token never stored
  current_period_end timestamptz null
  term_ends_at     timestamptz null       -- a 12-month Stripe plan stops here after its last payment (D114); null = rolling
  ended_at         timestamptz null
  stripe_subscription_id text unique null

member_balance_ledger
  member_id        → members
  delta_minutes    int  (≠ 0)
  kind             text check in ('grant','use','return','adjust','forfeit')
  booking_id       → bookings null
  session_id       → sessions null
  stripe_invoice_id text null unique       -- idempotent monthly grants
  actor_staff_id   → staff null
  reason           text null               -- required for 'adjust'
```
Balance = `sum(delta_minutes)` per member. Balance writes lock the member row (`select … for update`) to prevent double-spend.

## Referral codes

```
referral_codes
  code            citext unique  -- 6 chars from 23456789ABCDEFGHJKMNPQRSTUVWXYZ
  discount_type   text check in ('percent','fixed')
  discount_value  int            -- bp if percent (0<x≤10000, D120), cents if fixed (>0)
  max_uses        int check > 0
  uses_count      int default 0, check (uses_count <= max_uses)
  valid_until     timestamptz null
  active, created_by → staff
  kind            text check in ('referral','gift_card')      -- D121
  gift_product_id, gift_minutes, gift_order_id, activated_at, activated_by   -- gift cards only; blank until posted or switched on by hand (D136)

referral_redemptions
  code_id → referral_codes
  booking_id → bookings null, session_id → sessions null
  check (num_nonnulls(booking_id, session_id) = 1)
  discount_cents int
```

### Gift cards (D121–D125)

```
gift_card_products
  resource_type_id, name, minutes, price_cents, active, sort
  follow_session_price boolean      -- true: the website's price for that length; false: price_cents (D122)

gift_card_orders
  ref, status      'held' | 'paid' | 'posted' | 'cancelled' | 'expired'
  buyer name/email/phone, recipient name and address
  items_cents, shipping_cents, shipping_source ('auspost'|'fallback'), total_cents, gst_cents
  token_hash, Stripe ids, tracking_number, posted_at/by, cancelled_at/by/reason

gift_card_order_items   order_id, product_id, name, minutes, quantity, unit_price_cents   -- append only
venue_settings          + gift_sender_postcode, gift_fallback_shipping_cents (D123)
```

- A gift card is a `referral_codes` row: 100% off, one use, inactive until `gift_order_post` packs it into a paid order or `gift_card_switch_on` switches it on by hand (D136, reason logged); then valid until its own date, or 3 years without one.
- Triggers on `bookings` and `sessions` allow a card only on its resource type, for one person, up to its minutes, and give it back when the booking is cancelled or the session voided.
- `gift_order_create / attach_checkout / confirm / release / post / set_tracking / cancel` are service role only. A payment that arrives after the checkout expired still makes the order.

## Bookings and sessions

```
bookings
  ref              text unique       6-char, same alphabet as referral codes
  resource_id      → resources
  customer_id      → customers
  member_id        → members null
  period           tstzrange         [start, end)
  status           text check in ('held','confirmed','arrived','completed','cancelled','no_show','expired')
  hold_expires_at  timestamptz null
  free_minutes_used int default 0
  referral_code_id → referral_codes null
  pricing_snapshot jsonb             -- full engine output at time of payment
  total_cents, gst_cents
  stripe_checkout_session_id text unique null
  stripe_payment_intent_id   text unique null
  cancel_token_hash text             -- for the email cancel link
  cancelled_at, cancelled_by_staff_id, cancel_reason, refund_cents
  experience_id    → experiences null -- set when sold as an experience (D65)
  sim_setup        jsonb null        -- {game, track?, car?} by name at booking time (D80);
                                     --   the API checks it against the lists, the hold stores it
  party_size       int 1..20 default 1 -- people on the lead booking, each on their own simulator (D106)
  group_lead_id    → bookings null   -- on a linked booking: the group's lead. A linked booking has no price,
                                     --   payment, member, referral or free play; it follows the lead's status
                                     --   (trigger) and can't be confirmed or cancelled on its own (part_of_group)

  EXCLUDE USING gist (resource_id WITH =, period WITH &&)
    WHERE (status IN ('held','confirmed','arrived'))
```
Before creating a hold, the same transaction marks any `held` rows with `hold_expires_at < now` as `expired` and returns their free minutes. A cron job isn't needed for correctness.

- `hold_expires_at` = now + `hold_ttl_minutes` + **10 min grace**. Stripe Checkout expires at about now + `hold_ttl_minutes`, so a last-second payment still finds its hold.
- Free minutes are taken (ledger `use` with `booking_id`) **when the hold is made**, so two open holds can't spend the same minutes. They are returned when the hold expires or is released.
- Trigger `referral_codes_guard_reservations`: when a use is added (POS close or booking confirmation), uses + unexpired holds with that code may not exceed `max_uses`, so a walk-in can't take a use an online customer is paying for.

```
sessions
  resource_id      → resources
  booking_id       → bookings null
  kind             text check in ('walk_in','booking','overstay')
  opened_at, closed_at null
  opened_by, closed_by → staff
  status           text check in ('open','closed','voided')
  member_id → members null, referral_code_id → referral_codes null
  free_minutes_used int default 0
  pricing_snapshot jsonb, total_cents, gst_cents
  experience_id    → experiences null   -- a walk-in package, paid when opened (D115)
  package_ends_at  timestamptz null     -- set with experience_id; after opened_at; walk-ins only
  package_pay_at_end boolean default false -- the package is charged when it closes (D116); only with experience_id
  closed_in_shift_id → shifts null   -- the till open when it was closed (per-shift reporting)
  void_reason

  UNIQUE (resource_id) WHERE status = 'open'
```

### Tournaments (D68)

```
tournaments
  name            text
  blurb           text null
  starts_at       timestamptz
  spots           int check > 0
  entry_fee_cents int check ≥ 0
  published       boolean           -- unpublished is invisible to the public
  sort

tournament_entries
  ref             text unique       6-char, same alphabet as bookings
  tournament_id   → tournaments
  customer_id     → customers
  member_id       → members null
  status          text check in ('held','confirmed','cancelled','expired')
  hold_expires_at timestamptz null
  free_entry      boolean           -- covered by the member's allowance rather than paid for
  pricing_snapshot jsonb null
  total_cents, gst_cents
  stripe_checkout_session_id / stripe_payment_intent_id  text unique null
  cancel_token_hash, cancelled_at

  UNIQUE (tournament_id, customer_id) WHERE status IN ('held','confirmed')
```

**Spots left** counts confirmed entries *and* holds that have not expired, the same way a referral code counts live holds. A cancelled entry frees its spot and lets that person sign up again.

**Events and details to come (D127).** `tournaments` also has `kind` ('tournament' | 'event'), `slug` (made from the name once, never changes), `label`, `tagline`, `image_path`, `location`, `race_format`, `about`, `format_detail`, `rules`, `featured` and `sign_up` ('open' | 'interest'). A null `starts_at` or `entry_fee_cents` means "to be announced", allowed only with `sign_up = 'interest'`; no entry can be made then.

```
tournament_interest   tournament_id, name, email   UNIQUE (tournament_id, email)   -- reserves nothing
tournament_results    tournament_id, place, first_name (no spaces), prize, photo_path   UNIQUE (tournament_id, place)   -- D128
```

### Site events (D69)

```
site_events
  title      text
  body       text null
  detail     text null         -- a highlight line, e.g. '$2,000 cash prize pool'
  cta_label  text null         -- label and url are both set or both null
  cta_url    text null
  show_from, show_until  timestamptz null    check (show_until > show_from)
  as_popup, as_banner    boolean
  sort, active
```

## Money

```
shifts
  staff_id → staff
  opened_at, closed_at null
  opening_float_cents
  expected_cash_cents, counted_cash_cents, cash_variance_cents
  pos_card_total_cents, terminal_card_total_cents, card_variance_cents
  flagged boolean
  closed_by → staff                       -- staff_id = opened by
  UNIQUE ((true)) WHERE closed_at IS NULL  -- one open shift venue-wide (D46)

payments
  booking_id → bookings null, session_id → sessions null, member_id → members null
  method       text check in ('cash','card_terminal','stripe','free')
  amount_cents, gst_cents
  external_ref text null         -- terminal receipt no. / Stripe PI / invoice id
  receipt_no   bigint identity unique  -- sequential receipt / tax invoice number
  staff_id → staff null, shift_id → shifts null

refunds
  payment_id → payments
  amount_cents, reason
  stripe_refund_id text null unique
  staff_id → staff null, shift_id → shifts null

cash_movements
  shift_id → shifts
  kind  text check in ('sale','refund','paid_in','paid_out')
  amount_cents (signed), reason, payment_id null, refund_id null, staff_id

price_overrides
  session_id → sessions
  original_cents, new_cents, reason
  requested_by → staff, approved_by → staff
```

## Functions (service role only)

| Function | Purpose |
|---|---|
| `expire_stale_holds(now)` | Marks `held` bookings past `hold_expires_at` as `expired`, returns their free minutes. Returns the count. |
| `booking_hold(p)` | One transaction: sweep stale holds; resource active; 15-min grid; **either** an experience (active, on this resource type, booked for exactly its own length, free play in whole sessions) **or** the session rules (≥ one session, then 15-min steps); ≥ online cutoff; within the booking window (venue dates); inside opening hours; member active/cancelling or guest with email/phone (customer reused by email, any case, or phone); member XOR referral; referral valid with live holds counted; insert `held` (overlap → `slot_taken`); free minutes `use`; audit. |
| `booking_attach_checkout`, `booking_release_hold` | Store the Checkout session on a hold; release a hold now (Checkout expired) returning minutes. |
| `booking_confirm(booking, p)` | Held → confirmed; amount paid must equal the total (`free` only for $0); payment row (not on the till); referral use + redemption; saves Stripe's email to a customer without one; a repeat is `duplicate`; an expired hold raises `hold_expired` (the API refunds). |
| `booking_cancel_quote(booking, now, venue_fault)`, `booking_cancel(booking, p)` | Refund policy from the amount paid: ≥ 24 h full + minutes; < 24 h refused (D101; the 2–24 h half refund is gone); venue fault (staff) full + minutes. The customer's refund must match the quote they saw. Staff override: any amount up to paid, with reason, optional minutes. Refund row with the Stripe refund id; referral use not restored; audited. |
| `pos_open_shift`, `pos_cash_movement`, `pos_shift_totals`, `pos_close_shift` | Shared till: open with float, paid in/out with reason, expected cash/card totals, close with variances and flagging (refused while sessions are open). |
| `pos_open_walk_in`, `pos_arrive_booking`, `pos_mark_no_show` | Opening hours and last-open check, booked-now check, one open session per resource; check-in from 15 min before start; no-show after the hold. |
| `pos_open_package(staff, p)` | A walk-in package (D115), one transaction: package sold at the counter and for this kind of table; ends by closing time; no live booking on the table before it ends; member active / free play in whole sessions within the balance / member XOR referral; tender rules (open till for money); opens the walk-in (same checks as `pos_open_walk_in`), records the package and its end, payment on the session, cash movement, ledger use, referral use + redemption, audit. The API prices it with `priceExperience`. |
| `pos_open_package_pay_at_end(staff, p)` | D116: the package checks of `pos_open_package` (sold at the counter, kind of table, closing time, bookings), then opens the walk-in with its end and `package_pay_at_end`. No money. API only. |
| `pos_close_session(session, staff, payload)` | A package paid at the end (D116) is charged like open time (free play also whole sessions, at most the package). A package paid up front closes with nothing more to pay (its total is what was paid when it opened). Otherwise one transaction: re-checks session/member/referral (row locks), increments referral use, tender rules, closes session, completes booking, ledger use, payment, cash movement, redemption, override, audit. |
| `pos_void_session` | Open walk-in: void. Open package: refunded like a closed session. Closed: full refund of the remaining payment (cash-out movement for cash), return free minutes, void, audit. |
| `admin_create_member`, `admin_adjust_balance`, `admin_reissue_qr`, `admin_set_tier_price` | Complimentary member (customer + member + opening hours + audit), reusing the person's existing customer or ended membership; ± balance with reason (can't go negative); card reissue by token hash; tier price + `tier_prices` history. |
| `tournament_spots_left(tournament, now)` | Spots minus confirmed entries and live holds. |
| `expire_stale_tournament_holds(now)` | Marks `held` entries past `hold_expires_at` as `expired`. Returns the count. |
| `tournament_hold(p)` | One transaction: sweep stale entry holds; tournament published and not started; member active or guest with email/phone; a member with free entries left is **confirmed immediately at $0** (allowance 0 at launch, so today nobody is); spots checked; insert (duplicate → `already_entered`, none left → `tournament_full`); audit. |
| `tournament_attach_checkout`, `tournament_release_hold` | Store the Checkout session on an entry hold; release a hold now. |
| `tournament_counter_entry(staff, p)` | One transaction: sweep stale holds; tournament exists and has not started; customer found or created; `free` takes nothing, cash/card needs an open shift; spots checked; entry `confirmed`; payment row; cash movement for cash; audited. The API recomputes the amount from the tournament's fee — the till only proposes. |
| `tournament_confirm(entry, p)` | Held → confirmed; the amount paid must equal the entry total; payment row; a repeat is `duplicate`; an expired hold raises `hold_expired` (the API refunds in full, audits `tournament.payment_refunded` and emails the customer; a refund Stripe refuses fails the webhook so Stripe retries it, and the idempotency key per entry means a retry never refunds twice). |
| `pos_refund_payment(payment, staff, amount, reason)` | Partial refund of a cash/card payment: never more than what's left, needs an open till, cash-out movement for cash, audited. Stripe payments are refunded through Stripe. |
| trigger `audit_config_change` | On config tables (including `venue_photos`, `experiences`, `experience_promos`, `tournaments`, `site_events`): writes `audit_log` in the same transaction for API writes, with actor and reason from request headers. |
| `register_pin_attempt(staff_id, success, max_attempts, lock_minutes)` | Under a row lock: refuses when locked, resets on success, counts failures, locks for `lock_minutes` on the Nth failure. Returns `(accepted, locked_until, just_locked, failed_count)`. |

## Platform

```
stripe_events         id text PK (Stripe event id), type, payload jsonb, processed_at null
audit_log             actor_staff_id, approver_staff_id null, action, entity, entity_id,
                      before jsonb, after jsonb, reason, ip, created_at
                      -- insert-only: no UPDATE/DELETE grants
email_log             to, template, entity, entity_id, provider_id, status, error, attempts, next_attempt_at,
                      subject, body, attachments (kept only while waiting to be sent: cleared once sent or given up), created_at
rate_limits           key PK, window_start, hits   -- fixed-window counters shared by all API instances
```

`rate_limit_hit(key, limit, window_seconds, now)` counts one request atomically and returns `(allowed, hits, reset_at)`.

## Security (RLS)

- **RLS is enabled on every table.** The API uses the service role and is the only writer of money and rules data.
- The **booking site** reads public config directly (`opening_hours`, `resource_types`, `resources`, `happy_hours`, active tier names/prices) through an anon-readable view. It does not read `rate_bands` internals beyond what quotes need, and quotes come from the API anyway.
- **Members** can read their own `customers`, `members`, `member_balance_ledger` and `bookings` rows (`auth.uid()` match).
- **Staff** read via the API only.
- **Storage:** the `venue-photos` bucket is public for reading (JPEG/PNG/WebP, 5 MB). There are no Storage policies for browser roles, so only the API uploads or deletes photos.

## Launch seed

| Table | Rows |
|---|---|
| `venue_settings` | timezone `Australia/Sydney`, defaults above |
| `opening_hours` | Mon–Thu 12:00–22:00 · Fri 12:00–24:00 · Sat 11:00–24:00 · Sun 11:00–22:00 (D73) |
| `resource_types` | billiard $25.00 / 15 min · sim $60.00 / 15 min |
| `resources` | Table 1–2 · Sim 1–6 · VR Sim 1–2 (simulators, D77) |
| `happy_hours` | none — the venue's happy hour is a **flat price**, not a percentage (D74) |
| `rate_bands` | billiard $20.00/hr, every day 12:00–15:00 — the hourly side of happy hour |
| `experiences` | Quick Race 30 min $35.00 · Double Race 60 min $58.00 (badged) · Leaderboard Challenge 30 min $35.00 — all on the simulators, in that order (D78), online and at the counter. Counter only (D115): billiards 30 min $12.50 · 1 hour $25.00 · 2 hours $50.00 (the hourly rate) and simulators 2 hours $116.00 (two Double Sessions), until the owner sets their own prices |
| `games` | Assetto Corsa Competizione · Assetto Corsa · F1 25, with tracks and cars (D80) |
| `experience_promos` | Happy Hour, every day 12:00–15:00: $29 / $29 / $49, automatic · Student, every day, all hours: $32 / $32 / $52, only on request |
| `membership_tiers` | Silver 1000 bp $48.00 60 min cap 600 · Gold 2000 bp $78.00 120/1200 · Diamond 2000 bp $128.00 240/2400, each with a `perks` list and 0 free tournaments. Plus the hidden Hours only tier, made by the migration (D131) |
| `gift_card_products` | 1 h $58.00 · 1 h 30 $93.00 · 2 h $116.00, prices typed in (D122) |
| `tournaments` | Racegrounds Cup (featured) · Community Race Night · Hot Lap Challenge, details to come (D127) |
| `site_events` | none — the owner creates these in the back office |
| `staff` | 1 superadmin, 1 cashier (created via setup script, not committed credentials) |
