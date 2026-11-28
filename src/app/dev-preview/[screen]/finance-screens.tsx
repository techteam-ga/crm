import type { ReactNode } from "react";
import { RefundsView, type RefundRow } from "@/components/features/cancellations/refunds-view";
import { CancellationsView } from "@/components/features/cancellations/cancellations-view";
import { EmiTabs, EmiView } from "@/components/features/emi/emi-view";
import {
  RedApprovalsFilters,
  RedApprovalsPager,
} from "@/components/features/emi/red-approvals-filters";
import { RedApprovalsView } from "@/components/features/emi/red-approvals-view";
import { ExpensesView } from "@/components/features/expenses/expenses-view";
import { OnlinePaymentsView } from "@/components/features/gateway/online-payments-view";
import { LedgerPicker } from "@/components/features/payments/ledger-picker";
import { LedgerView } from "@/components/features/payments/ledger-view";
import { PaymentsView } from "@/components/features/payments/payments-view";
import { GenerateReceiptView } from "@/components/features/receipts/generate-receipt-view";
import { ReceiptsView } from "@/components/features/receipts/receipts-view";
import { PageHeader } from "@/components/ui";
import { financePhase2Screen } from "./finance-phase2-screens";
import type { CaseListItem, CaseState, RefundStatus } from "@/lib/cancellations";
import type { EmiListItem, RedApprovalView } from "@/lib/emi";
import type { GatewayStatus, GatewayTransactionView } from "@/lib/gateway";
import type { ExpenseView } from "@/lib/expenses";
import type { LedgerRow, PaymentView } from "@/lib/payments";
import type { ReceiptView } from "@/lib/receipts";

/**
 * Finance dev-preview screens (Phase 1: refunds, global ledger, receipts, filters, exports). FIXTURE ONLY: nothing is read from or written to a
 * database. The fixtures are filtered / paged here by the same query parameters the real pages use, so the Playwright specs can prove the
 * filter forms, pagination links, empty states and export links end to end in the browser. The SQL behaviour itself is covered by the
 * unit tests (services) and the PGlite tests (views / RLS).
 */
type Sp = Record<string, string | string[] | undefined>;
const one = (sp: Sp, k: string) => {
  const v = sp[k];
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.length ? s : undefined;
};
const page = (sp: Sp) => Math.max(1, Number(one(sp, "page") ?? 1) || 1);
const inRange = (d: string, from?: string, to?: string) =>
  (!from || d.slice(0, 10) >= from) && (!to || d.slice(0, 10) <= to);
const has = (s: string | null | undefined, q?: string) =>
  !q || (s ?? "").toLowerCase().includes(q.toLowerCase());
const paged = <T,>(rows: T[], p: number, size: number) => rows.slice((p - 1) * size, p * size);

export const PREVIEW_PROJECTS = [
  { id: "p1", name: "Eco Vista" },
  { id: "p2", name: "Green Meadows" },
];
const projName = (id?: string) => PREVIEW_PROJECTS.find((p) => p.id === id)?.name;
const CUSTOMERS = ["Asha Verma", "Meera Singh", "Ravi Kumar", "Neha Rao", "Omar Sheikh"];
const day = (i: number) => `2026-10-${String(1 + (i % 28)).padStart(2, "0")}`;

// ---- payments -------------------------------------------------------------------------------------------------------------------------
const MODES = [
  { id: "m1", label: "Cash" },
  { id: "m2", label: "UPI" },
];
const TYPES = [
  { id: "t1", label: "Booking Amount" },
  { id: "t2", label: "Instalment" },
];
const payments: (PaymentView & { modeId: string; typeId: string; projectId: string })[] =
  Array.from({ length: 30 }, (_, i) => ({
    id: `pay${i + 1}`,
    bookingId: `b${(i % 5) + 1}`,
    customerId: `c${(i % 5) + 1}`,
    customerName: CUSTOMERS[i % 5],
    projectName: PREVIEW_PROJECTS[i % 2].name,
    projectId: PREVIEW_PROJECTS[i % 2].id,
    plotNo: `A-${(i % 9) + 1}`,
    amount: 1000 * (i + 1) + 0.5,
    paymentTypeLabel: TYPES[(i >> 1) % 2].label,
    typeId: TYPES[(i >> 1) % 2].id,
    paymentModeLabel: MODES[(i + 1) % 2].label,
    modeId: MODES[(i + 1) % 2].id,
    txnRef: `TXN-${1000 + i}`,
    paymentDate: day(i),
    source: "manual",
    createdAt: `${day(i)}T09:00:00Z`,
    receiptId: `rc${i + 1}`,
    receiptNo: `DEV-RCPT-${String(i + 1).padStart(6, "0")}`,
    instalmentSeq: null,
  }));

