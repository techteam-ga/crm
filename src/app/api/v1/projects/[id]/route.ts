import { projectUpdateSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { deleteProject, getProject, updateProject } from "@/server/services/projects";

export const GET = protectedRoute(
  { permission: { module: "plots", action: "view" } },
  async ({ session, params }) => ({
    project: await getProject(session.db, uuidParam(params, "id")),
  }),
);

export const PATCH = protectedRoute(
  { permission: { module: "plots", action: "edit" }, body: projectUpdateSchema },
  async ({ session, params, body }) => updateProject(session.db, uuidParam(params, "id"), body),
);

export const DELETE = protectedRoute(
  { permission: { module: "plots", action: "delete" } },
  async ({ session, params }) => deleteProject(session.db, uuidParam(params, "id")),
);
