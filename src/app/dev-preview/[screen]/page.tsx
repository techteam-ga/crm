import {
  UserRound,
  CalendarCheck,
  CalendarClock,
  FileText,
  Wallet,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  ScrollText,
  CreditCard,
  ShieldCheck,
  Users,
} from "lucide-react";
import { notFound } from "next/navigation";
import { PaymentCollectView } from "@/components/features/payments/payment-collect-view";
import { PaymentsTabs } from "@/components/features/payments/payments-tabs";
import { NAV_REGISTRY } from "@/lib/nav";
import { collectStatusOf, summarize, type CollectRow, type CollectStatus } from "@/lib/payment-collect";
import { customerScreen } from "./customer-screens";
import { financeScreen } from "./finance-screens";
import { reportsScreen } from "./reports-screens";
import { onboardingScreen } from "./onboarding-screens";
import { salesScreen } from "./sales-screens";
import { BookingDetail } from "@/components/features/bookings/booking-detail";
import { BookingTabs, BookingsView } from "@/components/features/bookings/bookings-view";
import { NewBookingFlow } from "@/components/features/bookings/new-booking-flow";
import type { BookingView } from "@/lib/bookings";
import { OnlinePaymentDetail } from "@/components/features/gateway/online-payment-detail";
import { OnlinePaymentsView } from "@/components/features/gateway/online-payments-view";
import { PayOnlineForm } from "@/components/features/gateway/pay-online-form";
import { CancellationDetail } from "@/components/features/cancellations/cancellation-detail";
import { CancellationsView } from "@/components/features/cancellations/cancellations-view";
import { OpenCancellationForm } from "@/components/features/cancellations/open-cancellation-form";
import { AssociateDetail } from "@/components/features/associates/associate-detail";
import { AssociatesView } from "@/components/features/associates/associates-view";
import type { AssociateDetailView, AssociateListItem, RankRef } from "@/lib/associates";
import { AddExpenseForm } from "@/components/features/expenses/add-expense-form";
import { ExpenseDetail } from "@/components/features/expenses/expense-detail";
import { ExpensesView } from "@/components/features/expenses/expenses-view";
import { LedgerView } from "@/components/features/payments/ledger-view";
import { PaymentDetail } from "@/components/features/payments/payment-detail";
import { PaymentsView } from "@/components/features/payments/payments-view";
import { RecordPaymentForm } from "@/components/features/payments/record-payment-form";
import type {
  CancellationBookingContext,
  CaseGatewayInfo,
  CaseListItem,
  CaseView,
  RefundView,
} from "@/lib/cancellations";
import type { ExpenseView } from "@/lib/expenses";
import type { GatewayConfigView, GatewayTransactionView } from "@/lib/gateway";
import type { LedgerRow, PaymentView } from "@/lib/payments";
import { ReceiptDetail } from "@/components/features/receipts/receipt-detail";
import { ReceiptsView } from "@/components/features/receipts/receipts-view";
import type { ReceiptView } from "@/lib/receipts";
import { BookingEmi } from "@/components/features/emi/booking-emi";
import { EmiTabs, EmiView } from "@/components/features/emi/emi-view";
import { RedApprovalsView } from "@/components/features/emi/red-approvals-view";
import { ScheduleForm } from "@/components/features/emi/schedule-form";
import type { EmiListItem, InstalmentView, RedApprovalView } from "@/lib/emi";
import { DashboardView } from "@/components/features/dashboard/dashboard-view";
import { AuditView, type AuditListItem } from "@/components/features/audit/audit-view";
import { ChangePasswordForm } from "@/components/features/auth/change-password-form";
import { LoginForm } from "@/components/features/auth/login-form";
import {
  MasterItemsView,
  MasterTabs,
  RanksTable,
  type RankView,
} from "@/components/features/masters/masters-view";
import { CustomerDetail } from "@/components/features/customers/customer-detail";
import { CustomersView } from "@/components/features/customers/customers-view";
import type { CustomerDetailView, CustomerListItem, FormOption } from "@/lib/customers";
import { PlotDetail } from "@/components/features/plots/plot-detail";
import { PlotLayoutView } from "@/components/features/plots/plot-layout";
import { PlotsTabs } from "@/components/features/plots/plots-tabs";
import { PlotsView, ProjectPicker } from "@/components/features/plots/plots-view";
import { StatusBoard } from "@/components/features/plots/status-board";
import { ProjectsView } from "@/components/features/projects/projects-view";
import {
  PLOT_STATUSES,
  type PlotStatus,
  type PlotView,
  type ProjectView,
  type StatusCounts,
} from "@/lib/plots";
import { RolesView } from "@/components/features/roles/roles-view";
import { SecurityForm } from "@/components/features/security/security-form";
import { GatewaySettings } from "@/components/features/gateway/gateway-settings";
import type { GatewaySettingsView } from "@/lib/gateway-settings";
import type { PlotEmiIndicator } from "@/lib/emi";
import { UsersView } from "@/components/features/users/users-view";
import { AppShell, AuthCard } from "@/components/layout";
import { PageHeader } from "@/components/ui";

/**
 * VISUAL-QA ONLY (development builds). Renders the real screens with FIXTURE data so layouts can be reviewed without a
 * Supabase backend. Returns 404 in production; the proxy only exposes it outside production. No data access here.
 */
const nav = [
  {
    key: "dashboard",
    group: "Overview",
    label: "Dashboard",
    href: "/dev-preview/dashboard",
    icon: <LayoutDashboard className="h-5 w-5" />,
  },
  {
    key: "bookings",
    group: "Sales",
    label: "Bookings",
    href: "/dev-preview/bookings",
    icon: <CalendarCheck className="h-5 w-5" />,
  },
  {
    key: "cancellations",
    group: "Sales",
    label: "Cancellations",
    href: "/dev-preview/cancellations",
    icon: <CalendarCheck className="h-5 w-5" />,
  },
  {
    key: "payments",
    group: "Finance",
    label: "Payments",
    href: "/dev-preview/payments",
    icon: <Wallet className="h-5 w-5" />,
  },
  {
    key: "ledger",
    group: "Finance",
    label: "Customer Ledger",
    href: "/dev-preview/fin-ledger",
    icon: <FileText className="h-5 w-5" />,
  },
  {
    key: "refunds",
    group: "Finance",
    label: "Refunds",
    href: "/dev-preview/fin-refunds",
    icon: <Wallet className="h-5 w-5" />,
  },
  {
    key: "outstanding",
    group: "Finance",
    label: "Outstanding & Overdue",
    href: "/dev-preview/fin-outstanding",
    icon: <Wallet className="h-5 w-5" />,
  },
  {
    key: "notifications",
    group: "Overview",
    label: "Notifications",
    href: "/dev-preview/fin-notifications",
    icon: <LayoutDashboard className="h-5 w-5" />,
  },
  {
    key: "penalty",
    group: "Administration",
    label: "Late Penalty",
    href: "/dev-preview/fin-penalty",
    icon: <Wallet className="h-5 w-5" />,
  },
  {
    key: "expenses",
    group: "Finance",
    label: "Project Expenses",
    href: "/dev-preview/expenses",
    icon: <Wallet className="h-5 w-5" />,
  },
  {
    key: "online_payments",
    group: "Finance",
    label: "Online Payments",
    href: "/dev-preview/online-payments",
    icon: <Wallet className="h-5 w-5" />,
  },
  {
    key: "receipts",
    group: "Finance",
    label: "Receipts",
    href: "/dev-preview/receipts",
    icon: <FileText className="h-5 w-5" />,
  },
  {
    key: "emi",
    group: "Finance",
    label: "EMI Tracking",
    href: "/dev-preview/emi",
    icon: <CalendarClock className="h-5 w-5" />,
  },
  {
    key: "associates",
    group: "Sales Team",
    label: "Associates",
    href: "/dev-preview/associates",
    icon: <UserRound className="h-5 w-5" />,
  },
  {
    key: "users",
    group: "Administration",
    label: "Users",
    href: "/dev-preview/users",
    icon: <Users className="h-5 w-5" />,
  },
  {
    key: "roles",
    group: "Administration",
    label: "Roles & Permissions",
    href: "/dev-preview/roles",
    icon: <KeyRound className="h-5 w-5" />,
  },
  {
    key: "masters",
    group: "Administration",
    label: "Masters",
    href: "/dev-preview/masters",
    icon: <ListChecks className="h-5 w-5" />,
  },
  {
    key: "security",
    group: "Administration",
    label: "Security Settings",
    href: "/dev-preview/security",
    icon: <ShieldCheck className="h-5 w-5" />,
  },
  {
    key: "reports",
    group: "Reports",
    label: "Reports",
    href: "/dev-preview/fin-report-collection",
    icon: <FileText className="h-5 w-5" />,
  },
  {
    key: "gateway",
    group: "Administration",
    label: "Payment Gateway",
    href: "/dev-preview/settings-gateway",
    icon: <CreditCard className="h-5 w-5" />,
  },
  {
    key: "audit",
    group: "Administration",
    label: "Audit Log",
    href: "/dev-preview/audit",
    icon: <ScrollText className="h-5 w-5" />,
  },
];

const users = [
  {
    id: "1",
    userId: "root.admin",
    fullName: "Super Admin",
    roleId: "r1",
    roleName: "Super Admin",
    roleIsSystem: true,
    status: "active" as const,
    mustChangePassword: false,
    lockedUntil: null,
    lastLoginAt: "2026-10-02T10:30:00Z",
  },
  {
    id: "2",
    userId: "accounts.demo",
    fullName: "Anita Accounts",
    roleId: "r2",
    roleName: "Accounts",
    roleIsSystem: false,
    status: "active" as const,
    mustChangePassword: true,
    lockedUntil: null,
    lastLoginAt: null,
  },
  {
    id: "3",
    userId: "locked.demo",
    fullName: "Lena Locked",
    roleId: "r3",
    roleName: "Sales Admin",
    roleIsSystem: false,
    status: "active" as const,
    mustChangePassword: false,
    lockedUntil: "2099-01-01T00:00:00Z",
    lastLoginAt: "2026-10-01T09:00:00Z",
  },
  {
    id: "4",
    userId: "old.advisor",
    fullName: "Ola Advisor With A Long Name",
    roleId: "r4",
    roleName: "Property Advisor",
    roleIsSystem: false,
    status: "inactive" as const,
    mustChangePassword: false,
    lockedUntil: null,
    lastLoginAt: "2026-09-12T09:00:00Z",
  },
];
const roles = [
  {
    id: "r1",
    name: "Super Admin",
    description: "Full access. Protected system role.",
    panel: "admin" as const,
    isSystem: true,
    isActive: true,
    userCount: 1,
  },
  {
    id: "r2",
    name: "Accounts",
    description: "Accounts role",
    panel: "admin" as const,
    isSystem: false,
    isActive: true,
    userCount: 1,
  },
  {
    id: "r5",
    name: "Customer",
    description: null,
    panel: "customer" as const,
    isSystem: false,
    isActive: true,
    userCount: 0,
  },
];
const audit: AuditListItem[] = [
  {
    id: 3,
    occurred_at: "2026-10-02T10:30:12Z",
    actor_login: "root.admin",
    action: "auth.login_success",
    entity_type: "users",
    entity_id: "11111111-2222",
    outcome: "success",
    before: null,
    after: null,
    ip: "10.0.0.5",
  },
  {
    id: 2,
    occurred_at: "2026-10-02T10:29:40Z",
    actor_login: "locked.demo",
    action: "auth.account_locked",
    entity_type: "users",
    entity_id: "33333333-4444",
    outcome: "success",
    before: null,
    after: { failed_count: 5, lockout_minutes: 15 },
    ip: "10.0.0.9",
  },
  {
    id: 1,
    occurred_at: "2026-10-02T10:29:01Z",
    actor_login: "ghost.id",
    action: "auth.login_failed",
    entity_type: null,
    entity_id: null,
    outcome: "failure",
    before: null,
    after: { reason: "unknown_user" },
    ip: null,
  },
];

