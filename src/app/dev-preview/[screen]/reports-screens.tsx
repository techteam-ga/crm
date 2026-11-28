import type { ReactNode } from "react";
import { AdminFinance } from "@/components/features/dashboard/admin-finance";
import { SalesKpis } from "@/components/features/dashboard/sales-kpis";
import { ReportsView, ReportTabs } from "@/components/features/reports/reports-view";
import { PageHeader } from "@/components/ui";
import { PLOT_STATUSES, PLOT_STATUS_LABEL } from "@/lib/plots";
import { PAYOUT_STATUS_LABEL, type PayoutStatus } from "@/lib/sales-team";
import {
  isReportType,
  quickActions,
  REPORT_PAGE_SIZE,
  REPORTS,
  visibleReports,
  type ReportCell,
  type ReportPage,
  type ReportType,
} from "@/lib/reports";
import { buildAccess } from "@/lib/permissions";

/**
 * Reports + dashboard dev-preview screens (Phase 5, G14). FIXTURE ONLY: nothing is read from a database. The fixtures are filtered / paged here by
 * the same query parameters the real pages use, so the Playwright specs prove the filter forms, pagination, empty states, export links and the
 * permission-based tab visibility in the browser. The SQL behaviour is covered by the PGlite tests; this is NOT actual-account UAT.
 *
 *   fin-report-<type>            admin viewer (all five reports)
 *   fin-report-<type>-empty      no rows
 *   fin-report-sales-salesadmin  viewer who only holds report.sales (one tab)
 *   fin-dash-admin / fin-dash-admin-limited / fin-dash-advisor
 */
type Sp = Record<string, string | string[] | undefined>;
const one = (sp: Sp, k: string) => {
  const v = sp[k];
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.length ? s : undefined;
};
const inRange = (d: string, from?: string, to?: string) =>
  (!from || d >= from) && (!to || d <= to);
const has = (s: string | null | undefined, q?: string) =>
  !q || (s ?? "").toLowerCase().includes(q.toLowerCase());
const PROJECTS = [
  { id: "p1", name: "Eco Vista" },
  { id: "p2", name: "Green Meadows" },
];
const NAMES = ["Asha Verma", "Meera Singh", "Ravi Kumar", "Neha Rao", "Omar Sheikh"];
const day = (i: number) => `2026-10-${String(1 + (i % 28)).padStart(2, "0")}`;
const inr = (n: number) =>
  `INR ${new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2 }).format(n)}`;

const collectionRows = Array.from({ length: 30 }, (_, i) => ({
  date: day(i),
  customer: NAMES[i % 5],
  project: PROJECTS[i % 2],
  plot: `A-${(i % 9) + 1}`,
  type: i % 2 ? "Instalment" : "Booking Amount",
  mode: i % 2 ? "UPI" : "Cash",
  receipt: `DEV-RCPT-${String(i + 1).padStart(6, "0")}`,
  amount: 1000 * (i + 1) + 0.5,
}));
const outstandingRows = Array.from({ length: 30 }, (_, i) => {
  const total = i % 10 === 9 ? null : 240000 + i * 1000;
  const paid = i % 3 === 0 && total ? total : 40000 + i * 500;
  const overdue = i % 3 === 1 ? 10000 + i * 100 : 0;
  return {
    customer: NAMES[i % 5],
    project: PROJECTS[i % 2],
    plot: `B-${(i % 9) + 1}`,
    plan: i % 2 ? "EMI" : "Full payment",
    total,
    paid,
    penalty: overdue ? 200 : 0,
    outstanding: total === null ? null : total - paid + (overdue ? 200 : 0),
    overdue,
    next: i % 3 === 0 ? null : `2026-11-${String(1 + (i % 28)).padStart(2, "0")}`,
  };
});
const payoutRows = Array.from({ length: 30 }, (_, i) => ({
  no: 100 + i,
  name: NAMES[i % 5],
  code: `DEV-ASC-${String(i + 1).padStart(6, "0")}`,
  status: (["generated", "verified", "approved", "payable", "paid"] as PayoutStatus[])[i % 5],
  lines: 1 + (i % 4),
  generated: day(i),
  paidOn: i % 5 === 4 ? day(i + 2) : null,
  amount: 2500 * (i + 1),
}));

