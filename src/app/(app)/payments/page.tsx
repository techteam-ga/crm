import type { Metadata } from "next";
import { PaymentsTabs } from "@/components/features/payments/payments-tabs";
import { PaymentsView } from "@/components/features/payments/payments-view";
import { PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import { ACCOUNTS_PANELS } from "@/lib/payments";
import { paymentListQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import {
  listPaymentOptions,
  listPayments,
  paymentsFilteredTotal,
} from "@/server/services/payments";
import { listProjects } from "@/server/services/projects";
import { queryParams } from "../query-params";

export const metadata: Metadata = { title: "Payments" };

export default async function PaymentsPage({ searchParams }: PageProps<"/payments">) {
  const session = await requirePageSession({ panels: ACCOUNTS_PANELS });
  const canViewPayments = can(session.access, "accounts", "view");
  if (!canViewPayments) {
    return (
      <div>
        <PageHeader title="Payments" description="Payments recorded against bookings." />
        <PaymentsTabs active="payments" />
        <p className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
          You can see the Payments area, but your role does not have permission to view payment records.
        </p>
      </div>
    );
  }
  const raw = queryParams(await searchParams, ["q", "project", "mode", "type", "from", "to", "page"]);
  const parsed = paymentListQuerySchema.safeParse(raw);
  const filters = parsed.success ? parsed.data : { page: 1 };
  const { page: _page, ...filterOnly } = filters;
  void _page;
  const [result, projects, options, total] = await Promise.all([
    listPayments(session.db, filters),
    listProjects(session.db).catch(() => []),
    listPaymentOptions(session.db).catch(() => ({ types: [], modes: [] })),
    paymentsFilteredTotal(session.db, filterOnly),
  ]);
  return (
    <div>
      <PageHeader
        title="Payments"
        description="Payments recorded against bookings."
      />
      <PaymentsTabs active="payments" />
      <PaymentsView
        payments={result.payments}
        total={result.total}
        pageSize={result.pageSize}
        filters={filters}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        modes={options.modes}
        types={options.types}
        totalAmount={total.amount}
        totalCapped={total.capped}
        canAdd={can(session.access, "accounts", "add")}
      />
    </div>
  );
}
