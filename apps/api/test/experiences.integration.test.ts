/**
 * Experiences, promotional prices, tournaments and site events (D65–D70), against local Supabase
 * on a fixed clock: Monday 11 Feb 2030, 09:00 Sydney (AEDT, +11).
 *
 * Uses its own resource type, experiences and promotions, so earlier runs never overlap and the
 * launch data is never relied on for the arithmetic. Stripe is not called: every entry priced here
 * is $0, and paid checkouts go through the same code as bookings, covered elsewhere.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppDeps } from "../src/context.js";
import { bookingsForDay } from "../src/services/bookings.js";
import { call, testContext, useOpeningHours, type CallOptions, type TestContext } from "./helpers.js";

const at = (hhmm: string, day = "2030-02-11") => `${day}T${hhmm}:00+11:00`;
const run = randomUUID().slice(0, 8);

let ctx: TestContext;
let typeId: string;
const resourceIds: string[] = [];
let quickId: string;
let doubleId: string;
let happyPromoId: string;
let studentPromoId: string;
let tournamentId: string;
let freeTournamentId: string;
let eventId: string;

const randomIp = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const api = (path: string, opts: CallOptions = {}) =>
  call(ctx, path, { ...opts, headers: { "x-forwarded-for": randomIp(), ...opts.headers } });

const quickKey = `test_quick_${run}`;
const doubleKey = `test_double_${run}`;

/** Saturday, so the venue's own weekday happy hour can never interfere. */
const SAT = "2030-02-16";
const quote = (over: Record<string, unknown> = {}) => api("/public/quote", { body: { experienceKey: quickKey, date: SAT, startTime: "17:00", ...over } });

/** Restores the venue's real opening hours once this file is done. */
let restoreHours: () => Promise<void>;

