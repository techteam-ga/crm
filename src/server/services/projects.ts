import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PLOT_STATUSES, type PlotStatus, type ProjectView, type StatusCounts } from "@/lib/plots";
import { AppError } from "@/server/http/errors";
import { fetchAll } from "./fetch-all";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;
const emptyCounts = (): StatusCounts =>
  Object.fromEntries(PLOT_STATUSES.map((s) => [s, 0])) as StatusCounts;

async function countsByProject(db: Db): Promise<Map<string, StatusCounts>> {
  const data = await fetchAll((from, to) =>
    db
      .from("project_plot_status_counts")
      .select("project_id, status, plot_count")
      .order("project_id")
      .range(from, to),
  );
  const map = new Map<string, StatusCounts>();
  for (const r of data) {
    if (!r.project_id) continue;
    const c = map.get(r.project_id) ?? emptyCounts();
    if (r.status && (PLOT_STATUSES as readonly string[]).includes(r.status))
      c[r.status as PlotStatus] += r.plot_count ?? 0;
    map.set(r.project_id, c);
  }
  return map;
}
const total = (c: StatusCounts) => PLOT_STATUSES.reduce((n, s) => n + c[s], 0);

const toDto = (
  p: { id: string; name: string; location: string | null; created_at: string; updated_at: string },
  c: StatusCounts,
) => ({
  id: p.id,
  name: p.name,
  location: p.location,
  createdAt: p.created_at,
  updatedAt: p.updated_at,
  counts: c,
  totalPlots: total(c),
});
export type ProjectDto = ProjectView;

/** Project list with plot counts (P04). RLS decides which projects the caller can see at all. */
export async function listProjects(db: Db): Promise<ProjectDto[]> {
  const [{ data, error }, counts] = await Promise.all([
    db.from("projects").select("id, name, location, created_at, updated_at").order("name"),
    countsByProject(db),
  ]);
  if (error) throw error;
  return (data ?? []).map((p) => toDto(p, counts.get(p.id) ?? emptyCounts()));
}

export async function getProject(db: Db, id: string): Promise<ProjectDto> {
  const { data, error } = await db
    .from("projects")
    .select("id, name, location, created_at, updated_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError(404, "NOT_FOUND", "Project not found.");
  const counts = await countsByProject(db);
  return toDto(data, counts.get(id) ?? emptyCounts());
}

export async function createProject(db: Db, v: { name: string; location?: string | null }) {
  const { data, error } = await db
    .from("projects")
    .insert({ name: v.name, location: v.location ?? null })
    .select("id")
    .single();
  if (error) throw error;
  return { id: data.id };
}

/** Explicit allow-list (no mass assignment). 0 rows = not found OR not permitted (RLS) — deliberately indistinguishable. */
export async function updateProject(
  db: Db,
  id: string,
  v: { name?: string; location?: string | null },
) {
  const patch: Database["public"]["Tables"]["projects"]["Update"] = {};
  if (v.name !== undefined) patch.name = v.name;
  if (v.location !== undefined) patch.location = v.location;
  const { data, error } = await db.from("projects").update(patch).eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length)
    throw new AppError(404, "NOT_FOUND", "Project not found, or you cannot change it.");
  return { id };
}

/** Delete is allowed only while the project has no plots (FK restrict) — inventory history is never orphaned. */
export async function deleteProject(db: Db, id: string) {
  const { data, error } = await db.from("projects").delete().eq("id", id).select("id");
  if (error) {
    if (error.code === "23503")
      throw new AppError(409, "PROJECT_HAS_PLOTS", "A project that has plots cannot be deleted.");
    throw error;
  }
  if (!data?.length)
    throw new AppError(404, "NOT_FOUND", "Project not found, or you cannot delete it.");
  return { id };
}

export async function statusBoard(db: Db) {
  const projects = await listProjects(db);
  const grand = emptyCounts();
  for (const p of projects) for (const s of PLOT_STATUSES) grand[s] += p.counts[s];
  return { projects, totals: grand, totalPlots: total(grand) };
}
