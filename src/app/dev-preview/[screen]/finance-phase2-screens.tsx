import type { ReactNode } from "react";
import { BookingDetail } from "@/components/features/bookings/booking-detail";
import { ExpenseDetail } from "@/components/features/expenses/expense-detail";
import { NotificationsView } from "@/components/features/notifications/notifications-view";
import { OutstandingView } from "@/components/features/payments/outstanding-view";
import { PaymentDetail } from "@/components/features/payments/payment-detail";
import { PenaltySettings } from "@/components/features/settings/penalty-settings";
import { PageHeader } from "@/components/ui";
import type { BookingView } from "@/lib/bookings";
import type { ExpenseView } from "@/lib/expenses";
import type { NotificationView } from "@/lib/notifications";
import type { OutstandingRow } from "@/lib/outstanding";
import type { PaymentView } from "@/lib/payments";

/**
 * Finance Phase 2 / 3 dev-preview screens (G5 expense edit / void, G6 outstanding, G7 late penalty settings, G8 payment reversal, G10 completion,
 * G11 notifications). FIXTURE ONLY: nothing is read or written; the fixtures are filtered / paged by the same query parameters the real pages use so
 * the Playwright specs can prove the forms, links and buttons in the browser. SQL behaviour is proven by tests/db/finance-phase2.test.ts.
 */
type Sp = Record<string, string | string[] | undefined>;
type FrameFn = (p: {
  active: string;
  children: ReactNode;
  notifications?: { unread: number; href: string } | null;
}) => ReactNode;
const one = (sp: Sp, k: string) => {
  const v = sp[k];
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.length ? s : undefined;
};
const page = (sp: Sp) => Math.max(1, Number(one(sp, "page") ?? 1) || 1);
const paged = <T,>(rows: T[], p: number, size: number) => rows.slice((p - 1) * size, p * size);
const has = (s: string | null | undefined, q?: string) => !q || (s ?? "").toLowerCase().includes(q.toLowerCase());

const PROJECTS = [
  { id: "p1", name: "Eco Vista" },
  { id: "p2", name: "Green Meadows" },
];
const CUSTOMERS = ["Asha Verma", "Meera Singh", "Ravi Kumar", "Neha Rao", "Omar Sheikh"];
const HEADS = [
  { id: "h1", label: "ZZ-TEST Head One" },
  { id: "h2", label: "ZZ-TEST Head Two" },
];

// ---- G5 expense detail ---------------------------------------------------------------------------------------------------------------------
const expense = (o: Partial<ExpenseView> = {}): ExpenseView => ({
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
  description: "Boundary survey",
  status: "active",
  voidedAt: null,
  voidReason: null,
  ...o,
});

// ---- G8 payment detail ---------------------------------------------------------------------------------------------------------------------
const payment = (o: Partial<PaymentView> = {}): PaymentView => ({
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
  instalmentSeq: null,
  reversedAt: null,
  reversalReason: null,
  ...o,
});

// ---- G6 outstanding ------------------------------------------------------------------------------------------------------------------------
const outstanding: OutstandingRow[] = Array.from({ length: 30 }, (_, i) => {
  const total = i % 10 === 9 ? null : 1_000_000 + i * 10_000;
  const paid = total === null ? 0 : 200_000 + i * 1_000;
  const overdue = i % 3 === 0;
  return {
    bookingId: `b${i + 1}`,
    customerId: `c${(i % 5) + 1}`,
    customerName: CUSTOMERS[i % 5],
    projectId: PROJECTS[i % 2].id,
    projectName: PROJECTS[i % 2].name,
    plotNo: `A-${(i % 9) + 1}`,
    paymentPlan: i % 2 === 0 ? "emi" : "full",
    totalPrice: total,
    totalPaid: paid,
    penaltyTotal: overdue ? 500 : 0,
    outstanding: total === null ? null : total - paid + (overdue ? 500 : 0),
    nextDueDate: `2026-${overdue ? "10" : "12"}-${String((i % 27) + 1).padStart(2, "0")}`,
    isOverdue: overdue && total !== null,
    overdueAmount: overdue && total !== null ? 25_000 + i : 0,
  };
});

