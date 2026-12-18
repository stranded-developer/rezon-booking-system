import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import Stripe from "stripe";
import { formatCents, roundHalfUp, toLocal } from "@raceground/pricing";
import type { Db, Json, Tables } from "@raceground/db";
import type { AppDeps } from "../context.js";
import { ApiError, mapDbError } from "../errors.js";
import { writeAudit } from "../lib/audit.js";
import { selectAll } from "../lib/select-all.js";
import { requireStripe, stripeCall } from "../lib/stripe.js";
import type { MemberSummary } from "./lookup.js";
import { loadSettings } from "./venue.js";
import { photoUrl } from "./venue-photos.js";

/**
 * Tournaments (D68). The shape of this is deliberately the same as a booking: quote, hold with a
 * spot reserved, Stripe Checkout, confirm on the webhook, release on expiry. The rules that matter
 * (spots, duplicates, free entries) live in the database functions, not here.
 */

export const hashEntryToken = (token: string) => createHash("sha256").update(token).digest("hex");

const entryLink = (deps: AppDeps, ref: string, token: string) =>
  `${deps.env.BOOKING_SITE_URL}/tournaments/${ref}?token=${encodeURIComponent(token)}`;

function venueText(instant: Date, timeZone: string) {
  const date = new Intl.DateTimeFormat("en-AU", { timeZone, weekday: "short", day: "numeric", month: "short", year: "numeric" })
    .format(instant)
    .replace(/,/g, "");
  return { date, time: toLocal(instant.getTime(), timeZone).label.slice(11) };
}

// ── Listing ──────────────────────────────────────────────────────────────────

export interface PublicTournament {
  id: string;
  slug: string;
  kind: "tournament" | "event";
  name: string;
  label: string | null;
  tagline: string | null;
  blurb: string | null;
  imageUrl: string | null;
  featured: boolean;
  location: string;
  raceFormat: string | null;
  /** "interest" = details are still to come, so people leave their email instead of taking a spot (D127). */
  signUp: "open" | "interest";
  startsAt: string | null;
  venueDate: string | null;
  venueTime: string | null;
  spots: number;
  spotsLeft: number;
  entryFeeCents: number | null;
  full: boolean;
}

export interface Winner {
  place: number;
  firstName: string;
  prize: string | null;
  photoUrl: string | null;
}

/** The ids go in the URL, so a long list of tournaments is asked about this many at a time. */
const IDS_PER_REQUEST = 100;

/**
 * Spots taken per tournament: confirmed entries and holds that haven't run out. One request per
 * 100 tournaments, each read in full, so neither a long list of tournaments nor more than 1000
 * entries can make it fail or come up short.
 */
export async function takenSpots(db: Db, tournamentIds: string[], now: Date): Promise<Map<string, number>> {
  const taken = new Map<string, number>();
  for (let i = 0; i < tournamentIds.length; i += IDS_PER_REQUEST) {
    const batch = tournamentIds.slice(i, i + IDS_PER_REQUEST);
    const entries = await selectAll((from, to) =>
      db
        .from("tournament_entries")
        .select("id, tournament_id, status, hold_expires_at")
        .in("tournament_id", batch)
        .in("status", ["held", "confirmed"])
        .order("id")
        .range(from, to),
    );
    for (const e of entries) {
      if (e.status === "held" && !(e.hold_expires_at && new Date(e.hold_expires_at) > now)) continue;
      taken.set(e.tournament_id, (taken.get(e.tournament_id) ?? 0) + 1);
    }
  }
  return taken;
}

const PUBLIC_COLUMNS = "id, slug, kind, name, label, tagline, blurb, image_path, featured, location, race_format, sign_up, starts_at, spots, entry_fee_cents" as const;
type PublicRow = Pick<
  Tables<"tournaments">,
  "id" | "slug" | "kind" | "name" | "label" | "tagline" | "blurb" | "image_path" | "featured" | "location" | "race_format" | "sign_up" | "starts_at" | "spots" | "entry_fee_cents"
>;

