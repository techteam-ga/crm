import { protectedRoute, uuidParam } from "@/server/http/handler";
import { getBooking } from "@/server/services/bookings";

export const GET = protectedRoute(
  { permission: { module: "bookings", action: "view" } },
  async ({ session, params }) => getBooking(session.db, uuidParam(params, "id")),
);
