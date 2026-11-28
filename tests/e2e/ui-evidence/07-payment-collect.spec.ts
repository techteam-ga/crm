import { expect, test } from "@playwright/test";
import { mockApi, shots } from "./ui";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

/** Fixture (dev-preview/payment-collect): 5 bookings, one per status. Expected totals computed by hand from the fixture. */
const EXPECT = {
  billed: 1200000 + 850000 + 1500000 + 990000, // price-not-set booking excluded
  collected: 300000 + 0 + 600000 + 990000 + 50000,
  remaining: 900000 + 850000 + 900000 + 0,
  overdue: 150000,
};
const digits = (s: string) => Number(s.replace(/[^\d.]/g, ""));

test("Fix 9 — Payments › Payment Collect: KPIs, status split, filters, details, share link, record, export", async ({
  page,
}, info) => {
  const shot = shots("07-payment-collect", info);
  await page.goto("/dev-preview/payments");
  await page.getByRole("navigation", { name: "Payments sections" }).getByRole("link", { name: "Payment Collect" }).click();
  await page.waitForURL(/payment-collect/);
  await expect(
    page.getByRole("navigation", { name: "Payments sections" }).getByRole("link", { name: "Payment Collect" }),
  ).toHaveAttribute("aria-current", "page");
  await shot(page, "payment-collect-overview");

  // ---- KPI cards ----
  expect(digits(await page.getByTestId("kpi-billed").locator(".text-kpi").innerText())).toBe(EXPECT.billed);
  expect(digits(await page.getByTestId("kpi-collected").locator(".text-kpi").innerText())).toBe(EXPECT.collected);
  expect(digits(await page.getByTestId("kpi-remaining").locator(".text-kpi").innerText())).toBe(EXPECT.remaining);
  expect(digits(await page.getByTestId("kpi-overdue").locator(".text-kpi").innerText())).toBe(EXPECT.overdue);
  const pct = Math.round(((300000 + 0 + 600000 + 990000) / EXPECT.billed) * 1000) / 10;
  await expect(page.getByTestId("kpi-rate")).toContainText(`${pct}%`);
  await expect(page.getByTestId("kpi-billed")).toContainText("5 booked bookings");
  await expect(page.getByTestId("collect-row")).toHaveCount(5);

  // ---- Status chips filter the list ----
  const chips = page.getByTestId("collect-status-chips");
  for (const [label, n] of [
    ["Overdue", 1],
    ["Not paid", 1],
    ["Partially paid", 1],
    ["Fully paid", 1],
    ["Price not set", 1],
  ] as const) {
    await expect(chips.getByRole("link", { name: new RegExp(`${label}\\s*${n}`) })).toBeVisible();
    await chips.getByRole("link", { name: new RegExp(label) }).click();
    await page.waitForURL(/status=/);
    await expect(page.getByTestId("collect-row")).toHaveCount(n);
    await expect(page.getByTestId("collect-status").first()).toHaveText(label);
    await shot(page, `filter-${label.toLowerCase().replace(/\s+/g, "-")}`);
  }
  await page.goto("/dev-preview/payment-collect");

  // ---- Search ----
  await page.locator("#pc-q").fill("meera");
  await page.getByRole("button", { name: "Filter" }).click();
  await page.waitForURL(/q=meera/);
  await expect(page.getByTestId("collect-row")).toHaveCount(1);
  await shot(page, "search-customer");
  await page.goto("/dev-preview/payment-collect");

  // ---- View details modal (payment history with UTR) ----
  const overdue = page.getByTestId("collect-row").filter({ hasText: "Asha Verma" });
  await mockApi(page, "**/api/v1/payments/collect/*", () => ({
    data: {
      summary: {
        bookingId: "11111111-1111-4111-8111-000000000001", customerId: "c-1", customerName: "Asha Verma", projectId: "p-1",
        projectName: "Eco Vista", plotNo: "A-12", paymentPlan: "emi", totalPrice: 1200000, totalPaid: 300000, penaltyTotal: 0,
        outstanding: 900000, nextDueDate: "2026-11-05", isOverdue: true, overdueAmount: 150000,
      },
      payments: [
        { id: "pay-1", bookingId: "b", customerId: "c-1", customerName: "Asha Verma", projectName: "Eco Vista", plotNo: "A-12", amount: 200000,
          paymentTypeLabel: "Booking amount", paymentModeLabel: "NEFT", txnRef: "SBIN0123456789AB", paymentDate: "2026-09-10", source: "manual",
          createdAt: "2026-09-10T05:30:00Z", receiptId: "r1", receiptNo: "RCPT-0001", instalmentSeq: null },
        { id: "pay-2", bookingId: "b", customerId: "c-1", customerName: "Asha Verma", projectName: "Eco Vista", plotNo: "A-12", amount: 100000,
          paymentTypeLabel: "EMI", paymentModeLabel: "UPI", txnRef: "432112345678", paymentDate: "2026-10-05", source: "manual",
          createdAt: "2026-10-05T05:30:00Z", receiptId: "r2", receiptNo: "RCPT-0002", instalmentSeq: 1 },
      ],
      paymentCount: 2,
    },
  }));
  await overdue.getByTestId("collect-view").click();
  const detail = page.getByTestId("collect-detail");
  await expect(detail.getByTestId("collect-history").locator("li")).toHaveCount(2);
  await expect(detail.getByText(/UTR SBIN0123456789AB/)).toBeVisible();
  await shot(page, "details-modal-payment-history");
  await page.getByRole("button", { name: "Close" }).click();

  // ---- Share payment link: WhatsApp to the customer's number, email, copy ----
  await overdue.getByTestId("collect-share").click();
  const url = await page.getByTestId("share-url").inputValue();
  expect(url).toMatch(/\/my\/pay\?booking=11111111-1111-4111-8111-000000000001$/);
  const wa = (await page.getByTestId("share-whatsapp").getAttribute("href"))!;
  expect(wa).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
  expect(decodeURIComponent(wa)).toMatch(/Dear Asha Verma, an overdue amount of ₹1,50,000(\.00)? is due for Eco Vista · Plot A-12/);
  const mail = (await page.getByTestId("share-email").getAttribute("href"))!;
  expect(mail).toMatch(/^mailto:customer%40example\.com\?subject=Payment%20due/);
  await page.getByTestId("share-copy").click();
  await expect(page.getByText("Link copied to the clipboard.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
  await shot(page, "share-payment-link-whatsapp-email-copy");
  await page.getByRole("button", { name: "Close" }).click();

  // Fully paid / price not set: nothing to request, share disabled with a reason
  const paid = page.getByTestId("collect-row").filter({ hasText: "Vikram Rao" });
  await expect(paid.getByTestId("collect-share")).toBeDisabled();
  await expect(paid.getByTestId("collect-share")).toHaveAttribute("title", "Fully paid: nothing to collect.");
  await expect(
    page.getByTestId("collect-row").filter({ hasText: "Kavya Nair" }).getByTestId("collect-share"),
  ).toBeDisabled();

  // ---- Record payment + export carry the booking / filters ----
  await expect(overdue.getByTestId("collect-record")).toHaveAttribute(
    "href",
    "/payments/new?booking=11111111-1111-4111-8111-000000000001",
  );
  await expect(page.getByTestId("export-xlsx")).toHaveCount(0);
  await expect(page.getByTestId("export-pdf")).toHaveCount(0);
  await shot(page, "record-and-export-actions");
});
