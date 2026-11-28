import { NextResponse } from "next/server";
import { salesQuerySchema } from "@/lib/schemas";
import { SALES_PANELS } from "@/lib/sales-team";
import { AppError } from "@/server/http/errors";
import { protectedRoute } from "@/server/http/handler";
import { pageSalesReport, salesCsv, salesReport } from "@/server/services/sales";

/** Sales Tracking (FR-SLS-001): by individual, team, rank or project for a date range. Scope is the caller's booking scope (database RLS). `format=csv` exports. */
export const GET = protectedRoute(
  { permission: { module: "bookings", action: "view" }, query: salesQuerySchema },
  async ({ session, query }) => {
    if (!(SALES_PANELS as readonly string[]).includes(session.role.panel))
      throw new AppError(403, "FORBIDDEN", "You do not have permission to do that.");
    const report = await salesReport(session.db, query);
    if (query.format === "csv")
      return new NextResponse(salesCsv(report), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="sales-${query.view}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    return pageSalesReport(report, query.page);
  },
);
