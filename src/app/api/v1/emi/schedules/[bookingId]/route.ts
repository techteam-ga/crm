import { protectedRoute, uuidParam } from "@/server/http/handler";
import { getSchedule } from "@/server/services/emi";

export const GET = protectedRoute(
  { permission: { module: "emi", action: "view" } },
  async ({ session, params }) => getSchedule(session.db, uuidParam(params, "bookingId")),
);
