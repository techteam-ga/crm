import { canViewReport, isReportType, type ReportType } from "@/lib/reports";
import { exportFormatSchema, reportQuerySchema } from "@/lib/schemas";
import { reportTable } from "@/server/exports/reports";
import { exportResponse } from "@/server/exports/respond";
import { AppError } from "@/server/http/errors";
import { pathParam, protectedRoute } from "@/server/http/handler";
import { z } from "zod";

const typeParam = z.string().refine(isReportType) as unknown as z.ZodType<ReportType>;
const query = reportQuerySchema.omit({ page: true }).extend(exportFormatSchema.shape);

/** GET /reports/{type}/export?format=xlsx|pdf: same permission and filters as the report; audited (export.generated) before delivery. */
export const GET = protectedRoute(
  { permission: { module: "reports", action: "view" }, query },
  async ({ session, params, query: q, meta }) => {
    const type = pathParam(typeParam, params, "type");
    if (!canViewReport(session.access, type))
      throw new AppError(403, "FORBIDDEN", "You do not have permission to export this report.");
    const { format, ...filters } = q;
    return exportResponse(await reportTable(session.db, type, filters), format, session.authUserId, meta);
  },
);