function publicView(db: Db, t: PublicRow, taken: number, timeZone: string): PublicTournament {
  const v = t.starts_at ? venueText(new Date(t.starts_at), timeZone) : null;
  const spotsLeft = Math.max(0, t.spots - taken);
  return {
    id: t.id,
    slug: t.slug,
    kind: t.kind as PublicTournament["kind"],
    name: t.name,
    label: t.label,
    tagline: t.tagline,
    blurb: t.blurb,
    imageUrl: t.image_path ? photoUrl(db, t.image_path) : null,
    featured: t.featured,
    location: t.location,
    raceFormat: t.race_format,
    signUp: t.sign_up as PublicTournament["signUp"],
    startsAt: t.starts_at ? new Date(t.starts_at).toISOString() : null,
    venueDate: v?.date ?? null,
    venueTime: v?.time ?? null,
    spots: t.spots,
    spotsLeft,
    entryFeeCents: t.entry_fee_cents,
    full: t.sign_up === "open" && spotsLeft === 0,
  };
}

/** Published and not started yet, soonest first; what has no date yet comes last, in the owner's order. */
export async function listTournaments(deps: AppDeps): Promise<{ timeZone: string; tournaments: PublicTournament[] }> {
  const now = deps.clock.now();
  const settings = await loadSettings(deps.db);
  await deps.db.rpc("expire_stale_tournament_holds", { p_now: now.toISOString() });

  const { data, error } = await deps.db
    .from("tournaments")
    .select(PUBLIC_COLUMNS)
    .eq("published", true)
    .or(`starts_at.is.null,starts_at.gt.${now.toISOString()}`)
    .order("starts_at", { nullsFirst: false })
    .order("sort")
    .order("name");
  if (error) throw mapDbError(error);

  const taken = await takenSpots(deps.db, data.map((t) => t.id), now);
  return { timeZone: settings.timezone, tournaments: data.map((t) => publicView(deps.db, t, taken.get(t.id) ?? 0, settings.timezone)) };
}

/** One tournament's own page. It stays up after the day, with its winners. */
export async function viewTournament(deps: AppDeps, slug: string) {
  const now = deps.clock.now();
  const settings = await loadSettings(deps.db);
  const { data: t, error } = await deps.db.from("tournaments").select("*, tournament_results(place, first_name, prize, photo_path)").eq("slug", slug).eq("published", true).maybeSingle();
  if (error) throw mapDbError(error);
  if (!t) throw new ApiError(404, "not_found", "We couldn't find that event");
  await deps.db.rpc("expire_stale_tournament_holds", { p_now: now.toISOString() });
  const taken = await takenSpots(deps.db, [t.id], now);
  return {
    tournament: {
      ...publicView(deps.db, t, taken.get(t.id) ?? 0, settings.timezone),
      about: t.about,
      formatDetail: t.format_detail,
      rules: t.rules,
      started: t.starts_at !== null && new Date(t.starts_at) <= now,
      winners: winnersOf(deps.db, t.tournament_results),
    },
  };
}

const winnersOf = (db: Db, rows: Pick<Tables<"tournament_results">, "place" | "first_name" | "prize" | "photo_path">[]): Winner[] =>
  [...rows].sort((a, b) => a.place - b.place).map((r) => ({ place: r.place, firstName: r.first_name, prize: r.prize, photoUrl: r.photo_path ? photoUrl(db, r.photo_path) : null }));

/** Every published tournament that has winners, the latest first (D128). */
export async function listWinners(deps: AppDeps) {
  const settings = await loadSettings(deps.db);
  const rows = await selectAll((from, to) =>
    deps.db
      .from("tournaments")
      .select("id, slug, name, starts_at, tournament_results!inner(place, first_name, prize, photo_path)")
      .eq("published", true)
      .order("starts_at", { ascending: false, nullsFirst: false })
      .order("id")
      .range(from, to),
  );
  return {
    tournaments: rows.map((t) => ({
      id: t.id,
      slug: t.slug,
      name: t.name,
      venueDate: t.starts_at ? venueText(new Date(t.starts_at), settings.timezone).date : null,
      winners: winnersOf(deps.db, t.tournament_results),
    })),
  };
}

