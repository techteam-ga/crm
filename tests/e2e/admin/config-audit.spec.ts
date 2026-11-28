import { test, expect } from "@playwright/test";
import { adminApi, as, loginCtx, requirePassword, roleIdByName, uniq } from "./helpers";

const MASTER_TYPES = ["payment_mode", "payment_type", "customer_source", "document_type"];

test.describe("Masters (FR-SET-008)", () => {
  test.beforeAll(requirePassword);

  test("master types list covers the BRD masters; ranks endpoint returns the 9-rank ladder", async () => {
    const t = await adminApi("/api/v1/masters");
    expect(t.res.status()).toBe(200);
    const keys = JSON.stringify(t.json);
    for (const k of MASTER_TYPES) expect(keys, k).toContain(k);
    const r = await adminApi("/api/v1/masters/ranks");
    expect(r.res.status()).toBe(200);
    const ranks = r.json.data.ranks ?? r.json.data.items ?? r.json.data;
    expect(ranks.length).toBe(9);
  });

  for (const type of MASTER_TYPES) {
    test(`${type}: add / edit / duplicate / validation / deactivate / reactivate; no DELETE`, async () => {
      const label = `ZZ-TEST ${uniq()}`;
      const add = await adminApi(`/api/v1/masters/${type}`, { method: "POST", data: { label } });
      expect(add.res.status()).toBe(201);
      const id = add.json.data.id;
      expect([409, 422]).toContain((await adminApi(`/api/v1/masters/${type}`, { method: "POST", data: { label: label.toLowerCase() } })).res.status());
      expect((await adminApi(`/api/v1/masters/${type}`, { method: "POST", data: { label: "" } })).res.status()).toBe(422);
      expect((await adminApi(`/api/v1/masters/${type}`, { method: "POST", data: { label: "x".repeat(81) } })).res.status()).toBe(422);
      expect((await adminApi(`/api/v1/masters/${type}`, { method: "POST", data: { label: "ok", sortOrder: -1 } })).res.status()).toBe(422);
      expect((await adminApi(`/api/v1/masters/${type}/${id}`, { method: "PATCH", data: { label: `${label} v2` } })).res.status()).toBe(200);
      expect((await adminApi(`/api/v1/masters/${type}/${id}`, { method: "PATCH", data: {} })).res.status()).toBe(422);
      expect((await adminApi(`/api/v1/masters/${type}/${id}`, { method: "PATCH", data: { isActive: false } })).res.status()).toBe(200);
      const items = (await adminApi(`/api/v1/masters/${type}`)).json.data.items;
      expect(items.find((i: { id: string }) => i.id === id)).toBeTruthy(); // history kept
      expect((await adminApi(`/api/v1/masters/${type}/${id}`, { method: "DELETE" })).res.status()).toBe(405);
      expect((await adminApi(`/api/v1/masters/${type}/${id}`, { method: "PATCH", data: { isActive: true } })).res.status()).toBe(200);
      await adminApi(`/api/v1/masters/${type}/${id}`, { method: "PATCH", data: { isActive: false } });
    });
  }

  test("unknown master type and malformed id are 404/4xx, never 500", async () => {
    expect((await adminApi("/api/v1/masters/no_such_type")).res.status()).toBeLessThan(500);
    expect((await adminApi("/api/v1/masters/BAD%20TYPE")).res.status()).toBe(404);
    expect((await adminApi("/api/v1/masters/payment_mode/not-a-uuid", { method: "PATCH", data: { label: "x" } })).res.status()).toBe(404);
  });

  test("an in-use master (e.g. a customer source linked to customers) can only be deactivated, history kept", async () => {
    const items = (await adminApi("/api/v1/masters/customer_source")).json.data.items;
    expect(items.length).toBeGreaterThan(0);
    for (const i of items) expect((await adminApi(`/api/v1/masters/customer_source/${i.id}`, { method: "DELETE" })).res.status()).toBe(405);
  });

  test("Table 9: only Super Admin manages masters; other base roles are refused on read AND write", async () => {
    for (const role of ["management", "accounts", "salesAdmin", "advisor", "spa", "customer", "investor"] as const) {
      const c = await as(role);
      expect((await c.get("/api/v1/masters")).status(), role).toBe(403);
      expect((await c.get("/api/v1/masters/payment_mode")).status(), role).toBe(403);
      expect((await c.post("/api/v1/masters/payment_mode", { data: { label: "ZZ-TEST hack" } })).status(), role).toBe(403);
    }
  });
});

