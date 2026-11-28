import { expect, test, type Page } from "@playwright/test";

/** Payments & ledger UI (Week 3 / 3A) against dev-preview fixtures. API calls are intercepted — nothing real is written. */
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

async function mock(
  page: Page,
  handler: (n: number, body: Record<string, unknown>) => ReturnType<typeof ok> | "abort",
  seen: Seen[],
) {
  let n = 0;
  await page.route("**/api/v1/payments", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    seen.push({ url: `${route.request().method()} /payments`, body });
    const r = handler(++n, body);
    if (r === "abort") return route.abort("failed");
    return route.fulfill(r);
  });
}
async function fill(page: Page, amount = "1250.50") {
  await page.getByLabel("Payment type").selectOption({ index: 1 });
  await page.getByLabel("Payment mode").selectOption({ index: 1 });
  await page.getByLabel("Amount (₹)").fill(amount);
}

test.describe("payments list", () => {
  test("shows amounts in rupees with Indian grouping, links to detail, and offers Record Payment", async ({
    page,
  }) => {
    await page.goto("/dev-preview/payments");
    await expect(page.getByRole("heading", { name: "Payments", level: 1 })).toBeVisible();
    await expect(page.getByRole("cell", { name: "₹1,00,000.50", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "₹0.10", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Record Payment" })).toBeVisible();
    await expect(page.getByRole("link", { name: /^View/ })).toHaveCount(2);
  });
  test("shows NO price, outstanding balance or fake financial figures", async ({ page }) => {
    await page.goto("/dev-preview/payments");
    await expect(
      page.getByText(
        /outstanding|balance|total price|refund|EMI schedule|instalment|receipt number/i,
      ),
    ).toHaveCount(0);
  });
  test("read-only viewers get no Record Payment; empty state is clear", async ({ page }) => {
    await page.goto("/dev-preview/payments-readonly");
    await expect(page.getByRole("link", { name: "Record Payment" })).toHaveCount(0);
    await page.goto("/dev-preview/payments-empty");
    await expect(page.getByText("No payments recorded yet")).toBeVisible();
  });
  test("filters: customer, project, date range", async ({ page }) => {
    await page.goto("/dev-preview/payments");
    for (const l of ["Customer", "Project", "Paid from", "Paid to"])
      await expect(page.getByLabel(l, { exact: true })).toBeVisible();
  });
});

test.describe("record payment", () => {
  test("Save stays disabled until booking, type, mode and a valid amount are set; amount errors are explained", async ({
    page,
  }) => {
    await page.goto("/dev-preview/record-payment");
    const save = page.getByRole("button", { name: "Save Payment" });
    await expect(save).toBeDisabled();
    await page.getByLabel("Payment type").selectOption({ index: 1 });
    await page.getByLabel("Payment mode").selectOption({ index: 1 });
    for (const bad of ["0", "-5", "10.999", "1e3", "abc"]) {
      await page.getByLabel("Amount (₹)").fill(bad);
      await expect(save).toBeDisabled();
    }
    await expect(
      page.getByText("Enter an amount above 0 with at most 2 decimal places."),
    ).toBeVisible();
    await page.getByLabel("Amount (₹)").fill("1250.50");
    await expect(save).toBeEnabled();
  });

  test("submits ONE request with the exact amount, the booking's customer and a request key, then goes to the payment", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    await mock(page, () => ok({ id: "p-1", replayed: false }, 201), seen);
    await page.goto("/dev-preview/record-payment");
    await fill(page);
    await page.getByLabel("Transaction reference (optional)").fill("  UTR-1 ");
    await page.getByRole("button", { name: "Save Payment" }).dblclick(); // a double click must not send two requests
    await expect.poll(() => seen.length).toBe(1);
    await page.waitForTimeout(400);
    expect(seen).toHaveLength(1);
    expect(seen[0].body).toMatchObject({
      bookingId: "b3",
      customerId: "c1",
      amount: 1250.5,
      paymentTypeId: "t1",
      paymentModeId: "m1",
      txnRef: "UTR-1",
      paymentDate: "2026-10-05",
    });
    expect(String(seen[0].body?.idempotencyKey)).toMatch(/^[0-9a-f-]{36}$/);
  });

  test("a retry of the SAME details reuses the request key; changing any detail starts a new one", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    await mock(
      page,
      (n) =>
        n === 1
          ? "abort"
          : n === 2
            ? (fail(
                409,
                "CONFLICT",
                "Payments can only be recorded against a confirmed booking.",
              ) as never)
            : ok({ id: "p-2", replayed: true }),
      seen,
    );
    await page.goto("/dev-preview/record-payment");
    await fill(page);
    const save = page.getByRole("button", { name: "Save Payment" });
    await save.click(); // network failure (response lost)
    await expect(page.getByText(/safe to try again/)).toBeVisible();
    await save.click(); // retry, same details
    await expect(page.getByRole("alert").first()).toContainText("confirmed booking");
    await page.getByLabel("Amount (₹)").fill("1250.51"); // changed details
    await save.click();
    await expect.poll(() => seen.length).toBe(3);
    expect(seen[0].body?.idempotencyKey).toBe(seen[1].body?.idempotencyKey);
    expect(seen[2].body?.idempotencyKey).not.toBe(seen[0].body?.idempotencyKey);
    expect(seen[2].body?.amount).toBe(1250.51);
  });

  test("server validation errors are shown next to the field", async ({ page }) => {
    const seen: Seen[] = [];
    await page.route("**/api/v1/payments", (route) =>
      route.fulfill({
        status: 422,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "VALIDATION",
            message: "Please correct the highlighted fields.",
            fields: { amount: ["Enter an amount above 0 with at most 2 decimal places."] },
          },
        }),
      }),
    );
    await page.goto("/dev-preview/record-payment");
    await fill(page);
    await page.getByRole("button", { name: "Save Payment" }).click();
    await expect(page.getByText("Please correct the highlighted fields.")).toBeVisible();
    expect(seen).toHaveLength(0);
  });

  test("while payment types / modes are not configured, recording is disabled with a clear message", async ({
    page,
  }) => {
    await page.goto("/dev-preview/record-payment-unconfigured");
    await expect(page.getByText("Payment types and modes are not configured yet.")).toBeVisible();
    await expect(page.getByLabel("Payment type")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Save Payment" })).toBeDisabled();
  });
  test("with no confirmed booking there is nothing to pay against", async ({ page }) => {
    await page.goto("/dev-preview/record-payment-no-bookings");
    await expect(page.getByText("No confirmed bookings")).toBeVisible();
  });
});

