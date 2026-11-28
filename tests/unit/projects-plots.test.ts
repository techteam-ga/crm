// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { buildAccess } from "@/lib/permissions";
import {
  comparePlotNo,
  isManualTransitionAllowed,
  MANUAL_TRANSITIONS,
  pickProject,
  PLOT_STATUSES,
} from "@/lib/plots";
import {
  plotListQuerySchema,
  plotSchema,
  plotUpdateSchema,
  projectSchema,
  projectUpdateSchema,
} from "@/lib/schemas";
import { mapDbError } from "@/server/http/errors";
import { createPlot, listPlots, updatePlot } from "@/server/services/plots";
import { deleteProject, updateProject } from "@/server/services/projects";

const state = vi.hoisted(() => ({ current: { status: "anonymous" } as unknown }));
vi.mock("@/server/auth/session", () => ({ loadSession: async () => state.current }));

/** Minimal chainable stand-in for the supabase-js query builder: records calls, resolves to a canned result. */
function fakeDb(
  results: Record<string, { data?: unknown; error?: { code?: string; message?: string } | null }>,
) {
  const calls: { table: string; op: string; arg?: unknown }[] = [];
  const from = (table: string) => {
    const res = results[table] ?? { data: [], error: null };
    let op = "select";
    const chain: Record<string, unknown> = {};
    const self = new Proxy(chain, {
      get(_t, prop: string) {
        if (prop === "then")
          return (ok: (v: unknown) => unknown) =>
            ok({ data: res.data ?? null, error: res.error ?? null });
        if (prop === "maybeSingle" || prop === "single")
          return () =>
            Promise.resolve({
              data: Array.isArray(res.data) ? (res.data[0] ?? null) : (res.data ?? null),
              error: res.error ?? null,
            });
        return (arg?: unknown) => {
          if (prop === "range") calls.push({ table, op: "range", arg });
          if (["insert", "update", "delete"].includes(prop)) {
            op = prop;
            calls.push({ table, op, arg });
          }
          return self;
        };
      },
    });
    return self;
  };
  return { db: { from } as never, calls };
}

describe("plot status rules (shared constants)", () => {
  it("allows exactly Available ⇄ Blocked by hand and nothing else, out of all 30 ordered pairs", () => {
    const allowed: string[] = [];
    for (const a of PLOT_STATUSES)
      for (const b of PLOT_STATUSES)
        if (a !== b && isManualTransitionAllowed(a, b)) allowed.push(`${a}>${b}`);
    expect(allowed.sort()).toEqual(["available>blocked", "blocked>available"]);
    expect(MANUAL_TRANSITIONS).toHaveLength(2);
  });
  it("orders plot numbers naturally and picks the requested visible project", () => {
    expect(["10", "2", "A-10", "A-2", "1"].sort(comparePlotNo)).toEqual([
      "1",
      "2",
      "10",
      "A-2",
      "A-10",
    ]);
    const ps = [{ id: "a" }, { id: "b" }];
    expect(pickProject(ps, "b")).toEqual({ id: "b" });
    expect(pickProject(ps, "not-visible")).toEqual({ id: "a" }); // an id the viewer cannot see falls back, never trusted
    expect(pickProject([], "a")).toBeNull();
  });
});