const ranks: RankView[] = [
  "PA:Property Advisor",
  "SPA:Senior Property Advisor",
  "TM:Team Manager",
  "AGM:Area Growth Manager",
  "BM:Business Manager",
  "RBM:Regional Business Manager",
  "ZBM:Zonal Business Manager",
  "EBP:Executive Business Partner",
  "CBP:Crown Business Partner",
].map((x, i) => ({
  id: String(i),
  level: i + 1,
  code: x.split(":")[0],
  name: x.split(":")[1],
  isActive: true,
  directPct: null,
  leadershipPct: null,
  reviewPeriodMonths: null,
}));
const tabs = [
  { key: "ranks", label: "Ranks & Codes", count: 9 },
  { key: "payment_mode", label: "Payment Modes", count: 0 },
  { key: "payment_type", label: "Payment Types", count: 0 },
  { key: "customer_source", label: "Customer Sources", count: 5 },
  { key: "document_type", label: "Document Types", count: 0 },
];
const sources = ["Direct Inquiry", "Website", "Channel Partner", "Reference", "Other"].map(
  (label, i) => ({ id: String(i), label, code: null, sortOrder: i + 1, isActive: i !== 4 }),
);

const statusCycle: PlotStatus[] = [
  "available",
  "available",
  "reserved",
  "booked",
  "available",
  "sold",
  "blocked",
  "available",
  "cancelled",
  "available",
];
const fixturePlots: PlotView[] = Array.from({ length: 48 }, (_, i) => ({
  id: `p${i}`,
  projectId: "pr1",
  plotNo: i % 7 === 0 ? `A-${i + 1}` : String(i + 1),
  size: i % 3 === 0 ? "30 x 40" : null,
  area: i % 3 === 0 ? 1200 : null,
  rate: i % 2 === 0 ? 2500.5 : null,
  facing: i % 4 === 0 ? "East" : null,
  isCorner: i % 9 === 0,
  premium: i % 9 === 0 ? 10000 : null,
  status: statusCycle[i % statusCycle.length],
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
}));
const zero = (): StatusCounts =>
  Object.fromEntries(PLOT_STATUSES.map((x) => [x, 0])) as StatusCounts;
const countsOf = (list: PlotView[]) => {
  const c = zero();
  for (const p of list) c[p.status] += 1;
  return c;
};
const fixtureProjects: ProjectView[] = [
  {
    id: "pr1",
    name: "Eco Vista",
    location: "Dhanbad",
    createdAt: "",
    updatedAt: "",
    counts: countsOf(fixturePlots),
    totalPlots: fixturePlots.length,
  },
  {
    id: "pr2",
    name: "Green Meadows Phase 2 with a deliberately long project name to test wrapping",
    location: "Ranchi, Jharkhand",
    createdAt: "",
    updatedAt: "",
    counts: { ...zero(), available: 12, blocked: 2 },
    totalPlots: 14,
  },
  {
    id: "pr3",
    name: "Empty Project",
    location: null,
    createdAt: "",
    updatedAt: "",
    counts: zero(),
    totalPlots: 0,
  },
];

const srcOptions: FormOption[] = [
  "Direct Inquiry",
  "Website",
  "Channel Partner",
  "Reference",
  "Other",
].map((label, i) => ({ id: `s${i}`, label }));
const docTypeOptions: FormOption[] = [
  { id: "d1", label: "Sample document type (fixture)" },
  { id: "d2", label: "Another fixture type" },
];
const fixtureCustomers: CustomerListItem[] = [
  {
    id: "c1",
    name: "Asha Verma",
    phone: "98765 43210",
    email: "asha.verma@example.test",
    sourceId: "s1",
    sourceLabel: "Website",
    documentCount: 2,
    lastUploadedAt: "2026-10-04T10:00:00Z",
  },
  {
    id: "c2",
    name: "Ravi Kumar With A Very Long Customer Name To Test Wrapping Behaviour",
    phone: null,
    email: "a-very-long-email-address-for-wrapping-checks@example-domain-name.test",
    sourceId: "s0",
    sourceLabel: "Direct Inquiry",
    documentCount: 0,
    lastUploadedAt: null,
  },
  {
    id: "c3",
    name: "Meera Singh",
    phone: "99999 11111",
    email: null,
    sourceId: "s2",
    sourceLabel: "Channel Partner",
    documentCount: 1,
    lastUploadedAt: "2026-10-03T10:00:00Z",
  },
];

const bk = (
  over: Partial<BookingView> & Pick<BookingView, "id" | "displayStatus" | "status">,
): BookingView => ({
  associateId: null,
  associateName: null,
  associateCode: null,
  cancelledAt: null,
  plotId: "pl1",
  plotNo: "A-1",
  plotStatus: "reserved",
  projectId: "pr1",
  projectName: "Eco Vista",
  customerId: "c1",
  customerName: "Asha Verma",
  rate: null,
  discount: null,
  paymentPlan: null,
  reservedAt: "2026-10-02T09:00:00Z",
  reservedUntil: "2026-10-30T09:00:00Z",
  bookedAt: null,
  releasedAt: null,
  ...over,
});
const fixtureBookings: BookingView[] = [
  bk({ id: "b1", status: "reserved", displayStatus: "reserved" }),
  bk({
    id: "b2",
    status: "reserved",
    displayStatus: "expired",
    plotNo: "A-2",
    customerName: "Ravi Kumar With A Very Long Customer Name To Test Wrapping Behaviour",
    reservedUntil: "2026-10-03T09:00:00Z",
  }),
  bk({
    id: "b3",
    status: "booked",
    displayStatus: "booked",
    plotNo: "A-3",
    plotStatus: "booked",
    customerName: "Meera Singh",
    rate: 2500,
    discount: 100,
    paymentPlan: "emi",
    bookedAt: "2026-10-04T09:00:00Z",
  }),
  bk({
    id: "b4",
    status: "released",
    displayStatus: "released",
    plotNo: "A-4",
    plotStatus: "available",
    customerName: null,
    releasedAt: "2026-10-05T09:00:00Z",
  }),
];
const bookingProjects = [{ id: "pr1", name: "Eco Vista" }];
const bookingFilters = { page: 1 };

const fixturePayments: PaymentView[] = [
  {
    id: "pay1",
    bookingId: "b3",
    customerId: "c1",
    customerName: "Asha Verma",
    projectName: "Eco Vista",
    plotNo: "A-3",
    amount: 100000.5,
    paymentTypeLabel: "ZZ-TEST Type",
    paymentModeLabel: "ZZ-TEST Mode",
    txnRef: "TXN-0001",
    paymentDate: "2026-10-05",
    source: "manual",
    createdAt: "2026-10-05T09:00:00Z",
    receiptId: "rc1",
    receiptNo: "DEV-RCPT-000001",
    instalmentSeq: 2,
  },
  {
    id: "pay2",
    bookingId: "b3",
    customerId: "c1",
    customerName: "Ravi Kumar With A Very Long Customer Name To Test Wrapping Behaviour",
    projectName: "Eco Vista",
    plotNo: "A-3",
    amount: 0.1,
    paymentTypeLabel: null,
    paymentModeLabel: null,
    txnRef: null,
    paymentDate: "2026-10-06",
    source: "manual",
    createdAt: "2026-10-06T09:00:00Z",
    receiptId: null,
    receiptNo: null,
    instalmentSeq: null,
  },
];
const fixtureLedger: LedgerRow[] = fixturePayments.map((p, i) => ({
  id: `l${i}`,
  postedAt: p.createdAt,
  entryType: "payment",
  debit: 0,
  credit: p.amount,
  bookingId: p.bookingId,
  paymentId: p.id,
  paymentDate: p.paymentDate,
  paymentTypeLabel: p.paymentTypeLabel,
  paymentModeLabel: p.paymentModeLabel,
  txnRef: p.txnRef,
  projectName: p.projectName,
  plotNo: p.plotNo,
}));
const paymentBookings = [
  {
    id: "b3",
    customerId: "c1",
    customerName: "Meera Singh",
    label: "Eco Vista · Plot A-3 · Meera Singh",
  },
  {
    id: "b9",
    customerId: "c2",
    customerName: "Asha Verma",
    label: "Eco Vista · Plot A-9 · Asha Verma",
  },
];

const fixtureExpenses: ExpenseView[] = [
  {
    id: "x1",
    projectId: "p1",
    projectName: "Eco Vista",
    expenseHeadId: "h1",
    headLabel: "ZZ-TEST Head One",
    headActive: true,
    amount: 125000.5,
    createdAt: "2026-10-05T09:30:00Z",
    createdByName: "Accounts User",
    expenseDate: "2026-10-04",
    description: null,
    status: "active",
    voidedAt: null,
    voidReason: null,
  },
  {
    id: "x2",
    projectId: "p1",
    projectName: "Eco Vista",
    expenseHeadId: "h2",
    headLabel: "ZZ-TEST Head Two",
    headActive: false,
    amount: 0.1,
    createdAt: "2026-10-04T08:00:00Z",
    createdByName: "Super Admin",
    expenseDate: "2026-10-04",
    description: "Legal fees",
    status: "active",
    voidedAt: null,
    voidReason: null,
  },
  {
    id: "x3",
    projectId: "p2",
    projectName: "Green Meadows With A Very Long Project Name To Test Wrapping",
    expenseHeadId: "h1",
    headLabel: "ZZ-TEST Head One",
    headActive: true,
    amount: 9999999999.99,
    createdAt: "2026-10-03T08:00:00Z",
    createdByName: null,
    expenseDate: "2026-10-03",
    description: null,
    status: "voided",
    voidedAt: "2026-10-04T08:00:00Z",
    voidReason: "Duplicate entry",
  },
];
const expenseProjects = [
  { id: "p1", label: "Eco Vista" },
  { id: "p2", label: "Green Meadows" },
];
const expenseHeads = [
  { id: "h1", label: "ZZ-TEST Head One" },
  { id: "h2", label: "ZZ-TEST Head Two" },
];