function build(type: ReportType, sp: Sp, empty: boolean): ReportPage {
  const page = Math.max(1, Number(one(sp, "page") ?? 1) || 1);
  const f = {
    project: one(sp, "project"),
    q: one(sp, "q"),
    from: one(sp, "from"),
    to: one(sp, "to"),
    status: one(sp, "status"),
  };
  const slice = <T,>(r: T[]) => r.slice((page - 1) * REPORT_PAGE_SIZE, page * REPORT_PAGE_SIZE);
  const labels = [
    f.project && `Project: ${PROJECTS.find((p) => p.id === f.project)?.name}`,
    f.q && `Customer: ${f.q}`,
    f.status && `Status: ${f.status}`,
    (f.from || f.to) && `Date: ${f.from ?? "start"} to ${f.to ?? "today"}`,
  ].filter((x): x is string => !!x);
  const base = { type, title: `${REPORTS[type].label} report`, filters: labels, page, pageSize: REPORT_PAGE_SIZE };
  if (type === "collection") {
    const rows = (empty ? [] : collectionRows).filter(
      (r) =>
        has(r.customer, f.q) && (!f.project || r.project.id === f.project) && inRange(r.date, f.from, f.to),
    );
    const total = rows.reduce((a, r) => a + Math.round(r.amount * 100), 0) / 100;
    return {
      ...base,
      columns: [
        { header: "Date" }, { header: "Customer" }, { header: "Project" }, { header: "Plot" },
        { header: "Type" }, { header: "Mode" }, { header: "Receipt no." }, { header: "Amount", kind: "money" },
      ],
      rows: slice(rows).map((r) => [r.date, r.customer, r.project.name, r.plot, r.type, r.mode, r.receipt, r.amount]),
      summary: [["Total collected", inr(total)]],
      total: rows.length,
    };
  }
  if (type === "outstanding") {
    const rows = (empty ? [] : outstandingRows).filter(
      (r) =>
        has(r.customer, f.q) &&
        (!f.project || r.project.id === f.project) &&
        (f.status !== "overdue" || r.overdue > 0) &&
        (f.status !== "open" || (r.outstanding ?? 0) > 0) &&
        (f.status !== "closed" || (r.outstanding !== null && r.outstanding <= 0)) &&
        (f.status !== "no_price" || r.total === null),
    );
    const s = (k: "paid" | "overdue") => rows.reduce((a, r) => a + r[k], 0);
    return {
      ...base,
      columns: [
        { header: "Customer" }, { header: "Project" }, { header: "Plot" }, { header: "Plan" },
        { header: "Total price", kind: "money" }, { header: "Paid", kind: "money" }, { header: "Penalty", kind: "money" },
        { header: "Outstanding", kind: "money" }, { header: "Overdue", kind: "money" }, { header: "Next due" },
      ],
      rows: slice(rows).map((r) => [r.customer, r.project.name, r.plot, r.plan, r.total, r.paid, r.penalty, r.outstanding, r.overdue, r.next]),
      summary: [["Bookings", String(rows.length)], ["Paid", inr(s("paid"))], ["Overdue", inr(s("overdue"))]],
      total: rows.length,
      note: "Total price is derived by a PLACEHOLDER rule (CD-2); a booking without a price shows Outstanding as a dash.",
    };
  }
  if (type === "accounts") {
    const k = f.from || f.to ? 0.5 : 1;
    const rows: ReportCell[][] = (empty ? [] : PROJECTS.filter((p) => !f.project || p.id === f.project)).map((p, i) => {
      const c = (i ? 450000 : 900000) * k, r = (i ? 10000 : 25000) * k, e = (i ? 80000 : 120000) * k;
      return [p.name, c, r, e, c - r - e];
    });
    const s = (i: number) => rows.reduce((a, r) => a + Number(r[i]), 0);
    return {
      ...base,
      columns: [
        { header: "Project" }, { header: "Collected", kind: "money" }, { header: "Refunds paid", kind: "money" },
        { header: "Expenses", kind: "money" }, { header: "Net", kind: "money" },
      ],
      rows,
      summary: [["Collected", inr(s(1))], ["Refunds paid", inr(s(2))], ["Expenses", inr(s(3))], ["Net", inr(s(4))]],
      total: rows.length,
    };
  }
  if (type === "payout") {
    const rows = (empty ? [] : payoutRows).filter(
      (r) => has(r.name, f.q) && (!f.status || r.status === f.status) && inRange(r.generated, f.from, f.to),
    );
    return {
      ...base,
      columns: [
        { header: "Payout no.", kind: "int" }, { header: "Associate" }, { header: "Code" }, { header: "Status" },
        { header: "Lines", kind: "int" }, { header: "Generated" }, { header: "Paid on" }, { header: "Amount", kind: "money" },
      ],
      rows: slice(rows).map((r) => [r.no, r.name, r.code, PAYOUT_STATUS_LABEL[r.status], r.lines, r.generated, r.paidOn, r.amount]),
      summary: [["Payouts", String(rows.length)], ["Total", inr(rows.reduce((a, r) => a + r.amount, 0))]],
      total: rows.length,
    };
  }
  const rows: ReportCell[][] = (empty ? [] : PROJECTS.filter((p) => !f.project || p.id === f.project)).map((p, i) => {
    const counts = [40 - i * 10, 6, 14 + i, 9, 3, 2];
    return [p.name, counts.reduce((a, b) => a + b, 0), ...counts, i ? 450000 : 900000];
  });
  return {
    ...base,
    columns: [
      { header: "Project" }, { header: "Total plots", kind: "int" },
      ...PLOT_STATUSES.map((s) => ({ header: PLOT_STATUS_LABEL[s], kind: "int" as const })),
      { header: "Collected", kind: "money" },
    ],
    rows,
    summary: [["Plots", String(rows.reduce((a, r) => a + Number(r[1]), 0))]],
    total: rows.length,
    note: "Plot counts are the current status (not date-filtered); Collected follows the date filter.",
  };
}

