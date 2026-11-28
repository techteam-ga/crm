import { protectedRoute } from "@/server/http/handler";
import { myBookings, myCustomer } from "@/server/services/portal";

/** BRD §14 GET /me/bookings: the signed-in customer's OWN bookings. The customer is derived from the login link (never from the request). */
export const GET = protectedRoute(
  { permission: { module: "bookings", action: "view" } },
  async ({ session }) => {
    const me = await myCustomer(session.db, session.authUserId);
    return { customer: me, bookings: await myBookings(session.db, me.id) };
  },
);
