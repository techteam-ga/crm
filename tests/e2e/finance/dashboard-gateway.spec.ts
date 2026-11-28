import { expect, test } from "@playwright/test";

/** G14 dashboards (BRD 8.3) and G15 gateway settings / reconcile (fixtures). NOT actual-account UAT; no Razorpay call is made anywhere. */
test.describe("Admin dashboard finance widgets (FR-RPT-004)", () => {
  test("Total Revenue, Pending Payment, Payment Collection, Recent Bookings and Quick Actions", async ({
    page,
  }) => {
    await page.goto("/dev-preview/fin-dash-admin");
    await expect(page.getByTestId("kpi-revenue")).toContainText("₹13,50,000.50");
    await expect(page.getByTestId("kpi-pending")).toContainText("₹12,00,000.00");
    await expect(page.getByTestId("kpi-received")).toContainText("Billed");
    await expect(page.getByTestId("kpi-percent")).toContainText("50%");
    await expect(page.getByText("Recent Bookings")).toBeVisible();
    await expect(page.getByText("No payment yet")).toBeVisible();
    await expect(page.getByText("Part paid")).toBeVisible();
    await expect(page.getByText("Paid up")).toBeVisible();
    for (const k of [
      "add_customer",
      "create_booking",
      "record_payment",
      "generate_receipt",
      "add_plot",
    ])
      await expect(page.getByTestId(`qa-${k}`)).toBeVisible();
  });
  test("a viewer without accounts access gets no finance KPIs and only the quick actions they hold", async ({
    page,
  }) => {
    await page.goto("/dev-preview/fin-dash-admin-limited");
    await expect(page.getByTestId("kpi-revenue")).toHaveCount(0);
    await expect(page.getByTestId("qa-add_customer")).toBeVisible();
    await expect(page.getByTestId("qa-record_payment")).toHaveCount(0);
  });
});

test.describe("Advisor dashboard (FR-RPT-005)", () => {
  test("My Customers, My Bookings, My Earnings and Target Progress", async ({ page }) => {
    await page.goto("/dev-preview/fin-dash-advisor");
    await expect(page.getByTestId("kpi-customers")).toContainText("12");
    await expect(page.getByTestId("kpi-bookings")).toContainText("5");
    await expect(page.getByTestId("kpi-earnings")).toContainText("₹75,000.00");
    await expect(page.getByTestId("kpi-target")).toContainText("40%");
  });
});

const selfCheck = (data: unknown) => ({
  status: 200,
  contentType: "application/json",
  body: JSON.stringify({ data }),
});

test.describe("Gateway settings (G15) and reconcile (PGW-005)", () => {
  test("env status is masked and Test Connection runs the audited self-check", async ({
    page,
  }) => {
    await page.route("**/api/v1/settings/gateway/test", (route) =>
      route.fulfill(
        selfCheck({
          ok: true,
          adapter: "fake",
          message: "The fake adapter answered every check.",
          checks: [
            { name: "Adapter available", ok: true },
            { name: "Rejects an unsigned webhook", ok: true },
          ],
        }),
      ),
    );
    await page.goto("/dev-preview/settings-gateway");
    await expect(page.getByTestId("gw-env-RAZORPAY_KEY_SECRET")).toContainText("Not set");
    await expect(page.getByTestId("gw-env-PAYMENT_GATEWAY_ADAPTER")).toContainText("fake");
    const b = page.getByTestId("gw-test-connection");
    await expect(b).toBeEnabled();
    await b.click();
    await expect(page.getByTestId("gw-test-result")).toContainText("Self-check passed");
    await expect(page.getByTestId("gw-test-result")).toContainText("Rejects an unsigned webhook");
  });
  test("a failed self-check is shown as a failure, never as a success", async ({ page }) => {
    await page.route("**/api/v1/settings/gateway/test", (route) =>
      route.fulfill(
        selfCheck({
          ok: false,
          adapter: "none",
          message: "No gateway adapter is configured on the server.",
          checks: [{ name: "Adapter available", ok: false }],
        }),
      ),
    );
    await page.goto("/dev-preview/settings-gateway");
    await page.getByTestId("gw-test-connection").click();
    await expect(page.getByTestId("gw-test-result")).toContainText("Self-check failed");
  });
  test("Test Connection is disabled for a view-only viewer", async ({ page }) => {
    await page.goto("/dev-preview/settings-gateway-readonly");
    await expect(page.getByTestId("gw-test-connection")).toBeDisabled();
  });
  test("reconcile: note required, posts to the reconcile route; a reconciled payment shows the note; view-only sees no form", async ({
    page,
  }) => {
    const seen: string[] = [];
    await page.route("**/api/v1/pg/transactions/*/reconcile", (route) => {
      seen.push(route.request().postData() ?? "");
      return route.fulfill(selfCheck({ id: "x", status: "pending" }));
    });
    await page.goto("/dev-preview/online-payment-detail-pending");
    const go = page.getByTestId("reconcile-submit");
    await expect(go).toBeDisabled();
    await page.getByLabel("Reconciliation note").fill("Matches settlement of 12 Oct");
    await expect(go).toBeEnabled();
    await go.click();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0]).toContain("Matches settlement of 12 Oct");
    await page.goto("/dev-preview/online-payment-detail-reconciled");
    await expect(page.getByTestId("reconciled-note")).toContainText("Matches settlement of 12 Oct");
    await expect(page.getByTestId("reconcile-submit")).toHaveCount(0);
    await page.goto("/dev-preview/online-payment-detail-readonly");
    await expect(page.getByTestId("reconcile-submit")).toHaveCount(0);
    await expect(page.getByText("Not reconciled yet.")).toBeVisible();
  });
});