beforeAll(async () => {
  ctx = testContext();
  ctx.clock.set(at("09:00"));

  const { data: type, error } = await ctx.db
    .from("resource_types")
    .insert({ key: `test_xp_${run}`, name: `Test Rig ${run}`, base_rate_cents: 6000, min_minutes: 15, sort: 991 })
    .select("id")
    .single();
  if (error) throw error;
  typeId = type.id;

  const { data: resources, error: resourceError } = await ctx.db
    .from("resources")
    .insert([
      { resource_type_id: typeId, label: "Rig A", sort: 1 },
      { resource_type_id: typeId, label: "Rig B", sort: 2 },
    ])
    .select("id, sort");
  if (resourceError) throw resourceError;
  resourceIds.push(...resources.sort((x, y) => x.sort - y.sort).map((r) => r.id));

  const { data: exps, error: expError } = await ctx.db
    .from("experiences")
    .insert([
      { key: quickKey, resource_type_id: typeId, name: "Test Quick Race", tagline: "Single session", minutes: 30, price_cents: 3500, badges: [], sort: 1 },
      { key: doubleKey, resource_type_id: typeId, name: "Test Double Race", minutes: 60, price_cents: 5800, badges: ["Most popular"], sort: 2 },
    ])
    .select("id, key");
  if (expError) throw expError;
  quickId = exps.find((e) => e.key === quickKey)!.id;
  doubleId = exps.find((e) => e.key === doubleKey)!.id;

  const { data: promos, error: promoError } = await ctx.db
    .from("experience_promos")
    .insert([
      { experience_id: quickId, name: "Test Happy Hour", days_of_week: [1, 2, 3, 4, 5, 6, 7], start_time: "12:00", end_time: "15:00", price_cents: 2900, claimed: false },
      { experience_id: quickId, name: "Test Student", days_of_week: [1, 2, 3, 4, 5, 6, 7], start_time: "00:00", end_time: "24:00", price_cents: 3200, claimed: true },
      { experience_id: doubleId, name: "Test Happy Hour", days_of_week: [1, 2, 3, 4, 5, 6, 7], start_time: "12:00", end_time: "15:00", price_cents: 4900, claimed: false },
      // Cheaper than Happy Hour, but only on request: it must never become a "from" price.
      { experience_id: doubleId, name: "Test Insider", days_of_week: [1, 2, 3, 4, 5, 6, 7], start_time: "00:00", end_time: "24:00", price_cents: 4000, claimed: true },
    ])
    .select("id, name, experience_id");
  if (promoError) throw promoError;
  happyPromoId = promos.find((p) => p.experience_id === quickId && p.name === "Test Happy Hour")!.id;

  // Booked by the hour, the rig is half price from 12:00 to 15:00 on Saturdays: a rate band, as
  // the venue's billiards happy hour is (D74). Only this run's own type has it.
  const { error: bandError } = await ctx.db
    .from("rate_bands")
    .insert({ resource_type_id: typeId, days_of_week: [6], start_time: "12:00", end_time: "15:00", rate_cents: 3000 });
  if (bandError) throw bandError;
  studentPromoId = promos.find((p) => p.name === "Test Student")!.id;

  const { data: tournaments, error: tError } = await ctx.db
    .from("tournaments")
    .insert([
      { name: `Test Cup ${run}`, blurb: "The big one", starts_at: at("19:00", "2030-03-01"), spots: 2, entry_fee_cents: 2000, published: true },
      { name: `Test Free Cup ${run}`, starts_at: at("19:00", "2030-03-08"), spots: 1, entry_fee_cents: 0, published: true },
      { name: `Test Draft ${run}`, starts_at: at("19:00", "2030-03-15"), spots: 8, entry_fee_cents: 2000, published: false },
    ])
    .select("id, entry_fee_cents, published, spots");
  if (tError) throw tError;
  tournamentId = tournaments.find((t) => t.published && t.entry_fee_cents === 2000)!.id;
  freeTournamentId = tournaments.find((t) => t.entry_fee_cents === 0)!.id;

  const { data: event, error: eventError } = await ctx.db
    .from("site_events")
    .insert({ title: `Test Event ${run}`, body: "Come along", detail: "$2,000 prize pool", cta_label: "Enter", cta_url: "/tournaments", as_popup: true, as_banner: true })
    .select("id")
    .single();
  if (eventError) throw eventError;
  eventId = event.id;
  restoreHours = await useOpeningHours(ctx);
});

afterAll(async () => {
  await restoreHours();
  // The venue's own rate bands are checked elsewhere; this run's must not outlive it.
  await ctx.db.from("rate_bands").delete().eq("resource_type_id", typeId);
  await ctx.db.from("bookings").update({ status: "expired" }).in("resource_id", resourceIds).eq("status", "held");
  await ctx.db.from("tournament_entries").update({ status: "expired" }).in("tournament_id", [tournamentId, freeTournamentId]).eq("status", "held");
  await ctx.db.from("experiences").update({ active: false }).in("id", [quickId, doubleId]);
  await ctx.db.from("resources").update({ active: false }).in("id", resourceIds);
  await ctx.db.from("resource_types").update({ active: false }).eq("id", typeId);
  await ctx.db.from("site_events").update({ active: false }).eq("id", eventId);
  await ctx.db.from("tournaments").update({ published: false }).in("id", [tournamentId, freeTournamentId]);
});

