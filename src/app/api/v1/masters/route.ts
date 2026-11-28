import { protectedRoute } from "@/server/http/handler";
import { listMasterTypes } from "@/server/services/masters";

export const GET = protectedRoute(
  { permission: { module: "masters", action: "view" } },
  async ({ session }) => ({
    types: await listMasterTypes(session.db),
  }),
);
