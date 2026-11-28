import { expect, test } from "@playwright/test";
import { applyFilter, expectNoExportButtons, rows } from "./helpers";

/** G3 / BRD 10.3 receipt list: project filter, linkage fields, Generate Receipt entry, export. */
const URL = "/dev-preview/fin-receipts";

test.describe("Receipts list", () => {
  test("project filter + search + date range", async ({ page }) => {
    await page.goto(URL);
    await expect(rows(page)).toHaveCount(25);
    await page.getByLabel("Project", { exact: true }).selectOption({ label: "Green Meadows" });
    await applyFilter(page);
    await expect(page).toHaveURL(/project=p2/);
    await expect(rows(page)).toHaveCount(15);
    await page.getByLabel("Search", { exact: true }).fill("Neha");
    await applyFilter(page);
    const n = await rows(page).count();
    expect(n).toBeGreaterThan(0);
    for (const t of await rows(page).allInnerTexts()) expect(t).toContain("Neha Rao");
    await page.getByLabel("Paid from").fill("2999-01-01");
    await applyFilter(page);
    await expect(page.getByText("No receipts match these filters")).toBeVisible();
  });
  test("shows the BRD 10.3 linkage fields (desktop width); associate is blank when none recorded", async ({
    page,
  }, info) => {
    test.skip((info.project.use.viewport?.width ?? 0) < 1280, "all columns need the xl breakpoint");
    await page.goto(URL);
    for (const h of [
      "Receipt no.",
      "Date",
      "Customer",
      "Project",
      "Plot",
      "Associate",
      "Type",
      "Mode",
      "Txn ref",
      "Collected by",
      "Amount",
    ])
      await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
    // fixture receipt 1 has an associate, receipt 2 does not (blank, not a dash)
    const cells = rows(page).nth(1).locator("td");
    await expect(cells.nth(5)).toHaveText("");
    await expect(rows(page).nth(0).locator("td").nth(5)).toHaveText("Asha Menon");
    await expect(rows(page).nth(0)).toContainText("Accounts User");
    await expect(rows(page).nth(0)).toContainText("TXN-1000");
  });
  test("small screens keep the essentials (receipt no, customer, amount) without horizontal page scroll", async ({
    page,
  }, info) => {
    test.skip((info.project.use.viewport?.width ?? 0) >= 768, "small screens only");
    await page.goto(URL);
    await expect(page.getByRole("columnheader", { name: "Receipt no." })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Amount" })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflow).toBe(false);
  });
  test("Generate Receipt entry opens the worklist; read-only users do not get it", async ({
    page,
  }) => {
    await page.goto(URL);
    await page.getByRole("link", { name: "Generate Receipt" }).click();
    await expect(page).toHaveURL(/fin-generate-receipt/);
    await expect(page.getByRole("heading", { name: "Generate receipt", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: /Generate receipt|Issue receipt/i }).first()).toBeVisible();
    await page.goto("/dev-preview/fin-generate-receipt-empty");
    await expect(page.getByText("Every payment already has a receipt")).toBeVisible();
    await expect(page.getByRole("link", { name: "Record Payment" })).toBeVisible();
    await page.goto("/dev-preview/fin-receipts-readonly");
    await expect(page.getByRole("link", { name: "Generate Receipt" })).toHaveCount(0);
  });
  test("pagination, empty state and export", async ({ page }) => {
    await page.goto(URL);
    await page.getByRole("link", { name: /Next/ }).click();
    await expect(rows(page)).toHaveCount(5);
    await page.goto("/dev-preview/fin-receipts-empty");
    await expect(page.getByText("No receipts yet")).toBeVisible();
    await page.goto(`${URL}?project=p1&q=asha`);
    await expectNoExportButtons(page);
  });
});
