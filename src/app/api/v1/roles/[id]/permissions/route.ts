import { permissionGridSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { getRolePermissions, replaceRolePermissions } from "@/server/services/roles";

export const GET = protectedRoute(
  { permission: { module: "settings_roles", action: "view" } },
  async ({ session, params }) => getRolePermissions(session.db, uuidParam(params, "id")),
);

/**
 * Atomic save through app.replace_role_permissions: requires settings_roles.edit AND, for non-Super-Admins, that every
 * module bit, data scope and special action granted is one the caller holds ("cannot grant what you do not hold").
 */
export const PUT = protectedRoute(
  { permission: { module: "settings_roles", action: "edit" }, body: permissionGridSchema },
  async ({ session, body, params }) => {
    await replaceRolePermissions(session.db, uuidParam(params, "id"), body.grid, body.actions);
    return { saved: true };
  },
);