function paymentsScreen(screen: string, sp: Sp, base: string) {
  const f = {
    q: one(sp, "q"),
    project: one(sp, "project"),
    mode: one(sp, "mode"),
    type: one(sp, "type"),
    from: one(sp, "from"),
    to: one(sp, "to"),
  };
  const all = screen === "fin-payments-empty" ? [] : payments;
  const rows = all.filter(
    (p) =>
      has(p.customerName, f.q) &&
      (!f.project || p.projectId === f.project) &&
      (!f.mode || p.modeId === f.mode) &&
      (!f.type || p.typeId === f.type) &&
      inRange(p.paymentDate, f.from, f.to),
  );
  const cents = rows.reduce((a, p) => a + Math.round(p.amount * 100), 0);
  return (
    <>
      <PageHeader title="Payments" description="Manually recorded payments (FR-ACC-007)." />
      <PaymentsView
        payments={paged(rows, page(sp), 25)}
        total={rows.length}
        pageSize={25}
        filters={{ ...f, page: page(sp) }}
        projects={PREVIEW_PROJECTS}
        modes={MODES}
        types={TYPES}
        totalAmount={cents / 100}
        canAdd={screen !== "fin-payments-readonly"}
        basePath={base}
      />
    </>
  );
}

// ---- receipts -------------------------------------------------------------------------------------------------------------------------
const receipts: ReceiptView[] = Array.from({ length: 30 }, (_, i) => ({
  id: `rc${i + 1}`,
  paymentId: `pay${i + 1}`,
  bookingId: `b${(i % 5) + 1}`,
  customerId: `c${(i % 5) + 1}`,
  amount: 1000 * (i + 1) + 0.5,
  receiptNo: `DEV-RCPT-${String(i + 1).padStart(6, "0")}`,
  numberingScheme: "dev-placeholder-v1",
  origin: "payment",
  issuedAt: `${day(i)}T09:00:00Z`,
  hasDocument: true,
  snapshot: {
    schema_version: 1,
    payment_id: `pay${i + 1}`,
    project: PREVIEW_PROJECTS[i % 2].name,
    plot_no: `A-${(i % 9) + 1}`,
    customer: CUSTOMERS[i % 5],
    associate: i % 3 === 0 ? "Asha Menon" : null,
    payment_type: TYPES[i % 2].label,
    payment_mode: MODES[(i + 1) % 2].label,
    amount: (1000 * (i + 1) + 0.5).toFixed(2),
    txn_ref: `TXN-${1000 + i}`,
    payment_date: day(i),
    collected_by: "Accounts User",
  },
}));

function receiptsScreen(screen: string, sp: Sp, base: string) {
  const f = {
    q: one(sp, "q"),
    project: one(sp, "project"),
    from: one(sp, "from"),
    to: one(sp, "to"),
  };
  const rows = (screen === "fin-receipts-empty" ? [] : receipts).filter(
    (r) =>
      (!f.q || has(r.receiptNo, f.q) || has(r.snapshot.customer, f.q)) &&
      (!f.project || r.snapshot.project === projName(f.project)) &&
      inRange(r.snapshot.payment_date, f.from, f.to),
  );
  return (
    <>
      <PageHeader title="Receipts" description="Money receipts, one per payment (FR-ACC-003)." />
      <ReceiptsView
        receipts={paged(rows, page(sp), 25)}
        total={rows.length}
        pageSize={25}
        filters={{ ...f, page: page(sp) }}
        projects={PREVIEW_PROJECTS}
        canGenerate={screen !== "fin-receipts-readonly"}
        generateHref="/dev-preview/fin-generate-receipt"
        basePath={base}
      />
    </>
  );
}

// ---- ledger ---------------------------------------------------------------------------------------------------------------------------
const ledgerCustomers = CUSTOMERS.map((name, i) => ({
  id: `c${i + 1}`,
  name,
  phone: `98000000${i}0`,
}));
const ledgerRows: LedgerRow[] = Array.from({ length: 120 }, (_, i) => ({
  id: `l${i + 1}`,
  postedAt: `2026-${i < 60 ? "09" : "10"}-${String((i % 28) + 1).padStart(2, "0")}T09:00:00Z`,
  entryType: "payment",
  debit: i % 10 === 0 ? 500 : 0,
  credit: i % 10 === 0 ? 0 : 1000,
  bookingId: "b1",
  paymentId: `pay${i + 1}`,
  paymentDate: day(i),
  paymentTypeLabel: TYPES[i % 2].label,
  paymentModeLabel: MODES[i % 2].label,
  txnRef: `TXN-${i}`,
  projectName: "Eco Vista",
  plotNo: "A-1",
}));

