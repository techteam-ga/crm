import { expect, test, type Page } from "@playwright/test";

/**
 * Online payments UI (Week 3 / 3E-D) against dev-preview fixtures with the FAKE gateway. API calls are intercepted: nothing real is written,
 * no gateway is contacted. The page must never show a key, secret, signature or raw payload, and must never claim "paid" before the server does.
 */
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
const SECRETISH = /rzp_|fake-key-secret|fake-webhook|x-razorpay|hmac|whsec/i;

const checkout = (o: Partial<Record<string, unknown>> = {}) => ({
  transactionId: "g1",
  orderId: "order_fake_1_abc",
  amountPaise: 125050,
  currency: "INR",
  keyId: "fake_key_id_local",
  fake: true,
  replayed: false,
  status: "created",
  ...o,
});
const tx = (o: Partial<Record<string, unknown>> = {}) => ({
  id: "g1",
  bookingId: "b3",
  customerId: "c1",
  customerName: "Meera Singh",
  projectName: "Eco Vista",
  plotNo: "A-3",
  instalmentSeq: null,
  amount: 1250.5,
  currency: "INR",
  mode: "test",
  status: "success",
  reviewReason: null,
  failureCode: null,
  gatewayOrderId: "order_fake_1_abc",
  gatewayPaymentId: "pay_fake_2",
  verifiedVia: "webhook",
  createdAt: "2026-10-05T09:30:00Z",
  updatedAt: "2026-10-05T09:31:00Z",
  paymentId: "p1",
  receiptId: "rc1",
  receiptNo: "DEV-RCPT-000001",
  ...o,
});

type Seen = { url: string; body: Record<string, unknown> | undefined };
async function mockApi(
  page: Page,
  seen: Seen[],
  o: {
    order?: () => ReturnType<typeof ok>;
    final?: Record<string, unknown>;
    callback?: () => ReturnType<typeof ok>;
    delayMs?: number;
  } = {},
) {
  await page.route("**/api/v1/emi/schedules/**", (r) => r.fulfill(ok({ instalments: [] })));
  await page.route("**/api/v1/pg/orders", async (r) => {
    seen.push({ url: "POST /pg/orders", body: JSON.parse(r.request().postData() ?? "{}") });
    await r.fulfill(o.order?.() ?? ok(checkout(), 201));
  });
  await page.route("**/api/v1/pg/dev/fake", async (r) => {
    seen.push({ url: "POST /pg/dev/fake", body: JSON.parse(r.request().postData() ?? "{}") });
    if (o.delayMs) await new Promise((res) => setTimeout(res, o.delayMs));
    await r.fulfill(
      ok({
        orderId: "order_fake_1_abc",
        paymentId: "pay_fake_2",
        signature: "ab".repeat(32),
        webhook: "posted",
      }),
    );
  });
  await page.route("**/api/v1/pg/callback", async (r) => {
    seen.push({ url: "POST /pg/callback", body: JSON.parse(r.request().postData() ?? "{}") });
    await r.fulfill(
      o.callback?.() ?? ok({ outcome: "posted", status: "success", confirmed: true }),
    );
  });
  await page.route("**/api/v1/pg/transactions/g1", (r) => r.fulfill(ok(tx(o.final ?? {}))));
}
async function fillForm(page: Page, amount = "1250.50") {
  await page.getByLabel("Payment type").selectOption({ index: 1 });
  await page.getByLabel("Payment mode").selectOption({ index: 1 });
  await page.getByLabel("Amount (₹)").fill(amount);
}

