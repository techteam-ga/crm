import { randomUUID } from "node:crypto";
import { AppError } from "@/server/http/errors";
import { generateTemporaryPassword, validateNewPassword } from "./password-policy";
import type { AuthDeps } from "./ports";
import type { ClientMeta } from "./request-meta";

/** Minimal slice of the user-scoped (RLS) database client these flows need. Implemented in services/users.ts. */
export interface UserDb {
  insertProfile(row: {
    id: string;
    user_id: string;
    full_name: string;
    role_id: string;
  }): Promise<void>;
  setStatus(target: string, status: "active" | "inactive"): Promise<void>;
  assignableRoleIds(): Promise<string[]>;
}

export type CreateUserInput = {
  userId: string;
  fullName: string;
  roleId: string;
  temporaryPassword?: string;
};

/**
 * FR-ROL-005 / FR-AUT-001: Super Admin (or a delegate with settings_users.add) creates a user.
 *
 * Supabase Auth and Postgres cannot share a transaction, so this is a saga with compensation:
 *   1. create the Auth account (service role)         — email is a random, unguessable internal address
 *   2. insert the public.users profile UNDER THE CALLER'S JWT  — RLS, role-authority and guard triggers apply
 *   3. if step 2 fails, delete the Auth account again (compensation)
 * Failure modes: (a) step 2 rejected -> Auth user removed, caller gets the DB reason; (b) compensation itself
 * fails -> an ORPHAN Auth user with no profile exists; it cannot log in (no profile = no access) and is logged with
 * its id for manual cleanup; (c) the server dies between 1 and 3 -> same orphan, same harmlessness.
 * The temporary password is returned ONCE to the caller and is never logged or stored.
 */
export async function createUser(
  deps: AuthDeps,
  db: UserDb,
  input: CreateUserInput,
): Promise<{ id: string; temporaryPassword: string }> {
  const settings = await deps.repo.getSecuritySettings();
  const temporaryPassword = input.temporaryPassword ?? generateTemporaryPassword();
  if (input.temporaryPassword !== undefined) {
    const problems = validateNewPassword(input.temporaryPassword, {
      minLength: settings.passwordMinLength,
    });
    if (problems.length)
      throw new AppError(422, "WEAK_PASSWORD", problems[0], { temporaryPassword: problems });
  }

  // Friendly early refusal; the database trigger remains the authority.
  const assignable = await db.assignableRoleIds();
  if (!assignable.includes(input.roleId)) {
    throw new AppError(403, "ROLE_OUTSIDE_AUTHORITY", "You cannot assign that role.");
  }

  const created = await deps.admin.createUser(
    `${randomUUID()}@users.signature.invalid`,
    temporaryPassword,
  );
  try {
    await db.insertProfile({
      id: created.id,
      user_id: input.userId,
      full_name: input.fullName,
      role_id: input.roleId,
    });
  } catch (err) {
    try {
      await deps.admin.deleteUser(created.id);
    } catch {
      console.error(
        `ORPHAN_AUTH_USER: could not remove auth account ${created.id} after a failed profile insert`,
      );
    }
    throw err;
  }
  return { id: created.id, temporaryPassword };
}

/**
 * FR-AUT-004: Super Admin resets ANOTHER user's password. The Auth password is set first, then the state change +
 * audit (auth.password_reset) is recorded in one SQL transaction. If the second step fails the temporary password
 * was never revealed, so the account is merely unreachable until the reset is retried (safe + idempotent).
 */
export async function resetPassword(
  deps: AuthDeps,
  actor: { authUserId: string; isSuperAdmin: boolean },
  targetId: string,
  meta: ClientMeta,
  provided?: string,
): Promise<{ temporaryPassword: string }> {
  if (!actor.isSuperAdmin)
    throw new AppError(403, "FORBIDDEN", "Only a Super Admin can reset passwords.");
  if (actor.authUserId === targetId)
    throw new AppError(403, "FORBIDDEN", "Use Change Password for your own account.");
  const settings = await deps.repo.getSecuritySettings();
  const temporaryPassword = provided ?? generateTemporaryPassword();
  if (provided !== undefined) {
    const problems = validateNewPassword(provided, { minLength: settings.passwordMinLength });
    if (problems.length)
      throw new AppError(422, "WEAK_PASSWORD", problems[0], { temporaryPassword: problems });
  }
  await deps.admin.setPassword(targetId, temporaryPassword);
  await deps.repo.markPasswordReset(actor.authUserId, targetId, meta);
  return { temporaryPassword };
}

/** FR-AUT-004: deactivate / reactivate. DB first (guards + audit), then block/unblock the Auth account. */
export async function setUserStatus(
  deps: AuthDeps,
  db: UserDb,
  targetId: string,
  status: "active" | "inactive",
): Promise<void> {
  await db.setStatus(targetId, status);
  try {
    await deps.admin.setBanned(targetId, status === "inactive");
  } catch {
    // The profile is already inactive, which every request checks; the Auth ban is belt-and-braces.
    console.error(`AUTH_BAN_SYNC_FAILED: user ${targetId} status=${status}`);
  }
}

export async function unlockUser(
  deps: AuthDeps,
  actor: { authUserId: string; isSuperAdmin: boolean },
  targetId: string,
  meta: ClientMeta,
): Promise<boolean> {
  if (!actor.isSuperAdmin)
    throw new AppError(403, "FORBIDDEN", "Only a Super Admin can unlock accounts.");
  return deps.repo.unlockUser(actor.authUserId, targetId, meta);
}
