import { expect, test } from "@playwright/test";
import { shots } from "./ui";

test("Fix 1 — the Bookings tab is hidden from the sidebar; Payments has the Payment Collect sub-tab", async ({
  page,
}, info) => {
  const shot = shots("01-bookings-tab-hidden", info);
  await page.goto("/dev-preview/dashboard");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav).toBeVisible();
  await expect(nav.getByRole("link", { name: "Payments", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: /^(My )?Bookings$/ })).toHaveCount(0);
  await shot(page, "dashboard-sidebar-without-bookings");
  await nav.screenshot({ path: "test-evidence/ui/01-bookings-tab-hidden/02-sidebar-closeup.png" });

  await page.goto("/dev-preview/payments");
  const tabs = page.getByRole("navigation", { name: "Payments sections" });
  await expect(tabs.getByRole("link", { name: "Payments", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(tabs.getByRole("link", { name: "Payment Collect" })).toBeVisible();
  await expect(nav.getByRole("link", { name: /^(My )?Bookings$/ })).toHaveCount(0);
  await shot(page, "payments-with-sub-tabs");
});
