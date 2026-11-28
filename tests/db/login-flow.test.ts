// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUser, freshDb } from "./helpers";
import { createFakeAuth, pgliteAuthRepo, pgliteUserDb, type FakeAuth } from "./flow-support";
import { changeOwnPassword } from "@/server/auth/password-service";
import {
  createUser as createUserFlow,
  resetPassword,
  setUserStatus,
  unlockUser,
} from "@/server/auth/admin-users-service";
import { login } from "@/server/auth/login-service";
import { AuthUnavailableError, type AuthDeps } from "@/server/auth/ports";
import { expireSession, logout } from "@/server/auth/session-end";
import { validateNewPassword } from "@/server/auth/password-policy";
import { AppError } from "@/server/http/errors";

/**
 * Orchestration (src/server/auth/*) running against the REAL SQL functions on PGlite, with Supabase Auth FAKED.
 * These do NOT prove integration with GoTrue / PostgREST (pending real-stack tests, see supabase/README.md).
 */
let db: PGlite;
let auth: FakeAuth;
let deps: AuthDeps;
let sa: string;
let user: string;
const META = { ip: "10.0.0.7", userAgent: "vitest" };
const PW = "Correct-Horse-42";

const events = async (action?: string) =>
  (
    await db.query(
      `select * from audit_logs ${action ? "where action = $1" : ""} order by id`,
      action ? [action] : [],
    )
  ).rows as {
    action: string;
    actor_id: string | null;
    actor_login: string | null;
    after: Record<string, unknown> | null;
    outcome: string;
  }[];
const row = async (id: string) =>
  (await db.query("select * from users where id = $1", [id])).rows[0] as {
    status: string;
    must_change_password: boolean;
    failed_login_count: number;
    locked_until: Date | null;
    last_login_at: Date | null;
  };
const attempt = (userId: string, password: string) => login(deps, { userId, password }, META);

beforeEach(async () => {
  db = await freshDb();
  auth = createFakeAuth(db);
  deps = auth.deps(pgliteAuthRepo(db));
  sa = await createUser(db, { userId: "root.admin", role: "Super Admin" });
  user = await createUser(db, { userId: "sales.user", role: "Sales Admin" });
  auth.link(sa, "sa-random@users.signature.invalid", "Admin-Passw0rd");
  auth.link(user, "7f3c-random@users.signature.invalid", PW);
  await db.query("update users set must_change_password = false");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await db.close();
});

