import { expect, test } from "@playwright/test";
import { applyFilter, exportDownload, rows } from "./helpers";

/** G14 / BRD P33 Reports (fixtures): filters, totals, pagination, empty state, export links and permission-based tabs. NOT actual-account UAT. */
const R = (t: string) => `/dev-preview/fin-report-${t}`;

test.describe("Reports (P33)", () => {
  test("Collection: totals, 25 per page, tabs for every report the viewer may open", async ({
    page,
  }) => {
    await page.goto(R("collection"));
    await expect(page.getByRole("heading", { name: "Reports", level: 1 })).toBeVisible();
    await expect(page.getByTestId("report-count")).toContainText("30");
    await expect(page.getByText("Total collected")).toBeVisible();
    await expect(rows(page)).toHaveCount(25);
    for (const l of ["Collection", "Outstanding", "Accounts", "Payout", "Sales & Inventory"])
      await expect(page.getByRole("link", { name: l, exact: true }).first()).toBeVisible();
    await page.getByRole("link", { name: /Next/ }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(rows(page)).toHaveCount(5);
  });
  test("Collection: customer + project + date filters narrow rows and totals; Reset clears; no match shows the empty state", async ({
    page,
  }) => {
    await page.goto(R("collection"));
    await page.getByLabel("Customer", { exact: true }).fill("asha");
    await page.getByLabel("Project", { exact: true }).selectOption({ label: "Eco Vista" });
    await applyFilter(page);
    const n = await rows(page).count();
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(30);
    for (const t of await rows(page).allInnerTexts()) expect(t).toContain("Asha Verma");
    await page.getByLabel("From", { exact: true }).fill("2999-01-01");
    await applyFilter(page);
    await expect(page.getByText("No rows match these filters")).toBeVisible();
    await page.getByRole("link", { name: "Reset" }).click();
    await expect(rows(page)).toHaveCount(25);
  });
  test("Outstanding: status filter (overdue / no price) and the placeholder note", async ({
    page,
  }) => {
    await page.goto(R("outstanding"));
    await expect(page.getByTestId("report-note")).toContainText("PLACEHOLDER");
    await page.getByLabel("Status", { exact: true }).selectOption("overdue");
    await applyFilter(page);
    await expect(page).toHaveURL(/status=overdue/);
    expect(await rows(page).count()).toBeGreaterThan(0);
    await page.getByLabel("Status", { exact: true }).selectOption("no_price");
    await applyFilter(page);
    for (const t of await rows(page).allInnerTexts()) expect(t).toContain("—");
  });
  test("Accounts: collected, refunds, expenses and net per project; only its own filters are offered", async ({
    page,
  }) => {
    await page.goto(R("accounts"));
    await expect(rows(page)).toHaveCount(2);
    await expect(page.getByText("Refunds paid").first()).toBeVisible();
    await expect(page.getByLabel("Status", { exact: true })).toHaveCount(0);
    await page.getByLabel("Project", { exact: true }).selectOption({ label: "Green Meadows" });
    await applyFilter(page);
    await expect(rows(page)).toHaveCount(1);
  });
  test("Payout: status filter", async ({ page }) => {
    await page.goto(R("payout"));
    await page.getByLabel("Status", { exact: true }).selectOption("paid");
    await applyFilter(page);
    await expect(rows(page)).toHaveCount(6);
    for (const t of await rows(page).allInnerTexts()) expect(t).toContain("Paid");
  });
  test("Sales & Inventory: plot status columns per project", async ({ page }) => {
    await page.goto(R("sales"));
    await expect(rows(page)).toHaveCount(2);
    await expect(page.getByRole("columnheader", { name: "Available" })).toBeAttached();
  });
  test("empty state", async ({ page }) => {
    await page.goto(R("collection-empty"));
    await expect(page.getByText("Nothing to report yet")).toBeVisible();
  });
  test("a viewer who only holds the sales action sees only the Sales & Inventory tab", async ({
    page,
  }) => {
    await page.goto(R("sales-salesadmin"));
    await expect(
      page.getByRole("link", { name: "Sales & Inventory", exact: true }).first(),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Collection", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Payout", exact: true })).toHaveCount(0);
  });
  test("export links carry the current filters and the chosen format, and start a download", async ({
    page,
  }) => {
    await page.goto(`${R("collection")}?q=meera`);
    const x = await exportDownload(page, "xlsx", "reports/collection");
    expect(x.url.searchParams.get("q")).toBe("meera");
    const p = await exportDownload(page, "pdf", "reports/collection");
    expect(p.url.searchParams.get("format")).toBe("pdf");
  });
});
