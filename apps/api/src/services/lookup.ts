import { createHash } from "node:crypto";
import type { Db } from "@raceground/db";
import { ApiError, mapDbError } from "../errors.js";

export interface MemberSummary {
  id: string;
  memberNo: string;
  name: string;
  email: string | null;
  phone: string | null;
  status: string;
  tierId: string;
  tierName: string;
  discountBp: number;
  /** No membership: only hours given in the back office (D131). */
  hoursOnly: boolean;
  balanceMinutes: number;
  /** Discount and balance may be used (active, or cancelling until period end). */
  eligible: boolean;
}

const MEMBER_SELECT =
  "id, member_no, status, current_period_end, stripe_subscription_id, customers!inner(name, email, phone), membership_tiers!members_tier_id_fkey(id, name, discount_bp, hours_only)" as const;

type MemberRow = {
  id: string;
  member_no: string;
  status: string;
  current_period_end: string | null;
  stripe_subscription_id: string | null;
  customers: { name: string; email: string | null; phone: string | null };
  membership_tiers: { id: string; name: string; discount_bp: number; hours_only: boolean };
};

/**
 * A membership paid for at the counter simply runs out: once its period has passed it gives nothing,
 * even before the daily job marks it ended. One billed through Stripe is left to Stripe's events.
 */
function expired(row: MemberRow, now: Date): boolean {
  return row.stripe_subscription_id === null && row.current_period_end !== null && new Date(row.current_period_end) <= now;
}

async function withBalances(db: Db, rows: MemberRow[], now: Date = new Date()): Promise<MemberSummary[]> {
  if (rows.length === 0) return [];
  const { data, error } = await db
    .from("member_balances")
    .select("member_id, balance_minutes")
    .in(
      "member_id",
      rows.map((r) => r.id),
    );
  if (error) throw mapDbError(error);
  const balance = new Map(data.map((b) => [b.member_id, b.balance_minutes ?? 0]));
  return rows.map((r) => ({
    id: r.id,
    memberNo: r.member_no,
    name: r.customers.name,
    email: r.customers.email,
    phone: r.customers.phone,
    status: r.status,
    tierId: r.membership_tiers.id,
    tierName: r.membership_tiers.name,
    discountBp: r.membership_tiers.discount_bp,
    hoursOnly: r.membership_tiers.hours_only,
    balanceMinutes: balance.get(r.id) ?? 0,
    eligible: (r.status === "active" || r.status === "cancelling") && !expired(r, now),
  }));
}

export async function getMember(db: Db, memberId: string): Promise<MemberSummary> {
  const { data, error } = await db.from("members").select(MEMBER_SELECT).eq("id", memberId).maybeSingle();
  if (error) throw mapDbError(error);
  if (!data) throw new ApiError(404, "not_found", "Member not found");
  return (await withBalances(db, [data as unknown as MemberRow]))[0]!;
}

export const hashQrToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Member QR payload: rg:m:<token>. */
export async function findMemberByQr(db: Db, code: string): Promise<MemberSummary> {
  const m = /^rg:m:([A-Za-z0-9_-]{20,128})$/.exec(code.trim());
  if (!m) throw new ApiError(422, "invalid_qr", "That is not a Racegrounds member code");
  const { data, error } = await db.from("members").select(MEMBER_SELECT).eq("qr_token_hash", hashQrToken(m[1]!)).maybeSingle();
  if (error) throw mapDbError(error);
  if (!data) throw new ApiError(404, "not_found", "Member card not recognised");
  return (await withBalances(db, [data as unknown as MemberRow]))[0]!;
}

export async function searchMembers(db: Db, query: string): Promise<MemberSummary[]> {
  const q = query.replace(/[,()%*\\]/g, " ").trim();
  if (q.length < 3) throw new ApiError(422, "validation_failed", "Type at least 3 characters");
  const { data, error } = await db
    .from("members")
    .select(MEMBER_SELECT)
    .or(`name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`, { referencedTable: "customers" })
    .order("member_no")
    .limit(10);
  if (error) throw mapDbError(error);
  return withBalances(db, data as unknown as MemberRow[]);
}

export interface ReferralSummary {
  id: string;
  code: string;
  type: "percent" | "fixed";
  value: number;
  usesCount: number;
  maxUses: number;
  validUntil: string | null;
  usable: boolean;
  reason: "inactive" | "not_activated" | "expired" | "used_up" | null;
  /** Set on a gift card (D121): one simulator session, for one person, up to this long. */
  giftCard: { minutes: number; resourceTypeId: string } | null;
}

/** Accepts a typed code (any case) or a scanned rg:r:<code>. */
export async function getReferral(db: Db, input: string, now: Date): Promise<ReferralSummary> {
  const code = input.trim().replace(/^rg:r:/i, "").toUpperCase();
  // Made codes are 6 characters; a gift card may have its own, 4 to 20 (D134).
  if (!/^[A-Z0-9][A-Z0-9-]{2,18}[A-Z0-9]$/.test(code)) throw new ApiError(404, "not_found", "Referral code not found");
  const { data, error } = await db.from("referral_codes").select("*, gift_card_products(resource_type_id)").eq("code", code).maybeSingle();
  if (error) throw mapDbError(error);
  if (!data) throw new ApiError(404, "not_found", "Referral code not found");
  const reason = !data.active
    ? "inactive"
    : data.kind === "gift_card" && !data.activated_at
      ? "not_activated"
      : data.valid_until && new Date(data.valid_until) <= now
        ? "expired"
        : data.uses_count >= data.max_uses
          ? "used_up"
          : null;
  return {
    id: data.id,
    code: data.code,
    type: data.discount_type as "percent" | "fixed",
    value: data.discount_value,
    usesCount: data.uses_count,
    maxUses: data.max_uses,
    validUntil: data.valid_until,
    usable: reason === null,
    reason,
    giftCard: data.kind === "gift_card" ? { minutes: data.gift_minutes!, resourceTypeId: data.gift_card_products!.resource_type_id } : null,
  };
}

/** Why a code was refused, in words staff and customers can act on. */
export function referralRefused(r: ReferralSummary): ApiError {
  const message =
    r.reason === "not_activated"
      ? "This gift card hasn't been activated. It starts working once its order is posted."
      : r.giftCard && r.reason === "used_up"
        ? "This gift card has already been used"
        : r.giftCard && r.reason === "expired"
          ? "This gift card has expired"
          : "This referral code can no longer be used";
  return new ApiError(409, "referral_invalid", message, { reason: r.reason });
}

/** D121: what a gift card can be spent on. The database checks it again when it is used. */
export function checkGiftCardUse(referral: ReferralSummary | null, use: { resourceTypeId: string; minutes: number; partySize?: number }) {
  const card = referral?.giftCard;
  if (!card) return;
  if (use.resourceTypeId !== card.resourceTypeId) throw new ApiError(409, "gift_card_wrong_session", "This gift card is for a simulator session");
  if ((use.partySize ?? 1) > 1) throw new ApiError(409, "gift_card_one_person", "A gift card is for one person. Book the others separately.");
  if (use.minutes > card.minutes) {
    throw new ApiError(409, "gift_card_too_short", `This gift card covers up to ${card.minutes} minutes. Choose a shorter session.`);
  }
}
