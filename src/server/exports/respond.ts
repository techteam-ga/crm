import "server-only";
import { NextResponse } from "next/server";
import type { ClientMeta } from "@/server/auth/request-meta";
import { createSupabaseAdminClient } from "@/server/db/admin-client";
import { buildTablePdf } from "./pdf";
import { exportFilename, type ExportFormat, type ExportTable } from "./table";
import { buildXlsx } from "./xlsx";

const TYPES: Record<ExportFormat, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
};

/** Records the export (who, which export, format, row count; NEVER the filter values) through the registry-checked audit RPC. */
export async function auditExport(
  actor: string,
  t: ExportTable,
  format: ExportFormat,
  meta: ClientMeta,
) {
  const { error } = await createSupabaseAdminClient().rpc("rpc_audit_export", {
    p_actor: actor,
    p_export: t.name,
    p_format: format,
    p_rows: t.rows.length,
    p_ip: (meta.ip ?? null) as unknown as string,
    p_ua: (meta.userAgent ?? null) as unknown as string,
  });
  if (error) throw new Error(`audit write failed: ${error.message}`);
}

/**
 * The single download path for every list export. The CALLER (route) has already passed the list's own permission check and built `table`
 * through the caller's own RLS-scoped client, so a file can never contain a row the user cannot see. The audit is written BEFORE the file
 * is returned: an export that cannot be audited is not delivered.
 */
export async function exportResponse(
  t: ExportTable,
  format: ExportFormat,
  actor: string,
  meta: ClientMeta,
): Promise<NextResponse> {
  const body = format === "xlsx" ? await buildXlsx(t) : await buildTablePdf(t);
  await auditExport(actor, t, format, meta);
  return new NextResponse(Buffer.from(body), {
    status: 200,
    headers: {
      "Content-Type": TYPES[format],
      "Content-Disposition": `attachment; filename="${exportFilename(t.name, format)}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
