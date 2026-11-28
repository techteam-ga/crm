import { protectedRoute, uuidParam } from "@/server/http/handler";
import { cancelAndRelease } from "@/server/services/cancellations";

/** Cancel & Release (SRS §14 POST /bookings/{id}/cancel, split into its own audited step): the ONLY path that cancels a booking and releases its plot. */
export const POST = protectedRoute({ superAdminOnly: true }, async ({ session, params }) =>
  cancelAndRelease(session.db, uuidParam(params, "id")),
);