// G6: running balance (debit - credit, time order) + a reversal and a penalty so every entry label is visible
{
  let bal = 0;
  for (const [i, r] of ledgerRows.entries()) {
    if (i % 25 === 5) {
      r.entryType = "payment_reversal";
      r.debit = 1000;
      r.credit = 0;
    } else if (i % 25 === 11) {
      r.entryType = "penalty";
      r.debit = 250;
      r.credit = 0;
    }
    bal += r.debit - r.credit;
    r.runningBalance = bal;
  }
}

function ledgerScreen(screen: string, sp: Sp) {
  const base = `/dev-preview/${screen}`;
  const customer = one(sp, "customer");
  if (!customer) {
    const q = one(sp, "q");
    const results = q
      ? ledgerCustomers.filter((c) => has(c.name, q) || has(c.phone, q))
      : null;
    return (
      <>
        <PageHeader title="Customer ledger" description="Pick a customer to open the ledger." />
        <LedgerPicker term={q} results={results} basePath={base} />
      </>
    );
  }
  const from = one(sp, "from");
  const to = one(sp, "to");
  const pool = screen === "fin-ledger-empty" ? [] : ledgerRows;
  const rows = pool.filter((r) => inRange(r.postedAt, from, to));
  const p = page(sp);
  const cents = (k: "debit" | "credit") => rows.reduce((a, r) => a + r[k] * 100, 0) / 100;
  const name = ledgerCustomers.find((c) => c.id === customer)?.name ?? "Customer";
  return (
    <>
      <PageHeader title={`${name} · Ledger`} description="Debit / credit entries (FR-ACC-002)." />
      <LedgerView
        entries={paged(rows, p, 100)}
        totals={{ entryCount: rows.length, totalDebit: cents("debit"), totalCredit: cents("credit") }}
        customerId={customer}
        filters={{ from, to, page: p }}
        total={rows.length}
        pageSize={100}
        basePath={base}
        withCustomerParam
      />
    </>
  );
}

// ---- refunds / cancellations ---------------------------------------------------------------------------------------------------------
const STATUSES: RefundStatus[] = ["not_started", "partially_paid", "paid"];
const refundRows: RefundRow[] = Array.from({ length: 30 }, (_, i) => {
  const approved = 10000 + i * 100;
  const status = STATUSES[i % 3];
  const refunded = status === "paid" ? approved : status === "partially_paid" ? 4000 : 0;
  return {
    id: `case${i + 1}`,
    bookingId: `b${(i % 5) + 1}`,
    customerId: `c${(i % 5) + 1}`,
    customerName: CUSTOMERS[i % 5],
    projectId: PREVIEW_PROJECTS[i % 2].id,
    projectName: PREVIEW_PROJECTS[i % 2].name,
    plotNo: `A-${(i % 9) + 1}`,
    state: "completed" as CaseState,
    bookingStatusAtOpen: "booked" as const,
    origin: "manual" as const,
    paidTotal: approved + 1000,
    totalDeductions: 1000,
    refundAmount: approved,
    approvedAmount: approved,
    shortfallAmount: null,
    initiatedAt: `${day(i)}T09:00:00Z`,
    executedAt: `${day(i)}T10:00:00Z`,
    refundStatus: status,
    refundedAmount: refunded,
    remainingAmount: approved - refunded,
    lastRefundOn: refunded > 0 ? day(i) : null,
  };
});

function refundsScreen(screen: string, sp: Sp, base: string) {
  const f = {
    status: one(sp, "status"),
    project: one(sp, "project"),
    q: one(sp, "q"),
    from: one(sp, "from"),
    to: one(sp, "to"),
  };
  const pool = screen === "fin-refunds-empty" ? [] : refundRows;
  const rows = pool.filter(
    (r) =>
      (!f.status || r.refundStatus === f.status) &&
      (!f.project || r.projectId === f.project) &&
      has(r.customerName, f.q) &&
      inRange(r.executedAt ?? "", f.from, f.to),
  );
  const sum = (k: "approvedAmount" | "refundedAmount" | "remainingAmount") =>
    rows.reduce((a, r) => a + Math.round((r[k] ?? 0) * 100), 0) / 100;
  return (
    <>
      <PageHeader title="Refunds" description="Approved, refunded and remaining amounts." />
      <RefundsView
        refunds={paged(rows, page(sp), 25)}
        total={rows.length}
        pageSize={25}
        filters={{ ...f, page: page(sp) }}
        totals={{
          approved: sum("approvedAmount"),
          refunded: sum("refundedAmount"),
          remaining: sum("remainingAmount"),
        }}
        projects={PREVIEW_PROJECTS}
        canRecord={screen !== "fin-refunds-readonly"}
        basePath={base}
      />
    </>
  );
}

