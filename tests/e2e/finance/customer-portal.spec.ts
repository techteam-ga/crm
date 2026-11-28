import { expect, test, type Page } from "@playwright/test";

/**
 * G12 / BRD FR-CPT-001..004, 8.2, 8.3: customer portal (fixture screens, API mocked where a button calls it). Desktop 1280, tablet 768, mobile.
 * NOT actual-account UAT; isolation between customers is proven by the PGlite RLS tests (tests/db/finance-own-scope.test.ts).
 */
const noHorizontalScroll = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1),
  ).toBe(false);

test.describe("Customer dashboard (BRD 8.3)", () => {
  test("shows my plots, next EMI due, EMI colour, last receipt and Pay Now", async ({ page }) => {
    await page.goto("/dev-preview/my-dashboard");
    await expect(page.getByRole("heading", { name: "Welcome, Asha Verma" })).toBeVisible();
    await expect(page.getByTestId("w-plots")).toContainText("3");
    await expect(page.getByTestId("w-plots")).toContainText("Plot A-12");
    await expect(page.getByTestId("w-next-due")).toContainText("10,000.00");
    await expect(page.getByTestId("w-next-due")).toContainText("05 Nov 2026");
    await expect(page.getByTestId("w-colour")).toContainText("Orange");
    await expect(page.getByTestId("w-last-receipt")).toContainText("DEV-RCPT-000001");
    await expect(page.getByTestId("pay-now")).toHaveAttribute("href", /\/my\/pay\?booking=b1&instalment=b1-i4/);
    await noHorizontalScroll(page);
  });
  test("red colour and an overdue next instalment are flagged", async ({ page }) => {
    await page.goto("/dev-preview/my-dashboard-red");
    await expect(page.getByTestId("w-colour")).toContainText("Red");
    await expect(page.getByTestId("w-next-due")).toContainText("overdue");
  });
  test("no EMI plan / nothing yet states are honest", async ({ page }) => {
    await page.goto("/dev-preview/my-dashboard-noemi");
    await expect(page.getByTestId("w-colour")).toContainText("No EMI plan");
    await page.goto("/dev-preview/my-dashboard-empty");
    await expect(page.getByTestId("w-next-due")).toContainText("Nothing is due");
    await expect(page.getByTestId("w-last-receipt")).toContainText("No receipt yet");
    await noHorizontalScroll(page);
  });
  test("sidebar is the customer menu of BRD 8.2 (no staff menus)", async ({ page }, info) => {
    await page.goto("/dev-preview/my-dashboard");
    if ((info.project.use.viewport?.width ?? 0) < 1024)
      await page.getByRole("button", { name: /menu/i }).first().click();
    const nav = page.getByRole("navigation").first();
    for (const l of ["Dashboard", "My Bookings", "My EMI Status", "My Receipts", "Pay Online"])
      await expect(nav.getByText(l, { exact: true }).first()).toBeVisible();
    await expect(nav.getByText("Customers", { exact: true })).toHaveCount(0);
    await expect(nav.getByText("Payments", { exact: true })).toHaveCount(0);
    await expect(nav.getByText("Settings", { exact: true })).toHaveCount(0);
  });
});

test.describe("My Bookings (FR-CPT-001)", () => {
  test("lists own bookings with plan, paid so far and EMI colour; no selling associate", async ({ page }) => {
    await page.goto("/dev-preview/my-bookings");
    await expect(page.getByTestId("my-booking")).toHaveCount(3);
    const first = page.getByTestId("my-booking").first();
    await expect(first).toContainText("Plot A-12");
    await expect(first).toContainText("Eco Vista");
    await expect(first).toContainText("EMI");
    await expect(first).toContainText("25,000.00");
    await expect(first).toContainText("Orange");
    await expect(page.getByTestId("my-booking").nth(2)).toContainText("Full Payment");
    await expect(page.getByText(/associate/i)).toHaveCount(0);
    await noHorizontalScroll(page);
  });
  test("empty state", async ({ page }) => {
    await page.goto("/dev-preview/my-bookings-empty");
    await expect(page.getByText("No bookings yet")).toBeVisible();
  });
});