describe("public config", () => {
  it("publishes experiences with their promotional prices and a 'from' price", async () => {
    const r = await api("/public/config");
    expect(r.status).toBe(200);
    const quick = r.json.experiences.find((e: { key: string }) => e.key === quickKey);
    expect(quick).toMatchObject({ name: "Test Quick Race", minutes: 30, priceCents: 3500, tagline: "Single session", buttonLabel: null });
    // "From" is the cheapest price anyone could pay without asking, so the claimed $32 is ignored.
    expect(quick.fromPriceCents).toBe(2900);
    expect(quick.promos).toHaveLength(2);
    const double = r.json.experiences.find((e: { key: string }) => e.key === doubleKey);
    expect(double).toMatchObject({ minutes: 60, priceCents: 5800, badges: ["Most popular"] });
    // Its cheapest promotion is the $40 one, but that has to be asked for, so "from" stays $49.
    expect(double.fromPriceCents).toBe(4900);
    expect(double.promos).toHaveLength(2);
  });

  it("publishes the tiers' listed perks and the active site events", async () => {
    const r = await api("/public/config");
    expect(Array.isArray(r.json.tiers[0].perks)).toBe(true);
    const event = r.json.events.find((e: { id: string }) => e.id === eventId);
    expect(event).toMatchObject({ title: `Test Event ${run}`, detail: "$2,000 prize pool", ctaLabel: "Enter", asPopup: true, asBanner: true });
  });

  it("hides an event whose window has not opened yet", async () => {
    await ctx.db.from("site_events").update({ show_from: at("09:00", "2030-06-01") }).eq("id", eventId);
    const r = await api("/public/config");
    expect(r.json.events.find((e: { id: string }) => e.id === eventId)).toBeUndefined();
    await ctx.db.from("site_events").update({ show_from: null }).eq("id", eventId);
  });
});

describe("availability for an experience", () => {
  it("counts spots at the experience's own length, not at one session", async () => {
    // Rig A is busy 17:00–17:45, so a 30-minute Quick Race at 18:00 fits on both rigs,
    // but a 60-minute Double Race at 17:00 fits on neither... and at 18:00 on both.
    await ctx.db.from("bookings").insert({
      resource_id: resourceIds[0]!,
      customer_id: (await ctx.db.from("customers").insert({ name: `Blocker ${run}`, email: `blocker-${run}@raceground.test` }).select("id").single()).data!.id,
      period: `[${at("17:00", SAT)},${at("17:45", SAT)})`,
      status: "confirmed",
      total_cents: 0,
      gst_cents: 0,
      pricing_snapshot: {},
    });

    const quick = await api(`/public/availability?experience=${quickKey}&date=${SAT}`);
    expect(quick.status, JSON.stringify(quick.json)).toBe(200);
    expect(quick.json.experience).toMatchObject({ key: quickKey, minutes: 30 });
    expect(quick.json.requiredMinutes).toBe(30);
    expect(quick.json.slots.find((s: { time: string }) => s.time === "17:00").availableResources).toBe(1);
    expect(quick.json.slots.find((s: { time: string }) => s.time === "18:00").availableResources).toBe(2);

    const dbl = await api(`/public/availability?experience=${doubleKey}&date=${SAT}`);
    expect(dbl.json.requiredMinutes).toBe(60);
    // Rig A is busy at 17:00, so a Double Race can only go on Rig B.
    expect(dbl.json.slots.find((s: { time: string }) => s.time === "17:00").availableResources).toBe(1);

    // The case that matters: at 16:30 Rig A has exactly 30 minutes free before the booking.
    // That is enough for a Quick Race and not enough for a Double Race, so counting spots at
    // one session rather than at the experience's own length would overstate the Double Race.
    expect(quick.json.slots.find((s: { time: string }) => s.time === "16:30").availableResources).toBe(2);
    expect(dbl.json.slots.find((s: { time: string }) => s.time === "16:30").availableResources).toBe(1);
    // The last Double Race of the day has to finish by 21:00.
    expect(dbl.json.slots.at(-1).time).toBe("20:00");
  });

  it("marks the start times in happy hour, with the price then and otherwise (D99)", async () => {
    const quick = await api(`/public/availability?experience=${quickKey}&date=${SAT}`);
    const slot = (t: string) => quick.json.slots.find((s: { time: string }) => s.time === t);
    expect(slot("12:00").happyHour).toEqual({ name: "Test Happy Hour", priceCents: 2900, normalCents: 3500 });
    expect(slot("14:30").happyHour).toEqual({ name: "Test Happy Hour", priceCents: 2900, normalCents: 3500 });
    expect(slot("15:00").happyHour).toBeNull();
    // A price that has to be asked for (Test Student, all day) is not happy hour.
    expect(slot("17:00").happyHour).toBeNull();

    // By the hour, one session at the half-price rate band: $15 instead of $30.
    const hourly = await api(`/public/availability?type=${typeId}&date=${SAT}`);
    const hourlySlot = (t: string) => hourly.json.slots.find((s: { time: string }) => s.time === t);
    expect(hourlySlot("13:00").happyHour).toEqual({ name: "Happy hour", priceCents: 1500, normalCents: 3000 });
    expect(hourlySlot("17:00").happyHour).toBeNull();
  });

  it("needs to be told what to look at", async () => {
    const r = await api(`/public/availability?date=${SAT}`);
    expect(r.status).toBe(422);
  });
});

