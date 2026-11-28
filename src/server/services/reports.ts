import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatInrText } from "@/lib/receipts";
import { PLOT_STATUSES, PLOT_STATUS_LABEL } from "@/lib/plots";
import { PAYOUT_STATUS_LABEL, type PayoutStatus } from "@/lib/sales-team";
import {
  OUTSTANDING_STATUSES,
  OUTSTANDING_STATUS_LABEL,
  REPORTS,
  REPORT_PAGE_SIZE,
  type ReportCell,
  type ReportFilters,
  type ReportPage,
  type ReportType,
} from "@/lib/reports";
import type { Database } from "@/types/database.types";
import { listPayments, paymentsFilteredTotal } from "./payments";
import { listProjects } from "./projects";

/**
 * Report builders (FR-RPT-001, 002). Every report runs through the CALLER's RLS-scoped client (never the service role) over existing tables /
 * views, so the rows and totals are exactly what that viewer could already see on the underlying list. Totals are over ALL matching rows (not the
 * page), computed by SECURITY INVOKER SQL aggregates (migration 20270530130000) under the same RLS, then carried in integer paise.
 * Nothing here invents a rule: "Outstanding" is the explicit EMI schedule (booking price is client-blocked, CD-2).
 */
type Db = SupabaseClient<Database>;
const paise = (n: number | null | undefined) => Math.round(Number(n ?? 0) * 100);
const money = (p: number) => `INR ${formatInrText((p / 100).toFixed(2))}`;
const safe = (s: string) => s.replace(/[^A-Za-z0-9._ -]/g, "").trim();
const day = (d: string | null | undefined) => (d ? d.slice(0, 10) : null);
const one = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
const endOfDay = (d: string) => `${d}T23:59:59.999Z`;

export type ReportBody = Omit<ReportPage, "type" | "title" | "filters" | "page" | "pageSize">;
type Spec = {
  columns: ReportPage["columns"];
  /** page of rows + total row count */
  rows(db: Db, f: ReportFilters, page: number, size: number): Promise<{ rows: ReportCell[][]; total: number }>;
  summary(db: Db, f: ReportFilters): Promise<{ lines: [string, string][]; note?: string }>;
};

async function projectName(db: Db, id?: string) {
  if (!id) return null;
  const { data } = await db.from("projects").select("name").eq("id", id).maybeSingle();
  return data?.name ?? "unknown";
}
export async function filterLabels(db: Db, t: ReportType, f: ReportFilters): Promise<string[]> {
  const out: string[] = [];
  const pn = await projectName(db, f.project);
  if (pn) out.push(`Project: ${pn}`);
  if (f.q) out.push(t === "payout" ? `Associate: ${f.q}` : `Customer: ${f.q}`);
  if (f.status)
    out.push(
      `Status: ${
        t === "payout"
          ? (PAYOUT_STATUS_LABEL[f.status as PayoutStatus] ?? f.status)
          : (OUTSTANDING_STATUS_LABEL[f.status as keyof typeof OUTSTANDING_STATUS_LABEL] ?? f.status)
      }`,
    );
  if (f.from || f.to)
    out.push(`${t === "payout" ? "Generated" : "Date"}: ${f.from ?? "start"} to ${f.to ?? "today"}`);
  return out;
}

// ---- Collection ---------------------------------------------------------------------------------------------------------------------------
const collection: Spec = {
  columns: [
    { header: "Date" },
    { header: "Customer" },
    { header: "Project" },
    { header: "Plot" },
    { header: "Type" },
    { header: "Mode" },
    { header: "Receipt no." },
    { header: "Amount", kind: "money" },
  ],
  async rows(db, f, page, size) {
    const r = await listPayments(db, { q: f.q, project: f.project, from: f.from, to: f.to, page, pageSize: size });
    return {
      total: r.total,
      rows: r.payments.map((p) => [
        day(p.paymentDate),
        p.customerName,
        p.projectName,
        p.plotNo,
        p.paymentTypeLabel,
        p.paymentModeLabel,
        p.receiptNo,
        p.amount,
      ]),
    };
  },
  async summary(db, f) {
    const t = await paymentsFilteredTotal(db, { q: f.q, project: f.project, from: f.from, to: f.to });
    return {
      lines: [["Total collected", money(Math.round(t.amount * 100)) + (t.capped ? " (first 5,000 rows)" : "")]],
    };
  },
};

