# Architecture

## 1. Stack

| Layer | Choice |
|---|---|
| Runtime | Node.js 22 LTS (`.nvmrc`) |
| Package manager | pnpm 9 (pinned via `packageManager`, run through corepack) |
| Monorepo | Turborepo |
| Language | TypeScript (strict) everywhere |
| Frontends | Next.js App Router (booking, POS) |
| API | Hono on Vercel Functions |
| Database / auth / realtime / files | Supabase (Postgres, Auth, Realtime, Storage for website photos) |
| Payments | Stripe (Checkout, Billing, Customer Portal, Refunds), AUD |
| Email | Resend (plain text + `.ics`); `EMAIL_TRANSPORT=console` logs instead of sending |
| UI | Tailwind + shadcn/ui in `packages/ui` |
| Tests | Vitest (unit + API integration), pgTAP (database), Playwright (browser end-to-end, `apps/pos/e2e` and `apps/booking/e2e`) |
| Hosting | Vercel: three projects from one repo |

## 2. Repository layout

```
apps/
  booking/     Next.js public site
  pos/         Next.js POS + back office
  api/         Hono API: all money-touching writes, webhooks, cron endpoints
packages/
  pricing/     pure pricing engine + validators (zero runtime deps)
  db/          SQL migrations, generated types, typed client helpers
  types/       shared DTOs / zod schemas
  ui/          shared components
  config/      tsconfig / eslint presets
supabase/      config, migrations, seed
spec/          this spec
logs/          README (index + status), planning/, decisions/, build/ (one file per step)
```

## 3. Security rules (non-negotiable)

1. **Only `apps/api` writes** bookings, sessions, payments, refunds, ledger, referral counters, config and audit rows. Only the API holds the Supabase service-role key and the Stripe secret key.
2. **Frontends never compute a charge.** Frontends may call the engine for instant UI previews, but the **API recomputes** and its result is what gets charged.
3. **Staff endpoints** require a valid Supabase JWT for an active `staff` row **and** an operator PIN token (short-lived, issued by `POST /pos/operator`). The role is checked on the server per endpoint.
   - **Device session:** `Authorization: Bearer <Supabase access token>`, verified with `auth.getClaims()` (JWKS signature check for asymmetric keys, auth-server check otherwise), mapped to an **active** staff row.
   - **Operator token:** `X-Operator-Token`, HS256 signed with `OPERATOR_TOKEN_SECRET`.
     - It is **bound to the device session's user** (a token issued on another device is rejected).
     - Its lifetime is `OPERATOR_IDLE_SECONDS` (3600, one hour — D94). Every successful request returns a renewed token in the same header, so the idle lock is enforced by the server as well as the UI.
     - **Passive requests:** background requests (floor polling) send `X-Operator-Passive: 1`. They're authorised but don't renew the token, so an unattended POS still locks.
     - The operator's staff row is re-read on every request, so deactivating someone or changing their role takes effect immediately.
   - **PIN checks:** the API compares the scrypt hash, then records the outcome with `register_pin_attempt()`. That function holds a row lock, so parallel guesses can't exceed `PIN_MAX_ATTEMPTS` (5). A correct PIN is refused if the account became locked while it was being checked. Lockouts are audited.
   - **Errors:** unknown or inactive staff get the same "incorrect PIN" answer as a wrong PIN.
4. **Member endpoints** require a Supabase JWT mapped to a `customers.auth_user_id`.
5. **Webhooks** verify the Stripe signature. **Cron endpoints** require `CRON_SECRET`.
6. **Secrets** live only in Vercel/Supabase environment variables, never in the repo. `.env.example` lists names only.
7. **Audit log** is insert-only.
8. **QR tokens and cancel tokens** are stored as hashes only.
9. **Rate limiting** on PIN verification, login, referral code checks and hold creation.

## 4. API surface (outline)