/** D127: "let me know". Asking twice is fine and changes nothing. */
export async function registerInterest(deps: AppDeps, tournamentId: string, who: { name: string; email: string }) {
  const { data: t, error } = await deps.db.from("tournaments").select("id, starts_at").eq("id", tournamentId).eq("published", true).maybeSingle();
  if (error) throw mapDbError(error);
  if (!t || (t.starts_at && new Date(t.starts_at) <= deps.clock.now())) throw new ApiError(404, "not_found", "That event is no longer taking names");
  const { error: saveError } = await deps.db
    .from("tournament_interest")
    .upsert({ tournament_id: t.id, name: who.name, email: who.email }, { onConflict: "tournament_id,email", ignoreDuplicates: true });
  if (saveError) throw mapDbError(saveError);
  return { registered: true };
}

// ── Signing up ───────────────────────────────────────────────────────────────

export interface SignUpRequest {
  tournamentId: string;
  customer?: { name: string; email?: string | undefined; phone?: string | undefined } | undefined;
  expectedTotalCents: number;
}

export type SignUpResult =
  | { status: "confirmed"; entryId: string; ref: string; token: string; freeEntry: boolean }
  | { status: "pending_payment"; entryId: string; ref: string; token: string; checkoutUrl: string; holdExpiresAt: string };

/**
 * What an entry costs this person. A member's percentage applies to the entry fee, the same
 * way it applies to a booking. There is no referral on an entry.
 */
export function quoteEntry(entryFeeCents: number, member: MemberSummary | null) {
  const totalCents = member
    ? Number(roundHalfUp(BigInt(entryFeeCents) * BigInt(10_000 - member.discountBp), 10_000n))
    : entryFeeCents;
  const gstCents = Number(roundHalfUp(BigInt(totalCents), 11n));
  const explanation = [`Entry fee  ${formatCents(entryFeeCents)}`];
  if (member && totalCents !== entryFeeCents) {
    explanation.push(`${member.tierName} member ${member.discountBp / 100}%  ${formatCents(-(entryFeeCents - totalCents))}`);
  }
  explanation.push(`Total (incl. GST ${formatCents(gstCents)})  ${formatCents(totalCents)}`);
  return { entryFeeCents, totalCents, gstCents, explanation };
}

const interestOnly = () => new ApiError(409, "tournament_interest_only", "Sign-ups aren't open yet. Register your interest and we'll let you know.");