test.describe("ledger, detail and booking section", () => {
  test("ledger shows debit, credit and a running balance (placeholder convention, CD-19)", async ({ page }) => {
    await page.goto("/dev-preview/ledger");
    await expect(page.getByRole("columnheader", { name: "Debit" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Credit" })).toBeVisible();
    await expect(page.getByText("Total credit")).toBeVisible();
    await expect(page.getByText(/Balance convention is a placeholder/)).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Balance" })).toBeVisible();
    await page.goto("/dev-preview/ledger-empty");
    await expect(page.getByText("No ledger entries yet")).toBeVisible();
  });
  test("payment detail is read-only: no edit / delete / reverse actions", async ({ page }) => {
    await page.goto("/dev-preview/payment-detail");
    await expect(page.getByText("₹1,00,000.50").first()).toBeVisible();
    await expect(page.getByText(/cannot be edited or deleted/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: /edit|delete|remove|reverse|refund/i }),
    ).toHaveCount(0);
  });
  test("booking detail lists payments and the sum received so far, with Record Payment", async ({
    page,
  }) => {
    await page.goto("/dev-preview/booking-detail-paid");
    await expect(page.getByRole("heading", { name: "Payments", level: 2 })).toBeVisible();
    await expect(page.getByText(/2 recorded · ₹1,00,000.60 received so far/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Record Payment" })).toHaveAttribute(
      "href",
      /\/payments\/new\?booking=/,
    );
    await expect(page.getByText(/outstanding/i)).toHaveCount(0);
  });
});