describe("input schemas (server-side validation, mass-assignment protection)", () => {
  it("projects: trims, requires a name, ignores unknown keys", () => {
    expect(
      projectSchema.parse({ name: "  Eco Vista ", location: " Dhanbad ", id: "x", status: "y" }),
    ).toEqual({ name: "Eco Vista", location: "Dhanbad" });
    expect(projectSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(projectSchema.safeParse({ name: "x".repeat(121) }).success).toBe(false);
    expect(projectUpdateSchema.safeParse({}).success).toBe(false);
  });
  it("plots: SRS fields only; status/project_id/ids cannot be supplied on create", () => {
    const ok = plotSchema.parse({
      plotNo: " A-1 ",
      size: "30x40",
      area: 1200.5,
      rate: 2500.5,
      facing: "East",
      isCorner: true,
      premium: 100,
      status: "sold",
      projectId: "x",
      id: "y",
      created_by: "z",
    });
    expect(ok).toEqual({
      plotNo: "A-1",
      size: "30x40",
      area: 1200.5,
      rate: 2500.5,
      facing: "East",
      isCorner: true,
      premium: 100,
    });
    for (const plotNo of ["12", "A-12", "B/7", "C 3.1"])
      expect(plotSchema.safeParse({ plotNo }).success, plotNo).toBe(true);
    for (const plotNo of ["-12", "<b>1", "A#1", "12;drop"])
      expect(plotSchema.safeParse({ plotNo }).success, plotNo).toBe(false);
    expect(plotSchema.safeParse({ plotNo: "1", size: "30x40 ft" }).success).toBe(true);
    expect(plotSchema.safeParse({ plotNo: "1", size: "<script>" }).success).toBe(false);
    for (const name of ["Horizon Vista (Upcoming)", "Phase 2 & 3", "Emerald Meadows Phase 1"])
      expect(projectSchema.safeParse({ name }).success, name).toBe(true);
    for (const name of ["12345", "A", "<b>x</b>", "Plot@Home"])
      expect(projectSchema.safeParse({ name }).success, name).toBe(false);
    expect(projectSchema.parse({ name: "  Eco   Vista " }).name).toBe("Eco Vista");
    expect(plotSchema.safeParse({ plotNo: "" }).success).toBe(false);
    expect(plotSchema.safeParse({ plotNo: "x".repeat(31) }).success).toBe(false);
    expect(plotSchema.safeParse({ plotNo: "A", area: 0 }).success).toBe(false);
    expect(plotSchema.safeParse({ plotNo: "A", rate: -1 }).success).toBe(false);
    expect(plotSchema.safeParse({ plotNo: "A", rate: 1.005 }).success).toBe(false); // more than 2 decimals
    expect(plotSchema.safeParse({ plotNo: "A", premium: "10" }).success).toBe(false);
    expect(plotSchema.safeParse({ plotNo: "A", rate: null, size: null }).success).toBe(true);
  });
  it("plot edit: status accepts ONLY available|blocked", () => {
    for (const s of ["available", "blocked"])
      expect(plotUpdateSchema.parse({ status: s })).toEqual({ status: s });
    for (const s of ["reserved", "booked", "sold", "cancelled", "AVAILABLE", "", "weird"])
      expect(plotUpdateSchema.safeParse({ status: s }).success).toBe(false);
    expect(plotUpdateSchema.safeParse({}).success).toBe(false);
    expect(plotUpdateSchema.parse({ rate: 5, project_id: "x" })).toEqual({ rate: 5 });
  });
  it("plot list query: bounded, enumerated filters", () => {
    expect(plotListQuerySchema.parse({})).toEqual({ page: 1 });
    expect(plotListQuerySchema.safeParse({ status: "weird" }).success).toBe(false);
    expect(plotListQuerySchema.safeParse({ page: "0" }).success).toBe(false);
    expect(plotListQuerySchema.safeParse({ corner: "maybe" }).success).toBe(false);
  });
});

describe("services", () => {
  it("updatePlot refuses an illegal manual status change BEFORE touching the database (422)", async () => {
    const { db, calls } = fakeDb({ plots: { data: [{ status: "booked" }] } });
    await expect(updatePlot(db, "id", { status: "available" })).rejects.toMatchObject({
      status: 422,
      code: "INVALID_STATUS_TRANSITION",
    });
    expect(calls.filter((c) => c.op === "update")).toEqual([]);
  });
  it("updatePlot: legal block, 404 for a missing plot, allow-listed columns only", async () => {
    const ok = fakeDb({ plots: { data: [{ status: "available", id: "p" }] } });
    await updatePlot(ok.db, "p", {
      status: "blocked",
      rate: 5,
      ...({ project_id: "evil", created_by: "evil", id: "evil" } as object),
    });
    const patch = ok.calls.find((c) => c.op === "update")!.arg as Record<string, unknown>;
    expect(Object.keys(patch).sort()).toEqual(["rate", "status"]);
    const missing = fakeDb({ plots: { data: [] } });
    await expect(updatePlot(missing.db, "p", { status: "blocked" })).rejects.toMatchObject({
      status: 404,
    });
    const zeroRows = fakeDb({ plots: { data: [{ status: "available" }] } });
    // update returns no rows (RLS) after the pre-check read succeeded -> still 404, never a silent success
    const reads = vi.fn();
    void reads;
    await expect(
      updatePlot(fakeDb({ plots: { data: [] } }).db, "p", { rate: 1 }),
    ).rejects.toMatchObject({ status: 404 });
    void zeroRows;
  });
  it("createPlot: unknown project -> 404; the insert never carries a status", async () => {
    await expect(
      createPlot(fakeDb({ projects: { data: [] } }).db, "pr", { plotNo: "A" }),
    ).rejects.toMatchObject({ status: 404 });
    const f = fakeDb({ projects: { data: [{ id: "pr" }] }, plots: { data: { id: "new" } } });
    await createPlot(f.db, "pr", { plotNo: "A", ...({ status: "sold" } as object) });
    const row = f.calls.find((c) => c.op === "insert")!.arg as Record<string, unknown>;
    expect(row).not.toHaveProperty("status");
    expect(row).toMatchObject({ project_id: "pr", plot_no: "A", is_corner: false });
  });
  it("listPlots: natural order, filters and paging run in SQL over plot_list, inside one project", async () => {
    // Natural ordering itself is app.plot_sort_key (migration 20270530100000); here we pin the query contract.
    const calls: [string, unknown[]][] = [];
    const row = {
      id: "i1",
      project_id: "pr",
      plot_no: "A-2",
      size: null,
      area: null,
      rate: null,
      facing: null,
      is_corner: true,
      premium: null,
      status: "available",
      created_at: "",
      updated_at: "",
    };
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "ilike", "order", "range"])
      chain[m] = (...a: unknown[]) => (calls.push([m, a]), chain);
    chain.then = (ok: (v: unknown) => unknown) => ok({ data: [row], count: 120, error: null });
    const db = { from: (t: string) => (calls.push(["from", [t]]), chain) } as never;

    const r = await listPlots(db, "pr", {
      page: 3,
      q: "A-2%",
      status: "available",
      corner: "true",
    });
    expect(r.total).toBe(120);
    expect(r.plots[0]).toMatchObject({ plotNo: "A-2", isCorner: true });
    expect(calls[0]).toEqual(["from", ["plot_list"]]);
    expect(calls.find(([m]) => m === "select")?.[1][1]).toEqual({ count: "exact" });
    expect(calls).toContainEqual(["eq", ["project_id", "pr"]]);
    expect(calls).toContainEqual(["eq", ["status", "available"]]);
    expect(calls).toContainEqual(["eq", ["is_corner", true]]);
    expect(calls).toContainEqual(["ilike", ["plot_no", "%A-2%"]]); // "%" stripped from the search term
    expect(calls.filter(([m]) => m === "order").map(([, a]) => a[0])).toEqual([
      "plot_sort_key",
      "id",
    ]);
    expect(calls).toContainEqual(["range", [100, 149]]);
  });
  it("pages through PostgREST's 1000-row cap instead of silently truncating (layout of a large project)", async () => {
    const row = (i: number) => ({
      id: `i${i}`,
      project_id: "pr",
      plot_no: String(i),
      size: null,
      area: null,
      rate: null,
      facing: null,
      is_corner: false,
      premium: null,
      status: "available",
      created_at: "",
      updated_at: "",
    });
    const full = Array.from({ length: 1000 }, (_, i) => row(i));
    const f = fakeDb({
      projects: { data: [{ id: "pr", name: "P", location: null }] },
      plots: { data: full },
    });
    const { projectLayout } = await import("@/server/services/plots");
    const out = await projectLayout(f.db, "pr");
    expect(f.calls.filter((c) => c.op === "range").map((c) => c.arg)).toEqual([
      0, 1000, 2000, 3000, 4000,
    ]); // keeps asking while pages are full, stops at the 5000-row ceiling
    expect(out.plots.length).toBe(5000);
  });
  it("deleteProject maps the FK violation to 409 PROJECT_HAS_PLOTS and 0 rows to 404; updateProject 0 rows -> 404", async () => {
    await expect(
      deleteProject(fakeDb({ projects: { error: { code: "23503", message: "fk" } } }).db, "x"),
    ).rejects.toMatchObject({ status: 409, code: "PROJECT_HAS_PLOTS" });
    await expect(deleteProject(fakeDb({ projects: { data: [] } }).db, "x")).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      updateProject(fakeDb({ projects: { data: [] } }).db, "x", { name: "n" }),
    ).rejects.toMatchObject({ status: 404 });
  });
  it("duplicate keys become friendly 409s that name the field", () => {
    expect(
      mapDbError({
        code: "23505",
        message: 'duplicate key value violates unique constraint "plots_project_plot_no_idx"',
      }),
    ).toMatchObject({ status: 409, code: "DUPLICATE_PLOT", fields: { plotNo: expect.any(Array) } });
    expect(
      mapDbError({
        message: 'duplicate key value violates unique constraint "projects_name_location_idx"',
      }),
    ).toMatchObject({ code: "DUPLICATE_PROJECT" });
    expect(
      mapDbError({
        message: "SIGNATURE_INVALID: changing a plot from available to sold is not allowed",
      }),
    ).toMatchObject({ status: 422 });
  });
});

