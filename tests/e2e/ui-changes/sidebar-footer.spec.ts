import fs from "node:fs";
import { expect, test } from "@playwright/test";

const file = process.env.UAT_CREDS_FILE;
const creds: { userId: string; password: string }[] = file
  ? JSON.parse(fs.readFileSync(file, "utf8"))
  : [];
test.skip(!creds.length, "UAT_CREDS_FILE not set");

test("sidebar bottom has no 'Building Better Tomorrow' text", async ({ page }) => {
  const c = creds.find((x) => x.userId === "uat.superadmin")!;
  await page.goto("/login");
  await page.getByLabel("User ID").fill(c.userId);
  await page.getByLabel("Password", { exact: true }).fill(c.password);
  await page.getByRole("button", { name: /^log ?in$/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/settings/users");
  const aside = page.locator("aside").first();
  await expect(aside).toBeVisible();
  await expect(aside.getByText(/Building|Better|Tomorrow/)).toHaveCount(0);
  await aside.evaluate((el) => el.querySelector("nav")?.scrollTo(0, 99999));
  await aside.screenshot({ path: "test-evidence/ui-changes/sidebar-bottom.png" });
});
