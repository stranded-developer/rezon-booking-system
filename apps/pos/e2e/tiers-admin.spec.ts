/**
 * Free play on a tier is set in races, not minutes (D119). The test makes its own inactive tier and
 * deletes it afterwards, so it never changes a real tier and the database's tier checks still pass.
 */
import { expect, test, type Page } from "@playwright/test";
import { loadFixture, localSupabase } from "./fixture";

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

test("the owner sets a tier's free races per month, saved as 30-minute sessions", async ({ page }) => {
  const f = loadFixture();
  const db = localSupabase();
  const name = `E2E Tier ${f.run}`;
  const { data: tier, error } = await db
    .from("membership_tiers")
    .insert({ name, discount_bp: 1000, monthly_price_cents: 4800, monthly_free_minutes: 60, max_balance_minutes: 600, sort: 900, perks: [], active: false })
    .select("id")
    .single();
  expect(error).toBeNull();

  try {
    await signInAsOwner(page);
    await page.getByRole("link", { name: "Membership tiers", exact: true }).first().click();
    const card = page.locator("section").filter({ has: page.getByRole("heading", { name, exact: true }) });
    const races = card.getByLabel("Free races/mo");
    await expect(races).toHaveValue("2");
    await expect(card.getByLabel("Roll-over cap (races)")).toHaveValue("20");

    await races.fill("4");
    await card.getByRole("button", { name: "Save benefits" }).click();
    await expect(card.getByText("Benefits saved")).toBeVisible();

    const { data: saved } = await db.from("membership_tiers").select("monthly_free_minutes, max_balance_minutes").eq("id", tier!.id).single();
    expect(saved).toEqual({ monthly_free_minutes: 120, max_balance_minutes: 600 });
  } finally {
    await db.from("membership_tiers").delete().eq("id", tier!.id);
  }
});
