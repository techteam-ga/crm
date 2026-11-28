import { protectedRoute } from "@/server/http/handler";
import { getPermissionRegistry } from "@/server/services/roles";

export const GET = protectedRoute(
  { permission: { module: "settings_roles", action: "view" } },
  async ({ session }) => getPermissionRegistry(session.db, session.access),
);
