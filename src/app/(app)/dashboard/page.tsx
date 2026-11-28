import type { Metadata } from "next";
import { AdminFinance } from "@/components/features/dashboard/admin-finance";
import { DashboardView } from "@/components/features/dashboard/dashboard-view";
import { CustomerPortalHome } from "./customer-home";
import { SalesKpis } from "@/components/features/dashboard/sales-kpis";
import { CUSTOMER_PANELS } from "@/lib/customers";
import { visibleNav } from "@/lib/nav";
import { can } from "@/lib/permissions";
import { PLOT_PANELS } from "@/lib/plots";
import { requirePageSession } from "@/server/auth/page-guard";
import {
  adminDashboard,
  advisorDashboard,
  crmSummary,
  inventorySummary,
} from "@/server/services/dashboard";

export const metadata: Metadata = { title: "Dashboard" };

const PANEL_TEXT = {
  admin: "Administration",
  advisor: "Property Advisor",
  customer: "Customer",
  investor: "Investor",
} as const;

/**
 * Role landing page (D-2). Shows only real figures for the modules this role may view. Admin panel: finance widgets (BRD 8.3, FR-RPT-004);
 * Property Advisor: My Customers / Bookings / Earnings / Target Progress (FR-RPT-005). Nothing is estimated or invented; a widget whose module
 * the viewer cannot see is not rendered.
 */
export default async function DashboardPage() {
  const session = await requirePageSession();
  const panel = session.role.panel;
  if (panel === "customer") return <CustomerPortalHome session={session} />; // Finance Phase 4 (G12): BRD 8.3 customer widgets
  const showInventory =
    can(session.access, "plots", "view") && (PLOT_PANELS as readonly string[]).includes(panel);
  const showCrm =
    can(session.access, "customers", "view") &&
    (CUSTOMER_PANELS as readonly string[]).includes(panel);
  const [inventory, crm, kpis, admin] = await Promise.all([
    showInventory ? inventorySummary(session.db) : null,
    showCrm ? crmSummary(session.db) : null,
    panel === "advisor"
      ? advisorDashboard(session.db, session.access, session.authUserId).catch(() => null)
      : null,
    panel === "admin" ? adminDashboard(session.db, session.access).catch(() => null) : null,
  ]);
  const links = visibleNav(session.access, panel)
    .filter((n) => n.key !== "dashboard")
    .map((n) => ({ key: n.key, label: n.label, href: n.href }));
  const view = (
    <DashboardView
      name={session.fullName}
      roleLine={`${session.role.name} · ${PANEL_TEXT[panel]} panel`}
      inventory={inventory}
      crm={crm}
      links={links}
    />
  );
  if (!kpis && !admin) return view;
  return (
    <div>
      {kpis && <SalesKpis data={kpis} />}
      {admin && (
        <div className="mb-4">
          <AdminFinance data={admin} />
        </div>
      )}
      {view}
    </div>
  );
}