const gwBase: GatewayTransactionView = {
  id: "g1",
  bookingId: "b3",
  customerId: "c1",
  customerName: "Meera Singh",
  projectName: "Eco Vista",
  plotNo: "A-3",
  instalmentSeq: null,
  amount: 125050.5,
  currency: "INR",
  mode: "test",
  status: "success",
  reviewReason: null,
  failureCode: null,
  gatewayOrderId: "order_fake_1_abc",
  gatewayPaymentId: "pay_fake_2",
  verifiedVia: "webhook",
  createdAt: "2026-10-05T09:30:00Z",
  updatedAt: "2026-10-05T09:31:00Z",
  paymentId: "p1",
  receiptId: "rc1",
  receiptNo: "DEV-RCPT-000001",
};
const fixtureGateway: GatewayTransactionView[] = [
  gwBase,
  {
    ...gwBase,
    id: "g2",
    status: "pending",
    amount: 5000,
    instalmentSeq: 2,
    customerName: "Asha Verma",
    plotNo: "A-9",
    paymentId: null,
    receiptId: null,
    receiptNo: null,
    gatewayPaymentId: null,
    verifiedVia: null,
  },
  {
    ...gwBase,
    id: "g3",
    status: "failed",
    amount: 1200,
    failureCode: "FAKE_PAYMENT_FAILED",
    paymentId: null,
    receiptId: null,
    receiptNo: null,
    gatewayPaymentId: null,
    verifiedVia: null,
  },
  {
    ...gwBase,
    id: "g4",
    status: "needs_review",
    amount: 300.25,
    reviewReason: "instalment_not_payable",
    instalmentSeq: 1,
    paymentId: null,
    receiptId: null,
    receiptNo: null,
    gatewayPaymentId: null,
    verifiedVia: null,
  },
  {
    ...gwBase,
    id: "g5",
    status: "created",
    amount: 75,
    paymentId: null,
    receiptId: null,
    receiptNo: null,
    gatewayPaymentId: null,
    verifiedVia: null,
  },
];
const gwConfig: GatewayConfigView = {
  enabled: true,
  mode: "test",
  configured: true,
  adapter: "fake",
};

const caseBase: CaseView = {
  id: "case-1",
  bookingId: "b3",
  customerId: "c1",
  customerName: "Meera Singh",
  projectName: "Eco Vista",
  plotId: "pl3",
  plotNo: "A-3",
  plotStatus: "booked",
  bookingStatus: "booked",
  bookingStatusAtOpen: "booked",
  origin: "manual",
  redApprovalId: null,
  state: "awaiting_approval",
  reason: "Customer asked to withdraw from the purchase",
  paidManual: 100000.5,
  paidGateway: 25000,
  paidTotal: 125000.5,
  paidCount: 3,
  commissionAmount: 5000,
  commissionReason: "Commission already earned on the sale",
  gstApplicable: true,
  gstRate: 18,
  gstBaseAmount: 5000,
  gstAmount: 900,
  governmentFees: [
    {
      id: "f1",
      amount: 2500.25,
      description: "Registration office fee",
      reference: "REC-2026-0042",
    },
    { id: "f2", amount: 300, description: "Stamp charge", reference: null },
  ],
  otherDeductions: [{ id: "o1", amount: 1000, reason: "Administrative handling" }],
  totalDeductions: 9700.25,
  refundAmount: 115300.25,
  shortfallAmount: null,
  initiatedByName: "Super Admin",
  initiatedAt: "2026-10-05T09:30:00Z",
  approvedByName: null,
  approvedAt: null,
  approvalRemark: null,
  executedByName: null,
  executedAt: null,
  withdrawnByName: null,
  withdrawnAt: null,
  withdrawnReason: null,
};
const noGateway: CaseGatewayInfo = { inFlight: 0, needsReview: 0 };
/** 3D-D: a COMPLETED case's refund in each derived state (approved refund 115,300.25; zero is the satisfied case). */
const refundFixtures: Record<string, RefundView> = {
  none: {
    approved: 115300.25,
    refunded: 0,
    remaining: 115300.25,
    status: "not_started",
    count: 0,
    payments: [],
  },
  partial: {
    approved: 115300.25,
    refunded: 65300.25,
    remaining: 50000,
    status: "partially_paid",
    count: 2,
    payments: [
      {
        id: "rp1",
        amount: 50000,
        paidOn: "2026-10-06",
        reference: "NEFT-ZZ-001",
        recordedByName: "Accounts User",
        recordedAt: "2026-10-06T09:30:00Z",
      },
      {
        id: "rp2",
        amount: 15300.25,
        paidOn: "2026-10-07",
        reference: null,
        recordedByName: "Super Admin",
        recordedAt: "2026-10-07T10:15:00Z",
      },
    ],
  },
  paid: {
    approved: 115300.25,
    refunded: 115300.25,
    remaining: 0,
    status: "paid",
    count: 2,
    payments: [
      {
        id: "rp1",
        amount: 100000,
        paidOn: "2026-10-06",
        reference: "NEFT-ZZ-001",
        recordedByName: "Accounts User",
        recordedAt: "2026-10-06T09:30:00Z",
      },
      {
        id: "rp2",
        amount: 15300.25,
        paidOn: "2026-10-07",
        reference: "NEFT-ZZ-002",
        recordedByName: "Super Admin",
        recordedAt: "2026-10-07T10:15:00Z",
      },
    ],
  },
  zero: { approved: 0, refunded: 0, remaining: 0, status: "paid", count: 0, payments: [] },
};

/** FR-EMI-005 fixtures: the existing EMI health shown beside a BOOKED plot. green = nothing missed; null colour = CD-8 "needs a rule". */
const plotEmi = (
  o: Partial<PlotEmiIndicator> & { colour: PlotEmiIndicator["colour"] },
): PlotEmiIndicator => ({
  bookingId: "b3",
  missedTotal: 0,
  overdueAmount: 0,
  overdueCount: 0,
  nextDueDate: "2026-11-03",
  fullyPaid: false,
  ...o,
});
const plotEmiFixtures: Record<string, PlotEmiIndicator> = {
  green: plotEmi({ colour: "green" }),
  orange: plotEmi({ colour: "orange", missedTotal: 1, overdueAmount: 5000.5, overdueCount: 1 }),
  yellow: plotEmi({ colour: "yellow", missedTotal: 2, overdueAmount: 12000.75, overdueCount: 2 }),
  red: plotEmi({
    colour: "red",
    missedTotal: 3,
    overdueAmount: 30000,
    overdueCount: 3,
    nextDueDate: null,
  }),
  review: plotEmi({ colour: null, missedTotal: 2, overdueAmount: 8000, overdueCount: 2 }),
  paid: plotEmi({ colour: "green", nextDueDate: null, fullyPaid: true }),
};

const caseFixtures: Record<string, { c: CaseView; g: CaseGatewayInfo }> = {
  awaiting: { c: caseBase, g: noGateway },
  hold: {
    c: {
      ...caseBase,
      state: "on_hold",
      refundAmount: null,
      shortfallAmount: 4000.5,
      totalDeductions: 129001,
    },
    g: noGateway,
  },
  approved: {
    c: {
      ...caseBase,
      state: "approved",
      approvedByName: "Super Admin",
      approvedAt: "2026-10-05T10:00:00Z",
      approvalRemark: "Checked with the customer",
    },
    g: noGateway,
  },
  blocked: {
    c: {
      ...caseBase,
      state: "approved",
      approvedByName: "Super Admin",
      approvedAt: "2026-10-05T10:00:00Z",
    },
    g: { inFlight: 1, needsReview: 0 },
  },
  review: {
    c: {
      ...caseBase,
      state: "approved",
      approvedByName: "Super Admin",
      approvedAt: "2026-10-05T10:00:00Z",
    },
    g: { inFlight: 0, needsReview: 2 },
  },
  completed: {
    c: {
      ...caseBase,
      state: "completed",
      bookingStatus: "cancelled",
      plotStatus: "available",
      approvedByName: "Super Admin",
      approvedAt: "2026-10-05T10:00:00Z",
      executedByName: "Super Admin",
      executedAt: "2026-10-05T11:00:00Z",
    },
    g: noGateway,
  },
  withdrawn: {
    c: {
      ...caseBase,
      state: "withdrawn",
      withdrawnByName: "Super Admin",
      withdrawnAt: "2026-10-05T10:30:00Z",
      withdrawnReason: "Customer changed their mind",
    },
    g: noGateway,
  },
  red: {
    c: { ...caseBase, origin: "emi_red", redApprovalId: "r1", state: "awaiting_approval" },
    g: noGateway,
  },
  reserved: {
    c: {
      ...caseBase,
      bookingStatusAtOpen: "reserved",
      bookingStatus: "reserved",
      plotStatus: "reserved",
      paidManual: 0,
      paidGateway: 0,
      paidTotal: 0,
      paidCount: 0,
      commissionAmount: 0,
      commissionReason: null,
      gstApplicable: false,
      gstRate: null,
      gstBaseAmount: null,
      gstAmount: 0,
      governmentFees: [],
      otherDeductions: [],
      totalDeductions: 0,
      refundAmount: 0,
    },
    g: noGateway,
  },
};
const caseListBase: Omit<
  CaseListItem,
  | "customerId"
  | "projectId"
  | "executedAt"
  | "refundStatus"
  | "refundedAmount"
  | "remainingAmount"
  | "lastRefundOn"