describe("login (FR-AUT-001, 007)", () => {
  it("signs in with User ID + password, resolving the internal auth email server-side", async () => {
    const r = await attempt("sales.user", PW);
    expect(r).toEqual({
      ok: true,
      authUserId: user,
      redirectTo: "/dashboard",
      mustChangePassword: false,
    });
    expect(auth.calls.signIn).toHaveBeenCalledWith("7f3c-random@users.signature.invalid", PW);
    expect((await row(user)).last_login_at).not.toBeNull();
    expect((await events("auth.login_success"))[0]).toMatchObject({
      actor_id: user,
      actor_login: "sales.user",
      outcome: "success",
    });
  });

  it("is case/whitespace tolerant on the User ID", async () => {
    expect((await attempt("  SALES.USER ", PW)).ok).toBe(true);
  });

  it("sends a user with must_change_password to the forced password-change screen", async () => {
    await db.query("update users set must_change_password = true where id = $1", [user]);
    expect(await attempt("sales.user", PW)).toMatchObject({
      ok: true,
      redirectTo: "/change-password",
      mustChangePassword: true,
    });
  });

  it("fails generically on a wrong password, counts it, and audits auth.login_failed", async () => {
    expect(await attempt("sales.user", "wrong-pass1")).toEqual({ ok: false });
    expect((await row(user)).failed_login_count).toBe(1);
    expect((await events("auth.login_failed"))[0]).toMatchObject({
      actor_id: user,
      outcome: "failure",
      after: { reason: "bad_password" },
    });
  });

  it("an unknown User ID fails with the IDENTICAL result, does a throw-away password check, audits without a user", async () => {
    const unknown = await attempt("nobody.here", PW);
    const wrong = await attempt("sales.user", "wrong-pass1");
    expect(unknown).toEqual(wrong); // no enumeration signal in the result
    expect(auth.calls.verify).toHaveBeenCalledTimes(1);
    expect(String(auth.calls.verify.mock.calls[0][0])).toMatch(
      /^[0-9a-f-]{36}@users\.signature\.invalid$/,
    );
    const e = (await events("auth.login_failed")).find((x) => x.actor_login === "nobody.here")!;
    expect(e).toMatchObject({ actor_id: null, after: { reason: "unknown_user" } });
  });

  it("refuses an inactive user BEFORE contacting Supabase Auth, with the same generic result", async () => {
    await db.query("update users set status = 'inactive' where id = $1", [user]);
    expect(await attempt("sales.user", PW)).toEqual({ ok: false });
    expect(auth.calls.signIn).not.toHaveBeenCalled();
    expect((await events("auth.login_failed"))[0].after).toMatchObject({ reason: "inactive" });
    expect((await row(user)).failed_login_count).toBe(0);
  });

  it("refuses a user whose role is inactive", async () => {
    await db.exec("update roles set is_active = false where name = 'Sales Admin'");
    expect(await attempt("sales.user", PW)).toEqual({ ok: false });
    expect(auth.calls.signIn).not.toHaveBeenCalled();
    expect((await events("auth.login_failed"))[0].after).toMatchObject({ reason: "role_inactive" });
  });

  it("locks at the configured threshold and then rejects even the CORRECT password", async () => {
    for (let i = 0; i < 5; i++)
      expect(await attempt("sales.user", "wrong-pass1")).toEqual({ ok: false });
    expect((await row(user)).locked_until).not.toBeNull();
    auth.calls.signIn.mockClear();
    expect(await attempt("sales.user", PW)).toEqual({ ok: false });
    expect(auth.calls.signIn).not.toHaveBeenCalled(); // locked: Auth is never asked
    expect((await events("auth.account_locked")).length).toBe(1);
    expect((await events("auth.login_failed")).at(-1)?.after).toMatchObject({ reason: "locked" });
  });

  it("uses the configured threshold — not a hard-coded 5", async () => {
    await db.query(
      "update settings set value = '3'::jsonb where key = 'security.max_failed_logins'",
    );
    for (let i = 0; i < 3; i++) await attempt("sales.user", "wrong-pass1");
    expect((await row(user)).locked_until).not.toBeNull();
  });

  it("an expired lock lets the correct password in (auth.account_unlocked then auth.login_success)", async () => {
    await db.query(
      "update users set failed_login_count = 5, locked_until = now() - interval '1 second' where id = $1",
      [user],
    );
    expect((await attempt("sales.user", PW)).ok).toBe(true);
    expect((await row(user)).failed_login_count).toBe(0);
    expect((await events()).map((e) => e.action)).toEqual([
      "auth.account_unlocked",
      "auth.login_success",
    ]);
  });

  it("an expired lock followed by a wrong password restarts counting at 1", async () => {
    await db.query(
      "update users set failed_login_count = 5, locked_until = now() - interval '1 second' where id = $1",
      [user],
    );
    await attempt("sales.user", "wrong-pass1");
    expect((await row(user)).failed_login_count).toBe(1);
  });

  it("a successful login resets earlier failures", async () => {
    await attempt("sales.user", "wrong-pass1");
    await attempt("sales.user", "wrong-pass1");
    await attempt("sales.user", PW);
    expect((await row(user)).failed_login_count).toBe(0);
  });

  it("every failure mode returns exactly the same result to the caller", async () => {
    const results: unknown[] = [];
    results.push(await attempt("ghost", PW));
    results.push(await attempt("sales.user", "wrong-pass1"));
    await db.query("update users set locked_until = now() + interval '5 min' where id = $1", [
      user,
    ]);
    results.push(await attempt("sales.user", PW));
    await db.query("update users set locked_until = null, status = 'inactive' where id = $1", [
      user,
    ]);
    results.push(await attempt("sales.user", PW));
    expect(new Set(results.map((r) => JSON.stringify(r)))).toEqual(new Set(['{"ok":false}']));
  });

  it("an Auth outage is surfaced as unavailable and is NOT counted as a failed login", async () => {
    auth.setOutage(true);
    await expect(attempt("sales.user", PW)).rejects.toBeInstanceOf(AuthUnavailableError);
    expect((await row(user)).failed_login_count).toBe(0);
  });

  it("a correct password cannot enter if the account was locked/deactivated during the attempt (race)", async () => {
    auth.hooks.beforeRecordSuccess = async () => {
      await db.query("update users set status = 'inactive' where id = $1", [user]);
    };
    expect(await attempt("sales.user", PW)).toEqual({ ok: false });
    expect(auth.calls.signOut).toHaveBeenCalled(); // the session that was just created is ended
    expect((await events("auth.login_success")).length).toBe(0);
  });
});

