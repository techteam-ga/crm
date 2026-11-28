import { expect, test } from "@playwright/test";
import { login, shots } from "./uat";

/** Runs in the desktop (1280) project here and again in the mobile (375) project via responsive.spec name match. */
test.describe("Responsive — the new screens at phone width", () => {
  test("associates cards, add form, payment collect", async ({ page }, info) => {
    const shot = shots("09-responsive", info);
    await login(page);
    await page.goto("/associates?view=cards");
    await expect(page.getByTestId("view-cards")).toBeVisible();
    await shot(page, "associate-cards");
    await page.getByTestId("add-associate").click();
    const dlg = page.getByRole("dialog", { name: "Add associate" });
    await expect(dlg.locator("#af-profession")).toBeVisible();
    await dlg.locator("#af-profession").selectOption("Salaried");
    await shot(page, "add-associate-form");
    // The form never scrolls the page sideways.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow).toBe(false);
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.goto("/payments/collect");
    await expect(page.getByTestId("collect-kpis")).toBeVisible();
    await shot(page, "payment-collect");
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
  });
});
