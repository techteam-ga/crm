import { Award, BadgeIndianRupee, CalendarCheck, Contact } from "lucide-react";
import Link from "next/link";
import { StatCard } from "@/components/ui";
import { formatInt, formatRupees } from "@/lib/format";

export type SalesKpiData = {
  customers: number;
  bookings: number;
  earnings: number;
  targetPercent: number | null;
  targetCaption: string;
};

/** Property Advisor dashboard KPIs (SRS Table 13): My Customers, My Bookings, My Earnings and the half-yearly Target Progress. Real figures only. */
export function SalesKpis({ data }: { data: SalesKpiData }) {
  return (
    <section aria-label="My sales" className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="sales-kpis">
      <Link href="/customers">
        <StatCard testId="kpi-customers" label="My Customers" value={formatInt(data.customers)} icon={<Contact className="h-5 w-5" />} />
      </Link>
      <Link href="/bookings">
        <StatCard testId="kpi-bookings" label="My Bookings" value={formatInt(data.bookings)} icon={<CalendarCheck className="h-5 w-5" />} tone="info" />
      </Link>
      <Link href="/commissions">
        <StatCard testId="kpi-earnings" label="My Earnings" value={formatRupees(data.earnings)} icon={<BadgeIndianRupee className="h-5 w-5" />} tone="gold" />
      </Link>
      <Link href="/career">
        <StatCard
          testId="kpi-target"
          label="Target Progress"
          value={data.targetPercent === null ? "—" : `${data.targetPercent}%`}
          caption={data.targetCaption}
          icon={<Award className="h-5 w-5" />}
        />
      </Link>
    </section>
  );
}