function outstandingScreen(screen: string, sp: Sp, base: string) {
  const f = {
    project: one(sp, "project"),
    q: one(sp, "q"),
    from: one(sp, "from"),
    to: one(sp, "to"),
    state: one(sp, "state") as "overdue" | "outstanding" | "all" | undefined,
  };
  const pool = screen === "fin-outstanding-empty" ? [] : outstanding;
  const rows = pool.filter(
    (r) =>
      (!f.project || r.projectId === f.project) &&
      has(r.customerName, f.q) &&
      (!f.from || (r.nextDueDate ?? "") >= f.from) &&
      (!f.to || (r.nextDueDate ?? "9999") <= f.to) &&
      (f.state === "overdue" ? r.isOverdue : f.state === "all" ? true : (r.outstanding ?? 0) > 0),
  );
  const paise = (n: number | null) => Math.round((n ?? 0) * 100);
  const p = page(sp);
  return (
    <>
      <PageHeader title="Outstanding & Overdue" description="What each confirmed booking still owes (FR-ACC-008)." />
      <OutstandingView
        items={paged(rows, p, 25)}
        total={rows.length}
        pageSize={25}
        filters={{ ...f, page: p }}
        totals={{
          bookings: rows.length,
          outstanding: rows.reduce((a, r) => a + paise(r.outstanding), 0) / 100,
          overdueBookings: rows.filter((r) => r.isOverdue).length,
          overdueAmount: rows.reduce((a, r) => a + paise(r.overdueAmount), 0) / 100,
          priceNotSet: rows.filter((r) => r.totalPrice === null).length,
          capped: false,
        }}
        projects={PROJECTS.map((x) => ({ id: x.id, label: x.name }))}
        basePath={base}
      />
    </>
  );
}

// ---- G10 booking completion ------------------------------------------------------------------------------------------------------------------
const booking: BookingView = {
  id: "b3",
  status: "booked",
  displayStatus: "booked",
  plotId: "pl3",
  plotNo: "A-3",
  plotStatus: "booked",
  projectId: "p1",
  projectName: "Eco Vista",
  customerId: "c1",
  customerName: "Meera Singh",
  associateId: null,
  associateName: null,
  associateCode: null,
  rate: 2500,
  discount: 100,
  paymentPlan: "full",
  reservedAt: "2026-10-01T09:00:00Z",
  reservedUntil: "2026-10-03T09:00:00Z",
  bookedAt: "2026-10-04T09:00:00Z",
  releasedAt: null,
  cancelledAt: null,
  completedAt: null,
};
const money = (o: Partial<OutstandingRow>): OutstandingRow => ({
  bookingId: "b3",
  customerId: "c1",
  customerName: "Meera Singh",
  projectId: "p1",
  projectName: "Eco Vista",
  plotNo: "A-3",
  paymentPlan: "full",
  totalPrice: 1000,
  totalPaid: 400,
  penaltyTotal: 0,
  outstanding: 600,
  nextDueDate: "2026-11-03",
  isOverdue: false,
  overdueAmount: 0,
  ...o,
});

// ---- G11 notifications -------------------------------------------------------------------------------------------------------------------------
const KINDS: [string, string, string][] = [
  ["payment_received", "Payment received", "A payment of INR 10,000.00 was recorded."],
  ["emi_missed", "EMI payment missed", "2 instalment(s) are overdue on this booking (status yellow)."],
  ["red_emi_approval", "Red EMI approval needed", "A booking reached 3 consecutive missed EMIs and needs a decision."],
  ["plot_released", "Plot released", "The booking was cancelled and its plot has been released."],
  ["online_payment_failed", "Online payment failed", "An online payment attempt did not complete. No money was recorded."],
  ["payout_status", "Payout approved", "Your payout moved from verified to approved."],
];
const notifications: NotificationView[] = Array.from({ length: 25 }, (_, i) => ({
  id: `n${i + 1}`,
  kind: KINDS[i % 6][0],
  title: KINDS[i % 6][1],
  body: KINDS[i % 6][2],
  link: i % 6 === 2 ? "/emi/red-approvals" : `/bookings/b${(i % 5) + 1}`,
  entityType: null,
  readAt: i % 3 === 0 ? "2026-10-06T09:00:00Z" : null,
  archivedAt: null,
  createdAt: `2026-10-${String(28 - (i % 27)).padStart(2, "0")}T09:00:00Z`,
}));
export const PREVIEW_UNREAD = notifications.filter((n) => n.readAt === null).length;

