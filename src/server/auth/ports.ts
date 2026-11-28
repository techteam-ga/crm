import type { ClientMeta } from "./request-meta";

/**
 * Ports for the authentication orchestration. Production adapters wrap Supabase Auth / supabase-js
 * (supabase-adapters.ts); tests inject fakes or a PGlite-backed repo. This keeps the login/lockout
 * sequencing testable without a running Supabase stack.
 */
export type SecuritySettings = {
  sessionTimeoutMinutes: number;
  maxFailedLogins: number;
  lockoutMinutes: number;
  passwordMinLength: number;
  lockoutIsPlaceholder: boolean;
};

export type Precheck = { userUuid: string; status: string; roleActive: boolean; locked: boolean };
export type SuccessResult =
  | { ok: true; mustChangePassword: boolean; panel: string; userId: string }
  | { ok: false; reason: string };
export type FailureReason =
  "bad_password" | "locked" | "inactive" | "role_inactive" | "unknown_user";
export type AuthAuditAction =
  | "auth.login_success"
  | "auth.login_failed"
  | "auth.logout"
  | "auth.password_changed"
  | "auth.password_reset"
  | "auth.account_locked"
  | "auth.account_unlocked"
  | "auth.session_expired";

/** Operations on the CALLER's cookie-bound Supabase session. */
export interface AuthGateway {
  /** Establishes the session (sets cookies). `error` = Auth unreachable/misconfigured, NOT bad credentials. */
  signInWithPassword(email: string, password: string): Promise<"ok" | "invalid" | "error">;
  /** Checks credentials on a throw-away client: no session, no cookies. */
  verifyPassword(email: string, password: string): Promise<"ok" | "invalid" | "error">;
  signOut(): Promise<void>;
  signOutOthers(): Promise<void>;
  updatePassword(newPassword: string): Promise<boolean>;
}

/** Supabase Auth Admin API (service role; server only). */
export interface AuthAdmin {
  createUser(email: string, password: string): Promise<{ id: string }>;
  deleteUser(id: string): Promise<void>;
  setPassword(id: string, password: string): Promise<void>;
  setBanned(id: string, banned: boolean): Promise<void>;
  getEmail(id: string): Promise<string | null>;
}

/** Service-role SQL functions (supabase/migrations/..._auth_functions.sql). */
export interface AuthRepo {
  precheck(userId: string): Promise<Precheck | null>;
  recordFailure(
    userUuid: string | null,
    login: string,
    reason: FailureReason,
    meta: ClientMeta,
  ): Promise<void>;
  recordSuccess(userUuid: string, meta: ClientMeta): Promise<SuccessResult>;
  auditEvent(
    action: AuthAuditAction,
    actor: string | null,
    login: string | null,
    outcome: "success" | "failure",
    meta: ClientMeta,
    details?: Record<string, unknown>,
  ): Promise<void>;
  completePasswordChange(userUuid: string, meta: ClientMeta): Promise<void>;
  markPasswordReset(actor: string, target: string, meta: ClientMeta): Promise<void>;
  unlockUser(actor: string, target: string, meta: ClientMeta): Promise<boolean>;
  getSecuritySettings(): Promise<SecuritySettings>;
}

export type AuthDeps = { gateway: AuthGateway; admin: AuthAdmin; repo: AuthRepo };

/** Thrown for infrastructure failures (Auth down). Mapped to 503 without touching lockout counters. */
export class AuthUnavailableError extends Error {
  constructor(message = "Authentication service unavailable") {
    super(message);
  }
}
