import fs from "node:fs";
import path from "node:path";
import { expect, request, test, type Page, type TestInfo } from "@playwright/test";

/**
 * Sales Team module (Associates, Team Tree, Sponsor Code & Join, Sales, Rank & Promotion) — real-stack UI + security evidence.
 * Roles: Super Admin (all scope), SPA (own + downline), PA, Customer (no access), anonymous.
 * Demo branch (scripts/seed-sales-team-demo.mjs): Aarav Sharma (CBP) → Rahul Mehta (TM) → Sneha Reddy (SPA) → Karan Singh / Pooja Iyer (PA).
 * Screenshots: test-evidence/sales-team/<viewport>/<NN>-<screen>-<role>-<state>.png
 */

const CREDS: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  const f = path.join(process.cwd(), "user_credentials.txt");
  if (!fs.existsSync(f)) return out;
  for (const m of fs.readFileSync(f, "utf8").matchAll(/User ID\s*:\s*(\S+)\s+Password\s*:\s*(\S+)/g))
    out[m[1]] = m[2];
  return out;
})();
const USERS = {
  superadmin: "uat.superadmin",
  spa: "uat.spa",
  pa: "uat.pa",
  customer: "uat.customer",
} as const;
type Role = keyof typeof USERS;

test.beforeAll(() => {
  if (!CREDS[USERS.superadmin]) throw new Error("user_credentials.txt is missing or has no uat.superadmin.");
});

async function login(page: Page, role: Role) {
  const res = await page.request.post("/api/v1/auth/login", {
    data: { userId: USERS[role], password: CREDS[USERS[role]] },
    timeout: 180_000,
  });
  expect(res.status(), `login ${role}`).toBe(200);
}

async function apiAs(role: Role | "anon", baseURL: string) {
  const ctx = await request.newContext({ baseURL, timeout: 180_000 });
  if (role !== "anon") {
    const res = await ctx.post("/api/v1/auth/login", {
      data: { userId: USERS[role], password: CREDS[USERS[role]] },
    });
    expect(res.status(), `login ${role}`).toBe(200);
  }
  return ctx;
}

/** Full-page screenshot with a stable, descriptive name; the Next dev indicator is hidden so it never covers content. */
async function shot(page: Page, info: TestInfo, name: string) {
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }).catch(() => {});
  const file = path.join("test-evidence", "sales-team", info.project.name, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  await info.attach(name, { path: file, contentType: "image/png" });
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(over, "no horizontal page scroll").toBeLessThanOrEqual(1);
}

async function open(page: Page, url: string) {
  const res = await page.goto(url);
  expect(res?.status(), `${url} status`).toBe(200);
  await expect(page.locator("h1")).toBeVisible();
  // a server error renders the error boundary instead of the page
  await expect(page.getByText(/something went wrong/i)).toHaveCount(0);
  await noHorizontalScroll(page);
}

const isDesktop = (info: TestInfo) => info.project.name === "desktop-1280";

test("01 Sidebar: each Sales Team item has its own icon", async ({ page }, info) => {
  test.skip(!isDesktop(info), "the sidebar is a drawer below desktop width");
  await login(page, "superadmin");
  await open(page, "/associates");
  const group = ["Associates", "Team Tree", "Sponsor Code & Join", "Sales", "Rank & Promotion"];
  const icons: string[] = [];
  for (const label of group) {
    const link = page.getByRole("link", { name: label, exact: true }).first();
    await expect(link).toBeVisible();
    icons.push(await link.locator("svg").first().evaluate((s) => s.innerHTML));
  }
  expect(new Set(icons).size, "distinct icons").toBe(group.length);
  await page.getByRole("link", { name: "Associates", exact: true }).first().scrollIntoViewIfNeeded();
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  const file = path.join("test-evidence", "sales-team", info.project.name, "01-sidebar-sales-team-icons.png");
  await page.locator("aside").first().screenshot({ path: file });
});