function notificationsScreen(screen: string, sp: Sp, base: string) {
  const unreadOnly = one(sp, "unread") === "true";
  const pool = screen === "fin-notifications-empty" ? [] : notifications;
  const rows = pool.filter((n) => !unreadOnly || n.readAt === null);
  const p = page(sp);
  return (
    <>
      <PageHeader title="Notifications" description="Events that concern you. Click one to open the related record." />
      <NotificationsView
        items={paged(rows, p, 20)}
        total={rows.length}
        pageSize={20}
        page={p}
        unreadOnly={unreadOnly}
        unreadCount={pool.filter((n) => n.readAt === null).length}
        basePath={base}
        preview
      />
    </>
  );
}

/** Returns the Phase 2 / 3 fixture screen for these names, or null. */
export function financePhase2Screen(screen: string, sp: Sp, Frame: FrameFn): ReactNode | null {
  const base = `/dev-preview/${screen}`;
  switch (screen) {
    case "fin-expense-detail":
    case "fin-expense-detail-voided":
    case "fin-expense-detail-readonly":
    case "fin-expense-detail-accounts":
      return (
        <Frame active="expenses">
          <PageHeader title="Expense" description="Recorded project expense" />
          <ExpenseDetail
            expense={
              screen === "fin-expense-detail-voided"
                ? expense({ status: "voided", voidedAt: "2026-10-06T10:00:00Z", voidReason: "Duplicate entry" })
                : expense()
            }
            heads={HEADS}
            canEdit={screen !== "fin-expense-detail-readonly"}
            canVoid={screen === "fin-expense-detail" || screen === "fin-expense-detail-voided"}
            preview
          />
        </Frame>
      );
    case "fin-payment-detail":
    case "fin-payment-detail-reversed":
    case "fin-payment-detail-noreverse":
    case "fin-payment-detail-gateway":
      return (
        <Frame active="payments">
          <PageHeader title="Payment" description="Recorded payment" />
          <PaymentDetail
            payment={
              screen === "fin-payment-detail-reversed"
                ? payment({ reversedAt: "2026-10-07T10:00:00Z", reversalReason: "Cheque bounced" })
                : screen === "fin-payment-detail-gateway"
                  ? payment({ source: "gateway" })
                  : payment()
            }
            canViewLedger
            canReverse={screen !== "fin-payment-detail-noreverse"}
            preview
          />
        </Frame>
      );
    case "fin-outstanding":
    case "fin-outstanding-empty":
      return <Frame active="outstanding">{outstandingScreen(screen, sp, base)}</Frame>;
    case "fin-booking-money":
    case "fin-booking-money-zero":
    case "fin-booking-money-noprice":
    case "fin-booking-money-readonly":
      return (
        <Frame active="bookings">
          <PageHeader title="Eco Vista · Plot A-3" description="Booking details" />
          <BookingDetail
            booking={booking}
            canAdd
            canEdit
            canViewCustomer
            canComplete={screen !== "fin-booking-money-readonly"}
            outstanding={
              screen === "fin-booking-money-zero"
                ? money({ totalPaid: 1000, outstanding: 0 })
                : screen === "fin-booking-money-noprice"
                  ? money({ totalPrice: null, outstanding: null, totalPaid: 0 })
                  : money({})
            }
            preview
          />
        </Frame>
      );
    case "fin-penalty":
    case "fin-penalty-on":
    case "fin-penalty-readonly":
      return (
        <Frame active="penalty">
          <PageHeader title="Late Penalty" description="Enable or disable the late-payment penalty and choose its rule." />
          <PenaltySettings
            initial={
              screen === "fin-penalty-on"
                ? { enabled: true, ruleType: "percent_of_instalment", value: 2.5, graceDays: 5, isPlaceholder: true }
                : { enabled: false, ruleType: "flat", value: 0, graceDays: 0, isPlaceholder: true }
            }
            canEdit={screen !== "fin-penalty-readonly"}
            preview
          />
        </Frame>
      );
    case "fin-notifications":
    case "fin-notifications-empty":
      return (
        <Frame
          active="notifications"
          notifications={{
            unread: screen === "fin-notifications-empty" ? 0 : PREVIEW_UNREAD,
            href: "/dev-preview/fin-notifications",
          }}
        >
          {notificationsScreen(screen, sp, base)}
        </Frame>
      );
    default:
      return null;
  }
}
