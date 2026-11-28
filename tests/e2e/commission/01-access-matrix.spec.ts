import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { ALL_ROLES, RANDOM_ID, loginAs, shots, type Role } from "./helpers";

/**
 * Permission matrix, every role × every commission screen and API (real accounts, default role permissions from supabase/seed.sql):
 *   - which sidebar items show, which pages open (or redirect to the dashboard), what title each role gets;
 *   - every GET API answers 200 / 403 as the role's permission says;
 *   - every MUTATION API answers 403 for a role without the action BEFORE any database work, and a role WITH the action reaches the database
 *     (404 on a random id). Generate-payouts is only probed for roles without the action (it would create real payouts otherwise).
 * The table is also written to test-evidence/commission/access-matrix.json.
 */
type Page = "commissions" | "incentives" | "payouts" | "investors" | "rules";
const PAGES: Record<Page, { path: string; nav: string | RegExp }> = {
  commissions: { path: "/commissions", nav: /^(Commission Statement|Commissions)$/ },
  incentives: { path: "/incentives", nav: /^Incentives$/ },
  payouts: { path: "/payouts", nav: /^(Payouts|My Payouts)$/ },
  investors: { path: "/investors", nav: /^(Investors|My Investor Referrals|My Investment)$/ },
  rules: { path: "/settings/commission-rules", nav: /^Commission Rules$/ },
};
const yes = (...p: Page[]) => p;
const EXPECT: Record<Role, { pages: Page[]; actions: string[]; titles?: Partial<Record<Page, RegExp>> }> = {
  superAdmin: {
    pages: yes("commissions", "incentives", "payouts", "investors", "rules"),
    actions: ["payout.generate", "payout.verify", "payout.approve", "payout.pay", "investment.verify"],
    titles: { commissions: /^Commission Statement$/, investors: /^Investors$/ },
  },
  management: { pages: yes("commissions", "incentives", "payouts", "investors"), actions: ["payout.approve"] },
  accounts: {
    pages: yes("commissions", "incentives", "payouts"),
    actions: ["payout.generate", "payout.verify", "payout.approve", "payout.pay"],
  },
  salesAdmin: { pages: [], actions: [] },
  advisor: {
    pages: yes("commissions", "incentives", "payouts", "investors"),
    actions: [],
    titles: { commissions: /^My Commissions$/, payouts: /^My Payouts$/, investors: /^My Investor Referrals$/ },
  },
  spa: {
    pages: yes("commissions", "incentives", "payouts", "investors"),
    actions: [],
    titles: { commissions: /^My Commissions$/, investors: /^My Investor Referrals$/ },
  },
  customer: { pages: [], actions: [] },
  investor: { pages: yes("investors"), actions: [], titles: { investors: /^My Investment$/ } },
};

const matrix: Record<string, unknown> = {};
/** One retry when a SIGNED-IN request gets 401: the hosted auth check can fail transiently (network), which the app reports as 401. Retries are recorded. */
const retried: string[] = [];
async function call(page: import("@playwright/test").Page, url: string, method = "GET", data?: unknown) {
  let r = await page.request.fetch(url, { method, data });
  if (r.status() === 401) {
    retried.push(`${method} ${url}`);
    await page.waitForTimeout(1500);
    r = await page.request.fetch(url, { method, data });
  }
  return r;
}

