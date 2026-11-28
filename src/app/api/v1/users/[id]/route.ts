import { updateUserSchema } from "@/lib/schemas";
import { AppError } from "@/server/http/errors";
import { protectedRoute, uuidParam } from "@/server/http/handler";

export const PATCH = protectedRoute(
  { permission: { module: "settings_users", action: "edit" }, body: updateUserSchema },
  async ({ session, body, params }) => {
    const id = uuidParam(params, "id");
    const patch: { full_name?: string; role_id?: string } = {};
    if (body.fullName !== undefined) patch.full_name = body.fullName;
    if (body.roleId !== undefined) patch.role_id = body.roleId;
    const { data, error } = await session.db.from("users").update(patch).eq("id", id).select("id");
    if (error) throw error;
    if (!data?.length) throw new AppError(404, "NOT_FOUND", "User not found.");
    return { id };
  },
);
