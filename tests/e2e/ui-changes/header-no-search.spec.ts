import fs from "node:fs";
import { expect, test } from "@playwright/test";

const file = process.env.UAT_CREDS_FILE;
const creds: { userId: string; password: string }[] = file
  ? JSON.parse(fs.readFileSync(file, "utf8"))
  : [];
test.skip(!creds.length, "UAT_CREDS_FILE not set");

const PAGES = ["/dashboard", "/projects", "/customers", "/settings/users"];
for (const viewport of [
  { w: 1280, h: 800, n: "desktop" },
  { w: 375, h: 812, n: "mobile" },
]) {
  test(`header has no search input (${viewport.n})`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.w, height: viewport.h });
    const c = creds.find((x) => x.userId === "uat.superadmin")!;
    await page.goto("/login");
    await page.getByLabel("User ID").fill(c.userId);
    await page.getByLabel("Password", { exact: true }).fill(c.password);
    await page.getByRole("button", { name: /^log ?in$/i }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login"));
    for (const p of PAGES) {
      await page.goto(p);
      await expect(page.locator("header").first()).toBeVisible();
      await expect(page.locator("header input")).toHaveCount(0);
      await expect(page.locator("header svg.lucide-search")).toHaveCount(0);
      await page
        .locator("header")
        .first()
        .screenshot({
          path: `test-evidence/ui-changes/header-${viewport.n}-${p.replace(/\//g, "_")}.png`,
        });
    }
  });
}