test.describe("Security & gateway settings (FR-AUT-005/006, FR-SET-007)", () => {
  test.beforeAll(requirePassword);
  const good = { sessionTimeoutMinutes: 30, maxFailedLogins: 5, lockoutMinutes: 15, passwordMinLength: 8, lockoutConfirmed: false };

  test("security settings: read, bounds validated server-side, update round-trips and is audited; restored after", async () => {
    const before = (await adminApi("/api/v1/settings/security")).json.data;
    const put = (d: object) => adminApi("/api/v1/settings/security", { method: "PUT", data: d });
    for (const bad of [{ ...good, sessionTimeoutMinutes: 1 }, { ...good, sessionTimeoutMinutes: 9999 }, { ...good, maxFailedLogins: 2 }, { ...good, maxFailedLogins: 21 }, { ...good, lockoutMinutes: 0 }, { ...good, passwordMinLength: 7 }, { ...good, passwordMinLength: 65 }, { ...good, sessionTimeoutMinutes: "30" }, { ...good, maxFailedLogins: 5.5 }, {}]) {
      expect((await put(bad)).res.status(), JSON.stringify(bad)).toBe(422);
    }
    expect((await put({ ...good, sessionTimeoutMinutes: 45 })).res.status()).toBe(200);
    expect(JSON.stringify((await adminApi("/api/v1/settings/security")).json)).toContain("45");
    const log = await adminApi("/api/v1/audit-logs?action=settings");
    expect(log.res.status()).toBe(200);
    expect(JSON.stringify(log.json).toLowerCase()).toContain("security");
    expect((await put({ ...good, sessionTimeoutMinutes: before.sessionTimeoutMinutes ?? 30, maxFailedLogins: before.maxFailedLogins ?? 5, lockoutMinutes: before.lockoutMinutes ?? 15, passwordMinLength: before.passwordMinLength ?? 8 })).res.status()).toBe(200);
  });

  test("raising passwordMinLength is enforced on the next password change", async () => {
    const put = (n: number) => adminApi("/api/v1/settings/security", { method: "PUT", data: { ...good, passwordMinLength: n } });
    const accounts = await roleIdByName("Accounts");
    const id = `zz.pl.${uniq()}`.slice(0, 32);
    const c = await adminApi("/api/v1/users", { method: "POST", data: { userId: id, fullName: "ZZ-TEST pl", roleId: accounts, temporaryPassword: "Start-pass-1" } });
    await put(12);
    try {
      const l = await loginCtx(id, "Start-pass-1");
      const r = await l.ctx.post("/api/v1/auth/change-password", { data: { currentPassword: "Start-pass-1", newPassword: "Abcdef-12", confirmPassword: "Abcdef-12" } });
      expect([400, 422], "9-char password must fail with min length 12").toContain(r.status());
    } finally {
      await put(8);
      await adminApi(`/api/v1/users/${c.json.data.id}/status`, { method: "POST", data: { status: "inactive" } });
    }
  });

  test("gateway settings: Super Admin only, response never carries a credential, invalid mode rejected", async () => {
    const g = await adminApi("/api/v1/settings/gateway");
    expect(g.res.status()).toBe(200);
    const txt = JSON.stringify(g.json).toLowerCase();
    for (const bad of ["key_secret", "secret\":\"", "rzp_", "webhook_secret\":\""]) expect(txt).not.toContain(bad);
    expect((await adminApi("/api/v1/settings/gateway", { method: "PUT", data: { enabled: true, mode: "banana" } })).res.status()).toBe(422);
    for (const role of ["management", "accounts", "salesAdmin", "advisor", "spa", "customer", "investor"] as const) {
      const c = await as(role);
      expect((await c.get("/api/v1/settings/gateway")).status(), role).toBe(403);
      expect((await c.get("/api/v1/settings/security")).status(), role).toBe(403);
      expect((await c.put("/api/v1/settings/security", { data: good })).status(), role).toBe(403);
      expect((await c.put("/api/v1/settings/gateway", { data: { enabled: true, mode: "live" } })).status(), role).toBe(403);
    }
  });
});

