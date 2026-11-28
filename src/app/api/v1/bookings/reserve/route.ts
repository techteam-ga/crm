import { bookingReserveSchema } from "@/lib/schemas";
import { json, protectedRoute } from "@/server/http/handler";
import { reservePlot } from "@/server/services/bookings";

/** Reserve a plot for a customer (FR-BKG-001). Plot status changes only inside the database function. */
export const POST = protectedRoute(
  { permission: { module: "bookings", action: "add" }, body: bookingReserveSchema },
  async ({ session, body }) => json(await reservePlot(session.db, body), 201),
);
