import { expect, test, type Page } from "@playwright/test";

/**
 * Evidence: the notification panel and the profile menu must stay fully inside the viewport on every device size.
 * Uses the fixture preview shell (no login); the notifications API is stubbed in the browser.
 */
const SIZES = [
  { n: "phone-280", w: 280, h: 560 },
  { n: "phone-320", w: 320, h: 568 },
  { n: "phone-360", w: 360, h: 740 },
  { n: "phone-375", w: 375, h: 667 },
  { n: "phone-412", w: 412, h: 915 },
  { n: "phone-landscape", w: 667, h: 375 },
  { n: "phablet-600", w: 600, h: 900 },
  { n: "tablet-768", w: 768, h: 1024 },
  { n: "laptop-1024", w: 1024, h: 768 },
  { n: "desktop-1280", w: 1280, h: 800 },
  { n: "wide-1920", w: 1920, h: 1080 },
];

const now = new Date().toISOString();
const ITEMS = Array.from({ length: 8 }, (_, i) => ({
  id: `00000000-0000-4000-8000-00000000000${i + 1}`,
  kind: ["payment_received", "emi_missed", "payout_status", "plot_released"][i % 4],
  title: ["Payment received for Plot A-12", "EMI missed: Plot B-07", "Payout approved", "Plot released"][i % 4],
  body: "A fairly long description so that wrapping on narrow screens is exercised properly: reference RCP-2026-0001.",
  link: null,
  entityType: null,
  readAt: i % 3 === 0 ? now : null,
  archivedAt: null,
  createdAt: now,
}));

async function stub(page: Page) {
  await page.route("**/api/v1/notifications?**", (r) =>
    r.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ data: { notifications: ITEMS, total: ITEMS.length, unreadCount: 5, page: 1, pageSize: 20 } }),
    }),
  );
}

/** Every button / menu item inside the container must keep its label on ONE line (no "Mark / read" wrapping). */
async function noWrappedLabels(page: Page, container: string, items: string) {
  const heights = await page.locator(`${container} ${items}`).evaluateAll((els) =>
    els.filter((e) => (e.textContent ?? "").trim().length <= 16).map((e) => ({ t: (e.textContent ?? "").trim(), h: e.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(e).lineHeight) || 20 })),
  );
  for (const x of heights) expect(x.h, `"${x.t}" wraps onto several lines`).toBeLessThan(x.lh * 2 + 8);
  const wide = await page.locator(`${container} ${items}`).evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
  expect(wide, "labels overflow their button").toEqual([]);
}

async function inside(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  const vp = page.viewportSize()!;
  expect(box, `${selector} is rendered`).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(-0.5);
  expect(box!.y).toBeGreaterThanOrEqual(-0.5);
  expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width + 0.5);
  expect(box!.y + box!.height).toBeLessThanOrEqual(vp.height + 0.5);
}

for (const s of SIZES) {
  test.describe(s.n, () => {
    test.use({ viewport: { width: s.w, height: s.h } });

    test("notification panel is fully visible", async ({ page }) => {
      await stub(page);
      await page.goto("/dev-preview/fin-notifications");
      await page.waitForLoadState("networkidle"); // hydrated before we click
      await page.getByTestId("notification-bell").click();
      await expect(page.getByTestId("notification-panel")).toBeVisible();
      await expect(page.getByTestId("notification-panel").getByText("Payment received for Plot A-12").first()).toBeVisible();
      await inside(page, '[data-testid="notification-panel"]');
      await noWrappedLabels(page, '[data-testid="notification-panel"]', "button");
      // "View all" footer and the first action buttons must be reachable (not clipped)
      await expect(page.getByRole("link", { name: "View all notifications" })).toBeInViewport();
      await expect(page.getByTestId("notification-panel").getByRole("button", { name: "Archive" }).first()).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.waitForTimeout(600);
      await page.screenshot({ path: `test-evidence/topbar-menus/notifications-${s.n}.png` });
    });

    test("profile menu is fully visible", async ({ page }) => {
      await page.goto("/dev-preview/fin-notifications");
      await page.waitForLoadState("networkidle"); // hydrated before we click
      await page.getByTestId("profile-menu").click();
      const menu = page.getByRole("menu", { name: "Account" });
      await expect(menu).toBeVisible();
      await expect(menu.getByRole("menuitem", { name: "My Profile" })).toBeInViewport();
      await expect(menu.getByRole("menuitem", { name: "Change Password" })).toBeInViewport();
      await expect(menu.getByRole("menuitem", { name: "Logout" })).toBeInViewport();
      await inside(page, '[role="menu"][aria-label="Account"]');
      await noWrappedLabels(page, '[role="menu"][aria-label="Account"]', '[role="menuitem"]');
      // the header block (name / role / user id) is not clipped on the right
      const head = await page.locator('[role="menu"][aria-label="Account"] .truncate').first().boundingBox();
      expect(head!.x + head!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.waitForTimeout(600); // let the fade-in finish
      await page.screenshot({ path: `test-evidence/topbar-menus/profile-${s.n}.png` });
    });
  });
}
