import fs from "node:fs";
import { expect, test } from "@playwright/test";

const file = process.env.UAT_CREDS_FILE;
const creds: { userId: string; role: string; password: string }[] = file
  ? JSON.parse(fs.readFileSync(file, "utf8"))
  : [];
const shot = (n: string) => `test-evidence/ui-changes/${n}.png`;

test.skip(!creds.length, "UAT_CREDS_FILE not set");

for (const c of creds) {
  test(`${c.userId}: no global search, no sidebar tagline`, async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("User ID").fill(c.userId);
    await page.getByLabel("Password", { exact: true }).fill(c.password);
    await page.getByRole("button", { name: /^log ?in$/i }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login"));
    await expect(page.locator("main")).toBeVisible();
    await page.screenshot({ path: shot(`${c.userId}-dashboard`), fullPage: false });
    await expect(page.getByLabel(/global search/i)).toHaveCount(0);
    await expect(page.getByPlaceholder(/coming in a later release/i)).toHaveCount(0);
    await expect(page.locator("aside").getByText(/Building\s+Better\s+Tomorrow/)).toHaveCount(0);
  });
}

test("associates page loads for uat.superadmin", async ({ page }) => {
  const c = creds.find((x) => x.userId === "uat.superadmin")!;
  await page.goto("/login");
  await page.getByLabel("User ID").fill(c.userId);
  await page.getByLabel("Password", { exact: true }).fill(c.password);
  await page.getByRole("button", { name: /^log ?in$/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/associates");
  await page.screenshot({ path: shot("associates-page"), fullPage: true });
  await expect(page.getByText("This page could not be loaded")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Associate Directory" })).toBeVisible();
});