>[] = [
  {
    id: "case-1",
    bookingId: "b3",
    customerName: "Meera Singh",
    projectName: "Eco Vista",
    plotNo: "A-3",
    state: "awaiting_approval",
    bookingStatusAtOpen: "booked",
    origin: "manual",
    paidTotal: 125000.5,
    totalDeductions: 9700.25,
    refundAmount: 115300.25,
    shortfallAmount: null,
    initiatedAt: "2026-10-05T09:30:00Z",
  },
  {
    id: "case-2",
    bookingId: "b4",
    customerName: "Asha Verma",
    projectName: "Eco Vista",
    plotNo: "A-4",
    state: "on_hold",
    bookingStatusAtOpen: "booked",
    origin: "emi_red",
    paidTotal: 50000,
    totalDeductions: 55000,
    refundAmount: null,
    shortfallAmount: 5000,
    initiatedAt: "2026-10-04T09:30:00Z",
  },
  {
    id: "case-3",
    bookingId: "b5",
    customerName: "Ravi Kumar With A Very Long Customer Name To Test Wrapping",
    projectName: "Green Meadows",
    plotNo: "B-1",
    state: "completed",
    bookingStatusAtOpen: "reserved",
    origin: "manual",
    paidTotal: 0,
    totalDeductions: 0,
    refundAmount: 0,
    shortfallAmount: null,
    initiatedAt: "2026-10-03T09:30:00Z",
  },
  {
    id: "case-4",
    bookingId: "b6",
    customerName: "Neha Rao",
    projectName: "Green Meadows",
    plotNo: "B-2",
    state: "withdrawn",
    bookingStatusAtOpen: "booked",
    origin: "manual",
    paidTotal: 10000,
    totalDeductions: 1000,
    refundAmount: 9000,
    shortfallAmount: null,
    initiatedAt: "2026-10-02T09:30:00Z",
  },
  {
    id: "case-5",
    bookingId: "b7",
    customerName: "Omar Sheikh",
    projectName: "Green Meadows",
    plotNo: "B-3",
    state: "approved",
    bookingStatusAtOpen: "booked",
    origin: "manual",
    paidTotal: 20000,
    totalDeductions: 20000,
    refundAmount: 0,
    shortfallAmount: null,
    initiatedAt: "2026-10-01T09:30:00Z",
  },
];
const caseList: CaseListItem[] = caseListBase.map((c) => ({
  ...c,
  customerId: "c-" + c.id,
  projectId: null,
  executedAt: c.state === "completed" ? "2026-10-06T09:30:00Z" : null,
  refundStatus: c.state === "completed" ? "not_started" : null,
  refundedAmount: c.state === "completed" ? 0 : null,
  remainingAmount: c.state === "completed" ? (c.refundAmount ?? 0) : null,
  lastRefundOn: null,
}));
const openCtx: CancellationBookingContext = {
  bookingId: "b3",
  customerName: "Meera Singh",
  projectName: "Eco Vista",
  plotNo: "A-3",
  status: "booked",
  amountPaid: 125000.5,
  paymentCount: 3,
  openCaseId: null,
  redApprovals: [
    { id: "r1", decidedAt: "2026-10-04T08:00:00Z", remark: "Three instalments missed" },
  ],
  gateway: { inFlight: 0, needsReview: 0 },
};

const fixtureReceipts: ReceiptView[] = [
  {
    id: "rc1",
    paymentId: "pay1",
    bookingId: "b3",
    customerId: "c1",
    amount: 100000.5,
    receiptNo: "DEV-RCPT-000001",
    numberingScheme: "dev-placeholder-v1",
    origin: "payment",
    issuedAt: "2026-10-05T09:00:00Z",
    hasDocument: true,
    snapshot: {
      schema_version: 1,
      payment_id: "pay1",
      project: "Eco Vista",
      plot_no: "A-3",
      customer: "Asha Verma",
      associate: null,
      payment_type: "ZZ-TEST Type",
      payment_mode: "ZZ-TEST Mode",
      amount: "100000.50",
      txn_ref: "TXN-0001",
      payment_date: "2026-10-05",
      collected_by: "Accounts User",
    },
  },
  {
    id: "rc2",
    paymentId: "pay0",
    bookingId: "b3",
    customerId: "c1",
    amount: 99.5,
    receiptNo: "DEV-RCPT-000002",
    numberingScheme: "dev-placeholder-v1",
    origin: "backfill",
    issuedAt: "2026-10-07T09:00:00Z",
    hasDocument: false,
    snapshot: {
      schema_version: 1,
      payment_id: "pay0",
      project: "Eco Vista",
      plot_no: "A-3",
      customer: "Ravi Kumar With A Very Long Customer Name To Test Wrapping Behaviour",
      associate: null,
      payment_type: null,
      payment_mode: null,
      amount: "99.50",
      txn_ref: null,
      payment_date: "2026-10-01",
      collected_by: null,
    },
  },
];

const emiItems: EmiListItem[] = [
  {
    bookingId: "b3",
    customerId: "c1",
    instalmentCount: 6,
    missedTotal: 0,
    missedRun: 0,
    colour: "green",
    customerName: "Asha Verma",
    projectName: "Eco Vista",
    plotNo: "A-3",
    amounts: {
      bookingId: "b3",
      instalmentCount: 6,
      scheduledTotal: 600000.5,
      paidAmount: 600000.5,
      unpaidAmount: 0,
      overdueAmount: 0,
      overdueCount: 0,
      nextDueDate: null,
      isClosed: false,
    },
  },
  {
    bookingId: "b4",
    customerId: "c2",
    instalmentCount: 12,
    missedTotal: 1,
    missedRun: 1,
    colour: "orange",
    customerName: "Meera Singh",
    projectName: "Eco Vista",
    plotNo: "A-4",
    amounts: {
      bookingId: "b4",
      instalmentCount: 12,
      scheduledTotal: 120000,
      paidAmount: 70000.25,
      unpaidAmount: 49999.75,
      overdueAmount: 10000,
      overdueCount: 1,
      nextDueDate: "2026-11-10",
      isClosed: false,
    },
  },
  {
    bookingId: "b5",
    customerId: "c3",
    instalmentCount: 12,
    missedTotal: 2,
    missedRun: 2,
    colour: "yellow",
    customerName: "Ravi Kumar With A Very Long Customer Name To Test Wrapping Behaviour",
    projectName: "Eco Vista",
    plotNo: "A-5",
    amounts: {
      bookingId: "b5",
      instalmentCount: 12,
      scheduledTotal: 240000,
      paidAmount: 100000,
      unpaidAmount: 140000,
      overdueAmount: 40000.5,
      overdueCount: 2,
      nextDueDate: "2026-11-15",
      isClosed: false,
    },
  },
  {
    bookingId: "b6",
    customerId: "c4",
    instalmentCount: 12,
    missedTotal: 3,
    missedRun: 3,
    colour: "red",
    customerName: "Neha Rao",
    projectName: "Green Meadows",
    plotNo: "B-1",
    amounts: {
      bookingId: "b6",
      instalmentCount: 12,
      scheduledTotal: 360000,
      paidAmount: 90000,
      unpaidAmount: 270000,
      overdueAmount: 90000.25,
      overdueCount: 3,
      nextDueDate: null,
      isClosed: false,
    },
  },
  {
    bookingId: "b7",
    customerId: "c5",
    instalmentCount: 12,
    missedTotal: 2,
    missedRun: 1,
    colour: null,
    customerName: "Omar Sheikh",
    projectName: "Green Meadows",
    plotNo: "B-2",
    amounts: {
      bookingId: "b7",
      instalmentCount: 12,
      scheduledTotal: 180000,
      paidAmount: 60000,
      unpaidAmount: 120000,
      overdueAmount: 30000,
      overdueCount: 2,
      nextDueDate: "2026-12-01",
      isClosed: false,
    },
  },
];
const fixtureInstalments: InstalmentView[] = [
  {
    id: "i1",
    bookingId: "b3",
    customerId: "c1",
    seq: 1,
    dueDate: "2026-08-10",
    amount: 1000,
    paidAmount: 1000,
    remainingAmount: 0,
    status: "paid",
    isMissed: false,
    paidOnTime: true,
    isClosed: false,
  },
  {
    id: "i2",
    bookingId: "b3",
    customerId: "c1",
    seq: 2,
    dueDate: "2026-09-10",
    amount: 1000.5,
    paidAmount: 400.25,
    remainingAmount: 600.25,
    status: "overdue",
    isMissed: true,
    paidOnTime: null,
    isClosed: false,
  },
  {
    id: "i3",
    bookingId: "b3",
    customerId: "c1",
    seq: 3,
    dueDate: "2026-12-10",
    amount: 1000,
    paidAmount: 250,
    remainingAmount: 750,
    status: "partial",
    isMissed: false,
    paidOnTime: null,
    isClosed: false,
  },
  {
    id: "i4",
    bookingId: "b3",
    customerId: "c1",
    seq: 4,
    dueDate: "2027-01-10",
    amount: 1000,
    paidAmount: 0,
    remainingAmount: 1000,
    status: "pending",
    isMissed: false,
    paidOnTime: null,
    isClosed: false,
  },
];
const redItems: RedApprovalView[] = [
  {
    id: "r1",
    bookingId: "b6",
    customerId: "c4",
    customerName: "Neha Rao",
    projectName: "Green Meadows",
    plotNo: "B-1",
    requestedAt: "2026-10-04T19:00:00Z",
    requestedForDate: "2026-10-05",
    decision: "pending",
    decidedAt: null,
    remark: null,
    bookingStatus: "booked",
    caseId: null,
    caseState: null,
  },
  {
    id: "r2",
    bookingId: "b8",
    customerId: "c6",
    customerName: "Karan Patel",
    projectName: "Eco Vista",
    plotNo: "C-2",
    requestedAt: "2026-09-04T19:00:00Z",
    requestedForDate: "2026-09-05",
    decision: "rejected",
    decidedAt: "2026-09-06T10:00:00Z",
    remark: "Customer promised to pay this week",
    bookingStatus: "booked",
    caseId: null,
    caseState: null,
  },
  {
    id: "r3",
    bookingId: "b9",
    customerId: "c7",
    customerName: "Sneha Iyer",
    projectName: "Eco Vista",
    plotNo: "C-3",
    requestedAt: "2026-08-04T19:00:00Z",
    requestedForDate: "2026-08-05",
    decision: "approved",
    decidedAt: "2026-08-06T10:00:00Z",
    remark: "Reviewed and approved",
    bookingStatus: "booked",
    caseId: null,
    caseState: null,
  },
];
const redItemsCancellation: RedApprovalView[] = [
  {
    ...redItems[2],
    id: "r10",
    bookingId: "b10",
    bookingStatus: "booked",
    caseId: null,
    caseState: null,
    plotNo: "C-1",
  },
  {
    ...redItems[2],
    id: "r11",
    bookingId: "b11",
    bookingStatus: "booked",
    caseId: "case-1",
    caseState: "approved",
    plotNo: "C-2",
  },
  {
    ...redItems[0],
    id: "r12",
    bookingId: "b12",
    bookingStatus: "cancelled",
    caseId: null,
    caseState: null,
    plotNo: "C-3",
  },
];

const fixtureCustomer: CustomerDetailView = {
  id: "c1",
  name: "Asha Verma",
  phone: "98765 43210",
  email: "asha.verma@example.test",
  address: "12, Sample Street, Dhanbad, Jharkhand",
  gst: null,
  sourceId: "s1",
  aadhaar: null,
  pan: null,
  associateId: null,
  sourceLabel: "Website",
  hasLogin: false,
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
  nominees: [{ id: "n1", name: "Rahul Verma", relationship: "Spouse", phone: "98765 00000" }],
  documents: [
    {
      id: "x1",
      documentTypeId: "d1",
      documentTypeLabel: "Sample document type (fixture)",
      filename: "identity-proof-front-and-back-scan-final-version.pdf",
      contentType: "application/pdf",
      sizeBytes: 482113,
      uploadedAt: "2026-10-04T10:00:00Z",
    },
    {
      id: "x2",
      documentTypeId: "d2",
      documentTypeLabel: "Another fixture type",
      filename: "photo.png",
      contentType: "image/png",
      sizeBytes: 2300000,
      uploadedAt: "2026-10-03T09:00:00Z",
    },
  ],
  documentCount: 2,
  lastUploadedAt: "2026-10-04T10:00:00Z",
};