test("02 Associates directory: loads (no PGRST200), sponsor column, filters, pagination, cards", async ({
  page,
}, info) => {
  await login(page, "superadmin");
  await open(page, "/associates");
  await expect(page.getByTestId("associate-row").first()).toBeVisible();
  await shot(page, info, "02a-associates-superadmin-table");

  // search → the sponsor resolved through the batched lookup (was the failing self-embed)
  await page.locator("#as-q").fill("Rahul Mehta");
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page).toHaveURL(/q=Rahul/);
  const row = page.getByTestId("associate-row").filter({ hasText: "Rahul Mehta" });
  await expect(row).toHaveCount(1);
  if (isDesktop(info)) await expect(row.getByTestId("associate-sponsor")).toHaveText("Aarav Sharma");
  await shot(page, info, "02b-associates-superadmin-search-sponsor");

  // rank filter + reset
  await page.goto("/associates");
  await page.locator("#as-rank").selectOption({ label: "SPA — Senior Property Advisor" }).catch(async () => {
    const opts = await page.locator("#as-rank option").allTextContents();
    await page.locator("#as-rank").selectOption({ label: opts.find((o) => o.startsWith("SPA"))! });
  });
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page).toHaveURL(/rank=/);
  for (const badge of await page.getByTestId("associate-row").locator("td:nth-child(3)").allTextContents())
    expect(badge).toContain("SPA");
  await shot(page, info, "02c-associates-superadmin-filter-rank");

  // pagination
  await page.goto("/associates");
  await page.getByRole("link", { name: /Next/ }).first().click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByTestId("associate-row").first()).toBeVisible();
  await expect(page.getByText(/Showing 26–/)).toBeVisible();
  await shot(page, info, "02d-associates-superadmin-page-2");

  // card layout
  await page.getByTestId("view-cards").click();
  await expect(page.getByTestId("associate-card").first()).toBeVisible();
  await noHorizontalScroll(page);
  await shot(page, info, "02e-associates-superadmin-cards");
});

test("03 Associate profile shows the sponsor and downline", async ({ page }, info) => {
  await login(page, "superadmin");
  await open(page, "/associates?q=Sneha+Reddy");
  await page
    .getByTestId("associate-row")
    .filter({ hasText: "Sneha Reddy" })
    .getByRole("link", { name: "Sneha Reddy", exact: true })
    .click();
  await page.waitForURL(/\/associates\/[0-9a-f-]{36}/, { timeout: 120_000 });
  await expect(page.locator("h1")).toHaveText("Sneha Reddy", { timeout: 60_000 });
  await expect(page.getByText("Rahul Mehta").first()).toBeVisible();
  await noHorizontalScroll(page);
  await shot(page, info, "03-associate-profile-superadmin-sneha-reddy");
});

test("04 Add Associate: name keeps letters only, mobile keeps 10 digits and is validated", async ({
  page,
}, info) => {
  await login(page, "superadmin");
  await open(page, "/associates?new=1");
  const name = page.locator("#af-name");
  await expect(name).toBeVisible();
  await name.fill("Ravi123 Kumar");
  await expect(name).toHaveValue("Ravi Kumar");
  const mobile = page.locator("#af-mobile");
  await mobile.fill("98ab765");
  await expect(mobile).toHaveValue("98765");
  await mobile.blur();
  await expect(page.getByText(/valid 10-digit mobile/i)).toBeVisible();
  await mobile.fill("+91 98765 43210");
  await expect(mobile).toHaveValue("9876543210");
  await mobile.fill("1234567890");
  await mobile.blur();
  await expect(page.getByText(/valid 10-digit mobile/i)).toBeVisible();
  await shot(page, info, "04-associates-add-form-validation-errors");
  await page.keyboard.press("Escape");
});

test("05 Team Tree: search keeps the upline path; direct downline count is labelled", async ({
  page,
}, info) => {
  await login(page, "superadmin");
  await open(page, "/team");
  await expect(page.getByTestId("tree-node").first()).toBeVisible();
  await shot(page, info, "05a-team-tree-superadmin");
  await page.locator("#tt-q").fill("Sneha");
  await expect(page.getByRole("link", { name: "Sneha Reddy", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Rahul Mehta", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Aarav Sharma", exact: true })).toBeVisible();
  await expect(page.getByTestId("tree-direct-count").first()).toContainText("direct");
  await shot(page, info, "05b-team-tree-superadmin-search-sneha");
});

