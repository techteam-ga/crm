import type { Metadata } from "next";
import { CustomersView } from "@/components/features/customers/customers-view";
import { PageHeader } from "@/components/ui";
import { CUSTOMER_PANELS } from "@/lib/customers";
import { can } from "@/lib/permissions";
import { customerListQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import { listCustomers, listFormOptions } from "@/server/services/customers";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  const session = await requirePageSession({ module: "customers", panels: CUSTOMER_PANELS });
  const sp = await searchParams;
  const raw: Record<string, string> = {};
  for (const k of ["q", "source", "page", "limit"]) {
    const v = Array.isArray(sp[k]) ? sp[k][0] : sp[k];
    if (typeof v === "string" && v) raw[k] = v;
  }
  const parsed = customerListQuerySchema.safeParse(raw);
  const filters = parsed.success ? parsed.data : { page: 1, limit: 25 };
  const [result, options] = await Promise.all([
    listCustomers(session.db, filters),
    listFormOptions(session.db),
  ]);
  return (
    <div>
      <PageHeader
        title={session.role.panel === "advisor" ? "My Customers" : "Customers"}
        description="Customer records and KYC (FR-CRM-001..005)."
      />
      <CustomersView
        customers={result.customers}
        total={result.total}
        pageSize={result.pageSize}
        filters={filters}
        sources={options.sources}
        canAdd={can(session.access, "customers", "add")}
        canEdit={can(session.access, "customers", "edit")}
      />
    </div>
  );
}
