import { plotListQuerySchema, plotSchema } from "@/lib/schemas";
import { json, protectedRoute, uuidParam } from "@/server/http/handler";
import { createPlot, listPlots } from "@/server/services/plots";

export const GET = protectedRoute(
  { permission: { module: "plots", action: "view" }, query: plotListQuerySchema },
  async ({ session, params, query }) => listPlots(session.db, uuidParam(params, "id"), query),
);

export const POST = protectedRoute(
  { permission: { module: "plots", action: "add" }, body: plotSchema },
  async ({ session, params, body }) =>
    json(await createPlot(session.db, uuidParam(params, "id"), body), 201),
);