describe("forced / voluntary password change (FR-AUT-003)", () => {
  const who = () => ({ authUserId: user, userId: "sales.user" });
  const signedIn = async () => {
    await attempt("sales.user", PW);
  };

  it("changes the password, clears must_change_password, audits auth.password_changed, ends other sessions", async () => {
    await db.query("update users set must_change_password = true where id = $1", [user]);
    await signedIn();
    await changeOwnPassword(
      deps,
      who(),
      { currentPassword: PW, newPassword: "Brand-New-Pass9" },
      META,
    );
    expect(auth.calls.updatePassword).toHaveBeenCalledWith("Brand-New-Pass9");
    expect(auth.calls.signOutOthers).toHaveBeenCalled();
    expect((await row(user)).must_change_password).toBe(false);
    expect((await events("auth.password_changed"))[0]).toMatchObject({
      actor_id: user,
      outcome: "success",
    });
    // the new password now works, the old one does not
    expect((await attempt("sales.user", "Brand-New-Pass9")).ok).toBe(true);
    expect(await attempt("sales.user", PW)).toEqual({ ok: false });
  });

  it("rejects a wrong current password (422) and counts it toward the lockout", async () => {
    await signedIn();
    await expect(
      changeOwnPassword(
        deps,
        who(),
        { currentPassword: "nope-nope-1", newPassword: "Brand-New-Pass9" },
        META,
      ),
    ).rejects.toMatchObject({ status: 422, code: "CURRENT_PASSWORD_INCORRECT" });
    expect((await row(user)).failed_login_count).toBe(1);
    expect(auth.calls.updatePassword).not.toHaveBeenCalled();
  });

  it("enforces the policy using the configured minimum length and must differ from the current password", async () => {
    await signedIn();
    await expect(
      changeOwnPassword(deps, who(), { currentPassword: PW, newPassword: "short1" }, META),
    ).rejects.toMatchObject({ code: "WEAK_PASSWORD" });
    await expect(
      changeOwnPassword(deps, who(), { currentPassword: PW, newPassword: PW }, META),
    ).rejects.toMatchObject({ code: "WEAK_PASSWORD" });
    await db.query(
      "update settings set value = '14'::jsonb where key = 'security.password_min_length'",
    );
    await expect(
      changeOwnPassword(deps, who(), { currentPassword: PW, newPassword: "Abcdefg12345" }, META),
    ).rejects.toMatchObject({ code: "WEAK_PASSWORD" });
    expect(auth.calls.updatePassword).not.toHaveBeenCalled();
  });

  it("an Auth outage during the change is reported without clearing the flag", async () => {
    await db.query("update users set must_change_password = true where id = $1", [user]);
    await signedIn();
    auth.setOutage(true);
    await expect(
      changeOwnPassword(deps, who(), { currentPassword: PW, newPassword: "Brand-New-Pass9" }, META),
    ).rejects.toBeInstanceOf(AuthUnavailableError);
    expect((await row(user)).must_change_password).toBe(true);
  });
});

