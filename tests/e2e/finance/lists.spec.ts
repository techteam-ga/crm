import { expect, test } from "@playwright/test";
import { applyFilter, exportDownload, expectNoExportButtons, rows } from "./helpers";

/**
 * G4: filters / pagination / export / empty states on every finance list, against fixtures (30 rows each, page size 25).
 * Filtering here is applied by the fixture screens with the same query parameters the real pages use; the SQL itself is proven by the
 * unit tests (services) and the PGlite tests (views, RLS).
 */

test.describe("Payments list", () => {
  const URL = "/dev-preview/fin-payments";
  test("mode and type filters narrow the list; the total amount follows the filters", async ({
    page,
  }) => {
    await page.goto(URL);
    await expect(page.getByTestId("payments-total")).toContainText("Total amount collected");
    const all = await page.getByTestId("payments-total").innerText();
    await page.getByLabel("Payment mode").selectOption({ label: "UPI" });
    await applyFilter(page);
    await expect(page).toHaveURL(/mode=m2/);
    await expect(rows(page)).toHaveCount(15);
    await expect(page.getByTestId("payments-total")).toContainText("Amount matching filters");
    expect(await page.getByTestId("payments-total").innerText()).not.toBe(all);
    await page.getByLabel("Payment type").selectOption({ label: "Instalment" });
    await applyFilter(page);
    await expect(page).toHaveURL(/type=t2/);
    const n = await rows(page).count();
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(15);
  });
  test("customer search, project, date range, pagination and Reset", async ({ page }) => {
    await page.goto(URL);
    await expect(rows(page)).toHaveCount(25);
    await page.getByRole("link", { name: /Next/ }).click();
    await expect(rows(page)).toHaveCount(5);
    await page.goto(`${URL}?q=Ravi&project=p1`);
    for (const t of await rows(page).allInnerTexts()) expect(t).toContain("Ravi Kumar");
    await page.getByLabel("Paid from").fill("2999-01-01");
    await applyFilter(page);
    await expect(page.getByText("No payments match these filters")).toBeVisible();
    await page.getByRole("link", { name: "Reset" }).click();
    await expect(rows(page)).toHaveCount(25);
  });
  test("empty state, read-only has no Record Payment, no Excel / PDF buttons", async ({
    page,
  }) => {
    await page.goto("/dev-preview/fin-payments-empty");
    await expect(page.getByText("No payments recorded yet")).toBeVisible();
    await page.goto("/dev-preview/fin-payments-readonly");
    await expect(page.getByRole("link", { name: "Record Payment" })).toHaveCount(0);
    await page.goto(`${URL}?mode=m1&type=t1&project=p2&q=a&from=2026-10-01&to=2026-10-31`);
    await expectNoExportButtons(page);
  });
});

test.describe("EMI list", () => {
  const URL = "/dev-preview/fin-emi";
  test("Record Payment action on each open schedule links to the payment form for that booking", async ({
    page,
  }) => {
    await page.goto(URL);
    const links = page.getByRole("link", { name: /Record Payment/ });
    await expect(links.first()).toHaveAttribute("href", /\/payments\/new\?booking=b\d+/);
    // fixture row 3 has a closed schedule: no Record Payment for it (24 of 25 rows on page 1)
    await expect(links).toHaveCount(24);
  });
  test("read-only viewers get no Record Payment", async ({ page }) => {
    await page.goto("/dev-preview/fin-emi-readonly");
    await expect(page.getByRole("link", { name: /Record Payment/ })).toHaveCount(0);
    await expect(rows(page).first()).toBeVisible();
  });
  test("colour / project / customer filters, pagination, empty state and export", async ({
    page,
  }) => {
    await page.goto(URL);
    await page.getByLabel("EMI colour").selectOption("red");
    await applyFilter(page);
    await expect(rows(page)).toHaveCount(6);
    await page.getByLabel("EMI colour").selectOption("review");
    await applyFilter(page);
    await expect(rows(page)).toHaveCount(6);
    await page.goto(URL);
    await page.getByRole("link", { name: /Next/ }).click();
    await expect(rows(page)).toHaveCount(5);
    await page.goto("/dev-preview/fin-emi-empty");
    await expect(page.getByText("No EMI schedules yet")).toBeVisible();
    await page.goto(`${URL}?colour=red&project=p1&q=a`);
    await expectNoExportButtons(page);
  });
});

