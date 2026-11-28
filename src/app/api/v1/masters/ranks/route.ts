import { protectedRoute } from "@/server/http/handler";
import { listRanks } from "@/server/services/masters";

/** Read-only: the nine confirmed ranks (SRS Table 7). No create/update/delete in Week 1. */
export const GET = protectedRoute(
  { permission: { module: "masters", action: "view" } },
  async ({ session }) => ({
    ranks: await listRanks(session.db),
  }),
);
