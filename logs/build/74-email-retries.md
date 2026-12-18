# Step 74 — Failed emails are tried again; reminders can't run out of time unnoticed

**Date:** 2026-12-16
**Decisions:** none new. The retry timing below is a technical default; the owner can change it.

**Why**

From the same outside code review as step 73, and confirmed in the code:
- An email that failed (Resend down, a timeout) was recorded as failed and never sent again.
- An email left "queued" by a send that never finished (the function stopped mid-send) could never be sent again, because the "once per message" rule treated it as already sent.
- The email log didn't keep the message, so nothing could have resent it anyway.
- Day-before reminders went out one at a time, and the function is stopped at 60 seconds.

**Done**

- Database: migration `20261216000400_email_retry.sql` adds `subject`, `body`, `attachments`, `attempts` and `next_attempt_at` to `email_log`. A check makes sure a **sent** row keeps no message: some emails hold a customer's private link, whose token is otherwise stored only as a hash. So the message is kept only while the email is waiting, and cleared once it is sent or given up on.
- API, `services/email.ts`:
  - Every email goes to Resend with `Idempotency-Key: email-log/<row id>`. Resend's docs say a repeat with the same key and content within 24 hours returns the first result instead of sending again. So a retry of an email that actually did go out is not delivered twice.
  - A failed email is scheduled to be tried again: up to 5 tries, with gaps of 5 min, 30 min, 2 h and 6 h, all within 23 hours of the first (inside Resend's 24 hours).
  - `retryDue()` sends what is due: failed emails whose time has come, and emails still "queued" after 10 minutes. It claims each row first, so two runs at once can't both send it. A failed email that has since gone out from a fresh send (for example, Stripe resent its event) is marked done, not resent. Anything past 23 hours is given up and its message cleared.
  - The console transport (local development) never fails, so it has nothing to retry.
- API, reminders (`sendDayBeforeReminders`): two at a time; no new ones are started after 40 seconds. Any left are reported as `remaining` and logged, and running the job again finishes them, because each booking is still reminded at most once. When all are sent, the job then runs `retryDue()`.
- API, new endpoint `/cron/emails` (cron secret required) runs `retryDue()`. **It is not added to `vercel.json`**, because the Vercel plan is unknown (see "Still to do").
- Types regenerated (`packages/db`). Spec: `data-model.md`, `deploy.md` (scheduled jobs, the email section), `architecture.md`.

**Verified**

- API tests, `email-resend.integration.test.ts` (6 new):
  - A sent email keeps no message and used its row as the key.
  - A failed email keeps its message and is due in about 5 minutes; it is left alone until due, then resent with exactly the same content, attachment and key, and becomes sent on try 2. Another run sends nothing more.
  - A "queued" email untouched for 15 minutes is finished; one from a minute ago is left alone.
  - A failed email that has gone out since from a fresh send is not resent.
  - It gives up after 5 tries and clears the message.
  - Past the 23-hour window it gives up without calling Resend.
- API test, `account.integration.test.ts` (1 new): with no time left, the two senders send one reminder each and report the rest as remaining. Running the daily job again sends the rest, none twice, and the retry pass runs.
- The retry tests check the real thing: with `retryDue` switched off temporarily, 5 of the 6 failed.
- Database test `24_email_retry.test.sql` (5): the new columns, and a sent row can't keep its message.
- Full gate in one run: typecheck, lint and tests "11 successful, 11 total" (API: 21 files, 334 tests); `db:test` "Result: PASS" (616 tests); POS build + e2e: 10 passed, 2 skipped; booking build + e2e: 23 passed, 3 skipped. The skipped ones are the real-Stripe tests (`E2E_STRIPE` and `stripe listen` not run). The opening hours were still the seeded ones afterwards.

**Issues found and fixed**

- The retry pass first used the venue clock, which tests set to other years. It now uses real time, like the email log's own timestamps.
- The first gate run failed typecheck: the new reminder test's list had no type. Fixed, and the whole gate rerun.

**Still to do**

- ~~Which Vercel plan is the API on?~~ **Pro** (owner, 2026-12-16). `/cron/emails` is now in `vercel.json`, hourly at quarter past. It starts with the next deploy; not yet seen running live.
- The live database needs this migration before the API code that uses it is deployed.
- The migration was applied to a used local database, not tried on a fresh `db:reset` (that would wipe local data). It only adds columns, a check and an index.
- Failed emails are only visible in the Resend dashboard and the server log; the back office doesn't show them.
