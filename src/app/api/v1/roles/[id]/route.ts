import { updateRoleSchema } from "@/lib/schemas";
import { AppError } from "@/server/http/errors";
import { protectedRoute, uuidParam } from "@/server/http/handler";

export const PATCH = protectedRoute(
  { permission: { module: "settings_roles", action: "edit" }, body: updateRoleSchema },
  async ({ session, body, params }) => {
    const id = uuidParam(params, "id");
    const patch: {
      name?: string;
      description?: string | null;
      panel?: string;
      is_active?: boolean;
    } = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.description !== undefined) patch.description = body.description;
    if (body.panel !== undefined) patch.panel = body.panel;
    if (body.isActive !== undefined) patch.is_active = body.isActive;
    const { data, error } = await session.db.from("roles").update(patch).eq("id", id).select("id");
    if (error) throw error;
    // 0 rows = not found, system role, or outside the caller's authority (RLS) — indistinguishable by design.
    if (!data?.length)
      throw new AppError(404, "NOT_FOUND", "Role not found or you cannot change it.");
    return { id };
  },
);

export const DELETE = protectedRoute(
  { permission: { module: "settings_roles", action: "delete" } },
  async ({ session, params }) => {
    const id = uuidParam(params, "id");
    const { data, error } = await session.db.from("roles").delete().eq("id", id).select("id");
    if (error) throw error;
    if (!data?.length)
      throw new AppError(404, "NOT_FOUND", "Role not found or you cannot delete it.");
    return { id };
  },
);