test.describe("My EMI Status (FR-CPT-002, month-wise with colour)", () => {
  test("each month shows its due date, amount and payment status; the plan shows the colour", async ({ page }) => {
    await page.goto("/dev-preview/my-emi");
    const plans = page.getByTestId("emi-plan");
    await expect(plans).toHaveCount(2);
    const months = plans.first().getByTestId("emi-month");
    await expect(months).toHaveCount(6);
    await expect(months.nth(0)).toContainText("Aug 2026");
    await expect(months.nth(0)).toContainText("Paid");
    await expect(months.nth(2)).toContainText("Oct 2026");
    await expect(months.nth(2)).toContainText("Missed");
    await expect(months.nth(3)).toContainText("Pending");
    await expect(plans.first()).toContainText("Orange");
    await expect(plans.nth(1)).toContainText("Green");
    await expect(plans.first()).toContainText("6 months");
    await noHorizontalScroll(page);
  });
  test("red and green plan colours", async ({ page }) => {
    await page.goto("/dev-preview/my-emi-red");
    await expect(page.getByTestId("emi-plan").first()).toContainText("Red");
    await page.goto("/dev-preview/my-emi-green");
    await expect(page.getByTestId("emi-plan").first()).toContainText("Partial");
    await expect(page.getByTestId("emi-plan").first()).toContainText("Green");
  });
  test("empty state", async ({ page }) => {
    await page.goto("/dev-preview/my-emi-empty");
    await expect(page.getByText("No EMI plan", { exact: true })).toBeVisible();
  });
});

test.describe("My Receipts (FR-CPT-004)", () => {
  test("lists receipts, paginates, and Download PDF asks the OWN-receipt signed-link route", async ({ page }) => {
    await page.route("**/api/v1/me/receipts/*/pdf", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: { url: "/dev-preview/my-receipts", expiresInSeconds: 60, filename: "Receipt-1.pdf" },
        }),
      }),
    );
    await page.goto("/dev-preview/my-receipts");
    await expect(page.getByTestId("my-receipt")).toHaveCount(25);
    await expect(page.getByTestId("my-receipt").first()).toContainText("DEV-RCPT-000001");
    const req = page.waitForRequest("**/api/v1/me/receipts/rc1/pdf");
    const popup = page.waitForEvent("popup").catch(() => null);
    await page.getByRole("button", { name: "Download PDF" }).first().click();
    expect((await req).method()).toBe("GET");
    await popup;
    await page.getByRole("link", { name: /Next/ }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByTestId("my-receipt")).toHaveCount(5);
    await noHorizontalScroll(page);
  });
  test("another customer's receipt (404) shows a friendly error and no file", async ({ page }) => {
    await page.route("**/api/v1/me/receipts/*/pdf", (route) =>
      route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Receipt not found." } }),
      }),
    );
    await page.goto("/dev-preview/my-receipts");
    await page.getByRole("button", { name: "Download PDF" }).first().click();
    await expect(page.getByText("You do not have access to this receipt.")).toBeVisible();
  });
  test("empty state", async ({ page }) => {
    await page.goto("/dev-preview/my-receipts-empty");
    await expect(page.getByText("No receipts yet")).toBeVisible();
  });
});

