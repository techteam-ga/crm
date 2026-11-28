import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LedgerPicker } from "@/components/features/payments/ledger-picker";
import { LedgerView } from "@/components/features/payments/ledger-view";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { ACCOUNTS_PANELS } from "@/lib/payments";
import { ledgerPageQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import { AppError } from "@/server/http/errors";
import { customerLedger, ledgerCustomerSearch } from "@/server/services/payments";
import { queryParams } from "../query-params";

export const metadata: Metadata = { title: "Customer ledger" };

/** Receipts > Customer Ledger (BRD P21). Needs accounts.view; customers are found through the caller's own RLS-scoped view. */
export default async function GlobalLedgerPage({ searchParams }: PageProps<"/ledger">) {
  const session = await requirePageSession({ module: "accounts", panels: ACCOUNTS_PANELS });
  const parsed = ledgerPageQuerySchema.safeParse(
    queryParams(await searchParams, ["customer", "q", "from", "to", "page"]),
  );
  const f = parsed.success ? parsed.data : { page: 1 };
  if (!f.customer) {
    const results = f.q ? await ledgerCustomerSearch(session.db, f.q).catch(() => []) : null;
    return (
      <div>
        <PageHeader
          title="Customer ledger"
          description="Pick a customer to open their ledger."
        />
        <LedgerPicker term={f.q} results={results} />
      </div>
    );
  }
  const ledger = await customerLedger(session.db, f.customer, f).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  return (
    <div>
      <PageHeader
        breadcrumbs={
          <Breadcrumb
            items={[{ label: "Customer ledger", href: "/ledger" }, { label: ledger.customer.name }]}
          />
        }
        title={`${ledger.customer.name} · Ledger`}
        description="Debit and credit entries for this customer."
      />
      <LedgerView
        entries={ledger.entries}
        totals={ledger.totals}
        customerId={f.customer}
        filters={{ from: f.from, to: f.to, page: ledger.page }}
        total={ledger.total}
        pageSize={ledger.pageSize}
        basePath="/ledger"
        withCustomerParam
      />
    </div>
  );
}
