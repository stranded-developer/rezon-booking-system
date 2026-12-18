import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../context.js";
import { ApiError } from "../errors.js";
import { rateLimit } from "../lib/rate-limit.js";
import {
  abandonBooking,
  availability,
  cancelBookingByCustomer,
  checkReferral,
  holdBooking,
  publicConfig,
  quoteBooking,
  viewBooking,
} from "../services/bookings.js";
import { listTournaments, listWinners, registerInterest, signUp, viewEntry, viewTournament } from "../services/tournaments.js";
import { createGiftOrder, listGiftCards, quoteGiftOrder, viewGiftOrder } from "../services/gift-cards.js";
import { optionalAccount } from "../middleware/account.js";
import { accountContact, accountMember } from "../services/account.js";
import { getReferral, type MemberSummary } from "../services/lookup.js";
import type { AppDeps } from "../context.js";
import { validate } from "../validate.js";

/** Booking website endpoints, no sign-in. Mounted at /public. */
export const publicRoutes = new Hono<AppEnv>();

const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
/**
 * Either an experience (its own fixed length, D65) or a resource type and a length.
 * The experience wins if both are given; the API never trusts a length sent with one.
 */
const Booking = z
  .object({
    resourceTypeId: z.string().min(1).max(64).optional(),
    experienceKey: z.string().min(1).max(64).optional(),
    date: DateStr,
    startTime: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM"),
    durationMinutes: z
      .number()
      .int()
      .min(15)
      .max(24 * 60)
      .optional(),
    referralCode: z.string().trim().min(1).max(32).optional(),
    freeMinutes: z.number().int().min(0).max(24 * 60).optional(),
    claimedPromoIds: z.array(z.uuid()).max(10).optional(),
    // D106: people on a simulator session, each on their own simulator.
    partySize: z.number().int().min(1).max(20).optional(),
  })
  .refine((v) => v.experienceKey || (v.resourceTypeId && v.durationMinutes), "Choose what you'd like to book");

/** A signed-in member gets member pricing only while active or cancelling; otherwise they book as a guest. */
function pricingMember(member: MemberSummary | null) {
  return member?.eligible ? member : null;
}
/**
 * A member who was given a gift card books with the card instead of their member price (D124): the
 * session is free, so there is nothing for the membership to take off.
 */
async function usesGiftCard(deps: AppDeps, code: string | undefined) {
  if (!code) return false;
  return getReferral(deps.db, code, deps.clock.now()).then((r) => r.giftCard !== null, () => false);
}
const memberNotice = (member: MemberSummary | null) =>
  member && !member.eligible ? { status: member.status, message: `Your membership is ${member.status.replace("_", " ")}, so member pricing doesn't apply.` } : null;

publicRoutes.get("/config", rateLimit("public-read", 300, 60), async (c) => c.json(await publicConfig(c.get("deps"))));

publicRoutes.get(
  "/availability",
  rateLimit("public-read", 300, 60),
  validate("query", z.object({ type: z.string().min(1).max(64).optional(), experience: z.string().min(1).max(64).optional(), date: DateStr })),
  async (c) => {
    const q = c.req.valid("query");
    if (!q.type && !q.experience) throw new ApiError(422, "validation_failed", "Choose what you'd like to book");
    return c.json(await availability(c.get("deps"), q.type ?? "", q.date, q.experience));
  },
);

publicRoutes.post("/quote", rateLimit("public-quote", 120, 60), optionalAccount, validate("json", Booking), async (c) => {
  const deps = c.get("deps");
  const member = await accountMember(deps, c.get("account"));
  const body = c.req.valid("json");
  const priceAs = (await usesGiftCard(deps, body.referralCode)) ? null : pricingMember(member);
  return c.json({ quote: await quoteBooking(deps, body, priceAs), memberNotice: memberNotice(member) });
});

/** Gift cards on sale: the name, length and price, nothing about how the price is set. */
publicRoutes.get("/gift-cards", rateLimit("public-read", 300, 60), async (c) => {
  const products = await listGiftCards(c.get("deps"), { activeOnly: true });
  return c.json({ products: products.filter((p) => p.priceCents !== null).map((p) => ({ id: p.id, name: p.name, minutes: p.minutes, priceCents: p.priceCents })) });
});

publicRoutes.get("/tournaments", rateLimit("public-read", 300, 60), async (c) => c.json(await listTournaments(c.get("deps"))));
publicRoutes.get("/tournaments/:slug", rateLimit("public-read", 300, 60), validate("param", z.object({ slug: z.string().regex(/^[a-z0-9-]{1,80}$/, "We couldn't find that event") })), async (c) =>
  c.json(await viewTournament(c.get("deps"), c.req.valid("param").slug)),
);
publicRoutes.get("/winners", rateLimit("public-read", 300, 60), async (c) => c.json(await listWinners(c.get("deps"))));

publicRoutes.post("/referral/check", rateLimit("referral-check", 10, 60), validate("json", z.object({ code: z.string().trim().min(1).max(32) })), async (c) => {
  const deps = c.get("deps");
  try {
    const r = await checkReferral(deps, c.req.valid("json").code, deps.clock.now());
    return c.json({ valid: r.usable, code: r.code, type: r.type, value: r.value, reason: r.reason, giftCardMinutes: r.giftCard?.minutes ?? null });
  } catch (err) {
    if (err instanceof ApiError && err.code === "not_found") return c.json({ valid: false, reason: "not_found" });
    throw err;
  }
});

/** Customer booking links (token from the email / checkout return). Mounted at /bookings. */
export const bookingRoutes = new Hono<AppEnv>();

