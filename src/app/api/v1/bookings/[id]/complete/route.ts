import { json, protectedRoute, uuidParam } from "@/server/http/handler";
import { completeBooking } from "@/server/services/bookings";

/**
 * Mark Registration Complete (BRD P13, FR-BKG-006). Needs bookings.edit; the database function re-checks permission and scope, requires outstanding = 0
 * (PLACEHOLDER setting), moves the plot to Sold and audits. 200 = it was already completed (idempotent).
 */
export const POST = protectedRoute(
  { permission: { module: "bookings", action: "edit" } },
  async ({ session, params }) => {
    const r = await completeBooking(session.db, uuidParam(params, "id"));
    return json(r, r.replayed ? 200 : 201);
  },
);
