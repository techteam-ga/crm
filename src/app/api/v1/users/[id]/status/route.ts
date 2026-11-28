import { userStatusSchema } from "@/lib/schemas";
import { createRequestAuthDeps } from "@/server/auth/deps";
import { setUserStatus } from "@/server/auth/admin-users-service";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { createUserDb } from "@/server/services/users";

export const POST = protectedRoute(
  { permission: { module: "settings_users", action: "edit" }, body: userStatusSchema },
  async ({ session, body, params }) => {
    await setUserStatus(
      await createRequestAuthDeps(),
      createUserDb(session.db),
      uuidParam(params, "id"),
      body.status,
    );
    return { status: body.status };
  },
);
