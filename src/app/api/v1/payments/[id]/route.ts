import { protectedRoute, uuidParam } from "@/server/http/handler";
import { getPayment } from "@/server/services/payments";

export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" } },
  async ({ session, params }) => getPayment(session.db, uuidParam(params, "id")),
);
