import type { AuthDeps } from "./ports";
import type { ClientMeta } from "./request-meta";

/** Explicit logout (FR-AUT-005): audit then end the session. Never throws to the caller. */
export async function logout(
  deps: AuthDeps,
  authUserId: string | null,
  meta: ClientMeta,
): Promise<void> {
  if (authUserId) {
    await deps.repo
      .auditEvent("auth.logout", authUserId, null, "success", meta)
      .catch(() => undefined);
  }
  await deps.gateway.signOut().catch(() => undefined);
}

/** Inactivity expiry: audit as auth.session_expired, then end the session. */
export async function expireSession(
  deps: AuthDeps,
  authUserId: string | null,
  meta: ClientMeta,
): Promise<void> {
  if (authUserId) {
    await deps.repo
      .auditEvent("auth.session_expired", authUserId, null, "success", meta, {
        reason: "inactivity",
      })
      .catch(() => undefined);
  }
  await deps.gateway.signOut().catch(() => undefined);
}
