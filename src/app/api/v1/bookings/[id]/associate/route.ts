import { z } from "zod";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { setBookingAssociate } from "@/server/services/bookings";

const bodySchema = z.object({ associateId: z.uuid().nullable() }).strict();

/** Change the SELLING associate of a live booking (null = company sale). bookings.edit with full scope; the database re-checks everything. */
export const PUT = protectedRoute(
  { permission: { module: "bookings", action: "edit" }, body: bodySchema },
  async ({ session, params, body }) =>
    setBookingAssociate(session.db, uuidParam(params, "id"), body.associateId),
);
