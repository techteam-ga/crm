import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  CommissionLine,
  CommissionStatus,
  CommissionTotals,
  CommissionType,
  PayoutDetailView,
  PayoutItem,
  PayoutStatus,
  RankRule,
  SettingItem,
} from "@/lib/sales-team";
import { cleanDescription } from "@/lib/rank-rules-form";
import { AppError } from "@/server/http/errors";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;
type One<T> = T | T[] | null | undefined;
const one = <T>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
export const COMMISSION_PAGE_SIZE = 25;

const COLS =
  "id, type, status, associate_id, source_associate_id, booking_id, pct, base, amount, review, created_at, payout_id, associate:associates!commissions_associate_id_fkey(full_name, associate_code), source:associates!commissions_source_associate_id_fkey(full_name), booking:bookings(plot:plots(plot_no, project:projects(name)))";
type Row = {
  id: string;
  type: string;
  status: string;
  associate_id: string;
  source_associate_id: string | null;
  booking_id: string | null;
  pct: number | null;
  base: number | null;
  amount: number;
  review: boolean;
  created_at: string;
  payout_id: string | null;
  associate?: One<{ full_name: string; associate_code: string | null }>;
  source?: One<{ full_name: string }>;
  booking?: One<{ plot?: One<{ plot_no: string; project?: One<{ name: string }> }> }>;
};
type Earner = { name: string; code: string | null };
type Names = Map<string, Earner>;
const toLine = (r: Row, names: Names): CommissionLine => {
  const plot = one(one(r.booking)?.plot);
  const a = one(r.associate);
  const earner = a ? { name: a.full_name, code: a.associate_code } : names.get(r.associate_id);
  const sourceName =
    one(r.source)?.full_name ?? (r.source_associate_id ? names.get(r.source_associate_id)?.name : null) ?? null;
  return {
    id: r.id,
    type: r.type as CommissionType,
    status: r.status as CommissionStatus,
    associateId: r.associate_id,
    associateName: earner?.name ?? "—",
    associateCode: earner?.code ? String(earner.code) : null,
    sourceName,
    bookingId: r.booking_id,
    plotLabel: plot
      ? `${one(plot.project)?.name ? `${one(plot.project)!.name} · ` : ""}Plot ${plot.plot_no}`
      : null,
    pct: r.pct === null ? null : Number(r.pct),
    base: r.base === null ? null : Number(r.base),
    amount: Number(r.amount),
    review: r.review,
    createdAt: r.created_at,
    payoutId: r.payout_id,
  };
};

/** The function is not on this database yet (migration 20270601100000 not pushed). */
const isMissingFn = (e: unknown) => ["PGRST202", "42883"].includes((e as { code?: string } | null)?.code ?? "");

/**
 * Names / codes of the associates on visible commission lines and payouts (`commission_earners`). Needed because a role may see the lines without
 * holding the Associates module (Accounts), in which case the `associates` embed comes back empty under RLS.
 */
async function earnerNames(db: Db, ids: (string | null | undefined)[]): Promise<Names> {
  const want = [...new Set(ids.filter((x): x is string => !!x))];
  if (want.length === 0) return new Map();
  const { data, error } = await db.rpc("commission_earners", { p_ids: want });
  if (error) {
    if (isMissingFn(error)) return new Map();
    throw error;
  }
  return new Map((data ?? []).map((e) => [e.id, { name: e.full_name, code: e.associate_code }]));
}

/** Associate ids matching the search (name or code) among the caller's visible earners; null = function absent (use the embed search). */
async function earnerIds(db: Db, term: string): Promise<string[] | null> {
  const { data, error } = await db.rpc("commission_earners", { p_q: term });
  if (error) {
    if (isMissingFn(error)) return null;
    throw error;
  }
  return (data ?? []).map((e) => e.id);
}

export type CommissionFilters = {
  /** associate name or Associate Code */
  q?: string;
  associate?: string;
  type?: CommissionType;
  status?: CommissionStatus;
  from?: string;
  to?: string;
  page: number;
};

/** Search term safe to put inside a PostgREST `or=(…ilike.*term*…)` filter. */
const safeTerm = (s?: string) => (s ?? "").replace(/[^A-Za-z0-9._@ -]/g, "").trim();
/** PostgREST answers a page past the last row with 416 / PGRST103. */
const isPastEnd = (e: unknown) => (e as { code?: string } | null)?.code === "PGRST103";
/** Row count of an already-filtered query (first row only), for the "page past the end" case. */
async function countOnly(q: PromiseLike<{ count: number | null }> & { range: (a: number, b: number) => unknown }) {
  const r = (await (q.range(0, 0) as PromiseLike<{ count: number | null }>)) ?? { count: 0 };
  return r.count ?? 0;
}
/** India-day range → created_at bounds. */
const dayStart = (d: string) => `${d}T00:00:00+05:30`;
const dayAfter = (d: string) => new Date(Date.parse(`${d}T00:00:00+05:30`) + 86_400_000).toISOString();

