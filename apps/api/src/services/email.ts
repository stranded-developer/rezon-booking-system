import type { Db, Json } from "@raceground/db";
import type { Env } from "../env.js";

export type EmailTemplate =
  | "membership_welcome"
  | "membership_payment_failed"
  | "membership_ended"
  | "membership_price_change"
  | "booking_confirmed"
  | "booking_alert"
  | "booking_cancelled"
  | "booking_moved"
  | "booking_payment_refunded"
  | "booking_reminder"
  | "tournament_entry_confirmed"
  | "tournament_payment_refunded"
  | "gift_order_confirmed"
  | "gift_order_alert"
  | "gift_order_posted"
  | "gift_order_refunded";

export interface EmailAttachment {
  filename: string;
  contentType: string;
  content: string;
}

export interface EmailMessage {
  template: EmailTemplate;
  to: string;
  subject: string;
  text: string;
  /** For the email log and de-duplication, e.g. ("members", memberId + ":" + invoiceId). */
  entity: string;
  entityId: string;
  attachments?: EmailAttachment[];
}

export interface RetryResult {
  /** Failed or stuck emails sent this time. */
  sent: number;
  /** Tried again and failed again (tried later, or given up after the last try). */
  failed: number;
  /** Not resent because the same email went out since, from a new attempt by the code that sends it. */
  superseded: number;
  /** Past the retry window this run: content cleared, never tried again. */
  givenUp: number;
}

export interface EmailSender {
  send(message: EmailMessage): Promise<{ sent: boolean; duplicate: boolean }>;
  /** Try again the emails that failed or were left half-sent. Safe to run at any time, and more than once. */
  retryDue(now?: Date): Promise<RetryResult>;
  /** Messages sent in this process (console transport); handy for tests. */
  outbox: EmailMessage[];
}

/**
 * Development transport: records every email in email_log (at most once per template + entity)
 * and prints it. A Resend transport replaces the print when the owner sets up email.
 */
export function createConsoleEmail(db: Db, from: string, log: (line: string) => void = console.log): EmailSender {
  const outbox: EmailMessage[] = [];
  return {
    outbox,
    async send(message) {
      const { error } = await db.from("email_log").insert({
        to_address: message.to,
        template: message.template,
        entity: message.entity,
        entity_id: message.entityId,
        status: "sent",
        provider_id: "console",
      });
      if (error) {
        if (error.code === "23505") return { sent: false, duplicate: true };
        throw new Error(`email_log insert failed: ${error.message}`);
      }
      outbox.push(message);
      log(`\n── email (${message.template}) ──\nFrom: ${from}\nTo: ${message.to}\nSubject: ${message.subject}\n\n${message.text}${(message.attachments ?? []).map((a) => `\n[attachment: ${a.filename}, ${a.contentType}]`).join("")}\n──────────────`);
      return { sent: true, duplicate: false };
    },
    // The console never fails to "send", so there is never anything to retry.
    async retryDue() {
      return { sent: 0, failed: 0, superseded: 0, givenUp: 0 };
    },
  };
}

const RESEND_URL = "https://api.resend.com/emails";
const SEND_TIMEOUT_MS = 10_000;

/** Gaps before the 2nd, 3rd, 4th and 5th tries. With the retry job run only daily, the gap is at least a day. */
const RETRY_GAPS_MS = [5, 30, 120, 360].map((minutes) => minutes * 60_000);
export const MAX_EMAIL_ATTEMPTS = RETRY_GAPS_MS.length + 1;
/** Resend remembers an Idempotency-Key for 24 hours; stop well inside that, so a retry can never send twice. */
export const EMAIL_RETRY_WINDOW_MS = 23 * 3_600_000;
/** A "queued" row this old belongs to a send that never finished (the function was stopped mid-send). */
export const EMAIL_STUCK_AFTER_MS = 10 * 60_000;
const RETRY_BATCH = 50;

const CLEARED = { subject: null, body: null, attachments: null } as const;

interface PendingRow {
  id: string;
  to_address: string;
  template: string;
  entity: string | null;
  entity_id: string | null;
  subject: string | null;
  body: string | null;
  attachments: Json | null;
  attempts: number;
  status: string;
  created_at: string;
  updated_at: string;
}

/**
 * Sends through Resend, and records every attempt in email_log.
 *
 * The log row is written first, so the same message is never sent twice (the unique index covers
 * template + entity). It keeps the message while it is waiting, and Resend is given the row id as
 * its Idempotency-Key, so a retry of an email that did go out is not delivered again.
 *
 * Sending never throws: an email is not worth failing a payment, a refund or a cancellation over.
 * A failure is recorded with when to try again; `retryDue` does that, up to MAX_EMAIL_ATTEMPTS
 * tries within EMAIL_RETRY_WINDOW_MS. The content is cleared once sent or given up on.
 */