test.describe("Online Payments list (P18)", () => {
  test("shows gateway status, every transaction status with its amount in rupees, and Pay Online", async ({
    page,
  }) => {
    await page.goto("/dev-preview/online-payments");
    await expect(page.getByRole("heading", { name: "Online Payments", level: 1 })).toBeVisible();
    await expect(page.getByTestId("gw-enabled")).toHaveText("Enabled");
    await expect(page.getByTestId("gw-mode")).toHaveText("Test");
    await expect(page.getByTestId("gw-configured")).toContainText("Configured");
    for (const s of ["Success", "Pending", "Failed", "Needs review", "Created"])
      await expect(page.locator("tbody").getByText(s, { exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "₹1,25,050.50", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "₹300.25", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Pay Online" })).toBeVisible();
    await expect(page.getByRole("link", { name: /^View/ })).toHaveCount(5);
  });
  test("never shows a key, secret, signature or payload, and no fee, price or balance", async ({
    page,
  }) => {
    await page.goto("/dev-preview/online-payments");
    const text = await page.locator("main").innerText();
    expect(text).not.toMatch(SECRETISH);
    expect(text).not.toMatch(/outstanding|balance|total price|fee/i);
    await expect(page.getByText("Keys and secrets are never shown here")).toBeVisible();
  });
  test("a viewer without the start permission sees no Pay Online; an unconfigured server explains and offers no start", async ({
    page,
  }) => {
    await page.goto("/dev-preview/online-payments-readonly");
    await expect(page.getByRole("link", { name: "Pay Online" })).toHaveCount(0);
    await page.goto("/dev-preview/online-payments-unconfigured");
    await expect(page.getByTestId("gw-configured")).toHaveText("Not configured");
    await expect(page.getByTestId("gw-enabled")).toHaveText("Disabled");
    await expect(page.getByText("Online payments are not configured on the server.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Pay Online" })).toHaveCount(0);
  });
  test("empty state", async ({ page }) => {
    await page.goto("/dev-preview/online-payments-empty");
    await expect(page.getByText("No online payments yet")).toBeVisible();
  });
  test("has no horizontal overflow at this viewport", async ({ page }) => {
    await page.goto("/dev-preview/online-payments");
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(over).toBe(false);
  });
});

test.describe("transaction detail / reconciliation", () => {
  test("success: links to the recorded payment and receipt; shows identifiers only", async ({
    page,
  }) => {
    await page.goto("/dev-preview/online-payment-detail");
    await expect(page.getByRole("heading", { name: "Online payment", level: 1 })).toBeVisible();
    await expect(page.getByText("order_fake_1_abc")).toBeVisible();
    await expect(page.getByRole("link", { name: "DEV-RCPT-000001" })).toBeVisible();
    await expect(page.getByRole("link", { name: "View payment" })).toBeVisible();
    await expect(page.getByText("Gateway webhook")).toBeVisible();
    expect(await page.locator("main").innerText()).not.toMatch(SECRETISH);
    await expect(page.getByRole("button", { name: "Re-check Status" })).toHaveCount(0); // finalised: nothing to re-check
  });
  test("pending: says it is NOT yet a payment and offers Re-check only to a holder of the reconcile action", async ({
    page,
  }) => {
    await page.goto("/dev-preview/online-payment-detail-pending");
    await expect(page.getByText(/not yet a payment/)).toBeVisible();
    await expect(page.getByText("None", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Re-check Status" })).toBeVisible();
    await page.goto("/dev-preview/online-payment-detail-readonly");
    await expect(page.getByRole("button", { name: "Re-check Status" })).toHaveCount(0);
  });
  test("re-check calls the server only and reports the outcome", async ({ page }) => {
    await page.route("**/api/v1/pg/transactions/g2/recheck", (r) =>
      r.fulfill(ok({ status: "pending", changed: false })),
    );
    await page.goto("/dev-preview/online-payment-detail-pending");
    await page.getByRole("button", { name: "Re-check Status" }).click();
    await expect(page.getByText(/No change: the gateway reports nothing new/)).toBeVisible();
  });
  test("failed: no payment recorded", async ({ page }) => {
    await page.goto("/dev-preview/online-payment-detail-failed");
    await expect(page.getByText(/No payment was recorded/)).toBeVisible();
  });
  test("needs review: explains why, states nothing was recorded, and offers NO resolution", async ({
    page,
  }) => {
    await page.goto("/dev-preview/online-payment-detail-review");
    await expect(page.getByText(/no longer has this much still due/)).toBeVisible();
    await expect(
      page.getByText(/No payment, ledger entry, receipt or allocation was created/),
    ).toBeVisible();
    await expect(page.getByText(/has not been decided yet/)).toBeVisible();
    for (const n of [/refund/i, /resolve/i, /approve/i, /apply to/i])
      await expect(page.getByRole("button", { name: n })).toHaveCount(0);
  });
});

test.describe("Pay Online (fake gateway)", () => {
  test("a successful run: order -> checkout -> processing (NOT paid) -> server reports success", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    await mockApi(page, seen, { delayMs: 400 });
    await page.goto("/dev-preview/pay-online");
    await fillForm(page);
    await page.getByRole("button", { name: "Continue to checkout" }).click();
    await expect(page.getByTestId("checkout")).toBeVisible();
    await expect(page.getByText(/Fake gateway \(local development\)/)).toBeVisible();
    await page.getByRole("button", { name: "Pay successfully" }).click();
    await expect(page.getByTestId("processing")).toBeVisible();
    await expect(page.getByTestId("processing")).toContainText("not a payment yet");
    await expect(page.getByTestId("processing")).not.toContainText(/recorded|success/i);
    await expect(page.getByTestId("result")).toContainText("Payment recorded");
    await expect(page.getByTestId("result")).toContainText("DEV-RCPT-000001");
    await expect(page.getByRole("link", { name: "View payment" })).toBeVisible();
    // order body: exactly the intended fields, and the browser callback only carries the checkout response
    const order = seen.find((s) => s.url === "POST /pg/orders")!.body!;
    expect(Object.keys(order).sort()).toEqual([
      "amount",
      "bookingId",
      "customerId",
      "idempotencyKey",
      "instalmentId",
      "paymentModeId",
      "paymentTypeId",
    ]);
    expect(order.amount).toBe(1250.5);
    const cb = seen.find((s) => s.url === "POST /pg/callback")!.body!;
    expect(Object.keys(cb).sort()).toEqual(["orderId", "paymentId", "signature"]);
    expect(await page.locator("main").innerText()).not.toMatch(SECRETISH);
  });
  test("a pending result says nothing is recorded yet and offers Check again", async ({ page }) => {
    const seen: Seen[] = [];
    await mockApi(page, seen, {
      final: {
        status: "pending",
        paymentId: null,
        receiptId: null,
        receiptNo: null,
        gatewayPaymentId: null,
        verifiedVia: null,
      },
    });
    await page.goto("/dev-preview/pay-online");
    await fillForm(page);
    await page.getByRole("button", { name: "Continue to checkout" }).click();
    await page.getByRole("button", { name: "Leave pending" }).click();
    await expect(page.getByTestId("result")).toContainText("Nothing is recorded");
    await expect(page.getByTestId("result")).not.toContainText("Payment recorded");
    await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
    expect(seen.find((s) => s.url === "POST /pg/dev/fake")!.body).toMatchObject({
      scenario: "authorize",
      deliverWebhook: false,
    });
  });
  test("a failed result says no payment was recorded and allows a retry on the same order", async ({
    page,
  }) => {
    await mockApi(page, [], {
      final: {
        status: "failed",
        failureCode: "FAKE_PAYMENT_FAILED",
        paymentId: null,
        receiptId: null,
        receiptNo: null,
        gatewayPaymentId: null,
        verifiedVia: null,
      },
    });
    await page.goto("/dev-preview/pay-online");
    await fillForm(page);
    await page.getByRole("button", { name: "Continue to checkout" }).click();
    await page.getByRole("button", { name: "Fail the payment" }).click();
    await expect(page.getByTestId("result")).toContainText("No payment was recorded");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("checkout")).toBeVisible();
  });
  test("a needs-review result explains and records nothing", async ({ page }) => {
    await mockApi(page, [], {
      final: {
        status: "needs_review",
        reviewReason: "amount_mismatch",
        paymentId: null,
        receiptId: null,
        receiptNo: null,
        gatewayPaymentId: null,
        verifiedVia: null,
      },
    });
    await page.goto("/dev-preview/pay-online");
    await fillForm(page);
    await page.getByRole("button", { name: "Continue to checkout" }).click();
    await page.getByRole("button", { name: "Pay successfully" }).click();
    await expect(page.getByTestId("result")).toContainText("Needs review");
    await expect(page.getByTestId("result")).toContainText("differs from the amount of the order");
    await expect(page.getByTestId("result")).not.toContainText("Payment recorded");
  });
  test("a refused callback shows the error and falls back to the server's own status", async ({
    page,
  }) => {
    await mockApi(page, [], {
      callback: () =>
        fail(422, "INVALID_SIGNATURE", "The payment response could not be verified.") as never,
      final: {
        status: "created",
        paymentId: null,
        receiptId: null,
        receiptNo: null,
        gatewayPaymentId: null,
        verifiedVia: null,
      },
    });
    await page.route("**/api/v1/pg/callback", (r) =>
      r.fulfill(fail(422, "INVALID_SIGNATURE", "The payment response could not be verified.")),
    );
    await page.goto("/dev-preview/pay-online");
    await fillForm(page);
    await page.getByRole("button", { name: "Continue to checkout" }).click();
    await page.getByRole("button", { name: "Pay successfully" }).click();
    await expect(page.getByText("The payment response could not be verified.")).toBeVisible();
    await expect(page.getByTestId("result")).not.toContainText("Payment recorded");
  });
  test("duplicate-submit protection: the same details reuse ONE request key; a changed amount starts a new one", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    let n = 0;
    await mockApi(page, seen, {
      order: () =>
        ++n === 1 ? (fail(503, "X", "Temporary problem.") as never) : ok(checkout(), 201),
    });
    await page.goto("/dev-preview/pay-online");
    await fillForm(page, "100");
    await page.getByRole("button", { name: "Continue to checkout" }).click();
    await expect(page.getByText("Temporary problem.")).toBeVisible();
    await page.getByRole("button", { name: "Continue to checkout" }).click();
    await expect(page.getByTestId("checkout")).toBeVisible();
    const keys = seen.filter((s) => s.url === "POST /pg/orders").map((s) => s.body!.idempotencyKey);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });
  test("validation: invalid amounts disable the button; nothing is sent", async ({ page }) => {
    const seen: Seen[] = [];
    await mockApi(page, seen);
    await page.goto("/dev-preview/pay-online");
    await page.getByLabel("Payment type").selectOption({ index: 1 });
    await page.getByLabel("Payment mode").selectOption({ index: 1 });
    for (const bad of ["0", "-5", "10.123", "abc", "1e3"]) {
      await page.getByLabel("Amount (₹)").fill(bad);
      await expect(page.getByRole("button", { name: "Continue to checkout" })).toBeDisabled();
    }
    expect(seen).toHaveLength(0);
  });
  test("unconfigured masters disable starting; no bookings shows an empty state", async ({
    page,
  }) => {
    await page.goto("/dev-preview/pay-online-unconfigured");
    await expect(page.getByText("Payment types and modes are not configured yet.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue to checkout" })).toBeDisabled();
    await page.goto("/dev-preview/pay-online-no-bookings");
    await expect(page.getByText("No confirmed bookings")).toBeVisible();
  });
  test("states fit the viewport (no horizontal overflow) through the whole flow", async ({
    page,
  }) => {
    await mockApi(page, []);
    await page.goto("/dev-preview/pay-online");
    await fillForm(page);
    await page.getByRole("button", { name: "Continue to checkout" }).click();
    await expect(page.getByTestId("checkout")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);
    await page.getByRole("button", { name: "Pay successfully" }).click();
    await expect(page.getByTestId("result")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);
  });
});
