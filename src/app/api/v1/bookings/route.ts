import { bookingListQuerySchema } from "@/lib/schemas";
import { protectedRoute } from "@/server/http/handler";
import { listBookings } from "@/server/services/bookings";

export const GET = protectedRoute(
  { permission: { module: "bookings", action: "view" }, query: bookingListQuerySchema },
  async ({ session, query }) => listBookings(session.db, query),
);
