import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import Stripe from "stripe";
import { formatCents, roundHalfUp, splitIntoPackages } from "@raceground/pricing";
import type { Json, Tables } from "@raceground/db";
import type { AppDeps } from "../context.js";
import { ApiError, mapDbError } from "../errors.js";
import { requireStripe, stripeCall } from "../lib/stripe.js";
import { parcelWeightGrams, postcodeInState, trackingFromScan, trackingUrl } from "./postage.js";
import { loadSessionPackages, loadSettings } from "./venue.js";

/**
 * Physical gift cards (D121–D125): bought online, posted by staff, followed on our own link.
 * Same shape as a tournament entry: quote, create, Stripe Checkout, confirm on the webhook.
 */

/** A padded envelope holds this many; more is a conversation with the venue. */
export const MAX_CARDS_PER_ORDER = 20;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const orderLink = (deps: AppDeps, ref: string, token: string) => `${deps.env.BOOKING_SITE_URL}/gift-cards/${ref}?token=${encodeURIComponent(token)}`;

// ── What is on sale ──────────────────────────────────────────────────────────

export interface GiftCardProduct {
  id: string;
  name: string;
  minutes: number;
  /** What it sells for now. Null when it follows the session price and no session adds up to its length. */
  priceCents: number | null;
  /** What the same length costs on the website now, at its normal price. */
  sessionPriceCents: number | null;
  followSessionPrice: boolean;
  manualPriceCents: number;
  active: boolean;
  sort: number;
}

export async function listGiftCards(deps: AppDeps, opts: { activeOnly: boolean }): Promise<GiftCardProduct[]> {
  let query = deps.db.from("gift_card_products").select("*").order("sort").order("minutes");
  if (opts.activeOnly) query = query.eq("active", true);
  const { data, error } = await query;
  if (error) throw mapDbError(error);

  const sessionPrices = new Map<string, number | null>();
  for (const typeId of new Set(data.map((p) => p.resource_type_id))) {
    // The packages the booking page would make this length from (D118), at their normal price.
    const packages = (await loadSessionPackages(deps.db, typeId)).map((p) => p.experience);
    for (const p of data.filter((x) => x.resource_type_id === typeId)) {
      const pieces = splitIntoPackages(p.minutes, packages);
      sessionPrices.set(p.id, pieces ? pieces.reduce((sum, x) => sum + x.priceCents, 0) : null);
    }
  }
  return data.map((p) => {
    const sessionPriceCents = sessionPrices.get(p.id) ?? null;
    return {
      id: p.id,
      name: p.name,
      minutes: p.minutes,
      priceCents: p.follow_session_price ? sessionPriceCents : p.price_cents,
      sessionPriceCents,
      followSessionPrice: p.follow_session_price,
      manualPriceCents: p.price_cents,
      active: p.active,
      sort: p.sort,
    };
  });
}

// ── Quote ────────────────────────────────────────────────────────────────────

export interface GiftItem {
  productId: string;
  quantity: number;
}

export async function quoteGiftOrder(deps: AppDeps, items: GiftItem[], to: { postcode: string; state: string }) {
  if (!postcodeInState(to.postcode, to.state)) throw new ApiError(422, "postcode_mismatch", `Postcode ${to.postcode} isn't in ${to.state}. Please check the address.`);
  if (new Set(items.map((i) => i.productId)).size !== items.length) throw new ApiError(422, "validation_failed", "Each gift card can be listed once");
  const cards = items.reduce((sum, i) => sum + i.quantity, 0);
  if (cards > MAX_CARDS_PER_ORDER) throw new ApiError(422, "validation_failed", `Up to ${MAX_CARDS_PER_ORDER} gift cards per order. Contact us for more.`);

  const [products, settings] = await Promise.all([listGiftCards(deps, { activeOnly: true }), loadSettings(deps.db)]);
  const lines = items.map((item) => {
    const product = products.find((p) => p.id === item.productId);
    if (!product || product.priceCents === null) throw new ApiError(409, "gift_card_unavailable", "One of those gift cards is no longer on sale");
    return { productId: product.id, name: product.name, minutes: product.minutes, quantity: item.quantity, unitPriceCents: product.priceCents, totalCents: product.priceCents * item.quantity };
  });
  const postage = await deps.postage.quote({ fromPostcode: settings.gift_sender_postcode, toPostcode: to.postcode, weightGrams: parcelWeightGrams(cards) });
  const itemsCents = lines.reduce((sum, l) => sum + l.totalCents, 0);
  const shippingCents = postage ?? settings.gift_fallback_shipping_cents;
  const totalCents = itemsCents + shippingCents;
  return {
    lines,
    itemsCents,
    shippingCents,
    shippingSource: postage === null ? ("fallback" as const) : ("auspost" as const),
    totalCents,
    gstCents: Number(roundHalfUp(BigInt(totalCents), 11n)),
  };
}

