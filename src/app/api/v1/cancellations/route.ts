import { cancellationListQuerySchema, cancellationOpenSchema } from "@/lib/schemas";
import { can } from "@/lib/permissions";
import { AppError } from "@/server/http/errors";
import { json, protectedRoute } from "@/server/http/handler";
import { listCases, openCase } from "@/server/services/cancellations";

/** Needs bookings.view AND accounts.view: the database (RLS) shows cases only to such holders, so refuse with 403 instead of an empty list. */
export const GET = protectedRoute(
  { permission: { module: "bookings", action: "view" }, query: cancellationListQuerySchema },
  async ({ session, query }) => {
    if (!can(session.access, "accounts", "view"))
      throw new AppError(403, "FORBIDDEN", "You do not have permission to do that.");
    return listCases(session.db, query);
  },
);

/** Open a cancellation case (calculate; hold if deductions exceed the amount paid). Super Admin ONLY (hard check in the route and the database). */
export const POST = protectedRoute(
  { superAdminOnly: true, body: cancellationOpenSchema },
  async ({ session, body }) => {
    const r = await openCase(session.db, body);
    return json(r, r.replayed ? 200 : 201);
  },
);
