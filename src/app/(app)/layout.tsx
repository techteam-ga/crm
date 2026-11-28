import {
  UserRound,
  Award,
  BadgeIndianRupee,
  BarChart3,
  HandCoins,
  Handshake,
  UserRoundPlus,
  Network,
  TrendingUp,
  Ban,
  BookText,
  Building2,
  CalendarCheck,
  CalendarClock,
  Contact,
  CreditCard,
  FileText,
  Grid3x3,
  Landmark,
  Bell,
  Hourglass,
  Percent,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  ScrollText,
  ShieldCheck,
  Users,
  Undo2,
  Wallet,
} from "lucide-react";
import { redirect } from "next/navigation";
import { IdleGuard, type ShellNavItem } from "@/components/layout";
import { APPLICATION_PATH } from "@/lib/onboarding";
import { visibleNav, type NavDef } from "@/lib/nav";
import { can } from "@/lib/permissions";
import { requirePageSession } from "@/server/auth/page-guard";
import { hasOpenApplication } from "@/server/services/associate-onboarding";
import { unreadCount } from "@/server/services/notifications";
import { ShellFrame } from "./shell-frame";

const icons: Record<NavDef["icon"], React.ReactNode> = {
  dashboard: <LayoutDashboard className="h-5 w-5" />,
  customers: <Contact className="h-5 w-5" />,
  projects: <Building2 className="h-5 w-5" />,
  plots: <Grid3x3 className="h-5 w-5" />,
  bookings: <CalendarCheck className="h-5 w-5" />,
  cancellations: <Ban className="h-5 w-5" />,
  payments: <Wallet className="h-5 w-5" />,
  receipts: <FileText className="h-5 w-5" />,
  ledger: <BookText className="h-5 w-5" />,
  refunds: <Undo2 className="h-5 w-5" />,
  reports: <BarChart3 className="h-5 w-5" />,
  expenses: <Landmark className="h-5 w-5" />,
  emi: <CalendarClock className="h-5 w-5" />,
  associates: <UserRound className="h-5 w-5" />,
  team: <Network className="h-5 w-5" />,
  sponsor: <UserRoundPlus className="h-5 w-5" />,
  sales: <Handshake className="h-5 w-5" />,
  commissions: <BadgeIndianRupee className="h-5 w-5" />,
  payouts: <HandCoins className="h-5 w-5" />,
  career: <Award className="h-5 w-5" />,
  investors: <TrendingUp className="h-5 w-5" />,
  users: <Users className="h-5 w-5" />,
  roles: <KeyRound className="h-5 w-5" />,
  masters: <ListChecks className="h-5 w-5" />,
  security: <ShieldCheck className="h-5 w-5" />,
  gateway: <CreditCard className="h-5 w-5" />,
  audit: <ScrollText className="h-5 w-5" />,
  outstanding: <Hourglass className="h-5 w-5" />,
  penalty: <Percent className="h-5 w-5" />,
  notifications: <Bell className="h-5 w-5" />,
};

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const session = await requirePageSession();
  // A self-registered applicant (approval pending or profile not completed) only ever sees the Application page. A data check on the
  // applicant's own record, never a role-name check; only advisor-panel logins can own an application.
  if (session.role.panel === "advisor" && (await hasOpenApplication(session.authUserId)))
    redirect(APPLICATION_PATH);
  const items: ShellNavItem[] = visibleNav(session.access, session.role.panel).map((n) => ({
    key: n.key,
    label: n.label,
    href: n.href,
    group: n.group,
    icon: icons[n.icon],
  }));
  // The bell: only people who may view notifications get a count; a failure here never breaks the page.
  const notifications = can(session.access, "notifications", "view")
    ? { unread: await unreadCount(session.db).catch(() => 0), href: "/notifications" }
    : null;
  return (
    <>
      <IdleGuard timeoutMinutes={session.timeoutMinutes} />
      <ShellFrame
        items={items}
        user={{ name: session.fullName, roleName: session.role.name, userId: session.userId }}
        notifications={notifications}
      >
        {children}
      </ShellFrame>
    </>
  );
}
