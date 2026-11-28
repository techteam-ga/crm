import { can } from "@/lib/permissions";
import { cancellationListQuerySchema, exportFormatSchema } from "@/lib/schemas";
import { cancellationsTable } from "@/server/exports/finance";
import { exportResponse } from "@/server/exports/respond";
import { AppError } from "@/server/http/errors";
import { protectedRoute } from "@/server/http/handler";

const query = cancellationListQuerySchema.omit({ page: true }).extend(exportFormatSchema.shape);

/** Cancellations export (xlsx / pdf): same permissions (bookings.view AND accounts.view), filters and RLS as GET /cancellations; audited. */
export const GET = protectedRoute(
  { permission: { module: "bookings", action: "view" }, query },
  async ({ session, query: q, meta }) => {
    if (!can(session.access, "accounts", "view"))
      throw new AppError(403, "FORBIDDEN", "You do not have permission to do that.");
    const { format, ...filters } = q;
    return exportResponse(await cancellationsTable(session.db, filters), format, session.authUserId, meta);
  },
);
