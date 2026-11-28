import { protectedRoute, uuidParam } from "@/server/http/handler";
import { getReceipt } from "@/server/services/receipts";

export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" } },
  async ({ session, params }) => getReceipt(session.db, uuidParam(params, "id")),
);