// ---- Week 4 / 4A associates (FIXTURES ONLY; codes use the DEV placeholder format) ----------------------------------------------------
const fixtureRanks: RankRef[] = [
  ["PA", "Property Advisor"],
  ["SPA", "Senior Property Advisor"],
  ["TM", "Team Manager"],
  ["AGM", "Area Growth Manager"],
  ["BM", "Business Manager"],
  ["RBM", "Regional Business Manager"],
  ["ZBM", "Zonal Business Manager"],
  ["EBP", "Executive Business Partner"],
  ["CBP", "Crown Business Partner"],
].map(([code, name], i) => ({ id: `rk${i + 1}`, code, name, level: i + 1 }));
const fixtureAssociates: AssociateListItem[] = [
  {
    id: "as1",
    associateCode: "DEV-ASC-000001",
    fullName: "Asha Menon",
    rank: fixtureRanks[1],
    joiningDate: "2026-04-01",
    status: "active",
    hasLogin: true,
    approvalStatus: "approved",
    sponsor: null,
    sponsorCode: null,
    mobile: null,
    email: null,
    profession: null,
  },
  {
    id: "as2",
    associateCode: "DEV-ASC-000002",
    fullName: "Ravi Kumar",
    rank: fixtureRanks[0],
    joiningDate: "2026-06-15",
    status: "active",
    hasLogin: false,
    approvalStatus: "approved",
    sponsor: null,
    sponsorCode: null,
    mobile: null,
    email: null,
    profession: null,
  },
  {
    id: "as3",
    associateCode: "DEV-ASC-000003",
    fullName: "Sundaravadivelu Ramakrishnan Iyer (a very long fixture name)",
    rank: fixtureRanks[2],
    joiningDate: "2025-11-20",
    status: "inactive",
    hasLogin: false,
    approvalStatus: "approved",
    sponsor: null,
    sponsorCode: null,
    mobile: null,
    email: null,
    profession: null,
  },
  {
    id: "as4",
    associateCode: "DEV-ASC-000004",
    fullName: "Meera Pillai",
    rank: fixtureRanks[8],
    joiningDate: "2026-09-30",
    status: "active",
    hasLogin: false,
    approvalStatus: "approved",
    sponsor: null,
    sponsorCode: null,
    mobile: null,
    email: null,
    profession: null,
  },
];
const associateDetail = (o: Partial<AssociateDetailView> = {}): AssociateDetailView => ({
  ...fixtureAssociates[0],
  gst: "29ABCDE1234F1Z5",
  aadhaar: null,
  pan: null,
  rejectReason: null,
  downlineCount: 0,
  createdAt: "2026-10-06T05:30:00Z",
  deactivatedAt: null,
  login: { userId: "u-adv", loginId: "asha.menon", fullName: "Asha Menon" },
  history: [
    {
      seq: 1,
      fromRank: null,
      toRank: fixtureRanks[1],
      reason: "initial",
      effectiveAt: "2026-10-06T05:30:00Z",
    },
  ],
  ...o,
});
const linkableFixtureUsers = [
  { id: "u-1", loginId: "ravi.kumar", fullName: "Ravi Kumar" },
  { id: "u-2", loginId: "meera.p", fullName: "Meera Pillai" },
];

function Frame({
  active,
  children,
  notifications,
}: {
  active: string;
  children: React.ReactNode;
  notifications?: { unread: number; href: string } | null;
}) {
  return (
    <AppShell
      // Same rule as the real menu: items hidden in the registry (the Bookings tab) never appear.
      navItems={nav.filter((n) => !NAV_REGISTRY.find((r) => r.key === n.key)?.hidden)}
      activeKey={active}
      user={{ name: "Super Admin", roleName: "Super Admin" }}
      notifications={notifications}
    >
      {children}
    </AppShell>
  );
}

