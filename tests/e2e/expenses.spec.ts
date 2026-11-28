import { expect, test, type Page } from "@playwright/test";

/**
 * Project Expenses UI (Week 3 / 3F-A1: Add + List + View only) against dev-preview fixtures. API calls are intercepted: nothing real is written.
 * No Edit / Delete / Void / approval, no outstanding / penalty wording, and nothing that touches customer money.
 */
type Seen = { url: string; body: Record<string, unknown> | undefined };
const ok = (data: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify({ data }),
});
const fail = (status: number, code: string, message: string) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify({ error: { code, message } }),
});
const main = (page: Page) => page.locator("main");
const FORBIDDEN = /outstanding|balance|penalt|billed|approv|void\b/i;

async function mock(
  page: Page,
  handler: (n: number) => ReturnType<typeof ok> | "abort",
  seen: Seen[],
) {
  let n = 0;
  await page.route("**/api/v1/expenses", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    seen.push({ url: `${route.request().method()} /expenses`, body });
    const r = handler(++n);
    if (r === "abort") return route.abort("failed");
    return route.fulfill(r);
  });
}
async function fill(page: Page, amount = "1250.50") {
  await main(page).getByLabel("Project").selectOption({ index: 1 });
  await main(page).getByLabel("Expense head").selectOption({ index: 1 });
  await main(page).getByLabel("Amount (₹)").fill(amount);
}

test.describe("Project Expenses list (P32)", () => {
  test("shows project, expense head and amount with Indian grouping, an inactive-head marker, Add Expense and View links", async ({
    page,
  }) => {
    await page.goto("/dev-preview/expenses");
    await expect(page.getByRole("heading", { name: "Project Expenses", level: 1 })).toBeVisible();
    await expect(page.getByRole("cell", { name: "₹1,25,000.50", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "₹0.10", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "₹9,99,99,99,999.99", exact: true })).toBeVisible();
    await expect(page.getByText("(inactive head)")).toBeVisible();
    await expect(page.getByRole("link", { name: "Add Expense" })).toBeVisible();
    await expect(page.getByRole("link", { name: /^View/ })).toHaveCount(3);
    await expect(page.getByRole("columnheader", { name: "Project", exact: true })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Expense head" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Amount" })).toBeVisible();
  });
  test("offers NO edit / delete / void / approval control and no outstanding / penalty wording", async ({
    page,
  }) => {
    await page.goto("/dev-preview/expenses");
    for (const n of [/^edit/i, /^delete/i, /^void/i, /approve/i, /reverse/i]) {
      await expect(page.getByRole("button", { name: n })).toHaveCount(0);
      await expect(page.getByRole("link", { name: n })).toHaveCount(0);
    }
    expect(await page.locator("main").innerText()).not.toMatch(FORBIDDEN);
  });
  test("filters are only project and expense head; a project filter shows that project's derived total", async ({
    page,
  }) => {
    await page.goto("/dev-preview/expenses-project");
    await expect(main(page).getByLabel("Project")).toBeVisible();
    await expect(main(page).getByLabel("Expense head")).toBeVisible();
    await expect(page.getByTestId("project-total")).toHaveText("₹1,25,000.60");
    await page.goto("/dev-preview/expenses");
    await expect(page.getByTestId("project-total")).toHaveCount(0);
    await expect(main(page).getByRole("combobox")).toHaveCount(2);
  });
  test("a viewer without add permission sees no Add Expense; empty state is clear", async ({
    page,
  }) => {
    await page.goto("/dev-preview/expenses-readonly");
    await expect(page.getByRole("link", { name: "Add Expense" })).toHaveCount(0);
    await page.goto("/dev-preview/expenses-empty");
    await expect(page.getByText("No project expenses yet")).toBeVisible();
  });
  test("has no horizontal overflow at this viewport", async ({ page }) => {
    await page.goto("/dev-preview/expenses");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);
  });
});

