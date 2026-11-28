import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { LANDING_PATH } from "@/lib/constants";
import { z } from "zod";
import { CancellationDetail } from "@/components/features/cancellations/cancellation-detail";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { BOOKING_PANELS } from "@/lib/bookings";
import { RECORD_REFUND_ACTION } from "@/lib/cancellations";
import { can, hasAction } from "@/lib/permissions";
import { requirePageSession } from "@/server/auth/page-guard";
import { AppError } from "@/server/http/errors";
import { getCase } from "@/server/services/cancellations";

export const metadata: Metadata = { title: "Cancellation case" };

export default async function CancellationCasePage({ params }: PageProps<"/cancellations/[id]">) {
  const session = await requirePageSession({ module: "bookings", panels: BOOKING_PANELS });
  if (!can(session.access, "accounts", "view")) redirect(LANDING_PATH);
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const r = await getCase(session.db, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  return (
    <div>
      <PageHeader
        breadcrumbs={
          <Breadcrumb
            items={[{ label: "Cancellations", href: "/cancellations" }, { label: "Case" }]}
          />
        }
        title="Cancellation case"
        description="Frozen snapshot of the cancellation, the refund and its payments"
      />
      <CancellationDetail
        c={r.case}
        gateway={r.gateway}
        refund={r.refund}
        canAct={session.role.isSystem}
        canRefund={hasAction(session.access, RECORD_REFUND_ACTION)}
      />
    </div>
  );
}