// ---- Outstanding (booking_outstanding view, Phase 2 / G6) ----------------------------------------------------------------------------------
// total_price is DERIVED by the placeholder rule finance.total_price_basis (CD-2): NULL -> "Price not set", never guessed. The view itself needs
// accounts.view and runs security_invoker, so it shows exactly the bookings and payments the viewer can see.
const OCOLS =
  "booking_id, customer_id, project_id, plot_no, payment_plan, total_price, total_paid, penalty_total, outstanding, is_overdue, overdue_amount, next_due_date";
/** Customer ids matching the name search: undefined = no search, [] = searched and nothing matched. */
async function outCustomerIds(db: Db, f: ReportFilters): Promise<string[] | undefined> {
  if (!f.q || !safe(f.q)) return undefined;
  const term = `%${safe(f.q)}%`;
  const { data, error } = await db.from("customers").select("id").ilike("name", term).limit(1000);
  if (error) throw error;
  return (data ?? []).map((c) => c.id);
}
function outstandingFilter<T>(q: T, f: ReportFilters, ids?: string[]): T {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let r: any = q;
  if (f.project) r = r.eq("project_id", f.project);
  if (ids) r = r.in("customer_id", ids);
  if (f.status === "overdue") r = r.eq("is_overdue", true);
  if (f.status === "open") r = r.gt("outstanding", 0);
  if (f.status === "closed") r = r.not("outstanding", "is", null).lte("outstanding", 0);
  if (f.status === "no_price") r = r.is("total_price", null);
  return r as T;
}
const PLAN_LABEL: Record<string, string> = { emi: "EMI", full: "Full payment" };
const outstanding: Spec = {
  columns: [
    { header: "Customer" },
    { header: "Project" },
    { header: "Plot" },
    { header: "Plan" },
    { header: "Total price", kind: "money" },
    { header: "Paid", kind: "money" },
    { header: "Penalty", kind: "money" },
    { header: "Outstanding", kind: "money" },
    { header: "Overdue", kind: "money" },
    { header: "Next due" },
  ],
  async rows(db, f, page, size) {
    const ids = await outCustomerIds(db, f);
    if (ids && ids.length === 0) return { rows: [], total: 0 };
    const start = (page - 1) * size;
    const { data, count, error } = await outstandingFilter(
      db.from("booking_outstanding").select(OCOLS, { count: "exact" }),
      f,
      ids,
    )
      .order("overdue_amount", { ascending: false })
      .order("booking_id")
      .range(start, start + size - 1);
    if (error) throw error;
    const list = data ?? [];
    const [cu, pr] = await Promise.all([
      list.length
        ? db.from("customers").select("id, name").in("id", [...new Set(list.map((r) => r.customer_id).filter((x): x is string => !!x))])
        : { data: [] as { id: string; name: string }[] },
      list.length
        ? db.from("projects").select("id, name").in("id", [...new Set(list.map((r) => r.project_id).filter((x): x is string => !!x))])
        : { data: [] as { id: string; name: string }[] },
    ]);
    const cn = new Map((cu.data ?? []).map((c) => [c.id, c.name]));
    const pn = new Map((pr.data ?? []).map((p) => [p.id, p.name]));
    return {
      total: count ?? 0,
      rows: list.map((r) => [
        cn.get(r.customer_id ?? "") ?? null,
        pn.get(r.project_id ?? "") ?? null,
        r.plot_no,
        r.payment_plan ? (PLAN_LABEL[r.payment_plan] ?? r.payment_plan) : null,
        r.total_price === null ? null : Number(r.total_price),
        Number(r.total_paid ?? 0),
        Number(r.penalty_total ?? 0),
        r.outstanding === null ? null : Number(r.outstanding),
        Number(r.overdue_amount ?? 0),
        day(r.next_due_date),
      ]),
    };
  },
  async summary(db, f) {
    const term = f.q ? safe(f.q) : "";
    const { data, error } = await db
      .rpc("report_outstanding_summary", {
        p_q: term || undefined,
        p_project: f.project || undefined,
        p_status: f.status || undefined,
      })
      .single();
    if (error) throw error;
    const s = (v: number | null | undefined) => money(paise(v));
    return {
      lines: [
        ["Bookings", String(Number(data?.bookings ?? 0))],
        ["Total price", s(data?.total_price)],
        ["Paid", s(data?.total_paid)],
        ["Outstanding", s(data?.outstanding)],
        ["Overdue", s(data?.overdue_amount)],
      ],
      note: OUTSTANDING_NOTE,
    };
  },
};
const OUTSTANDING_NOTE =
  "Total price is derived by a PLACEHOLDER rule (CD-2); a booking without a price shows Outstanding as a dash and is not summed. Paid is net of reversals; Penalty is the late penalty charged.";