export default async function Preview({
  params,
  searchParams,
}: PageProps<"/dev-preview/[screen]">) {
  if (process.env.NODE_ENV === "production") notFound();
  const { screen } = await params;
  const fin = financeScreen(screen, await searchParams, Frame);
  if (fin) return fin;
  const rep = reportsScreen(screen, await searchParams, Frame);
  if (rep) return rep;
  const portal = customerScreen(screen, await searchParams); // Finance Phase 4: customer portal + advisor own-scope fixtures
  if (portal) return portal;
  const sales = salesScreen(screen, Frame);
  if (sales) return sales;
  const onboarding = onboardingScreen(screen, Frame); // associate self-registration fixtures
  if (onboarding) return onboarding;
  switch (screen) {
    case "login":
      return (
        <AuthCard title="Sign in">
          <LoginForm reason="timeout" />
        </AuthCard>
      );
    case "change-password":
      return (
        <AuthCard title="Change password" subtitle="Signed in as accounts.demo">
          <ChangePasswordForm forced minLength={8} />
        </AuthCard>
      );
    case "dashboard":
      return (
        <Frame active="dashboard">
          <DashboardView
            name="Super Admin"
            roleLine="Super Admin · Administration panel"
            inventory={{
              projectCount: fixtureProjects.length,
              totalPlots: fixtureProjects.reduce((n, p) => n + p.totalPlots, 0),
              totals: fixtureProjects.reduce((t, p) => {
                for (const st of PLOT_STATUSES) t[st] += p.counts[st];
                return t;
              }, countsOf([])),
              projects: fixtureProjects,
            }}
            crm={{
              customerCount: 3,
              withDocuments: 2,
              bySource: [
                { label: "Direct Inquiry", count: 1 },
                { label: "Website", count: 1 },
                { label: "Reference", count: 1 },
              ],
              recent: fixtureCustomers.slice(0, 3).map((c) => ({
                id: c.id,
                name: c.name,
                sourceLabel: c.sourceLabel,
                createdAt: "2026-10-01T09:00:00Z",
              })),
            }}
            links={[{ key: "users", label: "Users", href: "/dev-preview/users" }]}
          />
        </Frame>
      );
    case "dashboard-empty":
      return (
        <Frame active="dashboard">
          <DashboardView
            name="New User"
            roleLine="Customer · Customer panel"
            inventory={null}
            crm={null}
            links={[]}
          />
        </Frame>
      );
    case "payments":
    case "payments-empty":
    case "payments-readonly": {
      const rows = screen === "payments-empty" ? [] : fixturePayments;
      return (
        <Frame active="payments">
          <PageHeader title="Payments" description="Manually recorded payments." />
          <PaymentsTabs
            active="payments"
            hrefs={{ payments: "/dev-preview/payments", collect: "/dev-preview/payment-collect" }}
          />
          <PaymentsView
            payments={rows}
            total={rows.length}
            pageSize={25}
            filters={{ page: 1 }}
            projects={bookingProjects}
            canAdd={screen !== "payments-readonly"}
            basePath={`/dev-preview/${screen}`}
          />
        </Frame>
      );
    }
    case "payment-collect": {
      const sp = await searchParams;
      const status = typeof sp.status === "string" ? (sp.status as CollectStatus) : undefined;
      const q = typeof sp.q === "string" ? sp.q.toLowerCase() : "";
      const all = fixtureCollectRows.filter(
        (r) => !q || `${r.customerName} ${r.plotNo}`.toLowerCase().includes(q),
      );
      const items = status ? all.filter((r) => r.status === status) : all;
      return (
        <Frame active="payments">
          <PageHeader
            title="Payments"
            description="Collections per booking: billed, collected, remaining and overdue. Share a payment link with the customer in one tap."
          />
          <PaymentsTabs
            active="collect"
            hrefs={{ payments: "/dev-preview/payments", collect: "/dev-preview/payment-collect" }}
          />
          <PaymentCollectView
            items={items}
            total={items.length}
            pageSize={25}
            summary={summarize(all)}
            filters={{ page: 1, status, q: q || undefined }}
            projects={bookingProjects}
            canRecord
            basePath="/dev-preview/payment-collect"
          />
        </Frame>
      );
    }
    case "cancellations":
    case "cancellations-empty":
    case "cancellations-readonly": {
      const sp = await searchParams;
      const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
      return (
        <Frame active="cancellations">
          <PageHeader title="Cancellations" description="Cancellation cases." />
          <CancellationsView
            cases={screen === "cancellations-empty" ? [] : caseList}
            total={screen === "cancellations-empty" ? 0 : caseList.length}
            pageSize={25}
            page={1}
            canOpen={screen !== "cancellations-readonly"}
            state={str(sp.state)}
            project={str(sp.project)}
            q={str(sp.q)}
            projects={[
              { id: "p1", name: "Eco Vista" },
              { id: "p2", name: "Green Meadows" },
              { id: "p3", name: "Royal Enclave" },
              { id: "p4", name: "Lake View" },
            ]}
            basePath={`/dev-preview/${screen}`}
          />
        </Frame>
      );
    }
    case "cancellation-awaiting":
    case "cancellation-hold":
    case "cancellation-approved":
    case "cancellation-blocked":
    case "cancellation-review":
    case "cancellation-completed":
    case "cancellation-withdrawn":
    case "cancellation-red":
    case "cancellation-reserved":
    case "cancellation-readonly": {
      const key =
        screen === "cancellation-readonly" ? "approved" : screen.replace("cancellation-", "");
      const f = caseFixtures[key === "approved" || key === "awaiting" ? key : key];
      return (
        <Frame active="cancellations">
          <PageHeader
            title="Cancellation case"
            description="Frozen snapshot of the cancellation and the calculated refund"
          />
          <CancellationDetail
            c={f.c}
            gateway={f.g}
            refund={key === "completed" ? refundFixtures.none : null}
            canAct={screen !== "cancellation-readonly"}
            canRefund={screen === "cancellation-completed"}
          />
        </Frame>
      );
    }
    case "cancellation-refund-none":
    case "cancellation-refund-partial":
    case "cancellation-refund-paid":
    case "cancellation-refund-zero":
    case "cancellation-refund-readonly": {
      const k =
        screen === "cancellation-refund-readonly"
          ? "partial"
          : screen.replace("cancellation-refund-", "");
      const base = caseFixtures.completed;
      return (
        <Frame active="cancellations">
          <PageHeader
            title="Cancellation case"
            description="Frozen snapshot of the cancellation, the refund and its payments"
          />
          <CancellationDetail
            c={
              k === "zero"
                ? { ...base.c, refundAmount: 0, totalDeductions: base.c.paidTotal }
                : base.c
            }
            gateway={base.g}
            refund={refundFixtures[k]}
            canAct={false}
            canRefund={screen !== "cancellation-refund-readonly"}
          />
        </Frame>
      );
    }
    case "cancellation-new":
    case "cancellation-new-pick":
    case "cancellation-new-open-case":
    case "cancellation-new-gateway":
      return (
        <Frame active="cancellations">
          <PageHeader
            title="Open cancellation"
            description="Capture the deductions; the refund is calculated from the posted payments."
          />
          <OpenCancellationForm
            bookings={[
              {
                id: "b3",
                label: "Eco Vista · Plot A-3 · Meera Singh · Booked",
                title: "Eco Vista · Plot A-3",
                hint: "Meera Singh · Booked",
                keywords: "9876500003",
              },
              {
                id: "b9",
                label: "Eco Vista · Plot A-9 · Asha Verma · Reserved",
                title: "Eco Vista · Plot A-9",
                hint: "Asha Verma · Reserved · Case already open",
                keywords: "9876500009",
              },
              // a long list, as on a real database: the picker must stay usable by searching
              ...Array.from({ length: 80 }, (_, i) => {
                const project = ["Green Meadows", "Royal Enclave", "Lake View"][i % 3];
                const status = i % 4 === 0 ? "Reserved" : "Booked";
                const customer = ["Ravi Kumar", "Sunita Rao", "Imran Khan", "Priya Nair"][i % 4];
                return {
                  id: `bl${i}`,
                  label: `${project} · Plot B-${i + 1} · ${customer} · ${status}`,
                  title: `${project} · Plot B-${i + 1}`,
                  hint: `${customer} · ${status}`,
                  keywords: `98765${String(10000 + i)}`,
                };
              }),
            ]}
            context={
              screen === "cancellation-new-pick"
                ? null
                : screen === "cancellation-new-open-case"
                  ? { ...openCtx, openCaseId: "case-1" }
                  : screen === "cancellation-new-gateway"
                    ? { ...openCtx, gateway: { inFlight: 1, needsReview: 1 } }
                    : openCtx
            }
          />
        </Frame>
      );
    case "associates":
    case "associates-empty":
    case "associates-readonly":
    case "associates-advisor": {
      const rows =
        screen === "associates-empty"
          ? []
          : screen === "associates-advisor"
            ? fixtureAssociates.slice(0, 1)
            : fixtureAssociates;
      return (
        <Frame active="associates">
          <PageHeader
            title="Associate Directory"
            description="Associates with their Associate Code, rank, joining date and status."
          />
          <AssociatesView
            associates={rows.map((r, i) =>
              i === 0
                ? { ...r, sponsorCode: "SP-0A1B2C3D", profession: "Business", mobile: "9876543210" }
                : r,
            )}
            total={rows.length}
            pageSize={25}
            filters={{
              page: 1,
              view: (await searchParams).view === "cards" ? "cards" : undefined,
            }}
            ranks={fixtureRanks}
            addRanks={fixtureRanks}
            sponsors={[
              { id: "sp-1", fullName: "Asha Menon", associateCode: "DEV-ASC-000001", rankCode: "SPA" },
            ]}
            projects={[{ id: "11111111-1111-4111-8111-0000000000a1", name: "Eco Vista", location: "Pune" }]}
            canBook
            canAdd={screen === "associates" || screen === "associates-empty"}
            basePath={`/dev-preview/${screen}`}
          />
        </Frame>
      );
    }
    case "associate-detail":
    case "associate-detail-unlinked":
    case "associate-detail-no-linkable":
    case "associate-detail-readonly":
    case "associate-detail-inactive": {
      const a =
        screen === "associate-detail-inactive"
          ? associateDetail({
              ...fixtureAssociates[2],
              gst: null,
              login: null,
              deactivatedAt: "2026-10-05T10:00:00Z",
              history: [
                {
                  seq: 1,
                  fromRank: null,
                  toRank: fixtureRanks[2],
                  reason: "initial",
                  effectiveAt: "2025-11-20T05:30:00Z",
                },
              ],
            })
          : screen === "associate-detail-unlinked" || screen === "associate-detail-no-linkable"
            ? associateDetail({ hasLogin: false, login: null })
            : screen === "associate-detail-readonly"
              ? associateDetail({ login: null })
              : associateDetail();
      const admin = screen !== "associate-detail-readonly";
      return (
        <Frame active="associates">
          <PageHeader title={a.fullName} description="Associate profile" />
          <AssociateDetail
            associate={a}
            ranks={[]}
            canEdit={admin}
            canDeactivate={admin}
            canManageLogin={admin}
            linkableUsers={screen === "associate-detail-no-linkable" ? [] : linkableFixtureUsers}
          />
        </Frame>
      );
    }
    case "expenses":
    case "expenses-empty":
    case "expenses-readonly":
    case "expenses-project": {
      const rows =
        screen === "expenses-empty"
          ? []
          : screen === "expenses-project"
            ? fixtureExpenses.slice(0, 2)
            : fixtureExpenses;
      return (
        <Frame active="expenses">
          <PageHeader title="Project Expenses" description="Expenses recorded per project." />
          <ExpensesView
            expenses={rows}
            total={rows.length}
            pageSize={25}
            filters={{ page: 1, project: screen === "expenses-project" ? "p1" : undefined }}
            projects={expenseProjects}
            heads={expenseHeads}
            projectTotal={
              screen === "expenses-project"
                ? { projectId: "p1", expenseCount: 2, totalAmount: 125000.6 }
                : null
            }
            canAdd={screen !== "expenses-readonly"}
            basePath={`/dev-preview/${screen}`}
          />
        </Frame>
      );
    }
    case "expense-new":
    case "expense-new-no-heads":
    case "expense-new-no-projects":
      return (
        <Frame active="expenses">
          <PageHeader title="Add expense" description="Record an expense against a project." />
          <AddExpenseForm
            projects={screen === "expense-new-no-projects" ? [] : expenseProjects}
            heads={screen === "expense-new-no-heads" ? [] : expenseHeads}
          />
        </Frame>
      );
    case "expense-detail":
    case "expense-detail-inactive-head":
      return (
        <Frame active="expenses">
          <PageHeader title="Expense" description="Recorded project expense" />
          <ExpenseDetail
            expense={screen === "expense-detail" ? fixtureExpenses[0] : fixtureExpenses[1]}
          />
        </Frame>
      );
    case "online-payments":
    case "online-payments-empty":
    case "online-payments-readonly":
    case "online-payments-unconfigured": {
      const rows = screen === "online-payments-empty" ? [] : fixtureGateway;
      return (
        <Frame active="online_payments">
          <PageHeader
            title="Online Payments"
            description="Gateway transactions and their status."
          />
          <OnlinePaymentsView
            transactions={rows}
            total={rows.length}
            pageSize={25}
            page={1}
            config={
              screen === "online-payments-unconfigured"
                ? { enabled: false, mode: "test", configured: false, adapter: "none" }
                : gwConfig
            }
            canStart={screen !== "online-payments-readonly"}
            basePath={`/dev-preview/${screen}`}
          />
        </Frame>
      );
    }
    case "online-payment-detail":
    case "online-payment-detail-pending":
    case "online-payment-detail-failed":
    case "online-payment-detail-review":
    case "online-payment-detail-readonly":
    case "online-payment-detail-reconciled": {
      const t =
        screen === "online-payment-detail"
          ? fixtureGateway[0]
          : screen === "online-payment-detail-failed"
            ? fixtureGateway[2]
            : screen === "online-payment-detail-review"
              ? fixtureGateway[3]
              : fixtureGateway[1];
      return (
        <Frame active="online_payments">
          <PageHeader title="Online payment" description="Gateway transaction" />
          <OnlinePaymentDetail
            t={t}
            canRecheck={screen !== "online-payment-detail-readonly"}
            reconciliation={
              screen === "online-payment-detail-reconciled"
                ? {
                    note: "Matches settlement of 12 Oct",
                    reconciledAt: "2026-10-13T09:00:00Z",
                    reconciledByName: "Accounts User",
                    statusAtTime: "success",
                  }
                : null
            }
          />
        </Frame>
      );
    }
    case "pay-online":
    case "pay-online-unconfigured":
    case "pay-online-no-bookings":
      return (
        <Frame active="online_payments">
          <PageHeader
            title="Pay online"
            description="Start an online payment for a confirmed booking (test mode)."
          />
          <PayOnlineForm
            bookings={screen === "pay-online-no-bookings" ? [] : paymentBookings}
            types={
              screen === "pay-online-unconfigured" ? [] : [{ id: "t1", label: "ZZ-TEST Type" }]
            }
            modes={
              screen === "pay-online-unconfigured" ? [] : [{ id: "m1", label: "ZZ-TEST Online" }]
            }
            initialBookingId="b3"
          />
        </Frame>
      );
    case "record-payment":
    case "record-payment-unconfigured":
    case "record-payment-no-bookings":
      return (
        <Frame active="payments">
          <PageHeader
            title="Record payment"
            description="Enter a payment received for a confirmed booking."
          />
          <RecordPaymentForm
            bookings={screen === "record-payment-no-bookings" ? [] : paymentBookings}
            types={
              screen === "record-payment-unconfigured" ? [] : [{ id: "t1", label: "ZZ-TEST Type" }]
            }
            modes={
              screen === "record-payment-unconfigured" ? [] : [{ id: "m1", label: "ZZ-TEST Mode" }]
            }
            initialBookingId="b3"
            today="2026-10-05"
          />
        </Frame>
      );
    case "emi":
    case "emi-empty":
    case "emi-readonly": {
      const rows = screen === "emi-empty" ? [] : emiItems;
      return (
        <Frame active="emi">
          <PageHeader
            title="EMI tracking"
            description="Bookings with an EMI schedule and their EMI colour."
          />
          <EmiTabs active="list" />
          <EmiView
            items={rows}
            total={rows.length}
            pageSize={25}
            filters={{ page: 1 }}
            projects={bookingProjects}
            canAdd={screen !== "emi-readonly"}
            basePath={`/dev-preview/${screen}`}
          />
        </Frame>
      );
    }
    case "emi-new":
    case "emi-new-none":
      return (
        <Frame active="emi">
          <PageHeader
            title="Create EMI schedule"
            description="Enter the instalments for a confirmed EMI booking."
          />
          <ScheduleForm
            bookings={
              screen === "emi-new-none"
                ? []
                : [{ id: "b3", customerId: "c1", label: "Eco Vista · Plot A-3 · Asha Verma" }]
            }
            initialBookingId="b3"
          />
        </Frame>
      );
    case "red-approvals-cancellation":
      return (
        <Frame active="emi">
          <PageHeader
            title="Red approvals"
            description="Bookings with 3 consecutive missed EMIs."
          />
          <RedApprovalsView items={redItemsCancellation} canDecide canOpenCase />
        </Frame>
      );
    case "red-approvals":
    case "red-approvals-readonly":
    case "red-approvals-empty":
      return (
        <Frame active="emi">
          <PageHeader
            title="Red approvals"
            description="Bookings with 3 consecutive missed EMIs."
          />
          <EmiTabs active="red" />
          <RedApprovalsView
            items={screen === "red-approvals-empty" ? [] : redItems}
            canDecide={screen !== "red-approvals-readonly"}
          />
        </Frame>
      );
    case "booking-detail-emi-cancelled":
      return (
        <Frame active="bookings">
          <PageHeader title="Eco Vista · Plot A-3" description="Booking details" />
          <BookingEmi
            bookingId="b3"
            instalments={fixtureInstalments.map((i) => ({
              ...i,
              isClosed: true,
              isMissed: false,
              status: i.remainingAmount > 0 ? "closed" : i.status,
            }))}
            amounts={{
              bookingId: "b3",
              instalmentCount: 4,
              scheduledTotal: 3000.5,
              paidAmount: 1650.25,
              unpaidAmount: 2350.25,
              overdueAmount: 0,
              overdueCount: 0,
              nextDueDate: null,
              isClosed: true,
            }}
            health={null}
            canCreate={false}
            canRecordPayment
          />
        </Frame>
      );
    case "booking-detail-emi":
    case "booking-detail-emi-none":
      return (
        <Frame active="bookings">
          <PageHeader title="Eco Vista · Plot A-3" description="Booking details" />
          <BookingEmi
            bookingId="b3"
            instalments={screen === "booking-detail-emi" ? fixtureInstalments : []}
            amounts={
              screen === "booking-detail-emi"
                ? {
                    bookingId: "b3",
                    instalmentCount: 4,
                    scheduledTotal: 3000.5,
                    paidAmount: 1650.25,
                    unpaidAmount: 2350.25,
                    overdueAmount: 600.25,
                    overdueCount: 1,
                    nextDueDate: "2026-12-10",
                    isClosed: false,
                  }
                : null
            }
            health={
              screen === "booking-detail-emi"
                ? {
                    bookingId: "b3",
                    customerId: "c1",
                    instalmentCount: 4,
                    missedTotal: 1,
                    missedRun: 1,
                    colour: "orange",
                  }
                : {
                    bookingId: "b3",
                    customerId: "c1",
                    instalmentCount: 0,
                    missedTotal: 0,
                    missedRun: 0,
                    colour: null,
                  }
            }
            canCreate={screen === "booking-detail-emi-none"}
            canRecordPayment
          />
        </Frame>
      );
    case "record-payment-instalment":
      return (
        <Frame active="payments">
          <PageHeader
            title="Record payment"
            description="Enter a payment received for a confirmed booking."
          />
          <RecordPaymentForm
            bookings={paymentBookings}
            types={[{ id: "t1", label: "ZZ-TEST Type" }]}
            modes={[{ id: "m1", label: "ZZ-TEST Mode" }]}
            initialBookingId="b3"
            initialInstalmentId="i2"
            today="2026-10-05"
          />
        </Frame>
      );
    case "receipts":
    case "receipts-empty": {
      const rows = screen === "receipts-empty" ? [] : fixtureReceipts;
      return (
        <Frame active="receipts">
          <PageHeader title="Receipts" description="Money receipts, one per payment." />
          <ReceiptsView
            receipts={rows}
            total={rows.length}
            pageSize={25}
            filters={{ page: 1 }}
            basePath={`/dev-preview/${screen}`}
          />
        </Frame>
      );
    }
    case "receipt-detail":
    case "receipt-detail-backfill":
      return (
        <Frame active="receipts">
          <PageHeader title="Money receipt" description="Receipt details" />
          <ReceiptDetail
            receipt={screen === "receipt-detail" ? fixtureReceipts[0] : fixtureReceipts[1]}
          />
        </Frame>
      );
    case "payment-detail-legacy":
    case "payment-detail-legacy-readonly":
      return (
        <Frame active="payments">
          <PageHeader title="Payment" description="Recorded payment" />
          <PaymentDetail
            payment={fixturePayments[1]}
            canViewLedger
            canIssueReceipt={screen === "payment-detail-legacy"}
          />
        </Frame>
      );
    case "payment-detail":
      return (
        <Frame active="payments">
          <PageHeader title="Payment" description="Recorded payment" />
          <PaymentDetail payment={fixturePayments[0]} canViewLedger />
        </Frame>
      );
    case "ledger":
    case "ledger-empty": {
      const e = screen === "ledger-empty" ? [] : fixtureLedger;
      return (
        <Frame active="customers">
          <PageHeader title="Asha Verma · Ledger" description="Debit / credit entries." />
          <LedgerView
            entries={e}
            totals={{ entryCount: e.length, totalDebit: 0, totalCredit: e.length ? 100000.6 : 0 }}
          />
        </Frame>
      );
    }
    case "booking-detail-paid":
      return (
        <Frame active="bookings">
          <PageHeader title="Eco Vista · Plot A-3" description="Booking details" />
          <BookingDetail
            booking={fixtureBookings[2]}
            canAdd
            canEdit
            canViewCustomer
            canRecordPayment
            payments={{
              payments: fixturePayments,
              summary: { paymentCount: 2, totalPaid: 100000.6 },
            }}
          />
        </Frame>
      );
    case "bookings":
    case "bookings-empty":
    case "reservations": {
      const mode = screen === "reservations" ? "reservations" : "list";
      const rows =
        screen === "bookings-empty"
          ? []
          : mode === "reservations"
            ? fixtureBookings.filter((b) => b.status === "reserved")
            : fixtureBookings;
      return (
        <Frame active="bookings">
          <PageHeader
            title={mode === "reservations" ? "Reservations" : "Bookings"}
            description="Reservations and confirmed bookings."
          />
          <BookingTabs active={mode} />
          <BookingsView
            mode={mode}
            bookings={rows}
            total={rows.length}
            pageSize={25}
            filters={bookingFilters}
            projects={bookingProjects}
            canAdd
            canEdit
            basePath={`/dev-preview/${screen}`}
          />
        </Frame>
      );
    }
    case "bookings-readonly":
      return (
        <Frame active="bookings">
          <PageHeader title="Bookings" description="Reservations and confirmed bookings." />
          <BookingTabs active="list" />
          <BookingsView
            mode="list"
            bookings={fixtureBookings}
            total={4}
            pageSize={25}
            filters={bookingFilters}
            projects={bookingProjects}
            canAdd={false}
            canEdit={false}
            basePath="/dev-preview/bookings-readonly"
          />
        </Frame>
      );
    case "new-booking":
    case "new-booking-no-customers":
      return (
        <Frame active="bookings">
          <PageHeader title="New booking" description="Select a plot and a customer." />
          <NewBookingFlow
            projects={[{ id: "pr1", name: "Eco Vista", location: "Dhanbad" }]}
            project={{ id: "pr1", name: "Eco Vista" }}
            plots={fixturePlots
              .filter((p) => p.status === "available")
              .map((p) => ({
                id: p.id,
                plotNo: p.plotNo,
                size: p.size,
                area: p.area,
                rate: p.rate,
                facing: p.facing,
                isCorner: p.isCorner,
                premium: p.premium,
              }))}
            reservation={null}
            canSearchCustomers={screen === "new-booking"}
          />
        </Frame>
      );
    case "new-booking-reservation":
      return (
        <Frame active="bookings">
          <PageHeader
            title="Convert to booking"
            description="Confirm the price and payment plan."
          />
          <NewBookingFlow
            projects={[]}
            project={null}
            plots={[]}
            reservation={{ booking: fixtureBookings[0], plotRate: 2500 }}
            canSearchCustomers={false}
          />
        </Frame>
      );
    case "booking-detail":
    case "booking-detail-expired":
    case "booking-detail-booked":
      return (
        <Frame active="bookings">
          <PageHeader title="Eco Vista · Plot A-1" description="Booking details" />
          <BookingDetail
            booking={
              screen === "booking-detail"
                ? fixtureBookings[0]
                : screen === "booking-detail-expired"
                  ? fixtureBookings[1]
                  : fixtureBookings[2]
            }
            canAdd
            canEdit
            canViewCustomer
          />
        </Frame>
      );
    case "users":
      return (
        <Frame active="users">
          <div>
            <PageHeader
              title="Users"
              description="Create users, assign roles, deactivate accounts and reset passwords."
            />
            <UsersView
              users={users}
              roles={[{ id: "r2", name: "Accounts", panel: "admin" }]}
              canAdd
              canEdit
              isSuperAdmin
              currentUserId="1"
            />
          </div>
        </Frame>
      );
    case "roles":
      return (
        <Frame active="roles">
          <div>
            <PageHeader
              title="Roles & Permissions"
              description="Create roles and tick access per module."
            />
            <RolesView roles={roles} canAdd canEdit canDelete callerPanel="admin" />
          </div>
        </Frame>
      );
    case "customers":
      return (
        <Frame active="customers">
          <div>
            <PageHeader title="Customers" description="Customer records and KYC." />
            <CustomersView
              customers={fixtureCustomers}
              total={3}
              pageSize={25}
              filters={{ page: 1, limit: 25 }}
              sources={srcOptions}
              canAdd
              canEdit
              basePath="/dev-preview/customers"
            />
          </div>
        </Frame>
      );
    case "customers-empty":
      return (
        <Frame active="customers">
          <div>
            <PageHeader title="Customers" description="Customer records and KYC." />
            <CustomersView
              customers={[]}
              total={0}
              pageSize={25}
              filters={{ page: 1, limit: 25 }}
              sources={srcOptions}
              canAdd
              canEdit
              basePath="/dev-preview/customers"
            />
          </div>
        </Frame>
      );
    case "customer-detail":
      return (
        <Frame active="customers">
          <div>
            <PageHeader title="Asha Verma" description="Customer profile" />
            <CustomerDetail
              customer={fixtureCustomer}
              sources={srcOptions}
              documentTypes={docTypeOptions}
              canEdit
              canUpload
            />
          </div>
        </Frame>
      );
    case "customer-detail-no-doc-types":
      return (
        <Frame active="customers">
          <div>
            <PageHeader title="Asha Verma" description="Customer profile" />
            <CustomerDetail
              customer={{ ...fixtureCustomer, documents: [], documentCount: 0, nominees: [] }}
              sources={srcOptions}
              documentTypes={[]}
              canEdit
              canUpload
            />
          </div>
        </Frame>
      );
    case "customer-detail-readonly":
      return (
        <Frame active="customers">
          <div>
            <PageHeader title="Asha Verma" description="Customer profile" />
            <CustomerDetail
              customer={fixtureCustomer}
              sources={srcOptions}
              documentTypes={docTypeOptions}
              canEdit={false}
              canUpload={false}
            />
          </div>
        </Frame>
      );
    case "projects":
      return (
        <Frame active="projects">
          <div>
            <PageHeader title="Projects" description="Projects and their plot counts." />
            <ProjectsView projects={fixtureProjects} canAdd canEdit canDelete />
          </div>
        </Frame>
      );
    case "projects-empty":
      return (
        <Frame active="projects">
          <div>
            <PageHeader title="Projects" description="Projects and their plot counts." />
            <ProjectsView projects={[]} canAdd canEdit canDelete />
          </div>
        </Frame>
      );
    case "plots":
      return (
        <Frame active="plots">
          <div>
            <PageHeader title="Plots" description="Plot inventory by project." />
            <PlotsTabs active="list" projectId="pr1" />
            <ProjectPicker projects={fixtureProjects} value="pr1" basePath="/dev-preview/plots" />
            <PlotsView
              projectId="pr1"
              plots={fixturePlots.slice(0, 20)}
              total={48}
              pageSize={20}
              filters={{ page: 1 }}
              canAdd
              canEdit
              basePath="/dev-preview/plots"
            />
          </div>
        </Frame>
      );
    case "plots-empty":
      return (
        <Frame active="plots">
          <div>
            <PageHeader title="Plots" description="Plot inventory by project." />
            <PlotsTabs active="list" projectId="pr3" />
            <PlotsView
              projectId="pr3"
              plots={[]}
              total={0}
              pageSize={50}
              filters={{ page: 1 }}
              canAdd
              canEdit
              basePath="/dev-preview/plots"
            />
          </div>
        </Frame>
      );
    case "plots-layout":
      return (
        <Frame active="plots">
          <div>
            <PageHeader title="Plot Layout" description="Colour-coded plots by status." />
            <PlotsTabs active="layout" projectId="pr1" />
            <ProjectPicker
              projects={fixtureProjects}
              value="pr1"
              basePath="/dev-preview/plots-layout"
            />
            <PlotLayoutView plots={fixturePlots} canEdit />
          </div>
        </Frame>
      );
    case "plots-layout-reserve":
      return (
        <Frame active="plots">
          <PageHeader title="Plot Layout" description="Colour-coded plots by status." />
          <PlotLayoutView plots={fixturePlots} canEdit canReserve />
        </Frame>
      );
    case "plots-board":
      return (
        <Frame active="plots">
          <div>
            <PageHeader title="Plot Status Board" description="Plots per status." />
            <PlotsTabs active="board" />
            <StatusBoard
              projects={fixtureProjects}
              totals={countsOf(fixturePlots)}
              totalPlots={fixturePlots.length + 14}
            />
          </div>
        </Frame>
      );
    case "plot-detail-emi-green":
    case "plot-detail-emi-orange":
    case "plot-detail-emi-yellow":
    case "plot-detail-emi-red":
    case "plot-detail-emi-review":
    case "plot-detail-emi-paid": {
      const key = screen.replace("plot-detail-emi-", "");
      return (
        <Frame active="plots">
          <div>
            <PageHeader title="Plot A-3" description="Eco Vista" />
            <PlotDetail
              plot={{ ...fixturePlots[0], plotNo: "A-3", status: "booked" }}
              project={{ id: "pr1", name: "Eco Vista", location: "Dhanbad" }}
              canEdit={false}
              emi={plotEmiFixtures[key]}
            />
          </div>
        </Frame>
      );
    }
    case "plots-layout-emi": {
      const booked = fixturePlots.filter((p) => p.status === "booked").slice(0, 5);
      const colours = ["green", "orange", "yellow", "red", "review"];
      const emi = Object.fromEntries(booked.map((p, i) => [p.id, plotEmiFixtures[colours[i]]]));
      return (
        <Frame active="plots">
          <PageHeader title="Plot Layout" description="Colour-coded plots by status." />
          <PlotLayoutView plots={fixturePlots} canEdit emi={emi} />
        </Frame>
      );
    }
    case "plot-detail-facing-other": // a legacy free-text facing outside the picker list (opens as "Other")
      return (
        <Frame active="plots">
          <div>
            <PageHeader title="Plot A-1" description="Eco Vista" />
            <PlotDetail
              plot={{ ...fixturePlots[0], facing: "Park facing", area: 1200.5, rate: 2500, premium: 0 }}
              project={{ id: "pr1", name: "Eco Vista", location: "Dhanbad" }}
              canEdit
            />
          </div>
        </Frame>
      );
    case "customers-no-sources": // Customer Sources master empty: the form shows the "add in Masters" hint
      return (
        <Frame active="customers">
          <div>
            <PageHeader title="Customers" description="Customer records and KYC." />
            <CustomersView
              customers={fixtureCustomers}
              total={3}
              pageSize={25}
              filters={{ page: 1, limit: 25 }}
              sources={[]}
              canAdd
              canEdit
              basePath="/dev-preview/customers-no-sources"
            />
          </div>
        </Frame>
      );
    case "plot-detail":
      return (
        <Frame active="plots">
          <div>
            <PageHeader title="Plot A-1" description="Eco Vista" />
            <PlotDetail
              plot={fixturePlots[0]}
              project={{ id: "pr1", name: "Eco Vista", location: "Dhanbad" }}
              canEdit
            />
          </div>
        </Frame>
      );
    case "masters":
      return (
        <Frame active="masters">
          <div>
            <PageHeader title="Masters" description="Configuration lists used across the CRM." />
            <MasterTabs tabs={tabs} active="ranks" basePath="/dev-preview/masters" />
            <RanksTable ranks={ranks} />
          </div>
        </Frame>
      );
    case "masters-empty":
      return (
        <Frame active="masters">
          <div>
            <PageHeader title="Masters" description="Configuration lists used across the CRM." />
            <MasterTabs tabs={tabs} active="payment_mode" basePath="/dev-preview/masters" />
            <MasterItemsView
              type="payment_mode"
              typeLabel="Payment Modes"
              items={[]}
              canAdd
              canEdit
            />
          </div>
        </Frame>
      );
    case "masters-items":
      return (
        <Frame active="masters">
          <div>
            <PageHeader title="Masters" description="Configuration lists used across the CRM." />
            <MasterTabs tabs={tabs} active="customer_source" basePath="/dev-preview/masters" />
            <MasterItemsView
              type="customer_source"
              typeLabel="Customer Sources"
              items={sources}
              canAdd
              canEdit
            />
          </div>
        </Frame>
      );
    case "settings-gateway":
    case "settings-gateway-disabled":
    case "settings-gateway-test-missing":
    case "settings-gateway-live-enabled":
    case "settings-gateway-readonly": {
      const base: GatewaySettingsView = {
        enabled: true,
        mode: "test",
        configuration: {
          adapter: "fake",
          test: { configured: true },
          live: { configured: false },
          adapterAvailable: false,
        },
        env: [
          { name: "PAYMENT_GATEWAY_ADAPTER", set: true, secret: false, value: "fake" },
          { name: "RAZORPAY_KEY_ID", set: false, secret: true },
          { name: "RAZORPAY_KEY_SECRET", set: false, secret: true },
          { name: "RAZORPAY_WEBHOOK_SECRET", set: false, secret: true },
        ],
        testConnection: {
          available: true,
          reason: "Runs a local self-check of the configured adapter. No request is sent to Razorpay.",
        },
      };
      const view: GatewaySettingsView =
        screen === "settings-gateway-disabled"
          ? { ...base, enabled: false }
          : screen === "settings-gateway-test-missing"
            ? {
                ...base,
                configuration: {
                  adapter: "none",
                  test: { configured: false },
                  live: { configured: false },
                  adapterAvailable: false,
                },
              }
            : screen === "settings-gateway-live-enabled"
              ? { ...base, mode: "live" }
              : base;
      return (
        <Frame active="gateway">
          <div>
            <PageHeader
              title="Payment Gateway"
              description="Enable or disable online payments and choose the mode (FR-PGW-006). Credentials are never shown here."
            />
            <GatewaySettings initial={view} canEdit={screen !== "settings-gateway-readonly"} />
          </div>
        </Frame>
      );
    }
    case "security":
      return (
        <Frame active="security">
          <div>
            <PageHeader
              title="Security Settings"
              description="Configurable login and session behaviour."
            />
            <SecurityForm
              initial={{
                sessionTimeoutMinutes: 30,
                maxFailedLogins: 5,
                lockoutMinutes: 15,
                passwordMinLength: 8,
                lockoutIsPlaceholder: true,
              }}
              canEdit
            />
          </div>
        </Frame>
      );
    case "audit":
      return (
        <Frame active="audit">
          <div>
            <PageHeader title="Audit Log" description="Who did what, and when." />
            <AuditView
              rows={audit}
              total={3}
              pageSize={50}
              filters={{ page: 1 }}
              basePath="/dev-preview/audit"
            />
          </div>
        </Frame>
      );
    default:
      notFound();
  }
}

