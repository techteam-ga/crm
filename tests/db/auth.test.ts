// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asUser, createUser, expectDbError, freshDb, withRole } from "./helpers";

/**
 * SQL side of authentication (lockout, login recording, password state, security settings, audit events).
 * PGlite only — the Supabase Auth password check itself is NOT exercised here (see supabase/README.md).
 */
let db: PGlite;
let sa: string;
let user: string; // ordinary Sales Admin

const svc = <T>(
  fn: (q: (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>) => Promise<T>,
) => withRole(db, "service_role", null, fn, { commit: true });
const call = (sql: string, params: unknown[] = []) => svc((q) => q(sql, params));
const fail = (id: string, reason = "bad_password", login = "sales.user") =>
  call("select public.rpc_auth_record_failure($1, $2, $3, '10.0.0.5', 'jest-agent') r", [
    id,
    login,
    reason,
  ]).then((r) => r.rows[0].r as Record<string, unknown>);
const success = (id: string) =>
  call("select public.rpc_auth_record_success($1, '10.0.0.5', 'jest-agent') r", [id]).then(
    (r) => r.rows[0].r as Record<string, unknown>,
  );
type UserRow = {
  status: string;
  must_change_password: boolean;
  failed_login_count: number;
  locked_until: Date | null;
  last_login_at: Date | null;
  password_changed_at: Date | null;
};
const row = async (id: string) =>
  (await db.query("select * from users where id = $1", [id])).rows[0] as unknown as UserRow;
type Ev = {
  id: number;
  actor_id: string | null;
  actor_login: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  outcome: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  ip: string | null;
  user_agent: string | null;
};
const events = async (action?: string) =>
  (
    await db.query(
      `select * from audit_logs ${action ? "where action = $1" : ""} order by id`,
      action ? [action] : [],
    )
  ).rows as unknown as Ev[];
const setSetting = (k: string, v: number) =>
  db.query("update settings set value = to_jsonb($2::int) where key = $1", [k, v]);

beforeEach(async () => {
  db = await freshDb();
  sa = await createUser(db, { userId: "root.admin", role: "Super Admin" });
  user = await createUser(db, { userId: "sales.user", role: "Sales Admin" });
});
afterEach(async () => {
  await db.close();
});

describe("login precheck", () => {
  it("resolves a User ID case-insensitively and reports status / role / lock", async () => {
    const r = await call("select * from public.rpc_auth_login_precheck('  SALES.User ')");
    expect(r.rows[0]).toMatchObject({
      user_uuid: user,
      status: "active",
      role_active: true,
      locked: false,
    });
  });
  it("returns nothing for an unknown User ID", async () => {
    expect(
      (await call("select * from public.rpc_auth_login_precheck('nobody.here')")).rows,
    ).toHaveLength(0);
  });
  it("reports locked / inactive / inactive role", async () => {
    await db.query("update users set locked_until = now() + interval '5 min' where id = $1", [
      user,
    ]);
    expect(
      (await call("select locked from public.rpc_auth_login_precheck('sales.user')")).rows[0]
        .locked,
    ).toBe(true);
    await db.exec("update roles set is_active = false where name = 'Sales Admin'");
    expect(
      (await call("select role_active from public.rpc_auth_login_precheck('sales.user')")).rows[0]
        .role_active,
    ).toBe(false);
  });
});

describe("failed-login tracking and temporary lock (FR-AUT-006)", () => {
  it("counts failures and locks exactly at the configured threshold", async () => {
    for (let i = 1; i <= 4; i++) {
      const r = await fail(user);
      expect(r).toMatchObject({ failed_count: i, locked: false });
    }
    expect((await row(user)).locked_until).toBeNull();
    expect(await fail(user)).toMatchObject({ failed_count: 5, locked: true });
    const u = await row(user);
    expect(u.failed_login_count).toBe(5);
    expect(u.locked_until).not.toBeNull();
    expect((await events("auth.login_failed")).length).toBe(5);
    expect((await events("auth.account_locked")).length).toBe(1);
  });

  it("reads the threshold and duration from settings — nothing is hard-coded", async () => {
    await setSetting("security.max_failed_logins", 3);
    await setSetting("security.lockout_minutes", 2);
    await fail(user);
    await fail(user);
    const r = await fail(user);
    expect(r.locked).toBe(true);
    const mins = (
      await db.query<{ m: number }>(
        "select extract(epoch from (locked_until - now()))/60 as m from users where id = $1",
        [user],
      )
    ).rows[0].m;
    expect(Math.round(Number(mins))).toBe(2);
    const e = (await events("auth.account_locked"))[0];
    expect(e.after).toMatchObject({ failed_count: 3, lockout_minutes: 2 });
  });

  it("does not count or extend the lock for attempts made while locked", async () => {
    await db.query(
      "update users set failed_login_count = 5, locked_until = now() + interval '10 min' where id = $1",
      [user],
    );
    const before = (await row(user)).locked_until;
    const r = await fail(user, "locked");
    expect(r).toMatchObject({ failed_count: 5, locked: false });
    expect((await row(user)).locked_until).toEqual(before);
    expect((await events("auth.login_failed")).at(-1)?.after).toMatchObject({ reason: "locked" });
  });

  it("does not count inactive or inactive-role failures, but audits them", async () => {
    await fail(user, "inactive");
    await fail(user, "role_inactive");
    expect((await row(user)).failed_login_count).toBe(0);
    expect((await events("auth.login_failed")).map((e) => e.after.reason)).toEqual([
      "inactive",
      "role_inactive",
    ]);
  });

  it("an expired lock is cleared (auth.account_unlocked) and counting restarts at 1", async () => {
    await db.query(
      "update users set failed_login_count = 5, locked_until = now() - interval '1 min' where id = $1",
      [user],
    );
    const r = await fail(user);
    expect(r).toMatchObject({ failed_count: 1, locked: false });
    const u = await row(user);
    expect(u.failed_login_count).toBe(1);
    expect(u.locked_until).toBeNull();
    expect((await events("auth.account_unlocked"))[0].after).toMatchObject({
      reason: "lock_expired",
    });
  });

  it("an unknown User ID is audited without any user row or enumeration signal", async () => {
    const r = await call(
      "select public.rpc_auth_record_failure('00000000-0000-0000-0000-000000000000', 'ghost.id', 'bad_password', null, null) r",
    );
    expect(r.rows[0].r).toEqual({ known: false });
    const e = (await events("auth.login_failed")).at(-1)!;
    expect(e).toMatchObject({ actor_id: null, actor_login: "ghost.id", outcome: "failure" });
  });

  it("serialises through a row lock (single-statement state change + audit in one transaction)", async () => {
    // PGlite is single-connection: true contention is NOT tested here (pending real-stack test).
    await Promise.all([fail(user), fail(user), fail(user)]);
    expect((await row(user)).failed_login_count).toBe(3);
  });
});

describe("login success (FR-AUT-001, FR-AUT-006)", () => {
  it("resets failures, stamps last_login_at, audits auth.login_success and returns the panel", async () => {
    await fail(user);
    await fail(user);
    const r = await success(user);
    expect(r).toMatchObject({
      ok: true,
      must_change_password: true,
      panel: "admin",
      user_id: "sales.user",
    });
    const u = await row(user);
    expect(u.failed_login_count).toBe(0);
    expect(u.last_login_at).not.toBeNull();
    const e = (await events("auth.login_success"))[0];
    expect(e).toMatchObject({
      actor_id: user,
      actor_login: "sales.user",
      outcome: "success",
      ip: "10.0.0.5",
      user_agent: "jest-agent",
    });
  });

  it("refuses inactive users, inactive roles and locked accounts even with a correct password", async () => {
    await db.query("update users set status = 'inactive' where id = $1", [user]);
    expect(await success(user)).toEqual({ ok: false, reason: "inactive" });
    await db.query("update users set status = 'active' where id = $1", [user]);
    await db.exec("update roles set is_active = false where name = 'Sales Admin'");
    expect(await success(user)).toEqual({ ok: false, reason: "role_inactive" });
    await db.exec("update roles set is_active = true where name = 'Sales Admin'");
    await db.query("update users set locked_until = now() + interval '5 min' where id = $1", [
      user,
    ]);
    expect(await success(user)).toEqual({ ok: false, reason: "locked" });
    expect((await row(user)).last_login_at).toBeNull();
    expect((await events("auth.login_success")).length).toBe(0);
    expect((await events("auth.login_failed")).map((e) => e.after.reason)).toEqual([
      "inactive",
      "role_inactive",
      "locked",
    ]);
  });

  it("an expired lock lets the user in, audited as auth.account_unlocked then auth.login_success", async () => {
    await db.query(
      "update users set failed_login_count = 5, locked_until = now() - interval '1 second' where id = $1",
      [user],
    );
    expect(await success(user)).toMatchObject({ ok: true });
    expect((await row(user)).failed_login_count).toBe(0);
    expect((await events()).map((e) => e.action)).toEqual([
      "auth.account_unlocked",
      "auth.login_success",
    ]);
  });
});

describe("forced password change and Super Admin reset (FR-AUT-003, FR-AUT-004)", () => {
  it("complete_password_change clears must_change_password and audits auth.password_changed", async () => {
    expect((await row(user)).must_change_password).toBe(true);
    await call("select public.rpc_auth_complete_password_change($1, null, null)", [user]);
    const u = await row(user);
    expect(u.must_change_password).toBe(false);
    expect(u.password_changed_at).not.toBeNull();
    expect((await events("auth.password_changed"))[0]).toMatchObject({
      actor_id: user,
      outcome: "success",
    });
  });

  it("refuses to complete a password change for an inactive user", async () => {
    await db.query("update users set status = 'inactive' where id = $1", [user]);
    await expectDbError(
      call("select public.rpc_auth_complete_password_change($1, null, null)", [user]),
      /not active/,
    );
  });

  it("reset: Super Admin only, marks must_change, clears lock/counters, audits password_reset (+unlock)", async () => {
    await db.query(
      "update users set must_change_password = false, failed_login_count = 5, locked_until = now() + interval '9 min' where id = $1",
      [user],
    );
    await call("select public.rpc_auth_mark_password_reset($1, $2, '10.0.0.9', 'ua')", [sa, user]);
    const u = await row(user);
    expect(u).toMatchObject({
      must_change_password: true,
      failed_login_count: 0,
      locked_until: null,
    });
    const reset = (await events("auth.password_reset"))[0];
    expect(reset).toMatchObject({ actor_id: sa, entity_id: user, outcome: "success" });
    expect(reset.after).toEqual({ target_user_id: "sales.user" });
    expect((await events("auth.account_unlocked"))[0].after).toMatchObject({
      reason: "password_reset",
    });
  });

  it("reset by a non-Super-Admin (even a user admin) is rejected; so is a self-reset and an unknown target", async () => {
    const mgr = await createUser(db, { userId: "mgr.user", role: "Management" });
    await expectDbError(
      call("select public.rpc_auth_mark_password_reset($1, $2, null, null)", [mgr, user]),
      /only a Super Admin/,
    );
    await expectDbError(
      call("select public.rpc_auth_mark_password_reset($1, $1, null, null)", [sa]),
      /own account/,
    );
    await expectDbError(
      call("select public.rpc_auth_mark_password_reset($1, gen_random_uuid(), null, null)", [sa]),
      /does not exist/,
    );
    await db.query("update users set status = 'active' where id = $1", [mgr]);
    expect((await events("auth.password_reset")).length).toBe(0);
  });

  it("an inactive Super Admin cannot reset passwords", async () => {
    const sa2 = await createUser(db, { userId: "second.root", role: "Super Admin" });
    await db.query("update users set status = 'inactive' where id = $1", [sa2]);
    await expectDbError(
      call("select public.rpc_auth_mark_password_reset($1, $2, null, null)", [sa2, user]),
      /only a Super Admin/,
    );
  });

  it("admin unlock clears the lock, audits auth.account_unlocked, and is a no-op when not locked", async () => {
    expect(
      (await call("select public.rpc_auth_unlock_user($1, $2, null, null) r", [sa, user])).rows[0]
        .r,
    ).toBe(false);
    await db.query(
      "update users set failed_login_count = 5, locked_until = now() + interval '9 min' where id = $1",
      [user],
    );
    expect(
      (await call("select public.rpc_auth_unlock_user($1, $2, null, null) r", [sa, user])).rows[0]
        .r,
    ).toBe(true);
    expect(await row(user)).toMatchObject({ failed_login_count: 0, locked_until: null });
    expect((await events("auth.account_unlocked"))[0]).toMatchObject({ actor_id: sa });
    const mgr = await createUser(db, { userId: "mgr.user", role: "Management" });
    await expectDbError(
      call("select public.rpc_auth_unlock_user($1, $2, null, null)", [mgr, user]),
      /only a Super Admin/,
    );
  });

  it("never persists a temporary password: no credential-like column or audit payload exists", async () => {
    const secret = "Temp-Passw0rd-XYZ";
    await call("select public.rpc_auth_mark_password_reset($1, $2, null, null)", [sa, user]);
    const dump = JSON.stringify([
      (await db.query("select * from users")).rows,
      (await db.query("select * from audit_logs")).rows,
    ]);
    expect(dump).not.toContain(secret);
    // and the audit writer refuses credential-looking metadata outright
    await expectDbError(
      call(
        "select public.rpc_auth_audit_event('auth.password_reset', $1, null, 'success', $2::jsonb, null, null)",
        [sa, JSON.stringify({ password: secret })],
      ),
      /must not contain credentials/,
    );
    await expectDbError(
      call(
        "select public.rpc_auth_audit_event('auth.password_reset', $1, null, 'success', $2::jsonb, null, null)",
        [sa, JSON.stringify({ nested_token: 1 })],
      ),
      /must not contain credentials/,
    );
  });
});

describe("explicit audit events", () => {
  it("accepts exactly the frozen auth event names and rejects others", async () => {
    for (const a of [
      "auth.login_success",
      "auth.login_failed",
      "auth.logout",
      "auth.password_changed",
      "auth.password_reset",
      "auth.account_locked",
      "auth.account_unlocked",
      "auth.session_expired",
    ]) {
      await call("select public.rpc_auth_audit_event($1, $2, null, 'success', null, null, null)", [
        a,
        user,
      ]);
    }
    expect((await events()).map((e) => e.action)).toEqual([
      "auth.login_success",
      "auth.login_failed",
      "auth.logout",
      "auth.password_changed",
      "auth.password_reset",
      "auth.account_locked",
      "auth.account_unlocked",
      "auth.session_expired",
    ]);
    for (const bad of [
      "auth.login",
      "auth.signed_in",
      "user.created",
      "audit.delete",
      "auth.logout ",
    ]) {
      await expectDbError(
        call("select public.rpc_auth_audit_event($1, $2, null, 'success', null, null, null)", [
          bad,
          user,
        ]),
        /unsupported audit action/,
      );
    }
  });

  it("derives the login snapshot from the actor and sanitises/truncates a typed login", async () => {
    await call(
      "select public.rpc_auth_audit_event('auth.logout', $1, 'spoofed', 'success', null, null, null)",
      [user],
    );
    expect((await events("auth.logout"))[0].actor_login).toBe("sales.user");
    await call(
      "select public.rpc_auth_audit_event('auth.login_failed', null, $1, 'failure', null, null, null)",
      ["<script>alert(1)</script>" + "a".repeat(200)],
    );
    const e = (await events("auth.login_failed")).at(-1)!;
    expect(e.actor_login).toMatch(/^[A-Za-z0-9._@-]{1,64}$/);
  });

  it("is not callable by end users or anon (service role only)", async () => {
    for (const fn of [
      "select public.rpc_auth_audit_event('auth.logout', null, 'x', 'success', null, null, null)",
      "select * from public.rpc_auth_login_precheck('sales.user')",
      "select public.rpc_auth_record_failure(gen_random_uuid(), 'x', 'bad_password', null, null)",
      "select public.rpc_auth_record_success(gen_random_uuid(), null, null)",
      "select public.rpc_auth_complete_password_change(gen_random_uuid(), null, null)",
      "select public.rpc_auth_mark_password_reset(gen_random_uuid(), gen_random_uuid(), null, null)",
      "select public.rpc_auth_unlock_user(gen_random_uuid(), gen_random_uuid(), null, null)",
      "select app.write_audit('auth.logout', null, 'x', 'success', null, null, null, null, null)",
    ]) {
      await expectDbError(
        asUser(db, sa, (q) => q(fn)),
        /permission denied/i,
      );
      await expectDbError(
        withRole(db, "anon", null, (q) => q(fn)),
        /permission denied/i,
      );
    }
  });
});

describe("user status (FR-AUT-004) with Super Admin protection", () => {
  it("deactivates and reactivates with explicit audit events (plus the trigger row)", async () => {
    await asUser(db, sa, (q) => q("select public.rpc_set_user_status($1, 'inactive')", [user]), {
      commit: true,
    });
    expect((await row(user)).status).toBe("inactive");
    await asUser(db, sa, (q) => q("select public.rpc_set_user_status($1, 'active')", [user]), {
      commit: true,
    });
    expect((await row(user)).status).toBe("active");
    const ev = (await events()).map((e) => e.action).filter((a) => a.startsWith("users."));
    expect(ev).toEqual([
      "users.updated",
      "users.deactivated",
      "users.updated",
      "users.reactivated",
    ]);
    expect((await events("users.deactivated"))[0]).toMatchObject({ actor_id: sa, entity_id: user });
  });

  it("is a no-op (no audit) when the status is unchanged", async () => {
    await asUser(db, sa, (q) => q("select public.rpc_set_user_status($1, 'active')", [user]), {
      commit: true,
    });
    expect((await events("users.reactivated")).length).toBe(0);
  });

  it("requires settings_users.edit; unauthorised callers change nothing", async () => {
    const other = await createUser(db, { userId: "plain.user", role: "Customer" });
    await expectDbError(
      asUser(db, other, (q) => q("select public.rpc_set_user_status($1, 'inactive')", [user])),
      /not allowed to change user status/,
    );
    expect((await row(user)).status).toBe("active");
    await expectDbError(
      asUser(db, sa, (q) => q("select public.rpc_set_user_status($1, 'banana')", [user])),
      /status must be/,
    );
  });

  it("the last active Super Admin cannot be deactivated, nor can a Super Admin deactivate themself", async () => {
    await expectDbError(
      asUser(db, sa, (q) => q("select public.rpc_set_user_status($1, 'inactive')", [sa])),
      /cannot change your own role or status/,
    );
    const sa2 = await createUser(db, { userId: "second.root", role: "Super Admin" });
    await asUser(db, sa2, (q) => q("select public.rpc_set_user_status($1, 'inactive')", [sa]), {
      commit: true,
    });
    await expectDbError(
      svc((q) => q("update users set status = 'inactive' where id = $1", [sa2])),
      /SIGNATURE_LAST_SUPER_ADMIN/,
    );
  });
});

describe("security settings (Milestone 3 decision 5)", () => {
  const update = (who: string, t: number, a: number, l: number, m: number, confirmed?: boolean) =>
    asUser(
      db,
      who,
      (q) =>
        q("select public.rpc_update_security_settings($1,$2,$3,$4,$5)", [
          t,
          a,
          l,
          m,
          confirmed ?? false,
        ]),
      { commit: true },
    );
  const setting = async (k: string) =>
    (await db.query("select value, is_placeholder from settings where key = $1", [k])).rows[0] as {
      value: unknown;
      is_placeholder: boolean;
    };

  it("Super Admin updates all four values; lockout stays flagged as awaiting confirmation unless confirmed", async () => {
    await update(sa, 45, 6, 20, 10);
    expect((await setting("security.session_timeout_minutes")).value).toBe(45);
    expect((await setting("security.max_failed_logins")).value).toBe(6);
    expect(await setting("security.lockout_minutes")).toMatchObject({
      value: 20,
      is_placeholder: true,
    });
    expect((await setting("security.password_min_length")).value).toBe(10);
    await update(sa, 45, 6, 20, 10, true);
    expect((await setting("security.lockout_minutes")).is_placeholder).toBe(false);
    await update(sa, 45, 6, 25, 10, false); // changing again without confirming does NOT re-flag... and does not un-confirm
    expect((await setting("security.lockout_minutes")).is_placeholder).toBe(false);
  });

  it("validates every field server-side (technical guard rails; min length never below the SRS minimum of 8)", async () => {
    for (const [t, a, l, m, msg] of [
      [4, 5, 15, 8, /inactivity timeout/],
      [481, 5, 15, 8, /inactivity timeout/],
      [30, 2, 15, 8, /failed login attempts/],
      [30, 21, 15, 8, /failed login attempts/],
      [30, 5, 0, 8, /lockout duration/],
      [30, 5, 1441, 8, /lockout duration/],
      [30, 5, 15, 7, /minimum password length/],
      [30, 5, 15, 65, /minimum password length/],
    ] as const) {
      await expectDbError(update(sa, t, a, l, m), msg);
    }
    await expectDbError(
      asUser(db, sa, (q) => q("select public.rpc_update_security_settings(null,5,15,8,false)")),
      /inactivity timeout/,
    );
    expect((await setting("security.session_timeout_minutes")).value).toBe(30); // unchanged
  });

  it("requires settings_security.edit: Management / Accounts / Customer are refused, and no generic write path exists", async () => {
    for (const [uid, role] of [
      ["mgr.user", "Management"],
      ["acc.user", "Accounts"],
      ["cust.user", "Customer"],
    ]) {
      const id = await createUser(db, { userId: uid, role });
      await expectDbError(update(id, 45, 6, 20, 10), /not allowed to change security settings/);
      await expectDbError(
        asUser(db, id, (q) => q("update settings set value = '1'::jsonb")),
        /permission denied/i,
      );
    }
    await expectDbError(
      asUser(db, sa, (q) => q("update settings set value = '1'::jsonb")),
      /permission denied/i,
    );
  });

  it("can be delegated through the permission grid and is then visible/editable by that role only", async () => {
    await db.exec("insert into roles (name, panel) values ('Security Officer', 'admin')");
    await db.exec(
      "insert into role_permissions (role_id, module_key, can_view, can_edit) select id, 'settings_security', true, true from roles where name = 'Security Officer'",
    );
    const id = await createUser(db, { userId: "sec.officer", role: "Security Officer" });
    await update(id, 40, 5, 15, 8);
    expect((await setting("security.session_timeout_minutes")).value).toBe(40);
    await asUser(db, id, async (q) =>
      expect((await q("select count(*)::int n from settings")).rows[0].n).toBe(15),
    );
    const viewer = await createUser(db, { userId: "plain.viewer", role: "Customer" });
    await asUser(db, viewer, async (q) =>
      expect((await q("select count(*)::int n from settings")).rows[0].n).toBe(0),
    );
  });

  it("changes are audited by the settings trigger with the actor", async () => {
    await update(sa, 50, 5, 15, 8);
    const e = (await events("settings.updated")).find(
      (x) => x.entity_id === "security.session_timeout_minutes",
    )!;
    expect(e).toMatchObject({ actor_id: sa, before: { value: 30 }, after: { value: 50 } });
  });

  it("the new timeout / threshold / lockout values drive the SQL logic immediately", async () => {
    await update(sa, 30, 3, 7, 8);
    await fail(user);
    await fail(user);
    expect((await fail(user)).locked).toBe(true);
    const mins = (
      await db.query<{ m: number }>(
        "select extract(epoch from (locked_until - now()))/60 m from users where id = $1",
        [user],
      )
    ).rows[0].m;
    expect(Math.round(Number(mins))).toBe(7);
  });

  it("the seeded lockout default is still flagged as awaiting client confirmation", async () => {
    const s = await setting("security.lockout_minutes");
    expect(s).toMatchObject({ value: 15, is_placeholder: true });
    const d = (
      await db.query<{ description: string }>(
        "select description from settings where key = 'security.lockout_minutes'",
      )
    ).rows[0].description;
    expect(d).toMatch(/AWAITING CLIENT CONFIRMATION/);
  });
});
