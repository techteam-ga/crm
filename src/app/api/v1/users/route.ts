import { createUserSchema, usersQuerySchema } from "@/lib/schemas";
import { createRequestAuthDeps } from "@/server/auth/deps";
import { createUser } from "@/server/auth/admin-users-service";
import { json, protectedRoute } from "@/server/http/handler";
import { createUserDb, listUsers } from "@/server/services/users";

export const GET = protectedRoute(
  { permission: { module: "settings_users", action: "view" }, query: usersQuerySchema },
  async ({ session, query }) => listUsers(session.db, query),
);

export const POST = protectedRoute(
  { permission: { module: "settings_users", action: "add" }, body: createUserSchema },
  async ({ session, body }) => {
    const created = await createUser(await createRequestAuthDeps(), createUserDb(session.db), body);
    // The temporary password appears ONLY in this response; it is never logged or stored.
    return json(
      { id: created.id, userId: body.userId, temporaryPassword: created.temporaryPassword },
      201,
    );
  },
);
