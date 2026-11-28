import fs from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { CREDS, ROLE_KEYS, ROLE_USERS, passOf, requirePassword, loginCtx, body } from "./helpers";

/**
 * Per-role browser journey: real UI login, walk every page the role's menu offers, screenshot each one as evidence,
 * and fail on server errors, uncaught page errors, console errors, or horizontal overflow (mobile responsiveness).
 */
async function uiLogin(page: Page, role: (typeof ROLE_KEYS)[number]) {
  await page.goto("/login");
  await page.getByLabel("User ID").fill(ROLE_USERS[role]);
  await page.getByLabel("Password", { exact: true }).fill(passOf(role));
  await page.getByRole("button", { name: "Login" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45_000 });
}

test.describe("role journeys + responsive evidence", () => {
  test.beforeAll(requirePassword);

  for (const role of ROLE_KEYS) {
    test(`${role}: login, walk every menu page, no errors, no horizontal overflow`, async ({ page }, info) => {
      const problems: string[] = [];
      page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
      page.on("console", (m) => {
        if (m.type() === "error" && !/favicon|Failed to load resource.*(401|403)/i.test(m.text())) problems.push(`console: ${m.text().slice(0, 200)}`);
      });
      page.on("response", (r) => {
        if (r.status() >= 500) problems.push(`HTTP ${r.status()} ${r.url()}`);
      });
      const dir = `test-results/evidence/${info.project.name}/${role}`;
      fs.mkdirSync(dir, { recursive: true });
      const shot = async (name: string) => page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });

      await page.goto("/login");
      await shot("00-login");
      await uiLogin(page, role);
      await page.waitForLoadState("networkidle").catch(() => {});
      await shot("01-dashboard");

      // menu from the server-side session (same source the sidebar uses)
      const { ctx } = await loginCtx(ROLE_USERS[role]);
      const menu: { label: string; href: string }[] = (await body(await ctx.get("/api/v1/auth/me"))).data.menu;
      await ctx.dispose();
      expect(menu.length, `${role} should have at least a dashboard menu`).toBeGreaterThan(0);

      let i = 2;
      for (const m of menu) {
        const resp = await page.goto(m.href);
        await page.waitForLoadState("networkidle").catch(() => {});
        expect(resp?.status(), `${role} ${m.href}`).toBeLessThan(400);
        expect(page.url(), `${role} must not be bounced from its own menu item ${m.href}`).toContain(m.href.split("?")[0]);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (overflow > 1) problems.push(`horizontal overflow ${overflow}px on ${m.href}`);
        await shot(`${String(i++).padStart(2, "0")}-${m.href.replace(/[^a-z0-9]+/gi, "_")}`);
      }
      expect(problems, problems.join("\n")).toEqual([]);
    });
  }

  test("unauthorized admin pages show no admin content to non-admin roles (UI)", async ({ page }) => {
    for (const role of ["advisor", "customer", "investor"] as const) {
      await page.context().clearCookies();
      await uiLogin(page, role);
      for (const p of ["/settings/users", "/settings/roles", "/masters", "/settings/audit-log"]) {
        await page.goto(p);
        await page.waitForLoadState("networkidle").catch(() => {});
        await expect(page.locator("body"), `${role} ${p}`).not.toContainText(/Create user|New role|Add master|Audit Log entries/i);
      }
    }
  });

  test("sanity: credentials file was parsed for all 8 accounts", () => {
    expect(Object.keys(CREDS).length).toBeGreaterThanOrEqual(8);
  });
});