export async function signUp(
  deps: AppDeps,
  req: SignUpRequest,
  member: MemberSummary | null,
  accountContact: { name: string; email: string | null; phone: string | null } | null = null,
): Promise<SignUpResult> {
  const now = deps.clock.now();
  const settings = await loadSettings(deps.db);

  const { data: tournament, error } = await deps.db
    .from("tournaments")
    .select("id, name, starts_at, entry_fee_cents, published")
    .eq("id", req.tournamentId)
    .maybeSingle();
  if (error) throw mapDbError(error);
  if (!tournament || !tournament.published) throw new ApiError(404, "not_found", "That tournament is not open for sign-ups");

  if (tournament.entry_fee_cents === null || tournament.starts_at === null) throw interestOnly();

  const quote = quoteEntry(tournament.entry_fee_cents, member);
  if (req.expectedTotalCents !== quote.totalCents) {
    throw new ApiError(409, "quote_changed", `Entry is now ${formatCents(quote.totalCents)}. Please check it before paying.`, { quote });
  }
  const guest = member ? null : (req.customer ?? accountContact);
  if (!member && !guest) throw new ApiError(422, "validation_failed", "Your name and an email or phone number are required");
  if (quote.totalCents > 0) requireStripe(deps);

  const token = randomBytes(32).toString("base64url");
  const { data: entry, error: holdError } = await deps.db.rpc("tournament_hold", {
    p: {
      tournamentId: tournament.id,
      now: now.toISOString(),
      memberId: member?.id ?? null,
      customer: guest,
      totalCents: quote.totalCents,
      gstCents: quote.gstCents,
      pricing: { source: "online", ...quote, member: member && { id: member.id, memberNo: member.memberNo, tierName: member.tierName } },
      cancelTokenHash: hashEntryToken(token),
    } as unknown as Json,
  });
  if (holdError) throw mapDbError(holdError);

  // A free entry, or a free tournament, is confirmed by the database itself.
  if (entry.status === "confirmed") {
    await sendEntryConfirmation(deps, entry.id, token);
    return { status: "confirmed", entryId: entry.id, ref: entry.ref, token, freeEntry: entry.free_entry };
  }

  const stripe = requireStripe(deps);
  const v = venueText(new Date(tournament.starts_at), settings.timezone);
  const link = entryLink(deps, entry.ref, token);
  let session: Stripe.Checkout.Session;
  try {
    session = await stripeCall(() =>
      stripe.checkout.sessions.create(
        {
          mode: "payment",
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: "aud",
                unit_amount: quote.totalCents,
                product_data: {
                  name: `${tournament.name} — entry`,
                  description: `${v.date}, ${v.time} (Sydney time) · entry ${entry.ref}`,
                },
              },
            },
          ],
          ...((member?.email ?? guest?.email) ? { customer_email: (member?.email ?? guest?.email)! } : {}),
          client_reference_id: entry.id,
          metadata: { tournament_entry_id: entry.id, tournament_entry_ref: entry.ref, tournament_entry_token: token },
          payment_intent_data: {
            metadata: { tournament_entry_id: entry.id, tournament_entry_ref: entry.ref },
            description: `Racegrounds tournament entry ${entry.ref}`,
          },
          payment_method_types: ["card"],
          success_url: `${link}&paid=1`,
          cancel_url: `${link}&abandoned=1`,
          expires_at: Math.floor(now.getTime() / 1000) + settings.hold_ttl_minutes * 60 + 60,
          adaptive_pricing: { enabled: false },
        },
        { idempotencyKey: `tournament-checkout-${entry.id}` },
      ),
    );
  } catch (err) {
    await deps.db.rpc("tournament_release_hold", { p_entry: entry.id });
    throw err;
  }
  const { error: attachError } = await deps.db.rpc("tournament_attach_checkout", { p_entry: entry.id, p_checkout_session_id: session.id });
  if (attachError) {
    await stripe.checkout.sessions.expire(session.id).catch(() => undefined);
    throw mapDbError(attachError);
  }
  return { status: "pending_payment", entryId: entry.id, ref: entry.ref, token, checkoutUrl: session.url!, holdExpiresAt: entry.hold_expires_at! };
}

// ── Webhooks ─────────────────────────────────────────────────────────────────

const paymentIntentOf = (session: Stripe.Checkout.Session) =>
  typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null);

/** checkout.session.completed for a tournament entry. False when it isn't one of ours. */
export async function handleEntryCheckoutCompleted(deps: AppDeps, session: Stripe.Checkout.Session): Promise<boolean> {
  const entryId = session.metadata?.tournament_entry_id;
  if (!entryId) return false;
  if (session.payment_status !== "paid") return false;
  if (session.currency !== "aud") {
    throw new ApiError(500, "unexpected_currency", `Checkout ${session.id} is in ${session.currency}, expected aud`);
  }
  const { error } = await deps.db.rpc("tournament_confirm", {
    p_entry: entryId,
    p: {
      paymentIntentId: paymentIntentOf(session),
      checkoutSessionId: session.id,
      amountPaidCents: session.amount_total,
      email: session.customer_details?.email ?? null,
    },
  });
  if (error) {
    const mapped = mapDbError(error);
    // A hold that lapsed before the payment landed is refunded, not forced through.
    if (mapped.code !== "hold_expired" && mapped.code !== "amount_mismatch") throw mapped;
    const intent = paymentIntentOf(session);
    if (!intent) throw new ApiError(500, "no_payment_intent", `Checkout ${session.id} was paid but has no payment to refund`);
    // A failed refund fails the event: it stays unprocessed and Stripe sends it again. The same key
    // on that retry returns the refund already made, so the person is never refunded twice.
    const refund = await stripeCall(() =>
      requireStripe(deps).refunds.create(
        { payment_intent: intent, metadata: { tournament_entry_id: entryId, kind: "tournament_unconfirmed" } },
        { idempotencyKey: `tournament-refund-${entryId}` },
      ),
    );
    await writeAudit(deps.db, {
      actorStaffId: null,
      action: "tournament.payment_refunded",
      entity: "tournament_entries",
      entityId: entryId,
      after: { reason: mapped.code, stripe_refund_id: refund.id, amount_cents: refund.amount, payment_intent: intent },
    });
    const email = session.customer_details?.email;
    if (email) {
      await deps.email.send({
        template: "tournament_payment_refunded",
        to: email,
        subject: `Racegrounds tournament entry ${session.metadata?.tournament_entry_ref ?? ""}: payment refunded`,
        text: `Hi,\n\nYour payment came through after we had to release the tournament spot you picked, so the entry wasn't made and we've refunded the full ${formatCents(refund.amount)} to your card. Refunds usually show within 5–10 business days.\n\nPlease sign up again at ${deps.env.BOOKING_SITE_URL}/tournaments if spots are still free.\n\nRaceground`,
        entity: "tournament_entries",
        entityId: `${entryId}:refunded`,
      });
    }
    return true;
  }
  await sendEntryConfirmation(deps, entryId, session.metadata?.tournament_entry_token ?? null);
  return true;
}

