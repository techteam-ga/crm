import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CASE_STATE_LABEL, REFUND_STATUS_LABEL, type CaseState, type RefundStatus } from "@/lib/cancellations";
import { EMI_COLOUR_LABEL, EMI_NEEDS_RULE_LABEL, type EmiColour } from "@/lib/emi";
import { LEDGER_ENTRY_LABEL } from "@/lib/payments";
import { formatInrText } from "@/lib/receipts";
import { GATEWAY_STATUS_LABEL, type GatewayStatus } from "@/lib/gateway";
import type { Database } from "@/types/database.types";
import { listCases, listRefunds } from "@/server/services/cancellations";
import { listEmi, listRedApprovals } from "@/server/services/emi";
import { listExpenses } from "@/server/services/expenses";
import { listGatewayTransactions } from "@/server/services/gateway";
import { listOutstanding, outstandingTotals } from "@/server/services/outstanding";
import { customerLedger, listPayments, paymentsFilteredTotal } from "@/server/services/payments";
import { listReceipts } from "@/server/services/receipts";
import { COLLECT_STATUS_LABEL } from "@/lib/payment-collect";
import { listCollections } from "@/server/services/payment-collect";
import { collectPages, type ExportTable } from "./table";

/**
 * Export adapters: one per list. Each runs the SAME service function as the list (so the same filters, the same RLS-scoped client and
 * the same visibility) page by page up to the cap, and describes the result as an ExportTable. No adapter reads a table directly.
 */
type Db = SupabaseClient<Database>;
const money = (n: number) => `INR ${formatInrText(n.toFixed(2))}`;
const day = (d: string | null | undefined) => (d ? d.slice(0, 10) : null);

async function projectLabel(db: Db, id?: string) {
  if (!id) return null;
  const { data } = await db.from("projects").select("name").eq("id", id).maybeSingle();
  return `Project: ${data?.name ?? "unknown"}`;
}
async function masterLabel(db: Db, id: string | undefined, noun: string) {
  if (!id) return null;
  const { data } = await db.from("master_items").select("label").eq("id", id).maybeSingle();
  return `${noun}: ${data?.label ?? "unknown"}`;
}
const range = (from?: string, to?: string, noun = "Date") =>
  from || to ? `${noun}: ${from ?? "start"} to ${to ?? "today"}` : null;
const compact = (xs: (string | null | undefined | false)[]) => xs.filter((x): x is string => !!x);

type PaymentF = Parameters<typeof listPayments>[1];
export async function paymentsTable(db: Db, f: Omit<PaymentF, "page" | "pageSize">): Promise<ExportTable> {
  const { rows, truncated } = await collectPages(async (page, pageSize) => {
    const r = await listPayments(db, { ...f, page, pageSize });
    return { rows: r.payments, total: r.total };
  });
  const total = await paymentsFilteredTotal(db, f);
  return {
    name: "payments",
    title: "Payments",
    filters: compact([
      f.q && `Customer: ${f.q}`,
      await projectLabel(db, f.project),
      await masterLabel(db, f.mode, "Mode"),
      await masterLabel(db, f.type, "Type"),
      range(f.from, f.to, "Paid"),
    ]),
    columns: [
      { header: "Date" },
      { header: "Customer", width: 1.6 },
      { header: "Project", width: 1.3 },
      { header: "Plot" },
      { header: "Type" },
      { header: "Mode" },
      { header: "Txn ref" },
      { header: "Receipt no.", width: 1.3 },
      { header: "Amount", kind: "money" },
    ],
    rows: rows.map((p) => [
      day(p.paymentDate),
      p.customerName,
      p.projectName,
      p.plotNo,
      p.paymentTypeLabel,
      p.paymentModeLabel,
      p.txnRef,
      p.receiptNo,
      p.amount,
    ]),
    summary: [
      ["Payments", String(rows.length)],
      ["Total amount", money(total.amount) + (total.capped ? " (first 5,000 rows)" : "")],
    ],
    truncated,
  };
}

