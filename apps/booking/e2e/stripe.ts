import type { Frame, Page } from "@playwright/test";

/**
 * Pay on Stripe's hosted page with the 4242 test card. Stripe moved the card boxes into a frame in
 * late 2026 and still serves either page, so this finds whichever one is there.
 */
export async function payWithTestCard(page: Page, name: string) {
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 60_000 });
  const expiry = "12" + String(new Date().getFullYear() + 2).slice(2);
  const visible = async (frame: Frame, css: string) => ((await frame.locator(css).first().isVisible().catch(() => false)) ? frame.locator(css).first() : null);
  const find = async (css: string, tries = 1) => {
    for (let i = 0; i < tries; i++) {
      for (const frame of page.frames()) {
        const found = await visible(frame, css);
        if (found) return found;
      }
      if (i < tries - 1) await page.waitForTimeout(500);
    }
    return null;
  };
  const fill = async (css: string, value: string, tries?: number) => {
    const box = await find(css, tries);
    if (!box) throw new Error(`Stripe's page has no box this test knows: ${css}`);
    await box.fill(value);
  };
  await fill('input[name="number"], input[name="cardNumber"]', "4242424242424242", 120);
  await fill('input[name="expiry"], input[name="cardExpiry"]', expiry);
  await fill('input[name="cvc"], input[name="cardCvc"]', "123");
  const nameOnCard = await find('input[name="name"], input[name="billingName"]');
  if (nameOnCard) await nameOnCard.fill(name);

  const submit = await find('[data-testid="hosted-payment-submit-button"]');
  if (submit) return submit.click();
  for (const frame of page.frames()) {
    const pay = frame.getByText(/^(Pay|Subscribe)$/);
    if (await pay.last().isVisible().catch(() => false)) return pay.last().click();
  }
  throw new Error("Stripe's page has no Pay button this test knows");
}
