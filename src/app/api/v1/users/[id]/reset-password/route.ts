import { resetPasswordSchema } from "@/lib/schemas";
import { createRequestAuthDeps } from "@/server/auth/deps";
import { resetPassword } from "@/server/auth/admin-users-service";
import { protectedRoute, uuidParam } from "@/server/http/handler";

/** Super Admin only (server check here + SQL check inside rpc_auth_mark_password_reset). */
export const POST = protectedRoute(
  { superAdminOnly: true, body: resetPasswordSchema },
  async ({ session, body, params, meta }) => {
    const result = await resetPassword(
      await createRequestAuthDeps(),
      { authUserId: session.authUserId, isSuperAdmin: session.role.isSystem },
      uuidParam(params, "id"),
      meta,
      body.temporaryPassword,
    );
    return { temporaryPassword: result.temporaryPassword }; // shown once; not stored anywhere
  },
);
