import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { REPORTS, type ReportFilters, type ReportType } from "@/lib/reports";
import type { Database } from "@/types/database.types";
import { filterLabels, reportSpec } from "@/server/services/reports";
import { collectPages, type ExportTable } from "./table";

/** Report export adapter: runs the SAME spec as the on-screen report (same filters, same RLS-scoped client) page by page up to the cap. */
export async function reportTable(
  db: SupabaseClient<Database>,
  type: ReportType,
  f: ReportFilters,
): Promise<ExportTable> {
  const spec = reportSpec(type);
  const { rows, truncated } = await collectPages(async (page, size) => spec.rows(db, f, page, size));
  const s = await spec.summary(db, f);
  return {
    name: `report_${type}`,
    title: `${REPORTS[type].label} report`,
    filters: await filterLabels(db, type, f),
    columns: spec.columns,
    rows,
    summary: [...s.lines, ...(s.note ? ([["Note", s.note]] as [string, string][]) : [])],
    truncated,
  };
}
