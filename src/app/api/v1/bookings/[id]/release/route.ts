import { protectedRoute, uuidParam } from "@/server/http/handler";
import { releaseReservation } from "@/server/services/bookings";

/** Release an EXPIRED reservation back to Available inventory (FR-BKG-002). */
export const POST = protectedRoute(
  { permission: { module: "bookings", action: "edit" } },
  async ({ session, params }) => releaseReservation(session.db, uuidParam(params, "id")),
);
