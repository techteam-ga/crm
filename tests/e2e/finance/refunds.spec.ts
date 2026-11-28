import { expect, test } from "@playwright/test";
import { applyFilter, rows } from "./helpers";

/** G1 / BRD P19 Refunds page, against fixtures (30 completed cases: statuses cycle not_started / partially_paid / paid). */
const URL = "/dev-preview/fin-refunds";

test.describe("Refunds (P19)", () => {
  test("lists completed cancellations with approved / refunded / remaining totals", async ({
    page,
  }) => {
    await page.goto(URL);
    await expect(page.getByRole("heading", { name: "Refunds", level: 1 })).toBeVisible();
    await expect(page.getByTestId("refund-count")).toContainText("30");
    await expect(page.getByTestId("refund-approved")).toContainText("₹");
    await expect(rows(page)).toHaveCount(25); // page size
    await expect(page.getByText(/30 refunds · page 1 of 2/)).toBeVisible();
  });
  test("sidebar has Refunds and Customer Ledger entries (Finance group)", async ({ page }) => {
    await page.goto(URL);
    await expect(page.locator('a[href="/dev-preview/fin-refunds"]').first()).toBeAttached();
    await expect(page.locator('a[href="/dev-preview/fin-ledger"]').first()).toBeAttached();
  });
  test("status filter narrows the rows and the totals", async ({ page }) => {
    await page.goto(URL);
    await page.getByLabel("Refund status").selectOption("paid");
    await applyFilter(page);
    await expect(page).toHaveURL(/status=paid/);
    await expect(rows(page)).toHaveCount(10);
    await expect(page.getByTestId("refund-count")).toContainText("10");
    await expect(page.getByTestId("refund-remaining")).toContainText("₹0.00");
    await expect(page.getByRole("link", { name: /Record refund/ })).toHaveCount(0);
  });
  test("customer search, project and date filters work together and Reset clears them", async ({
    page,
  }) => {
    await page.goto(URL);
    await page.getByLabel("Customer", { exact: true }).fill("asha");
    await page.getByLabel("Project", { exact: true }).selectOption({ label: "Eco Vista" });
    await applyFilter(page);
    await expect(page).toHaveURL(/q=asha/);
    const n = await rows(page).count();
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(30);
    for (const t of await rows(page).allInnerTexts()) expect(t).toContain("Asha Verma");
    await page.getByLabel("Released from").fill("2999-01-01");
    await applyFilter(page);
    await expect(page.getByText("No refunds match these filters")).toBeVisible();
    await page.getByRole("link", { name: "Reset" }).click();
    await expect(rows(page)).toHaveCount(25);
  });
  test("pagination shows the remainder on page 2 and goes back", async ({ page }) => {
    await page.goto(URL);
    await page.getByRole("link", { name: /Next/ }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(rows(page)).toHaveCount(5);
    await expect(page.getByText(/page 2 of 2/)).toBeVisible();
    await page.getByRole("link", { name: /Previous/ }).click();
    await expect(rows(page)).toHaveCount(25);
  });
  test("the record-refund action reuses the case page; read-only viewers only get View", async ({
    page,
  }) => {
    await page.goto(URL);
    const first = page.getByRole("link", { name: /Record refund/ }).first();
    await expect(first).toHaveAttribute("href", /\/cancellations\/case\d+/);
    await page.goto("/dev-preview/fin-refunds-readonly");
    await expect(page.getByRole("link", { name: /Record refund/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^View/ }).first()).toBeVisible();
  });
  test("empty state", async ({ page }) => {
    await page.goto("/dev-preview/fin-refunds-empty");
    await expect(page.getByText("No refunds yet")).toBeVisible();
  });
  test("Excel / PDF buttons are hidden above the refunds table", async ({ page }) => {
    await page.goto(`${URL}?status=partially_paid&q=asha`);
    await expect(page.getByTestId("export-xlsx")).toHaveCount(0);
    await expect(page.getByTestId("export-pdf")).toHaveCount(0);
  });
});