test.describe("Pay Online / Pay Now (FR-PGW-002, scope own)", () => {
  const co = {
    transactionId: "tx1",
    orderId: "order_fake_1",
    amountPaise: 1000000,
    currency: "INR",
    keyId: "fake",
    fake: true,
    replayed: false,
    status: "created",
  };
  const tx = (status: string, extra: Record<string, unknown> = {}) => ({
    id: "tx1", bookingId: "b1", customerId: "c1", customerName: "Asha Verma", projectName: "Eco Vista", plotNo: "A-12", instalmentSeq: 3,
    amount: 10000, currency: "INR", mode: "test", status, reviewReason: null, failureCode: null, gatewayOrderId: "order_fake_1",
    gatewayPaymentId: null, verifiedVia: null, createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
    paymentId: null, receiptId: null, receiptNo: null, ...extra,
  });
  const ok = (data: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify({ data }) });

  test("Pay Now from the dashboard pre-fills the instalment; the request carries NO customer id; success is shown only after the server says so", async ({ page }) => {
    let orderBody: Record<string, unknown> | null = null;
    await page.route("**/api/v1/me/pay/orders", (route) => {
      orderBody = route.request().postDataJSON();
      return route.fulfill(ok(co, 201));
    });
    await page.route("**/api/v1/me/pay/checkout", (route) =>
      route.fulfill(ok(tx("success", { paymentId: "p1", receiptId: "rc1", receiptNo: "DEV-RCPT-000099" }))),
    );
    await page.goto("/dev-preview/my-pay?booking=b1&instalment=b1-i4");
    await expect(page.getByLabel("Booking", { exact: true })).toHaveValue("b1");
    await expect(page.getByLabel("EMI instalment (optional)")).toHaveValue("b1-i4");
    await expect(page.getByLabel("Amount (₹)")).toHaveValue("10000");
    await page.getByLabel("Payment type").selectOption({ label: "Instalment" });
    await page.getByLabel("Payment mode").selectOption({ label: "Online" });
    await page.getByRole("button", { name: "Continue to checkout" }).click();
    await expect(page.getByTestId("checkout")).toBeVisible();
    expect(orderBody).toMatchObject({ bookingId: "b1", amount: 10000, instalmentId: "b1-i4" });
    expect(orderBody).not.toHaveProperty("customerId");
    await page.getByRole("button", { name: "Pay successfully" }).click();
    await expect(page.getByTestId("result")).toContainText("Payment recorded");
    await expect(page.getByTestId("result")).toContainText("DEV-RCPT-000099");
    await expect(page.getByRole("link", { name: "My receipts" })).toBeVisible();
    await noHorizontalScroll(page);
  });
  test("a pending or failed attempt records nothing and can be retried", async ({ page }) => {
    await page.route("**/api/v1/me/pay/orders", (route) => route.fulfill(ok(co, 201)));
    let n = 0;
    await page.route("**/api/v1/me/pay/checkout", (route) => route.fulfill(ok(tx(n++ === 0 ? "pending" : "failed"))));
    await page.goto("/dev-preview/my-pay?booking=b3");
    await page.getByLabel("Payment type").selectOption({ label: "Booking Amount" });
    await page.getByLabel("Payment mode").selectOption({ label: "Online" });
    await page.getByLabel("Amount (₹)").fill("500.50");
    await page.getByRole("button", { name: "Continue to checkout" }).click();
    await page.getByRole("button", { name: "Leave pending" }).click();
    await expect(page.getByTestId("result")).toContainText("Nothing is recorded");
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByRole("button", { name: "Fail the payment" }).click();
    await expect(page.getByTestId("result")).toContainText("No payment was recorded");
  });
  test("amount above the instalment's remaining amount blocks the button; bad decimals are rejected", async ({ page }) => {
    await page.goto("/dev-preview/my-pay?booking=b1&instalment=b1-i4");
    await page.getByLabel("Payment type").selectOption({ label: "Instalment" });
    await page.getByLabel("Payment mode").selectOption({ label: "Online" });
    await page.getByLabel("Amount (₹)").fill("10000.01");
    await expect(page.getByRole("button", { name: "Continue to checkout" })).toBeDisabled();
    await page.getByLabel("Amount (₹)").fill("12.345");
    await expect(page.getByText("Enter an amount above 0 with at most 2 decimal places.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue to checkout" })).toBeDisabled();
  });
  test("a server refusal (not your booking / gateway off) is shown, nothing proceeds", async ({ page }) => {
    await page.route("**/api/v1/me/pay/orders", (route) =>
      route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Booking not found." } }) }),
    );
    await page.goto("/dev-preview/my-pay?booking=b3");
    await page.getByLabel("Payment type").selectOption({ label: "Booking Amount" });
    await page.getByLabel("Payment mode").selectOption({ label: "Online" });
    await page.getByLabel("Amount (₹)").fill("100");
    await page.getByRole("button", { name: "Continue to checkout" }).click();
    await expect(page.getByText("Booking not found.")).toBeVisible();
    await expect(page.getByTestId("checkout")).toHaveCount(0);
  });
  test("unconfigured masters disable the flow; no bookings shows an empty state", async ({ page }) => {
    await page.goto("/dev-preview/my-pay-unconfigured");
    await expect(page.getByText("Online payment is not ready yet.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue to checkout" })).toBeDisabled();
    await page.goto("/dev-preview/my-pay-none");
    await expect(page.getByText("Nothing to pay online")).toBeVisible();
  });
});
