import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { LedgerView } from "@/components/features/payments/ledger-view";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { CUSTOMER_PANELS } from "@/lib/customers";
import { requirePageSession } from "@/server/auth/page-guard";
import { AppError } from "@/server/http/errors";
import { ledgerPageQuerySchema } from "@/lib/schemas";
import { customerLedger } from "@/server/services/payments";
import { queryParams } from "../../../query-params";

export const metadata: Metadata = { title: "Customer ledger" };

export default async function CustomerLedgerPage({
  params,
  searchParams,
}: PageProps<"/customers/[id]/ledger">) {
  // Needs the accounts permission (the ledger is financial data) AND a staff panel.
  const session = await requirePageSession({ module: "accounts", panels: CUSTOMER_PANELS });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const parsed = ledgerPageQuerySchema.safeParse(
    queryParams(await searchParams, ["from", "to", "page"]),
  );
  const filters = parsed.success ? parsed.data : { page: 1 };
  const ledger = await customerLedger(session.db, id, filters).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  return (
    <div>
      <PageHeader
        breadcrumbs={
          <Breadcrumb
            items={[
              { label: "Customers", href: "/customers" },
              { label: ledger.customer.name, href: `/customers/${id}` },
              { label: "Ledger" },
            ]}
          />
        }
        title={`${ledger.customer.name} · Ledger`}
        description="Debit / credit entries (FR-ACC-002)."
      />
      <LedgerView
        entries={ledger.entries}
        totals={ledger.totals}
        customerId={id}
        filters={{ from: filters.from, to: filters.to, page: ledger.page }}
        total={ledger.total}
        pageSize={ledger.pageSize}
        basePath={`/customers/${id}/ledger`}
      />
    </div>
  );
}