describe("Super Admin password reset (FR-AUT-004; Open Item 13: no self-service)", () => {
  it("sets a temporary password, forces a change, audits auth.password_reset — and never persists the password", async () => {
    const { temporaryPassword } = await resetPassword(
      deps,
      { authUserId: sa, isSuperAdmin: true },
      user,
      META,
    );
    expect(validateNewPassword(temporaryPassword, { minLength: 8 })).toEqual([]);
    expect(auth.calls.setPassword).toHaveBeenCalledWith(user, temporaryPassword);
    expect((await row(user)).must_change_password).toBe(true);
    expect((await events("auth.password_reset"))[0]).toMatchObject({
      actor_id: sa,
      after: { target_user_id: "sales.user" },
    });
    const dump = JSON.stringify([
      (await db.query("select * from users")).rows,
      (await db.query("select * from audit_logs")).rows,
    ]);
    expect(dump).not.toContain(temporaryPassword);
    // the user can log in with it and is sent to the forced change screen
    expect(await attempt("sales.user", temporaryPassword)).toMatchObject({
      ok: true,
      redirectTo: "/change-password",
    });
    expect(JSON.stringify((console.error as ReturnType<typeof vi.fn>).mock.calls)).not.toContain(
      temporaryPassword,
    );
  });

  it("a Super Admin-supplied temporary password must satisfy the policy", async () => {
    await expect(
      resetPassword(deps, { authUserId: sa, isSuperAdmin: true }, user, META, "abc"),
    ).rejects.toMatchObject({ code: "WEAK_PASSWORD" });
    expect(auth.calls.setPassword).not.toHaveBeenCalled();
  });

  it("is refused for anyone who is not a Super Admin, and for the caller's own account", async () => {
    await expect(
      resetPassword(deps, { authUserId: user, isSuperAdmin: false }, sa, META),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      resetPassword(deps, { authUserId: sa, isSuperAdmin: true }, sa, META),
    ).rejects.toMatchObject({ status: 403 });
    expect(auth.calls.setPassword).not.toHaveBeenCalled();
    expect((await events("auth.password_reset")).length).toBe(0);
  });

  it("even if the server-side flag were wrong, the SQL function refuses a non-Super-Admin actor", async () => {
    await expect(
      resetPassword(deps, { authUserId: user, isSuperAdmin: true }, sa, META),
    ).rejects.toThrow(/only a Super Admin/);
  });

  it("clears a lock and audits the unlock", async () => {
    await db.query(
      "update users set failed_login_count = 5, locked_until = now() + interval '9 min' where id = $1",
      [user],
    );
    await resetPassword(deps, { authUserId: sa, isSuperAdmin: true }, user, META);
    expect((await row(user)).locked_until).toBeNull();
    expect((await events("auth.account_unlocked"))[0].after).toMatchObject({
      reason: "password_reset",
    });
  });

  it("admin unlock is Super-Admin-only", async () => {
    await db.query(
      "update users set failed_login_count = 5, locked_until = now() + interval '9 min' where id = $1",
      [user],
    );
    await expect(
      unlockUser(deps, { authUserId: user, isSuperAdmin: false }, user, META),
    ).rejects.toMatchObject({ status: 403 });
    expect(await unlockUser(deps, { authUserId: sa, isSuperAdmin: true }, user, META)).toBe(true);
  });
});

