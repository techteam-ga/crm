import {
  BookText,
  CalendarCheck,
  CalendarClock,
  CreditCard,
  FileText,
  LayoutDashboard,
  Wallet,
} from "lucide-react";
import type { ReactNode } from "react";
import {
  AdvisorEmiView,
  AdvisorPaymentsView,
  CustomerDashboard,
  MyBookingsView,
  MyEmiView,
  MyReceiptsView,
} from "@/components/features/portal/portal-views";
import { PayNowForm } from "@/components/features/portal/pay-now-form";
import { AppShell } from "@/components/layout";
import { PageHeader } from "@/components/ui";
import type { EmiListItem, InstalmentView } from "@/lib/emi";
import type { PaymentView } from "@/lib/payments";
import type {
  PortalBooking,
  PortalEmiBooking,
  PortalSummary,
} from "@/lib/portal";
import type { ReceiptView } from "@/lib/receipts";

/**
 * Customer portal and Advisor own-scope dev-preview screens (Finance Phase 4, G12 + G13). FIXTURE ONLY: nothing is read from or written to a database.
 * The fixtures model ONE customer's own data (the real isolation is proven by the PGlite tests); the Playwright specs prove the browser behaviour
 * (layout at 375 / 768 / 1280, month-wise EMI colours, download and Pay Now flows with the API mocked, read-only advisor pages).
 */
type Sp = Record<string, string | string[] | undefined>;
const one = (sp: Sp, k: string) => {
  const v = sp[k];
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.length ? s : undefined;
};
const page = (sp: Sp) => Math.max(1, Number(one(sp, "page") ?? 1) || 1);
const paged = <T,>(rows: T[], p: number, size: number) => rows.slice((p - 1) * size, p * size);

const customerNav = [
  { key: "dashboard", group: "My Account", label: "Dashboard", href: "/dev-preview/my-dashboard", icon: <LayoutDashboard className="h-5 w-5" /> },
  { key: "my_bookings", group: "My Account", label: "My Bookings", href: "/dev-preview/my-bookings", icon: <CalendarCheck className="h-5 w-5" /> },
  { key: "my_emi", group: "My Account", label: "My EMI Status", href: "/dev-preview/my-emi", icon: <CalendarClock className="h-5 w-5" /> },
  { key: "my_receipts", group: "My Account", label: "My Receipts", href: "/dev-preview/my-receipts", icon: <FileText className="h-5 w-5" /> },
  { key: "my_pay", group: "My Account", label: "Pay Online", href: "/dev-preview/my-pay", icon: <CreditCard className="h-5 w-5" /> },
];
const advisorNav = [
  { key: "dashboard", group: "Overview", label: "Dashboard", href: "/dev-preview/dashboard", icon: <LayoutDashboard className="h-5 w-5" /> },
  { key: "my_payments", group: "My Account", label: "My Payments", href: "/dev-preview/advisor-payments", icon: <Wallet className="h-5 w-5" /> },
  { key: "my_receipts", group: "My Account", label: "My Receipts", href: "/dev-preview/advisor-receipts", icon: <BookText className="h-5 w-5" /> },
  { key: "my_emi", group: "My Account", label: "My EMI", href: "/dev-preview/advisor-emi", icon: <CalendarClock className="h-5 w-5" /> },
];

const shell = (kind: "customer" | "advisor", active: string, children: ReactNode) => (
  <AppShell
    navItems={kind === "customer" ? customerNav : advisorNav}
    activeKey={active}
    user={
      kind === "customer"
        ? { name: "Asha Verma", roleName: "Customer" }
        : { name: "Ravi Advisor", roleName: "Property Advisor" }
    }
  >
    {children}
  </AppShell>
);

const inst = (
  booking: string,
  seq: number,
  due: string,
  amount: number,
  paid: number,
  status: InstalmentView["status"],
): InstalmentView => ({
  id: `${booking}-i${seq}`,
  bookingId: booking,
  customerId: "c1",
  seq,
  dueDate: due,
  amount,
  paidAmount: paid,
  remainingAmount: amount - paid,
  status,
  isMissed: status === "overdue",
  paidOnTime: status === "paid" ? true : null,
  isClosed: false,
});

