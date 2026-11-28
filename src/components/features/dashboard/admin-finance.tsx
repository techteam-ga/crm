import { BadgeIndianRupee, HandCoins, Percent, Wallet } from "lucide-react";
import Link from "next/link";
import {
  Badge,
  buttonVariants,
  Card,
  CardHeader,
  EmptyState,
  StatCard,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/ui";
import { formatDate, formatRupees } from "@/lib/format";
import { PAYMENT_STATUS_LABEL, type AdminDashboard } from "@/lib/reports";

const TONE = { no_payment: "neutral", partial: "partial", paid_up: "paid" } as const;

/**
 * Admin dashboard finance widgets (BRD 8.3, FR-RPT-004): Total Revenue, Pending Payment, Payment Collection (billed / received / pending / % received),
 * Recent Bookings with payment status and Quick Actions. A section is rendered only when the server returned it (the viewer holds the permission);
 * nothing is estimated. Collection is measured against the explicit EMI schedule (booking price is client-blocked, CD-2).
 */
export function AdminFinance({ data }: { data: AdminDashboard }) {
  const f = data.finance;
  return (
    <div className="space-y-4" data-testid="admin-finance">
      {f && (
        <section aria-label="Finance" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            testId="kpi-revenue"
            label="Total Revenue"
            value={formatRupees(f.totalRevenue)}
            caption={`Refunds paid ${formatRupees(f.refundsPaid)} (not netted)`}
            icon={<BadgeIndianRupee className="h-5 w-5" />}
            tone="gold"
          />
          <StatCard
            testId="kpi-pending"
            label="Pending Payment"
            value={formatRupees(f.collection.pending)}
            caption={`Overdue ${formatRupees(f.collection.overdue)}`}
            icon={<Wallet className="h-5 w-5" />}
            tone="info"
          />
          <StatCard
            testId="kpi-received"
            label="Payment Received"
            value={formatRupees(f.collection.received)}
            caption={`Billed ${formatRupees(f.collection.billed)}`}
            icon={<HandCoins className="h-5 w-5" />}
          />
          <StatCard
            testId="kpi-percent"
            label="Payment Collection"
            value={f.collection.percentReceived === null ? "—" : `${f.collection.percentReceived}%`}
            caption="Received of billed (EMI schedule)"
            icon={<Percent className="h-5 w-5" />}
          />
        </section>
      )}
      {data.quickActions.length > 0 && (
        <Card>
          <CardHeader title="Quick Actions" className="mb-3" />
          <div className="flex flex-wrap gap-2" data-testid="quick-actions">
            {data.quickActions.map((a) => (
              <Link
                key={a.key}
                href={a.href}
                data-testid={`qa-${a.key}`}
                className={buttonVariants({
                  variant: a.key === "create_booking" ? "gold" : "outline",
                })}
              >
                {a.label}
              </Link>
            ))}
          </div>
        </Card>
      )}
      {data.recentBookings && (
        <Card className="p-0">
          <CardHeader title="Recent Bookings" className="px-4 pt-4" />
          {data.recentBookings.length === 0 ? (
            <EmptyState title="No bookings yet" description="New bookings appear here." />
          ) : (
            <Table cards>
              <caption className="sr-only">Recent bookings with payment status</caption>
              <THead>
                <tr>
                  <Th>Customer</Th>
                  <Th className="hidden md:table-cell">Project · Plot</Th>
                  <Th className="hidden sm:table-cell">Booked</Th>
                  <Th>Payment</Th>
                </tr>
              </THead>
              <TBody>
                {data.recentBookings.map((b) => (
                  <Tr key={b.id}>
                    <Td className="[overflow-wrap:anywhere]">
                      <Link href={`/bookings/${b.id}`} className="text-primary hover:underline">
                        {b.customerName ?? "Customer"}
                      </Link>
                    </Td>
                    <Td label="Project · Plot" className="hidden md:table-cell">
                      {[b.projectName, b.plotNo && `Plot ${b.plotNo}`]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </Td>
                    <Td label="Booked" className="hidden whitespace-nowrap sm:table-cell">
                      {formatDate(b.createdAt)}
                    </Td>
                    <Td label="Payment">
                      <Badge tone={TONE[b.paymentStatus]}>
                        {PAYMENT_STATUS_LABEL[b.paymentStatus]}
                      </Badge>
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      )}
    </div>
  );
}