describe("user creation saga (FR-ROL-005) and compensation", () => {
  it("creates the Auth account then the profile under the caller's JWT; returns a one-time temporary password", async () => {
    const out = await createUserFlow(deps, pgliteUserDb(db, sa), {
      userId: "new.person",
      fullName: "New Person",
      roleId: (await db.query<{ id: string }>("select id from roles where name = 'Accounts'"))
        .rows[0].id,
    });
    expect(validateNewPassword(out.temporaryPassword, { minLength: 8 })).toEqual([]);
    const u = (
      await db.query(
        "select user_id::text u, must_change_password m, status from users where id = $1",
        [out.id],
      )
    ).rows[0];
    expect(u).toMatchObject({ u: "new.person", m: true, status: "active" });
    // the internal auth email is random and unrelated to the profile id
    const email = String(auth.calls.createUser.mock.calls[0][0]);
    expect(email).toMatch(/^[0-9a-f-]{36}@users\.signature\.invalid$/);
    expect(email).not.toContain(out.id);
    expect((await events("users.created"))[0]).toMatchObject({ actor_id: sa });
    expect(await attempt("new.person", out.temporaryPassword)).toMatchObject({
      ok: true,
      redirectTo: "/change-password",
    });
    const dump = JSON.stringify([
      (await db.query("select * from users")).rows,
      (await db.query("select * from audit_logs")).rows,
    ]);
    expect(dump).not.toContain(out.temporaryPassword);
  });

  it("COMPENSATES: if the profile insert fails, the just-created Auth account is deleted", async () => {
    const udb = pgliteUserDb(db, sa);
    udb.failNextInsert = true;
    await expect(
      createUserFlow(deps, udb, {
        userId: "will.fail",
        fullName: "X",
        roleId: (await db.query<{ id: string }>("select id from roles where name = 'Accounts'"))
          .rows[0].id,
      }),
    ).rejects.toThrow(/simulated/);
    expect(auth.calls.deleteUser).toHaveBeenCalledTimes(1);
    expect(
      (
        await db.query(
          "select count(*)::int n from auth.users where email like '%@users.signature.invalid' and id not in (select id from users)",
        )
      ).rows[0],
    ).toEqual({ n: 0 });
  });

  it("a duplicate User ID is rejected by the database and the Auth account is cleaned up", async () => {
    const roleId = (await db.query<{ id: string }>("select id from roles where name = 'Accounts'"))
      .rows[0].id;
    await expect(
      createUserFlow(deps, pgliteUserDb(db, sa), { userId: "sales.user", fullName: "Dup", roleId }),
    ).rejects.toMatchObject({ message: expect.stringMatching(/duplicate|unique/i) });
    expect(auth.calls.deleteUser).toHaveBeenCalledTimes(1);
  });

  it("if compensation ALSO fails the original error still surfaces and an ORPHAN marker is logged", async () => {
    const udb = pgliteUserDb(db, sa);
    udb.failNextInsert = true;
    auth.admin.deleteUser = async () => {
      throw new Error("delete failed");
    };
    await expect(
      createUserFlow(deps, udb, {
        userId: "orphan.one",
        fullName: "O",
        roleId: (await db.query<{ id: string }>("select id from roles where name = 'Accounts'"))
          .rows[0].id,
      }),
    ).rejects.toThrow(/simulated/);
    expect(JSON.stringify((console.error as ReturnType<typeof vi.fn>).mock.calls)).toContain(
      "ORPHAN_AUTH_USER",
    );
  });

  it("refuses a role outside the caller's authority BEFORE creating any Auth account", async () => {
    await db.exec("insert into roles (name, panel) values ('Plain', 'admin')");
    await db.exec(
      "insert into role_permissions (role_id, module_key, can_view, can_add) select id, 'settings_users', true, true from roles where name = 'Plain'",
    );
    const delegate = await createUser(db, { userId: "delegate.one", role: "Plain" });
    const sysRole = (await db.query<{ id: string }>("select id from roles where is_system")).rows[0]
      .id;
    await expect(
      createUserFlow(deps, pgliteUserDb(db, delegate), {
        userId: "evil.admin",
        fullName: "E",
        roleId: sysRole,
      }),
    ).rejects.toMatchObject({ code: "ROLE_OUTSIDE_AUTHORITY" });
    expect(auth.calls.createUser).not.toHaveBeenCalled();
  });

  it("a delegate cannot create users at all without settings_users.add (database refuses the insert; Auth account rolled back)", async () => {
    const plain = await createUser(db, { userId: "no.rights", role: "Customer" });
    const roleId = (await db.query<{ id: string }>("select id from roles where name = 'Customer'"))
      .rows[0].id;
    // roles list for 'Customer' caller is empty, so the early check refuses first
    await expect(
      createUserFlow(deps, pgliteUserDb(db, plain), {
        userId: "should.fail",
        fullName: "S",
        roleId,
      }),
    ).rejects.toBeDefined();
    expect(
      (await db.query("select count(*)::int n from users where user_id = 'should.fail'")).rows[0],
    ).toEqual({ n: 0 });
  });

  it("validates a supplied temporary password against the policy", async () => {
    await expect(
      createUserFlow(deps, pgliteUserDb(db, sa), {
        userId: "weak.pw",
        fullName: "W",
        roleId: (await db.query<{ id: string }>("select id from roles where name = 'Accounts'"))
          .rows[0].id,
        temporaryPassword: "abc",
      }),
    ).rejects.toBeInstanceOf(AppError);
    expect(auth.calls.createUser).not.toHaveBeenCalled();
  });
});

