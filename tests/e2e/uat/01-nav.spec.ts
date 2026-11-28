import { expect, test } from "@playwright/test";
import { login, shots } from "./uat";

test.describe("Fix 1 — Bookings tab hidden", () => {
  test("sidebar has no Bookings tab; booking pages still work by direct link", async ({ page }, info) => {
    const shot = shots("01-bookings-tab-hidden", info);
    await login(page);
    await shot(page, "dashboard-after-login");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav).toBeVisible();
    await expect(nav.getByRole("link", { name: "Associates" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Payments", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: /^(My )?Bookings$/ })).toHaveCount(0);
    await nav.screenshot({ path: "test-evidence/uat/01-bookings-tab-hidden/02-sidebar-no-bookings.png" });

    // Routes stay live (deep links from Plots / Payments / Associates still open the booking pages).
    await page.goto("/bookings");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page).toHaveURL(/\/bookings$/);
    await shot(page, "bookings-route-still-works");
  });
});
