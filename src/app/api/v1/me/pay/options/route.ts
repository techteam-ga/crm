import { protectedRoute } from "@/server/http/handler";
import { myCustomer, payChoices } from "@/server/services/portal";

/** Pay Now picker data: own confirmed bookings + their unpaid instalments + active payment types / modes. */
export const GET = protectedRoute(
  { permission: { module: "online_payments", action: "add" } },
  async ({ session }) => {
    const me = await myCustomer(session.db, session.authUserId);
    return payChoices(session.db, me.id);
  },
);
