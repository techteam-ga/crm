import { AuthUnavailableError, type AuthDeps } from "./ports";
import { validateNewPassword } from "./password-policy";
import type { ClientMeta } from "./request-meta";
import { AppError } from "@/server/http/errors";

export type PasswordChangeInput = { currentPassword: string; newPassword: string };

/**
 * FR-AUT-003: change the signed-in user's own password (forced on first login / after reset).
 * The current password is re-verified on a throw-away client; a wrong value counts toward the lockout like a
 * failed login, so a stolen session cannot be used to brute-force the password.
 */
export async function changeOwnPassword(
  deps: AuthDeps,
  who: { authUserId: string; userId: string },
  input: PasswordChangeInput,
  meta: ClientMeta,
): Promise<void> {
  const settings = await deps.repo.getSecuritySettings();
  const problems = validateNewPassword(input.newPassword, {
    minLength: settings.passwordMinLength,
    currentPassword: input.currentPassword,
  });
  if (problems.length)
    throw new AppError(422, "WEAK_PASSWORD", problems[0], { newPassword: problems });

  const email = await deps.admin.getEmail(who.authUserId);
  if (!email) throw new AuthUnavailableError("Auth account missing for profile");

  const check = await deps.gateway.verifyPassword(email, input.currentPassword);
  if (check === "error") throw new AuthUnavailableError();
  if (check === "invalid") {
    await deps.repo.recordFailure(who.authUserId, who.userId, "bad_password", meta);
    throw new AppError(422, "CURRENT_PASSWORD_INCORRECT", "The current password is incorrect.", {
      currentPassword: ["The current password is incorrect."],
    });
  }

  if (!(await deps.gateway.updatePassword(input.newPassword))) throw new AuthUnavailableError();
  await deps.repo.completePasswordChange(who.authUserId, meta);
  await deps.gateway.signOutOthers().catch(() => undefined); // best effort: end every other session
}