```
Public
  GET  /public/config                 opening hours, types, resources, happy hours, tiers, venue contact details, photos
  GET  /public/availability?type&date   each slot: spots left, and happyHour {name, priceCents, normalCents} or null (D99)
  POST /public/quote                  engine quote (member discount only with member JWT); happyHour when it set the price (D99)
  POST /public/referral/check
  POST /bookings/hold                 → Stripe Checkout URL or confirmed ($0)
  GET  /bookings/:ref?token
  POST /bookings/:ref/cancel          { token, expectedRefundCents }
  POST /bookings/:ref/abandon         { token }  customer backed out of Checkout: expire it, free the slot

Member (Supabase JWT, confirmed email; also optional on /public/quote and /bookings/hold for member pricing)
  GET  /me  ·  GET /me/ledger  ·  POST /me/qr/reissue
  GET  /me/bookings  ·  GET /me/bookings/:ref  ·  POST /me/bookings/:ref/cancel  { expectedRefundCents }
  POST /me/membership/checkout  ·  POST /me/membership/tier  ·  POST /me/membership/cancel|resume  ·  POST /me/portal

POS (staff JWT + operator)
  POST /pos/operator                  PIN → operator token
  shifts:    open / close / movements / report
  floor:     GET /pos/floor
  sessions:  open / arrive / no-show / quote / close / void / extend
  members:   scan / search / sell (Checkout QR)
  referral:  check

Back office (superadmin)
  CRUD: resource-types, resources, rate-bands, happy-hours, opening-hours, settings (incl. website contact details),
        venue-photos: GET · POST (multipart file + caption) · PATCH /:id { caption } · PUT /order { ids } · DELETE /:id
        tiers (+ price change), members (adjust, reissue, tier, cancel), referral-codes,
        staff, bookings: GET /admin/bookings?date&q · GET /admin/bookings/:id(/cancel-quote?venueFault)
        · POST /admin/bookings/:id/cancel { reason, venueFault, overrideRefundCents?, returnMinutes?, expectedRefundCents? }
  sales (by venue day), sales/:id/void, payments/:id/refund, shifts, members (+ complimentary), members/:id/balance|card
  GET reports/*, audit

System
  POST /webhooks/stripe
  POST /cron/reminders     daily (~09:00 Sydney): reminder for tomorrow's confirmed bookings (D54)
  POST /cron/forfeit       daily: forfeit balances ended > 30 days
  POST /cron/holds         cleanup of expired holds (correctness doesn't depend on it)

Rate limits (per client IP, counted in Postgres `rate_limit_hit` so all instances share them):
  public reads 300/min · quotes 120/min · referral checks 10/min · holds 10 per 10 min · booking links 30/min
```

## 5. Scheduled jobs

- **All daily** (D54): booking reminders for tomorrow, balance forfeit, optional hold cleanup. This fits Vercel Cron on any plan.
- Defined in `apps/api/vercel.json`. Vercel Cron sends a **GET** with the `CRON_SECRET` bearer token it adds itself, so the endpoints accept GET as well as POST.
- All jobs are idempotent: reminders are marked sent in `email_log`, and forfeits are checked against the ledger. Reminders are sent two at a time and stop starting new ones after 40 seconds; running the job again finishes the rest.
- Every job needs `Authorization: Bearer CRON_SECRET`.

## 6. Environments

The full go-live procedure is in [deploy.md](./deploy.md).

| Env | Database | Stripe | Email |
|---|---|---|---|
| local | Supabase local (Docker) | test mode | Resend test / log to console |
| preview | Supabase hosted (staging project or branch) | test mode | Resend test |
| production | Supabase hosted | live mode | Resend, verified domain |

## 7. Timezone handling

- Store UTC (`timestamptz`) everywhere.
- Store rate bands, happy hours and opening hours as local wall-clock times.
- Convert with `Intl` using `venue_settings.timezone`.
- Render every time in venue time.
- The DST cases are part of the pricing engine test suite.

## 8. API conventions

- **Error body:** `{ "error": { "code", "message", "details"? } }`. Codes: `unauthenticated` 401, `operator_required` 401, `pin_invalid` 401, `forbidden` 403, `not_found` 404, `conflict` 409, `validation_failed` 422, `pin_locked` 423, `internal` 500.
- **Database errors** are mapped by `mapDbError`: unique violation → 409, exclusion (overlap) → 409, check violation → 422, except the last-superadmin guard → 409; append-only → 409. Anything else → 500 with a generic message.
- **Environment:** see `apps/api/.env.example`. The service key and operator secret exist only in server env.
- **CORS:** only `CORS_ORIGINS`. `X-Operator-Token` is allowed and exposed.

## 9. Quality gates (every phase)

- `pnpm typecheck`, `pnpm lint` and `pnpm test` all green before a phase is marked done in the build log.
- Money paths require unit tests. API integration tests run against local Supabase (`pnpm db:start` first) and must pass in any order with the pgTAP suite, on a fresh or a used database.
- Each build step is logged in its own `logs/build/NN-name.md` with what was done, how it was verified, and results, and indexed in `logs/README.md`.
