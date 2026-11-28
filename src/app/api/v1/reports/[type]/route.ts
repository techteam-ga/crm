import { canViewReport, isReportType, type ReportType } from "@/lib/reports";
import { reportQuerySchema } from "@/lib/schemas";
import { AppError } from "@/server/http/errors";
import { pathParam, protectedRoute } from "@/server/http/handler";
import { runReport } from "@/server/services/reports";
import { z } from "zod";

const typeParam = z.string().refine(isReportType) as unknown as z.ZodType<ReportType>;

/** GET /reports/{type}: one page of a report. reports.view + the report's own action + view on its data module; rows are RLS-scoped to the caller. */
export const GET = protectedRoute(
  { permission: { module: "reports", action: "view" }, query: reportQuerySchema },
  async ({ session, params, query }) => {
    const type = pathParam(typeParam, params, "type");
    if (!canViewReport(session.access, type))
      throw new AppError(403, "FORBIDDEN", "You do not have permission to view this report.");
    const { page, ...filters } = query;
    return runReport(session.db, type, filters, page);
  },
);
