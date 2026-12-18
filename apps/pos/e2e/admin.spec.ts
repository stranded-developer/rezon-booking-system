import { expect, test, type Page } from "@playwright/test";
import { loadFixture, localSupabase, money, resourceTypeRate, tierValues } from "./fixture";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8787";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/screens/${name}.png`, fullPage: true });

test("a superadmin uses the back office: referral codes, complimentary member, balance, rules validation, venue, audit", async ({ page }) => {
  const f = loadFixture();

  // Sign in as the owner and open the back office from the floor.
  await page.goto("/");
  await page.getByLabel("Staff email").fill(f.owner.email);
  await page.getByLabel("Password").fill(f.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: new RegExp(f.owner.name) }).click();
  for (const d of f.owner.pin) await page.keyboard.press(d);
  await page.getByRole("link", { name: "Back office", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
  await shot(page, "admin-01-sales");

  // Referral codes: generate two 15% codes with 3 uses each.
  await page.getByRole("link", { name: "Referral codes", exact: true }).click();
  await page.getByRole("button", { name: "Generate codes" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Percent off").fill("15");
  await dialog.getByLabel("Max uses (each)").fill("3");
  await dialog.getByLabel("How many codes").fill("2");
  await dialog.getByRole("button", { name: "Generate 2 codes" }).click();
  const created = page.getByTestId("created-codes");
  await expect(created.locator("div")).toHaveCount(2);
  const codes = (await created.locator("div").allTextContents()).map((c) => c.trim());
  codes.forEach((c) => expect(c).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/));
  await shot(page, "admin-02-codes-created");
  await page.keyboard.press("Escape");
  const row = page.getByRole("row", { name: new RegExp(codes[0]!) });
  await expect(row).toContainText("15% off");
  await expect(row).toContainText("0 / 3");
  await expect(row).toContainText("Usable");

  // Members: add a complimentary Gold member, show their card, then add 45 free minutes.
  const memberName = `E2E Comp ${f.run}`;
  await page.getByRole("link", { name: "Members", exact: true }).click();
  await page.getByRole("button", { name: "Add complimentary member" }).click();
  const add = page.getByRole("dialog");
  await add.getByLabel("Name").fill(memberName);
  await add.getByLabel("Email").fill(`e2e-comp-${f.run}@raceground.test`);
  const goldTier = await tierValues("Gold");
  await add.getByLabel("Tier").selectOption({ label: `${goldTier.name} · ${goldTier.discountBp / 100}% off` });
  await add.getByLabel("Reason").fill("Staff perk");
  await add.getByRole("button", { name: "Create member" }).click();
  await expect(page.getByText("Member created")).toBeVisible();
  await expect(page.getByTestId("member-qr").locator("svg")).toBeVisible();
  await shot(page, "admin-03-member-card");
  await page.keyboard.press("Escape");

  await page.getByPlaceholder("Search name, email or phone").fill(memberName);
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("row", { name: new RegExp(memberName) }).click();
  const member = page.getByRole("dialog");
  await expect(member.getByTestId("member-balance")).toHaveText("0 min");
  await member.getByLabel("Minutes (+/−)").fill("45");
  await member.getByLabel("Reason").first().fill("Goodwill");
  await member.getByRole("button", { name: "Add 45 min" }).click();
  await expect(member.getByTestId("member-balance")).toHaveText("45 min");
  await expect(member.getByText("+45 min")).toBeVisible();
  await expect(member.getByText(/Goodwill/)).toBeVisible();
  await shot(page, "admin-04-member-balance");
  await page.keyboard.press("Escape");

  // D131: someone with free hours and no membership, all on one form.
  const hoursName = `E2E Hours ${f.run}`;
  await page.getByRole("button", { name: "Add complimentary member" }).click();
  const addHours = page.getByRole("dialog");
  await addHours.getByLabel("Name").fill(hoursName);
  await addHours.getByLabel("Email").fill(`e2e-hours-${f.run}@raceground.test`);
  await addHours.getByLabel("Tier").selectOption({ label: "No membership (hours only)" });
  await addHours.getByLabel("Reason").fill("Competition prize");
  await addHours.getByLabel("Hours to give (optional)").fill("1.1");
  await expect(addHours.getByRole("button", { name: "Create member" })).toBeDisabled();
  await addHours.getByLabel("Hours to give (optional)").fill("1.5");
  await shot(page, "admin-04b-hours-only-form");
  await addHours.getByRole("button", { name: "Create member" }).click();
  await expect(page.getByText("Member created")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByPlaceholder("Search name, email or phone").fill(hoursName);
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("row", { name: new RegExp(hoursName) }).click();
  await expect(member.getByTestId("member-balance")).toHaveText("90 min");
  await expect(member).toContainText("No membership (hours only)");
  await expect(member).not.toContainText("0% off");
  await shot(page, "admin-04c-hours-only-member");
  await page.keyboard.press("Escape");

  // Rules: an overlapping happy hour is refused with a clear message.
  await page.getByRole("link", { name: "Rates & happy hours", exact: true }).click();
  // The billiard rate is read from the database, not typed in: it is the owner's to change (D74).
  await expect(page.getByRole("cell", { name: money(await resourceTypeRate("billiard")) }).first()).toBeVisible();

  // The venue runs no percentage happy hour any more (D74), so this makes the one it clashes
  // with. It is scoped to the simulators, not "Everything", so it cannot change what any other test in
  // this suite is charged — and it is switched off again the moment the assertion is done.
  await page.getByRole("button", { name: "Add happy hour" }).click();
  const first = page.getByRole("dialog");
  await first.getByLabel("Name").fill(`E2E base ${f.run}`);
  await first.getByRole("button", { name: "Driving Simulator", exact: true }).click();
  await first.getByRole("button", { name: "Add happy hour" }).click();
  await expect(page.getByRole("cell", { name: `E2E base ${f.run}` })).toBeVisible();

  await page.getByRole("button", { name: "Add happy hour" }).click();
  const hh = page.getByRole("dialog");
  await hh.getByLabel("Name").fill("Clash test");
  await hh.getByRole("button", { name: "Driving Simulator", exact: true }).click();
  await hh.getByRole("button", { name: "Add happy hour" }).click();
  await expect(hh.getByRole("alert")).toContainText("Overlaps happy hour");
  await shot(page, "admin-05-overlap-refused");
  await page.keyboard.press("Escape");

  // Off again straight away: a live happy hour would change what the till tests are charged.
  await localSupabase().from("happy_hours").update({ active: false }).eq("name", `E2E base ${f.run}`);

  // Venue: business name for receipts.
  await page.getByRole("link", { name: "Venue & hours", exact: true }).click();
  const businessName = `Raceground E2E ${f.run}`;
  await page.getByLabel("Business name").fill(businessName);
  // D105: where booking alerts go is set here too; put back what was there afterwards.
  const { data: alertBefore } = await localSupabase().from("venue_settings").select("booking_alert_email").single();
  const alertBox = page.getByLabel("Booking alerts to");
  await expect(alertBox).toHaveValue(alertBefore!.booking_alert_email ?? "");
  await alertBox.fill(`alerts-${f.run}@raceground.test`);
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  const { data: alertAfter } = await localSupabase().from("venue_settings").select("booking_alert_email").single();
  expect(alertAfter!.booking_alert_email).toBe(`alerts-${f.run}@raceground.test`);
  await localSupabase().from("venue_settings").update({ booking_alert_email: alertBefore!.booking_alert_email }).eq("id", 1);

  // D132: close a stretch to online booking, see it listed, then open it again. Far ahead, so the
  // other tests never meet it.
  const blocks = page.getByRole("list", { name: "Closed times" });
  const farDay = new Date(Date.now() + 400 * 86_400_000).toISOString().slice(0, 10);
  await page.getByRole("radio", { name: "Every week" }).check();
  await expect(page.getByLabel("Day", { exact: true })).toHaveValue("5");
  await page.getByRole("radio", { name: "One day" }).check();
  await page.getByLabel("Date", { exact: true }).fill(farDay);
  await page.getByLabel("Closed until").fill("17:30");
  await page.getByLabel("Note for staff (optional)").fill(`E2E private event ${f.run}`);
  await page.getByRole("button", { name: "Close this time to online booking" }).click();
  const closed = blocks.getByRole("listitem").filter({ hasText: `E2E private event ${f.run}` });
  await expect(closed).toContainText("12:00–17:30");
  await expect(closed).toContainText("Everything");
  const { data: saved } = await localSupabase().from("booking_blocks").select("on_date, start_time, end_time").eq("note", `E2E private event ${f.run}`).single();
  expect(saved).toEqual({ on_date: farDay, start_time: "12:00:00", end_time: "17:30:00" });
  await shot(page, "admin-05a-closed-times");
  await closed.getByRole("button", { name: /^Remove/ }).click();
  await expect(closed).toHaveCount(0);

  // Booking website details and a photo (D58): saved, shown to the public, then removed.
  await page.getByLabel("Address").fill(`E2E ${f.run} Test St, Sydney NSW 2000`);
  await page.getByLabel("Phone").fill("02 9000 0000");
  await page.getByLabel("Contact email").fill("hello@raceground.test");
  await page.getByLabel("Instagram link").fill("https://www.instagram.com/raceground");
  await page.getByLabel("Intro").fill("Pool tables, driving sims and VR in Sydney.");
  await page.getByRole("button", { name: "Save website details" }).click();
  await expect(page.getByText("Website details saved.")).toBeVisible();
  await page.getByLabel("Instagram link").fill("instagram.com/raceground");
  await page.getByRole("button", { name: "Save website details" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "instagram.com/yourname" })).toBeVisible();
  await page.getByLabel("Instagram link").fill("https://www.instagram.com/raceground");

  const photoCaption = `Sim room E2E ${f.run}`;
  await page.locator('input[type="file"]').setInputFiles({ name: "sims.png", mimeType: "image/png", buffer: PNG });
  await page.getByLabel("Caption (optional)").fill(photoCaption);
  await page.getByRole("button", { name: "Upload photo" }).click();
  const photo = page.getByTestId("venue-photo").filter({ has: page.locator(`img[alt="${photoCaption}"]`) });
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(1);
  const config = await (await page.request.get(`${API_URL}/public/config`)).json();
  expect(config.venue).toMatchObject({ address: `E2E ${f.run} Test St, Sydney NSW 2000`, phone: "02 9000 0000", email: "hello@raceground.test" });
  expect(config.photos).toContainEqual(expect.objectContaining({ caption: photoCaption }));
  await shot(page, "admin-05b-website-details");
  page.once("dialog", (d) => void d.accept());
  await photo.getByRole("button", { name: "Remove" }).click();
  await expect(photo).toHaveCount(0);

  // Audit log shows who did it.
  await page.getByRole("link", { name: "Audit log", exact: true }).click();
  await page.getByLabel("Filter").selectOption("venue_settings");
  const audit = page.getByRole("row", { name: /venue_settings\.update/ }).filter({ hasText: businessName }).first();
  await expect(audit).toContainText(f.owner.name);
  await page.getByLabel("Filter").selectOption("venue_photos");
  await expect(page.getByRole("row", { name: /venue_photos\.delete/ }).first()).toContainText(f.owner.name);
  await page.getByLabel("Filter").selectOption("referral_codes");
  await expect(page.getByRole("row", { name: /referral_codes\.insert/ }).first()).toContainText(f.owner.name);
  await shot(page, "admin-06-audit");

  // Staff list includes the cashier; the cashier can't open the back office.
  await page.getByRole("link", { name: "Staff", exact: true }).click();
  await expect(page.getByRole("row", { name: new RegExp(f.cashier.name) })).toContainText("Cashier");
  await page.getByRole("button", { name: "Lock" }).click();
  await page.getByRole("button", { name: new RegExp(f.cashier.name) }).click();
  for (const d of f.cashier.pin) await page.keyboard.press(d);
  await expect(page.getByText("The back office is for superadmins")).toBeVisible();
  await page.getByRole("link", { name: "Back to the floor", exact: true }).click();
  await expect(page.getByRole("link", { name: "Back office", exact: true })).toHaveCount(0);
});