const Customer = z
  .object({
    name: z.string().trim().min(1).max(100),
    email: z.email().max(254).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9 ()-]{8,20}$/, "Enter a valid phone number")
      .optional(),
  })
  .refine((v) => v.email || v.phone, "An email or phone number is required");

bookingRoutes.post(
  "/hold",
  rateLimit("booking-hold", 10, 600),
  optionalAccount,
  validate(
    "json",
    Booking.extend({
      resourceId: z.uuid().optional(),
      customer: Customer.optional(),
      // D80: what they'd like to drive. A preference for staff, never part of the price.
      simSetup: z.object({ gameId: z.uuid(), trackId: z.uuid().optional(), carId: z.uuid().optional() }).optional(),
      expectedTotalCents: z.number().int().min(0),
      acceptTerms: z.literal(true),
    }),
  ),
  async (c) => {
    const deps = c.get("deps");
    const account = c.get("account");
    const body = c.req.valid("json");
    const member = (await usesGiftCard(deps, body.referralCode)) ? null : pricingMember(await accountMember(deps, account));
    const contact = account && !member ? await accountContact(deps, account) : null;
    return c.json(await holdBooking(deps, body, member, contact), 201);
  },
);

const Ref = z.object({ ref: z.string().regex(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/i, "Invalid booking code") });
const Token = z.string().min(20).max(200);

bookingRoutes.get("/:ref", rateLimit("booking-link", 30, 60), validate("param", Ref), validate("query", z.object({ token: Token })), async (c) => {
  return c.json({ booking: await viewBooking(c.get("deps"), c.req.valid("param").ref, c.req.valid("query").token) });
});

bookingRoutes.post(
  "/:ref/cancel",
  rateLimit("booking-link", 30, 60),
  validate("param", Ref),
  validate("json", z.object({ token: Token, expectedRefundCents: z.number().int().min(0) })),
  async (c) => {
    const body = c.req.valid("json");
    return c.json(await cancelBookingByCustomer(c.get("deps"), c.req.valid("param").ref, body.token, body.expectedRefundCents));
  },
);

bookingRoutes.post("/:ref/abandon", rateLimit("booking-link", 30, 60), validate("param", Ref), validate("json", z.object({ token: Token })), async (c) => {
  return c.json(await abandonBooking(c.get("deps"), c.req.valid("param").ref, c.req.valid("json").token));
});

/** Tournament sign-up and the entry link. Mounted at /tournaments. */
export const tournamentRoutes = new Hono<AppEnv>();

tournamentRoutes.post(
  "/signup",
  rateLimit("tournament-signup", 10, 600),
  optionalAccount,
  validate(
    "json",
    z.object({
      tournamentId: z.uuid(),
      customer: Customer.optional(),
      expectedTotalCents: z.number().int().min(0),
      acceptTerms: z.literal(true),
    }),
  ),
  async (c) => {
    const deps = c.get("deps");
    const account = c.get("account");
    const member = pricingMember(await accountMember(deps, account));
    const contact = account && !member ? await accountContact(deps, account) : null;
    return c.json(await signUp(deps, c.req.valid("json"), member, contact), 201);
  },
);

tournamentRoutes.post(
  "/:id/interest",
  rateLimit("tournament-interest", 10, 600),
  validate("param", z.object({ id: z.uuid() })),
  validate("json", z.object({ name: z.string().trim().min(1, "Enter your name").max(100), email: z.email("Enter a valid email address").max(254) })),
  async (c) => c.json(await registerInterest(c.get("deps"), c.req.valid("param").id, c.req.valid("json")), 201),
);

tournamentRoutes.get("/:ref", rateLimit("booking-link", 30, 60), validate("param", Ref), validate("query", z.object({ token: Token })), async (c) => {
  return c.json(await viewEntry(c.get("deps"), c.req.valid("param").ref, c.req.valid("query").token));
});

/** Buying gift cards and following the order. Mounted at /gift-cards. */
export const giftCardRoutes = new Hono<AppEnv>();

const GiftItems = z.array(z.object({ productId: z.uuid(), quantity: z.number().int().min(1).max(20) })).min(1).max(10);
const State = z.enum(["NSW", "VIC", "QLD", "WA", "SA", "TAS", "ACT", "NT"]);
const Postcode = z.string().trim().regex(/^\d{4}$/, "Enter a 4-digit postcode");
const Line = (max: number) => z.string().trim().min(1).max(max);

giftCardRoutes.post("/quote", rateLimit("public-quote", 120, 60), validate("json", z.object({ items: GiftItems, postcode: Postcode, state: State })), async (c) => {
  const b = c.req.valid("json");
  return c.json({ quote: await quoteGiftOrder(c.get("deps"), b.items, b) });
});

giftCardRoutes.post(
  "/orders",
  rateLimit("gift-order", 10, 600),
  validate(
    "json",
    z.object({
      items: GiftItems,
      buyer: z.object({ name: Line(100), email: z.email().max(254), phone: z.string().trim().regex(/^\+?[0-9 ()-]{8,20}$/, "Enter a valid phone number").optional() }),
      address: z.object({ recipient: Line(100), line1: Line(100), line2: z.string().trim().max(100).optional(), suburb: Line(60), state: State, postcode: Postcode }),
      expectedTotalCents: z.number().int().min(0),
      acceptTerms: z.literal(true),
    }),
  ),
  async (c) => c.json(await createGiftOrder(c.get("deps"), c.req.valid("json")), 201),
);

giftCardRoutes.get("/orders/:ref", rateLimit("booking-link", 60, 60), validate("param", Ref), validate("query", z.object({ token: Token })), async (c) =>
  c.json(await viewGiftOrder(c.get("deps"), c.req.valid("param").ref, c.req.valid("query").token)),
);