const emiPlans = (colour: PortalEmiBooking["colour"]): PortalEmiBooking[] => [
  {
    bookingId: "b1",
    projectName: "Eco Vista",
    plotNo: "A-12",
    colour,
    missedTotal: colour === "green" ? 0 : 1,
    amounts: {
      bookingId: "b1",
      instalmentCount: 6,
      scheduledTotal: 60000,
      paidAmount: 25000,
      unpaidAmount: 35000,
      overdueAmount: colour === "green" ? 0 : 10000,
      overdueCount: colour === "green" ? 0 : 1,
      nextDueDate: "2026-12-05",
      isClosed: false,
    },
    instalments: [
      inst("b1", 1, "2026-08-05", 10000, 10000, "paid"),
      inst("b1", 2, "2026-09-05", 10000, 10000, "paid"),
      inst("b1", 3, "2026-10-05", 10000, colour === "green" ? 5000 : 0, colour === "green" ? "partial" : "overdue"),
      inst("b1", 4, "2026-11-05", 10000, 0, "pending"),
      inst("b1", 5, "2026-12-05", 10000, 0, "pending"),
      inst("b1", 6, "2027-01-05", 10000, 0, "pending"),
    ],
  },
  {
    bookingId: "b2",
    projectName: "Green Meadows",
    plotNo: "C-3",
    colour: "green",
    missedTotal: 0,
    amounts: {
      bookingId: "b2",
      instalmentCount: 2,
      scheduledTotal: 20000,
      paidAmount: 20000,
      unpaidAmount: 0,
      overdueAmount: 0,
      overdueCount: 0,
      nextDueDate: null,
      isClosed: false,
    },
    instalments: [
      inst("b2", 1, "2026-09-10", 10000, 10000, "paid"),
      inst("b2", 2, "2026-10-10", 10000, 10000, "paid"),
    ],
  },
];

const bookings: PortalBooking[] = [
  {
    id: "b1", status: "booked", displayStatus: "booked", plotId: "pl1", plotNo: "A-12", plotStatus: "booked", projectId: "p1", projectName: "Eco Vista",
    customerId: "c1", customerName: "Asha Verma", associateId: null, associateName: null, associateCode: null, rate: 2500, discount: 0, paymentPlan: "emi",
    reservedAt: "2026-07-20T05:00:00Z", reservedUntil: "2026-07-27T05:00:00Z", bookedAt: "2026-07-25T05:00:00Z", releasedAt: null, cancelledAt: null,
    paymentCount: 3, totalPaid: 25000, emi: { colour: "orange", missedTotal: 1, nextDueDate: "2026-12-05" },
  },
  {
    id: "b2", status: "booked", displayStatus: "booked", plotId: "pl2", plotNo: "C-3", plotStatus: "booked", projectId: "p2", projectName: "Green Meadows",
    customerId: "c1", customerName: "Asha Verma", associateId: null, associateName: null, associateCode: null, rate: 2200, discount: 0, paymentPlan: "emi",
    reservedAt: "2026-08-20T05:00:00Z", reservedUntil: "2026-08-27T05:00:00Z", bookedAt: "2026-08-25T05:00:00Z", releasedAt: null, cancelledAt: null,
    paymentCount: 2, totalPaid: 20000, emi: { colour: "green", missedTotal: 0, nextDueDate: null },
  },
  {
    id: "b3", status: "booked", displayStatus: "booked", plotId: "pl3", plotNo: "D-9", plotStatus: "booked", projectId: "p1", projectName: "Eco Vista",
    customerId: "c1", customerName: "Asha Verma", associateId: null, associateName: null, associateCode: null, rate: 2400, discount: 0, paymentPlan: "full",
    reservedAt: "2026-09-01T05:00:00Z", reservedUntil: "2026-09-08T05:00:00Z", bookedAt: "2026-09-05T05:00:00Z", releasedAt: null, cancelledAt: null,
    paymentCount: 1, totalPaid: 100000, emi: null,
  },
];

