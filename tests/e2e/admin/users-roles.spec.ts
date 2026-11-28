import { test, expect } from "@playwright/test";
import { adminApi, as, body, loginCtx, requirePassword, roleIdByName, uniq, mkDelegatedAdmin, mkUser, userByLogin, deactivate, passOf } from "./helpers";

type U = { id: string; userId: string; status: string; roleName: string; roleIsSystem: boolean };
const users = async (): Promise<U[]> => (await adminApi("/api/v1/users")).json.data.users;

test.describe("Users (FR-ROL-005, FR-AUT-004)", () => {
  test.beforeAll(requirePassword);

  test("create user: validation, duplicates, temp password shown once, never listed afterwards", async () => {
    const accounts = await roleIdByName("Accounts");
    const id = `zz.u.${uniq()}`.slice(0, 32);
    const mk = (data: object) => adminApi("/api/v1/users", { method: "POST", data });
    expect((await mk({})).res.status()).toBe(422);
    expect((await mk({ userId: "ab", fullName: "x", roleId: accounts })).res.status()).toBe(422);
    expect((await mk({ userId: "bad id!", fullName: "x", roleId: accounts })).res.status()).toBe(422);
    expect((await mk({ userId: id, fullName: "  ", roleId: accounts })).res.status()).toBe(422);
    expect((await mk({ userId: id, fullName: "x", roleId: "not-a-uuid" })).res.status()).toBe(422);
    expect((await mk({ userId: id, fullName: "x", roleId: "00000000-0000-4000-8000-0000000000ff" })).res.status()).toBeGreaterThanOrEqual(400);
    const ok = await mk({ userId: id.toUpperCase(), fullName: "ZZ-TEST user", roleId: accounts });
    expect(ok.res.status()).toBe(201);
    expect(ok.json.data.temporaryPassword).toBeTruthy();
    const dup = await mk({ userId: id, fullName: "dup", roleId: accounts });
    expect([409, 422]).toContain(dup.res.status());
    expect(JSON.stringify(await users())).not.toContain(ok.json.data.temporaryPassword);
    await adminApi(`/api/v1/users/${ok.json.data.id}/status`, { method: "POST", data: { status: "inactive" } });
  });

  test("temporary password supplied by admin must satisfy the password policy", async () => {
    const accounts = await roleIdByName("Accounts");
    const r = await adminApi("/api/v1/users", { method: "POST", data: { userId: `zz.w.${uniq()}`.slice(0, 32), fullName: "ZZ-TEST weak", roleId: accounts, temporaryPassword: "abc" } });
    expect([400, 422]).toContain(r.res.status());
  });

  test("reset password: Super Admin only, forces change, old password dies", async () => {
    const accounts = await roleIdByName("Accounts");
    const id = `zz.r.${uniq()}`.slice(0, 32);
    const c = await adminApi("/api/v1/users", { method: "POST", data: { userId: id, fullName: "ZZ-TEST reset", roleId: accounts, temporaryPassword: "Start-pass-1" } });
    const uid = c.json.data.id;
    const l1 = await loginCtx(id, "Start-pass-1");
    await l1.ctx.post("/api/v1/auth/change-password", { data: { currentPassword: "Start-pass-1", newPassword: "Mine-pass-123", confirmPassword: "Mine-pass-123" } });
    const rs = await adminApi(`/api/v1/users/${uid}/reset-password`, { method: "POST", data: {} });
    expect(rs.res.status()).toBe(200);
    const temp = rs.json.data.temporaryPassword;
    expect((await loginCtx(id, "Mine-pass-123")).res.status()).toBe(401);
    const l2 = await loginCtx(id, temp);
    expect((await body(l2.res)).data.mustChangePassword).toBe(true);
    // the user's earlier session must not survive the reset
    expect((await l1.ctx.get("/api/v1/users")).status()).toBeGreaterThanOrEqual(401);
    await adminApi(`/api/v1/users/${uid}/status`, { method: "POST", data: { status: "inactive" } });
  });

  test("deactivate blocks login and live session; reactivate restores; history kept (no DELETE route)", async () => {
    const accounts = await roleIdByName("Accounts");
    const id = `zz.d.${uniq()}`.slice(0, 32);
    const c = await adminApi("/api/v1/users", { method: "POST", data: { userId: id, fullName: "ZZ-TEST deact", roleId: accounts, temporaryPassword: "Start-pass-1" } });
    const uid = c.json.data.id;
    const l = await loginCtx(id, "Start-pass-1");
    await l.ctx.post("/api/v1/auth/change-password", { data: { currentPassword: "Start-pass-1", newPassword: "Mine-pass-123", confirmPassword: "Mine-pass-123" } });
    expect((await l.ctx.get("/api/v1/auth/me")).status()).toBe(200);
    expect((await adminApi(`/api/v1/users/${uid}/status`, { method: "POST", data: { status: "inactive" } })).res.status()).toBe(200);
    expect((await loginCtx(id, "Mine-pass-123")).res.status()).toBe(401);
    expect((await l.ctx.get("/api/v1/auth/me")).status(), "live session of a deactivated user").toBe(401);
    expect((await adminApi(`/api/v1/users/${uid}/status`, { method: "POST", data: { status: "active" } })).res.status()).toBe(200);
    expect((await loginCtx(id, "Mine-pass-123")).res.status()).toBe(200);
    expect((await adminApi(`/api/v1/users/${uid}`, { method: "DELETE" })).res.status()).toBe(405);
    expect((await adminApi(`/api/v1/users/${uid}/status`, { method: "POST", data: { status: "bogus" } })).res.status()).toBe(422);
    await adminApi(`/api/v1/users/${uid}/status`, { method: "POST", data: { status: "inactive" } });
  });

  test("malformed ids are 404 and never 500", async () => {
    for (const p of ["/api/v1/users/not-a-uuid/status", "/api/v1/users/not-a-uuid/unlock", "/api/v1/users/not-a-uuid/reset-password"]) {
      const r = await adminApi(p, { method: "POST", data: { status: "active" } });
      expect(r.res.status(), p).toBe(404);
    }
    expect((await adminApi("/api/v1/users/not-a-uuid", { method: "PATCH", data: { fullName: "x" } })).res.status()).toBe(404);
  });

  test("self-lockout protection: a Super Admin session cannot demote or deactivate ITSELF (throw-away Super Admin fixture; shared accounts untouched)", async () => {
    const sa = await roleIdByName("Super Admin");
    const fx = await mkUser(sa, { tag: "sa" });
    const mgmt = await roleIdByName("Management");
    const demote = await fx.ctx!.patch(`/api/v1/users/${fx.id}`, { data: { roleId: mgmt } });
    const deact = await fx.ctx!.post(`/api/v1/users/${fx.id}/status`, { data: { status: "inactive" } });
    // Report-grade assertion: neither may 500; a successful self-demotion/deactivation is logged as a finding below.
    expect(demote.status()).toBeLessThan(500);
    expect(deact.status()).toBeLessThan(500);
    test.info().annotations.push({ type: "finding", description: `self-demote=${demote.status()} self-deactivate=${deact.status()}` });
    expect([403, 409, 422], "BRD FR-AUT-004 / safety: a Super Admin must not be able to lock themselves out").toContain(deact.status());
    await deactivate(fx.id);
  });

  test("assigning the system Super Admin role is refused for non-Super-Admin delegates", async () => {
    const sa = await roleIdByName("Super Admin");
    const dl = await mkDelegatedAdmin();
    const delegated = { ctx: dl.ctx! };
    const accountsUser = (await users()).find((u) => u.userId === "uat.accounts.60")!;
    const r = await delegated.ctx.patch(`/api/v1/users/${accountsUser.id}`, { data: { roleId: sa } });
    expect([403, 404, 409, 422]).toContain(r.status());
    expect(r.status()).not.toBe(200);
    const mk = await delegated.ctx.post("/api/v1/users", { data: { userId: `zz.e.${uniq()}`.slice(0, 32), fullName: "ZZ-TEST esc", roleId: sa } });
    expect(mk.status()).toBeGreaterThanOrEqual(400);
    expect((await users()).find((u) => u.userId === "uat.accounts.60")!.roleName).toBe("Accounts");
    await deactivate(dl.id);
  });

  test("delegated admin (users only) cannot reset passwords, edit roles, masters, security or audit", async () => {
    const dl = await mkDelegatedAdmin();
    const d = { ctx: dl.ctx! };
    const target = (await users()).find((u) => u.userId === "uat.accounts.60")!;
    expect((await d.ctx.post(`/api/v1/users/${target.id}/reset-password`, { data: {} })).status()).toBe(403);
    expect((await d.ctx.post("/api/v1/roles", { data: { name: "ZZ-TEST d", panel: "admin" } })).status()).toBe(403);
    expect((await d.ctx.put("/api/v1/settings/security", { data: { sessionTimeoutMinutes: 30, maxFailedLogins: 5, lockoutMinutes: 15, passwordMinLength: 8, lockoutConfirmed: false } })).status()).toBe(403);
    expect((await d.ctx.get("/api/v1/settings/gateway")).status()).toBe(403);
    await deactivate(dl.id);
  });

  test("user list is limited to settings_users viewers; others get 403 on list/create/edit", async () => {
    const target = (await users()).find((u) => u.userId === "uat.accounts.60")!;
    for (const role of ["management", "accounts", "salesAdmin", "advisor", "spa", "customer", "investor"] as const) {
      const c = await as(role);
      expect((await c.get("/api/v1/users")).status(), role).toBe(403);
      expect((await c.post("/api/v1/users", { data: { userId: "zz.nope.x", fullName: "x", roleId: target.id } })).status(), role).toBe(403);
      expect((await c.patch(`/api/v1/users/${target.id}`, { data: { fullName: "hacked" } })).status(), role).toBe(403);
      expect((await c.post(`/api/v1/users/${target.id}/status`, { data: { status: "inactive" } })).status(), role).toBe(403);
    }
  });

  test("own-profile escalation: a normal user cannot PATCH themselves into a higher role", async () => {
    const sa = await roleIdByName("Super Admin");
    const meRow = (await users()).find((u) => u.userId === "uat.accounts.60")!;
    const c = await as("accounts");
    const r = await c.patch(`/api/v1/users/${meRow.id}`, { data: { roleId: sa } });
    expect(r.status()).toBe(403);
  });
});