type ReceiptF = Parameters<typeof listReceipts>[1];
/** BRD 10.3 linkage fields: Project, Plot, Customer, Associate, Payment Type, Amount, Mode, Txn Ref, Receipt No, Date, Collected By. */
export async function receiptsTable(db: Db, f: Omit<ReceiptF, "page" | "pageSize">): Promise<ExportTable> {
  const { rows, truncated } = await collectPages(async (page, pageSize) => {
    const r = await listReceipts(db, { ...f, page, pageSize });
    return { rows: r.receipts, total: r.total };
  });
  return {
    name: "receipts",
    title: "Receipts",
    filters: compact([
      f.q && `Search: ${f.q}`,
      await projectLabel(db, f.project),
      range(f.from, f.to, "Paid"),
    ]),
    columns: [
      { header: "Receipt no.", width: 1.3 },
      { header: "Date" },
      { header: "Project", width: 1.3 },
      { header: "Plot" },
      { header: "Customer", width: 1.5 },
      { header: "Associate" },
      { header: "Type" },
      { header: "Mode" },
      { header: "Txn ref" },
      { header: "Collected by" },
      { header: "Amount", kind: "money" },
    ],
    rows: rows.map((r) => [
      r.receiptNo,
      day(r.snapshot.payment_date),
      r.snapshot.project,
      r.snapshot.plot_no,
      r.snapshot.customer,
      r.snapshot.associate,
      r.snapshot.payment_type,
      r.snapshot.payment_mode,
      r.snapshot.txn_ref,
      r.snapshot.collected_by,
      r.amount,
    ]),
    summary: [["Receipts", String(rows.length)]],
    truncated,
  };
}

export async function ledgerTable(
  db: Db,
  customerId: string,
  f: { from?: string; to?: string },
): Promise<ExportTable> {
  let name = "";
  let totals = { entryCount: 0, totalDebit: 0, totalCredit: 0 };
  const { rows, truncated } = await collectPages(async (page, pageSize) => {
    const r = await customerLedger(db, customerId, { ...f, page, pageSize });
    name = r.customer.name;
    totals = r.totals;
    return { rows: r.entries, total: r.total };
  });
  if (!name) name = (await customerLedger(db, customerId, { pageSize: 1 })).customer.name;
  return {
    name: "customer_ledger",
    title: `Customer ledger - ${name}`,
    filters: compact([`Customer: ${name}`, range(f.from, f.to, "Posted")]),
    columns: [
      { header: "Posted" },
      { header: "Entry", width: 1.3 },
      { header: "Project", width: 1.3 },
      { header: "Plot" },
      { header: "Type" },
      { header: "Mode" },
      { header: "Txn ref" },
      { header: "Debit", kind: "money" },
      { header: "Credit", kind: "money" },
      { header: "Balance", kind: "money" },
    ],
    rows: rows.map((e) => [
      day(e.postedAt),
      LEDGER_ENTRY_LABEL[e.entryType] ?? e.entryType,
      e.projectName,
      e.plotNo,
      e.paymentTypeLabel,
      e.paymentModeLabel,
      e.txnRef,
      e.debit > 0 ? e.debit : null,
      e.credit > 0 ? e.credit : null,
      e.runningBalance ?? null,
    ]),
    summary: [
      ["Entries", String(totals.entryCount)],
      ["Total debit", money(totals.totalDebit)],
      ["Total credit", money(totals.totalCredit)],
      ["Note", "Balance = running debits minus credits; the sign convention is a PLACEHOLDER (CD-19)"],
    ],
    truncated,
  };
}

