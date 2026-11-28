import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EmptyState, PageHeader } from "@/components/ui";
import { LANDING_PATH } from "@/lib/constants";
import { visibleReports } from "@/lib/reports";
import { requirePageSession } from "@/server/auth/page-guard";

export const metadata: Metadata = { title: "Reports" };

/** Reports landing (P33): forwards to the first report this viewer may open. */
export default async function ReportsPage() {
  const session = await requirePageSession({ module: "reports" });
  const first = visibleReports(session.access)[0];
  if (first) redirect(`/reports/${first.key}`);
  return (
    <div>
      <PageHeader title="Reports" />
      <EmptyState
        title="No reports available"
        description="Your role does not include any report. Ask an administrator if you need one."
        action={<a href={LANDING_PATH}>Back to dashboard</a>}
      />
    </div>
  );
}