const STATES: CaseState[] = ["awaiting_approval", "on_hold", "approved", "completed", "withdrawn"];
const cases: CaseListItem[] = Array.from({ length: 30 }, (_, i) => {
  const state = STATES[i % 5];
  const done = state === "completed";
  return {
    id: `case${i + 1}`,
    bookingId: `b${(i % 5) + 1}`,
    customerId: `c${(i % 5) + 1}`,
    customerName: CUSTOMERS[i % 5],
    projectId: PREVIEW_PROJECTS[i % 2].id,
    projectName: PREVIEW_PROJECTS[i % 2].name,
    plotNo: `A-${(i % 9) + 1}`,
    state,
    bookingStatusAtOpen: "booked" as const,
    origin: "manual" as const,
    paidTotal: 20000,
    totalDeductions: 1000,
    refundAmount: state === "on_hold" ? null : 19000,
    shortfallAmount: null,
    initiatedAt: `${day(i)}T09:00:00Z`,
    executedAt: done ? `${day(i)}T10:00:00Z` : null,
    refundStatus: done ? STATUSES[i % 3] : null,
    refundedAmount: done ? 4000 : null,
    remainingAmount: done ? 15000 : null,
    lastRefundOn: null,
  };
});

function cancellationsScreen(screen: string, sp: Sp, base: string) {
  const f = {
    state: one(sp, "state"),
    project: one(sp, "project"),
    q: one(sp, "q"),
    from: one(sp, "from"),
    to: one(sp, "to"),
  };
  const pool = screen === "fin-cancellations-empty" ? [] : cases;
  const rows = pool.filter(
    (c) =>
      (!f.state || c.state === f.state) &&
      (!f.project || c.projectId === f.project) &&
      has(c.customerName, f.q) &&
      inRange(c.initiatedAt, f.from, f.to),
  );
  return (
    <>
      <PageHeader title="Cancellations" description="Cancellation cases." />
      <CancellationsView
        cases={paged(rows, page(sp), 25)}
        total={rows.length}
        pageSize={25}
        page={page(sp)}
        {...f}
        projects={PREVIEW_PROJECTS}
        canOpen
        basePath={base}
      />
    </>
  );
}

// ---- EMI ------------------------------------------------------------------------------------------------------------------------------
const COLOURS = ["green", "orange", "yellow", "red", null] as const;
const emi: (EmiListItem & { projectId: string })[] = Array.from({ length: 30 }, (_, i) => ({
  bookingId: `b${i + 1}`,
  customerId: `c${(i % 5) + 1}`,
  instalmentCount: 12,
  missedTotal: i % 4,
  missedRun: i % 4,
  colour: COLOURS[i % 5],
  customerName: CUSTOMERS[i % 5],
  projectName: PREVIEW_PROJECTS[i % 2].name,
  projectId: PREVIEW_PROJECTS[i % 2].id,
  plotNo: `A-${i + 1}`,
  amounts: {
    bookingId: `b${i + 1}`,
    instalmentCount: 12,
    scheduledTotal: 120000,
    paidAmount: 40000,
    unpaidAmount: 80000,
    overdueAmount: (i % 4) * 10000,
    overdueCount: i % 4,
    nextDueDate: "2026-11-10",
    isClosed: i === 2,
  },
}));

function emiScreen(screen: string, sp: Sp, base: string) {
  const f = {
    colour: one(sp, "colour"),
    project: one(sp, "project"),
    q: one(sp, "q"),
    dueFrom: one(sp, "dueFrom"),
    dueTo: one(sp, "dueTo"),
  };
  const pool = screen === "fin-emi-empty" ? [] : emi;
  const rows = pool.filter(
    (r) =>
      (!f.colour || (f.colour === "review" ? r.colour === null : r.colour === f.colour)) &&
      (!f.project || r.projectId === f.project) &&
      has(r.customerName, f.q),
  );
  return (
    <>
      <PageHeader title="EMI tracking" description="Bookings with an EMI schedule." />
      <EmiTabs active="list" />
      <EmiView
        items={paged(rows, page(sp), 25)}
        total={rows.length}
        pageSize={25}
        filters={{ ...f, page: page(sp) }}
        projects={PREVIEW_PROJECTS}
        canAdd={false}
        canRecordPayment={screen !== "fin-emi-readonly"}
        basePath={base}
      />
    </>
  );
}

