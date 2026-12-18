-- Step 74: an email that failed, or was left "queued" by a send that never finished, is tried again.
--
-- To resend, the log keeps the message itself (subject, text, attachments) while it is waiting. Some
-- messages hold a customer's private link, whose token is otherwise stored only as a hash, so the
-- content is cleared as soon as the email is sent or given up on (see email_log_content_only_while_pending).
-- Retries are sent with Resend's Idempotency-Key = the row id, which Resend honours for 24 hours: a retry
-- of an email that did go out (a timeout after Resend accepted it) is not delivered twice. So retries stop
-- 23 hours after the first attempt.

alter table public.email_log
  add column subject text,
  add column body text,
  add column attachments jsonb,
  add column attempts int not null default 1 check (attempts >= 1),
  -- When the retry job may try a failed email again; null means it won't (sent, given up, or an old row).
  add column next_attempt_at timestamptz;

alter table public.email_log
  add constraint email_log_content_only_while_pending
  check (status <> 'sent' or (subject is null and body is null and attachments is null));

create index email_log_retry_due on public.email_log (created_at)
  where status in ('failed', 'queued') and body is not null;
