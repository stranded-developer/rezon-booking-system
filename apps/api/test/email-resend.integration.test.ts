/**
 * The Resend transport: what it sends, what it records, and what happens when sending fails.
 * Resend itself is stubbed — the point is our behaviour around it, against the real email_log.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmailSender, createResendEmail, EMAIL_RETRY_WINDOW_MS, MAX_EMAIL_ATTEMPTS, type EmailMessage } from "../src/services/email.js";
import { loadEnv } from "../src/env.js";
import { cleanupTestData, testContext, type TestContext } from "./helpers.js";

let ctx: TestContext;
const run = randomUUID().slice(0, 8);
const entityIds: string[] = [];

/** A message with its own entity id, so each test is independent of the others. */
function message(overrides: Partial<EmailMessage> = {}): EmailMessage {
  const entityId = `resend-${run}-${entityIds.length}`;
  entityIds.push(entityId);
  return {
    template: "booking_confirmed",
    to: "guest@raceground.test",
    subject: "Raceground booking ABC234 confirmed",
    text: "Hi there,\n\nYour booking is confirmed.",
    entity: "bookings",
    entityId,
    ...overrides,
  };
}

/** A stub of Resend that records what it was asked to send. */
function stubResend(reply: { status?: number; body?: unknown } = {}) {
  const calls: { url: string; body: any; headers: Record<string, string> }[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(url),
      body: JSON.parse(String(init?.body ?? "{}")),
      headers: init?.headers as Record<string, string>,
    });
    return new Response(JSON.stringify(reply.body ?? { id: `resend-id-${calls.length}` }), {
      status: reply.status ?? 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const logRow = async (entityId: string) =>
  (await ctx.db.from("email_log").select("status, provider_id, error, to_address, template").eq("entity_id", entityId).maybeSingle()).data;

beforeAll(() => {
  ctx = testContext();
});

afterAll(async () => {
  if (entityIds.length) await ctx.db.from("email_log").delete().in("entity_id", entityIds);
  await cleanupTestData(ctx);
});

describe("sending through Resend", () => {
  it("sends the message and records the provider's id", async () => {
    const stub = stubResend();
    const email = createResendEmail(ctx.db, "Raceground <bookings@raceground.test>", "re_test_key", stub.fetchImpl);
    const msg = message();

    expect(await email.send(msg)).toEqual({ sent: true, duplicate: false });

    expect(stub.calls).toHaveLength(1);
    expect(stub.calls[0]!.url).toBe("https://api.resend.com/emails");
    expect(stub.calls[0]!.headers.Authorization).toBe("Bearer re_test_key");
    expect(stub.calls[0]!.body).toMatchObject({
      from: "Raceground <bookings@raceground.test>",
      to: ["guest@raceground.test"],
      subject: "Raceground booking ABC234 confirmed",
      text: msg.text,
    });
    expect(await logRow(msg.entityId)).toMatchObject({ status: "sent", provider_id: "resend-id-1", template: "booking_confirmed" });
  });

  it("sends a calendar invite as a base64 attachment", async () => {
    const stub = stubResend();
    const email = createResendEmail(ctx.db, "Raceground <bookings@raceground.test>", "re_test_key", stub.fetchImpl);
    const ics = "BEGIN:VCALENDAR\r\nEND:VCALENDAR";

    await email.send(message({ attachments: [{ filename: "raceground-ABC234.ics", contentType: "text/calendar; charset=utf-8", content: ics }] }));

    const [attachment] = stub.calls[0]!.body.attachments;
    expect(attachment.filename).toBe("raceground-ABC234.ics");
    expect(attachment.content_type).toContain("text/calendar");
    expect(Buffer.from(attachment.content, "base64").toString("utf8")).toBe(ics);
  });

  it("never sends the same message twice", async () => {
    const stub = stubResend();
    const email = createResendEmail(ctx.db, "from@raceground.test", "re_test_key", stub.fetchImpl);
    const msg = message();

    expect(await email.send(msg)).toEqual({ sent: true, duplicate: false });
    expect(await email.send(msg)).toEqual({ sent: false, duplicate: true });
    expect(stub.calls).toHaveLength(1);
  });

  it("records a failure and still allows a later retry, without throwing", async () => {
    const failing = stubResend({ status: 422, body: { message: "The sending domain is not verified" } });
    const email = createResendEmail(ctx.db, "from@raceground.test", "re_test_key", failing.fetchImpl);
    const msg = message();

    // A refund or a confirmed booking must not fail because an email did.
    expect(await email.send(msg)).toEqual({ sent: false, duplicate: false });
    expect(await logRow(msg.entityId)).toMatchObject({ status: "failed", error: "The sending domain is not verified" });

    // The unique index ignores failed rows, so the same message can be sent again later.
    const working = stubResend();
    const retry = createResendEmail(ctx.db, "from@raceground.test", "re_test_key", working.fetchImpl);
    expect(await retry.send(msg)).toEqual({ sent: true, duplicate: false });
    expect(working.calls).toHaveLength(1);
  });

  it("treats an answer without an id as a failure", async () => {
    const stub = stubResend({ status: 200, body: { note: "no id here" } });
    const email = createResendEmail(ctx.db, "from@raceground.test", "re_test_key", stub.fetchImpl);
    const msg = message();

    expect(await email.send(msg)).toEqual({ sent: false, duplicate: false });
    expect(await logRow(msg.entityId)).toMatchObject({ status: "failed" });
  });
});

const rows = async (entityId: string) =>
  (await ctx.db.from("email_log").select("id, status, attempts, next_attempt_at, subject, body, attachments, error, provider_id, created_at").eq("entity_id", entityId).order("created_at")).data!;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
/** What this test's own emails asked Resend for (the retry pass may also pick up others' rows). */
const callsFor = (stub: ReturnType<typeof stubResend>, ids: string[]) => stub.calls.filter((c) => ids.some((id) => c.headers["Idempotency-Key"] === `email-log/${id}`));

describe("trying failed emails again", () => {
  it("keeps the message only while it waits, and gives Resend the row as its idempotency key", async () => {
    const stub = stubResend();
    const email = createResendEmail(ctx.db, "from@raceground.test", "re_test_key", stub.fetchImpl);
    const msg = message();
    await email.send(msg);
    const [row] = await rows(msg.entityId);
    expect(stub.calls[0]!.headers["Idempotency-Key"]).toBe(`email-log/${row!.id}`);
    // A sent email's text (which can hold a private link) is not kept.
    expect(row).toMatchObject({ status: "sent", attempts: 1, subject: null, body: null, attachments: null, next_attempt_at: null });
  });

  it("schedules a failed email, then resends the same message under the same key once it is due", async () => {
    const failing = stubResend({ status: 500, body: { message: "Resend is down" } });
    const email = createResendEmail(ctx.db, "from@raceground.test", "re_test_key", failing.fetchImpl);
    const ics = "BEGIN:VCALENDAR\r\nEND:VCALENDAR";
    const msg = message({ attachments: [{ filename: "raceground-ABC234.ics", contentType: "text/calendar; charset=utf-8", content: ics }] });
    expect(await email.send(msg)).toEqual({ sent: false, duplicate: false });
    const [failed] = await rows(msg.entityId);
    expect(failed).toMatchObject({ status: "failed", attempts: 1, error: "Resend is down", subject: msg.subject, body: msg.text });
    const wait = Date.parse(failed!.next_attempt_at!) - Date.now();
    expect(wait).toBeGreaterThan(4 * 60_000);
    expect(wait).toBeLessThanOrEqual(5 * 60_000);

    // Not due yet: left alone.
    const working = stubResend();
    const retrier = createResendEmail(ctx.db, "from@raceground.test", "re_test_key", working.fetchImpl);
    await retrier.retryDue();
    expect(callsFor(working, [failed!.id])).toHaveLength(0);

    // Due: sent again, the very same message, with the same key as the first try.
    await ctx.db.from("email_log").update({ next_attempt_at: ago(1000) }).eq("id", failed!.id);
    const result = await retrier.retryDue();
    expect(result.sent).toBeGreaterThanOrEqual(1);
    const [call] = callsFor(working, [failed!.id]);
    expect(call!.body).toMatchObject({ to: [msg.to], subject: msg.subject, text: msg.text });
    expect(Buffer.from(call!.body.attachments[0].content, "base64").toString("utf8")).toBe(ics);
    expect(call!.headers["Idempotency-Key"]).toBe(failing.calls[0]!.headers["Idempotency-Key"]);
    expect((await rows(msg.entityId))[0]).toMatchObject({ status: "sent", attempts: 2, error: null, body: null, next_attempt_at: null });

    // Running it again sends nothing more.
    await retrier.retryDue();
    expect(callsFor(working, [failed!.id])).toHaveLength(1);
  });

  it("finishes an email left 'queued' by a send that never completed, but not one still being sent", async () => {
    const stuck = message();
    const fresh = message();
    const base = { to_address: stuck.to, template: stuck.template, entity: stuck.entity, status: "queued", subject: stuck.subject, body: stuck.text };
    const { data: inserted } = await ctx.db
      .from("email_log")
      .insert([
        { ...base, entity_id: stuck.entityId, created_at: ago(3_600_000), updated_at: ago(15 * 60_000) },
        { ...base, entity_id: fresh.entityId, created_at: ago(60_000), updated_at: ago(60_000) },
      ])
      .select("id, entity_id");
    const id = (entityId: string) => inserted!.find((r) => r.entity_id === entityId)!.id;

    const stub = stubResend();
    await createResendEmail(ctx.db, "from@raceground.test", "re_test_key", stub.fetchImpl).retryDue();
    expect(callsFor(stub, [id(stuck.entityId)])).toHaveLength(1);
    expect(callsFor(stub, [id(fresh.entityId)])).toHaveLength(0);
    expect((await rows(stuck.entityId))[0]).toMatchObject({ status: "sent", attempts: 2 });
    expect((await rows(fresh.entityId))[0]).toMatchObject({ status: "queued", attempts: 1 });
  });

  it("does not resend a failed email that has gone out since from a fresh send", async () => {
    const msg = message();
    await createResendEmail(ctx.db, "from@raceground.test", "re_test_key", stubResend({ status: 500 }).fetchImpl).send(msg);
    // The code that sends it tried again (say Stripe resent its event), and this time it went out.
    await createResendEmail(ctx.db, "from@raceground.test", "re_test_key", stubResend().fetchImpl).send(msg);
    const [first] = await rows(msg.entityId);
    await ctx.db.from("email_log").update({ next_attempt_at: ago(1000) }).eq("id", first!.id);

    const stub = stubResend();
    const result = await createResendEmail(ctx.db, "from@raceground.test", "re_test_key", stub.fetchImpl).retryDue();
    expect(result.superseded).toBeGreaterThanOrEqual(1);
    expect(callsFor(stub, [first!.id])).toHaveLength(0);
    expect((await rows(msg.entityId)).map((r) => r.status)).toEqual(["failed", "sent"]);
    expect((await rows(msg.entityId))[0]).toMatchObject({ body: null, next_attempt_at: null });
  });

  it(`gives up after ${MAX_EMAIL_ATTEMPTS} tries, and clears what it kept`, async () => {
    const msg = message();
    const failing = stubResend({ status: 500, body: { message: "Still down" } });
    const email = createResendEmail(ctx.db, "from@raceground.test", "re_test_key", failing.fetchImpl);
    await email.send(msg);
    const [row] = await rows(msg.entityId);
    for (let attempt = 2; attempt <= MAX_EMAIL_ATTEMPTS; attempt += 1) {
      await ctx.db.from("email_log").update({ next_attempt_at: ago(1000) }).eq("id", row!.id);
      await email.retryDue();
      expect((await rows(msg.entityId))[0]!.attempts).toBe(attempt);
    }
    expect(callsFor(failing, [row!.id])).toHaveLength(MAX_EMAIL_ATTEMPTS);
    expect((await rows(msg.entityId))[0]).toMatchObject({ status: "failed", attempts: MAX_EMAIL_ATTEMPTS, next_attempt_at: null, subject: null, body: null });
  });

  it("never retries past Resend's idempotency window, so an email can't arrive twice", async () => {
    const msg = message();
    const { data: row } = await ctx.db
      .from("email_log")
      .insert({ to_address: msg.to, template: msg.template, entity: msg.entity, entity_id: msg.entityId, status: "failed", subject: msg.subject, body: msg.text, created_at: ago(EMAIL_RETRY_WINDOW_MS + 60_000), next_attempt_at: ago(1000) })
      .select("id")
      .single();

    const stub = stubResend();
    const result = await createResendEmail(ctx.db, "from@raceground.test", "re_test_key", stub.fetchImpl).retryDue();
    expect(result.givenUp).toBeGreaterThanOrEqual(1);
    expect(callsFor(stub, [row!.id])).toHaveLength(0);
    expect((await rows(msg.entityId))[0]).toMatchObject({ status: "failed", next_attempt_at: null, body: null, subject: null });
  });
});

describe("choosing the transport", () => {
  const base = {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "s".repeat(40),
    OPERATOR_TOKEN_SECRET: "o".repeat(40),
    QR_TOKEN_SECRET: "q".repeat(40),
  };

  it("uses the console by default", async () => {
    const email = createEmailSender(ctx.db, loadEnv(base));
    const msg = message();
    await email.send(msg);
    expect(await logRow(msg.entityId)).toMatchObject({ status: "sent", provider_id: "console" });
  });

  it("sends through Resend when the settings say so", async () => {
    const stub = stubResend();
    const email = createEmailSender(ctx.db, loadEnv({ ...base, EMAIL_TRANSPORT: "resend", RESEND_API_KEY: "re_chosen_key" }), stub.fetchImpl);
    const msg = message();

    await email.send(msg);
    expect(stub.calls).toHaveLength(1);
    expect(stub.calls[0]!.headers.Authorization).toBe("Bearer re_chosen_key");
    expect(await logRow(msg.entityId)).toMatchObject({ status: "sent" });
  });

  it("refuses to start with EMAIL_TRANSPORT=resend and no key", () => {
    expect(() => loadEnv({ ...base, EMAIL_TRANSPORT: "resend" })).toThrow(/RESEND_API_KEY/);
    expect(() => loadEnv({ ...base, EMAIL_TRANSPORT: "resend", RESEND_API_KEY: "re_a_key" })).not.toThrow();
  });

  it("refuses a key that isn't a Resend key", () => {
    expect(() => loadEnv({ ...base, EMAIL_TRANSPORT: "resend", RESEND_API_KEY: "not-a-resend-key" })).toThrow(/re_/);
  });
});
