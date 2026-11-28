import { AppError } from "@/server/http/errors";
import { protectedRoute } from "@/server/http/handler";
import { advisorDashboard } from "@/server/services/dashboard";

/** GET /dashboard/advisor (FR-RPT-005): My Customers / Bookings / Earnings / Target Progress, in the caller's own scope. */
export const GET = protectedRoute({}, async ({ session }) => {
  if (session.role.panel !== "advisor")
    throw new AppError(403, "FORBIDDEN", "This dashboard is for the Property Advisor panel.");
  const d = await advisorDashboard(session.db, session.access, session.authUserId);
  if (!d) throw new AppError(404, "NOT_FOUND", "Your login is not linked to an associate profile.");
  return d;
});
