import { projectSchema } from "@/lib/schemas";
import { json, protectedRoute } from "@/server/http/handler";
import { createProject, listProjects } from "@/server/services/projects";

export const GET = protectedRoute(
  { permission: { module: "plots", action: "view" } },
  async ({ session }) => ({
    projects: await listProjects(session.db),
  }),
);

export const POST = protectedRoute(
  { permission: { module: "plots", action: "add" }, body: projectSchema },
  async ({ session, body }) => json(await createProject(session.db, body), 201),
);