type EmiF = Parameters<typeof listEmi>[1];
export async function emiTable(db: Db, f: Omit<EmiF, "page" | "pageSize">): Promise<ExportTable> {
  const { rows, truncated } = await collectPages(async (page, pageSize) => {
    const r = await listEmi(db, { ...f, page, pageSize });
    return { rows: r.items, total: r.total };
  });
  return {
    name: "emi_tracking",
    title: "EMI tracking",
    filters: compact([
      f.colour && `Colour: ${f.colour === "review" ? EMI_NEEDS_RULE_LABEL : EMI_COLOUR_LABEL[f.colour as EmiColour]}`,
      await projectLabel(db, f.project),
      f.q && `Customer: ${f.q}`,
      range(f.dueFrom, f.dueTo, "Instalment due"),
    ]),
    columns: [
      { header: "Customer", width: 1.5 },
      { header: "Project", width: 1.3 },
      { header: "Plot" },
      { header: "Colour" },
      { header: "Instalments", kind: "int" },
      { header: "Missed", kind: "int" },
      { header: "Paid", kind: "money" },
      { header: "Unpaid", kind: "money" },
      { header: "Overdue", kind: "money" },
      { header: "Next due" },
    ],
    rows: rows.map((r) => [
      r.customerName,
      r.projectName,
      r.plotNo,
      r.colour ? EMI_COLOUR_LABEL[r.colour] : EMI_NEEDS_RULE_LABEL,
      r.instalmentCount,
      r.missedTotal,
      r.amounts?.paidAmount ?? null,
      r.amounts?.unpaidAmount ?? null,
      r.amounts?.overdueAmount ?? null,
      day(r.amounts?.nextDueDate),
    ]),
    summary: [["Bookings", String(rows.length)]],
    truncated,
  };
}

type RedF = Parameters<typeof listRedApprovals>[1];
export async function redApprovalsTable(
  db: Db,
  f: Omit<NonNullable<RedF>, "page" | "pageSize">,
): Promise<ExportTable> {
  const { rows, truncated } = await collectPages(async (page, pageSize) => {
    const r = await listRedApprovals(db, { ...f, page, pageSize });
    return { rows: r.items, total: r.total };
  });
  return {
    name: "red_approvals",
    title: "EMI Red approvals",
    filters: compact([
      f.decision && `Decision: ${f.decision}`,
      f.q && `Customer: ${f.q}`,
      await projectLabel(db, f.project),
      range(f.from, f.to, "Requested for"),
    ]),
    columns: [
      { header: "Requested for" },
      { header: "Customer", width: 1.5 },
      { header: "Project", width: 1.3 },
      { header: "Plot" },
      { header: "Decision" },
      { header: "Decided on" },
      { header: "Cancellation case" },
      { header: "Remark", width: 2 },
    ],
    rows: rows.map((r) => [
      day(r.requestedForDate),
      r.customerName,
      r.projectName,
      r.plotNo,
      r.decision,
      day(r.decidedAt),
      r.caseState ? (CASE_STATE_LABEL[r.caseState as CaseState] ?? r.caseState) : null,
      r.remark,
    ]),
    summary: [["Requests", String(rows.length)]],
    truncated,
  };
}

type GwF = Parameters<typeof listGatewayTransactions>[1];
export async function onlinePaymentsTable(db: Db, f: Omit<GwF, "page" | "pageSize">): Promise<ExportTable> {
  const { rows, truncated } = await collectPages(async (page, pageSize) => {
    const r = await listGatewayTransactions(db, { ...f, page, pageSize });
    return { rows: r.transactions, total: r.total };
  });
  return {
    name: "online_payments",
    title: "Online payments",
    filters: compact([
      f.status && `Status: ${GATEWAY_STATUS_LABEL[f.status as GatewayStatus] ?? f.status}`,
      f.q && `Customer: ${f.q}`,
      await projectLabel(db, f.project),
      range(f.from, f.to, "Created"),
    ]),
    columns: [
      { header: "Created" },
      { header: "Customer", width: 1.5 },
      { header: "Project", width: 1.3 },
      { header: "Plot" },
      { header: "Status" },
      { header: "Mode" },
      { header: "Order id", width: 1.5 },
      { header: "Receipt no.", width: 1.3 },
      { header: "Amount", kind: "money" },
    ],
    rows: rows.map((t) => [
      day(t.createdAt),
      t.customerName,
      t.projectName,
      t.plotNo,
      GATEWAY_STATUS_LABEL[t.status] ?? t.status,
      t.mode,
      t.gatewayOrderId,
      t.receiptNo,
      t.amount,
    ]),
    summary: [["Transactions", String(rows.length)]],
    truncated,
  };
}

