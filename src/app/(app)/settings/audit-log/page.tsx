import type { Metadata } from "next";
import { AuditView } from "@/components/features/audit/audit-view";
import { PageHeader } from "@/components/ui";
import { auditQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import { listAuditLogs } from "@/server/services/audit";

export const metadata: Metadata = { title: "Audit Log" };

export default async function AuditLogPage({ searchParams }: PageProps<"/settings/audit-log">) {
  const session = await requirePageSession({ module: "settings_audit_log" });
  const raw = Object.fromEntries(
    Object.entries(await searchParams)
      .map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])
      .filter(([, v]) => v),
  );
  const parsed = auditQuerySchema.safeParse(raw);
  const filters = parsed.success ? parsed.data : { page: 1 };
  const result = await listAuditLogs(session.db, filters);
  return (
    <div>
      <PageHeader title="Audit Log" description="Who did what, and when (FR-AUT-007)." />
      <AuditView
        rows={result.rows}
        total={result.total}
        pageSize={result.pageSize}
        filters={filters}
      />
    </div>
  );
}
