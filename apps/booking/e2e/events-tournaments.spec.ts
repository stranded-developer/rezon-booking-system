/**
 * The event pop-up and banner (D69), and signing up for a tournament (D68).
 *
 * Creates its own event and tournaments so nothing depends on what the venue happens to have on,
 * and so the suite still passes on a used database. Only free entries are signed up for here:
 * paying goes through the same Stripe Checkout as a booking, which is covered elsewhere.
 */
import { expect, test, type Page } from "@playwright/test";
import { loadFixture, localSupabase } from "./fixture";
import { payWithTestCard } from "./stripe";

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/screens/${name}.png`, fullPage: true });

// The fixture is written by global setup, and reading Supabase's settings shells out, so both
// wait until the suite actually starts rather than running while the files are being collected.
let db: ReturnType<typeof localSupabase>;
let run: string;
let eventTitle: string;
let freeName: string;
let paidName: string;
let soloName: string;
let soonName: string;
let pastName: string;

let eventId: string;
const tournamentIds: string[] = [];
/** Made and deleted whole: nobody takes a spot in these. */
const extraIds: string[] = [];

test.beforeAll(async () => {
  db = localSupabase();
  run = loadFixture().run;
  eventTitle = `E2E Race of Champions ${run}`;
  freeName = `E2E Free Cup ${run}`;
  paidName = `E2E Paid Cup ${run}`;
  soloName = `E2E One Spot ${run}`;
  soonName = `E2E Coming Soon ${run}`;
  pastName = `E2E Last Cup ${run}`;

  const { data: event, error } = await db
    .from("site_events")
    .insert({
      title: eventTitle,
      body: "Our biggest competition yet.",
      detail: "$2,000 cash prize pool",
      cta_label: "Enter now",
      cta_url: "/tournaments",
      as_popup: true,
      as_banner: true,
    })
    .select("id")
    .single();
  if (error) throw error;
  eventId = event.id as string;

  const soon = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const { data: tournaments, error: tError } = await db
    .from("tournaments")
    .insert([
      { name: freeName, blurb: "Free to enter.", starts_at: soon(10), spots: 8, entry_fee_cents: 0, published: true },
      { name: paidName, starts_at: soon(11), spots: 8, entry_fee_cents: 2500, published: true },
      { name: soloName, starts_at: soon(12), spots: 1, entry_fee_cents: 0, published: true },
      { name: `E2E Draft ${run}`, starts_at: soon(13), spots: 8, entry_fee_cents: 0, published: false },
    ])
    .select("id");
  if (tError) throw tError;
  tournamentIds.push(...tournaments.map((t) => t.id as string));

  const { data: more, error: mError } = await db
    .from("tournaments")
    .insert([
      { name: soonName, kind: "event", label: "Race night", tagline: "Good racing.", spots: 8, sign_up: "interest", starts_at: null, entry_fee_cents: null, published: true },
      // Ended an hour ago, so it is the latest on the winners list.
      { name: pastName, starts_at: new Date(Date.now() - 3_600_000).toISOString(), spots: 8, entry_fee_cents: 0, sign_up: "open", published: true, kind: "tournament", label: null, tagline: null },
    ])
    .select("id, name");
  if (mError) throw mError;
  extraIds.push(...more.map((t) => t.id as string));
  const past = more.find((t) => t.name === pastName)!.id as string;
  const { error: wError } = await db.from("tournament_results").insert([
    { tournament_id: past, place: 1, first_name: "Sam", prize: "$2,000" },
    { tournament_id: past, place: 2, first_name: "Ali", prize: null },
    { tournament_id: past, place: 3, first_name: "Bo", prize: null },
    { tournament_id: past, place: 4, first_name: "Dee", prize: null },
  ]);
  if (wError) throw wError;
});

test.afterAll(async () => {
  await db.from("site_events").update({ active: false }).eq("id", eventId);
  await db.from("tournament_entries").update({ status: "expired" }).in("tournament_id", tournamentIds).eq("status", "held");
  await db.from("tournaments").update({ published: false }).in("id", tournamentIds);
  await db.from("tournaments").delete().in("id", extraIds);
});

test("an event shows as a pop-up and a banner, and stays shut once closed", async ({ page }) => {
  await page.goto("/");

  // The banner is there straight away; the pop-up arrives a beat later.
  const banner = page.getByText(eventTitle).first();
  await expect(banner).toBeVisible();

  const popup = page.getByRole("dialog");
  await expect(popup).toBeVisible({ timeout: 10_000 });
  await expect(popup).toContainText("$2,000 cash prize pool");
  await expect(popup.getByRole("link", { name: "Enter now" })).toBeVisible();
  await shot(page, "web-10-event-popup");

  // Closing it puts it away for this visitor, and it does not come back on the next page.
  await popup.getByRole("button", { name: "Close" }).click();
  await expect(popup).toBeHidden();
  await page.goto("/");
  await page.waitForTimeout(2000);
  await expect(page.getByRole("dialog")).toBeHidden();

  // The pop-up belongs on the landing page only: elsewhere it would sit over what the visitor
  // came for. The banner still carries the event.
  await page.goto("/tournaments");
  await page.waitForTimeout(2000);
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText(eventTitle).first()).toBeVisible();

  // The banner is dismissed separately, and it stays dismissed too.
  await page.getByRole("button", { name: `Hide ${eventTitle}` }).click();
  await expect(page.getByText(eventTitle)).toBeHidden();
  await page.goto("/");
  await expect(page.getByText(eventTitle)).toBeHidden();
});

/** From the list to the event's own page, as a visitor would. */
async function openEvent(page: Page, name: string) {
  await page.goto("/tournaments");
  await page.getByRole("article").filter({ hasText: name }).getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 20_000 });
}

test("a guest signs up for a free tournament and gets an entry code", async ({ page }) => {
  await page.goto("/tournaments");

  // Only published tournaments are offered.
  await expect(page.getByRole("heading", { name: freeName })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: paidName })).toBeVisible();
  await expect(page.getByRole("heading", { name: `E2E Draft ${run}` })).toBeHidden();

  const free = page.getByRole("article").filter({ hasText: freeName });
  await expect(free).toContainText("8 spots left");
  await expect(free).toContainText("Free");
  await expect(page.getByRole("article").filter({ hasText: paidName })).toContainText("$25.00");
  await shot(page, "web-11-tournaments");

  await openEvent(page, freeName);
  await expect(page.getByText("Alexandria, Sydney")).toBeVisible();
  // Full name and email, then straight in: nothing else to tick.
  const confirm = page.getByRole("button", { name: "Register", exact: true });
  await page.getByLabel("Full name").fill(`E2E Entrant ${run}`);
  await page.getByLabel("Email address").fill("not-an-email");
  await expect(confirm).toBeDisabled();
  await page.getByLabel("Email address").fill(`e2e-entrant-${run}@raceground.test`);
  await expect(confirm).toBeEnabled();
  await shot(page, "web-11b-tournament");
  await confirm.click();

  await page.waitForURL(/\/tournaments\/[A-Z0-9]{6}\?token=/);
  await expect(page.getByText(/You're in/)).toBeVisible();
  const ref = (await page.getByTestId("entry-ref").textContent())!.trim();
  expect(ref).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
  await expect(page.getByTestId("entry-qr")).toBeVisible();
  await shot(page, "web-12-entry");

  // The spot is gone from the count.
  await page.goto("/tournaments");
  await expect(page.getByRole("article").filter({ hasText: freeName })).toContainText("7 spots left", { timeout: 20_000 });
});

test("a guest gives their name and email, then goes straight to payment", async ({ page }) => {
  test.skip(process.env.E2E_STRIPE !== "1", "Set E2E_STRIPE=1 and run `stripe listen` to pay in the Stripe sandbox");
  test.setTimeout(180_000);
  await openEvent(page, paidName);
  await page.getByLabel("Full name").fill(`E2E Payer ${run}`);
  await page.getByLabel("Email address").fill(`e2e-payer-${run}@raceground.test`);
  await page.getByRole("button", { name: "Register & pay $25.00" }).click();

  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 60_000 });
  await expect(page.getByText(paidName).first()).toBeVisible({ timeout: 30_000 });
  await payWithTestCard(page, `E2E Payer ${run}`);

  await page.waitForURL(/\/tournaments\/[A-Z0-9]{6}\?token=/, { timeout: 90_000 });
  await expect(page.getByText(/You're in/)).toBeVisible({ timeout: 60_000 });
  const { data } = await db.from("tournament_entries").select("status, customers!inner(email)").eq("customers.email", `e2e-payer-${run}@raceground.test`);
  expect(data).toEqual([expect.objectContaining({ status: "confirmed" })]);
});

test("a tournament with one spot fills up and says so", async ({ page }) => {
  await openEvent(page, soloName);
  await expect(page.getByText("1 spot left")).toBeVisible();
  await page.getByLabel("Full name").fill(`E2E Only ${run}`);
  await page.getByLabel("Email address").fill(`e2e-only-${run}@raceground.test`);
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await page.waitForURL(/\/tournaments\/[A-Z0-9]{6}\?token=/);

  await openEvent(page, soloName);
  await expect(page.getByText("This one is full.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Register", exact: true })).toBeHidden();
});

test("with details to come, people register their interest (D127)", async ({ page }) => {
  await openEvent(page, soonName);
  await expect(page.getByText("To be announced")).toHaveCount(3); // date, race format and entry fee
  await page.getByLabel("Full name").fill("Ines");
  await page.getByLabel("Email address").fill(`e2e-ines-${run}@raceground.test`);
  await shot(page, "web-18-register-interest");
  await page.getByRole("button", { name: "Register interest" }).click();
  await expect(page.getByText("Thanks, Ines.", { exact: false })).toBeVisible();
  const { data } = await db.from("tournament_interest").select("name, email").eq("email", `e2e-ines-${run}@raceground.test`);
  expect(data).toHaveLength(1);
});

test("winners show on the events page, the full list and their tournament (D128)", async ({ page }) => {
  await page.goto("/tournaments");
  const latest = page.getByRole("region", { name: "Winners" });
  await expect(latest.getByRole("listitem")).toHaveCount(3);
  await expect(latest).toContainText("$2,000");
  await shot(page, "web-19-events-winners");
  await latest.getByRole("link", { name: "Full winners list" }).click();

  const mine = page.getByRole("region", { name: pastName });
  await expect(mine).toContainText(/1st\s*Sam/i);
  await expect(mine).toContainText(/4th\s*Dee/i);
  await shot(page, "web-20-winners");
  await mine.getByRole("link", { name: pastName }).click();
  await expect(page.getByRole("heading", { name: "That's a wrap" })).toBeVisible();
  await expect(page.getByText("Sam", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Register/ })).toHaveCount(0);
});

test("a wrong address says so", async ({ page }) => {
  await page.goto("/tournaments/no-such-event");
  await expect(page.getByText("We couldn't find that event.", { exact: false })).toBeVisible();
});

test("with nothing on, the page says there is no tournament", async ({ page }) => {
  // The launch events and anything the venue has published are put back afterwards.
  const { data: live } = await db.from("tournaments").select("id").eq("published", true);
  const ids = live!.map((t) => t.id as string);
  await db.from("tournaments").update({ published: false }).in("id", ids);
  try {
    await page.goto("/tournaments");
    await expect(page.getByRole("heading", { name: "No tournament available" })).toBeVisible();
    await shot(page, "web-13-no-tournament");
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Events and tournaments" })).toHaveCount(0);
  } finally {
    await db.from("tournaments").update({ published: true }).in("id", ids);
  }
});