type CaseF = Parameters<typeof listCases>[1];
export async function cancellationsTable(db: Db, f: Omit<CaseF, "page" | "pageSize">): Promise<ExportTable> {
  const { rows, truncated } = await collectPages(async (page, pageSize) => {
    const r = await listCases(db, { ...f, page, pageSize });
    return { rows: r.cases, total: r.total };
  });
  return {
    name: "cancellations",
    title: "Cancellations",
    filters: compact([
      f.state && `State: ${CASE_STATE_LABEL[f.state as CaseState] ?? f.state}`,
      f.q && `Customer: ${f.q}`,
      await projectLabel(db, f.project),
      range(f.from, f.to, "Opened"),
    ]),
    columns: [
      { header: "Opened" },
      { header: "Customer", width: 1.5 },
      { header: "Project", width: 1.3 },
      { header: "Plot" },
      { header: "State" },
      { header: "Refund status" },
      { header: "Amount paid", kind: "money" },
      { header: "Deductions", kind: "money" },
      { header: "Refund", kind: "money" },
    ],
    rows: rows.map((c) => [
      day(c.initiatedAt),
      c.customerName,
      c.projectName,
      c.plotNo,
      CASE_STATE_LABEL[c.state],
      c.refundStatus ? REFUND_STATUS_LABEL[c.refundStatus] : null,
      c.paidTotal,
      c.totalDeductions,
      c.refundAmount,
    ]),
    summary: [["Cases", String(rows.length)]],
    truncated,
  };
}

type RefundF = Parameters<typeof listRefunds>[1];
export async function refundsTable(db: Db, f: Omit<RefundF, "page" | "pageSize">): Promise<ExportTable> {
  let totals = { approved: 0, refunded: 0, remaining: 0 };
  const { rows, truncated } = await collectPages(async (page, pageSize) => {
    const r = await listRefunds(db, { ...f, page, pageSize });
    totals = r.totals;
    return { rows: r.refunds, total: r.total };
  });
  return {
    name: "refunds",
    title: "Refunds",
    filters: compact([
      f.status && `Status: ${REFUND_STATUS_LABEL[f.status as RefundStatus] ?? f.status}`,
      f.q && `Customer: ${f.q}`,
      await projectLabel(db, f.project),
      range(f.from, f.to, "Released"),
    ]),
    columns: [
      { header: "Released" },
      { header: "Customer", width: 1.5 },
      { header: "Project", width: 1.3 },
      { header: "Plot" },
      { header: "Status" },
      { header: "Approved", kind: "money" },
      { header: "Refunded", kind: "money" },
      { header: "Remaining", kind: "money" },
      { header: "Last paid on" },
    ],
    rows: rows.map((c) => [
      day(c.executedAt),
      c.customerName,
      c.projectName,
      c.plotNo,
      c.refundStatus ? REFUND_STATUS_LABEL[c.refundStatus] : null,
      c.approvedAmount,
      c.refundedAmount,
      c.remainingAmount,
      day(c.lastRefundOn),
    ]),
    summary: [
      ["Cases", String(rows.length)],
      ["Approved", money(totals.approved)],
      ["Refunded", money(totals.refunded)],
      ["Remaining", money(totals.remaining)],
    ],
    truncated,
  };
}

type ExpF = Parameters<typeof listExpenses>[1];
export async function expensesTable(db: Db, f: Omit<ExpF, "page" | "pageSize">): Promise<ExportTable> {
  const { rows, truncated } = await collectPages(async (page, pageSize) => {
    const r = await listExpenses(db, { ...f, page, pageSize });
    return { rows: r.expenses, total: r.total };
  });
  // voided expenses are listed (greyed in the app) but never counted in the total
  const paise = rows.filter((e) => e.status === "active").reduce((a, e) => a + Math.round(e.amount * 100), 0);
  return {
    name: "project_expenses",
    title: "Project expenses",
    filters: compact([
      await projectLabel(db, f.project),
      await masterLabel(db, f.head, "Head"),
      range(f.from, f.to, "Expense date"),
      f.status && `Status: ${f.status}`,
    ]),
    columns: [
      { header: "Date" },
      { header: "Project", width: 1.5 },
      { header: "Expense head", width: 1.5 },
      { header: "Description", width: 1.6 },
      { header: "Status" },
      { header: "Recorded by", width: 1.3 },
      { header: "Amount", kind: "money" },
    ],
    rows: rows.map((e) => [day(e.expenseDate), e.projectName, e.headLabel, e.description, e.status === "voided" ? "Voided" : "Active", e.createdByName, e.amount]),
    summary: [
      ["Expenses", String(rows.length)],
      ["Total (active only)", money(paise / 100)],
    ],
    truncated,
  };
}

