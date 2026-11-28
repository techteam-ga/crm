import { protectedRoute, uuidParam } from "@/server/http/handler";
import { projectLayout } from "@/server/services/plots";

export const GET = protectedRoute(
  { permission: { module: "plots", action: "view" } },
  async ({ session, params }) => projectLayout(session.db, uuidParam(params, "id")),
);
