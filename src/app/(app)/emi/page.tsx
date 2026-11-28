import type { Metadata } from "next";
import { EmiTabs, EmiView } from "@/components/features/emi/emi-view";
import { PageHeader } from "@/components/ui";
import { EMI_PANELS } from "@/lib/emi";
import { can } from "@/lib/permissions";
import { emiListQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import { listEmi } from "@/server/services/emi";
import { listProjects } from "@/server/services/projects";
import { queryParams } from "../query-params";

export const metadata: Metadata = { title: "EMI tracking" };

export default async function EmiPage({ searchParams }: PageProps<"/emi">) {
  const session = await requirePageSession({ module: "emi", panels: EMI_PANELS });
  const parsed = emiListQuerySchema.safeParse(
    queryParams(await searchParams, ["colour", "project", "q", "dueFrom", "dueTo", "page"]),
  );
  const filters = parsed.success ? parsed.data : { page: 1 };
  const [result, projects] = await Promise.all([
    listEmi(session.db, filters),
    listProjects(session.db).catch(() => []),
  ]);
  return (
    <div>
      <PageHeader
        title="EMI tracking"
        description="Bookings with an EMI schedule and their current EMI status."
      />
      <EmiTabs active="list" />
      <EmiView
        items={result.items}
        total={result.total}
        pageSize={result.pageSize}
        filters={filters}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        canAdd={can(session.access, "emi", "add")}
        canRecordPayment={can(session.access, "accounts", "add")}
      />
    </div>
  );
}
