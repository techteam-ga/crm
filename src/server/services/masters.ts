import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "@/server/http/errors";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;

/** Display order of the master tabs (SRS Table 14, P34): Ranks & codes first, then the simple lists. */
const TYPE_ORDER = ["payment_mode", "payment_type", "customer_source", "document_type"];

export async function listMasterTypes(db: Db) {
  const [{ data: types, error }, { data: items }] = await Promise.all([
    db.from("master_types").select("key, label"),
    db.from("master_items").select("master_type, is_active"),
  ]);
  if (error) throw error;
  const counts = new Map<string, { active: number; total: number }>();
  for (const i of items ?? []) {
    const c = counts.get(i.master_type) ?? { active: 0, total: 0 };
    c.total += 1;
    if (i.is_active) c.active += 1;
    counts.set(i.master_type, c);
  }
  return (types ?? [])
    .map((t) => ({
      key: t.key,
      label: t.label,
      activeCount: counts.get(t.key)?.active ?? 0,
      totalCount: counts.get(t.key)?.total ?? 0,
    }))
    .sort((a, b) => TYPE_ORDER.indexOf(a.key) - TYPE_ORDER.indexOf(b.key));
}
export type MasterTypeRow = Awaited<ReturnType<typeof listMasterTypes>>[number];

async function requireType(db: Db, type: string) {
  const { data, error } = await db
    .from("master_types")
    .select("key, label")
    .eq("key", type)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError(404, "NOT_FOUND", "Unknown master list.");
  return data;
}

export async function listMasterItems(db: Db, type: string) {
  await requireType(db, type);
  const { data, error } = await db
    .from("master_items")
    .select("id, label, code, sort_order, is_active")
    .eq("master_type", type)
    .order("sort_order")
    .order("label");
  if (error) throw error;
  return (data ?? []).map((i) => ({
    id: i.id,
    label: i.label,
    code: i.code,
    sortOrder: i.sort_order,
    isActive: i.is_active,
  }));
}
export type MasterItemRow = Awaited<ReturnType<typeof listMasterItems>>[number];

export async function createMasterItem(
  db: Db,
  type: string,
  v: { label: string; code?: string | null; sortOrder?: number },
) {
  await requireType(db, type);
  const { data, error } = await db
    .from("master_items")
    .insert({
      master_type: type,
      label: v.label,
      code: v.code || null,
      sort_order: v.sortOrder ?? 0,
    })
    .select("id")
    .single();
  if (error) throw error;
  return { id: data.id };
}

/** Explicit allow-list mapping (no mass assignment). Deactivate instead of delete — there is no delete path. */
export async function updateMasterItem(
  db: Db,
  type: string,
  id: string,
  v: { label?: string; code?: string | null; sortOrder?: number; isActive?: boolean },
) {
  const patch: Database["public"]["Tables"]["master_items"]["Update"] = {};
  if (v.label !== undefined) patch.label = v.label;
  if (v.code !== undefined) patch.code = v.code || null;
  if (v.sortOrder !== undefined) patch.sort_order = v.sortOrder;
  if (v.isActive !== undefined) patch.is_active = v.isActive;
  const { data, error } = await db
    .from("master_items")
    .update(patch)
    .eq("id", id)
    .eq("master_type", type)
    .select("id");
  if (error) throw error;
  if (!data?.length)
    throw new AppError(404, "NOT_FOUND", "Item not found, or you cannot change it.");
  return { id };
}

/** Read-only in Week 1. Percentages / review periods stay NULL until the client resolves Open Item 5 (Week 4). */
export async function listRanks(db: Db) {
  const { data, error } = await db
    .from("ranks")
    .select("id, level, code, name, direct_pct, leadership_pct, review_period_months, is_active")
    .order("level");
  if (error) throw error;
  return (data ?? []).map((r) => ({
    id: r.id,
    level: r.level,
    code: r.code,
    name: r.name,
    isActive: r.is_active,
    directPct: r.direct_pct,
    leadershipPct: r.leadership_pct,
    reviewPeriodMonths: r.review_period_months,
  }));
}
export type RankRow = Awaited<ReturnType<typeof listRanks>>[number];
