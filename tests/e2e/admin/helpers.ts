import fs from "node:fs";
import path from "node:path";
import { request, expect, type APIRequestContext, type APIResponse } from "@playwright/test";

/**
 * Targets the STAGING / UAT deployment using the accounts in test_credentials.md (read at runtime; no secret is copied into
 * test code). Test-created data is prefixed `ZZ-QA` and cleaned up by deactivation (nothing is hard-deleted).
 */
export const BASE = process.env.STAGING_URL ?? "https://signature-crm-staging.vercel.app";

function readCreds(): Record<string, string> {
  const f = path.join(process.cwd(), "test_credentials.md");
  const out: Record<string, string> = {};
  if (!fs.existsSync(f)) return out;
  const re = /User ID:\s*`([^`]+)`\s+Password:\s*`([^`]+)`/g;
  const txt = fs.readFileSync(f, "utf8");
  let m: RegExpExecArray | null;
  while ((m = re.exec(txt))) out[m[1]] = m[2];
  return out;
}
export const CREDS = readCreds();

/** The BRD user classes (SRS Table 5/9; SPA = Senior Property Advisor) mapped to the UAT accounts. */
export const ROLE_USERS = {
  superAdmin: "uat.superadmin.60",
  salesAdmin: "uat.salesadmin.60",
  advisor: "uat.pa.60",
  spa: "uat.spa.60",
  management: "uat.mgmt.60",
  accounts: "uat.accounts.60",
  customer: "uat.customer.60",
  investor: "uat.investor.60",
} as const;
export type RoleKey = keyof typeof ROLE_USERS;
export const ROLE_KEYS = Object.keys(ROLE_USERS) as RoleKey[];
export const NON_SUPER = ROLE_KEYS.filter((k) => k !== "superAdmin");
export const passOf = (role: RoleKey) => CREDS[ROLE_USERS[role]] ?? "";

export function requirePassword() {
  if (!CREDS[ROLE_USERS.superAdmin]) throw new Error("test_credentials.md not found or has no credentials.");
}

const cache = new Map<string, APIRequestContext>();

export async function anon(): Promise<APIRequestContext> {
  return request.newContext({ baseURL: BASE });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Log in through the real /api/v1/auth/login and return a cookie-holding request context (retries once on the 429 limiter). */
export async function loginCtx(userId: string, password?: string): Promise<{ ctx: APIRequestContext; res: APIResponse }> {
  const pw = password ?? CREDS[userId] ?? "";
  const ctx = await request.newContext({ baseURL: BASE });
  let res = await ctx.post("/api/v1/auth/login", { data: { userId, password: pw } });
  for (let i = 0; i < 3 && res.status() === 429; i++) {
    await sleep((Number(res.headers()["retry-after"] ?? 5) + 1) * 1000);
    res = await ctx.post("/api/v1/auth/login", { data: { userId, password: pw } });
  }
  return { ctx, res };
}

export async function as(role: RoleKey): Promise<APIRequestContext> {
  requirePassword();
  const hit = cache.get(role);
  if (hit) return hit;
  const { ctx, res } = await loginCtx(ROLE_USERS[role]);
  expect(res.status(), `login as ${role}`).toBe(200);
  cache.set(role, ctx);
  return ctx;
}

export async function disposeAll() {
  for (const c of cache.values()) await c.dispose();
  cache.clear();
}

export const uniq = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

export async function body(res: APIResponse) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export async function adminApi(path: string, init?: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; data?: unknown }) {
  const ctx = await as("superAdmin");
  const res = await ctx.fetch(path, { method: init?.method ?? "GET", data: init?.data });
  return { res, json: await body(res) };
}

export async function roleIdByName(name: string): Promise<string> {
  const { json } = await adminApi("/api/v1/roles");
  const r = json.data.roles.find((x: { name: string }) => x.name === name);
  if (!r) throw new Error(`role ${name} not found`);
  return r.id;
}

export async function userByLogin(userId: string) {
  const { json } = await adminApi(`/api/v1/users?q=${encodeURIComponent(userId)}`);
  return json.data.users.find((u: { userId: string }) => u.userId === userId);
}

export const FIXTURE_PASSWORD = "Qa-Fixture-2026x";

/** Create a throw-away user (via the Super Admin API) that has already completed its first-login password change. */
export async function mkUser(roleId: string, opts: { keepTemp?: boolean; tag?: string } = {}) {
  const userId = `zz.qa.${opts.tag ?? "u"}.${uniq()}`.slice(0, 32);
  const temp = "Temp-Fixture-1x";
  const c = await adminApi("/api/v1/users", { method: "POST", data: { userId, fullName: "ZZ-QA fixture", roleId, temporaryPassword: temp } });
  expect(c.res.status(), `create ${userId}`).toBe(201);
  const id: string = c.json.data.id;
  if (opts.keepTemp) return { userId, id, password: temp, ctx: null as APIRequestContext | null };
  const { ctx, res } = await loginCtx(userId, temp);
  expect(res.status()).toBe(200);
  const ch = await ctx.post("/api/v1/auth/change-password", { data: { currentPassword: temp, newPassword: FIXTURE_PASSWORD, confirmPassword: FIXTURE_PASSWORD } });
  expect(ch.status(), "fixture password change").toBe(200);
  return { userId, id, password: FIXTURE_PASSWORD, ctx: ctx as APIRequestContext | null };
}

export async function deactivate(id: string) {
  await adminApi(`/api/v1/users/${id}/status`, { method: "POST", data: { status: "inactive" } });
}

/** A delegated user-admin: its own ZZ-QA role holding settings_users view/add/edit and settings_roles view only. */
export async function mkDelegatedAdmin() {
  const mk = await adminApi("/api/v1/roles", { method: "POST", data: { name: `ZZ-QA Delegate ${uniq()}`, panel: "admin" } });
  expect(mk.res.status()).toBe(201);
  const g = (m: string, v: boolean, a: boolean, e: boolean) => ({ module_key: m, can_view: v, can_add: a, can_edit: e, can_delete: false, data_scope: "all" });
  const put = await adminApi(`/api/v1/roles/${mk.json.data.id}/permissions`, { method: "PUT", data: { grid: [g("settings_users", true, true, true), g("settings_roles", true, false, false)], actions: [] } });
  expect(put.res.status()).toBe(200);
  const u = await mkUser(mk.json.data.id, { tag: "dlg" });
  return { ...u, roleId: mk.json.data.id as string };
}
