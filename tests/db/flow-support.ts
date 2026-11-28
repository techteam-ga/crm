import type { PGlite } from "@electric-sql/pglite";
import { vi } from "vitest";
import type {
  AuthAdmin,
  AuthAuditAction,
  AuthDeps,
  AuthGateway,
  AuthRepo,
  SecuritySettings,
} from "@/server/auth/ports";
import type { UserDb } from "@/server/auth/admin-users-service";
import { parseSecuritySettings } from "@/server/settings/security";
import { withRole } from "./helpers";

/**
 * Test doubles for the authentication orchestration.
 *  - PgliteAuthRepo : the REAL SQL functions (service role) on PGlite — lockout, audit rows, state.
 *  - FakeAuth       : in-memory stand-in for Supabase Auth (NOT the real GoTrue; see supabase/README.md).
 */
export function pgliteAuthRepo(db: PGlite): AuthRepo {
  const svc = <T>(
    fn: (
      q: (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>,
    ) => Promise<T>,
  ) => withRole(db, "service_role", null, fn, { commit: true });
  return {
    async precheck(userId) {
      const r = (await svc((q) => q("select * from public.rpc_auth_login_precheck($1)", [userId])))
        .rows[0];
      return r
        ? {
            userUuid: r.user_uuid as string,
            status: r.status as string,
            roleActive: r.role_active as boolean,
            locked: r.locked as boolean,
          }
        : null;
    },
    async recordFailure(userUuid, login, reason, meta) {
      if (userUuid === null) {
        await svc((q) =>
          q(
            "select public.rpc_auth_audit_event('auth.login_failed', null, $1, 'failure', $2::jsonb, $3, $4)",
            [login, JSON.stringify({ reason }), meta.ip, meta.userAgent],
          ),
        );
        return;
      }
      await svc((q) =>
        q("select public.rpc_auth_record_failure($1,$2,$3,$4,$5)", [
          userUuid,
          login,
          reason,
          meta.ip,
          meta.userAgent,
        ]),
      );
    },
    async recordSuccess(userUuid, meta) {
      const r = (
        await svc((q) =>
          q("select public.rpc_auth_record_success($1,$2,$3) r", [
            userUuid,
            meta.ip,
            meta.userAgent,
          ]),
        )
      ).rows[0].r as Record<string, unknown>;
      return r.ok
        ? {
            ok: true,
            mustChangePassword: r.must_change_password === true,
            panel: String(r.panel),
            userId: String(r.user_id),
          }
        : { ok: false, reason: String(r.reason) };
    },
    async auditEvent(action: AuthAuditAction, actor, login, outcome, meta, details) {
      await svc((q) =>
        q("select public.rpc_auth_audit_event($1,$2,$3,$4,$5::jsonb,$6,$7)", [
          action,
          actor,
          login,
          outcome,
          details ? JSON.stringify(details) : null,
          meta.ip,
          meta.userAgent,
        ]),
      );
    },
    async completePasswordChange(userUuid, meta) {
      await svc((q) =>
        q("select public.rpc_auth_complete_password_change($1,$2,$3)", [
          userUuid,
          meta.ip,
          meta.userAgent,
        ]),
      );
    },
    async markPasswordReset(actor, target, meta) {
      await svc((q) =>
        q("select public.rpc_auth_mark_password_reset($1,$2,$3,$4)", [
          actor,
          target,
          meta.ip,
          meta.userAgent,
        ]),
      );
    },
    async unlockUser(actor, target, meta) {
      return (
        await svc((q) =>
          q("select public.rpc_auth_unlock_user($1,$2,$3,$4) r", [
            actor,
            target,
            meta.ip,
            meta.userAgent,
          ]),
        )
      ).rows[0].r as boolean;
    },
    async getSecuritySettings(): Promise<SecuritySettings> {
      const rows = (await db.query("select key, value, is_placeholder from settings")).rows as {
        key: string;
        value: unknown;
        is_placeholder: boolean;
      }[];
      return parseSecuritySettings(rows);
    },
  };
}

export type FakeAuth = ReturnType<typeof createFakeAuth>;

export function createFakeAuth(db: PGlite) {
  /** email -> password, plus auth user id -> email. */
  const passwords = new Map<string, string>();
  const emails = new Map<string, string>();
  let outage = false;
  let signedIn: string | null = null;
  const calls = {
    signIn: vi.fn(),
    verify: vi.fn(),
    signOut: vi.fn(),
    signOutOthers: vi.fn(),
    updatePassword: vi.fn(),
    createUser: vi.fn(),
    deleteUser: vi.fn(),
    setPassword: vi.fn(),
    setBanned: vi.fn(),
  };
  const hooks: { beforeRecordSuccess?: () => Promise<void> } = {};

  const gateway: AuthGateway = {
    async signInWithPassword(email, password) {
      calls.signIn(email, password);
      if (outage) return "error";
      if (passwords.get(email) === password) {
        signedIn = email;
        await hooks.beforeRecordSuccess?.();
        return "ok";
      }
      return "invalid";
    },
    async verifyPassword(email, password) {
      calls.verify(email, password);
      if (outage) return "error";
      return passwords.get(email) === password ? "ok" : "invalid";
    },
    async signOut() {
      calls.signOut();
      signedIn = null;
    },
    async signOutOthers() {
      calls.signOutOthers();
    },
    async updatePassword(newPassword) {
      calls.updatePassword(newPassword);
      if (!signedIn) return false;
      passwords.set(signedIn, newPassword);
      return true;
    },
  };

  const admin: AuthAdmin = {
    async createUser(email, password) {
      calls.createUser(email, password);
      const id = (
        await db.query<{ id: string }>("insert into auth.users (email) values ($1) returning id", [
          email,
        ])
      ).rows[0].id;
      passwords.set(email, password);
      emails.set(id, email);
      return { id };
    },
    async deleteUser(id) {
      calls.deleteUser(id);
      const email = emails.get(id);
      if (email) passwords.delete(email);
      emails.delete(id);
      await db.query("delete from auth.users where id = $1", [id]);
    },
    async setPassword(id, password) {
      calls.setPassword(id, password);
      const email = emails.get(id);
      if (!email) throw new Error("no such auth user");
      passwords.set(email, password);
    },
    async setBanned(id, banned) {
      calls.setBanned(id, banned);
    },
    async getEmail(id) {
      return emails.get(id) ?? null;
    },
  };

  return {
    gateway,
    admin,
    calls,
    hooks,
    passwords,
    emails,
    setOutage(v: boolean) {
      outage = v;
    },
    /** Registers an Auth account for an existing public.users row (created by the test fixture). */
    link(authUserId: string, email: string, password: string) {
      emails.set(authUserId, email);
      passwords.set(email, password);
    },
    deps(repo: AuthRepo): AuthDeps {
      return { gateway, admin, repo };
    },
  };
}

/** UserDb over PGlite as a given caller (JWT subject) — RLS, authority checks and guard triggers all apply. */
export function pgliteUserDb(db: PGlite, callerId: string): UserDb & { failNextInsert?: boolean } {
  const asCaller = <T>(
    fn: (
      q: (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>,
    ) => Promise<T>,
  ) => withRole(db, "authenticated", callerId, fn, { commit: true });
  const self: UserDb & { failNextInsert?: boolean } = {
    async insertProfile(row) {
      if (self.failNextInsert) {
        self.failNextInsert = false;
        throw Object.assign(new Error("simulated insert failure"), { code: "XX000" });
      }
      await asCaller((q) =>
        q("insert into users (id, user_id, full_name, role_id) values ($1,$2,$3,$4)", [
          row.id,
          row.user_id,
          row.full_name,
          row.role_id,
        ]),
      );
    },
    async setStatus(target, status) {
      await asCaller((q) => q("select public.rpc_set_user_status($1,$2)", [target, status]));
    },
    async assignableRoleIds() {
      return (await asCaller((q) => q("select id from public.rpc_assignable_roles()"))).rows.map(
        (r) => r.id as string,
      );
    },
  };
  return self;
}
