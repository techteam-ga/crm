import { randomUUID } from "node:crypto";
import { CHANGE_PASSWORD_PATH, LANDING_PATH } from "@/lib/constants";
import { AuthUnavailableError, type AuthDeps } from "./ports";
import type { ClientMeta } from "./request-meta";

export type LoginResult =
  { ok: true; authUserId: string; redirectTo: string; mustChangePassword: boolean } | { ok: false };

/**
 * Login orchestration (FR-AUT-001, 006, 007). Every failure collapses to the same `{ ok: false }` so the HTTP
 * layer can return one generic message (no enumeration of IDs / lock / inactive state).
 *
 * Order matters:
 *  1. resolve the typed User ID server-side (service role) — unknown IDs still burn a comparable amount of work;
 *  2. refuse locked / inactive / role-inactive accounts BEFORE touching Supabase Auth;
 *  3. verify the password with Supabase Auth (the only place credentials are checked);
 *  4. re-validate under a row lock in SQL (rpc_auth_record_success) and record the audit event.
 */
export async function login(
  deps: AuthDeps,
  input: { userId: string; password: string },
  meta: ClientMeta,
): Promise<LoginResult> {
  const typed = input.userId.trim().toLowerCase();
  const pre = await deps.repo.precheck(typed);

  if (!pre) {
    // Unknown User ID: do a throw-away password check for comparable latency, then audit without any user row.
    await deps.gateway
      .verifyPassword(`${randomUUID()}@users.signature.invalid`, input.password)
      .catch(() => "error");
    await deps.repo.recordFailure(null, typed, "unknown_user", meta);
    return { ok: false };
  }

  const refusal = pre.locked
    ? "locked"
    : pre.status !== "active"
      ? "inactive"
      : !pre.roleActive
        ? "role_inactive"
        : null;
  if (refusal) {
    await deps.repo.recordFailure(pre.userUuid, typed, refusal, meta);
    return { ok: false };
  }

  const email = await deps.admin.getEmail(pre.userUuid);
  if (!email) throw new AuthUnavailableError("Auth account missing for profile");

  const outcome = await deps.gateway.signInWithPassword(email, input.password);
  if (outcome === "error") throw new AuthUnavailableError();
  if (outcome === "invalid") {
    await deps.repo.recordFailure(pre.userUuid, typed, "bad_password", meta);
    return { ok: false };
  }

  const rec = await deps.repo.recordSuccess(pre.userUuid, meta);
  if (!rec.ok) {
    await deps.gateway.signOut(); // password was right but the account may not enter (race with lock/deactivation)
    return { ok: false };
  }
  return {
    ok: true,
    authUserId: pre.userUuid,
    mustChangePassword: rec.mustChangePassword,
    redirectTo: rec.mustChangePassword ? CHANGE_PASSWORD_PATH : LANDING_PATH,
  };
}