describe("quoting an experience", () => {
  it("charges the flat price, ignoring the resource type's hourly rate", async () => {
    const r = await quote();
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    // The rig is $60/hr, so half an hour of time would be $30. The experience is $35.
    expect(r.json.quote).toMatchObject({ totalCents: 3500, durationMinutes: 30, gstCents: 318 });
    expect(r.json.quote.experience).toMatchObject({ key: quickKey, name: "Test Quick Race", minutes: 30, listPriceCents: 3500 });
  });

  it("applies Happy Hour automatically and the student price only when asked", async () => {
    expect((await quote({ startTime: "13:00" })).json.quote.totalCents).toBe(2900);
    expect((await quote()).json.quote.totalCents).toBe(3500);
    expect((await quote({ claimedPromoIds: [studentPromoId] })).json.quote.totalCents).toBe(3200);
    // The cheapest wins, which is what keeps the student price out of Happy Hour.
    expect((await quote({ startTime: "13:00", claimedPromoIds: [studentPromoId] })).json.quote.totalCents).toBe(2900);
  });

  it("tells the site which promotions can still be asked for, and never lists the automatic ones", async () => {
    const r = await quote();
    expect(r.json.quote.claimablePromos).toEqual([{ id: studentPromoId, name: "Test Student", priceCents: 3200 }]);
    // Inside Happy Hour the student price is still the only one to offer: Happy Hour is automatic.
    const inHappyHour = await quote({ startTime: "13:00" });
    expect(inHappyHour.json.quote.claimablePromos).toEqual([{ id: studentPromoId, name: "Test Student", priceCents: 3200 }]);
  });

  it("says when happy hour set the price, and what it would have been (D99)", async () => {
    expect((await quote({ startTime: "13:00" })).json.quote.happyHour).toEqual({ name: "Test Happy Hour", priceCents: 2900, normalCents: 3500 });
    expect((await quote()).json.quote.happyHour).toBeNull();
    // The student price is a discount the customer asked for, not happy hour.
    expect((await quote({ claimedPromoIds: [studentPromoId] })).json.quote.happyHour).toBeNull();

    // By the hour, an hour from 14:30: half of it at the happy-hour rate. $15 + $30 instead of $60.
    const hourly = await api("/public/quote", { body: { resourceTypeId: typeId, date: SAT, startTime: "14:30", durationMinutes: 60 } });
    expect(hourly.status, JSON.stringify(hourly.json)).toBe(200);
    expect(hourly.json.quote.totalCents).toBe(4500);
    expect(hourly.json.quote.happyHour).toEqual({ name: "Happy hour", priceCents: 4500, normalCents: 6000 });
    const evening = await api("/public/quote", { body: { resourceTypeId: typeId, date: SAT, startTime: "17:00", durationMinutes: 60 } });
    expect(evening.json.quote.happyHour).toBeNull();
  });

  it("decides on the start time, so a Double Race started at 14:30 is still Happy Hour", async () => {
    const r = await quote({ experienceKey: doubleKey, startTime: "14:30" });
    expect(r.json.quote.totalCents).toBe(4900);
    expect(r.json.quote.durationMinutes).toBe(60);
  });

  it("refuses another length on a package that can't be booked for longer (D118)", async () => {
    const r = await quote({ durationMinutes: 120 });
    expect(r.status).toBe(422);
    expect(r.json.error.message).toBe("Test Quick Race runs for 30 minutes");
    // Its own length, sent as such, is fine.
    expect((await quote({ durationMinutes: 30 })).json.quote.totalCents).toBe(3500);
  });

  it("404s an experience that does not exist or is switched off", async () => {
    expect((await quote({ experienceKey: `nope_${run}` })).status).toBe(404);
    await ctx.db.from("experiences").update({ active: false }).eq("id", quickId);
    expect((await quote()).status).toBe(404);
    await ctx.db.from("experiences").update({ active: true }).eq("id", quickId);
  });

  it("still needs something to book", async () => {
    const r = await api("/public/quote", { body: { date: SAT, startTime: "17:00" } });
    expect(r.status).toBe(422);
  });

  it("does not let an unknown promotion id change the price", async () => {
    const r = await quote({ claimedPromoIds: [happyPromoId] });
    // Happy Hour is automatic, not claimed, and 17:00 is outside its window either way.
    expect(r.json.quote.totalCents).toBe(3500);
  });
});

