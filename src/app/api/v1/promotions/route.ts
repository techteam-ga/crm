import { protectedRoute } from "@/server/http/handler";
import { listPromotions } from "@/server/services/career";

export const GET = protectedRoute(
  { permission: { module: "career", action: "view" } },
  async ({ session }) => ({ promotions: await listPromotions(session.db) }),
);