test.describe("Audit log (FR-AUT-007, SEC-09)", () => {
  test.beforeAll(requirePassword);

  test("login success/failure, logout and admin mutations are recorded with actor, action and outcome", async () => {
    const accounts = await roleIdByName("Accounts");
    const id = `zz.a.${uniq()}`.slice(0, 32);
    const c = await adminApi("/api/v1/users", { method: "POST", data: { userId: id, fullName: "ZZ-TEST audit", roleId: accounts, temporaryPassword: "Start-pass-1" } });
    const bad = await loginCtx(id, "Wrong-pass-9");
    expect(bad.res.status()).toBe(401);
    const ok = await loginCtx(id, "Start-pass-1");
    await ok.ctx.post("/api/v1/auth/logout");
    await adminApi(`/api/v1/users/${c.json.data.id}/status`, { method: "POST", data: { status: "inactive" } });
    const rows: { action: string; actor_login: string; outcome: string; occurred_at: string }[] = (await adminApi(`/api/v1/audit-logs?actor=${id}`)).json.data.rows;
    const actions = rows.map((r) => `${r.action}:${r.outcome}`).join(" ");
    expect(actions).toMatch(/login/i);
    expect(rows.some((r) => r.outcome === "failure")).toBe(true);
    expect(rows.some((r) => r.outcome === "success")).toBe(true);
    expect(actions).toMatch(/logout/i);
    const created = (await adminApi(`/api/v1/audit-logs?action=user`)).json.data.rows;
    expect(JSON.stringify(created)).toContain(id);
    for (const r of rows) expect(Date.parse(r.occurred_at)).not.toBeNaN();
  });

  test("role create + permission change + master change appear in the audit log", async () => {
    const name = `ZZ-TEST AuditRole ${uniq()}`;
    const mk = await adminApi("/api/v1/roles", { method: "POST", data: { name, panel: "admin" } });
    await adminApi(`/api/v1/roles/${mk.json.data.id}/permissions`, { method: "PUT", data: { grid: [{ module_key: "plots", can_view: true, can_add: false, can_edit: false, can_delete: false, data_scope: "all" }], actions: [] } });
    const lbl = `ZZ-TEST M ${uniq()}`;
    await adminApi("/api/v1/masters/payment_mode", { method: "POST", data: { label: lbl } });
    const all = JSON.stringify((await adminApi("/api/v1/audit-logs")).json.data.rows);
    expect(all).toContain(name);
    expect(all).toContain(lbl);
    expect(all.toLowerCase()).toMatch(/permission/);
    await adminApi(`/api/v1/roles/${mk.json.data.id}`, { method: "PATCH", data: { isActive: false } });
  });

  test("no password, token, cookie or key ever appears in any audit row", async () => {
    const rows = (await adminApi("/api/v1/audit-logs?page=1")).json.data.rows;
    const blob = JSON.stringify(rows).toLowerCase();
    for (const bad of ["temporarypassword", "\"password\"", "access_token", "refresh_token", "service_role", "sb-", "bearer "]) expect(blob, bad).not.toContain(bad);
  });

  test("filters and paging validated; abusive query params never 500", async () => {
    for (const q of ["page=0", "page=abc", "page=99999", "outcome=maybe", "from=garbage", "action=%27%3B%20drop%20table%20audit_logs%3B--", "actor=%25%25%25"]) {
      expect((await adminApi(`/api/v1/audit-logs?${q}`)).res.status(), q).toBeLessThan(500);
    }
    expect((await adminApi("/api/v1/audit-logs?outcome=failure")).json.data.rows.every((r: { outcome: string }) => r.outcome === "failure")).toBe(true);
  });

  test("append-only: no write verbs exist on the API", async () => {
    for (const m of ["POST", "PUT", "PATCH", "DELETE"] as const) expect((await adminApi("/api/v1/audit-logs", { method: m, data: {} })).res.status(), m).toBe(405);
  });

  test("Table 9: only Super Admin (settings_audit_log.view) can read the audit log", async () => {
    for (const role of ["management", "accounts", "salesAdmin", "advisor", "spa", "customer", "investor"] as const) {
      expect((await (await as(role)).get("/api/v1/audit-logs")).status(), role).toBe(403);
    }
  });
});
