/**
 * Gift cards end to end through the API (D121–D125): the price, the order, the payment event, packing
 * and posting, then using the card online and at the till. Stripe's network calls are replaced; its
 * webhook signing is the real one.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAusPost, postcodeInState, trackingFromScan } from "../src/services/postage.js";
import { call, cleanupTestData, finishOpenWork, makeStaff, operatorToken, PASSWORD, signIn, testContext, useOpeningHours, type CallOptions, type TestContext, type TestStaff } from "./helpers.js";

const WEBHOOK_SECRET = `whsec_test_${randomBytes(16).toString("hex")}`;
const run = randomUUID().slice(0, 6);
/** A Wednesday at 11:00 in Sydney: within the cards' three years, and clear of every other test. */
const NOW = "2028-07-05T01:00:00Z";
const DAY = "2028-07-07";

let ctx: TestContext;
let owner: TestStaff;
let op: string;
let restoreHours: () => Promise<void>;
let original: { gift_fallback_shipping_cents: number; bookings_open_from: string | null; booking_alert_email: string | null };
let products: { id: string; name: string; minutes: number; priceCents: number }[];
const checkouts: Record<string, any>[] = [];
const refunds: string[] = [];

const ip = () => `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const api = (path: string, opts: CallOptions = {}) => call(ctx, path, { ...opts, headers: { "x-forwarded-for": ip(), ...opts.headers } });
async function staff(path: string, opts: { method?: string; body?: unknown } = {}) {
  const r = await call(ctx, path, { jwt: owner.jwt, operatorToken: op, ...opts });
  op = r.headers.get("X-Operator-Token") ?? op;
  return r;
}
const product = (minutes: number) => products.find((p) => p.minutes === minutes)!;
const address = { recipient: "Max Racer", line1: "1 Pit Lane", suburb: "Alexandria", state: "NSW", postcode: "2015" };
const buyer = { name: "Gina Giver", email: `gina-${run}@raceground.test` };

async function buy(items: { productId: string; quantity: number }[]) {
  const q = await api("/gift-cards/quote", { body: { items, postcode: "2015", state: "NSW" } });
  expect(q.status, JSON.stringify(q.json)).toBe(200);
  const r = await api("/gift-cards/orders", { body: { items, buyer, address, expectedTotalCents: q.json.quote.totalCents, acceptTerms: true } });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  return { ...(r.json as { orderId: string; ref: string; token: string; checkoutUrl: string }), totalCents: q.json.quote.totalCents as number };
}

async function deliver(type: string, orderId: string, amount: number) {
  const checkout = checkouts.find((c) => c.metadata.gift_order_id === orderId)!;
  const payload = JSON.stringify({
    id: `evt_test_${randomUUID()}`, object: "event", type, created: 1, livemode: false,
    data: { object: { id: checkout.id, object: "checkout.session", mode: "payment", currency: "aud", payment_status: "paid", amount_total: amount, payment_intent: `pi_test_${orderId}`, metadata: checkout.metadata } },
  });
  const signature = ctx.stripe!.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  const res = await ctx.app.request("/webhooks/stripe", { method: "POST", headers: { "stripe-signature": signature }, body: payload });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

async function blankCards(minutes: number, count: number): Promise<string[]> {
  const r = await staff("/admin/referral-codes/gift-cards", { body: { productId: product(minutes).id, count } });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  return r.json.codes.map((c: { code: string }) => c.code);
}

beforeAll(async () => {
  ctx = testContext({ STRIPE_SECRET_KEY: "sk_test_not_a_real_key", STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET });
  const stripe = ctx.stripe as any;
  stripe.checkout.sessions.create = async (params: Record<string, any>) => {
    const session = { id: `cs_test_${randomUUID()}`, url: "https://checkout.stripe.com/test", ...params };
    checkouts.push(session);
    return session;
  };
  stripe.refunds.create = async (params: { payment_intent: string }) => {
    refunds.push(params.payment_intent);
    return { id: `re_test_${randomUUID()}` };
  };
  owner = await makeStaff(ctx, "superadmin", "7531", "gift-owner");
  op = await operatorToken(ctx, owner);
  await finishOpenWork(ctx, owner.id);
  restoreHours = await useOpeningHours(ctx);
  original = (await ctx.db.from("venue_settings").select("gift_fallback_shipping_cents, bookings_open_from, booking_alert_email").eq("id", 1).single()).data!;
  await ctx.db.from("venue_settings").update({ gift_fallback_shipping_cents: 1200, bookings_open_from: null, booking_alert_email: `venue-${run}@raceground.test` }).eq("id", 1);
  products = (await api("/public/gift-cards")).json.products;
});

afterAll(async () => {
  ctx.clock.real();
  // Shared venue state first, so a setup that failed part-way can't leave it changed for later files.
  await restoreHours?.();
  if (original) await ctx.db.from("venue_settings").update(original).eq("id", 1);
  if (products) await ctx.db.from("gift_card_products").update({ follow_session_price: false }).in("id", products.map((p) => p.id));
  await finishOpenWork(ctx, owner.id);
  await cleanupTestData(ctx);
});

describe("Australia Post's postage price", () => {
  const ok = (cost: string) => async () => new Response(JSON.stringify({ postage_result: { total_cost: cost } }));
  const parcel = { fromPostcode: "2015", toPostcode: "3000", weightGrams: 60 };

  it("asks for a parcel of this weight between these postcodes, and remembers the answer", async () => {
    const asked: { url: URL; key: string | null }[] = [];
    const quoter = createAusPost("test-key-123456", (async (url: string, init: RequestInit) => {
      asked.push({ url: new URL(url), key: new Headers(init.headers).get("AUTH-KEY") });
      return ok("11.15")();
    }) as unknown as typeof fetch);
    expect(await quoter.quote(parcel)).toBe(1115);
    expect(await quoter.quote(parcel)).toBe(1115);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.key).toBe("test-key-123456");
    expect(Object.fromEntries(asked[0]!.url.searchParams)).toMatchObject({ from_postcode: "2015", to_postcode: "3000", weight: "0.06", service_code: "AUS_PARCEL_REGULAR" });
  });

  it("never throws: no key, down, timed out or nonsense all mean 'can't say'", async () => {
    let calls = 0;
    const failing = (f: () => Promise<Response>) => createAusPost("test-key-123456", (async () => (calls++, f())) as unknown as typeof fetch).quote(parcel);
    expect(await createAusPost(undefined).quote(parcel)).toBeNull();
    expect(await failing(async () => { throw new Error("timeout"); })).toBeNull();
    expect(calls).toBe(2); // one retry
    expect(await failing(async () => new Response("busy", { status: 503 }))).toBeNull();
    expect(await failing(async () => new Response("no", { status: 403 }))).toBeNull();
    expect(await failing(ok("free"))).toBeNull();
  });

  it("reads the tracking number out of a label's barcode, or takes it typed", () => {
    expect(trackingFromScan("0199312650999998912ABC123456701")).toBe("2ABC123456701");
    expect(trackingFromScan("]C10199312650999998912ABC123456701")).toBe("2ABC123456701");
    expect(trackingFromScan(" 2abc 1234 56701 ")).toBe("2ABC123456701");
  });

  it("knows which state a postcode is in", () => {
    expect([postcodeInState("2015", "NSW"), postcodeInState("2600", "ACT"), postcodeInState("0800", "NT"), postcodeInState("3000", "NSW")]).toEqual([true, true, true, false]);
  });
});

describe("what a gift card costs", () => {
  it("sells three session cards at their typed-in prices", () => {
    expect(products.map((p) => [p.minutes, p.priceCents])).toEqual([[60, 5800], [90, 9300], [120, 11600]]);
  });

  it("adds Australia Post's price, or the fallback when it can't say", async () => {
    const body = { items: [{ productId: product(60).id, quantity: 2 }], postcode: "2015", state: "NSW" };
    ctx.postage.cents = 1115;
    expect((await api("/gift-cards/quote", { body })).json.quote).toMatchObject({ itemsCents: 11600, shippingCents: 1115, shippingSource: "auspost", totalCents: 12715, gstCents: 1156 });
    ctx.postage.cents = null;
    expect((await api("/gift-cards/quote", { body })).json.quote).toMatchObject({ shippingCents: 1200, shippingSource: "fallback", totalCents: 12800 });
  });

  it("refuses a postcode from another state, and too many cards", async () => {
    const items = [{ productId: product(60).id, quantity: 1 }];
    expect((await api("/gift-cards/quote", { body: { items, postcode: "3000", state: "NSW" } })).json.error.code).toBe("postcode_mismatch");
    const many = [{ productId: product(60).id, quantity: 15 }, { productId: product(90).id, quantity: 15 }];
    expect((await api("/gift-cards/quote", { body: { items: many, postcode: "2015", state: "NSW" } })).status).toBe(422);
  });

  it("can follow the race price instead, and go back (D122)", async () => {
    const { data: double } = await ctx.db.from("experiences").select("id, price_cents").eq("key", "double_race").single();
    const { data: single } = await ctx.db.from("experiences").select("id, price_cents").eq("key", "quick_race").single();
    try {
      const on = await staff(`/admin/gift-cards/${product(90).id}`, { method: "PATCH", body: { followSessionPrice: true } });
      expect(on.json.product).toMatchObject({ followSessionPrice: true, priceCents: double!.price_cents + single!.price_cents, manualPriceCents: 9300 });
      await ctx.db.from("experiences").update({ price_cents: double!.price_cents + 400 }).eq("id", double!.id);
      const price = async () => (await api("/public/gift-cards")).json.products.find((p: { minutes: number }) => p.minutes === 90).priceCents;
      expect(await price()).toBe(double!.price_cents + single!.price_cents + 400);
      // The typed-in ones don't move.
      expect((await api("/public/gift-cards")).json.products.find((p: { minutes: number }) => p.minutes === 60).priceCents).toBe(5800);
      const order = await buy([{ productId: product(90).id, quantity: 1 }]);
      expect(order.totalCents).toBe(double!.price_cents + single!.price_cents + 400 + 1200);
      await staff(`/admin/gift-cards/${product(90).id}`, { method: "PATCH", body: { followSessionPrice: false } });
      expect(await price()).toBe(9300);
    } finally {
      await ctx.db.from("experiences").update({ price_cents: double!.price_cents }).eq("id", double!.id);
    }
  });
});

describe("an order, from paying to playing", () => {
  let order: Awaited<ReturnType<typeof buy>>;
  let cards: string[];
  const view = () => api(`/gift-cards/orders/${order.ref}?token=${encodeURIComponent(order.token)}`);

  it("goes to Stripe for the cards plus postage", async () => {
    order = await buy([{ productId: product(60).id, quantity: 2 }, { productId: product(90).id, quantity: 1 }]);
    const checkout = checkouts.find((c) => c.metadata.gift_order_id === order.orderId)!;
    expect(checkout.line_items.reduce((sum: number, l: any) => sum + l.quantity * l.price_data.unit_amount, 0)).toBe(5800 * 2 + 9300 + 1200);
    expect((await view()).json.order).toMatchObject({ status: "held", trackingUrl: null });
  });

  it("refuses a total that isn't today's", async () => {
    const r = await api("/gift-cards/orders", { body: { items: [{ productId: product(60).id, quantity: 1 }], buyer, address, expectedTotalCents: 100, acceptTerms: true } });
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("quote_changed");
  });

  it("is confirmed by the payment: the customer gets the link at once, the venue is told", async () => {
    expect((await deliver("checkout.session.completed", order.orderId, order.totalCents)).json).toMatchObject({ handled: true });
    const mail = ctx.email.outbox.filter((m) => m.entityId === `${order.orderId}:confirmed`);
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ to: buyer.email });
    expect(mail[0]!.text).toContain("Your gift card is on the way.");
    expect(mail[0]!.text).toContain(`/gift-cards/${order.ref}?token=${encodeURIComponent(order.token)}`);
    const alert = ctx.email.outbox.find((m) => m.entityId === `${order.orderId}:alert`)!;
    expect(alert.to).toBe(`venue-${run}@raceground.test`);
    expect(alert.text).toContain("1 Pit Lane");

    // Stripe sends events again; nothing happens twice.
    await deliver("checkout.session.completed", order.orderId, order.totalCents);
    expect((await ctx.db.from("payments").select("amount_cents").eq("gift_card_order_id", order.orderId)).data).toEqual([{ amount_cents: order.totalCents }]);
    expect(ctx.email.outbox.filter((m) => m.entityId === `${order.orderId}:confirmed`)).toHaveLength(1);
  });

  it("never shows an order on the wrong link", async () => {
    expect((await api(`/gift-cards/orders/${order.ref}?token=${randomBytes(32).toString("base64url")}`)).status).toBe(404);
  });

  it("sells nothing on a blank card", async () => {
    cards = [...(await blankCards(60, 2)), ...(await blankCards(90, 1))];
    expect((await api("/public/referral/check", { body: { code: cards[0] } })).json).toMatchObject({ valid: false, reason: "not_activated" });
  });

  it("waits in the back office until the right cards and a label are scanned", async () => {
    const waiting = (await staff("/admin/gift-orders")).json.orders.find((o: { id: string }) => o.id === order.orderId);
    expect(waiting).toMatchObject({ status: "paid", recipient_name: "Max Racer" });
    expect(waiting.token_hash).toBeUndefined();

    const wrong = await staff(`/admin/gift-orders/${order.orderId}/post`, { body: { codes: cards.slice(0, 2), trackingNumber: "2ABC123456701" } });
    expect(wrong.json.error.code).toBe("cards_mismatch");
    const r = await staff(`/admin/gift-orders/${order.orderId}/post`, { body: { codes: cards.map((c) => `rg:r:${c}`), trackingNumber: "0199312650999998912ABC123456701" } });
    expect(r.status, JSON.stringify(r.json)).toBe(200);

    // The same link now leads to Australia Post.
    expect((await view()).json.order).toMatchObject({ status: "posted", trackingUrl: "https://auspost.com.au/mypost/track/details/2ABC123456701" });
    expect(ctx.email.outbox.find((m) => m.entityId === `${order.orderId}:posted`)!.text).toContain("track/details/2ABC123456701");
    expect((await staff("/admin/gift-orders")).json.orders.some((o: { id: string }) => o.id === order.orderId)).toBe(false);
    const done = (await staff("/admin/gift-orders?show=all")).json.orders.find((o: { id: string }) => o.id === order.orderId);
    expect(done.cards.map((c: { code: string }) => c.code).sort()).toEqual([...cards].sort());
  });

  it("books a free simulator session online, once, up to its length", async () => {
    ctx.clock.set(NOW);
    const body = { experienceKey: "double_race", date: DAY, startTime: "16:00", referralCode: cards[0] };
    expect((await api("/public/referral/check", { body: { code: cards[0] } })).json).toMatchObject({ valid: true, giftCardMinutes: 60 });
    expect((await api("/public/quote", { body: { ...body, durationMinutes: 90 } })).json.error.code).toBe("gift_card_too_short");
    expect((await api("/public/quote", { body: { ...body, partySize: 2 } })).json.error.code).toBe("gift_card_one_person");
    const { data: table } = await ctx.db.from("resource_types").select("id").eq("key", "billiard").single();
    expect((await api("/public/quote", { body: { resourceTypeId: table!.id, durationMinutes: 60, date: DAY, startTime: "16:00", referralCode: cards[0] } })).json.error.code).toBe("gift_card_wrong_session");

    expect((await api("/public/quote", { body })).json.quote.totalCents).toBe(0);
    const hold = await api("/bookings/hold", { body: { ...body, customer: { name: "Max Racer", email: `max-${run}@raceground.test` }, expectedTotalCents: 0, acceptTerms: true } });
    expect(hold.json.status, JSON.stringify(hold.json)).toBe("confirmed");
    expect((await api("/public/referral/check", { body: { code: cards[0] } })).json).toMatchObject({ valid: false, reason: "used_up" });

    // Cancelled in time, the card works again.
    const cancel = await api(`/bookings/${hold.json.ref}/cancel`, { body: { token: hold.json.token, expectedRefundCents: 0 } });
    expect(cancel.status, JSON.stringify(cancel.json)).toBe(200);
    expect((await api("/public/referral/check", { body: { code: cards[0] } })).json.valid).toBe(true);
    ctx.clock.real();
  });

  it("pays for a package at the till, and comes back if the sale is voided", async () => {
    ctx.clock.set(NOW);
    op = await operatorToken(ctx, owner);
    const { data: sims } = await ctx.db.from("resources").select("id, resource_types!inner(key)").eq("resource_types.key", "sim").eq("active", true).order("sort");
    const { data: exps } = await ctx.db.from("experiences").select("id, key").in("key", ["double_race", "sim_120"]);
    const id = (key: string) => exps!.find((e) => e.key === key)!.id;
    const ask = (experience: string, code: string) => staff("/pos/packages/quote", { body: { resourceId: sims![0]!.id, experienceId: id(experience), referralCode: code } });
    expect((await ask("sim_120", cards[1]!)).json.error.code).toBe("gift_card_too_short");
    const quote = await ask("double_race", cards[1]!);
    expect(quote.json.quote, JSON.stringify(quote.json)).toMatchObject({ totalCents: 0 });
    const valid = async () => (await api("/public/referral/check", { body: { code: cards[1] } })).json.valid;
    const sale = await staff("/pos/packages", {
      body: { resourceId: sims![0]!.id, experienceId: id("double_race"), referralCode: cards[1], expectedTotalCents: 0, tender: { method: "free" } },
    });
    expect(sale.status, JSON.stringify(sale.json)).toBe(201);
    expect(await valid()).toBe(false);
    const voided = await staff(`/admin/sales/${sale.json.sessionId}/void`, { body: { reason: "Wrong simulator" } });
    expect(voided.status, JSON.stringify(voided.json)).toBe(200);
    expect(await valid()).toBe(true);
    ctx.clock.real();
    op = await operatorToken(ctx, owner);
  });

  it("books for a member too: the card replaces their member price (D124)", async () => {
    ctx.clock.set(NOW);
    const { data: customer } = await ctx.db.from("customers").insert({ name: "Mia Member", email: `mia-${run}@raceground.test` }).select("id").single();
    const { data: user } = await ctx.db.auth.admin.createUser({ email: `mia-${run}@raceground.test`, password: PASSWORD, email_confirm: true });
    const { data: tier } = await ctx.db.from("membership_tiers").select("id").eq("name", "Gold").single();
    await ctx.db.from("members").insert({ customer_id: customer!.id, tier_id: tier!.id, status: "active", current_period_end: "2028-08-01T00:00:00Z" });
    const jwt = await signIn(ctx, `mia-${run}@raceground.test`);
    const body = { experienceKey: "double_race", date: DAY, startTime: "18:00", referralCode: cards[0] };
    expect((await api("/me", { jwt })).status).toBe(200);
    const promo = (await ctx.db.from("referral_codes").insert({ discount_type: "percent", discount_value: 1000, max_uses: 1 }).select("code").single()).data!.code as string;
    expect((await api("/public/quote", { jwt, body: { ...body, referralCode: promo } })).json.error.code).toBe("member_and_referral");
    expect((await api("/public/quote", { jwt, body })).json.quote).toMatchObject({ totalCents: 0, member: null });
    const hold = await api("/bookings/hold", { jwt, body: { ...body, expectedTotalCents: 0, acceptTerms: true } });
    expect(hold.json.status, JSON.stringify(hold.json)).toBe("confirmed");
    const { data: booking } = await ctx.db.from("bookings").select("customer_id, member_id").eq("id", hold.json.bookingId).single();
    expect(booking).toEqual({ customer_id: customer!.id, member_id: null });
    ctx.clock.real();
    await ctx.db.auth.admin.deleteUser(user.user!.id);
  });
});

describe("a gift card with a code of your own (D134)", () => {
  const own = `XMAS-${run.toUpperCase()}`;

  it("is made from what staff type, in capitals, once", async () => {
    const r = await staff("/admin/referral-codes/gift-cards", { body: { productId: product(60).id, count: 1, code: ` ${own.toLowerCase()} ` } });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json.codes).toEqual([expect.objectContaining({ code: own, kind: "gift_card", gift_minutes: 60, activated_at: null })]);

    const again = await staff("/admin/referral-codes/gift-cards", { body: { productId: product(90).id, count: 1, code: own.toLowerCase() } });
    expect(again.status).toBe(409);
    expect(again.json.error).toMatchObject({ code: "code_exists", message: `The code ${own} already exists. Choose another one.` });
    expect((await staff("/admin/referral-codes/gift-cards", { body: { productId: product(60).id, count: 2, code: `B${own}` } })).status).toBe(422);
    for (const bad of ["AB", "-XMAS", "XMAS 2026", "A".repeat(21)]) {
      expect((await staff("/admin/referral-codes/gift-cards", { body: { productId: product(60).id, count: 1, code: bad } })).status).toBe(422);
    }
    expect((await api("/public/referral/check", { body: { code: own } })).json).toMatchObject({ valid: false, reason: "not_activated" });
  });

  it("is posted with an order like any card, then works", async () => {
    const order = await buy([{ productId: product(60).id, quantity: 1 }]);
    await deliver("checkout.session.completed", order.orderId, order.totalCents);
    const r = await staff(`/admin/gift-orders/${order.orderId}/post`, { body: { codes: [own.toLowerCase()], trackingNumber: "2ABC123456702" } });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect((await api("/public/referral/check", { body: { code: own.toLowerCase() } })).json).toMatchObject({ valid: true });
  });
});

describe("a card switched on by hand (D136)", () => {
  const switchOn = (code: string, reason: string) => staff("/admin/gift-cards/switch-on", { body: { code, reason } });

  it("a cashier can do it, with a reason, and it is logged", async () => {
    const cashier = await makeStaff(ctx, "cashier", "8642", "gift-cashier");
    const token = await operatorToken(ctx, cashier);
    const [code] = await blankCards(60, 1);
    const ask = (reason: string) => call(ctx, "/pos/gift-cards/switch-on", { jwt: cashier.jwt, operatorToken: token, body: { code: `rg:r:${code}`, reason } });
    expect((await ask(" ")).status).toBe(422);
    const r = await ask("Prize for the quiz night");
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json.card).toMatchObject({ code, minutes: 60 });

    const { data: row } = await ctx.db.from("referral_codes").select("id, activated_by, gift_order_id").eq("code", code!).single();
    expect(row).toMatchObject({ activated_by: cashier.id, gift_order_id: null });
    const { data: log } = await ctx.db.from("audit_log").select("actor_staff_id, reason").eq("action", "gift_card.switched_on").eq("entity_id", row!.id);
    expect(log).toEqual([{ actor_staff_id: cashier.id, reason: "Prize for the quiz night" }]);
    expect((await ask("Once more")).json.error.code).toBe("already_on");
    // The back office's own route is for the owner only.
    expect((await call(ctx, "/admin/gift-cards/switch-on", { jwt: cashier.jwt, operatorToken: token, body: { code, reason: "Not allowed" } })).status).toBe(403);
  });

  it("then books a session online without any order, once", async () => {
    const [code] = await blankCards(60, 1);
    expect((await switchOn(code!, "Sold at the counter")).status).toBe(200);
    ctx.clock.set(NOW);
    const body = { experienceKey: "double_race", date: DAY, startTime: "20:00", referralCode: code };
    const hold = await api("/bookings/hold", { body: { ...body, customer: { name: "Max Racer", email: `on-${run}@raceground.test` }, expectedTotalCents: 0, acceptTerms: true } });
    expect(hold.json.status, JSON.stringify(hold.json)).toBe("confirmed");
    expect((await api("/public/referral/check", { body: { code } })).json).toMatchObject({ valid: false, reason: "used_up" });
    ctx.clock.real();
  });

  it("can still be packed, next to a blank one; the buyer's email lists both codes", async () => {
    const [on, blank] = await blankCards(60, 2);
    await switchOn(on!, "Switched on early");
    const before = (await ctx.db.from("referral_codes").select("activated_at, valid_until").eq("code", on!).single()).data!;
    const order = await buy([{ productId: product(60).id, quantity: 2 }]);
    await deliver("checkout.session.completed", order.orderId, order.totalCents);
    const r = await staff(`/admin/gift-orders/${order.orderId}/post`, { body: { codes: [on, blank], trackingNumber: "2ABC123456703" } });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect((await ctx.db.from("referral_codes").select("activated_at, valid_until").eq("code", on!).single()).data).toEqual(before);
    const text = ctx.email.outbox.find((m) => m.entityId === `${order.orderId}:posted`)!.text;
    expect(text).toContain(`- 1 hour session: code ${on}, valid until `);
    expect(text).toContain(`- 1 hour session: code ${blank}, valid until `);
    expect((await api("/public/referral/check", { body: { code: blank } })).json.valid).toBe(true);
  });

  it("refuses an ordinary referral code and one that doesn't exist", async () => {
    const promo = (await ctx.db.from("referral_codes").insert({ discount_type: "percent", discount_value: 1000, max_uses: 1 }).select("code").single()).data!.code as string;
    expect((await switchOn(promo, "Try it")).json.error.code).toBe("not_gift_card");
    expect((await switchOn("NOPE-NOPE", "Try it")).status).toBe(404);
  });
});

describe("an order that isn't finished", () => {
  it("is refunded in full before it's posted", async () => {
    const order = await buy([{ productId: product(120).id, quantity: 1 }]);
    expect((await staff(`/admin/gift-orders/${order.orderId}/refund`, { body: { reason: "Not paid yet" } })).status).toBe(409);
    await deliver("checkout.session.completed", order.orderId, order.totalCents);
    const r = await staff(`/admin/gift-orders/${order.orderId}/refund`, { body: { reason: "Changed their mind" } });
    expect(r.json.result, JSON.stringify(r.json)).toEqual({ refundCents: order.totalCents });
    expect(refunds).toEqual([`pi_test_${order.orderId}`]);
    expect((await staff(`/admin/gift-orders/${order.orderId}/refund`, { body: { reason: "Again please" } })).status).toBe(409);
    expect(refunds).toHaveLength(1);
  });

  it("is dropped when the checkout runs out", async () => {
    const order = await buy([{ productId: product(60).id, quantity: 1 }]);
    await deliver("checkout.session.expired", order.orderId, 0);
    expect((await api(`/gift-cards/orders/${order.ref}?token=${encodeURIComponent(order.token)}`)).json.order.status).toBe("expired");
  });
});