describe("booking an experience", () => {
  it("prices the hold from the experience, so a stale total is caught before Stripe", async () => {
    const r = await api("/bookings/hold", {
      body: {
        experienceKey: doubleKey,
        date: SAT,
        startTime: "18:00",
        customer: { name: `Xavier ${run}`, email: `xavier-${run}@raceground.test` },
        expectedTotalCents: 0,
        acceptTerms: true,
      },
    });
    // $58 needs Stripe, which this context has not got: the hold is refused before any money moves.
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("quote_changed");
    expect(r.json.error.details.quote.totalCents).toBe(5800);
  });

  it("confirms a $0 experience booking and names it on the booking", async () => {
    await ctx.db.from("experiences").update({ price_cents: 0 }).eq("id", quickId);
    const r = await api("/bookings/hold", {
      body: {
        experienceKey: quickKey,
        date: SAT,
        startTime: "19:00",
        customer: { name: `Yolanda ${run}`, email: `yolanda-${run}@raceground.test` },
        expectedTotalCents: 0,
        acceptTerms: true,
      },
    });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json.status).toBe("confirmed");

    const view = await api(`/bookings/${r.json.ref}?token=${encodeURIComponent(r.json.token)}`);
    expect(view.json.booking).toMatchObject({ what: "Test Quick Race", durationMinutes: 30 });
    expect(view.json.booking.experience).toMatchObject({ key: quickKey });
    await ctx.db.from("experiences").update({ price_cents: 3500 }).eq("id", quickId);
  });
});

