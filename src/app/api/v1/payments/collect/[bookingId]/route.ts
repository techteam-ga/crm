import { protectedRoute, uuidParam } from "@/server/http/handler";
import { AppError } from "@/server/http/errors";
import { bookingOutstanding } from "@/server/services/outstanding";
import { bookingPayments } from "@/server/services/payments";

/** Payment Collect › View details: one booking's money summary and its payment history (accounts.view; RLS decides visibility). */
export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" } },
  async ({ session, params }) => {
    const id = uuidParam(params, "bookingId");
    const [summary, history] = await Promise.all([
      bookingOutstanding(session.db, id),
      bookingPayments(session.db, id),
    ]);
    if (!summary) throw new AppError(404, "NOT_FOUND", "Booking not found.");
    return { summary, payments: history.payments, paymentCount: history.summary.paymentCount };
  },
);
