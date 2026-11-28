import { expect, test, type Page } from "@playwright/test";

/**
 * G13 / BRD §6, 8.2: Property Advisor own-scope finance, READ-ONLY (fixture screens). Which bookings an advisor sees (bookings he sold; downline with
 * scope self_downline) is decided in the database and proven by tests/db/finance-own-scope.test.ts. NOT actual-account UAT.
 */
const noHorizontalScroll = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1),
  ).toBe(false);

test.describe("Advisor My Payments / Receipts / EMI", () => {
  test("My Payments: read-only table, paginated, customer not visible is shown honestly", async ({ page }, info) => {
    await page.goto("/dev-preview/advisor-payments");
    await expect(page.getByRole("heading", { name: "My Payments" })).toBeVisible();
    await expect(page.locator("tbody tr")).toHaveCount(25);
    await expect(page.getByText("Not visible").first()).toBeVisible();
    // read-only: no record / edit / reverse / export actions
    await expect(page.getByRole("button", { name: /record|add|reverse|edit|export/i })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /record payment|new payment|export/i })).toHaveCount(0);
    if ((info.project.use.viewport?.width ?? 0) >= 768)
      await expect(page.getByRole("columnheader", { name: "Plot" })).toBeVisible();
    await page.getByRole("link", { name: /Next/ }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page.locator("tbody tr")).toHaveCount(5);
    await noHorizontalScroll(page);
  });
  test("My Payments empty state", async ({ page }) => {
    await page.goto("/dev-preview/advisor-payments-empty");
    await expect(page.getByText("No payments yet")).toBeVisible();
  });
  test("My Receipts: lists receipts of sold bookings and uses the standard signed-link route", async ({ page }) => {
    await page.route("**/api/v1/receipts/*/pdf", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: { url: "/dev-preview/advisor-receipts", expiresInSeconds: 60, filename: "R.pdf" } }),
      }),
    );
    await page.goto("/dev-preview/advisor-receipts");
    await expect(page.getByTestId("my-receipt")).toHaveCount(25);
    const req = page.waitForRequest("**/api/v1/receipts/rc1/pdf");
    await page.getByRole("button", { name: "Download PDF" }).first().click();
    expect((await req).method()).toBe("GET");
    await noHorizontalScroll(page);
  });
  test("My EMI: colours (including 'Needs a rule') for each plan, no payment actions", async ({ page }) => {
    await page.goto("/dev-preview/advisor-emi");
    const rows = page.locator("tbody tr");
    await expect(rows).toHaveCount(5);
    for (const c of ["Green", "Orange", "Yellow", "Red", "Needs a rule"])
      await expect(page.locator("tbody").getByText(c, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /record|add|approve/i })).toHaveCount(0);
    await noHorizontalScroll(page);
  });
  test("My EMI empty state", async ({ page }) => {
    await page.goto("/dev-preview/advisor-emi-empty");
    await expect(page.getByText("No EMI plans")).toBeVisible();
  });
  test("sidebar shows only the advisor's own finance entries (no staff Payments / Receipts / EMI Tracking)", async ({ page }, info) => {
    await page.goto("/dev-preview/advisor-payments");
    if ((info.project.use.viewport?.width ?? 0) < 1024)
      await page.getByRole("button", { name: /menu/i }).first().click();
    const nav = page.getByRole("navigation").first();
    for (const l of ["My Payments", "My Receipts", "My EMI"])
      await expect(nav.getByText(l, { exact: true }).first()).toBeVisible();
    await expect(nav.getByText("EMI Tracking")).toHaveCount(0);
    await expect(nav.getByText("Refunds")).toHaveCount(0);
  });
});
