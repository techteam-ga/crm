import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  comparePlotNo,
  isManualTransitionAllowed,
  PLOT_STATUS_LABEL,
  type PlotStatus,
  type PlotView,
} from "@/lib/plots";
import { AppError } from "@/server/http/errors";
import { fetchAll } from "./fetch-all";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;
type PlotRow = Omit<Database["public"]["Tables"]["plots"]["Row"], "created_by" | "updated_by">;
export const PLOT_PAGE_SIZE = 50;
const COLS =
  "id, project_id, plot_no, size, area, rate, facing, is_corner, premium, status, created_at, updated_at";

export const toPlotDto = (r: PlotRow): PlotView => ({
  id: r.id,
  projectId: r.project_id,
  plotNo: r.plot_no,
  size: r.size,
  area: r.area,
  rate: r.rate,
  facing: r.facing,
  isCorner: r.is_corner,
  premium: r.premium,
  status: r.status as PlotStatus,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});
export type PlotDto = PlotView;

/** Strip characters that are special in PostgREST filters / LIKE patterns. */
const safe = (s: string) => s.replace(/[^A-Za-z0-9._ -]/g, "");

/**
 * Plot list for ONE project (P05, SRS §14 GET /projects/{id}/plots) with search + status + corner filters. Filter, natural plot-number order
 * (plot_sort_key, migration 20270530100000) and paging all run IN SQL over the security_invoker view plot_list.
 */
export async function listPlots(
  db: Db,
  projectId: string,
  f: { q?: string; status?: PlotStatus; corner?: "true" | "false"; page: number },
) {
  const start = (f.page - 1) * PLOT_PAGE_SIZE;
  let q = db.from("plot_list").select(COLS, { count: "exact" }).eq("project_id", projectId);
  if (f.q) q = q.ilike("plot_no", `%${safe(f.q)}%`);
  if (f.status) q = q.eq("status", f.status);
  if (f.corner) q = q.eq("is_corner", f.corner === "true");
  const { data, count, error } = await q
    .order("plot_sort_key")
    .order("id")
    .range(start, start + PLOT_PAGE_SIZE - 1);
  if (error) throw error;
  return {
    plots: ((data ?? []) as unknown as PlotRow[]).map(toPlotDto),
    total: count ?? 0,
    page: f.page,
    pageSize: PLOT_PAGE_SIZE,
  };
}

export async function getPlot(db: Db, id: string) {
  const { data, error } = await db.from("plots").select(COLS).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError(404, "NOT_FOUND", "Plot not found.");
  const { data: project } = await db
    .from("projects")
    .select("id, name, location")
    .eq("id", data.project_id)
    .maybeSingle();
  return {
    plot: toPlotDto(data),
    project: project ? { id: project.id, name: project.name, location: project.location } : null,
  };
}

type PlotInput = {
  plotNo: string;
  size?: string | null;
  area?: number | null;
  rate?: number | null;
  facing?: string | null;
  isCorner?: boolean;
  premium?: number | null;
};

export async function createPlot(db: Db, projectId: string, v: PlotInput) {
  const { data: project, error: pe } = await db
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .maybeSingle();
  if (pe) throw pe;
  if (!project) throw new AppError(404, "NOT_FOUND", "Project not found.");
  // status is NOT accepted from the client: new plots always start Available (also enforced by the database).
  const { data, error } = await db
    .from("plots")
    .insert({
      project_id: projectId,
      plot_no: v.plotNo,
      size: v.size ?? null,
      area: v.area ?? null,
      rate: v.rate ?? null,
      facing: v.facing ?? null,
      is_corner: v.isCorner ?? false,
      premium: v.premium ?? null,
    })
    .select("id")
    .single();
  if (error) throw error;
  return { id: data.id };
}

/**
 * Edit a plot. Allow-listed columns only (project_id is immutable; status only via the manual block/unblock rule).
 * The status rule is checked here for a friendly 422 AND again by the database trigger (the authority).
 */
export async function updatePlot(
  db: Db,
  id: string,
  v: Partial<PlotInput> & { status?: "available" | "blocked" },
) {
  if (v.status !== undefined) {
    const { data: cur, error } = await db.from("plots").select("status").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!cur) throw new AppError(404, "NOT_FOUND", "Plot not found, or you cannot change it.");
    if (cur.status !== v.status && !isManualTransitionAllowed(cur.status as PlotStatus, v.status)) {
      throw new AppError(
        422,
        "INVALID_STATUS_TRANSITION",
        `A ${PLOT_STATUS_LABEL[cur.status as PlotStatus]} plot cannot be set to ${PLOT_STATUS_LABEL[v.status]} by hand.`,
      );
    }
  }
  const patch: Database["public"]["Tables"]["plots"]["Update"] = {};
  if (v.plotNo !== undefined) patch.plot_no = v.plotNo;
  if (v.size !== undefined) patch.size = v.size;
  if (v.area !== undefined) patch.area = v.area;
  if (v.rate !== undefined) patch.rate = v.rate;
  if (v.facing !== undefined) patch.facing = v.facing;
  if (v.isCorner !== undefined) patch.is_corner = v.isCorner;
  if (v.premium !== undefined) patch.premium = v.premium;
  if (v.status !== undefined) patch.status = v.status;
  const { data, error } = await db.from("plots").update(patch).eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length)
    throw new AppError(404, "NOT_FOUND", "Plot not found, or you cannot change it.");
  return { id };
}

/** Layout data (FR-PLT-003/005, GET /projects/{id}/layout): every plot of a project, naturally ordered, with its status. */
export async function projectLayout(db: Db, projectId: string) {
  const { data: project, error: pe } = await db
    .from("projects")
    .select("id, name, location")
    .eq("id", projectId)
    .maybeSingle();
  if (pe) throw pe;
  if (!project) throw new AppError(404, "NOT_FOUND", "Project not found.");
  const data = await fetchAll((from, to) =>
    db.from("plots").select(COLS).eq("project_id", projectId).order("id").range(from, to),
  );
  const plots = data.map(toPlotDto).sort((a, b) => comparePlotNo(a.plotNo, b.plotNo));
  return { project: { id: project.id, name: project.name, location: project.location }, plots };
}
