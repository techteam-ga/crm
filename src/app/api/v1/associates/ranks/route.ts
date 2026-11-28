import { protectedRoute } from "@/server/http/handler";
import { listRankFilter } from "@/server/services/associates";

/** The nine ranks (code, name, level) for forms and filters. Names only: no percentage or target is read here. */
export const GET = protectedRoute(
  { permission: { module: "associates", action: "view" } },
  async ({ session }) => ({ ranks: await listRankFilter(session.db) }),
);
