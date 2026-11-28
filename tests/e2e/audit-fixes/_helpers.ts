import fs from "node:fs";
import path from "node:path";
import { expect, type Page, type TestInfo } from "@playwright/test";

/**
 * Shared real-account helpers for the 2026-11-24 audit-fix evidence suite (docs/AUDIT_2026-11-24_USER_FLOWS.md).
 * Credentials are read at runtime from the git-ignored user_credentials.txt — never copied into code or evidence.
 * Records created by these specs use the prefix ZZ-TEST-AUDIT- so they are recognisable on shared DEV data.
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
export const TEST_PREFIX = "ZZ-TEST-AUDIT-";

function readCreds(): Record<string, string> {
  const f = path.join(process.cwd(), "user_credentials.txt");
  if (!fs.existsSync(f)) return {};
  const out: Record<string, string> = {};
  const txt = fs.readFileSync(f, "utf8");
  for (const m of txt.matchAll(/User ID\s*:\s*(\S+)\r?\n\s*Password\s*:\s*(\S+)/g)) out[m[1]] = m[2];
  return out;
}
const CREDS = readCreds();

/** Log in through the real API (same cookies a user gets). Retries on 429. */
export async function loginAs(page: Page, role: Role) {
  return loginWith(page, ROLES[role], CREDS[ROLES[role]]);
}

/** Log in with an explicit User ID + password (e.g. a temporary password a test just created). */
export async function loginWith(page: Page, userId: string, password: string | undefined) {
  expect(password, `password for ${userId}`).toBeTruthy();
  await page.context().clearCookies();
  let res = await page.request.post("/api/v1/auth/login", { data: { userId, password } });
  for (let i = 0; i < 3 && res.status() === 429; i++) {
    await page.waitForTimeout((Number(res.headers()["retry-after"] ?? 5) + 1) * 1000);
    res = await page.request.post("/api/v1/auth/login", { data: { userId, password } });
  }
  return res;
}

export const EVIDENCE_ROOT = path.join("test-evidence", "audit-fixes");

const slug = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * Full-page screenshot: test-evidence/audit-fixes/<goal>/<role>/<viewport>/<NN>-<step>.png (also attached to the HTML report).
 */
export function shots(goal: string, role: Role | "anonymous" | string, info: TestInfo) {
  const counters = new Map<string, number>();
  return async (page: Page, step: string, opts: { fullPage?: boolean; as?: string } = {}) => {
    const who = slug(opts.as ?? role);
    const n = (counters.get(who) ?? 0) + 1;
    counters.set(who, n);
    const dir = path.join(EVIDENCE_ROOT, goal, who, info.project.name);
    fs.mkdirSync(dir, { recursive: true });
    const name = `${String(n).padStart(2, "0")}-${step.replace(/^\d{2}-/, "")}`;
    const file = path.join(dir, `${name}.png`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.screenshot({ path: file, fullPage: opts.fullPage ?? true });
    await info.attach(`${goal}/${who}/${info.project.name}/${name}`, { path: file, contentType: "image/png" });
  };
}

/** Console errors seen during a test (React DevTools / HMR noise ignored). */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => {
    const t = m.text();
    if (m.type() !== "error" || /Download the React DevTools|\[HMR\]|Fast Refresh/.test(t)) return;
    if (/hydrated but some attributes/.test(t) && /caret-color/.test(t)) return;
    errors.push(t);
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

export const isMobile = (info: TestInfo) => info.project.name === "mobile";

export async function openNav(page: Page, info: TestInfo) {
  if (info.project.name === "desktop") return;
  const btn = page.getByRole("button", { name: /menu|navigation/i }).first();
  if (await btn.isVisible().catch(() => false)) await btn.click();
}

export const RANDOM_ID = "00000000-0000-4000-8000-000000000000";
export const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
