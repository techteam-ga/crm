import { expect, test } from "@playwright/test";
import { readState } from "./state";
import { login, shots } from "./uat";

type Summary = {
  bookings: number;
  billed: number;
  collected: number;
  remaining: number;
  overdue: number;
  collectionPct: number | null;
  byStatus: Record<string, number>;
};
const rupees = (n: number) =>
  `₹${new Intl.NumberFormat("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n)}`;

test.describe("Fix 9 — Payments › Payment Collect sub-tab", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("tabs, KPIs match the API, filters, details modal, share link, record payment, export", async ({
    page,
  }, info) => {
    const shot = shots("08-payment-collect", info);
    await login(page);
    await page.goto("/payments");
    const tabs = page.getByRole("navigation", { name: "Payments sections" });
    await expect(tabs.getByRole("link", { name: "Payments", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await shot(page, "payments-tab");
    await tabs.getByRole("link", { name: "Payment Collect" }).click();
    await page.waitForURL(/\/payments\/collect/);
    await expect(tabs.getByRole("link", { name: "Payment Collect" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByTestId("collect-kpis")).toBeVisible();
    await shot(page, "payment-collect-overview");

    // KPI cards show exactly what the API computes.
    const api = await page.request.get("/api/v1/payments/collect");
    expect(api.status()).toBe(200);
    const { data } = (await api.json()) as { data: { summary: Summary; total: number } };
    const s = data.summary;
    expect(s.bookings).toBe(data.total);
    expect(Object.values(s.byStatus).reduce((a, b) => a + b, 0)).toBe(s.bookings);
    await expect(page.getByTestId("kpi-billed")).toContainText(String(s.bookings));
    for (const [id, v] of [
      ["kpi-collected", s.collected],
      ["kpi-remaining", s.remaining],
      ["kpi-overdue", s.overdue],
    ] as const) {
      const txt = (await page.getByTestId(id).innerText()).replace(/[^\d.]/g, "");
      expect(Number(txt)).toBeCloseTo(v, 2);
    }
    await expect(page.getByTestId("kpi-rate")).toContainText(
      s.collectionPct === null ? "—" : `${s.collectionPct}%`,
    );
    void rupees;

    // Status chips filter the list.
    const chips = page.getByTestId("collect-status-chips");
    for (const status of ["Not paid", "Partially paid", "Fully paid", "Overdue"]) {
      await chips.getByRole("link", { name: new RegExp(status) }).click();
      await page.waitForLoadState("networkidle");
      const rows = page.getByTestId("collect-row");
      const n = await rows.count();
      for (let i = 0; i < Math.min(n, 5); i++)
        await expect(rows.nth(i).getByTestId("collect-status")).toHaveText(status);
      await shot(page, `filter-${status.toLowerCase().replace(/\s+/g, "-")}`);
      await chips.getByRole("link", { name: new RegExp(status) }).click(); // toggle off
      await page.waitForLoadState("networkidle");
    }

    // Find the booking made by the associate test (or any row that can be shared).
    const { bookingCustomerName } = readState();
    if (bookingCustomerName) {
      await page.locator("#pc-q").fill(bookingCustomerName.replace(/[^A-Za-z0-9 ]/g, " ").trim().split(/\s+/).slice(0, 3).join(" "));
      await page.getByRole("button", { name: "Filter" }).click();
      await page.waitForLoadState("networkidle");
      await shot(page, "search-customer");
    }
    const row = page.getByTestId("collect-row").first();
    test.skip((await row.count()) === 0, "No booked bookings on this database.");

    // View details modal: summary + payment history (with the UTR from the UTR test).
    await row.getByTestId("collect-view").click();
    const detail = page.getByTestId("collect-detail");
    await expect(detail).toBeVisible();
    await expect(detail.getByText(/Loading payments/)).toBeHidden({ timeout: 30_000 });
    await shot(page, "details-modal");
    await page.getByRole("button", { name: "Close" }).click();

    // Share payment link: WhatsApp straight to the customer's number, email, copy.
    const share = row.getByTestId("collect-share");
    if (await share.isEnabled()) {
      await share.click();
      await expect(page.getByTestId("share-dialog")).toBeVisible();
      const url = await page.getByTestId("share-url").inputValue();
      expect(url).toMatch(/\/my\/pay\?booking=[0-9a-f-]{36}$/);
      await expect(page.getByTestId("share-whatsapp")).toHaveAttribute(
        "href",
        /^https:\/\/wa\.me\/(91[6-9]\d{9})?\?text=.*(due|Dear)/,
      );
      await expect(page.getByTestId("share-email")).toHaveAttribute("href", /^mailto:.*\?subject=Payment%20due/);
      await page.getByTestId("share-copy").click();
      await expect(page.getByText("Link copied to the clipboard.")).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
      await shot(page, "share-payment-link");
      await page.getByRole("button", { name: "Close" }).click();
    }

    // Excel / PDF buttons are hidden on finance tables; the export route itself still serves the file.
    await expect(page.getByTestId("export-xlsx")).toHaveCount(0);
    const xlsx = await page.request.get("/api/v1/payments/collect/export?format=xlsx");
    expect(xlsx.status()).toBe(200);
    expect(xlsx.headers()["content-type"]).toMatch(/spreadsheet/);

    // Record payment opens the form with this booking preselected.
    const rec = row.getByTestId("collect-record");
    if (await rec.count()) {
      const href = (await rec.getAttribute("href"))!;
      await rec.click();
      await page.waitForURL(/\/payments\/new\?booking=/);
      const booking = new URL(href, page.url()).searchParams.get("booking");
      await expect(page.locator("#rp-booking")).toHaveValue(booking!);
      await shot(page, "record-payment-prefilled");
    }
  });
});
