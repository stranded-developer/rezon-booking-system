/**
 * Gift cards in the back office (D121–D125): a batch of codes with its CSV, packing an order by
 * scanning the card and the label, and the price switch.
 */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { loadFixture, localSupabase, money } from "./fixture";

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/screens/${name}.png`, fullPage: true });

async function signInAsOwner(page: Page) {
  const f = loadFixture();
  await page.goto("/");
  await page.getByLabel("Staff email").fill(f.owner.email);
  await page.getByLabel("Password").fill(f.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: new RegExp(f.owner.name) }).click();
  for (const digit of f.owner.pin) await page.keyboard.press(digit);
  await page.getByRole("link", { name: "Back office", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
}

test("print a batch, post an order, and set the price", async ({ page }) => {
  const db = localSupabase();
  const f = loadFixture();
  const { data: product, error } = await db.from("gift_card_products").select("*").eq("minutes", 60).single();
  if (error) throw error;

  // A paid order, as the website leaves it.
  const total = product.price_cents + 1200;
  const { data: created, error: orderError } = await db.rpc("gift_order_create", {
    p: {
      items: [{ productId: product.id, quantity: 1, unitPriceCents: product.price_cents }],
      buyer: { name: `E2E Giver ${f.run}`, email: `e2e-pos-giver-${f.run}@raceground.test` },
      address: { recipient: `Riley ${f.run}`, line1: "1 Test Street", suburb: "Newtown", state: "NSW", postcode: "2042" },
      shippingCents: 1200,
      shippingSource: "fallback",
      totalCents: total,
      gstCents: Math.round(total / 11),
      tokenHash: "a".repeat(64),
    },
  });
  if (orderError) throw orderError;
  const order = created as { id: string; ref: string };
  await db.rpc("gift_order_attach_checkout", { p_order: order.id, p_checkout_session_id: `cs_pos_${order.ref}` });
  const paid = await db.rpc("gift_order_confirm", { p_order: order.id, p: { paymentIntentId: `pi_pos_${order.ref}`, checkoutSessionId: `cs_pos_${order.ref}`, amountPaidCents: total } });
  if (paid.error) throw paid.error;

  await signInAsOwner(page);

  // ── A batch of 100 blank cards, and the file for the printer ──────────────
  await page.getByRole("link", { name: "Referral codes", exact: true }).click();
  await page.getByRole("button", { name: "Generate gift cards" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "60 minutes" }).click();
  await expect(dialog.getByLabel("How many cards")).toHaveValue("100");
  await dialog.getByRole("button", { name: "Generate 100 gift cards" }).click();
  await expect(page.getByTestId("created-codes").locator("div")).toHaveCount(100);
  await shot(page, "pos-30-gift-batch");
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download CSV" }).click();
  const csv = readFileSync(await (await download).path(), "utf8").split("\r\n");
  expect(csv).toHaveLength(101);
  expect(csv[0]).toBe("Code,Worth,Barcode / QR text,Uses,Used,Status,Expires,Gift card order");
  const code = csv[1]!.split(",")[0]!;
  expect(csv[1]).toBe(`${code},60 min gift card,rg:r:${code},1,0,Blank,,`);
  expect(new Set(csv.slice(1).map((l) => l.split(",")[0])).size).toBe(100);
  await page.keyboard.press("Escape");
  await page.getByLabel("Find a code").fill(code);
  await expect(page.getByRole("row", { name: new RegExp(code) })).toContainText("Blank");
  await shot(page, "pos-31-codes");

  // ── Pack and post: scan the card, then the label ──────────────────────────
  await page.getByRole("link", { name: "Gift cards", exact: true }).click();
  const row = page.getByRole("row", { name: new RegExp(order.ref) });
  await expect(row).toContainText("To post");
  await shot(page, "pos-32-gift-orders");
  await row.getByRole("button", { name: "Pack & post" }).click();
  const post = page.getByRole("dialog");
  await expect(post.getByRole("button", { name: "Mark as posted" })).toBeDisabled();
  // The scanner types the code and presses Enter.
  await post.getByLabel("Gift card code").fill(`rg:r:${code}`);
  await page.keyboard.press("Enter");
  await expect(post.getByTestId("scanned-cards")).toContainText(code);
  await post.getByLabel("Tracking number").fill("33POS0009876");
  await shot(page, "pos-33-post");
  await post.getByRole("button", { name: "Mark as posted" }).click();
  await expect(post).toBeHidden();
  await expect(row).toBeHidden();
  await page.getByRole("button", { name: "All orders" }).click();
  await expect(row).toContainText("Posted");
  await row.getByRole("button", { name: "Details" }).click();
  await expect(page.getByRole("dialog")).toContainText(code);
  await expect(page.getByRole("dialog").getByRole("link", { name: /Track 33POS0009876/ })).toHaveAttribute("href", "https://auspost.com.au/mypost/track/details/33POS0009876");
  await shot(page, "pos-34-order");
  await page.keyboard.press("Escape");
  const { data: live } = await db.from("referral_codes").select("activated_at, valid_until, gift_order_id").eq("code", code).single();
  expect(live).toMatchObject({ gift_order_id: order.id });
  expect(live!.activated_at).not.toBeNull();

  // ── The price: typed in, or following the session price (D122) ────────────
  await page.getByRole("button", { name: "Prices & postage" }).click();
  const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "60 minutes" }) });
  await expect(card.getByTestId("gift-price")).toHaveText(money(product.price_cents));
  try {
    await card.getByRole("radio", { name: /Follow the race session price/ }).check();
    const today = /\$\d+\.\d\d(?= today)/.exec((await card.textContent())!)![0];
    await card.getByRole("button", { name: "Save" }).click();
    await expect(card.getByTestId("gift-price")).toHaveText(today);
    await shot(page, "pos-35-gift-prices");
    await card.getByRole("radio", { name: "Set it myself" }).check();
    await card.getByLabel("Price", { exact: true }).fill("59.50");
    await card.getByRole("button", { name: "Save" }).click();
    await expect(card.getByTestId("gift-price")).toHaveText("$59.50");
  } finally {
    await db.from("gift_card_products").update({ price_cents: product.price_cents, follow_session_price: product.follow_session_price }).eq("id", product.id);
  }
});

test("a cashier switches a blank card on at the till, with a reason (D136)", async ({ page }) => {
  const db = localSupabase();
  const f = loadFixture();
  const { data: product } = await db.from("gift_card_products").select("id").eq("minutes", 60).single();
  const code = `TILL-${f.run}`.toUpperCase();
  const made = await db.from("referral_codes").insert({ code, kind: "gift_card", gift_product_id: product!.id, gift_minutes: 60, discount_type: "percent", discount_value: 10000, max_uses: 1 }).select("id").single();
  if (made.error) throw made.error;

  await page.goto("/");
  await page.getByLabel("Staff email").fill(f.cashier.email);
  await page.getByLabel("Password").fill(f.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: new RegExp(f.cashier.name) }).click();
  for (const digit of f.cashier.pin) await page.keyboard.press(digit);

  await page.getByRole("button", { name: "Gift card", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Card code").fill(`rg:r:${code}`);
  await page.keyboard.press("Enter");
  await expect(dialog.getByTestId("card-state")).toContainText("Blank 1 hour gift card");
  const on = dialog.getByRole("button", { name: "Switch on" });
  await expect(on).toBeDisabled();
  await dialog.getByPlaceholder("e.g. Sold at counter, cash").fill("Prize for the quiz night");
  await shot(page, "pos-36-switch-on");
  await on.click();
  await expect(dialog.getByTestId("card-state")).toContainText("Ready to use");
  await expect(on).toBeHidden();
  await shot(page, "pos-37-switched-on");

  const { data: card } = await db.from("referral_codes").select("activated_at, activated_by, gift_order_id").eq("id", made.data.id).single();
  expect(card).toMatchObject({ activated_by: f.cashier.id, gift_order_id: null });
  const { data: log } = await db.from("audit_log").select("actor_staff_id, reason").eq("action", "gift_card.switched_on").eq("entity_id", made.data.id);
  expect(log).toEqual([{ actor_staff_id: f.cashier.id, reason: "Prize for the quiz night" }]);
});
