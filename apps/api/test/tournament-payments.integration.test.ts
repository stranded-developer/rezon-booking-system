/**
 * Paid tournament entries through the Stripe webhook: an on-time payment confirms the entry, and a
 * payment that lands after the hold ended is refunded in full. A refund that fails must fail the
 * event, so it stays unprocessed and Stripe's next delivery tries the refund again. Stripe's network
 * calls are replaced; its webhook signing is the real one.
 */
import { randomBytes, randomUUID } from "node:crypto";
import Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call, testContext, type TestContext } from "./helpers.js";

const WEBHOOK_SECRET = `whsec_test_${randomBytes(16).toString("hex")}`;
const run = randomUUID().slice(0, 6);
const FEE = 2000;

let ctx: TestContext;
let tournamentId: string;
const checkouts: Record<string, any>[] = [];
const refunds: { payment_intent: string; idempotencyKey: string | undefined }[] = [];
let refundFails = false;

async function signUp(label: string) {
  const r = await call(ctx, "/tournaments/signup", {
    headers: { "x-forwarded-for": `10.8.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` },
    body: { tournamentId, customer: { name: `${label} ${run}`, email: `${label.toLowerCase()}-${run}@raceground.test` }, expectedTotalCents: FEE, acceptTerms: true },
  });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  expect(r.json.status).toBe("pending_payment");
  return r.json as { entryId: string; ref: string };
}

function completedEvent(entryId: string, email: string) {
  const checkout = checkouts.find((c) => c.metadata.tournament_entry_id === entryId)!;
  return JSON.stringify({
    id: `evt_test_${randomUUID()}`, object: "event", type: "checkout.session.completed", created: 1, livemode: false,
    data: {
      object: {
        id: checkout.id, object: "checkout.session", mode: "payment", currency: "aud", payment_status: "paid", amount_total: FEE,
        payment_intent: `pi_test_${entryId}`, customer_details: { email }, metadata: checkout.metadata,
      },
    },
  });
}

async function deliver(payload: string) {
  const signature = ctx.stripe!.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  const res = await ctx.app.request("/webhooks/stripe", { method: "POST", headers: { "stripe-signature": signature }, body: payload });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}

const processedAt = async (payload: string) =>
  (await ctx.db.from("stripe_events").select("processed_at").eq("id", JSON.parse(payload).id).single()).data?.processed_at ?? null;
const entryStatus = async (entryId: string) => (await ctx.db.from("tournament_entries").select("status").eq("id", entryId).single()).data!.status;

beforeAll(async () => {
  ctx = testContext({ STRIPE_SECRET_KEY: "sk_test_not_a_real_key", STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET });
  const stripe = ctx.stripe as any;
  stripe.checkout.sessions.create = async (params: Record<string, any>) => {
    const session = { id: `cs_test_${randomUUID()}`, url: "https://checkout.stripe.com/test", ...params };
    checkouts.push(session);
    return session;
  };
  stripe.refunds.create = async (params: { payment_intent: string }, options?: { idempotencyKey?: string }) => {
    if (refundFails) throw new Stripe.errors.StripeAPIError({ message: "Stripe is having a moment", type: "api_error" });
    refunds.push({ payment_intent: params.payment_intent, idempotencyKey: options?.idempotencyKey });
    return { id: `re_test_${randomUUID()}`, amount: FEE };
  };
  const { data, error } = await ctx.db
    .from("tournaments")
    .insert({ name: `Paid Cup ${run}`, starts_at: "2030-04-05T08:00:00Z", spots: 4, entry_fee_cents: FEE, published: true })
    .select("id")
    .single();
  if (error) throw error;
  tournamentId = data.id;
});

afterAll(async () => {
  await ctx.db.from("tournaments").update({ published: false }).eq("id", tournamentId);
});

describe("paid tournament entries", () => {
  it("confirms an entry paid while its spot is still held, with no refund", async () => {
    const e = await signUp("Ontime");
    const r = await deliver(completedEvent(e.entryId, `ontime-${run}@raceground.test`));
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(await entryStatus(e.entryId)).toBe("confirmed");
    expect(refunds.filter((x) => x.payment_intent === `pi_test_${e.entryId}`)).toHaveLength(0);
  });

  it("refunds a late payment, and a failed refund is retried on Stripe's next delivery instead of lost", async () => {
    const e = await signUp("Late");
    // The spot's hold ends before the payment arrives.
    const released = await ctx.db.rpc("tournament_release_hold", { p_entry: e.entryId });
    expect(released.error).toBeNull();
    const email = `late-${run}@raceground.test`;
    const payload = completedEvent(e.entryId, email);

    // First delivery: Stripe refuses the refund. The event fails and stays unprocessed.
    refundFails = true;
    try {
      const first = await deliver(payload);
      expect(first.status).toBe(502);
      expect(first.json.error.code).toBe("stripe_error");
    } finally {
      refundFails = false;
    }
    expect(await processedAt(payload)).toBeNull();
    expect(refunds.filter((x) => x.payment_intent === `pi_test_${e.entryId}`)).toHaveLength(0);

    // Stripe sends the same event again: this time the refund goes through.
    const second = await deliver(payload);
    expect(second.status, JSON.stringify(second.json)).toBe(200);
    expect(second.json).toMatchObject({ duplicate: false, handled: true });
    expect(await processedAt(payload)).not.toBeNull();
    expect(refunds.filter((x) => x.payment_intent === `pi_test_${e.entryId}`)).toEqual([
      { payment_intent: `pi_test_${e.entryId}`, idempotencyKey: `tournament-refund-${e.entryId}` },
    ]);
    expect(await entryStatus(e.entryId)).not.toBe("confirmed");

    const audit = (await ctx.db.from("audit_log").select("action, after").eq("entity", "tournament_entries").eq("entity_id", e.entryId).eq("action", "tournament.payment_refunded")).data!;
    expect(audit).toHaveLength(1);
    expect(audit[0]!.after).toMatchObject({ reason: "hold_expired", amount_cents: FEE, payment_intent: `pi_test_${e.entryId}` });

    const mail = ctx.email.outbox.filter((m) => m.entityId === `${e.entryId}:refunded`);
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ template: "tournament_payment_refunded", to: email });
    expect(mail[0]!.text).toContain("$20.00");

    // A third delivery of the same event changes nothing.
    const third = await deliver(payload);
    expect(third.json).toMatchObject({ duplicate: true });
    expect(refunds.filter((x) => x.payment_intent === `pi_test_${e.entryId}`)).toHaveLength(1);
  });
});