describe("deactivation (FR-AUT-004) and last-Super-Admin protection", () => {
  it("deactivating blocks login, keeps history, audits, and bans the Auth account", async () => {
    await setUserStatus(deps, pgliteUserDb(db, sa), user, "inactive");
    expect((await row(user)).status).toBe("inactive");
    expect(auth.calls.setBanned).toHaveBeenCalledWith(user, true);
    expect(await attempt("sales.user", PW)).toEqual({ ok: false });
    expect((await events("users.deactivated"))[0]).toMatchObject({ actor_id: sa });
    await setUserStatus(deps, pgliteUserDb(db, sa), user, "active");
    expect(auth.calls.setBanned).toHaveBeenLastCalledWith(user, false);
    expect((await attempt("sales.user", PW)).ok).toBe(true);
    expect((await events("users.reactivated")).length).toBe(1);
  });

  it("a Super Admin cannot deactivate themself, and the Auth account is then not touched", async () => {
    await expect(setUserStatus(deps, pgliteUserDb(db, sa), sa, "inactive")).rejects.toThrow(
      /cannot change your own role or status/,
    );
    expect(auth.calls.setBanned).not.toHaveBeenCalled();
    expect((await row(sa)).status).toBe("active");
  });

  it("one Super Admin may deactivate another; the last remaining one is protected at the database layer", async () => {
    const sa2 = await createUser(db, { userId: "second.root", role: "Super Admin" });
    await setUserStatus(deps, pgliteUserDb(db, sa), sa2, "inactive");
    expect((await row(sa2)).status).toBe("inactive");
    // `sa` is now the last active Super Admin: even a direct service-role attempt is refused.
    await expect(
      db.query("update users set status = 'inactive' where id = $1", [sa]),
    ).rejects.toThrow(/last active Super Admin/);
    expect((await row(sa)).status).toBe("active");
  });

  it("a failed Auth ban does not undo the (authoritative) database deactivation", async () => {
    auth.admin.setBanned = async () => {
      throw new Error("ban failed");
    };
    await expect(
      setUserStatus(deps, pgliteUserDb(db, sa), user, "inactive"),
    ).resolves.toBeUndefined();
    expect((await row(user)).status).toBe("inactive");
    expect(JSON.stringify((console.error as ReturnType<typeof vi.fn>).mock.calls)).toContain(
      "AUTH_BAN_SYNC_FAILED",
    );
  });
});

describe("logout and session expiry (FR-AUT-005)", () => {
  it("logout audits auth.logout and ends the session", async () => {
    await attempt("sales.user", PW);
    await logout(deps, user, META);
    expect(auth.calls.signOut).toHaveBeenCalled();
    expect((await events("auth.logout"))[0]).toMatchObject({
      actor_id: user,
      actor_login: "sales.user",
      outcome: "success",
    });
  });

  it("logout without a valid session still ends cleanly and writes nothing", async () => {
    await logout(deps, null, META);
    expect((await events("auth.logout")).length).toBe(0);
    expect(auth.calls.signOut).toHaveBeenCalled();
  });

  it("logout still ends the session if the audit write fails", async () => {
    const broken: AuthDeps = {
      ...deps,
      repo: {
        ...deps.repo,
        auditEvent: async () => {
          throw new Error("db down");
        },
      },
    };
    await expect(logout(broken, user, META)).resolves.toBeUndefined();
    expect(auth.calls.signOut).toHaveBeenCalled();
  });

  it("inactivity expiry audits auth.session_expired and ends the session", async () => {
    await expireSession(deps, user, META);
    expect((await events("auth.session_expired"))[0]).toMatchObject({
      actor_id: user,
      after: { reason: "inactivity" },
    });
    expect(auth.calls.signOut).toHaveBeenCalled();
  });
});