type OutF = Parameters<typeof listOutstanding>[1];
/** Outstanding & Overdue export (FR-ACC-008): the same filters and visibility as the page. Price basis is a PLACEHOLDER (CD-2). */
export async function outstandingTable(db: Db, f: Omit<OutF, "page" | "pageSize">): Promise<ExportTable> {
  const { rows, truncated } = await collectPages(async (page, pageSize) => {
    const r = await listOutstanding(db, { ...f, page, pageSize });
    return { rows: r.items, total: r.total };
  });
  const t = await outstandingTotals(db, f);
  return {
    name: "outstanding_overdue",
    title: "Outstanding and overdue",
    filters: compact([
      await projectLabel(db, f.project),
      f.q && `Customer: ${f.q}`,
      range(f.from, f.to, "Next due"),
      f.state === "overdue" ? "Only overdue" : f.state === "all" ? "All bookings" : "Still owing",
    ]),
    columns: [
      { header: "Customer", width: 1.6 },
      { header: "Project", width: 1.3 },
      { header: "Plot" },
      { header: "Plan" },
      { header: "Next due" },
      { header: "Total price", kind: "money" },
      { header: "Paid", kind: "money" },
      { header: "Penalty", kind: "money" },
      { header: "Outstanding", kind: "money" },
      { header: "Overdue", kind: "money" },
    ],
    rows: rows.map((r) => [
      r.customerName,
      r.projectName,
      r.plotNo,
      r.paymentPlan === "emi" ? "EMI" : r.paymentPlan === "full" ? "Full" : null,
      day(r.nextDueDate),
      r.totalPrice,
      r.totalPaid,
      r.penaltyTotal,
      r.outstanding,
      r.overdueAmount,
    ]),
    summary: [
      ["Bookings", String(t.bookings)],
      ["Total outstanding", money(t.outstanding)],
      ["Overdue bookings", String(t.overdueBookings)],
      ["Overdue amount", money(t.overdueAmount)],
      ["Price not set", String(t.priceNotSet)],
    ],
    truncated,
  };
}

/** Payments › Payment Collect export: every matching booking (no paging) with the KPI summary. */
export async function paymentCollectTable(
  db: Db,
  f: Omit<Parameters<typeof listCollections>[1], "page" | "pageSize">,
): Promise<ExportTable> {
  const r = await listCollections(db, { ...f, page: 1, pageSize: 5000 });
  const s = r.summary;
  return {
    name: "payment_collect",
    title: "Payment collection",
    filters: compact([
      await projectLabel(db, f.project),
      f.q && `Search: ${f.q}`,
      f.status && `Status: ${COLLECT_STATUS_LABEL[f.status]}`,
    ]),
    columns: [
      { header: "Customer", width: 1.6 },
      { header: "Mobile" },
      { header: "Project", width: 1.3 },
      { header: "Plot" },
      { header: "Status" },
      { header: "Next due" },
      { header: "Total price", kind: "money" },
      { header: "Collected", kind: "money" },
      { header: "Remaining", kind: "money" },
      { header: "Overdue", kind: "money" },
    ],
    rows: r.items.map((x) => [
      x.customerName,
      x.customerPhone,
      x.projectName,
      x.plotNo,
      COLLECT_STATUS_LABEL[x.status],
      day(x.nextDueDate),
      x.totalPrice,
      x.totalPaid,
      x.outstanding,
      x.overdueAmount,
    ]),
    summary: [
      ["Bookings", String(s.bookings)],
      ["Billed", money(s.billed)],
      ["Collected", money(s.collected)],
      ["Remaining", money(s.remaining)],
      ["Overdue", money(s.overdue)],
      ["Collection", s.collectionPct === null ? "—" : `${s.collectionPct}%`],
    ],
    truncated: r.summary.capped,
  };
}