// ── Buying ───────────────────────────────────────────────────────────────────

export interface GiftOrderRequest {
  items: GiftItem[];
  buyer: { name: string; email: string; phone?: string | undefined };
  address: { recipient: string; line1: string; line2?: string | undefined; suburb: string; state: string; postcode: string };
  expectedTotalCents: number;
}

export async function createGiftOrder(deps: AppDeps, req: GiftOrderRequest) {
  const stripe = requireStripe(deps);
  const now = deps.clock.now();
  const quote = await quoteGiftOrder(deps, req.items, req.address);
  if (quote.totalCents !== req.expectedTotalCents) {
    throw new ApiError(409, "quote_changed", `The total is now ${formatCents(quote.totalCents)}. Please check it before paying.`, { quote });
  }
  const settings = await loadSettings(deps.db);
  const token = randomBytes(32).toString("base64url");
  const { data: order, error } = await deps.db.rpc("gift_order_create", {
    p: {
      items: quote.lines.map((l) => ({ productId: l.productId, quantity: l.quantity, unitPriceCents: l.unitPriceCents })),
      now: now.toISOString(),
      buyer: req.buyer,
      address: req.address,
      shippingCents: quote.shippingCents,
      shippingSource: quote.shippingSource,
      totalCents: quote.totalCents,
      gstCents: quote.gstCents,
      tokenHash: hashToken(token),
    } as unknown as Json,
  });
  if (error) throw mapDbError(error);

  const link = orderLink(deps, order.ref, token);
  const line = (name: string, cents: number, quantity: number): Stripe.Checkout.SessionCreateParams.LineItem => ({
    quantity,
    price_data: { currency: "aud", unit_amount: cents, product_data: { name } },
  });
  let session: Stripe.Checkout.Session;
  try {
    session = await stripeCall(() =>
      stripe.checkout.sessions.create(
        {
          mode: "payment",
          line_items: [
            ...quote.lines.map((l) => line(`Gift card · ${l.name}`, l.unitPriceCents, l.quantity)),
            ...(quote.shippingCents > 0 ? [line("Postage (Australia Post)", quote.shippingCents, 1)] : []),
          ],
          customer_email: req.buyer.email,
          client_reference_id: order.id,
          metadata: { gift_order_id: order.id, gift_order_ref: order.ref, gift_order_token: token },
          payment_intent_data: { metadata: { gift_order_id: order.id, gift_order_ref: order.ref }, description: `Racegrounds gift card order ${order.ref}` },
          payment_method_types: ["card"],
          success_url: `${link}&paid=1`,
          cancel_url: `${deps.env.BOOKING_SITE_URL}/gift-cards?abandoned=1`,
          expires_at: Math.floor(now.getTime() / 1000) + settings.hold_ttl_minutes * 60 + 60,
          adaptive_pricing: { enabled: false },
        },
        { idempotencyKey: `gift-checkout-${order.id}` },
      ),
    );
  } catch (err) {
    await deps.db.rpc("gift_order_release", { p_order: order.id });
    throw err;
  }
  const { error: attachError } = await deps.db.rpc("gift_order_attach_checkout", { p_order: order.id, p_checkout_session_id: session.id });
  if (attachError) {
    await stripe.checkout.sessions.expire(session.id).catch(() => undefined);
    throw mapDbError(attachError);
  }
  return { orderId: order.id, ref: order.ref, token, checkoutUrl: session.url! };
}

