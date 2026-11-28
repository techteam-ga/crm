import { createRoleSchema } from "@/lib/schemas";
import { json, protectedRoute } from "@/server/http/handler";
import { listRoles } from "@/server/services/roles";

export const GET = protectedRoute(
  { permission: { module: "settings_roles", action: "view" } },
  async ({ session }) => ({
    roles: await listRoles(session.db),
  }),
);

export const POST = protectedRoute(
  { permission: { module: "settings_roles", action: "add" }, body: createRoleSchema },
  async ({ session, body }) => {
    // RLS + role-authority policy: panel must be allowed for the caller; the system role cannot be created.
    const { data, error } = await session.db
      .from("roles")
      .insert({ name: body.name, description: body.description ?? null, panel: body.panel })
      .select("id")
      .single();
    if (error) throw error;
    return json({ id: data.id }, 201);
  },
);
