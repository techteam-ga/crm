import type { Panel } from "./constants";
import { can, type Access } from "@/lib/permissions";

/**
 * Navigation registry (SRS §8). ONLY pages that exist are listed — future modules are added when they ship, never as
 * placeholders. Menu visibility is a convenience; every page and API re-checks permission on the server.
 * `panels`: the menu family a role's panel may show (D-2).
 */
export type NavDef = {
  key: string;
  label: string;
  href: string;
  icon:
    | "dashboard"
    | "customers"
    | "projects"
    | "plots"
    | "bookings"
    | "cancellations"
    | "payments"
    | "receipts"
    | "ledger"
    | "refunds"
    | "expenses"
    | "emi"
    | "associates"
    | "team"
    | "sponsor"
    | "sales"
    | "commissions"
    | "payouts"
    | "career"
    | "investors"
    | "users"
    | "roles"
    | "masters"
    | "security"
    | "gateway"
    | "audit"
    | "reports"
    | "outstanding"
    | "penalty"
    | "notifications";
  panels: Panel[];
  /** Sidebar section caption (presentation only). */
  group: string;
  /** Permission needed to see the item; undefined = any signed-in user. */
  module?: string;
  /** Visible only to the protected system role (Settings that only the Super Admin may use). */
  superAdminOnly?: boolean;
  /** Panel-specific wording (SRS Table 12: advisors see "My Customers"). */
  labelByPanel?: Partial<Record<Panel, string>>;
  /**
   * Hidden from the sidebar / dashboard quick links, but the route stays live (deep links, the booking wizard used by
   * Plots, Payments and the Add Associate booking section still work and stay permission-guarded).
   */
  hidden?: boolean;
};