const reds: (RedApprovalView & { projectId: string })[] = Array.from({ length: 30 }, (_, i) => ({
  id: `r${i + 1}`,
  bookingId: `b${i + 1}`,
  customerId: `c${(i % 5) + 1}`,
  customerName: CUSTOMERS[i % 5],
  projectName: PREVIEW_PROJECTS[i % 2].name,
  projectId: PREVIEW_PROJECTS[i % 2].id,
  plotNo: `B-${i + 1}`,
  requestedAt: `${day(i)}T19:00:00Z`,
  requestedForDate: day(i),
  decision: (["pending", "approved", "rejected"] as const)[i % 3],
  decidedAt: i % 3 === 0 ? null : `${day(i)}T20:00:00Z`,
  remark: null,
  bookingStatus: "booked",
  caseId: null,
  caseState: null,
}));

function redScreen(screen: string, sp: Sp, base: string) {
  const f = {
    decision: one(sp, "decision"),
    q: one(sp, "q"),
    project: one(sp, "project"),
    from: one(sp, "from"),
    to: one(sp, "to"),
  };
  const pool = screen === "fin-red-empty" ? [] : reds;
  const rows = pool.filter(
    (r) =>
      (!f.decision || r.decision === f.decision) &&
      (!f.project || r.projectId === f.project) &&
      has(r.customerName, f.q) &&
      inRange(r.requestedForDate, f.from, f.to),
  );
  const p = page(sp);
  return (
    <>
      <PageHeader title="Red approvals" description="Bookings with 3 consecutive missed EMIs." />
      <EmiTabs active="red" />
      <RedApprovalsFilters filters={{ ...f, page: p }} projects={PREVIEW_PROJECTS} basePath={base} />
      <RedApprovalsView items={paged(rows, p, 25)} canDecide={false} />
      <RedApprovalsPager filters={{ ...f, page: p }} total={rows.length} pageSize={25} basePath={base} />
    </>
  );
}

// ---- online payments / expenses -----------------------------------------------------------------------------------------------------
const GW: GatewayStatus[] = ["success", "pending", "failed", "needs_review", "created"];
const online: (GatewayTransactionView & { projectId: string })[] = Array.from(
  { length: 30 },
  (_, i) => ({
    id: `g${i + 1}`,
    bookingId: `b${(i % 5) + 1}`,
    customerId: `c${(i % 5) + 1}`,
    customerName: CUSTOMERS[i % 5],
    projectName: PREVIEW_PROJECTS[i % 2].name,
    projectId: PREVIEW_PROJECTS[i % 2].id,
    plotNo: `A-${(i % 9) + 1}`,
    instalmentSeq: null,
    amount: 5000 + i,
    currency: "INR",
    mode: "test",
    status: GW[i % 5],
    reviewReason: null,
    failureCode: null,
    gatewayOrderId: `order_${i + 1}`,
    gatewayPaymentId: null,
    verifiedVia: null,
    createdAt: `${day(i)}T09:30:00Z`,
    updatedAt: `${day(i)}T09:31:00Z`,
    paymentId: null,
    receiptId: null,
    receiptNo: null,
  }),
);

function onlineScreen(screen: string, sp: Sp, base: string) {
  const f = {
    status: one(sp, "status"),
    q: one(sp, "q"),
    project: one(sp, "project"),
    from: one(sp, "from"),
    to: one(sp, "to"),
  };
  const pool = screen === "fin-online-empty" ? [] : online;
  const rows = pool.filter(
    (t) =>
      (!f.status || t.status === f.status) &&
      (!f.project || t.projectId === f.project) &&
      has(t.customerName, f.q) &&
      inRange(t.createdAt, f.from, f.to),
  );
  return (
    <>
      <PageHeader title="Online Payments" description="Gateway transactions." />
      <OnlinePaymentsView
        transactions={paged(rows, page(sp), 25)}
        total={rows.length}
        pageSize={25}
        page={page(sp)}
        {...f}
        projects={PREVIEW_PROJECTS}
        config={{ enabled: true, mode: "test", configured: true, adapter: "fake" }}
        canStart={false}
        basePath={base}
      />
    </>
  );
}

