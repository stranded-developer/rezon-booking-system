/**
 * Gift cards on the website (D121–D125): the cart and postage, the customer's own tracking link,
 * and booking with a card. The payment itself is in gift-cards-stripe below, behind E2E_STRIPE.
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { loadFixture, localSupabase } from "./fixture";
import { payWithTestCard } from "./stripe";

/** Whether the API the tests run against quotes real Australia Post prices (its own .env.local, as the e2e server loads it). */
const apiHasAusPostKey = (() => {
  if (process.env.AUSPOST_API_KEY) return true;
  const file = resolve("../api/.env.local");
  return existsSync(file) && /^AUSPOST_API_KEY=\S/m.test(readFileSync(file, "utf8"));
})();

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/screens/${name}.png`, fullPage: true });

let db: ReturnType<typeof localSupabase>;
let run: string;
let product: { id: string; name: string; minutes: number; price_cents: number };
const orderIds: string[] = [];
const codeIds: string[] = [];

test.beforeAll(async () => {
  db = localSupabase();
  run = loadFixture().run;
  const { data, error } = await db.from("gift_card_products").select("id, name, minutes, price_cents").eq("minutes", 60).single();
  if (error) throw error;
  product = data as typeof product;
});
test.afterAll(async () => {
  await db.from("referral_codes").update({ active: false }).in("id", codeIds);
});

async function fillOrder(page: Page) {
  await page.getByLabel("Name on the parcel").fill("Riley Racer");
  await page.getByLabel("Street address").fill("1 Test Street");
  await page.getByLabel("Suburb").fill("Newtown");
  await page.getByLabel("Postcode").fill("2042");
  await page.getByLabel("Your name").fill(`E2E Giver ${run}`);
  await page.getByLabel("Your email").fill(`e2e-giver-${run}@raceground.test`);
}

test("choose a session, fill the cart, and see the postage for the address", async ({ page }) => {
  await page.goto("/gift-cards");
  await expect(page.getByRole("heading", { level: 1, name: /The perfect gift for racing fans/i })).toBeVisible();
  // D121: these cards are posted, never emailed.
  await expect(page.getByText(/instant delivery|sent by email/i)).toHaveCount(0);
  await shot(page, "web-21-gift-cards");

  await page.getByRole("button", { name: new RegExp(`^${product.name}`) }).click();
  await page.getByRole("group", { name: "Quantity", exact: true }).getByRole("button", { name: "More" }).click();
  // On a phone, where the form is well below the button: adding goes on to it by itself.
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByLabel("Name on the parcel")).toBeInViewport();
  await page.waitForTimeout(800); // the smooth scroll settling, for the picture
  await page.screenshot({ path: "test-results/screens/web-21b-gift-cards-added-phone.png" });
  await page.setViewportSize(desktop);
  const summary = page.getByTestId("gift-summary");
  await expect(summary).toContainText(`2 × ${product.name}`);
  await expect(summary).toContainText("Enter a postcode");
  const pay = summary.getByRole("button", { name: /^Pay/ });
  await expect(pay).toBeDisabled();

  await fillOrder(page);
  const total = (cents: number) => `$${(cents / 100).toFixed(2)}`;
  const { data: st } = await db.from("venue_settings").select("gift_fallback_shipping_cents").eq("id", 1).single();
  // With no Australia Post key the set postage is charged; with one, whatever they answer.
  if (!apiHasAusPostKey) await expect(summary.getByRole("button", { name: `Pay ${total(2 * product.price_cents + st!.gift_fallback_shipping_cents)}` })).toBeVisible();
  await expect(pay).toBeDisabled();
  await summary.getByRole("checkbox").check();
  await expect(pay).toBeEnabled();
  await shot(page, "web-22-gift-cart");

  // A postcode from another state is caught before paying.
  await page.getByLabel("Postcode").fill("3000");
  await expect(summary.getByText("Postcode 3000 isn't in NSW", { exact: false })).toBeVisible();
  await expect(pay).toBeDisabled();

  // Leaving and coming back (as after an unfinished payment) keeps the cart and the address.
  await page.goto("/gift-cards?abandoned=1");
  await expect(page.getByText("nothing was charged", { exact: false })).toBeVisible();
  await expect(page.getByTestId("gift-summary")).toContainText(`2 × ${product.name}`);
  await expect(page.getByLabel("Suburb")).toHaveValue("Newtown");
});

/** An order as the API would leave it after payment, without going to Stripe. */
async function paidOrder() {
  const token = randomBytes(32).toString("base64url");
  const total = product.price_cents + 1200;
  const { data: order, error } = await db.rpc("gift_order_create", {
    p: {
      items: [{ productId: product.id, quantity: 1, unitPriceCents: product.price_cents }],
      buyer: { name: `E2E Giver ${run}`, email: `e2e-giver-${run}@raceground.test` },
      address: { recipient: "Riley Racer", line1: "1 Test Street", suburb: "Newtown", state: "NSW", postcode: "2042" },
      shippingCents: 1200,
      shippingSource: "fallback",
      totalCents: total,
      gstCents: Math.round(total / 11),
      tokenHash: createHash("sha256").update(token).digest("hex"),
    },
  });
  if (error) throw error;
  const o = order as { id: string; ref: string };
  orderIds.push(o.id);
  const checkout = `cs_e2e_${o.ref}`;
  const attach = await db.rpc("gift_order_attach_checkout", { p_order: o.id, p_checkout_session_id: checkout });
  if (attach.error) throw attach.error;
  const paid = await db.rpc("gift_order_confirm", { p_order: o.id, p: { paymentIntentId: `pi_e2e_${o.ref}`, checkoutSessionId: checkout, amountPaidCents: total } });
  if (paid.error) throw paid.error;
  return { ...o, link: `/gift-cards/${o.ref}?token=${token}` };
}

async function pickDay(panel: Locator) {
  const date = new Date(Date.now() + 4 * 86_400_000);
  const label = new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Sydney", weekday: "short", day: "numeric", month: "short" }).format(date).replace(/,/g, "");
  const day = panel.getByRole("button", { name: new RegExp(`^${label}`) });
  // Opened by its address, the panel is there before its calendar is.
  await expect(panel.getByRole("button", { name: /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) / }).and(panel.locator(":enabled")).first()).toBeVisible();
  for (let i = 0; i < 3; i++) {
    if ((await day.count()) > 0 && (await day.first().isEnabled())) break;
    await panel.getByRole("button", { name: "Next month" }).click();
  }
  await day.first().click();
}

test("one link from order to delivery, then the card books a session", async ({ page }) => {
  const order = await paidOrder();
  await page.goto(order.link);
  await expect(page.getByText("Your gift card is on the way", { exact: false })).toBeVisible();
  await expect(page.getByText("Riley Racer", { exact: false })).toBeVisible();
  await shot(page, "web-23-gift-order");

  const { data: card, error } = await db
    .from("referral_codes")
    .insert({ kind: "gift_card", gift_product_id: product.id, gift_minutes: product.minutes, discount_type: "percent", discount_value: 10_000, max_uses: 1 })
    .select("id, code")
    .single();
  if (error) throw error;
  codeIds.push(card.id as string);

  // Before it is posted, the card is worth nothing.
  await page.goto("/book?experience=quick_race");
  const panel = page.getByRole("dialog");
  await pickDay(panel);
  await panel.getByRole("button").filter({ hasText: /\d+ spots?/ }).first().click();
  await panel.getByRole("button", { name: "No, continue as a guest" }).click();
  await panel.getByRole("button", { name: "1 hour", exact: true }).click();
  await panel.getByLabel("Referral code or gift card").first().fill(card.code as string);
  await panel.getByRole("button", { name: "Apply" }).click();
  await expect(panel.getByText(/hasn't been activated/)).toBeVisible();

  // Posted from the back office: the same link now goes to Australia Post.
  const posted = await db.rpc("gift_order_post", { p_order: order.id, p_staff: loadFixture().staff.id, p: { codes: [card.code], trackingNumber: "33E2E0001234" } });
  if (posted.error) throw posted.error;
  const tracking = await page.request.get(order.link, { maxRedirects: 0 });
  expect(tracking.status()).toBe(307);
  expect(tracking.headers().location).toBe("https://auspost.com.au/mypost/track/details/33E2E0001234");

  await panel.getByRole("button", { name: "Apply" }).click();
  await expect(panel.getByText(/applied: gift card for up to 1 hour/)).toBeVisible();
  await panel.getByRole("textbox", { name: "Name", exact: true }).fill("E2E Riley Racer");
  await panel.getByRole("textbox", { name: /^Email/ }).fill(`e2e-riley-${run}@raceground.test`);
  await shot(page, "web-24-book-with-gift-card");
  await panel.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(panel.getByText("Total to pay").locator("xpath=following-sibling::span")).toHaveText("$0.00");
  await panel.getByRole("checkbox").last().check();
  await panel.getByRole("button", { name: /Confirm booking/ }).click();
  await expect(page.getByText("Your booking is confirmed")).toBeVisible();

  // Used once, it is used.
  const { data: used } = await db.from("referral_codes").select("uses_count").eq("id", card.id).single();
  expect(used!.uses_count).toBe(1);
  const ref = (await page.getByTestId("booking-ref").textContent())!.trim();
  await db.from("bookings").update({ status: "cancelled", cancelled_at: new Date().toISOString(), cancel_reason: "e2e teardown" }).eq("ref", ref);
});

test("an order link without its code shows nothing", async ({ page }) => {
  await page.goto("/gift-cards/ABCDEF");
  await expect(page.getByText("This link is missing its code", { exact: false })).toBeVisible();
});

test("a gift card is paid for on Stripe and confirmed", async ({ page }) => {
  test.skip(process.env.E2E_STRIPE !== "1", "Set E2E_STRIPE=1 and run `stripe listen` to test a real payment");
  await page.goto("/gift-cards");
  await page.getByRole("button", { name: new RegExp(`^${product.name}`) }).click();
  await page.getByRole("button", { name: "Add to cart" }).click();
  await fillOrder(page);
  const summary = page.getByTestId("gift-summary");
  await summary.getByRole("checkbox").check();
  await summary.getByRole("button", { name: /^Pay \$/ }).click();
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 60_000 });
  await payWithTestCard(page, `E2E Giver ${run}`);
  await page.waitForURL(/\/gift-cards\/[A-Z0-9]{6}\?/, { timeout: 90_000 });
  await expect(page.getByText("Order confirmed. Your gift card is on the way.")).toBeVisible({ timeout: 60_000 });
  await shot(page, "web-26-gift-paid");
});