/** Associate ids whose name the embed could not return (caller without the Associates module). */
const missingNames = (rows: Row[]) =>
  rows.flatMap((r) => [
    one(r.associate) ? null : r.associate_id,
    r.type === "leadership" && !one(r.source) ? r.source_associate_id : null,
  ]);

/** Commission Statement (P29, FR-COM-007, FR-PAY-004): direct, leadership, incentive and sponsor lines kept separate. RLS decides whose lines are visible. */
export async function listCommissions(db: Db, f: CommissionFilters) {
  const term = safeTerm(f.q);
  const ids = term ? await earnerIds(db, term) : null;
  const empty = { lines: [] as CommissionLine[], total: 0, page: f.page, pageSize: COMMISSION_PAGE_SIZE };
  if (ids && ids.length === 0) return empty;
  // without commission_earners (not pushed yet) the search falls back to an inner embed under associates RLS
  const cols =
    term && !ids
      ? COLS.replace("associates!commissions_associate_id_fkey(", "associates!commissions_associate_id_fkey!inner(")
      : COLS;
  let q = db
    .from("commissions")
    .select(cols, { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id");
  if (ids) q = q.in("associate_id", ids);
  else if (term)
    q = q.or(`full_name.ilike.*${term}*,associate_code.ilike.*${term}*`, { referencedTable: "associate" });
  if (f.associate) q = q.eq("associate_id", f.associate);
  if (f.type) q = q.eq("type", f.type);
  if (f.status) q = q.eq("status", f.status);
  if (f.from) q = q.gte("created_at", dayStart(f.from));
  if (f.to) q = q.lt("created_at", dayAfter(f.to));
  const start = (f.page - 1) * COMMISSION_PAGE_SIZE;
  const { data, count, error } = await q.range(start, start + COMMISSION_PAGE_SIZE - 1);
  if (error) {
    // a page past the end is not an error: show the empty last page
    if (isPastEnd(error)) return { ...empty, total: await countOnly(q) };
    throw error;
  }
  const rows = (data ?? []) as unknown as Row[];
  const names = await earnerNames(db, missingNames(rows));
  return {
    lines: rows.map((r) => toLine(r, names)),
    total: count ?? 0,
    page: f.page,
    pageSize: COMMISSION_PAGE_SIZE,
  };
}

const emptyTotals = (): CommissionTotals => ({
  direct: 0,
  leadership: 0,
  incentive: 0,
  sponsor: 0,
  total: 0,
  lines: 0,
});

/** Totals by type for the same filters (all pages): one SQL aggregate under the caller's RLS (`commission_totals`). */
export async function commissionTotals(
  db: Db,
  f: Omit<CommissionFilters, "page">,
): Promise<CommissionTotals> {
  const term = safeTerm(f.q);
  const { data, error } = await db.rpc("commission_totals", {
    p_associate: f.associate || undefined,
    p_type: f.type || undefined,
    p_status: f.status || undefined,
    p_from: f.from || undefined,
    p_to: f.to || undefined,
    p_q: term || undefined,
  });
  if (error) {
    // the function is not on this database yet (migration 20270601100000 not pushed): use the old row-sum path
    if (isMissingFn(error)) return totalsByRows(db, f, term);
    throw error;
  }
  const t = emptyTotals();
  for (const r of data ?? []) {
    const amount = Number(r.amount);
    t[r.type as CommissionType] += amount;
    t.total += amount;
    t.lines += Number(r.lines);
  }
  return t;
}

/** Fallback only (see above). */
async function totalsByRows(db: Db, f: Omit<CommissionFilters, "page">, term: string) {
  let q = db
    .from("commissions")
    .select(term ? "type, amount, associate:associates!commissions_associate_id_fkey!inner(full_name)" : "type, amount")
    .limit(50_000);
  if (term)
    q = q.or(`full_name.ilike.*${term}*,associate_code.ilike.*${term}*`, { referencedTable: "associate" });
  if (f.associate) q = q.eq("associate_id", f.associate);
  if (f.type) q = q.eq("type", f.type);
  if (f.status) q = q.eq("status", f.status);
  if (f.from) q = q.gte("created_at", dayStart(f.from));
  if (f.to) q = q.lt("created_at", dayAfter(f.to));
  const { data, error } = await q;
  if (error) throw error;
  const t = emptyTotals();
  for (const r of (data ?? []) as unknown as { type: string; amount: number }[]) {
    t[r.type as CommissionType] += Number(r.amount);
    t.total += Number(r.amount);
    t.lines += 1;
  }
  return t;
}

/** The caller's own earnings total (advisor dashboard "My Earnings"). */
export async function myEarnings(db: Db, associateId: string): Promise<CommissionTotals> {
  return commissionTotals(db, { associate: associateId });
}

// ---- payouts ------------------------------------------------------------------------------------------------------------------------------------
const PCOLS =
  "id, payout_no, associate_id, status, total_amount, line_count, generated_at, paid_on, payment_reference, reject_reason, verified_by, associate:associates(full_name, associate_code)";
type PRow = {
  id: string;
  payout_no: number;
  associate_id: string;
  status: string;
  total_amount: number;
  line_count: number;
  generated_at: string;
  paid_on: string | null;
  payment_reference: string | null;
  reject_reason: string | null;
  verified_by: string | null;
  associate?: One<{ full_name: string; associate_code: string | null }>;
};
const toPayout = (r: PRow, names: Names = new Map()): PayoutItem => {
  const a = one(r.associate);
  const earner = a ? { name: a.full_name, code: a.associate_code } : names.get(r.associate_id);
  return toPayoutItem(r, earner);
};
const toPayoutItem = (r: PRow, earner: Earner | undefined): PayoutItem => ({
  id: r.id,
  payoutNo: Number(r.payout_no),
  associateId: r.associate_id,
  associateName: earner?.name ?? "—",
  associateCode: earner?.code ? String(earner.code) : null,
  status: r.status as PayoutStatus,
  totalAmount: Number(r.total_amount),
  lineCount: r.line_count,
  generatedAt: r.generated_at,
  paidOn: r.paid_on,
  paymentReference: r.payment_reference,
  rejectReason: r.reject_reason,
  verifiedBy: r.verified_by,
});

export type PayoutFilters = {
  q?: string;
  status?: PayoutStatus;
  associate?: string;
  from?: string;
  to?: string;
  page: number;
};

export async function listPayouts(db: Db, f: PayoutFilters) {
  const term = safeTerm(f.q);
  const ids = term ? await earnerIds(db, term) : null;
  const empty = { payouts: [] as PayoutItem[], total: 0, page: f.page, pageSize: COMMISSION_PAGE_SIZE };
  if (ids && ids.length === 0) return empty;
  let q = db
    .from("payouts")
    .select(term && !ids ? PCOLS.replace("associate:associates(", "associate:associates!inner(") : PCOLS, {
      count: "exact",
    })
    .order("generated_at", { ascending: false })
    .order("id");
  if (ids) q = q.in("associate_id", ids);
  else if (term)
    q = q.or(`full_name.ilike.*${term}*,associate_code.ilike.*${term}*`, { referencedTable: "associate" });
  if (f.status) q = q.eq("status", f.status);
  if (f.associate) q = q.eq("associate_id", f.associate);
  if (f.from) q = q.gte("generated_at", dayStart(f.from));
  if (f.to) q = q.lt("generated_at", dayAfter(f.to));
  const start = (f.page - 1) * COMMISSION_PAGE_SIZE;
  const { data, count, error } = await q.range(start, start + COMMISSION_PAGE_SIZE - 1);
  if (error) {
    if (isPastEnd(error)) return { ...empty, total: await countOnly(q) };
    throw error;
  }
  const rows = (data ?? []) as unknown as PRow[];
  const names = await earnerNames(db, rows.map((r) => (one(r.associate) ? null : r.associate_id)));
  return {
    payouts: rows.map((r) => toPayout(r, names)),
    total: count ?? 0,
    page: f.page,
    pageSize: COMMISSION_PAGE_SIZE,
  };
}

export async function getPayout(db: Db, id: string): Promise<PayoutDetailView> {
  const { data, error } = await db.from("payouts").select(PCOLS).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError(404, "NOT_FOUND", "Payout not found.");
  const [{ data: lines, error: lErr }, { data: hist, error: hErr }] = await Promise.all([
    db.from("commissions").select(COLS).eq("payout_id", id).order("created_at"),
    db
      .from("payout_stage_history")
      .select("seq, from_status, to_status, at, note")
      .eq("payout_id", id)
      .order("seq"),
  ]);
  if (lErr) throw lErr;
  if (hErr) throw hErr;
  const pr = data as unknown as PRow;
  const rows = (lines ?? []) as unknown as Row[];
  const names = await earnerNames(db, [one(pr.associate) ? null : pr.associate_id, ...missingNames(rows)]);
  return {
    ...toPayout(pr, names),
    lines: rows.map((r) => toLine(r, names)),
    history: (hist ?? []).map((h) => ({
      seq: h.seq,
      fromStatus: h.from_status,
      toStatus: h.to_status,
      at: h.at,
      note: h.note,
    })),
  };
}

export async function generatePayouts(db: Db, associateId?: string | null) {
  const { data, error } = await db.rpc("rpc_generate_payouts", {
    p_associate_id: (associateId ?? null) as unknown as string,
  });
  if (error) throw error;
  return data as { payoutsCreated: number };
}
export async function payoutVerify(db: Db, id: string) {
  const { data, error } = await db.rpc("rpc_payout_verify", { p_id: id });
  if (error) throw error;
  return data;
}
export async function payoutApprove(db: Db, id: string) {
  const { data, error } = await db.rpc("rpc_payout_approve", { p_id: id });
  if (error) throw error;
  return data;
}
export async function payoutPayable(db: Db, id: string) {
  const { data, error } = await db.rpc("rpc_payout_payable", { p_id: id });
  if (error) throw error;
  return data;
}
export async function payoutPaid(db: Db, id: string, v: { paidOn: string; reference: string }) {
  const { data, error } = await db.rpc("rpc_payout_paid", {
    p_id: id,
    p_paid_on: v.paidOn,
    p_reference: v.reference,
  });
  if (error) throw error;
  return data;
}
export async function payoutReject(db: Db, id: string, reason: string) {
  const { data, error } = await db.rpc("rpc_payout_reject", { p_id: id, p_reason: reason });
  if (error) throw error;
  return data;
}

// ---- rank rules / settings (P37, P38) ------------------------------------------------------------------------------------------------------------
export async function listRankRules(db: Db): Promise<RankRule[]> {
  const [{ data: ranks, error }, { data: crit, error: cErr }] = await Promise.all([
    db
      .from("ranks")
      .select("id, code, name, level, direct_pct, leadership_pct, review_period_months")
      .order("level"),
    db.from("rank_criteria").select("*"),
  ]);
  if (error) throw error;
  if (cErr) throw cErr;
  const byRank = new Map((crit ?? []).map((c) => [c.rank_id, c]));
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return (ranks ?? []).map((r) => {
    const c = byRank.get(r.id);
    return {
      rankId: r.id,
      code: String(r.code),
      name: r.name,
      level: r.level,
      directPct: n(r.direct_pct),
      leadershipPct: n(r.leadership_pct),
      reviewMonths: n(r.review_period_months),
      salesTarget: n(c?.sales_target),
      achievePercent: n(c?.achieve_percent),
      teamRequired: n(c?.team_required),
      activeRequired: n(c?.active_required),
      eligibleRequired: n(c?.eligible_required),
      approvalRequired: c?.approval_required ?? false,
    };
  });
}

export async function listCommissionSettings(db: Db): Promise<SettingItem[]> {
  const { data, error } = await db
    .from("settings")
    .select("key, value, description, is_placeholder")
    .in("key", [
      "commission.incentive_per_plot",
      "commission.incentive_achieve_percent",
      "commission.active_associate_days",
      "commission.sponsor_investor_pct",
      "associates.sponsor_code_min_rank_level",
    ])
    .order("key");
  if (error) throw error;
  return (data ?? []).map((s) => ({
    key: s.key,
    value: Number(s.value),
    description: cleanDescription(s.description),
    isPlaceholder: s.is_placeholder,
  }));
}

export async function updateRankRules(
  db: Db,
  rankId: string,
  v: {
    directPct: number | null;
    leadershipPct: number | null;
    reviewMonths: number | null;
    salesTarget: number | null;
    achievePercent: number | null;
    teamRequired: number | null;
    activeRequired: number | null;
    eligibleRequired: number | null;
  },
) {
  const nul = (x: number | null) => x as unknown as number;
  const { data, error } = await db.rpc("rpc_update_rank_rules", {
    p_rank_id: rankId,
    p_direct_pct: nul(v.directPct),
    p_leadership_pct: nul(v.leadershipPct),
    p_review_months: nul(v.reviewMonths),
    p_sales_target: nul(v.salesTarget),
    p_achieve_percent: nul(v.achievePercent),
    p_team_required: nul(v.teamRequired),
    p_active_required: nul(v.activeRequired),
    p_eligible_required: nul(v.eligibleRequired),
  });
  if (error) throw error;
  return data;
}

export async function updateCommissionSetting(db: Db, key: string, value: number) {
  const { data, error } = await db.rpc("rpc_update_commission_setting", {
    p_key: key,
    p_value: value,
  });
  if (error) throw error;
  return data;
}