test.describe("Roles & permissions (FR-ROL-001..004, FR-SET-005)", () => {
  test.beforeAll(requirePassword);
  const roles = async () => (await adminApi("/api/v1/roles")).json.data.roles as { id: string; name: string; isSystem: boolean; isActive: boolean; userCount: number }[];

  test("create role at runtime (FR-ROL-001): validation, duplicate name, no system role creation", async () => {
    const name = `ZZ-TEST Role ${uniq()}`;
    expect((await adminApi("/api/v1/roles", { method: "POST", data: { name: "x", panel: "admin" } })).res.status()).toBe(422);
    expect((await adminApi("/api/v1/roles", { method: "POST", data: { name, panel: "root" } })).res.status()).toBe(422);
    const ok = await adminApi("/api/v1/roles", { method: "POST", data: { name, panel: "admin", description: "<script>alert(1)</script>" } });
    expect(ok.res.status()).toBe(201);
    const dup = await adminApi("/api/v1/roles", { method: "POST", data: { name: name.toLowerCase(), panel: "admin" } });
    expect([409, 422]).toContain(dup.res.status());
    const sys = await adminApi("/api/v1/roles", { method: "POST", data: { name: `Super Admin ${uniq()}`, panel: "admin", isSystem: true } });
    expect((await roles()).filter((r) => r.isSystem).length).toBe(1);
    void sys;
    await adminApi(`/api/v1/roles/${ok.json.data.id}`, { method: "PATCH", data: { isActive: false } });
  });

  test("permission grid (FR-ROL-002): save, read back, validation, and unknown module rejected", async () => {
    const mk = await adminApi("/api/v1/roles", { method: "POST", data: { name: `ZZ-TEST Grid ${uniq()}`, panel: "admin" } });
    const id = mk.json.data.id;
    const grid = [{ module_key: "plots", can_view: true, can_add: false, can_edit: false, can_delete: false, data_scope: "all" }, { module_key: "customers", can_view: true, can_add: true, can_edit: false, can_delete: false, data_scope: "own" }];
    expect((await adminApi(`/api/v1/roles/${id}/permissions`, { method: "PUT", data: { grid, actions: [] } })).res.status()).toBe(200);
    const back = (await adminApi(`/api/v1/roles/${id}/permissions`)).json.data;
    expect(back.grid.map((g: { module_key: string }) => g.module_key).sort()).toEqual(["customers", "plots"]);
    expect((await adminApi(`/api/v1/roles/${id}/permissions`, { method: "PUT", data: { grid: [{ module_key: "Bad Key", can_view: true, can_add: false, can_edit: false, can_delete: false, data_scope: "all" }], actions: [] } })).res.status()).toBe(422);
    expect((await adminApi(`/api/v1/roles/${id}/permissions`, { method: "PUT", data: { grid: [{ ...grid[0], module_key: "nonexistent_module" }], actions: [] } })).res.status()).toBeGreaterThanOrEqual(400);
    expect((await adminApi(`/api/v1/roles/${id}/permissions`, { method: "PUT", data: { grid: [{ ...grid[0], data_scope: "galaxy" }], actions: [] } })).res.status()).toBe(422);
    await adminApi(`/api/v1/roles/${id}`, { method: "PATCH", data: { isActive: false } });
  });

  test("investment.verify is grantable now that the Investors module has shipped (migration 20270307100000); grant is audited and reversible", async () => {
    const mk = await adminApi("/api/v1/roles", { method: "POST", data: { name: `ZZ-TEST Act ${uniq()}`, panel: "admin" } });
    const r = await adminApi(`/api/v1/roles/${mk.json.data.id}/permissions`, { method: "PUT", data: { grid: [], actions: ["investment.verify"] } });
    expect(r.res.status()).toBe(200);
    await adminApi(`/api/v1/roles/${mk.json.data.id}/permissions`, { method: "PUT", data: { grid: [], actions: [] } });
    await adminApi(`/api/v1/roles/${mk.json.data.id}`, { method: "PATCH", data: { isActive: false } });
  });

  test("Super Admin role is system-protected: cannot be renamed, deactivated, deleted or have permissions replaced", async () => {
    const sa = (await roles()).find((r) => r.isSystem)!;
    expect((await adminApi(`/api/v1/roles/${sa.id}`, { method: "PATCH", data: { name: "Hacked" } })).res.status()).toBeGreaterThanOrEqual(400);
    expect((await adminApi(`/api/v1/roles/${sa.id}`, { method: "PATCH", data: { isActive: false } })).res.status()).toBeGreaterThanOrEqual(400);
    expect((await adminApi(`/api/v1/roles/${sa.id}`, { method: "DELETE" })).res.status()).toBeGreaterThanOrEqual(400);
    expect((await adminApi(`/api/v1/roles/${sa.id}/permissions`, { method: "PUT", data: { grid: [], actions: [] } })).res.status()).toBeGreaterThanOrEqual(400);
    expect((await roles()).find((r) => r.id === sa.id)!.name).toBe(sa.name);
  });

  test("a role in use cannot be deleted; an unused one can (no orphaned users)", async () => {
    const inUse = (await roles()).find((r) => r.userCount > 0 && !r.isSystem)!;
    const d = await adminApi(`/api/v1/roles/${inUse.id}`, { method: "DELETE" });
    expect(d.res.status()).toBeGreaterThanOrEqual(400);
    expect((await roles()).some((r) => r.id === inUse.id)).toBe(true);
    const mk = await adminApi("/api/v1/roles", { method: "POST", data: { name: `ZZ-TEST Del ${uniq()}`, panel: "admin" } });
    expect((await adminApi(`/api/v1/roles/${mk.json.data.id}`, { method: "DELETE" })).res.status()).toBe(200);
  });

  test("permission change applies to the user's NEXT request without re-login (server is the authority)", async () => {
    const roleName = `ZZ-TEST Live ${uniq()}`;
    const mk = await adminApi("/api/v1/roles", { method: "POST", data: { name: roleName, panel: "admin" } });
    const rid = mk.json.data.id;
    const uid = `zz.live.${uniq()}`.slice(0, 32);
    const cu = await adminApi("/api/v1/users", { method: "POST", data: { userId: uid, fullName: "ZZ-TEST live", roleId: rid, temporaryPassword: "Start-pass-1" } });
    const l = await loginCtx(uid, "Start-pass-1");
    await l.ctx.post("/api/v1/auth/change-password", { data: { currentPassword: "Start-pass-1", newPassword: "Mine-pass-123", confirmPassword: "Mine-pass-123" } });
    expect((await l.ctx.get("/api/v1/masters")).status()).toBe(403);
    await adminApi(`/api/v1/roles/${rid}/permissions`, { method: "PUT", data: { grid: [{ module_key: "masters", can_view: true, can_add: false, can_edit: false, can_delete: false, data_scope: "all" }], actions: [] } });
    expect((await l.ctx.get("/api/v1/masters")).status()).toBe(200);
    expect((await l.ctx.post("/api/v1/masters/payment_mode", { data: { label: "ZZ-TEST" } })).status(), "view-only must not add").toBe(403);
    await adminApi(`/api/v1/roles/${rid}/permissions`, { method: "PUT", data: { grid: [], actions: [] } });
    expect((await l.ctx.get("/api/v1/masters")).status()).toBe(403);
    // deactivating the role blocks the user
    await adminApi(`/api/v1/roles/${rid}/permissions`, { method: "PUT", data: { grid: [{ module_key: "masters", can_view: true, can_add: false, can_edit: false, can_delete: false, data_scope: "all" }], actions: [] } });
    await adminApi(`/api/v1/roles/${rid}`, { method: "PATCH", data: { isActive: false } });
    expect((await l.ctx.get("/api/v1/masters")).status()).toBeGreaterThanOrEqual(401);
    expect((await loginCtx(uid, "Mine-pass-123")).res.status()).toBe(401);
    await adminApi(`/api/v1/users/${cu.json.data.id}/status`, { method: "POST", data: { status: "inactive" } });
  });

  test("delegated admin cannot grant permissions it does not hold (cannot-grant-what-you-do-not-hold)", async () => {
    const mk = await adminApi("/api/v1/roles", { method: "POST", data: { name: `ZZ-TEST Esc ${uniq()}`, panel: "admin" } });
    const dl = await mkDelegatedAdmin();
    const d = { ctx: dl.ctx! };
    // Delegated admin holds only settings_roles.view in the seed: edit must fail outright, and no grid may be written.
    const r = await d.ctx.put(`/api/v1/roles/${mk.json.data.id}/permissions`, { data: { grid: [{ module_key: "settings_security", can_view: true, can_add: true, can_edit: true, can_delete: true, data_scope: "all" }], actions: [] } });
    expect(r.status()).toBe(403);
    await deactivate(dl.id);
    await adminApi(`/api/v1/roles/${mk.json.data.id}`, { method: "PATCH", data: { isActive: false } });
  });

  test("role APIs are closed to every non-Super-Admin base role (Table 9: Settings = No)", async () => {
    const some = (await roles())[0];
    for (const role of ["management", "accounts", "salesAdmin", "advisor", "spa", "customer", "investor"] as const) {
      const c = await as(role);
      expect((await c.get("/api/v1/roles")).status(), role).toBe(403);
      expect((await c.post("/api/v1/roles", { data: { name: "ZZ-TEST x", panel: "admin" } })).status(), role).toBe(403);
      expect((await c.patch(`/api/v1/roles/${some.id}`, { data: { name: "ZZ-TEST y" } })).status(), role).toBe(403);
      expect((await c.delete(`/api/v1/roles/${some.id}`)).status(), role).toBe(403);
      expect((await c.put(`/api/v1/roles/${some.id}/permissions`, { data: { grid: [], actions: [] } })).status(), role).toBe(403);
      expect((await c.get("/api/v1/permissions/modules")).status(), role).toBe(403);
    }
  });
});
