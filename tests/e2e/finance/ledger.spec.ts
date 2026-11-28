import { expect, test } from "@playwright/test";
import { applyFilter, rows } from "./helpers";

/** G2 / BRD P21 global Customer Ledger (Receipts > Customer Ledger): customer picker, date filter, pagination, export. */
const URL = "/dev-preview/fin-ledger";

test.describe("Customer ledger (global)", () => {
  test("asks for a customer first; search lists matches; unknown name shows an empty state", async ({
    page,
  }) => {
    await page.goto(URL);
    await expect(page.getByText("Choose a customer")).toBeVisible();
    await page.getByLabel("Find a customer").fill("meera");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.getByRole("link", { name: /Meera Singh/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Asha Verma/ })).toHaveCount(0);
    await page.getByLabel("Find a customer").fill("zzzz");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.getByText("No customers found")).toBeVisible();
  });
  test("opens the ledger: totals, 100 rows per page, Next shows the remaining 20", async ({
    page,
  }) => {
    await page.goto(`${URL}?customer=c1`);
    await expect(page.getByRole("heading", { name: /Asha Verma · Ledger/ })).toBeVisible();
    await expect(page.getByText("Total debit")).toBeVisible();
    await expect(rows(page)).toHaveCount(100);
    await expect(page.getByText(/120 ledger rows · page 1 of 2/)).toBeVisible();
    await page.getByRole("link", { name: /Next/ }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page).toHaveURL(/customer=c1/);
    await expect(rows(page)).toHaveCount(20);
  });
  test("date filter narrows rows and totals to the range (and keeps the customer)", async ({
    page,
  }) => {
    await page.goto(`${URL}?customer=c1`);
    await page.getByLabel("Posted from").fill("2026-10-01");
    await page.getByLabel("Posted to").fill("2026-10-31");
    await applyFilter(page);
    await expect(page).toHaveURL(/customer=c1/);
    await expect(page.getByText("Entries in range")).toBeVisible();
    await expect(rows(page)).toHaveCount(60);
    await page.getByLabel("Posted from").fill("2999-01-01");
    await page.getByLabel("Posted to").fill("2999-12-31");
    await applyFilter(page);
    await expect(page.getByText("No ledger entries in this date range")).toBeVisible();
    await page.getByRole("link", { name: "Reset" }).click();
    await expect(rows(page)).toHaveCount(100);
  });
  test("shows a running balance with the placeholder convention noted (CD-19), never an 'outstanding' claim", async ({ page }) => {
    await page.goto(`${URL}?customer=c1`);
    await expect(page.getByText(/Balance convention is a placeholder/)).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Balance" })).toBeVisible();
    await expect(page.getByText(/closing balance/i)).toHaveCount(0);
  });
  test("Excel / PDF buttons are hidden above the ledger table", async ({ page }) => {
    await page.goto(`${URL}?customer=c2&from=2026-10-01&to=2026-10-31`);
    await expect(page.getByTestId("export-xlsx")).toHaveCount(0);
    await expect(page.getByTestId("export-pdf")).toHaveCount(0);
  });
  test("empty ledger", async ({ page }) => {
    await page.goto("/dev-preview/fin-ledger-empty?customer=c1");
    await expect(page.getByText("No ledger entries yet")).toBeVisible();
  });
});
