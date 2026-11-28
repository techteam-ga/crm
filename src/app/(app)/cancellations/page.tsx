import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LANDING_PATH } from "@/lib/constants";
import { can } from "@/lib/permissions";
import { CancellationsView } from "@/components/features/cancellations/cancellations-view";
import { PageHeader } from "@/components/ui";
import { BOOKING_PANELS } from "@/lib/bookings";
import { cancellationListQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import { listCases } from "@/server/services/cancellations";
import { listProjects } from "@/server/services/projects";
import { queryParams } from "../query-params";

export const metadata: Metadata = { title: "Cancellations" };

export default async function CancellationsPage({ searchParams }: PageProps<"/cancellations">) {
  const session = await requirePageSession({ module: "bookings", panels: BOOKING_PANELS });
  if (!can(session.access, "accounts", "view")) redirect(LANDING_PATH);
  const parsed = cancellationListQuerySchema.safeParse(
    queryParams(await searchParams, ["state", "project", "q", "from", "to", "page"]),
  );
  const filters = parsed.success ? parsed.data : { page: 1 };
  const [result, projects] = await Promise.all([
    listCases(session.db, filters),
    listProjects(session.db).catch(() => []),
  ]);
  return (
    <div>
      <PageHeader
        title="Cancellations"
        description="Booking cancellations and their refunds. Only the Super Admin can open, approve, withdraw or complete a case."
      />
      <CancellationsView
        cases={result.cases}
        total={result.total}
        pageSize={result.pageSize}
        page={filters.page}
        state={filters.state}
        project={filters.project}
        q={filters.q}
        from={filters.from}
        to={filters.to}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        canOpen={session.role.isSystem}
      />
    </div>
  );
}