for (const role of ALL_ROLES) {
  test(`${role}: sidebar, pages and APIs follow the role's permissions`, async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "matrix runs once (desktop)");
    const shot = shots("access", role, info);
    const exp = EXPECT[role];
    await loginAs(page, role);
    await page.goto("/dashboard");
    await shot(page, "dashboard-sidebar", { fullPage: false });

    // sidebar
    const nav = page.getByRole("navigation", { name: "Main", exact: true }).first();
    const navSeen: Record<string, boolean> = {};
    for (const [key, p] of Object.entries(PAGES) as [Page, (typeof PAGES)[Page]][]) {
      const link = nav.getByRole("link", { name: p.nav });
      navSeen[key] = (await link.count()) > 0;
      expect(navSeen[key], `${role} sidebar shows ${key}`).toBe(exp.pages.includes(key));
    }

    // pages
    const pageResult: Record<string, string> = {};
    for (const [key, p] of Object.entries(PAGES) as [Page, (typeof PAGES)[Page]][]) {
      // a redirect away (no permission) can abort the first navigation in dev mode: wait for wherever it settles
      await page.goto(p.path).catch(() => undefined);
      await page.waitForLoadState("networkidle").catch(() => undefined);
      const landed = new URL(page.url()).pathname;
      const allowed = exp.pages.includes(key);
      if (allowed) {
        expect(landed, `${role} opens ${p.path}`).toBe(p.path);
        const h1 = page.getByRole("heading", { level: 1 });
        await expect(h1).toBeVisible();
        if (exp.titles?.[key]) await expect(h1).toHaveText(exp.titles[key]!);
        await expect(page.getByText("Something went wrong")).toHaveCount(0);
        pageResult[key] = `opens: ${await h1.innerText()}`;
        await shot(page, `${key}`);
      } else {
        expect(landed, `${role} is turned away from ${p.path}`).not.toBe(p.path);
        pageResult[key] = `redirected to ${landed}`;
      }
    }

    // GET APIs
    const api: Record<string, number> = {};
    const gets: [string, Page][] = [
      ["/api/v1/commissions", "commissions"],
      ["/api/v1/incentives", "incentives"],
      ["/api/v1/payouts", "payouts"],
      ["/api/v1/investors", "investors"],
      ["/api/v1/settings/commission", "rules"],
    ];
    for (const [url, key] of gets) {
      const r = await call(page, url);
      api[`GET ${url}`] = r.status();
      // the Investors API serves the advisor's referrals elsewhere; its list GET follows the module permission
      expect(r.status(), `${role} GET ${url}`).toBe(exp.pages.includes(key) ? 200 : 403);
    }

    // mutation APIs: no action → 403 before the database; action held → reaches the database (404 for a random id)
    const muts: [string, string, unknown, string[]][] = [
      [`/api/v1/payouts/${RANDOM_ID}/verify`, "POST", {}, ["payout.verify"]],
      [`/api/v1/payouts/${RANDOM_ID}/approve`, "POST", {}, ["payout.approve"]],
      [`/api/v1/payouts/${RANDOM_ID}/payable`, "POST", {}, ["payout.pay"]],
      [`/api/v1/payouts/${RANDOM_ID}/paid`, "POST", { paidOn: "2026-11-01", reference: "UTR123456" }, ["payout.pay"]],
      [`/api/v1/payouts/${RANDOM_ID}/reject`, "POST", { reason: "QA probe" }, ["payout.verify", "payout.approve"]],
      [`/api/v1/investments/${RANDOM_ID}/verify`, "POST", { reference: "UTR123456" }, ["investment.verify"]],
    ];
    for (const [url, method, data, need] of muts) {
      const r = await call(page, url, method, data);
      api[`${method} ${url.replace(RANDOM_ID, ":id")}`] = r.status();
      const holds = need.some((a) => exp.actions.includes(a));
      if (holds) expect(r.status(), `${role} ${url}`).toBe(404);
      else expect(r.status(), `${role} ${url}`).toBe(403);
    }
    if (!exp.actions.includes("payout.generate")) {
      const r = await call(page, "/api/v1/payouts", "POST", {});
      api["POST /api/v1/payouts (generate)"] = r.status();
      expect(r.status(), `${role} cannot generate payouts`).toBe(403);
    }
    // settings: only the Super Admin; an invalid value is refused by validation (422) so nothing is saved
    const s = await call(page, "/api/v1/settings/commission/setting", "PUT", { key: "commission.sponsor_investor_pct", value: 150 });
    api["PUT /api/v1/settings/commission/setting (150%)"] = s.status();
    expect(s.status(), `${role} setting PUT`).toBe(role === "superAdmin" ? 422 : 403);
    const rr = await call(page, `/api/v1/settings/commission/ranks/${RANDOM_ID}`, "PUT", { directPct: 101 });
    api["PUT /api/v1/settings/commission/ranks/:id (101%)"] = rr.status();
    expect(rr.status(), `${role} rank PUT`).toBe(role === "superAdmin" ? 422 : 403);

    matrix[role] = { sidebar: navSeen, pages: pageResult, api, transient401Retries: [...retried] };
    retried.length = 0;
    const out = path.join("test-evidence", "commission", "access-matrix.json");
    const prev = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : {};
    fs.writeFileSync(out, JSON.stringify({ ...prev, [role]: matrix[role] }, null, 2));
  });
}

test("anonymous: pages go to login, APIs answer 401", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "once");
  const shot = shots("access", "anonymous", info);
  await page.context().clearCookies();
  for (const [key, p] of Object.entries(PAGES)) {
    await page.goto(p.path);
    expect(new URL(page.url()).pathname).toBe("/login");
    await shot(page, `${key}-redirects-to-login`, { fullPage: false });
  }
  for (const u of ["/api/v1/commissions", "/api/v1/incentives", "/api/v1/payouts", "/api/v1/investors", "/api/v1/settings/commission"]) {
    expect((await page.request.get(u)).status(), u).toBe(401);
  }
  expect((await page.request.post("/api/v1/payouts", { data: {} })).status()).toBe(401);
});
