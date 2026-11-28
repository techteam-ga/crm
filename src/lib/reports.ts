import { can, hasAction, type Access } from "@/lib/permissions";

/**
 * Reports (FR-RPT-001, 002; BRD P33). One registry shared by the pages, the API routes and the sidebar. Visibility is PERMISSION based, never role
 * name based: a report needs (a) the `reports` module view grant, (b) its own special action, and (c) view on the module whose data it reads. The
 * data itself is always read through the caller's RLS-scoped client, so a report can never show more than the underlying list.
 * Action split is a PLACEHOLDER (BRD Table 9 states Reports cells as text): see supabase/migrations/20270330100000_reports_foundation.sql.
 */
export const REPORT_TYPES = ["collection", "outstanding", "accounts", "payout", "sales"] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export type ReportDef = {
  key: ReportType;
  label: string;
  description: string;
  /** special action that releases this report */
  action: "report.financial" | "report.payout" | "report.sales";
  /** module whose data the report reads (must also be viewable) */
  module: "accounts" | "commission_payout" | "bookings";
  /** the filters this report understands (the form only renders these) */
  filters: readonly ReportFilterKey[];
};
export type ReportFilterKey = "project" | "from" | "to" | "q" | "status";

export const REPORTS: Record<ReportType, ReportDef> = {
  collection: {
    key: "collection",
    label: "Collection",
    description: "Payments received, with totals, by date, project and customer.",
    action: "report.financial",
    module: "accounts",
    filters: ["project", "from", "to", "q"],
  },
  outstanding: {
    key: "outstanding",
    label: "Outstanding",
    description:
      "Total price, paid, outstanding and overdue per booked plot (price derivation is a PLACEHOLDER, CD-2).",
    action: "report.financial",
    module: "accounts",
    filters: ["project", "q", "status"],
  },
  accounts: {
    key: "accounts",
    label: "Accounts",
    description: "Receipts collected, refunds paid and project expenses, by project and period.",
    action: "report.financial",
    module: "accounts",
    filters: ["project", "from", "to"],
  },
  payout: {
    key: "payout",
    label: "Payout",
    description: "Associate payouts by stage, with amounts.",
    action: "report.payout",
    module: "commission_payout",
    filters: ["from", "to", "q", "status"],
  },
  sales: {
    key: "sales",
    label: "Sales & Inventory",
    description: "Plots by status per project, with the amount collected in the period.",
    action: "report.sales",
    module: "bookings",
    filters: ["project", "from", "to"],
  },
};

export const OUTSTANDING_STATUSES = ["overdue", "open", "closed", "no_price"] as const;
export const OUTSTANDING_STATUS_LABEL: Record<(typeof OUTSTANDING_STATUSES)[number], string> = {
  overdue: "Overdue",
  open: "Outstanding balance",
  closed: "Fully paid",
  no_price: "Price not set",
};
export const REPORT_PAGE_SIZE = 25;

export const isReportType = (v: string): v is ReportType =>
  (REPORT_TYPES as readonly string[]).includes(v);

/** Can this viewer see / export this report? Permission-only (no role names). */
export const canViewReport = (a: Access, t: ReportType): boolean => {
  const d = REPORTS[t];
  return can(a, "reports", "view") && hasAction(a, d.action) && can(a, d.module, "view");
};
export const visibleReports = (a: Access): ReportDef[] =>
  REPORT_TYPES.filter((t) => canViewReport(a, t)).map((t) => REPORTS[t]);

export type ReportFilters = {
  project?: string;
  from?: string;
  to?: string;
  q?: string;
  status?: string;
};

/** The wire / view shape of one report page. Cells are display-ready: money is a number (rupees) in `money` columns. */
export type ReportCell = string | number | null;
export type ReportPage = {
  type: ReportType;
  title: string;
  filters: string[];
  columns: { header: string; kind?: "text" | "money" | "int" }[];
  rows: ReportCell[][];
  summary: [string, string][];
  total: number;
  page: number;
  pageSize: number;
  note?: string;
};

// ---- dashboards (BRD 8.3) -------------------------------------------------------------------------------------------------------------
export type AdminDashboard = {
  /** null when the viewer cannot view accounts (the widgets are then not shown, never zero-filled). */
  finance: {
    /** Sum of every visible payment (gross of refunds; refunds are a separate figure, no netting rule is defined, CD-2 / CD-11). */
    totalRevenue: number;
    refundsPaid: number;
    /** Payment collection against the EMI schedule: billed = scheduled, received = paid against it, pending = unpaid. */
    collection: {
      billed: number;
      received: number;
      pending: number;
      overdue: number;
      percentReceived: number | null;
    };
  } | null;
  recentBookings:
    | {
        id: string;
        customerName: string | null;
        projectName: string | null;
        plotNo: string | null;
        status: string;
        paidAmount: number;
        paymentStatus: "no_payment" | "partial" | "paid_up";
        createdAt: string;
      }[]
    | null;
  quickActions: { key: string; label: string; href: string }[];
};
export const PAYMENT_STATUS_LABEL = {
  no_payment: "No payment yet",
  partial: "Part paid",
  paid_up: "Paid up",
} as const;

export type AdvisorDashboard = {
  customers: number;
  bookings: number;
  earnings: number;
  targetPercent: number | null;
  targetCaption: string;
};

/** Quick Actions (BRD 8.3): each is shown only when its permission is held (the target page / API re-check). */
export function quickActions(a: Access): { key: string; label: string; href: string }[] {
  const all: { key: string; label: string; href: string; ok: boolean }[] = [
    { key: "add_customer", label: "Add Customer", href: "/customers", ok: can(a, "customers", "add") },
    { key: "create_booking", label: "Create Booking", href: "/bookings/new", ok: can(a, "bookings", "add") },
    { key: "record_payment", label: "Record Payment", href: "/payments", ok: can(a, "accounts", "add") },
    { key: "generate_receipt", label: "Generate Receipt", href: "/receipts/generate", ok: can(a, "accounts", "add") },
    { key: "add_plot", label: "Add New Plot", href: "/plots", ok: can(a, "plots", "add") },
  ];
  return all.filter((x) => x.ok).map((x) => ({ key: x.key, label: x.label, href: x.href }));
}
