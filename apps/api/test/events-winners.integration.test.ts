/**
 * Events and tournaments with details to come, registering interest, photos and winners (D127, D128).
 * Everything this file makes it also deletes, so it passes on a used database.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call, cleanupTestData, makeStaff, operatorToken, testContext, type TestContext, type TestStaff } from "./helpers.js";

let ctx: TestContext;
let owner: TestStaff;
let op: string;
const run = randomUUID().slice(0, 6);
const name = `Night Race ${run}`;
const slug = `night-race-${run}`;
let id: string;
let winnerId: string;

async function admin(path: string, opts: { method?: string; body?: unknown } = {}) {
  const r = await call(ctx, `/admin${path}`, { jwt: owner.jwt, operatorToken: op, ...opts });
  op = r.headers.get("X-Operator-Token") ?? op;
  return r;
}
async function upload(path: string, bytes: Uint8Array) {
  const form = new FormData();
  form.set("file", new File([bytes], "photo.png"));
  const r = await ctx.app.request(`/admin${path}`, { method: "POST", headers: { Authorization: `Bearer ${owner.jwt}`, "X-Operator-Token": op }, body: form });
  op = r.headers.get("X-Operator-Token") ?? op;
  return { status: r.status, json: (await r.json()) as Record<string, any> };
}
const api = (path: string, body?: unknown) => call(ctx, path, body === undefined ? {} : { body });
const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
const listed = async () => (await api("/public/tournaments")).json.tournaments.find((t: { id: string }) => t.id === id);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

beforeAll(async () => {
  ctx = testContext();
  owner = await makeStaff(ctx, "superadmin", "8462", "event-owner");
  op = await operatorToken(ctx, owner);
});
afterAll(async () => {
  if (id) {
    await ctx.db.from("tournament_entries").delete().eq("tournament_id", id);
    await ctx.db.from("tournaments").delete().eq("id", id);
  }
  await cleanupTestData(ctx);
});

describe("an event with details to come", () => {
  it("can be published with no date or fee, for people to register their interest", async () => {
    const open = await admin("/tournaments", { body: { name, startsAt: null, entryFeeCents: null, spots: 8 } });
    expect(open.status).toBe(422);
    const r = await admin("/tournaments", {
      body: { name, kind: "event", label: "Race night", tagline: "Lights out.", startsAt: null, entryFeeCents: null, spots: 8, signUp: "interest", about: "All about it.", published: true },
    });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    id = r.json.tournament.id;
    expect(await listed()).toMatchObject({ slug, kind: "event", label: "Race night", signUp: "interest", startsAt: null, venueDate: null, entryFeeCents: null, imageUrl: null, location: "Alexandria, Sydney", full: false });
    const page = await api(`/public/tournaments/${slug}`);
    expect(page.json.tournament).toMatchObject({ about: "All about it.", rules: null, started: false, winners: [] });
  });

  it("keeps an interest list: once per person, and only staff can read it", async () => {
    const who = { name: "Zoe", email: `zoe-int-${run}@raceground.test` };
    expect((await api(`/tournaments/${id}/interest`, who)).status).toBe(201);
    expect((await api(`/tournaments/${id}/interest`, { ...who, email: who.email.toUpperCase() })).status).toBe(201);
    expect((await api(`/tournaments/${id}/interest`, { name: "Zoe", email: "nope" })).status).toBe(422);
    expect((await api(`/tournaments/${randomUUID()}/interest`, who)).status).toBe(404);
    const list = await admin(`/tournaments/${id}/interest`);
    expect(list.json.people).toHaveLength(1);
    expect(list.json.people[0]).toMatchObject(who);
    expect((await admin("/tournaments")).json.tournaments.find((t: { id: string }) => t.id === id)).toMatchObject({ interested: 1, winners: 0 });
  });

  it("takes no sign-ups, online or at the counter, until they are opened", async () => {
    const person = { name: "Early", email: `early-${run}@raceground.test` };
    const r = await api("/tournaments/signup", { tournamentId: id, customer: person, expectedTotalCents: 0, acceptTerms: true });
    expect(r.json.error.code).toBe("tournament_interest_only");
    const counter = await call(ctx, "/pos/tournaments/counter-entry", { jwt: owner.jwt, operatorToken: op, body: { tournamentId: id, ...person, method: "free" } });
    expect(counter.json.error.code).toBe("tournament_interest_only");

    expect((await admin(`/tournaments/${id}`, { method: "PATCH", body: { signUp: "open" } })).status).toBe(422);
    expect((await admin(`/tournaments/${id}`, { method: "PATCH", body: { signUp: "open", startsAt: inDays(9), entryFeeCents: 0 } })).status).toBe(200);
    expect(await listed()).toMatchObject({ signUp: "open", entryFeeCents: 0, spotsLeft: 8 });
    expect((await api("/tournaments/signup", { tournamentId: id, customer: person, expectedTotalCents: 0, acceptTerms: true })).json.status).toBe("confirmed");
    expect((await admin(`/tournaments/${id}`, { method: "PATCH", body: { signUp: "interest" } })).json.error.code).toBe("already_signed_up");
    expect((await admin(`/tournaments/${id}`, { method: "PATCH", body: { startsAt: null } })).status).toBe(422);
  });

  it("has a photo, replaced and removed cleanly", async () => {
    expect((await upload(`/tournaments/${id}/image`, new Uint8Array([1, 2, 3]))).status).toBe(422);
    expect((await upload(`/tournaments/${id}/image`, PNG)).status).toBe(200);
    const first = (await listed()).imageUrl as string;
    expect(first).toContain("/tournaments/");
    expect((await fetch(first)).status).toBe(200);
    await upload(`/tournaments/${id}/image`, PNG);
    expect((await listed()).imageUrl).not.toBe(first);
    expect((await admin(`/tournaments/${id}/image`, { method: "DELETE" })).status).toBe(200);
    expect((await listed()).imageUrl).toBeNull();
  });
});

describe("winners", () => {
  it("takes a first name only, one per place", async () => {
    const full = await admin(`/tournaments/${id}/winners`, { body: { place: 1, firstName: "Sam Smith" } });
    expect(full.status).toBe(422);
    expect(JSON.stringify(full.json)).toContain("First name only");
    const r = await admin(`/tournaments/${id}/winners`, { body: { place: 1, firstName: "Sam", prize: "$500" } });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    winnerId = r.json.winner.id;
    expect((await admin(`/tournaments/${id}/winners`, { body: { place: 1, firstName: "Ali" } })).json.error.code).toBe("place_taken");
    expect((await admin(`/tournaments/${id}/winners`, { body: { place: 2, firstName: "Ali" } })).status).toBe(201);
  });

  it("shows on the winners list and on the tournament's page after the day", async () => {
    expect((await upload(`/winners/${winnerId}/photo`, PNG)).status).toBe(200);
    await admin(`/tournaments/${id}`, { method: "PATCH", body: { startsAt: inDays(-1) } });
    expect(await listed()).toBeUndefined();
    const mine = (await api("/public/winners")).json.tournaments.find((t: { id: string }) => t.id === id);
    expect(mine).toMatchObject({ slug, name, winners: [{ place: 1, firstName: "Sam", prize: "$500" }, { place: 2, firstName: "Ali", prize: null, photoUrl: null }] });
    expect((await fetch(mine.winners[0].photoUrl)).status).toBe(200);
    const page = await api(`/public/tournaments/${slug}`);
    expect(page.json.tournament.started).toBe(true);
    expect(page.json.tournament.winners).toHaveLength(2);
    expect((await api(`/tournaments/${id}/interest`, { name: "Late", email: `late-${run}@raceground.test` })).status).toBe(404);
  });

  it("can be corrected and removed, and is hidden with its tournament", async () => {
    expect((await admin(`/winners/${winnerId}`, { method: "PATCH", body: { firstName: "Samira", prize: "" } })).status).toBe(200);
    expect((await admin(`/tournaments/${id}/winners`)).json.winners[0]).toMatchObject({ first_name: "Samira", prize: null });
    expect((await admin(`/winners/${winnerId}`, { method: "DELETE" })).status).toBe(200);
    expect((await admin(`/winners/${winnerId}`, { method: "DELETE" })).status).toBe(404);
    await admin(`/tournaments/${id}`, { method: "PATCH", body: { published: false } });
    expect((await api("/public/winners")).json.tournaments.some((t: { id: string }) => t.id === id)).toBe(false);
    expect((await api(`/public/tournaments/${slug}`)).status).toBe(404);
  });
});

describe("gift card postage settings", () => {
  it("saves where cards are posted from and the fallback postage", async () => {
    const before = (await admin("/settings")).json.settings;
    const r = await admin("/settings", { method: "PATCH", body: { giftSenderPostcode: "2016", giftFallbackShippingCents: 1350 } });
    expect(r.json.settings).toMatchObject({ gift_sender_postcode: "2016", gift_fallback_shipping_cents: 1350 });
    expect((await admin("/settings", { method: "PATCH", body: { giftSenderPostcode: "20" } })).status).toBe(422);
    await admin("/settings", { method: "PATCH", body: { giftSenderPostcode: before.gift_sender_postcode, giftFallbackShippingCents: before.gift_fallback_shipping_cents } });
  });
});