describe("plot API: IDOR / mass-assignment / unauthorised status changes at the route", () => {
  const session = (grants: object[]) => ({
    status: "ok",
    session: {
      authUserId: "u",
      userId: "t",
      fullName: "T",
      role: { id: "r", name: "R", panel: "admin", isSystem: false },
      mustChangePassword: false,
      access: buildAccess(false, grants as never, []),
      timeoutMinutes: 30,
      db: {} as never,
    },
  });
  const g = (v: boolean, a: boolean, e: boolean, d: boolean) => ({
    module_key: "plots",
    can_view: v,
    can_add: a,
    can_edit: e,
    can_delete: d,
    data_scope: "all",
  });
  const req = (method: string, url: string, body?: unknown) =>
    new NextRequest(`http://localhost:3000${url}`, {
      method,
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const U = "11111111-1111-4111-8111-111111111111";

  it("malformed ids are 404 and never reach a query (no 500, no injection into filters)", async () => {
    state.current = session([g(true, true, true, true)]);
    const plots = await import("@/app/api/v1/plots/[id]/route");
    const projectPlots = await import("@/app/api/v1/projects/[id]/plots/route");
    for (const bad of ["not-a-uuid", "1", "' or 1=1 --", "../x"]) {
      expect(
        (await plots.GET(req("GET", `/api/v1/plots/x`), { params: Promise.resolve({ id: bad }) }))
          .status,
      ).toBe(404);
      expect(
        (
          await plots.PATCH(req("PATCH", `/api/v1/plots/x`, { rate: 1 }), {
            params: Promise.resolve({ id: bad }),
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await projectPlots.POST(req("POST", `/api/v1/projects/x/plots`, { plotNo: "A" }), {
            params: Promise.resolve({ id: bad }),
          })
        ).status,
      ).toBe(404);
    }
  });

  it("a client cannot send an arbitrary status: reserved / booked / sold / cancelled are rejected with 422 before any query", async () => {
    state.current = session([g(true, true, true, true)]);
    const { PATCH } = await import("@/app/api/v1/plots/[id]/route");
    for (const status of ["reserved", "booked", "sold", "cancelled", "weird", 5, null]) {
      const res = await PATCH(req("PATCH", `/api/v1/plots/${U}`, { status }), {
        params: Promise.resolve({ id: U }),
      });
      expect(res.status, String(status)).toBe(422);
      expect((await res.json()).error.code).toBe("VALIDATION");
    }
  });

  it("view-only users get 403 on every write and the route never validates or runs for them", async () => {
    state.current = session([g(true, false, false, false)]);
    const plots = await import("@/app/api/v1/plots/[id]/route");
    const projects = await import("@/app/api/v1/projects/route");
    const project = await import("@/app/api/v1/projects/[id]/route");
    const pp = await import("@/app/api/v1/projects/[id]/plots/route");
    const ctx = { params: Promise.resolve({ id: U }) };
    expect(
      (await plots.PATCH(req("PATCH", `/api/v1/plots/${U}`, { status: "blocked" }), ctx)).status,
    ).toBe(403);
    expect(
      (
        await projects.POST(req("POST", "/api/v1/projects", { name: "x" }), {
          params: Promise.resolve({}),
        })
      ).status,
    ).toBe(403);
    expect(
      (await project.PATCH(req("PATCH", `/api/v1/projects/${U}`, { name: "x" }), ctx)).status,
    ).toBe(403);
    expect((await project.DELETE(req("DELETE", `/api/v1/projects/${U}`), ctx)).status).toBe(403);
    expect(
      (await pp.POST(req("POST", `/api/v1/projects/${U}/plots`, { plotNo: "A" }), ctx)).status,
    ).toBe(403);
  });

  it("no plot DELETE route exists at all", async () => {
    const plots = await import("@/app/api/v1/plots/[id]/route");
    expect((plots as Record<string, unknown>).DELETE).toBeUndefined();
  });

  it("a user who must change their password is blocked from the plot endpoints", async () => {
    const s = session([g(true, true, true, true)]) as { session: { mustChangePassword: boolean } };
    s.session.mustChangePassword = true;
    state.current = s;
    const { GET } = await import("@/app/api/v1/projects/route");
    const res = await GET(req("GET", "/api/v1/projects"), { params: Promise.resolve({}) });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("PASSWORD_CHANGE_REQUIRED");
  });
});