// ── Webhooks ─────────────────────────────────────────────────────────────────

const paymentIntentOf = (session: Stripe.Checkout.Session) =>
  typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null);

/** checkout.session.completed for a gift card order. False when it isn't one of ours. */
export async function handleGiftCheckoutCompleted(deps: AppDeps, session: Stripe.Checkout.Session): Promise<boolean> {
  const orderId = session.metadata?.gift_order_id;
  if (!orderId || session.payment_status !== "paid") return false;
  if (session.currency !== "aud") throw new ApiError(500, "unexpected_currency", `Checkout ${session.id} is in ${session.currency}, expected aud`);
  const { error } = await deps.db.rpc("gift_order_confirm", {
    p_order: orderId,
    p: { paymentIntentId: paymentIntentOf(session), checkoutSessionId: session.id, amountPaidCents: session.amount_total, now: deps.clock.now().toISOString() },
  });
  if (error) throw mapDbError(error);
  await sendGiftOrderConfirmed(deps, orderId, session.metadata?.gift_order_token ?? null);
  return true;
}

export async function handleGiftCheckoutExpired(deps: AppDeps, session: Stripe.Checkout.Session): Promise<boolean> {
  const orderId = session.metadata?.gift_order_id;
  if (!orderId) return false;
  const { error } = await deps.db.rpc("gift_order_release", { p_order: orderId });
  if (error) throw mapDbError(error);
  return true;
}

// ── The customer's own link ──────────────────────────────────────────────────

type OrderRow = Tables<"gift_card_orders"> & { gift_card_order_items: Pick<Tables<"gift_card_order_items">, "name" | "minutes" | "quantity" | "unit_price_cents">[] };
const ORDER_SELECT = "*, gift_card_order_items(name, minutes, quantity, unit_price_cents)" as const;

async function orderById(deps: AppDeps, id: string): Promise<OrderRow> {
  const { data, error } = await deps.db.from("gift_card_orders").select(ORDER_SELECT).eq("id", id).maybeSingle();
  if (error) throw mapDbError(error);
  if (!data) throw new ApiError(404, "not_found", "Order not found");
  return data as unknown as OrderRow;
}

export async function viewGiftOrder(deps: AppDeps, ref: string, token: string) {
  const { data, error } = await deps.db.from("gift_card_orders").select(ORDER_SELECT).eq("ref", ref.toUpperCase()).maybeSingle();
  if (error) throw mapDbError(error);
  const o = data as unknown as OrderRow | null;
  const given = Buffer.from(hashToken(token), "hex");
  const stored = Buffer.from(o?.token_hash ?? "", "hex");
  if (!o || stored.length !== given.length || !timingSafeEqual(stored, given)) throw new ApiError(404, "not_found", "Order not found. Check the link in your email.");
  return {
    order: {
      ref: o.ref,
      status: o.status,
      items: o.gift_card_order_items.map((i) => ({ name: i.name, quantity: i.quantity, totalCents: i.unit_price_cents * i.quantity })),
      shippingCents: o.shipping_cents,
      totalCents: o.total_cents,
      gstCents: o.gst_cents,
      recipientName: o.recipient_name,
      suburb: o.suburb,
      state: o.state,
      trackingUrl: o.status === "posted" && o.tracking_number ? trackingUrl(o.tracking_number) : null,
    },
  };
}

// ── Back office ──────────────────────────────────────────────────────────────