const receipts: ReceiptView[] = Array.from({ length: 30 }, (_, i) => ({
  id: `rc${i + 1}`,
  paymentId: `pay${i + 1}`,
  bookingId: "b1",
  customerId: "c1",
  amount: 5000 + i * 100,
  receiptNo: `DEV-RCPT-${String(i + 1).padStart(6, "0")}`,
  numberingScheme: "dev-placeholder-v1",
  origin: "payment",
  issuedAt: `2026-10-${String(1 + (i % 28)).padStart(2, "0")}T09:00:00Z`,
  snapshot: {
    schema_version: 1, payment_id: `pay${i + 1}`, project: "Eco Vista", plot_no: "A-12", customer: "Asha Verma", associate: null,
    payment_type: "Instalment", payment_mode: "UPI", amount: String(5000 + i * 100), txn_ref: `TXN-${i}`,
    payment_date: `2026-10-${String(1 + (i % 28)).padStart(2, "0")}`, collected_by: "Accounts User",
  },
  hasDocument: true,
}));

const summary = (o: Partial<PortalSummary> = {}): PortalSummary => ({
  customerName: "Asha Verma",
  bookingCount: 3,
  plots: [
    { bookingId: "b1", projectName: "Eco Vista", plotNo: "A-12" },
    { bookingId: "b2", projectName: "Green Meadows", plotNo: "C-3" },
  ],
  nextDue: { bookingId: "b1", instalmentId: "b1-i4", seq: 4, dueDate: "2026-11-05", remainingAmount: 10000, projectName: "Eco Vista", plotNo: "A-12", overdue: false },
  colour: "orange",
  needsRule: false,
  hasEmi: true,
  lastReceipt: { id: "rc1", receiptNo: "DEV-RCPT-000001", amount: 5000, issuedAt: "2026-10-01T09:00:00Z" },
  ...o,
});

const advisorPayments: PaymentView[] = Array.from({ length: 30 }, (_, i) => ({
  id: `ap${i + 1}`,
  bookingId: "b1",
  customerId: "c1",
  customerName: i % 7 === 3 ? null : ["Asha Verma", "Meera Singh", "Ravi Kumar"][i % 3],
  projectName: "Eco Vista",
  plotNo: `A-${(i % 5) + 1}`,
  amount: 2000 + i * 50,
  paymentTypeLabel: "Instalment",
  paymentModeLabel: "UPI",
  txnRef: `TXN-${i}`,
  paymentDate: `2026-10-${String(1 + (i % 28)).padStart(2, "0")}`,
  source: "manual",
  createdAt: "2026-10-01T09:00:00Z",
  receiptId: `rc${i + 1}`,
  receiptNo: `DEV-RCPT-${String(i + 1).padStart(6, "0")}`,
  instalmentSeq: null,
}));

const advisorEmi: EmiListItem[] = (["green", "orange", "yellow", "red", null] as const).map((c, i) => ({
  bookingId: `b${i}`,
  customerId: `c${i}`,
  instalmentCount: 6,
  missedTotal: i,
  missedRun: i,
  colour: c,
  customerName: ["Asha Verma", "Meera Singh", "Ravi Kumar", "Neha Rao", "Omar Sheikh"][i],
  projectName: "Eco Vista",
  plotNo: `A-${i + 1}`,
  amounts: {
    bookingId: `b${i}`, instalmentCount: 6, scheduledTotal: 60000, paidAmount: 10000 * (5 - i), unpaidAmount: 10000 * (i + 1),
    overdueAmount: 0, overdueCount: 0, nextDueDate: "2026-12-05", isClosed: false,
  },
}));

const options = {
  bookings: [
    {
      id: "b1",
      label: "Eco Vista · Plot A-12",
      instalments: [
        { id: "b1-i3", seq: 3, dueDate: "2026-10-05", remainingAmount: 10000 },
        { id: "b1-i4", seq: 4, dueDate: "2026-11-05", remainingAmount: 10000 },
      ],
    },
    { id: "b3", label: "Eco Vista · Plot D-9", instalments: [] },
  ],
  types: [{ id: "t1", label: "Instalment" }, { id: "t2", label: "Booking Amount" }],
  modes: [{ id: "m1", label: "Online" }],
};