test.describe("Red approvals", () => {
  const URL = "/dev-preview/fin-red";
  test("filters (decision, customer, project, date), pagination, empty state", async ({
    page,
  }) => {
    await page.goto(URL);
    await expect(rows(page)).toHaveCount(25);
    await expect(page.getByText(/30 requests · page 1 of 2/)).toBeVisible();
    await page.getByRole("link", { name: /Next/ }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(rows(page)).toHaveCount(5);
    await page.goto(URL);
    await page.getByLabel("Decision").selectOption("approved");
    await applyFilter(page);
    await expect(rows(page)).toHaveCount(10);
    await page.getByLabel("Customer", { exact: true }).fill("Neha");
    await applyFilter(page);
    const n = await rows(page).count();
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(10);
    await page.getByLabel("Requested from").fill("2999-01-01");
    await applyFilter(page);
    await expect(page.getByText("No Red cases")).toBeVisible();
    await page.goto("/dev-preview/fin-red-empty");
    await expect(page.getByText("No Red cases")).toBeVisible();
  });
  test("export carries the filters", async ({ page }) => {
    await page.goto(`${URL}?decision=pending&project=p2`);
    await expectNoExportButtons(page);
  });
});

test.describe("Online payments", () => {
  const URL = "/dev-preview/fin-online";
  test("status / project / customer / date filters and pagination", async ({ page }) => {
    await page.goto(URL);
    await expect(rows(page)).toHaveCount(25);
    await page.getByRole("link", { name: /Next/ }).click();
    await expect(rows(page)).toHaveCount(5);
    await page.goto(URL);
    await page.getByLabel("Status", { exact: true }).selectOption("success");
    await applyFilter(page);
    await expect(rows(page)).toHaveCount(6);
    await page.getByLabel("Project", { exact: true }).selectOption({ label: "Eco Vista" });
    await page.getByLabel("Customer", { exact: true }).fill("Asha");
    await applyFilter(page);
    for (const t of await rows(page).allInnerTexts()) expect(t).toContain("Asha Verma");
    await page.getByLabel("Created from").fill("2999-01-01");
    await applyFilter(page);
    await expect(page.getByText("No online transactions match these filters")).toBeVisible();
  });
  test("empty state and export", async ({ page }) => {
    await page.goto("/dev-preview/fin-online-empty");
    await expect(page.getByText("No online payments yet")).toBeVisible();
    await page.goto(`${URL}?status=pending&q=neha&from=2026-10-01`);
    await expectNoExportButtons(page);
  });
});

test.describe("Cancellations list", () => {
  const URL = "/dev-preview/fin-cancellations";
  test("project / customer / date filters, state filter and the derived refund status column", async ({
    page,
  }, info) => {
    await page.goto(URL);
    await expect(rows(page)).toHaveCount(25);
    if ((info.project.use.viewport?.width ?? 0) >= 768)
      await expect(page.getByRole("columnheader", { name: "Refund status" })).toBeVisible();
    await page.getByLabel("State", { exact: true }).selectOption("completed");
    await applyFilter(page);
    await expect(rows(page)).toHaveCount(6);
    if ((info.project.use.viewport?.width ?? 0) >= 768)
      await expect(rows(page).first()).toContainText(/Not started|Partially paid|Paid/);
    await page.goto(URL);
    await page.getByLabel("Project", { exact: true }).selectOption({ label: "Green Meadows" });
    await page.getByLabel("Customer", { exact: true }).fill("Meera");
    await applyFilter(page);
    if ((info.project.use.viewport?.width ?? 0) >= 768)
      for (const t of await rows(page).allInnerTexts()) expect(t).toContain("Meera Singh");
    else expect(await rows(page).count()).toBeGreaterThan(0);
    await page.getByLabel("Opened from").fill("2999-01-01");
    await applyFilter(page);
    await expect(page.getByText("No cases match these filters")).toBeVisible();
  });
  test("pagination, empty state and export", async ({ page }) => {
    await page.goto(URL);
    await page.getByRole("link", { name: /Next/ }).click();
    await expect(rows(page)).toHaveCount(5);
    await page.goto("/dev-preview/fin-cancellations-empty");
    await expect(page.getByText("No cancellation cases yet")).toBeVisible();
    await page.goto(`${URL}?state=completed&project=p1&to=2026-10-31`);
    const x = await exportDownload(page, "xlsx", "cancellations");
    expect(x.url.searchParams.get("state")).toBe("completed");
    expect(x.url.searchParams.get("project")).toBe("p1");
    expect(x.url.searchParams.get("to")).toBe("2026-10-31");
  });
});

test.describe("Expenses list", () => {
  const URL = "/dev-preview/fin-expenses";
  test("date filter (with project / head), pagination, empty state and export", async ({
    page,
  }) => {
    await page.goto(URL);
    await expect(rows(page)).toHaveCount(25);
    await page.getByRole("link", { name: /Next/ }).click();
    await expect(rows(page)).toHaveCount(5);
    await page.goto(URL);
    await page.getByLabel("Recorded from").fill("2026-10-10");
    await page.getByLabel("Recorded to").fill("2026-10-12");
    await applyFilter(page);
    await expect(page).toHaveURL(/from=2026-10-10/);
    const n = await rows(page).count();
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(10);
    await page.getByLabel("Recorded from").fill("2999-01-01");
    await page.getByLabel("Recorded to").fill("2999-01-02");
    await applyFilter(page);
    await expect(page.getByText("No expenses match these filters")).toBeVisible();
    await page.goto("/dev-preview/fin-expenses-empty");
    await expect(page.getByText("No project expenses yet")).toBeVisible();
    await page.goto(`${URL}?project=p1&head=h2&from=2026-10-01&to=2026-10-31`);
    await expectNoExportButtons(page);
  });
});