test("06 Team Tree for an SPA shows only own + downline", async ({ page }, info) => {
  await login(page, "spa");
  await open(page, "/team");
  await expect(page.locator("h1")).toHaveText("My Team");
  await expect(page.getByRole("link", { name: "Aarav Sharma", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Rahul Mehta", exact: true })).toHaveCount(0);
  await shot(page, info, "06-team-tree-spa-own-downline");
});

test("07 Sponsor Code & Join: SPA sees code + share; staff without a profile sees a short note", async ({
  page,
}, info) => {
  await login(page, "spa");
  await open(page, "/team/sponsor");
  await expect(page.getByTestId("my-sponsor-code")).toHaveText(/^SP-[0-9A-F]{8}$/);
  await expect(page.getByRole("button", { name: "Copy Code" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Open the Join Form/ })).toBeVisible();
  await shot(page, info, "07a-sponsor-code-spa");

  await page.context().clearCookies();
  await login(page, "superadmin");
  await open(page, "/team/sponsor");
  await expect(page.getByTestId("no-profile")).toHaveText("Your login is not linked to an associate profile.");
  await shot(page, info, "07b-sponsor-code-superadmin-pending-requests");
});

test("08 Sales: tabs, totals, CSV export via API, invalid date range is rejected", async ({
  page,
}, info) => {
  await login(page, "superadmin");
  await open(page, "/sales");
  await expect(page.getByTestId("sales-count")).toBeVisible();
  await expect(page.getByTestId("sales-row").first()).toBeVisible();
  await shot(page, info, "08a-sales-superadmin-by-individual");
  for (const [tab, key] of [
    ["By team", "team"],
    ["By rank", "rank"],
    ["By project", "project"],
  ] as const) {
    await page.getByRole("link", { name: tab }).click();
    await expect(page).toHaveURL(new RegExp(`view=${key}`));
    await noHorizontalScroll(page);
  }
  await shot(page, info, "08b-sales-superadmin-by-project");

  const href = await page.getByTestId("sales-export-csv").getAttribute("href");
  expect(href).toMatch(/^\/api\/v1\/sales\?.*format=csv/);
  const csv = await page.request.get(href!, { timeout: 180_000 });
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("text/csv");

  await open(page, "/sales?view=individual&from=2026-10-10&to=2026-01-01");
  await expect(page.getByTestId("sales-filter-error")).toContainText("From date must be on or before");
  await shot(page, info, "08c-sales-superadmin-invalid-date-range");
});

test("09 Rank & Promotion: staff picks an associate; SPA sees own target", async ({ page }, info) => {
  await login(page, "superadmin");
  await open(page, "/career");
  await expect(page.getByTestId("no-progress")).toHaveText("Select an associate to see their target progress.");
  await shot(page, info, "09a-rank-promotion-superadmin-select");
  const opt = await page.locator("#ca-assoc option", { hasText: "Sneha Reddy" }).getAttribute("value");
  await page.locator("#ca-assoc").selectOption(opt!);
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page.getByTestId("target-progress")).toBeVisible();
  await expect(page.getByTestId("criteria")).toBeVisible();
  await shot(page, info, "09b-rank-promotion-superadmin-sneha-progress");

  await page.context().clearCookies();
  await login(page, "spa");
  await open(page, "/career");
  await expect(page.locator("h1")).toHaveText("My Target & Rank");
  await expect(page.getByTestId("target-progress")).toBeVisible();
  await shot(page, info, "09c-rank-promotion-spa-own-target");
});

test("10 Security & data isolation (API): 401 / 403 / 404 / 422 per role", async ({ baseURL }, info) => {
  test.skip(!isDesktop(info), "API checks are viewport-independent; run once");
  const sa = await apiAs("superadmin", baseURL!);
  const rahul = (await (await sa.get("/api/v1/associates?q=Rahul%20Mehta")).json()).data.associates[0];
  expect(rahul?.fullName).toBe("Rahul Mehta");

  const anon = await apiAs("anon", baseURL!);
  for (const p of ["/api/v1/associates", "/api/v1/associates/tree", "/api/v1/sales", "/api/v1/promotions"])
    expect((await anon.get(p)).status(), `anon ${p}`).toBe(401);

  const customer = await apiAs("customer", baseURL!);
  for (const p of ["/api/v1/associates", "/api/v1/associates/tree", "/api/v1/sales"])
    expect((await customer.get(p)).status(), `customer ${p}`).toBe(403);

  const spa = await apiAs("spa", baseURL!);
  // an associate outside the SPA's downline is invisible: 404, never data
  expect((await spa.get(`/api/v1/associates/${rahul.id}`)).status()).toBe(404);
  expect((await spa.get(`/api/v1/associates/${rahul.id}/target-progress`)).status()).toBe(404);
  const tree = (await (await spa.get("/api/v1/associates/tree")).json()).data;
  const ids: string[] = [];
  const walk = (n: { id: string; children: unknown[] }) => {
    ids.push(n.id);
    (n.children as { id: string; children: unknown[] }[]).forEach(walk);
  };
  tree.roots.forEach(walk);
  expect(ids).not.toContain(rahul.id);
  const spaList = (await (await spa.get("/api/v1/associates?q=Rahul%20Mehta")).json()).data;
  expect(spaList.total, "directory search cannot reveal an outside associate").toBe(0);
  // an advisor cannot add associates
  expect(
    (
      await spa.post("/api/v1/associates", {
        data: { fullName: "Blocked Person", rankId: rahul.rank.id, joiningDate: "2026-01-01", idempotencyKey: crypto.randomUUID() },
      })
    ).status(),
  ).toBe(403);

  // server-side validation: digits in a name, a 9-digit mobile, a future joining date
  const bad = await sa.post("/api/v1/associates", {
    data: {
      fullName: "R4hul",
      rankId: rahul.rank.id,
      joiningDate: "2099-01-01",
      mobile: "981100010",
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(bad.status()).toBe(422);
  const fields = (await bad.json()).error.fields;
  expect(Object.keys(fields)).toEqual(expect.arrayContaining(["fullName", "mobile", "joiningDate"]));
  // unknown fields are refused (strict schema): a client cannot set the code or status
  const extra = await sa.post("/api/v1/associates", {
    data: { fullName: "Valid Name", rankId: rahul.rank.id, joiningDate: "2026-01-01", status: "inactive", idempotencyKey: crypto.randomUUID() },
  });
  expect(extra.status()).toBe(422);
  // sales filter validation and a malformed id
  expect((await sa.get("/api/v1/sales?from=2026-10-10&to=2026-01-01")).status()).toBe(422);
  expect((await sa.get("/api/v1/associates/not-a-uuid")).status()).toBeGreaterThanOrEqual(400);

  fs.mkdirSync(path.join("test-evidence", "sales-team"), { recursive: true });
  fs.writeFileSync(
    path.join("test-evidence", "sales-team", "10-security-api-checks.txt"),
    [
      "anon  GET associates / tree / sales / promotions -> 401",
      "customer GET associates / tree / sales -> 403",
      "spa GET outside associate (Rahul Mehta) -> 404; target-progress -> 404; tree excludes it; directory search total 0",
      "spa POST /associates -> 403",
      "superadmin POST invalid associate -> 422 (fullName, mobile, joiningDate); unknown field -> 422",
      "GET /sales from>to -> 422",
    ].join("\n"),
  );
  for (const c of [sa, anon, customer, spa]) await c.dispose();
});

test("11 Property Advisor: own profile + own team only", async ({ page }, info) => {
  await login(page, "pa");
  await open(page, "/associates");
  await expect(page.locator("h1")).toBeVisible();
  const rows = page.getByTestId("associate-row");
  expect(await rows.count()).toBeLessThanOrEqual(25);
  await expect(page.getByText("Aarav Sharma")).toHaveCount(0);
  await shot(page, info, "11a-associates-pa-own-scope");
  await open(page, "/sales");
  await shot(page, info, "11b-sales-pa-my-sales");
});
