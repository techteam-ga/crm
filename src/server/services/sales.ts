import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SalesReport, SalesRow } from "@/lib/sales-team";
import type { Database } from "@/types/database.types";
import { fetchAll } from "./fetch-all";

type Db = SupabaseClient<Database>;
type One<T> = T | T[] | null | undefined;
const one = <T>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

export type SalesFilters = {
  view: "individual" | "team" | "rank" | "project";
  from?: string;
  to?: string;
  project?: string;
  associate?: string;
  rank?: string;
};

/** One (associate, project) group of confirmed bookings, aggregated in SQL (sales_booking_groups, migration 20270530140000). */
type BookingGroup = {
  associate_id: string | null;
  project_id: string;
  project_name: string | null;
  count: number;
  value: number;
};
type AssocRow = {
  id: string;
  full_name: string;
  associate_code: string | null;
  sponsor_id: string | null;
  rank_id: string;
  rank: One<{ code: string; level: number }>;
};

/**
 * Sales Tracking (FR-SLS-001): sales = CONFIRMED bookings (status booked; cancelled / released / reservations do not count — CD-18 placeholder) grouped by
 * individual, team (own sales + everyone below), rank or project, for a date range. Everything is read through the caller's RLS client, so an Advisor sees
 * only the bookings and associates of his scope. `value` = rate − discount (units undefined, CD-2).
 */
export async function salesReport(db: Db, f: SalesFilters): Promise<SalesReport> {
  const { data: g, error } = await db.rpc("sales_booking_groups", {
    p_from: f.from ? `${f.from}T00:00:00+05:30` : undefined,
    p_to: f.to
      ? new Date(Date.parse(`${f.to}T00:00:00+05:30`) + 86_400_000).toISOString()
      : undefined,
    p_project: f.project || undefined,
  });
  if (error) throw error;
  // every approved associate the viewer can see (paged past PostgREST max_rows; the old .limit(10_000) was silently cut at 1,000)
  const a = await fetchAll((from, to) =>
    db
      .from("associates")
      .select("id, full_name, associate_code, sponsor_id, rank_id, rank:ranks(code, level)")
      .eq("approval_status", "approved")
      .order("id")
      .range(from, to),
  );
  const bookings: BookingGroup[] = (g ?? []).map((r) => ({
    associate_id: r.associate_id,
    project_id: r.project_id,
    project_name: r.project_name,
    count: Number(r.sale_count),
    value: Number(r.sale_value),
  }));
  const assocs = new Map(((a ?? []) as unknown as AssocRow[]).map((x) => [x.id, x]));
  const bookingCount = bookings.reduce((n, r) => n + r.count, 0);

  const rows = new Map<string, SalesRow>();
  const add = (key: string, label: string, sub: string | null, grp: BookingGroup) => {
    const r = rows.get(key) ?? { key, label, sub, count: 0, value: 0 };
    r.count += grp.count;
    r.value += grp.value;
    rows.set(key, r);
  };

  if (f.view === "project") {
    for (const r of bookings) {
      if (f.associate && r.associate_id !== f.associate) continue;
      if (f.rank && (!r.associate_id || assocs.get(r.associate_id)?.rank_id !== f.rank)) continue;
      add(r.project_id ?? "none", r.project_name ?? "—", null, r);
    }
  } else if (f.view === "rank") {
    for (const r of bookings) {
      const as = r.associate_id ? assocs.get(r.associate_id) : undefined;
      if (f.rank && as?.rank_id !== f.rank) continue;
      const rk = one(as?.rank);
      add(as ? as.rank_id : "company", rk ? rk.code : "Company sale", null, r);
    }
  } else if (f.view === "team") {
    // own sales + everybody below him, over the associates the viewer can see
    const children = new Map<string, string[]>();
    for (const x of assocs.values())
      if (x.sponsor_id) children.set(x.sponsor_id, [...(children.get(x.sponsor_id) ?? []), x.id]);
    const own = new Map<string, { c: number; v: number }>();
    for (const r of bookings)
      if (r.associate_id) {
        const o = own.get(r.associate_id) ?? { c: 0, v: 0 };
        o.c += r.count;
        o.v += r.value;
        own.set(r.associate_id, o);
      }
    const total = (id: string, seen = new Set<string>()): { c: number; v: number } => {
      if (seen.has(id)) return { c: 0, v: 0 };
      seen.add(id);
      const o = { ...(own.get(id) ?? { c: 0, v: 0 }) };
      for (const k of children.get(id) ?? []) {
        const t = total(k, seen);
        o.c += t.c;
        o.v += t.v;
      }
      return o;
    };
    for (const x of assocs.values()) {
      if (f.associate && x.id !== f.associate) continue;
      if (f.rank && x.rank_id !== f.rank) continue;
      if (!(children.get(x.id)?.length ?? 0)) continue; // a team has at least one junior
      const t = total(x.id);
      if (t.c === 0) continue;
      rows.set(x.id, {
        key: x.id,
        label: x.full_name,
        sub: `${one(x.rank)?.code ?? ""} · team of ${(children.get(x.id) ?? []).length} direct`,
        count: t.c,
        value: t.v,
      });
    }
  } else {
    for (const r of bookings) {
      if (f.associate && r.associate_id !== f.associate) continue;
      const as = r.associate_id ? assocs.get(r.associate_id) : undefined;
      if (f.rank && as?.rank_id !== f.rank) continue;
      add(
        as ? as.id : "company",
        as ? as.full_name : "Company sale",
        as ? `${one(as.rank)?.code ?? ""} · ${as.associate_code ?? ""}` : null,
        r,
      );
    }
  }
  const list = [...rows.values()].sort(
    (x, y) => y.count - x.count || y.value - x.value || x.label.localeCompare(y.label),
  );
  return {
    view: f.view,
    rows: list,
    totalCount:
      list.reduce((s, r) => s + (f.view === "team" ? 0 : r.count), 0) ||
      (f.view === "team" ? bookingCount : 0),
    totalValue:
      list.reduce((s, r) => s + (f.view === "team" ? 0 : r.value), 0) ||
      (f.view === "team" ? bookings.reduce((s, r) => s + r.value, 0) : 0),
  };
}

export function salesCsv(report: SalesReport): string {
  const esc = (s: string | number) => `"${String(s).replace(/"/g, '""')}"`;
  const head = ["Name", "Detail", "Sales", "Value (rate - discount)"];
  return [
    head.map(esc).join(","),
    ...report.rows.map((r) =>
      [r.label, r.sub ?? "", r.count, r.value.toFixed(2)].map(esc).join(","),
    ),
  ].join("\n");
}

export const SALES_PAGE_SIZE = 25;
/** One page of the report's rows; totals still cover every row. */
export function pageSalesReport(report: SalesReport, page: number, size = SALES_PAGE_SIZE): SalesReport {
  const start = (page - 1) * size;
  return { ...report, rows: report.rows.slice(start, start + size), total: report.rows.length, page, pageSize: size };
}
