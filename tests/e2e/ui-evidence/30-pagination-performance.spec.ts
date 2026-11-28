import { expect, test } from "@playwright/test";
import { mockApi, shots } from "./ui";

/**
 * Stream E evidence (dev-preview fixture screens, no database): the new Pagination ("Showing a–b of N", First / Previous / Next / Last), and
 * the client fetch de-duplication — the EMI schedule of a booking is fetched ONCE while switching bookings back and forth, and the permission
 * module registry is fetched ONCE across two role-permission dialogs. API calls are intercepted (page.route) and counted.
 * Screenshots: test-evidence/ui/30-pagination-and-api-calls/.
 */

test("Pagination: Showing 1–20 of 48 with First / Previous / Next / Last links that keep the query", async ({ page }, info) => {
  const shot = shots("30-pagination-and-api-calls", info);
  await page.goto("/dev-preview/plots");
  const nav = page.getByRole("navigation", { name: "Pagination" });
  await expect(nav.getByTestId("pagination-summary")).toHaveText("Showing 1–20 of 48 plots");
  await expect(nav.getByRole("link", { name: "Next page" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Last page" })).toHaveAttribute("href", /page=3/);
  await expect(nav.getByRole("link", { name: "First page" })).toHaveCount(0); // disabled on page 1
  await nav.scrollIntoViewIfNeeded();
  await shot(page, "pagination-desktop");
  await page.setViewportSize({ width: 375, height: 812 });
  await nav.scrollIntoViewIfNeeded();
  await expect(nav.getByText("1 / 3")).toBeVisible();
  await shot(page, "pagination-mobile-compact");
});

test("Record payment: /emi/schedules/{id} is fetched once per booking while switching back and forth", async ({ page }, info) => {
  const shot = shots("30-pagination-and-api-calls", info);
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/v1/emi/schedules/")) requests.push(new URL(r.url()).pathname);
  });
  await mockApi(page, /\/api\/v1\/emi\/schedules\//, (req) => {
    const id = req.url.split("/").pop();
    return {
      data: {
        instalments: [
          { id: `${id}-i1`, bookingId: id, customerId: "c1", seq: 1, dueDate: "2026-11-01", amount: 1000, paidAmount: 0, remainingAmount: 1000, status: "overdue", isMissed: true, paidOnTime: null, isClosed: false },
        ],
        health: null,
        amounts: null,
      },
    };
  });
  await page.goto("/dev-preview/record-payment");
  const booking = page.locator("#rp-booking");
  await expect(page.locator("#rp-instalment")).toBeVisible(); // b3 preselected -> loaded
  const other = await booking.locator("option").nth(2).getAttribute("value");
  expect(other).toBeTruthy();
  for (let i = 0; i < 3; i++) {
    await booking.selectOption(other!);
    await expect(page.locator("#rp-instalment option").nth(1)).toHaveText(/No\. 1/);
    await booking.selectOption("b3");
    await expect(page.locator("#rp-instalment option").nth(1)).toHaveText(/No\. 1/);
  }
  await shot(page, "record-payment-instalments-cached");
  expect(requests.filter((p) => p.endsWith("/b3"))).toHaveLength(1);
  expect(requests.filter((p) => p.endsWith(`/${other}`))).toHaveLength(1);
  await info.attach("emi-schedule-requests.json", { body: JSON.stringify(requests, null, 2), contentType: "application/json" });
});

test("Record payment: a failed schedule load is shown with Retry (not silently treated as 'no instalments')", async ({ page }, info) => {
  const shot = shots("30-pagination-and-api-calls", info);
  let fail = true;
  await mockApi(page, /\/api\/v1\/emi\/schedules\//, () =>
    fail
      ? { status: 500, error: { code: "INTERNAL", message: "boom" } }
      : { data: { instalments: [{ id: "i1", bookingId: "b3", customerId: "c1", seq: 1, dueDate: "2026-11-01", amount: 500, paidAmount: 0, remainingAmount: 500, status: "pending", isMissed: false, paidOnTime: null, isClosed: false }], health: null, amounts: null } },
  );
  await page.goto("/dev-preview/record-payment");
  await expect(page.getByText("Could not load this booking's EMI instalments.")).toBeVisible();
  await shot(page, "record-payment-schedule-error");
  fail = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.locator("#rp-instalment")).toBeVisible();
  await expect(page.getByText("Could not load this booking's EMI instalments.")).toHaveCount(0);
});

test("Roles: /permissions/modules is fetched once across two role-permission dialogs", async ({ page }, info) => {
  const shot = shots("30-pagination-and-api-calls", info);
  const requests: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/api/v1/permissions/modules") || /\/api\/v1\/roles\/[^/]+\/permissions/.test(u.pathname))
      requests.push(u.pathname);
  });
  await mockApi(page, /\/api\/v1\/permissions\/modules/, () => ({
    data: {
      modules: [{ key: "bookings", label: "Bookings", sort_order: 1, released: true, srs_refs: null }],
      actions: [],
      holdings: { isSystem: true, grants: {}, actions: [] },
    },
  }));
  await mockApi(page, /\/api\/v1\/roles\/[^/]+\/permissions/, () => ({ data: { grid: [], actions: [] } }));
  await page.goto("/dev-preview/roles");
  const permButtons = page.getByRole("button", { name: /Permissions/ });
  for (const i of [0, 1]) {
    await permButtons.nth(i).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.waitForTimeout(300);
    if (i === 1) await shot(page, "roles-second-dialog");
    await dialog.getByRole("button", { name: /Close|Cancel/ }).first().click();
    await expect(dialog).toHaveCount(0);
  }
  expect(requests.filter((p) => p.startsWith("/api/v1/permissions/modules"))).toHaveLength(1);
  expect(requests.filter((p) => p.includes("/roles/"))).toHaveLength(2); // per-role grants are still fresh each time
  await info.attach("roles-requests.json", { body: JSON.stringify(requests, null, 2), contentType: "application/json" });
});