describe("a longer booking, made of packages (D118)", () => {
  beforeAll(async () => {
    await ctx.db.from("experiences").update({ extendable: true }).in("id", [quickId, doubleId]);
  });
  afterAll(async () => {
    await ctx.db.from("experiences").update({ extendable: false, price_cents: 3500 }).eq("id", quickId);
    await ctx.db.from("experiences").update({ extendable: false, price_cents: 5800 }).eq("id", doubleId);
  });

  it("prices 2 hours from 14:00 as a happy-hour Double and a full-price one, and says so", async () => {
    const r = await quote({ experienceKey: doubleKey, startTime: "14:00", durationMinutes: 120 });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json.quote.durationMinutes).toBe(120);
    expect(r.json.quote.totalCents).toBe(4900 + 5800);
    expect(r.json.quote.endsAt).toBe(new Date(at("16:00", SAT)).toISOString());
    expect(r.json.quote.happyHour).toEqual({ name: "Test Happy Hour", priceCents: 10700, normalCents: 11600 });
    expect(r.json.quote.explanation).toEqual([
      "Test Double Race · 120 min",
      "14:00–15:00  Test Double Race · Test Happy Hour (normally $58.00)  $49.00",
      "15:00–16:00  Test Double Race  $58.00",
      "Subtotal  $107.00",
      "Total (incl. GST $9.73)  $107.00",
    ]);
  });

  it("makes an odd half hour a Single, and a Single booked for an hour is the 1-hour package", async () => {
    const ninety = await quote({ experienceKey: doubleKey, durationMinutes: 90 });
    expect(ninety.json.quote.totalCents).toBe(5800 + 3500);
    expect(ninety.json.quote.happyHour).toBeNull();
    const hour = await quote({ durationMinutes: 60 });
    expect(hour.json.quote.totalCents).toBe(5800);
  });

  it("a student price asked for applies to every package that has one of that name", async () => {
    const r = await quote({ experienceKey: quickKey, durationMinutes: 90, claimedPromoIds: [studentPromoId] });
    // The Double has no Test Student price of its own, so it stays $58; the Single is $32.
    expect(r.json.quote.totalCents).toBe(5800 + 3200);
  });

  it("refuses a length that isn't whole sessions, and one shorter than the package", async () => {
    expect((await quote({ experienceKey: doubleKey, durationMinutes: 75 })).status).toBe(422);
    expect((await quote({ experienceKey: doubleKey, durationMinutes: 30 })).status).toBe(422);
  });

  it("holds the whole length, so the time after it can't be booked over", async () => {
    await ctx.db.from("experiences").update({ price_cents: 0 }).in("id", [quickId, doubleId]);
    const r = await api("/bookings/hold", {
      body: {
        experienceKey: doubleKey,
        durationMinutes: 120,
        resourceId: resourceIds[1],
        date: SAT,
        startTime: "10:00",
        customer: { name: `Lola ${run}`, email: `lola-${run}@raceground.test` },
        expectedTotalCents: 0,
        acceptTerms: true,
      },
    });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    const view = await api(`/bookings/${r.json.ref}?token=${encodeURIComponent(r.json.token)}`);
    expect(view.json.booking).toMatchObject({ what: "Test Double Race", durationMinutes: 120, venueStartTime: "10:00", venueEndTime: "12:00" });

    // Rig B is taken 10:00–12:00: 11:00 is no longer free on it, 12:00 is.
    const day = await api(`/public/availability?experience=${quickKey}&date=${SAT}`);
    const slot = (time: string) => day.json.slots.find((s: { time: string }) => s.time === time);
    expect(slot("11:00").resourceMaxMinutes[resourceIds[1]!]).toBe(0);
    expect(slot("12:00").resourceMaxMinutes[resourceIds[1]!]).toBeGreaterThan(0);
    const clash = await api("/bookings/hold", {
      body: {
        experienceKey: quickKey,
        resourceId: resourceIds[1],
        date: SAT,
        startTime: "11:30",
        customer: { name: `Max ${run}`, email: `max-${run}@raceground.test` },
        expectedTotalCents: 0,
        acceptTerms: true,
      },
    });
    expect(clash.status).toBe(409);
    expect(clash.json.error.code).toBe("slot_taken");
  });
});

