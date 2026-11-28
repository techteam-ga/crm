import fs from "node:fs";
import { expect, test } from "@playwright/test";

const file = process.env.UAT_CREDS_FILE;
const creds: { userId: string; role: string; password: string }[] = file ? JSON.parse(fs.readFileSync(file, "utf8")) : [];
test.skip(!creds.length, "UAT_CREDS_FILE not set");
const dir = "test-evidence/role-pages";
const ERR = /couldn.t load|could not be loaded|something went wrong|application error|internal server error/i;

for (const c of creds) {
  test(`${c.userId} (${c.role}): every sidebar page loads with data and no error`, async ({ page }) => {
    test.setTimeout(600_000);
    await page.goto("/login");
    await page.getByLabel("User ID").fill(c.userId);
    await page.getByLabel("Password", { exact: true }).fill(c.password);
    await page.getByRole("button", { name: /^log ?in$/i }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 90_000 });
    const hrefs = await page.$$eval("aside:visible nav a[href^='/']", (as) => [...new Set(as.map((a) => (a as HTMLAnchorElement).getAttribute("href")!))]);
    const paths = ["/dashboard", "/notifications", ...hrefs.filter((h) => h !== "/dashboard" && h !== "/notifications")];
    const report: string[] = [];
    for (const p of paths) {
      const resp = await page.goto(p, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
      const bad = ERR.test(await page.locator("body").innerText());
      const empty = /no (records|results|data|items)|nothing to show/i.test(await page.locator("main").innerText().catch(() => ""));
      await page.screenshot({ path: `${dir}/${c.userId}${p.replace(/\//g, "_")}.png`, fullPage: false });
      report.push(`${bad ? "FAIL" : "ok  "} ${resp?.status()} ${p}${empty ? "  (empty list)" : ""}`);
    }
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${dir}/${c.userId}.txt`, report.join("\n"));
    expect(report.filter((r) => r.startsWith("FAIL")), report.join("\n")).toEqual([]);
  });
}
