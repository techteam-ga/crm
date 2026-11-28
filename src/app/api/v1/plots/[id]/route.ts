import { plotUpdateSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { getPlot, updatePlot } from "@/server/services/plots";

export const GET = protectedRoute(
  { permission: { module: "plots", action: "view" } },
  async ({ session, params }) => getPlot(session.db, uuidParam(params, "id")),
);

/** Edit attributes and/or block / unblock (`status` accepts only "available" | "blocked"; FR-PLT-006). */
export const PATCH = protectedRoute(
  { permission: { module: "plots", action: "edit" }, body: plotUpdateSchema },
  async ({ session, params, body }) => updatePlot(session.db, uuidParam(params, "id"), body),
);