// ---- Accounts: collected / refunded / expenses by project --------------------------------------------------------------------------------
type Grouped = { name: string; collected: number; refunded: number; expenses: number };
/** Collected / refunded / expenses per project: three SECURITY INVOKER SQL aggregates (same filters, same RLS as the old row pulls). */
async function accountsGroups(db: Db, f: ReportFilters): Promise<Grouped[]> {
  const g = new Map<string, Grouped>();
  const bucket = (id: string, name: string | null) => {
    let x = g.get(id);
    if (!x) g.set(id, (x = { name: name ?? "Unknown project", collected: 0, refunded: 0, expenses: 0 }));
    else if (name && x.name === "Unknown project") x.name = name;
    return x;
  };
  const args = { p_project: f.project || undefined, p_from: f.from || undefined, p_to: f.to || undefined };
  const [pays, refunds, exps] = await Promise.all([
    db.rpc("report_collected_by_project", args),
    db.rpc("report_refunded_by_project", args),
    db.rpc("report_expenses_by_project", args),
  ]);
  if (pays.error) throw pays.error;
  if (refunds.error) throw refunds.error;
  if (exps.error) throw exps.error;
  for (const p of pays.data ?? []) bucket(p.project_id, p.project_name).collected += paise(p.collected);
  for (const r of refunds.data ?? []) bucket(r.project_id, r.project_name).refunded += paise(r.refunded);
  for (const e of exps.data ?? []) bucket(e.project_id, e.project_name).expenses += paise(e.expenses);
  return [...g.values()].sort((a, b) => a.name.localeCompare(b.name));
}
const accounts: Spec = {
  columns: [
    { header: "Project" },
    { header: "Collected", kind: "money" },
    { header: "Refunds paid", kind: "money" },
    { header: "Expenses", kind: "money" },
    { header: "Net", kind: "money" },
  ],
  async rows(db, f, page, size) {
    const all = await accountsGroups(db, f);
    return {
      total: all.length,
      rows: all.slice((page - 1) * size, page * size).map((x) => [
        x.name,
        x.collected / 100,
        x.refunded / 100,
        x.expenses / 100,
        (x.collected - x.refunded - x.expenses) / 100,
      ]),
    };
  },
  async summary(db, f) {
    const all = await accountsGroups(db, f);
    const s = (k: "collected" | "refunded" | "expenses") => all.reduce((t, x) => t + x[k], 0);
    return {
      lines: [
        ["Collected", money(s("collected"))],
        ["Refunds paid", money(s("refunded"))],
        ["Expenses", money(s("expenses"))],
        ["Net (collected - refunds - expenses)", money(s("collected") - s("refunded") - s("expenses"))],
      ],
      note: "Refund figures include only what this viewer may see on cancellation cases. Net is a plain arithmetic difference, not a profit rule.",
    };
  },
};

// ---- Payout ---------------------------------------------------------------------------------------------------------------------------------
const PCOLS = "id, payout_no, status, total_amount, line_count, generated_at, paid_on, associates!inner(full_name, associate_code)";
function payoutFilter<T>(q: T, f: ReportFilters): T {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let r: any = q;
  if (f.status) r = r.eq("status", f.status);
  if (f.q && safe(f.q)) r = r.ilike("associates.full_name", `%${safe(f.q)}%`);
  if (f.from) r = r.gte("generated_at", f.from);
  if (f.to) r = r.lte("generated_at", endOfDay(f.to));
  return r as T;
}
const payout: Spec = {
  columns: [
    { header: "Payout no.", kind: "int" },
    { header: "Associate" },
    { header: "Code" },
    { header: "Status" },
    { header: "Lines", kind: "int" },
    { header: "Generated" },
    { header: "Paid on" },
    { header: "Amount", kind: "money" },
  ],
  async rows(db, f, page, size) {
    const start = (page - 1) * size;
    const { data, count, error } = await payoutFilter(db.from("payouts").select(PCOLS, { count: "exact" }), f)
      .order("generated_at", { ascending: false })
      .order("id")
      .range(start, start + size - 1);
    if (error) throw error;
    return {
      total: count ?? 0,
      rows: (data ?? []).map((r) => {
        const a = one(r.associates as never) as { full_name: string; associate_code: string | null } | null;
        return [
          r.payout_no,
          a?.full_name ?? null,
          a?.associate_code ?? null,
          PAYOUT_STATUS_LABEL[r.status as PayoutStatus] ?? r.status,
          r.line_count,
          day(r.generated_at),
          day(r.paid_on),
          Number(r.total_amount),
        ];
      }),
    };
  },
  async summary(db, f) {
    const term = f.q ? safe(f.q) : "";
    const { data, error } = await db.rpc("report_payout_summary", {
      p_q: term || undefined,
      p_status: f.status || undefined,
      p_from: f.from || undefined,
      p_to: f.to || undefined,
    });
    if (error) throw error;
    const by = (data ?? []).map((r) => ({ status: r.status, n: Number(r.payouts), v: paise(r.total) }));
    return {
      lines: [
        ["Payouts", String(by.reduce((a, r) => a + r.n, 0))],
        ["Total", money(by.reduce((a, r) => a + r.v, 0))],
        ...(by.map((r) => [PAYOUT_STATUS_LABEL[r.status as PayoutStatus] ?? r.status, money(r.v)]) as [string, string][]),
      ],
    };
  },
};