const ALL = (() => {
  const grants = Object.fromEntries(
    ["reports", "accounts", "commission_payout", "bookings"].map((m) => [
      m, { view: true, add: false, edit: false, delete: false, scope: "all" as const },
    ]),
  );
  return { isSystem: false, grants, actions: ["report.financial", "report.payout", "report.sales"] };
})();
const SALES_ONLY = {
  isSystem: false,
  grants: Object.fromEntries(
    ["reports", "bookings"].map((m) => [m, { view: true, add: false, edit: false, delete: false, scope: "all" as const }]),
  ),
  actions: ["report.sales"],
};

export function reportsScreen(
  screen: string,
  sp: Sp,
  Frame: (p: { active: string; children: ReactNode }) => ReactNode,
): ReactNode | null {
  if (screen === "fin-dash-admin" || screen === "fin-dash-admin-limited") {
    const limited = screen === "fin-dash-admin-limited";
    return (
      <Frame active="dashboard">
        <PageHeader title="Dashboard" />
        <AdminFinance
          data={{
            finance: limited
              ? null
              : {
                  totalRevenue: 1350000.5,
                  refundsPaid: 35000,
                  collection: { billed: 2400000, received: 1200000, pending: 1200000, overdue: 150000, percentReceived: 50 },
                },
            recentBookings: [
              { id: "b1", customerName: "Asha Verma", projectName: "Eco Vista", plotNo: "A-1", status: "booked", paidAmount: 0, paymentStatus: "no_payment", createdAt: "2026-10-12T09:00:00Z" },
              { id: "b2", customerName: "Meera Singh", projectName: "Green Meadows", plotNo: "B-4", status: "booked", paidAmount: 50000, paymentStatus: "partial", createdAt: "2026-10-10T09:00:00Z" },
              { id: "b3", customerName: "Ravi Kumar", projectName: "Eco Vista", plotNo: "A-7", status: "booked", paidAmount: 120000, paymentStatus: "paid_up", createdAt: "2026-10-08T09:00:00Z" },
            ],
            quickActions: limited
              ? quickActions(buildAccess(false, [{ module_key: "customers", can_view: true, can_add: true, can_edit: false, can_delete: false, data_scope: "all" }], []))
              : quickActions(
                  buildAccess(
                    false,
                    ["customers", "bookings", "accounts", "plots"].map((m) => ({ module_key: m, can_view: true, can_add: true, can_edit: false, can_delete: false, data_scope: "all" })),
                    [],
                  ),
                ),
          }}
        />
      </Frame>
    );
  }
  if (screen === "fin-dash-advisor")
    return (
      <Frame active="dashboard">
        <PageHeader title="Dashboard" />
        <SalesKpis data={{ customers: 12, bookings: 5, earnings: 75000, targetPercent: 40, targetCaption: "4 of 10 sales this period" }} />
      </Frame>
    );
  const m = /^fin-report-([a-z]+)(-empty|-salesadmin)?$/.exec(screen);
  if (!m || !isReportType(m[1])) return null;
  const type = m[1];
  const salesAdmin = m[2] === "-salesadmin";
  const base = `/dev-preview/${screen}`;
  const page = Math.max(1, Number(one(sp, "page") ?? 1) || 1);
  const report = build(type, sp, m[2] === "-empty");
  const f = { project: one(sp, "project"), q: one(sp, "q"), from: one(sp, "from"), to: one(sp, "to"), status: one(sp, "status"), page };
  return (
    <Frame active="reports">
      <PageHeader title="Reports" description={REPORTS[type].description} />
      <ReportTabs
        reports={visibleReports(salesAdmin ? SALES_ONLY : ALL)}
        active={type}
        basePath="/dev-preview/fin-report"
        separator="-"
      />
      <ReportsView report={report} filters={f} projects={PROJECTS} basePath={base} exportEndpoint={`/reports/${type}`} />
    </Frame>
  );
}