/** Returns the preview element for a customer / advisor screen, or null when `screen` is not one of them. */
export function customerScreen(screen: string, sp: Sp): ReactNode | null {
  switch (screen) {
    case "my-dashboard":
    case "my-dashboard-empty":
    case "my-dashboard-red":
    case "my-dashboard-noemi":
      return shell(
        "customer",
        "dashboard",
        <CustomerDashboard
          canPay
          summary={
            screen === "my-dashboard-empty"
              ? summary({ bookingCount: 0, plots: [], nextDue: null, colour: null, hasEmi: false, lastReceipt: null })
              : screen === "my-dashboard-red"
                ? summary({ colour: "red", nextDue: { ...summary().nextDue!, overdue: true } })
                : screen === "my-dashboard-noemi"
                  ? summary({ hasEmi: false, colour: null, nextDue: null })
                  : summary()
          }
        />,
      );
    case "my-bookings":
    case "my-bookings-empty":
      return shell(
        "customer",
        "my_bookings",
        <div>
          <PageHeader title="My Bookings" description="Your plots and their payment status." />
          <MyBookingsView bookings={screen === "my-bookings-empty" ? [] : bookings} />
        </div>,
      );
    case "my-emi":
    case "my-emi-red":
    case "my-emi-green":
    case "my-emi-empty":
      return shell(
        "customer",
        "my_emi",
        <div>
          <PageHeader title="My EMI Status" description="Your EMI plan month by month, with the payment status for each month." />
          <MyEmiView
            plans={
              screen === "my-emi-empty"
                ? []
                : emiPlans(screen === "my-emi-green" ? "green" : screen === "my-emi-red" ? "red" : "orange")
            }
          />
        </div>,
      );
    case "my-receipts":
    case "my-receipts-empty":
      return shell(
        "customer",
        "my_receipts",
        <div>
          <PageHeader title="My Receipts" description="Your money receipts. Download any of them as a PDF." />
          <MyReceiptsView
            receipts={screen === "my-receipts-empty" ? [] : paged(receipts, page(sp), 25)}
            total={screen === "my-receipts-empty" ? 0 : receipts.length}
            page={page(sp)}
            pageSize={25}
            basePath="/dev-preview/my-receipts"
            downloadBase="/me/receipts"
          />
        </div>,
      );
    case "my-pay":
    case "my-pay-none":
    case "my-pay-unconfigured":
      return shell(
        "customer",
        "my_pay",
        <div>
          <PageHeader title="Pay Online" description="Pay an instalment or booking amount (test mode)." />
          <PayNowForm
            bookings={screen === "my-pay-none" ? [] : options.bookings}
            types={screen === "my-pay-unconfigured" ? [] : options.types}
            modes={screen === "my-pay-unconfigured" ? [] : options.modes}
            initialBookingId={one(sp, "booking")}
            initialInstalmentId={one(sp, "instalment")}
          />
        </div>,
      );
    case "advisor-payments":
    case "advisor-payments-empty":
      return shell(
        "advisor",
        "my_payments",
        <div>
          <PageHeader title="My Payments" description="Payments recorded against the bookings you sold (read-only)." />
          <AdvisorPaymentsView
            payments={screen === "advisor-payments-empty" ? [] : paged(advisorPayments, page(sp), 25)}
            total={screen === "advisor-payments-empty" ? 0 : advisorPayments.length}
            page={page(sp)}
            pageSize={25}
          />
        </div>,
      );
    case "advisor-receipts":
      return shell(
        "advisor",
        "my_receipts",
        <div>
          <PageHeader title="My Receipts" description="Money receipts of the bookings you sold (read-only)." />
          <MyReceiptsView
            receipts={paged(receipts, page(sp), 25)}
            total={receipts.length}
            page={page(sp)}
            pageSize={25}
            basePath="/dev-preview/advisor-receipts"
            downloadBase="/receipts"
          />
        </div>,
      );
    case "advisor-emi":
    case "advisor-emi-empty":
      return shell(
        "advisor",
        "my_emi",
        <div>
          <PageHeader title="My EMI" description="EMI plans of the bookings you sold (read-only). Colours are derived from due dates and payments." />
          <AdvisorEmiView
            items={screen === "advisor-emi-empty" ? [] : advisorEmi}
            total={screen === "advisor-emi-empty" ? 0 : advisorEmi.length}
            page={1}
            pageSize={25}
          />
        </div>,
      );
    default:
      return null;
  }
}