// ---- Sales & Inventory ------------------------------------------------------------------------------------------------------------------
async function salesRows(db: Db, f: ReportFilters) {
  const [projects, groups] = await Promise.all([listProjects(db), accountsGroupsCollectedOnly(db, f)]);
  return projects
    .filter((p) => !f.project || p.id === f.project)
    .map((p) => ({ p, collected: groups.get(p.id) ?? 0 }));
}
async function accountsGroupsCollectedOnly(db: Db, f: ReportFilters): Promise<Map<string, number>> {
  const { data, error } = await db.rpc("report_collected_by_project", {
    p_project: f.project || undefined,
    p_from: f.from || undefined,
    p_to: f.to || undefined,
  });
  if (error) throw error;
  return new Map((data ?? []).map((r) => [r.project_id, paise(r.collected)]));
}
const sales: Spec = {
  columns: [
    { header: "Project" },
    { header: "Total plots", kind: "int" },
    ...PLOT_STATUSES.map((s) => ({ header: PLOT_STATUS_LABEL[s], kind: "int" as const })),
    { header: "Collected", kind: "money" },
  ],
  async rows(db, f, page, size) {
    const all = await salesRows(db, f);
    return {
      total: all.length,
      rows: all.slice((page - 1) * size, page * size).map(({ p, collected }) => [
        p.name,
        PLOT_STATUSES.reduce((n, s) => n + p.counts[s], 0),
        ...PLOT_STATUSES.map((s) => p.counts[s]),
        collected / 100,
      ]),
    };
  },
  async summary(db, f) {
    const all = await salesRows(db, f);
    const tot = Object.fromEntries(PLOT_STATUSES.map((s) => [s, all.reduce((n, x) => n + x.p.counts[s], 0)])) as Record<
      (typeof PLOT_STATUSES)[number],
      number
    >;
    return {
      lines: [
        ["Plots", String(PLOT_STATUSES.reduce((n, s) => n + tot[s], 0))],
        ...PLOT_STATUSES.map((s) => [PLOT_STATUS_LABEL[s], String(tot[s])] as [string, string]),
        ["Collected", money(all.reduce((n, x) => n + x.collected, 0))],
      ],
      note: "Plot counts are the current status (not date-filtered); Collected follows the date filter.",
    };
  },
};

const SPECS: Record<ReportType, Spec> = { collection, outstanding, accounts, payout, sales };

/** One page of a report with its filters, totals and column definitions. */
export async function runReport(
  db: Db,
  type: ReportType,
  f: ReportFilters,
  page: number,
  pageSize = REPORT_PAGE_SIZE,
): Promise<ReportPage> {
  const spec = SPECS[type];
  const [r, s, labels] = await Promise.all([spec.rows(db, f, page, pageSize), spec.summary(db, f), filterLabels(db, type, f)]);
  return {
    type,
    title: `${REPORTS[type].label} report`,
    filters: labels,
    columns: spec.columns,
    rows: r.rows,
    summary: s.lines,
    total: r.total,
    page,
    pageSize,
    note: s.note,
  };
}

export const reportSpec = (t: ReportType) => SPECS[t];
export { OUTSTANDING_STATUSES };