export async function listGiftOrders(deps: AppDeps, show: "to_post" | "all") {
  let query = deps.db
    .from("gift_card_orders")
    .select(`${ORDER_SELECT}, referral_codes!referral_codes_gift_order_id_fkey(code, gift_minutes, uses_count), poster:staff!gift_card_orders_posted_by_fkey(display_name)`)
    .limit(300);
  // What has to be posted, oldest first; otherwise everything that was paid for, newest first.
  query = show === "to_post" ? query.eq("status", "paid").order("paid_at") : query.in("status", ["paid", "posted", "cancelled"]).order("paid_at", { ascending: false });
  const { data, error } = await query;
  if (error) throw mapDbError(error);
  return (data as unknown as (OrderRow & { referral_codes: { code: string; gift_minutes: number; uses_count: number }[]; poster: { display_name: string } | null })[]).map(
    ({ token_hash: _hash, gift_card_order_items, referral_codes, poster, ...o }) => ({
      ...o,
      items: gift_card_order_items,
      cards: referral_codes.map((c) => ({ code: c.code, minutes: c.gift_minutes, used: c.uses_count > 0 })),
      posted_by_name: poster?.display_name ?? null,
      tracking_url: o.tracking_number ? trackingUrl(o.tracking_number) : null,
    }),
  );
}

/** "1 hour", "1.5 hours", "2 hours". */
function sessionLength(minutes: number): string {
  const hours = minutes / 60;
  return hours === 1 ? "1 hour" : `${Number.isInteger(hours) ? hours : hours.toFixed(1).replace(/\.0$/, "")} hours`;
}

/** D136: switch a blank card on by hand (sold at the counter, a prize). Logged with who and why; no payment here. */
export async function switchOnGiftCard(deps: AppDeps, staffId: string, code: string, reason: string) {
  const { data, error } = await deps.db.rpc("gift_card_switch_on", { p_code: code, p_staff: staffId, p_reason: reason, p_now: deps.clock.now().toISOString() });
  if (error) throw mapDbError(error);
  return { code: data.code, minutes: data.gift_minutes, validUntil: data.valid_until };
}

/** Pack the cards scanned into the order and record its label: the cards start working, the customer is told. */
export async function postGiftOrder(deps: AppDeps, staffId: string, orderId: string, input: { codes: string[]; trackingNumber: string }) {
  const { data, error } = await deps.db.rpc("gift_order_post", {
    p_order: orderId,
    p_staff: staffId,
    p: { codes: input.codes.map((c) => c.trim().replace(/^rg:r:/i, "")), trackingNumber: trackingFromScan(input.trackingNumber), now: deps.clock.now().toISOString() },
  });
  if (error) throw mapDbError(error);
  const order = await orderById(deps, orderId);
  // D136: the cards themselves, so the buyer has the codes even if the parcel goes astray.
  const { data: cards, error: cardsError } = await deps.db.from("referral_codes").select("code, gift_minutes, valid_until").eq("gift_order_id", orderId).order("gift_minutes").order("code");
  if (cardsError) throw mapDbError(cardsError);
  const tz = (await loadSettings(deps.db)).timezone;
  const until = (iso: string | null) =>
    iso ? `, valid until ${new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: tz }).format(new Date(iso))}` : "";
  const cardLines = cards.map((c) => `- ${sessionLength(c.gift_minutes!)} session: code ${c.code}${until(c.valid_until)}`).join("\n");
  await deps.email.send({
    template: "gift_order_posted",
    to: order.buyer_email,
    subject: `Racegrounds: your gift card has been posted (${order.ref})`,
    text: `Hi ${order.buyer_name},\n\nYour gift card order ${order.ref} has been posted to ${order.recipient_name} in ${order.suburb} ${order.state}.\n\nThe cards in it:\n${cardLines}\n\nFollow it with Australia Post: ${trackingUrl(order.tracking_number!)}\nTracking can take up to a day to start showing after the parcel is dropped off. The tracking link in your order email works too.\n\nRacegrounds`,
    entity: "gift_card_orders",
    entityId: `${order.id}:posted`,
  });
  return data;
}

