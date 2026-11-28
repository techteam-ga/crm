import type { Metadata } from "next";
import { ReceiptsView } from "@/components/features/receipts/receipts-view";
import { PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import { ACCOUNTS_PANELS } from "@/lib/payments";
import { receiptListQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import { listProjects } from "@/server/services/projects";
import { listReceipts } from "@/server/services/receipts";
import { queryParams } from "../query-params";

export const metadata: Metadata = { title: "Receipts" };

export default async function ReceiptsPage({ searchParams }: PageProps<"/receipts">) {
  const session = await requirePageSession({ module: "accounts", panels: ACCOUNTS_PANELS });
  const parsed = receiptListQuerySchema.safeParse(
    queryParams(await searchParams, ["q", "project", "from", "to", "page"]),
  );
  const filters = parsed.success ? parsed.data : { page: 1 };
  const [result, projects] = await Promise.all([
    listReceipts(session.db, filters),
    listProjects(session.db).catch(() => []),
  ]);
  return (
    <div>
      <PageHeader title="Receipts" description="Money receipts, one per payment." />
      <ReceiptsView
        receipts={result.receipts}
        total={result.total}
        pageSize={result.pageSize}
        filters={filters}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        canGenerate={can(session.access, "accounts", "add")}
      />
    </div>
  );
}
