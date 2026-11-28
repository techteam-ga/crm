import { protectedRoute } from "@/server/http/handler";
import { teamTree } from "@/server/services/associates";

/** Team Tree (P23): the associates the caller may see, linked by sponsor. Scope is decided by the database (all, or own + downline). */
export const GET = protectedRoute(
  { permission: { module: "associates", action: "view" } },
  async ({ session }) => teamTree(session.db),
);