const HEADS = [
  { id: "h1", label: "ZZ-TEST Head One" },
  { id: "h2", label: "ZZ-TEST Head Two" },
];
const expenses: ExpenseView[] = Array.from({ length: 30 }, (_, i) => ({
  id: `x${i + 1}`,
  projectId: PREVIEW_PROJECTS[i % 2].id,
  projectName: PREVIEW_PROJECTS[i % 2].name,
  expenseHeadId: HEADS[i % 2].id,
  headLabel: HEADS[i % 2].label,
  headActive: true,
  amount: 2500 + i,
  createdAt: `${day(i)}T09:30:00Z`,
  createdByName: "Accounts User",
  expenseDate: day(i),
  description: i % 4 === 0 ? `Site work ${i}` : null,
  status: i % 7 === 6 ? "voided" : "active",
  voidedAt: i % 7 === 6 ? `${day(i)}T12:00:00Z` : null,
  voidReason: i % 7 === 6 ? "Duplicate entry" : null,
}));

function expensesScreen(screen: string, sp: Sp, base: string) {
  const f = {
    project: one(sp, "project"),
    head: one(sp, "head"),
    from: one(sp, "from"),
    to: one(sp, "to"),
    status: one(sp, "status") as "active" | "voided" | undefined,
  };
  const pool = screen === "fin-expenses-empty" ? [] : expenses;
  const rows = pool.filter(
    (e) =>
      (!f.project || e.projectId === f.project) &&
      (!f.head || e.expenseHeadId === f.head) &&
      (!f.status || e.status === f.status) &&
      inRange(e.expenseDate, f.from, f.to),
  );
  return (
    <>
      <PageHeader title="Project Expenses" description="Expenses recorded per project." />
      <ExpensesView
        expenses={paged(rows, page(sp), 25)}
        total={rows.length}
        pageSize={25}
        filters={{ ...f, page: page(sp) }}
        projects={PREVIEW_PROJECTS.map((p) => ({ id: p.id, label: p.name }))}
        heads={HEADS}
        projectTotal={null}
        canAdd
        basePath={base}
      />
    </>
  );
}

/** Returns the fixture screen for `fin-*` names, or null when `screen` is not one of them. */
export function financeScreen(
  screen: string,
  sp: Sp,
  Frame: (p: {
    active: string;
    children: ReactNode;
    notifications?: { unread: number; href: string } | null;
  }) => ReactNode,
): ReactNode | null {
  if (!screen.startsWith("fin-")) return null;
  const p2 = financePhase2Screen(screen, sp, Frame);
  if (p2) return p2;
  const base = `/dev-preview/${screen}`;
  if (screen.startsWith("fin-payments"))
    return <Frame active="payments">{paymentsScreen(screen, sp, base)}</Frame>;
  if (screen === "fin-generate-receipt" || screen === "fin-generate-receipt-empty")
    return (
      <Frame active="receipts">
        <PageHeader title="Generate receipt" description="Payments without a receipt." />
        <GenerateReceiptView
          payments={screen === "fin-generate-receipt-empty" ? [] : payments.slice(0, 3).map((p) => ({ ...p, receiptId: null, receiptNo: null }))}
          canRecord
        />
      </Frame>
    );
  if (screen.startsWith("fin-receipts"))
    return <Frame active="receipts">{receiptsScreen(screen, sp, base)}</Frame>;
  if (screen.startsWith("fin-ledger"))
    return <Frame active="ledger">{ledgerScreen(screen, sp)}</Frame>;
  if (screen.startsWith("fin-refunds"))
    return <Frame active="refunds">{refundsScreen(screen, sp, base)}</Frame>;
  if (screen.startsWith("fin-cancellations"))
    return <Frame active="cancellations">{cancellationsScreen(screen, sp, base)}</Frame>;
  if (screen.startsWith("fin-emi"))
    return <Frame active="emi">{emiScreen(screen, sp, base)}</Frame>;
  if (screen.startsWith("fin-red"))
    return <Frame active="emi">{redScreen(screen, sp, base)}</Frame>;
  if (screen.startsWith("fin-online"))
    return <Frame active="online_payments">{onlineScreen(screen, sp, base)}</Frame>;
  if (screen.startsWith("fin-expenses"))
    return <Frame active="expenses">{expensesScreen(screen, sp, base)}</Frame>;
  return null;
}