describe("a group on the simulators (D106)", () => {
  it("prices everyone: × people, Happy Hour for all, one line that says so", async () => {
    const evening = await quote({ partySize: 2 });
    expect(evening.status, JSON.stringify(evening.json)).toBe(200);
    expect(evening.json.quote).toMatchObject({ partySize: 2, totalCents: 7000, happyHour: null });
    expect(evening.json.quote.explanation).toContain("2 people × $35.00  $70.00");
    const happy = await quote({ partySize: 2, startTime: "13:00" });
    expect(happy.json.quote).toMatchObject({ totalCents: 5800, happyHour: { name: "Test Happy Hour", priceCents: 5800, normalCents: 7000 } });
  });

  it("refuses more people than simulators, and a group on something booked by the table", async () => {
    const tooMany = await quote({ partySize: 3 });
    expect(tooMany.status).toBe(422);
    expect(tooMany.json.error.message).toMatch(/up to 2 people/);
    const hourly = await api("/public/quote", { body: { resourceTypeId: typeId, date: SAT, startTime: "17:00", durationMinutes: 60, partySize: 2 } });
    expect(hourly.status).toBe(422);
    expect((await quote({ partySize: 0 })).status).toBe(422);
  });

  it("holds a simulator each, confirms them together, shows the group once, and cancels it together", async () => {
    await ctx.db.from("experiences").update({ price_cents: 0 }).eq("id", quickId);
    try {
      const r = await api("/bookings/hold", {
        body: { experienceKey: quickKey, date: SAT, startTime: "20:00", partySize: 2, customer: { name: `Zara ${run}`, email: `zara-${run}@raceground.test` }, expectedTotalCents: 0, acceptTerms: true },
      });
      expect(r.status, JSON.stringify(r.json)).toBe(201);
      expect(r.json.status).toBe("confirmed");

      // Both rigs are taken at 20:00.
      const grid = await api(`/public/availability?experience=${quickKey}&date=${SAT}`);
      expect(grid.json.slots.find((sl: { time: string }) => sl.time === "20:00")?.availableResources ?? 0).toBe(0);

      const rows = (await ctx.db.from("bookings").select("id, status, resource_id, group_lead_id, party_size").or(`id.eq.${r.json.bookingId},group_lead_id.eq.${r.json.bookingId}`)).data!;
      expect(rows.map((x) => x.status)).toEqual(["confirmed", "confirmed"]);
      expect(new Set(rows.map((x) => x.resource_id))).toEqual(new Set(resourceIds));

      const view = await api(`/bookings/${r.json.ref}?token=${encodeURIComponent(r.json.token)}`);
      expect(view.json.booking).toMatchObject({ partySize: 2, resources: ["Rig A", "Rig B"], resource: "Rig A, Rig B" });
      const mail = ctx.email.outbox.find((m) => m.template === "booking_confirmed" && m.entityId === `${r.json.bookingId}:confirmed`);
      expect(mail?.text).toContain("Test Quick Race · 2 people · Rig A, Rig B");
      expect(ctx.email.outbox.filter((m) => m.template === "booking_confirmed" && m.text.includes(`Zara ${run}`))).toHaveLength(1);

      // The back office lists both simulators: the lead says it's a group, the other names the lead.
      const deps = { env: ctx.env, db: ctx.db, clock: ctx.clock, stripe: ctx.stripe, email: ctx.email, postage: ctx.postage } as AppDeps;
      const listed = await bookingsForDay(deps, SAT, `Zara ${run}`);
      expect(listed.map((b) => [b.ref === r.json.ref, b.partySize, b.groupLeadRef]).sort()).toEqual([
        [false, 1, r.json.ref],
        [true, 2, null],
      ]);

      const cancel = await api(`/bookings/${r.json.ref}/cancel`, { body: { token: r.json.token, expectedRefundCents: 0 } });
      expect(cancel.status, JSON.stringify(cancel.json)).toBe(200);
      const after = (await ctx.db.from("bookings").select("status").or(`id.eq.${r.json.bookingId},group_lead_id.eq.${r.json.bookingId}`)).data!;
      expect(after.map((x) => x.status)).toEqual(["cancelled", "cancelled"]);
    } finally {
      await ctx.db.from("experiences").update({ price_cents: 3500 }).eq("id", quickId);
    }
  });

  it("says so when there aren't enough free simulators for everyone", async () => {
    // Rig A is busy 17:00–17:45 (the availability test above), so only Rig B is free at 17:00.
    await ctx.db.from("experiences").update({ price_cents: 0 }).eq("id", quickId);
    try {
      const r = await api("/bookings/hold", {
        body: { experienceKey: quickKey, date: SAT, startTime: "17:00", partySize: 2, customer: { name: `Yuri ${run}`, email: `yuri-${run}@raceground.test` }, expectedTotalCents: 0, acceptTerms: true },
      });
      expect(r.status).toBe(409);
      expect(r.json.error).toMatchObject({ code: "not_enough_spots", details: { free: 1 } });
      expect(r.json.error.message).toMatch(/Only 1 spot is free at that time for 2 people/);
    } finally {
      await ctx.db.from("experiences").update({ price_cents: 3500 }).eq("id", quickId);
    }
  });
});