export function createResendEmail(db: Db, from: string, apiKey: string, fetchImpl: typeof fetch = fetch): EmailSender {
  const outbox: EmailMessage[] = [];

  /** One try for a row already marked "queued". True when Resend accepted it. */
  async function attempt(id: string, message: EmailMessage, attempts: number, createdAt: number): Promise<boolean> {
    try {
      const res = await fetchImpl(RESEND_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `email-log/${id}` },
        body: JSON.stringify({
          from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          ...(message.attachments?.length
            ? {
                attachments: message.attachments.map((a) => ({
                  filename: a.filename,
                  content: Buffer.from(a.content, "utf8").toString("base64"),
                  content_type: a.contentType,
                })),
              }
            : {}),
        }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
      if (!res.ok || !body.id) {
        throw new Error(body.message ?? `Resend answered ${res.status}`);
      }
      await db.from("email_log").update({ status: "sent", provider_id: body.id, error: null, next_attempt_at: null, ...CLEARED }).eq("id", id);
      outbox.push(message);
      return true;
    } catch (err) {
      const reason = err instanceof Error ? err.message : "Unknown error";
      const gap = RETRY_GAPS_MS[attempts - 1];
      const next = gap !== undefined && Date.now() + gap < createdAt + EMAIL_RETRY_WINDOW_MS ? new Date(Date.now() + gap).toISOString() : null;
      console.error(`Email not sent (${message.template} to ${message.to}, try ${attempts}): ${reason}${next ? `; trying again after ${next}` : "; giving up"}`);
      await db
        .from("email_log")
        .update({ status: "failed", error: reason.slice(0, 500), next_attempt_at: next, ...(next ? {} : CLEARED) })
        .eq("id", id);
      return false;
    }
  }

  return {
    outbox,
    async send(message) {
      const { data: row, error } = await db
        .from("email_log")
        .insert({
          to_address: message.to,
          template: message.template,
          entity: message.entity,
          entity_id: message.entityId,
          status: "queued",
          subject: message.subject,
          body: message.text,
          attachments: (message.attachments ?? null) as Json | null,
        })
        .select("id, created_at")
        .single();
      if (error) {
        if (error.code === "23505") return { sent: false, duplicate: true };
        throw new Error(`email_log insert failed: ${error.message}`);
      }
      return { sent: await attempt(row.id, message, 1, Date.parse(row.created_at)), duplicate: false };
    },

    async retryDue(now = new Date()) {
      const result: RetryResult = { sent: 0, failed: 0, superseded: 0, givenUp: 0 };
      const windowStart = new Date(now.getTime() - EMAIL_RETRY_WINDOW_MS).toISOString();

      // Past the window: never tried again, and the message itself is not kept.
      const stale = await db
        .from("email_log")
        .update({ status: "failed", error: "Not sent within the retry window; given up", next_attempt_at: null, ...CLEARED })
        .in("status", ["failed", "queued"])
        .not("body", "is", null)
        .lt("created_at", windowStart)
        .select("id");
      if (stale.error) throw new Error(`email_log clean-up failed: ${stale.error.message}`);
      result.givenUp = stale.data.length;

      const stuckBefore = new Date(now.getTime() - EMAIL_STUCK_AFTER_MS).toISOString();
      const { data: due, error } = await db
        .from("email_log")
        .select("id, to_address, template, entity, entity_id, subject, body, attachments, attempts, status, created_at, updated_at")
        .not("body", "is", null)
        .gte("created_at", windowStart)
        .or(`and(status.eq.failed,next_attempt_at.lte.${now.toISOString()}),and(status.eq.queued,updated_at.lt.${stuckBefore})`)
        .order("created_at")
        .limit(RETRY_BATCH);
      if (error) throw new Error(`email_log retry lookup failed: ${error.message}`);

      for (const row of due as PendingRow[]) {
        // Claim it, so two runs at once can't both send it. A failed row whose email has since gone
        // out from a fresh send clashes with the unique index: that one is done, not retried.
        const claim = await db
          .from("email_log")
          .update({ status: "queued", attempts: row.attempts + 1, next_attempt_at: null, error: null })
          .eq("id", row.id)
          .eq("status", row.status)
          .eq("updated_at", row.updated_at)
          .select("id");
        if (claim.error) {
          if (claim.error.code !== "23505") throw new Error(`email_log claim failed: ${claim.error.message}`);
          await db.from("email_log").update({ next_attempt_at: null, ...CLEARED }).eq("id", row.id);
          result.superseded += 1;
          continue;
        }
        if (claim.data.length === 0) continue;
        const message: EmailMessage = {
          template: row.template as EmailTemplate,
          to: row.to_address,
          subject: row.subject ?? "",
          text: row.body ?? "",
          entity: row.entity ?? "",
          entityId: row.entity_id ?? "",
          ...(Array.isArray(row.attachments) ? { attachments: row.attachments as unknown as EmailAttachment[] } : {}),
        };
        if (await attempt(row.id, message, row.attempts + 1, Date.parse(row.created_at))) result.sent += 1;
        else result.failed += 1;
      }
      return result;
    },
  };
}

/** The transport the settings ask for. */
export function createEmailSender(db: Db, env: Env, fetchImpl: typeof fetch = fetch): EmailSender {
  return env.EMAIL_TRANSPORT === "resend"
    ? createResendEmail(db, env.EMAIL_FROM, env.RESEND_API_KEY!, fetchImpl)
    : createConsoleEmail(db, env.EMAIL_FROM);
}
