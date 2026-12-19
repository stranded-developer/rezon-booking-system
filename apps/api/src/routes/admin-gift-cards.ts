import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../context.js";
import { ApiError, mapDbError } from "../errors.js";
import { auditHeaders } from "../lib/audit-headers.js";
import { cancelGiftOrder, listGiftCards, listGiftOrders, postGiftOrder, setGiftOrderTracking, switchOnGiftCard } from "../services/gift-cards.js";
import { validate } from "../validate.js";

/** Gift cards: what is on sale, and orders to pack and post (D121–D125). Mounted inside adminRoutes. */
export const adminGiftCardRoutes = new Hono<AppEnv>();

const Id = z.object({ id: z.uuid() });
const Reason = z.string().trim().min(3).max(300);
const Scan = z.string().trim().min(8).max(100);

adminGiftCardRoutes.get("/gift-cards", async (c) => c.json({ products: await listGiftCards(c.get("deps"), { activeOnly: false }) }));

// The length can't change: cards of that length may already be printed.
adminGiftCardRoutes.patch(
  "/gift-cards/:id",
  validate("param", Id),
  validate(
    "json",
    z
      .object({
        name: z.string().trim().min(1).max(60).optional(),
        priceCents: z.number().int().min(100).max(1_000_000).optional(),
        followSessionPrice: z.boolean().optional(),
        active: z.boolean().optional(),
        reason: z.string().trim().max(300).optional(),
      })
      .refine((b) => Object.keys(b).some((k) => k !== "reason"), "Nothing to update"),
  ),
  async (c) => {
    const { reason, ...b } = c.req.valid("json");
    const { id } = c.req.valid("param");
    const patch = {
      ...(b.name !== undefined ? { name: b.name } : {}),
      ...(b.priceCents !== undefined ? { price_cents: b.priceCents } : {}),
      ...(b.followSessionPrice !== undefined ? { follow_session_price: b.followSessionPrice } : {}),
      ...(b.active !== undefined ? { active: b.active } : {}),
    };
    const { data, error } = await auditHeaders(c.get("deps").db.from("gift_card_products").update(patch).eq("id", id), c.get("operator").id, reason).select("id").maybeSingle();
    if (error) throw mapDbError(error);
    if (!data) throw new ApiError(404, "not_found", "Gift card not found");
    return c.json({ product: (await listGiftCards(c.get("deps"), { activeOnly: false })).find((p) => p.id === id) });
  },
);

adminGiftCardRoutes.get("/gift-orders", validate("query", z.object({ show: z.enum(["to_post", "all"]).default("to_post") })), async (c) =>
  c.json({ orders: await listGiftOrders(c.get("deps"), c.req.valid("query").show) }),
);

adminGiftCardRoutes.post(
  "/gift-orders/:id/post",
  validate("param", Id),
  validate("json", z.object({ codes: z.array(z.string().trim().min(4).max(40)).min(1).max(50), trackingNumber: Scan })),
  async (c) => c.json({ result: await postGiftOrder(c.get("deps"), c.get("operator").id, c.req.valid("param").id, c.req.valid("json")) }),
);

adminGiftCardRoutes.patch("/gift-orders/:id/tracking", validate("param", Id), validate("json", z.object({ trackingNumber: Scan, reason: Reason })), async (c) => {
  const b = c.req.valid("json");
  await setGiftOrderTracking(c.get("deps"), c.get("operator").id, c.req.valid("param").id, b.trackingNumber, b.reason);
  return c.json({ ok: true });
});

adminGiftCardRoutes.post("/gift-cards/switch-on", validate("json", z.object({ code: z.string().trim().min(1).max(40), reason: Reason })), async (c) => {
  const b = c.req.valid("json");
  return c.json({ card: await switchOnGiftCard(c.get("deps"), c.get("operator").id, b.code, b.reason) });
});

adminGiftCardRoutes.post("/gift-orders/:id/refund", validate("param", Id), validate("json", z.object({ reason: Reason })), async (c) =>
  c.json({ result: await cancelGiftOrder(c.get("deps"), c.get("operator").id, c.req.valid("param").id, c.req.valid("json").reason) }),
);
