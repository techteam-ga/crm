import type { Metadata } from "next";
import { OnlinePaymentsView } from "@/components/features/gateway/online-payments-view";
import { PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import { ACCOUNTS_PANELS } from "@/lib/payments";
import { gatewayListQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import { gatewayConfig, listGatewayTransactions } from "@/server/services/gateway";
import { listProjects } from "@/server/services/projects";
import { queryParams } from "../query-params";

export const metadata: Metadata = { title: "Online Payments" };

export default async function OnlinePaymentsPage({ searchParams }: PageProps<"/online-payments">) {
  const session = await requirePageSession({ module: "online_payments", panels: ACCOUNTS_PANELS });
  const parsed = gatewayListQuerySchema.safeParse(
    queryParams(await searchParams, ["status", "q", "project", "from", "to", "page"]),
  );
  const filters = parsed.success ? parsed.data : { page: 1 };
  const [result, config, projects] = await Promise.all([
    listGatewayTransactions(session.db, filters),
    gatewayConfig(session.db),
    listProjects(session.db).catch(() => []),
  ]);
  return (
    <div>
      <PageHeader
        title="Online Payments"
        description="Online gateway transactions and their status."
      />
      <OnlinePaymentsView
        transactions={result.transactions}
        total={result.total}
        pageSize={result.pageSize}
        page={filters.page}
        status={filters.status}
        project={filters.project}
        q={filters.q}
        from={filters.from}
        to={filters.to}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        config={config}
        canStart={can(session.access, "accounts", "add")}
      />
    </div>
  );
}