test.describe("Add Expense", () => {
  test("sends exactly project, head, amount and a request key (no date, description, status), then a created response is handled", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    await mock(page, () => ok({ id: "x9", replayed: false }, 201), seen);
    await page.goto("/dev-preview/expense-new");
    await fill(page);
    await page.getByRole("button", { name: "Save Expense" }).click();
    await expect.poll(() => seen.length).toBe(1);
    const b = seen[0].body!;
    expect(Object.keys(b).sort()).toEqual([
      "amount",
      "expenseHeadId",
      "idempotencyKey",
      "projectId",
    ]);
    expect(b.amount).toBe(1250.5);
    expect(typeof b.amount).toBe("number");
  });
  test("duplicate-submit protection: the same details reuse ONE request key; a changed amount starts a new one", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    await mock(
      page,
      (n) =>
        n === 1
          ? fail(503, "X", "Temporary problem.")
          : n === 2
            ? "abort"
            : fail(409, "CONFLICT", "x"),
      seen,
    );
    await page.goto("/dev-preview/expense-new");
    await fill(page, "100");
    await page.getByRole("button", { name: "Save Expense" }).click();
    await expect(page.getByText("Temporary problem.")).toBeVisible();
    await page.getByRole("button", { name: "Save Expense" }).click();
    await expect(page.getByText(/safe to try again/)).toBeVisible();
    await main(page).getByLabel("Amount (₹)").fill("101");
    await page.getByRole("button", { name: "Save Expense" }).click();
    await expect.poll(() => seen.length).toBe(3);
    expect(seen[0].body!.idempotencyKey).toBe(seen[1].body!.idempotencyKey);
    expect(seen[2].body!.idempotencyKey).not.toBe(seen[0].body!.idempotencyKey);
    expect(seen[2].body!.amount).toBe(101);
  });
  test("a server conflict / validation message is shown and nothing is claimed as saved", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    await mock(
      page,
      () => fail(409, "CONFLICT", "this request key was already used for a different expense"),
      seen,
    );
    await page.goto("/dev-preview/expense-new");
    await fill(page);
    await page.getByRole("button", { name: "Save Expense" }).click();
    await expect(page.getByText(/already used for a different expense/)).toBeVisible();
    await expect(page).toHaveURL(/dev-preview\/expense-new/);
  });
  test("invalid amounts keep the button disabled and nothing is sent", async ({ page }) => {
    const seen: Seen[] = [];
    await mock(page, () => ok({ id: "x", replayed: false }, 201), seen);
    await page.goto("/dev-preview/expense-new");
    await main(page).getByLabel("Project").selectOption({ index: 1 });
    await main(page).getByLabel("Expense head").selectOption({ index: 1 });
    for (const bad of ["0", "-5", "10.123", "abc", "1e3", ""]) {
      await main(page).getByLabel("Amount (₹)").fill(bad);
      await expect(page.getByRole("button", { name: "Save Expense" })).toBeDisabled();
    }
    expect(seen).toHaveLength(0);
  });
  test("no expense heads configured: a clear warning and a disabled form; no projects: an empty state", async ({
    page,
  }) => {
    await page.goto("/dev-preview/expense-new-no-heads");
    await expect(page.getByText("No expense heads are configured yet.")).toBeVisible();
    await expect(main(page).getByLabel("Expense head")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Save Expense" })).toBeDisabled();
    await page.goto("/dev-preview/expense-new-no-projects");
    await expect(page.getByText("No projects")).toBeVisible();
  });
  test("the form has only Project, Expense head and Amount (no date, description, reference, payment mode, attachment, approval)", async ({
    page,
  }) => {
    await page.goto("/dev-preview/expense-new");
    await expect(main(page).getByRole("combobox")).toHaveCount(2);
    await expect(main(page).getByRole("textbox")).toHaveCount(1);
    await expect(
      main(page).locator('input[type="date"], input[type="file"], textarea'),
    ).toHaveCount(0);
  });
  test("fits the viewport (no horizontal overflow)", async ({ page }) => {
    await page.goto("/dev-preview/expense-new");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);
  });
});

test.describe("Expense detail", () => {
  test("shows project, head, amount, recorder; read-only (no edit / delete / void)", async ({
    page,
  }) => {
    await page.goto("/dev-preview/expense-detail");
    await expect(page.getByRole("heading", { name: "Expense", level: 1 })).toBeVisible();
    await expect(page.getByText("₹1,25,000.50").first()).toBeVisible();
    await expect(page.getByText("Eco Vista")).toBeVisible();
    await expect(page.getByText("ZZ-TEST Head One")).toBeVisible();
    await expect(page.getByText("Accounts User")).toBeVisible();
    for (const n of [/edit/i, /delete/i, /void/i])
      await expect(page.getByRole("button", { name: n })).toHaveCount(0);
    expect(await page.locator("main").innerText()).not.toMatch(FORBIDDEN);
  });
  test("an expense whose head was later deactivated stays valid and says so", async ({ page }) => {
    await page.goto("/dev-preview/expense-detail-inactive-head");
    await expect(page.getByText("(this head is now inactive)")).toBeVisible();
    await expect(page.getByText("ZZ-TEST Head Two")).toBeVisible();
  });
});