describe("tournaments", () => {
  it("lists published, upcoming tournaments with spots left", async () => {
    const r = await api("/public/tournaments");
    expect(r.status).toBe(200);
    const t = r.json.tournaments.find((x: { id: string }) => x.id === tournamentId);
    expect(t).toMatchObject({ name: `Test Cup ${run}`, spots: 2, spotsLeft: 2, entryFeeCents: 2000, full: false, venueTime: "19:00" });
    expect(r.json.tournaments.some((x: { name: string }) => x.name.startsWith("Test Draft"))).toBe(false);
  });

  it("signs someone up for a free tournament straight away", async () => {
    const r = await api("/tournaments/signup", {
      body: { tournamentId: freeTournamentId, customer: { name: `Zoe ${run}`, email: `zoe-${run}@raceground.test` }, expectedTotalCents: 0, acceptTerms: true },
    });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json.status).toBe("confirmed");

    const view = await api(`/tournaments/${r.json.ref}?token=${encodeURIComponent(r.json.token)}`);
    expect(view.json.entry).toMatchObject({ status: "confirmed", totalCents: 0, checkInCode: `rg:t:${r.json.ref}` });
    expect(view.json.entry.tournament).toMatchObject({ name: `Test Free Cup ${run}`, venueTime: "19:00" });
  });

  it("counts the confirmed entry against the spots and then turns people away", async () => {
    const list = await api("/public/tournaments");
    expect(list.json.tournaments.find((x: { id: string }) => x.id === freeTournamentId)).toMatchObject({ spotsLeft: 0, full: true });

    const r = await api("/tournaments/signup", {
      body: { tournamentId: freeTournamentId, customer: { name: `Late ${run}`, email: `late-${run}@raceground.test` }, expectedTotalCents: 0, acceptTerms: true },
    });
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("tournament_full");
  });

  it("refuses a second entry from the same person", async () => {
    const same = { name: `Zoe ${run}`, email: `zoe-${run}@raceground.test` };
    const r = await api("/tournaments/signup", { body: { tournamentId: freeTournamentId, customer: same, expectedTotalCents: 0, acceptTerms: true } });
    // Full is checked before the duplicate here, and either answer is a refusal.
    expect([409]).toContain(r.status);
    expect(["tournament_full", "already_entered"]).toContain(r.json.error.code);
  });

  it("refuses an entry priced from a stale fee", async () => {
    const r = await api("/tournaments/signup", {
      body: { tournamentId, customer: { name: `Stale ${run}`, email: `stale-${run}@raceground.test` }, expectedTotalCents: 100, acceptTerms: true },
    });
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("quote_changed");
    expect(r.json.error.details.quote.totalCents).toBe(2000);
  });

  it("will not sign anyone up to an unpublished tournament", async () => {
    const { data: draft } = await ctx.db.from("tournaments").select("id").eq("name", `Test Draft ${run}`).single();
    const r = await api("/tournaments/signup", {
      body: { tournamentId: draft!.id, customer: { name: `Nope ${run}`, email: `nope-${run}@raceground.test` }, expectedTotalCents: 2000, acceptTerms: true },
    });
    expect(r.status).toBe(404);
  });

  it("needs Stripe for a paid entry, and never shows an entry on the wrong token", async () => {
    const r = await api("/tournaments/signup", {
      body: { tournamentId, customer: { name: `Tok ${run}`, email: `tok-${run}@raceground.test` }, expectedTotalCents: 2000, acceptTerms: true },
    });
    // $20 needs Stripe, which this context has not got, so this never reaches a hold.
    expect(r.status).toBe(503);

    const wrong = await api(`/tournaments/ABCDEF?token=${randomBytes(32).toString("base64url")}`);
    expect(wrong.status).toBe(404);
  });
});
