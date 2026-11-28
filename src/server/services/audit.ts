import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;
export const AUDIT_PAGE_SIZE = 50;

export type AuditFilters = {
  action?: string;
  actor?: string;
  outcome?: "success" | "failure";
  from?: string;
  to?: string;
  page: number;
};

const isoDate = (s?: string) =>
  s && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : undefined;
/** Strip characters that are special in PostgREST filters / LIKE patterns. */
const safe = (s: string) => s.replace(/[^A-Za-z0-9._@ -]/g, "");

/** Read-only (the application has no audit write/edit/delete path). RLS limits rows to settings_audit_log viewers. */
export async function listAuditLogs(db: Db, f: AuditFilters) {
  let q = db
    .from("audit_logs")
    .select(
      "id, occurred_at, actor_login, action, entity_type, entity_id, outcome, before, after, ip",
      { count: "exact" },
    )
    .order("id", { ascending: false });
  if (f.action) q = q.ilike("action", `${safe(f.action)}%`);
  if (f.actor) q = q.ilike("actor_login", `%${safe(f.actor)}%`);
  if (f.outcome) q = q.eq("outcome", f.outcome);
  const from = isoDate(f.from);
  const to = isoDate(f.to);
  if (from) q = q.gte("occurred_at", from);
  if (to) q = q.lte("occurred_at", to);
  const start = (f.page - 1) * AUDIT_PAGE_SIZE;
  const { data, count, error } = await q.range(start, start + AUDIT_PAGE_SIZE - 1);
  if (error) throw error;
  return { rows: data ?? [], total: count ?? 0, pageSize: AUDIT_PAGE_SIZE };
}
export type AuditRow = Awaited<ReturnType<typeof listAuditLogs>>["rows"][number];
