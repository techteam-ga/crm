import { expect, test } from "@playwright/test";

/** Receipts UI (Week 3 / 3B) against dev-preview fixtures. API calls are intercepted — no PDF or storage is touched. */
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

test.describe("receipt list and detail", () => {
  test("list shows receipt numbers, customer, date and amount; each links to its receipt", async ({
    page,
  }) => {
    await page.goto("/dev-preview/receipts");
    await expect(page.getByRole("heading", { name: "Receipts", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "DEV-RCPT-000001", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "₹1,00,000.50", exact: true })).toBeVisible();
    for (const l of ["Search", "Paid from", "Paid to"])
      await expect(page.getByLabel(l, { exact: true })).toBeVisible();
    await page.goto("/dev-preview/receipts-empty");
    await expect(page.getByText("No receipts yet")).toBeVisible();
  });

  test("detail shows the snapshot fields (SRS) and the DEV placeholder warning — and no tax / GST / balance / edit controls", async ({
    page,
  }) => {
    await page.goto("/dev-preview/receipt-detail");
    await expect(page.getByText("DEV-RCPT-000001").first()).toBeVisible();
    await expect(page.getByText(/DEV placeholder receipt number/)).toBeVisible();
    for (const l of [
      "Project",
      "Plot No.",
      "Customer",
      "Associate",
      "Payment type",
      "Payment mode",
      "Transaction reference",
      "Collected by",
      "Amount",
      "Payment date",
    ])
      await expect(page.getByText(l, { exact: true }).first()).toBeVisible();
    await expect(
      page.getByText(/\b(GST|GSTIN|SAC|HSN)\b|tax invoice|balance|outstanding/i),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: /edit|delete|remove|reverse/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Download PDF" })).toBeVisible();
  });
  test("a receipt issued afterwards says so", async ({ page }) => {
    await page.goto("/dev-preview/receipt-detail-backfill");
    await expect(page.getByText("Issued after the payment was recorded")).toBeVisible();
  });
});

test.describe("download", () => {
  test("asks the server for a short-lived link and opens it; nothing permanent is shown", async ({
    page,
    context,
  }) => {
    let calls = 0;
    await page.route("**/api/v1/receipts/rc1/pdf", (route) => {
      calls++;
      return route.fulfill(
        ok({
          url: "https://example.invalid/signed-pdf",
          expiresInSeconds: 60,
          filename: "Receipt-DEV-RCPT-000001.pdf",
        }),
      );
    });
    await page.goto("/dev-preview/receipt-detail");
    await context.route("https://example.invalid/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/plain", body: "pdf" }),
    );
    const popup = context.waitForEvent("page");
    await page.getByRole("button", { name: "Download PDF" }).click();
    expect(await (await popup).url()).toContain("example.invalid/signed-pdf");
    expect(calls).toBe(1);
    await expect(page.getByText(/signed-pdf|storage|receipts\//)).toHaveCount(0);
  });
  test("access denied and generation failure are shown clearly", async ({ page }) => {
    let n = 0;
    await page.route("**/api/v1/receipts/rc1/pdf", (route) =>
      route.fulfill(
        ++n === 1
          ? fail(403, "FORBIDDEN", "no")
          : fail(
              502,
              "PDF_GENERATION_FAILED",
              "The receipt PDF could not be prepared. Please try again.",
            ),
      ),
    );
    await page.goto("/dev-preview/receipt-detail");
    await page.getByRole("button", { name: "Download PDF" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /.+/ })).toHaveText(
      /do not have access/,
    );
    await page.getByRole("button", { name: "Download PDF" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /.+/ })).toHaveText(
      /could not be prepared/,
    );
  });
});

test.describe("payment detail: receipt state", () => {
  test("a payment with a receipt shows its number, View and Download", async ({ page }) => {
    await page.goto("/dev-preview/payment-detail");
    await expect(page.getByRole("heading", { name: "Receipt", level: 2 })).toBeVisible();
    await expect(page.getByRole("link", { name: "DEV-RCPT-000001", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "View receipt" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Download PDF" })).toBeVisible();
  });
  test("a legacy (pre-receipt) payment explains it and offers Issue receipt only to authorised users; issuing calls the endpoint once", async ({
    page,
  }) => {
    const seen: string[] = [];
    await page.route("**/api/v1/payments/pay2/receipt", (route) => {
      seen.push(route.request().method());
      return route.fulfill(ok({ id: "rc9", receiptNo: "DEV-RCPT-000009", replayed: false }, 201));
    });
    await page.goto("/dev-preview/payment-detail-legacy");
    await expect(page.getByText("No receipt yet.")).toBeVisible();
    await page.getByRole("button", { name: "Issue receipt" }).click();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen).toEqual(["POST"]);
    await page.goto("/dev-preview/payment-detail-legacy-readonly");
    await expect(page.getByText("No receipt yet.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Issue receipt" })).toHaveCount(0);
  });
  test("payments list and booking section show receipt numbers (where the column fits: lg / md and up)", async ({
    page,
  }) => {
    const w = page.viewportSize()!.width;
    await page.goto("/dev-preview/payments");
    if (w >= 1024) {
      await expect(page.getByRole("columnheader", { name: "Receipt" })).toBeVisible();
      await expect(page.getByRole("link", { name: "DEV-RCPT-000001", exact: true })).toBeVisible();
    }
    await page.goto("/dev-preview/booking-detail-paid");
    if (w >= 768)
      await expect(page.getByRole("link", { name: "DEV-RCPT-000001", exact: true })).toBeVisible();
    else await expect(page.getByRole("heading", { name: "Payments", level: 2 })).toBeVisible();
  });
});
