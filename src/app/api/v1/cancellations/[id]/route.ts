import { can } from "@/lib/permissions";
import { AppError } from "@/server/http/errors";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { getCase } from "@/server/services/cancellations";

/** Needs bookings.view AND accounts.view (what the database policy requires): 403, not a misleading 404 / empty result. */
export const GET = protectedRoute(
  { permission: { module: "bookings", action: "view" } },
  async ({ session, params }) => {
    if (!can(session.access, "accounts", "view"))
      throw new AppError(403, "FORBIDDEN", "You do not have permission to do that.");
    return getCase(session.db, uuidParam(params, "id"));
  },
);
