import fs from "node:fs";
import path from "node:path";
import { expect, type Page, type TestInfo } from "@playwright/test";

/**
 * Real-account helpers for the commission evidence suite. Credentials are read at runtime from user_credentials.txt (never copied into code or
 * evidence). Login goes through the real /api/v1/auth/login, so the browser context holds the same cookies a user gets.
 */
export const ROLES = {
  superAdmin: "uat.superadmin",
  management: "uat.mgmt",
  accounts: "uat.accounts",
  salesAdmin: "uat.salesadmin",
  advisor: "uat.pa",
  spa: "uat.spa",
  customer: "uat.customer",
  investor: "uat.investor",
} as const;
export type Role = keyof typeof ROLES;
export const ALL_ROLES = Object.keys(ROLES) as Role[];

function readCreds(): Record<string, string> {
  const f = path.join(process.cwd(), "user_credentials.txt");
  if (!fs.existsSync(f)) return {};
  const out: Record<string, string> = {};
  const txt = fs.readFileSync(f, "utf8");
  for (const m of txt.matchAll(/User ID\s*:\s*(\S+)\r?\n\s*Password\s*:\s*(\S+)/g)) out[m[1]] = m[2];
  return out;
}
const CREDS = readCreds();

export async function loginAs(page: Page, role: Role) {
  const userId = ROLES[role];
  expect(CREDS[userId], `password for ${userId} in user_credentials.txt`).toBeTruthy();
  await page.context().clearCookies();
  let res = await page.request.post("/api/v1/auth/login", { data: { userId, password: CREDS[userId] } });
  for (let i = 0; i < 3 && res.status() === 429; i++) {
    await page.waitForTimeout((Number(res.headers()["retry-after"] ?? 5) + 1) * 1000);
    res = await page.request.post("/api/v1/auth/login", { data: { userId, password: CREDS[userId] } });
  }
  expect(res.status(), `login ${role}`).toBe(200);
}

export const EVIDENCE_ROOT = path.join("test-evidence", "commission");

/** Screen folders, in menu order: every screenshot lives under one of these. */
export const MODULES = {
  access: "00-access-matrix",
  statement: "01-commission-statement",
  incentives: "02-incentives",
  payouts: "03-payouts",
  payoutDetail: "04-payout-detail",
  investors: "05-investors",
  rules: "06-commission-rules",
} as const;
export type Module = keyof typeof MODULES;

/** superAdmin → super-admin (folder name). */
const slug = (role: Role | "anonymous") => role.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * Full-page screenshot, one hierarchy for the whole suite:
 *   test-evidence/commission/<NN-screen>/<role>/<viewport>/<NN>-<step>.png
 * Numbering is per screen + role + viewport, so each folder reads as the journey in order. A test that switches user passes `{ as: role }`.
 * Every capture is also attached to the HTML report under the same path.
 */
export function shots(module: Module, role: Role | "anonymous", info: TestInfo) {
  const counters = new Map<string, number>();
  return async (page: Page, step: string, opts: { fullPage?: boolean; as?: Role } = {}) => {
    const who = slug(opts.as ?? role);
    const n = (counters.get(who) ?? 0) + 1;
    counters.set(who, n);
    const dir = path.join(EVIDENCE_ROOT, MODULES[module], who, info.project.name);
    fs.mkdirSync(dir, { recursive: true });
    const name = `${String(n).padStart(2, "0")}-${step.replace(/^\d{2}-/, "")}`;
    const file = path.join(dir, `${name}.png`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.screenshot({ path: file, fullPage: opts.fullPage ?? true });
    await info.attach(`${MODULES[module]}/${who}/${info.project.name}/${name}`, { path: file, contentType: "image/png" });
  };
}

/** Collects console errors and every /api/v1 request the browser makes (list pages are server-rendered: they should make none). */
export function watch(page: Page) {
  const errors: string[] = [];
  const api: string[] = [];
  page.on("console", (m) => {
    const t = m.text();
    if (m.type() !== "error" || /Download the React DevTools|\[HMR\]|Fast Refresh/.test(t)) return;
    // Playwright's screenshot injects caret-color: transparent into inputs; a capture taken during hydration then reports a "mismatch" that is
    // the test tool's own attribute, not the app's. Only that exact case is ignored; any other hydration difference still fails.
    if (/hydrated but some attributes/.test(t) && /caret-color/.test(t)) return;
    errors.push(t);
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/api/v1/")) api.push(`${r.method()} ${u.pathname}`);
  });
  return { errors, api };
}

/** Background calls the app shell itself makes on every page (session heartbeat, notification bell): not caused by the page under test. */
export const SHELL_CALLS = /\/api\/v1\/(auth\/heartbeat|auth\/me|notifications)/;

export const isMobile = (info: TestInfo) => info.project.name === "mobile";

/** Open the sidebar on narrow screens so the nav can be captured. */
export async function openNav(page: Page, info: TestInfo) {
  if (info.project.name === "desktop") return;
  const btn = page.getByRole("button", { name: /menu|navigation/i }).first();
  if (await btn.isVisible().catch(() => false)) await btn.click();
}

/** Submit a GET filter form (the "Filter" button) and wait for the new URL. */
export async function applyFilters(page: Page) {
  await Promise.all([page.waitForURL(/\?/), page.getByRole("button", { name: "Filter", exact: true }).click()]);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

export const rows = (page: Page, testId: string) => page.getByTestId(testId);
export const RANDOM_ID = "00000000-0000-4000-8000-000000000000";
