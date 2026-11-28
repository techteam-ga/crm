import { AppError } from "@/server/http/errors";
import { protectedRoute } from "@/server/http/handler";
import { adminDashboard } from "@/server/services/dashboard";

/** GET /dashboard/admin (FR-RPT-004): finance widgets for the admin panel. Each section is returned only if the viewer holds that module's view. */
export const GET = protectedRoute({}, async ({ session }) => {
  if (session.role.panel !== "admin")
    throw new AppError(403, "FORBIDDEN", "This dashboard is for the administration panel.");
  return adminDashboard(session.db, session.access);
});