export const NAV_REGISTRY: NavDef[] = [
  {
    key: "dashboard",
    group: "Overview",
    label: "Dashboard",
    href: "/dashboard",
    icon: "dashboard",
    panels: ["admin", "advisor", "customer", "investor"],
  },
  // ---- Customer portal (BRD 8.2 / FR-CPT) and Advisor own-scope finance (G12 / G13). Own data only: the DATABASE decides which rows (scope own). ----
  {
    key: "my_bookings",
    group: "My Account",
    label: "My Bookings",
    href: "/my/bookings",
    icon: "bookings",
    panels: ["customer"],
    module: "bookings",
  },
  {
    key: "my_emi",
    group: "My Account",
    label: "My EMI Status",
    labelByPanel: { advisor: "My EMI" },
    href: "/my/emi",
    icon: "emi",
    panels: ["customer", "advisor"],
    module: "emi",
  },
  {
    key: "my_receipts",
    group: "My Account",
    label: "My Receipts",
    href: "/my/receipts",
    icon: "receipts",
    panels: ["customer", "advisor"],
    module: "accounts",
  },
  {
    key: "my_payments",
    group: "My Account",
    label: "My Payments",
    href: "/my/payments",
    icon: "payments",
    panels: ["advisor"],
    module: "accounts",
  },
  {
    key: "my_pay",
    group: "My Account",
    label: "Pay Online",
    href: "/my/pay",
    icon: "payments",
    panels: ["customer"],
    module: "online_payments",
  },
  {
    key: "notifications",
    group: "Overview",
    label: "Notifications",
    href: "/notifications",
    icon: "notifications",
    panels: ["admin", "advisor", "customer", "investor"],
    module: "notifications",
  },
  {
    key: "customers",
    group: "CRM",
    label: "Customers",
    labelByPanel: { advisor: "My Customers" },
    href: "/customers",
    icon: "customers",
    panels: ["admin", "advisor"],
    module: "customers",
  },
  {
    key: "projects",
    group: "Inventory",
    label: "Projects",
    href: "/projects",
    icon: "projects",
    panels: ["admin", "advisor", "investor"],
    module: "plots",
  },
  {
    key: "plots",
    group: "Inventory",
    label: "Plots",
    href: "/plots",
    icon: "plots",
    panels: ["admin", "advisor", "investor"],
    module: "plots",
  },
  {
    key: "bookings",
    group: "Sales",
    label: "Bookings",
    labelByPanel: { advisor: "My Bookings" },
    href: "/bookings",
    icon: "bookings",
    panels: ["admin", "advisor", "investor"],
    module: "bookings",
    // UAT request: the Bookings tab is hidden from the menu. Booking pages remain reachable from Plots, Payments,
    // Associates and every booking link.
    hidden: true,
  },
  {
    key: "cancellations",
    group: "Sales",
    label: "Cancellations",
    href: "/cancellations",
    icon: "cancellations",
    panels: ["admin"],
    module: "bookings",
  },
  {
    key: "payments",
    group: "Finance",
    label: "Payments",
    href: "/payments",
    icon: "payments",
    panels: ["admin"],
    module: "accounts",
  },
  {
    key: "online_payments",
    group: "Finance",
    label: "Online Payments",
    href: "/online-payments",
    icon: "payments",
    panels: ["admin"],
    module: "online_payments",
  },
  {
    key: "expenses",
    group: "Finance",
    label: "Project Expenses",
    href: "/expenses",
    icon: "expenses",
    panels: ["admin"],
    module: "expenses",
  },
  {
    key: "receipts",
    group: "Finance",
    label: "Receipts",
    href: "/receipts",
    icon: "receipts",
    panels: ["admin"],
    module: "accounts",
  },
  {
    // P21 Receipts › Customer Ledger (global): pick a customer, then the debit / credit ledger with date filter and export.
    key: "ledger",
    group: "Finance",
    label: "Customer Ledger",
    href: "/ledger",
    icon: "ledger",
    panels: ["admin"],
    module: "accounts",
  },
  {
    // P19 Refunds: completed cancellations and their derived refund status; refund parts are recorded on the case.
    key: "refunds",
    group: "Finance",
    label: "Refunds",
    href: "/refunds",
    icon: "refunds",
    panels: ["admin"],
    module: "accounts",
  },
  {
    key: "outstanding",
    group: "Finance",
    label: "Outstanding & Overdue",
    href: "/outstanding",
    icon: "outstanding",
    panels: ["admin"],
    module: "accounts",
  },
  {
    key: "emi",
    group: "Finance",
    label: "EMI Tracking",
    href: "/emi",
    icon: "emi",
    panels: ["admin"],
    module: "emi",
  },
  {
    // P22 Sales Team › Associate Directory
    key: "associates",
    group: "Sales Team",
    label: "Associates",
    labelByPanel: { advisor: "My Associate Profile" },
    href: "/associates",
    icon: "associates",
    panels: ["admin", "advisor"],
    module: "associates",
  },
  {
    // P23 Sales Team › Team Tree (4B-1): the upline-downline tree; advisors see "My Team" (own + downline).
    key: "team",
    group: "Sales Team",
    label: "Team Tree",
    labelByPanel: { advisor: "My Team" },
    href: "/team",
    icon: "team",
    panels: ["admin", "advisor"],
    module: "associates",
  },
  {
    // P24 Sales Team › Sponsor Code & Join
    key: "sponsor",
    group: "Sales Team",
    label: "Sponsor Code & Join",
    href: "/team/sponsor",
    icon: "sponsor",
    panels: ["admin", "advisor"],
    module: "associates",
  },
  {
    // Sales Tracking (FR-SLS-001): sales by individual / team / rank / project / date.
    key: "sales",
    group: "Sales Team",
    label: "Sales",
    labelByPanel: { advisor: "My Sales" },
    href: "/sales",
    icon: "sales",
    panels: ["admin", "advisor"],
    module: "bookings",
  },
  {
    // P25 Rank & Promotion / "My Target"
    key: "career",
    group: "Sales Team",
    label: "Rank & Promotion",
    labelByPanel: { advisor: "My Target & Rank" },
    href: "/career",
    icon: "career",
    panels: ["admin", "advisor"],
    module: "career",
  },
  {
    // P29 Commission Statement (advisor: "Commissions", Table 12)
    key: "commissions",
    group: "Payouts",
    label: "Commission Statement",
    labelByPanel: { advisor: "Commissions" },
    href: "/commissions",
    icon: "commissions",
    panels: ["admin", "advisor"],
    module: "commission_payout",
  },
  {
    // P30 Incentives
    key: "incentives",
    group: "Payouts",
    label: "Incentives",
    href: "/incentives",
    icon: "commissions",
    panels: ["admin", "advisor"],
    module: "commission_payout",
  },
  {
    // P31 Payout Requests / Status
    key: "payouts",
    group: "Payouts",
    label: "Payouts",
    labelByPanel: { advisor: "My Payouts" },
    href: "/payouts",
    icon: "payouts",
    panels: ["admin", "advisor"],
    module: "commission_payout",
  },
  {
    // P26–P28 Investors (Investor Form / List / Dashboard); advisor: own referrals; investor: own investment.
    key: "investors",
    group: "Investors",
    label: "Investors",
    labelByPanel: { advisor: "My Investor Referrals", investor: "My Investment" },
    href: "/investors",
    icon: "investors",
    panels: ["admin", "advisor", "investor"],
    module: "investors",
  },
  {
    // P37 / P38 Settings › Commission Rules · Promotion Targets (Super Admin only)
    key: "commission_rules",
    group: "Administration",
    label: "Commission Rules",
    href: "/settings/commission-rules",
    icon: "commissions",
    panels: ["admin"],
    module: "settings_roles",
    superAdminOnly: true,
  },
  {
    // P33 Reports (FR-RPT-001, 002): visible when the viewer holds reports.view; each report is then gated by its own action.
    key: "reports",
    group: "Reports",
    label: "Reports",
    href: "/reports",
    icon: "reports",
    panels: ["admin"],
    module: "reports",
  },
  {
    key: "users",
    group: "Administration",
    label: "Users",
    href: "/settings/users",
    icon: "users",
    panels: ["admin"],
    module: "settings_users",
  },
  {
    key: "roles",
    group: "Administration",
    label: "Roles & Permissions",
    href: "/settings/roles",
    icon: "roles",
    panels: ["admin"],
    module: "settings_roles",
  },
  {
    key: "masters",
    group: "Administration",
    label: "Masters",
    href: "/masters",
    icon: "masters",
    panels: ["admin"],
    module: "masters",
  },
  {
    key: "security",
    group: "Administration",
    label: "Security Settings",
    href: "/settings/security",
    icon: "security",
    panels: ["admin"],
    module: "settings_security",
  },
  {
    key: "gateway",
    group: "Administration",
    label: "Payment Gateway",
    href: "/settings/gateway",
    icon: "gateway",
    panels: ["admin"],
    module: "settings_gateway",
  },
  {
    key: "penalty",
    group: "Administration",
    label: "Late Penalty",
    href: "/settings/late-penalty",
    icon: "penalty",
    panels: ["admin"],
    module: "settings_penalty",
  },
  {
    key: "audit",
    group: "Administration",
    label: "Audit Log",
    href: "/settings/audit-log",
    icon: "audit",
    panels: ["admin"],
    module: "settings_audit_log",
  },
];

export function visibleNav(access: Access, panel: Panel): NavDef[] {
  const items = NAV_REGISTRY.filter(
    (n) =>
      !n.hidden &&
      n.panels.includes(panel) &&
      (!n.superAdminOnly || access.isSystem) &&
      (!n.module || can(access, n.module, "view")),
  ).map((n) => ({ ...n, label: n.labelByPanel?.[panel] ?? n.label }));
  // Keep each group together (groups in first-appearance order, items in registry order) so a sidebar heading never repeats, e.g. the
  // advisor's "Overview" (Dashboard … Notifications) split by "My Account".
  const order: string[] = [];
  for (const n of items) if (!order.includes(n.group ?? "")) order.push(n.group ?? "");
  return order.flatMap((g) => items.filter((n) => (n.group ?? "") === g));
}

/** Page access rule used by settings pages (permission + admin panel). */
export function pageAllowed(
  access: Access,
  panel: Panel,
  module: string,
  panels: readonly Panel[] = ["admin"],
): boolean {
  return panels.includes(panel) && can(access, module, "view");
}