export async function handleEntryCheckoutExpired(deps: AppDeps, session: Stripe.Checkout.Session): Promise<boolean> {
  const entryId = session.metadata?.tournament_entry_id;
  if (!entryId) return false;
  const { error } = await deps.db.rpc("tournament_release_hold", { p_entry: entryId });
  if (error) throw mapDbError(error);
  return true;
}

// ── Reading one entry back ───────────────────────────────────────────────────

const ENTRY_SELECT = "*, tournaments!inner(name, blurb, starts_at), customers!inner(name, email, phone)" as const;

interface EntryRow {
  id: string;
  ref: string;
  status: string;
  free_entry: boolean;
  total_cents: number | null;
  gst_cents: number | null;
  hold_expires_at: string | null;
  cancel_token_hash: string | null;
  pricing_snapshot: { explanation?: string[] } | null;
  tournaments: { name: string; blurb: string | null; starts_at: string };
  customers: { name: string; email: string | null; phone: string | null };
}

async function entryByLink(deps: AppDeps, ref: string, token: string): Promise<EntryRow> {
  const { data, error } = await deps.db.from("tournament_entries").select(ENTRY_SELECT).eq("ref", ref.trim().toUpperCase()).maybeSingle();
  if (error) throw mapDbError(error);
  const row = data as unknown as EntryRow | null;
  const given = Buffer.from(hashEntryToken(token), "hex");
  const stored = Buffer.from(row?.cancel_token_hash ?? "", "hex");
  if (!row || stored.length !== given.length || !timingSafeEqual(stored, given)) {
    throw new ApiError(404, "not_found", "Entry not found. Check the link in your email.");
  }
  return row;
}

export async function viewEntry(deps: AppDeps, ref: string, token: string) {
  const e = await entryByLink(deps, ref, token);
  const settings = await loadSettings(deps.db);
  const v = venueText(new Date(e.tournaments.starts_at), settings.timezone);
  return {
    entry: {
      ref: e.ref,
      status: e.status,
      freeEntry: e.free_entry,
      totalCents: e.total_cents,
      gstCents: e.gst_cents,
      explanation: e.pricing_snapshot?.explanation ?? [],
      holdExpiresAt: e.status === "held" ? e.hold_expires_at : null,
      customerName: e.customers.name,
      checkInCode: `rg:t:${e.ref}`,
      tournament: { name: e.tournaments.name, blurb: e.tournaments.blurb, venueDate: v.date, venueTime: v.time, timeZone: settings.timezone },
    },
  };
}

