import { bookingConfirmSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { confirmBooking } from "@/server/services/bookings";

/** Convert a reservation into a booking with rate, discount and payment plan (FR-BKG-003/004). */
export const POST = protectedRoute(
  { permission: { module: "bookings", action: "add" }, body: bookingConfirmSchema },
  async ({ session, params, body }) => confirmBooking(session.db, uuidParam(params, "id"), body),
);