/** Payment Collect fixtures (one per status) for the dev preview. */
const collectBase = {
  customerId: "c-1",
  projectId: "p-1",
  projectName: "Eco Vista",
  paymentPlan: "emi" as const,
  penaltyTotal: 0,
  nextDueDate: "2026-12-05",
  isOverdue: false,
  overdueAmount: 0,
  customerEmail: "customer@example.com",
};
const fixtureCollectRows: CollectRow[] = [
  { ...collectBase, bookingId: "11111111-1111-4111-8111-000000000001", customerName: "Asha Verma", plotNo: "A-12", totalPrice: 1200000, totalPaid: 300000, outstanding: 900000, customerPhone: "9876543210", isOverdue: true, overdueAmount: 150000, nextDueDate: "2026-11-05" },
  { ...collectBase, bookingId: "11111111-1111-4111-8111-000000000002", customerName: "Rohit Sharma", plotNo: "B-04", totalPrice: 850000, totalPaid: 0, outstanding: 850000, customerPhone: "9123456780", paymentPlan: "full" as const },
  { ...collectBase, bookingId: "11111111-1111-4111-8111-000000000003", customerName: "Meera Pillai", plotNo: "C-21", totalPrice: 1500000, totalPaid: 600000, outstanding: 900000, customerPhone: "9988776655" },
  { ...collectBase, bookingId: "11111111-1111-4111-8111-000000000004", customerName: "Vikram Rao", plotNo: "A-03", totalPrice: 990000, totalPaid: 990000, outstanding: 0, customerPhone: null, nextDueDate: null },
  { ...collectBase, bookingId: "11111111-1111-4111-8111-000000000005", customerName: "Kavya Nair", plotNo: "D-09", totalPrice: null, totalPaid: 50000, outstanding: null, customerPhone: "9012345678", nextDueDate: null },
].map((r) => ({ ...r, status: collectStatusOf(r) }) as CollectRow);