export async function sendEntryConfirmation(deps: AppDeps, entryId: string, token: string | null) {
  const { data, error } = await deps.db.from("tournament_entries").select(ENTRY_SELECT).eq("id", entryId).single();
  if (error) throw mapDbError(error);
  const e = data as unknown as EntryRow;
  if (!e.customers.email) return { sent: false };
  const settings = await loadSettings(deps.db);
  const v = venueText(new Date(e.tournaments.starts_at), settings.timezone);
  const paid = e.free_entry
    ? "Entry: included with your membership"
    : `Paid: ${formatCents(e.total_cents ?? 0)} (incl. GST ${formatCents(e.gst_cents ?? 0)})`;
  const link = token ? `\n\nYour entry: ${entryLink(deps, e.ref, token)}` : "";
  const text = `Hi ${e.customers.name},\n\nYou're in.\n\nEntry code: ${e.ref}\n${e.tournaments.name}\n${v.date}, ${v.time} (Sydney time)\n${paid}\n\nShow your entry code at the counter when you arrive.${link}\n\nRaceground`;
  return deps.email.send({
    template: "tournament_entry_confirmed",
    to: e.customers.email,
    subject: `Racegrounds: you're entered in ${e.tournaments.name}`,
    text,
    entity: "tournament_entries",
    entityId: `${e.id}:confirmed`,
  });
}

// ── At the counter (D75) ─────────────────────────────────────────────────────

export interface CounterEntryInput {
  tournamentId: string;
  customerId?: string | undefined;
  name?: string | undefined;
  email?: string | undefined;
  phone?: string | undefined;
  /** "free" means nothing is taken; the other two are money the till holds. */
  method: "cash" | "card_terminal" | "free";
  externalRef?: string | undefined;
  reason?: string | undefined;
}

/**
 * Add someone to a tournament from the back office.
 *
 * The amount is **recomputed here from the tournament's own entry fee**, never taken from the
 * request — the till proposes, the server decides, the same as every other money path. A member's
 * percentage applies, so signing someone up at the counter costs them what it would online.
 */
export async function addEntryAtCounter(deps: AppDeps, operator: { id: string }, input: CounterEntryInput) {
  const { data: tournament, error } = await deps.db
    .from("tournaments")
    .select("id, name, entry_fee_cents")
    .eq("id", input.tournamentId)
    .maybeSingle();
  if (error) throw mapDbError(error);
  if (!tournament) throw new ApiError(404, "not_found", "Tournament not found");
  if (tournament.entry_fee_cents === null) throw new ApiError(409, "tournament_interest_only", "This one isn't taking sign-ups yet. Set its date and entry fee first.");

  // A member's discount only applies to someone we can identify as a member.
  let member: MemberSummary | null = null;
  if (input.customerId) {
    const { data, error: memberError } = await deps.db
      .from("members")
      .select("id, status, membership_tiers!members_tier_id_fkey(name, discount_bp)")
      .eq("customer_id", input.customerId)
      .in("status", ["active", "cancelling"])
      .maybeSingle();
    if (memberError) throw mapDbError(memberError);
    if (data) {
      const tier = data.membership_tiers as unknown as { name: string; discount_bp: number };
      member = { discountBp: tier.discount_bp, tierName: tier.name } as MemberSummary;
    }
  }

  const amountCents = input.method === "free" ? 0 : quoteEntry(tournament.entry_fee_cents, member).totalCents;

  const { data, error: rpcError } = await deps.db.rpc("tournament_counter_entry", {
    p_staff: operator.id,
    p: {
      tournamentId: tournament.id,
      ...(input.customerId ? { customerId: input.customerId } : {}),
      ...(input.name ? { name: input.name } : {}),
      ...(input.email ? { email: input.email } : {}),
      ...(input.phone ? { phone: input.phone } : {}),
      method: input.method,
      amountCents,
      ...(input.externalRef ? { externalRef: input.externalRef } : {}),
      ...(input.reason ? { reason: input.reason } : {}),
      cancelTokenHash: hashEntryToken(randomBytes(32).toString("base64url")),
      now: deps.clock.now().toISOString(),
    } as unknown as Json,
  });
  if (rpcError) throw mapDbError(rpcError);
  return { ...(data as Record<string, unknown>), tournamentName: tournament.name };
}
