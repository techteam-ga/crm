import { expect, test } from "@playwright/test";
import { shots } from "./ui";

/** The new screens at 1280 px (desktop project) and 375 px (mobile project): usable, no sideways page scroll. */
test("Responsive — associates cards, Add Associate, Payment Collect", async ({ page }, info) => {
  const shot = shots("90-responsive", info);
  const noSideScroll = () =>
    page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  await page.goto("/dev-preview/associates?view=cards");
  await expect(page.getByTestId("associate-cards")).toBeVisible();
  expect(await noSideScroll()).toBe(true);
  await shot(page, "associate-cards");
  await page.getByTestId("add-associate").click();
  const dlg = page.getByRole("dialog", { name: "Add associate" });
  await expect(dlg.locator("#af-profession")).toBeVisible();
  await dlg.locator("#af-profession").selectOption("Salaried");
  await shot(page, "add-associate-form");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.goto("/dev-preview/payment-collect");
  await expect(page.getByTestId("collect-kpis")).toBeVisible();
  expect(await noSideScroll()).toBe(true);
  await shot(page, "payment-collect");
});