export async function setGiftOrderTracking(deps: AppDeps, staffId: string, orderId: string, scan: string, reason: string) {
  const { error } = await deps.db.rpc("gift_order_set_tracking", { p_order: orderId, p_staff: staffId, p_tracking: trackingFromScan(scan), p_reason: reason });
  if (error) throw mapDbError(error);
}

/** Refund a paid order that hasn't been posted, all of it, on Stripe first. */
export async function cancelGiftOrder(deps: AppDeps, staffId: string, orderId: string, reason: string) {
  const stripe = requireStripe(deps);
  const order = await orderById(deps, orderId);
  if (order.status !== "paid" || !order.stripe_payment_intent_id) throw new ApiError(409, "order_not_ready", "Only a paid order that hasn't been posted can be refunded");
  // The same key on a retry returns the same refund, so a failure after this line can't refund twice.
  const refund = await stripeCall(() => stripe.refunds.create({ payment_intent: order.stripe_payment_intent_id! }, { idempotencyKey: `gift-refund-${order.id}` }));
  const { data, error } = await deps.db.rpc("gift_order_cancel", { p_order: orderId, p_staff: staffId, p: { reason, stripeRefundId: refund.id, now: deps.clock.now().toISOString() } });
  if (error) throw mapDbError(error);
  await deps.email.send({
    template: "gift_order_refunded",
    to: order.buyer_email,
    subject: `Racegrounds gift card order ${order.ref} refunded`,
    text: `Hi ${order.buyer_name},\n\nYour gift card order ${order.ref} is cancelled and we've refunded ${formatCents(order.total_cents)} to your card. Refunds usually show within 5–10 business days.\n\nRacegrounds`,
    entity: "gift_card_orders",
    entityId: `${order.id}:refunded`,
  });
  return data;
}

// ── Emails ───────────────────────────────────────────────────────────────────

async function sendGiftOrderConfirmed(deps: AppDeps, orderId: string, token: string | null) {
  const o = await orderById(deps, orderId);
  const items = o.gift_card_order_items.map((i) => `${i.quantity} × ${i.name}  ${formatCents(i.unit_price_cents * i.quantity)}`).join("\n");
  const address = [o.recipient_name, o.address_line1, o.address_line2, `${o.suburb} ${o.state} ${o.postcode}`].filter(Boolean).join("\n");
  const totals = `Postage  ${formatCents(o.shipping_cents)}\nTotal paid  ${formatCents(o.total_cents)} (incl. GST ${formatCents(o.gst_cents)})`;
  const link = token ? `\n\nTrack your order: ${orderLink(deps, o.ref, token)}\nThe link opens Australia Post's tracking as soon as your parcel is posted.` : "";
  await deps.email.send({
    template: "gift_order_confirmed",
    to: o.buyer_email,
    subject: `Racegrounds: order ${o.ref} confirmed, your gift card is on the way`,
    text: `Hi ${o.buyer_name},\n\nThanks for your order. Your gift card is on the way.\n\nOrder: ${o.ref}\n${items}\n${totals}\n\nGoing to:\n${address}${link}\n\nRacegrounds`,
    entity: "gift_card_orders",
    entityId: `${o.id}:confirmed`,
  });
  const settings = await loadSettings(deps.db);
  if (settings.booking_alert_email) {
    await deps.email.send({
      template: "gift_order_alert",
      to: settings.booking_alert_email,
      subject: `Gift card order ${o.ref} to post`,
      text: `A gift card order was just paid.\n\nOrder: ${o.ref}\n${items}\n${totals}\n\nPost to:\n${address}\n\nBuyer: ${o.buyer_name}, ${o.buyer_email}${o.buyer_phone ? `, ${o.buyer_phone}` : ""}\n\nPack and post it from the back office: Gift cards → Orders.`,
      entity: "gift_card_orders",
      entityId: `${o.id}:alert`,
    });
  }
}
