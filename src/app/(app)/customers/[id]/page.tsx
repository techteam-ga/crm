import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { CustomerDetail } from "@/components/features/customers/customer-detail";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { CUSTOMER_PANELS } from "@/lib/customers";
import { can } from "@/lib/permissions";
import { requirePageSession } from "@/server/auth/page-guard";
import { AppError } from "@/server/http/errors";
import { getCustomer, listFormOptions } from "@/server/services/customers";

export const metadata: Metadata = { title: "Customer" };

export default async function CustomerPage({ params, searchParams }: PageProps<"/customers/[id]">) {
  const session = await requirePageSession({ module: "customers", panels: CUSTOMER_PANELS });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const sp = await searchParams;
  const [customer, options] = await Promise.all([
    getCustomer(session.db, id).catch((e) => {
      if (e instanceof AppError && e.status === 404) notFound();
      throw e;
    }),
    listFormOptions(session.db),
  ]);
  return (
    <div>
      <PageHeader
        title={customer.name}
        description="Customer profile"
        breadcrumbs={
          <Breadcrumb
            items={[{ label: "Customers", href: "/customers" }, { label: customer.name }]}
          />
        }
      />
      <CustomerDetail
        customer={customer}
        sources={options.sources}
        documentTypes={options.documentTypes}
        canEdit={can(session.access, "customers", "edit")}
        canUpload={can(session.access, "customers", "add")}
        canViewLedger={can(session.access, "accounts", "view")}
        initialEdit={sp.edit === "1"}
      />
    </div>
  );
}
