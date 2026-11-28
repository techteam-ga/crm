import { createRequestAuthDeps } from "@/server/auth/deps";
import { unlockUser } from "@/server/auth/admin-users-service";
import { protectedRoute, uuidParam } from "@/server/http/handler";

export const POST = protectedRoute({ superAdminOnly: true }, async ({ session, params, meta }) => ({
  unlocked: await unlockUser(
    await createRequestAuthDeps(),
    { authUserId: session.authUserId, isSuperAdmin: session.role.isSystem },
    uuidParam(params, "id"),
    meta,
  ),
}));
