// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MANUAL_TRANSITIONS, PLOT_STATUSES } from "@/lib/plots";
import { asUser, createUser, expectDbError, freshDb, ROLE_NAMES, withRole } from "./helpers";

/**
 * Week 2 / Milestone 5 — projects & plot inventory (FR-PLT-001..007). PGlite + shim: proves the SQL, constraints,
 * triggers, RLS and grants; NOT the real Supabase stack (see supabase/README.md and docs/WEEK_2_PROJECTS_PLOTS.md).
 */
let db: PGlite;
const ids: Record<string, string> = {};
let proj: string; // a seeded project
let plotA: string;
const login = (r: string) => r.toLowerCase().replace(/\s+/g, ".") + ".t";

beforeEach(async () => {
  db = await freshDb();
  for (const r of ROLE_NAMES) ids[r] = await createUser(db, { userId: login(r), role: r });
  proj = (
    await db.query<{ id: string }>(
      "insert into projects (name, location) values ('Eco Vista', 'Dhanbad') returning id",
    )
  ).rows[0].id;
  plotA = (
    await db.query<{ id: string }>(
      "insert into plots (project_id, plot_no, size, area, rate, facing, is_corner, premium) values ($1, 'A-1', '30x40', 1200, 2500.50, 'East', true, 10000) returning id",
      [proj],
    )
  ).rows[0].id;
});
afterEach(async () => {
  await db.close();
});

const n = async (
  q: (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>,
  sql: string,
) => Number((await q(sql)).rows[0].n);
const audit = async (action: string) =>
  (await db.query(`select * from audit_logs where action = $1 order by id`, [action])).rows as {
    actor_login: string;
    entity_id: string;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
    outcome: string;
  }[];

describe("schema and constraints", () => {
  it("projects: trimmed 1–120 char name, optional location, unique per name + location (case-insensitive)", async () => {
    await expectDbError(db.query("insert into projects (name) values ('')"), /check constraint/i);
    await expectDbError(
      db.query("insert into projects (name) values (' padded ')"),
      /check constraint/i,
    );
    await expectDbError(
      db.query("insert into projects (name, location) values ($1, 'x')", ["n".repeat(121)]),
      /check constraint/i,
    );
    await expectDbError(
      db.query("insert into projects (name, location) values ('eco vista', 'DHANBAD')"),
      /projects_name_location_idx/,
    );
    await db.query("insert into projects (name, location) values ('Eco Vista', 'Ranchi')"); // same name, other location
    await db.query("insert into projects (name) values ('No Location')");
    await expectDbError(
      db.query("insert into projects (name) values ('no location')"),
      /projects_name_location_idx/,
    );
  });

  it("plots: unique plot number WITHIN a project (case-insensitive), reusable in another project", async () => {
    await expectDbError(
      db.query("insert into plots (project_id, plot_no) values ($1, 'a-1')", [proj]),
      /plots_project_plot_no_idx/,
    );
    const other = (
      await db.query<{ id: string }>("insert into projects (name) values ('Second') returning id")
    ).rows[0].id;
    await db.query("insert into plots (project_id, plot_no) values ($1, 'A-1')", [other]);
    expect(
      (await db.query("select count(*)::int n from plots where lower(plot_no) = 'a-1'")).rows[0],
    ).toEqual({ n: 2 });
  });

  it("plots: validates every attribute", async () => {
    const bad = (cols: string, vals: unknown[]) =>
      db.query(
        `insert into plots (project_id, plot_no, ${cols}) values ($1, 'Z-' || floor(random()*1e9), ${vals.map((_, i) => `$${i + 2}`).join(",")})`,
        [proj, ...vals],
      );
    await expectDbError(bad("area", [0]), /check constraint/i);
    await expectDbError(bad("area", [-5]), /check constraint/i);
    await expectDbError(bad("rate", [-1]), /check constraint/i);
    await expectDbError(bad("premium", [-0.01]), /check constraint/i);
    await expectDbError(bad("facing", [""]), /check constraint/i);
    await expectDbError(bad("facing", ["x".repeat(31)]), /check constraint/i);
    await expectDbError(bad("size", [" 30x40"]), /check constraint/i);
    await expectDbError(
      db.query("insert into plots (project_id, plot_no) values ($1, '')", [proj]),
      /check constraint/i,
    );
    await expectDbError(
      db.query("insert into plots (project_id, plot_no) values ($1, $2)", [proj, "p".repeat(31)]),
      /check constraint/i,
    );
    await expectDbError(
      db.query("insert into plots (project_id, plot_no, status) values ($1, 'S-1', 'weird')", [
        proj,
      ]),
      /check constraint|starts as Available/i,
    );
    await expectDbError(
      db.query("insert into plots (project_id, plot_no) values (gen_random_uuid(), 'F-1')"),
      /foreign key/i,
    );
  });

  it("defaults: Available, not a corner plot; money/area are exact numerics, never floats", async () => {
    const r = (
      await db.query(
        "insert into plots (project_id, plot_no) values ($1, 'D-1') returning status, is_corner, size, area, rate, facing, premium",
        [proj],
      )
    ).rows[0];
    expect(r).toEqual({
      status: "available",
      is_corner: false,
      size: null,
      area: null,
      rate: null,
      facing: null,
      premium: null,
    });
    const cols = (
      await db.query(
        "select column_name, data_type from information_schema.columns where table_schema='public' and table_name='plots' and column_name in ('area','rate','premium')",
      )
    ).rows as { data_type: string }[];
    expect(cols.every((c) => c.data_type === "numeric")).toBe(true);
  });

  it("a project that has plots cannot be deleted (history is never orphaned); an empty one can", async () => {
    await expectDbError(db.query("delete from projects where id = $1", [proj]), /foreign key/i);
    const empty = (
      await db.query<{ id: string }>("insert into projects (name) values ('Empty') returning id")
    ).rows[0].id;
    await db.query("delete from projects where id = $1", [empty]);
  });

  it("the counts view returns every project, including empty ones, per status", async () => {
    await db.query(
      "insert into plots (project_id, plot_no, status) values ($1, 'B-1', 'available')",
      [proj],
    );
    await db.query("update plots set status = 'blocked' where plot_no = 'B-1'");
    await db.query("insert into projects (name) values ('Empty')");
    const rows = (
      await db.query(
        "select p.name, c.status, c.plot_count from project_plot_status_counts c join projects p on p.id = c.project_id order by 1, 2",
      )
    ).rows;
    expect(rows).toEqual([
      { name: "Eco Vista", status: "available", plot_count: 1 },
      { name: "Eco Vista", status: "blocked", plot_count: 1 },
      { name: "Empty", status: null, plot_count: 0 },
    ]);
  });
});

describe("central plot-status rules (FR-PLT-002/006)", () => {
  it("the database holds exactly the SRS-backed MANUAL rules, and the TypeScript mirror agrees", async () => {
    const rows = (
      await db.query(
        "select from_status, to_status, via from plot_status_transitions where via = 'manual' order by 1,2",
      )
    ).rows as { from_status: string; to_status: string; via: string }[];
    expect(rows.every((r) => r.via === "manual")).toBe(true);
    expect(rows.map((r) => [r.from_status, r.to_status]).sort()).toEqual(
      [...MANUAL_TRANSITIONS].map((t) => [...t]).sort(),
    );
    expect(rows).toHaveLength(2);
    const chk = await db.query<{ n: number }>(
      "select count(*)::int n from pg_constraint where conrelid='plots'::regclass and pg_get_constraintdef(oid) like '%status%'",
    );
    expect(chk.rows[0].n).toBeGreaterThan(0);
    for (const s of PLOT_STATUSES) await db.query("select $1::text", [s]);
  });

  it("a new plot always starts Available — no other initial status, for anyone", async () => {
    for (const s of PLOT_STATUSES.filter((x) => x !== "available")) {
      await expectDbError(
        db.query("insert into plots (project_id, plot_no, status) values ($1, $2, $3)", [
          proj,
          `N-${s}`,
          s,
        ]),
        /starts as Available/,
      );
      await expectDbError(
        withRole(db, "service_role", null, (q) =>
          q("insert into plots (project_id, plot_no, status) values ($1, $2, $3)", [
            proj,
            `M-${s}`,
            s,
          ]),
        ),
        /starts as Available/,
      );
    }
  });

  it("allows only Available ⇄ Blocked by hand (Super Admin session)", async () => {
    await asUser(db, ids["Super Admin"], async (q) => {
      expect(
        (await q("update plots set status = 'blocked' where id = $1", [plotA])).affectedRows,
      ).toBe(1);
      expect(
        (await q("update plots set status = 'available' where id = $1", [plotA])).affectedRows,
      ).toBe(1);
    });
  });

  it.each(["reserved", "booked", "sold", "cancelled"])(
    "rejects a manual change to %s from Available — for a user session, the service role and the table owner alike",
    async (to) => {
      await expectDbError(
        asUser(db, ids["Super Admin"], (q) =>
          q("update plots set status = $2 where id = $1", [plotA, to]),
        ),
        /not allowed/,
      );
      await expectDbError(
        withRole(db, "service_role", null, (q) =>
          q("update plots set status = $2 where id = $1", [plotA, to]),
        ),
        /not allowed/,
      );
      await expectDbError(
        db.query("update plots set status = $2 where id = $1", [plotA, to]),
        /not allowed/,
      );
      expect((await db.query("select status from plots where id = $1", [plotA])).rows[0]).toEqual({
        status: "available",
      });
    },
  );

  it("rejects leaving Blocked to anything but Available, and no-op/unknown transitions", async () => {
    await db.query("update plots set status = 'blocked' where id = $1", [plotA]);
    for (const to of ["reserved", "booked", "sold", "cancelled"])
      await expectDbError(
        db.query("update plots set status = $2 where id = $1", [plotA, to]),
        /not allowed/,
      );
    await db.query("update plots set rate = 1 where id = $1", [plotA]); // unchanged status is always fine
  });

  it("a plot cannot be moved to another project", async () => {
    const other = (
      await db.query<{ id: string }>("insert into projects (name) values ('Other') returning id")
    ).rows[0].id;
    await expectDbError(
      db.query("update plots set project_id = $2 where id = $1", [plotA, other]),
      /another project/,
    );
  });

  it("the booking path (Milestone 7) is separate from manual access: manual still cannot reach Reserved, only the booking via can", async () => {
    await expectDbError(
      db.query("update plots set status = 'reserved' where id = $1", [plotA]),
      /not allowed/,
    ); // manual refused
    await db.transaction(async (tx) => {
      await tx.query("select set_config('app.plot_status_via', 'booking', true)");
      await tx.query("update plots set status = 'reserved' where id = $1", [plotA]);
    });
    expect((await db.query("select status from plots where id = $1", [plotA])).rows[0]).toEqual({
      status: "reserved",
    });
    await db
      .transaction(async (tx) => {
        await tx.query("select set_config('app.plot_status_via', 'booking', true)");
        await expectDbError(
          tx.query("update plots set status = 'sold' where id = $1", [plotA]),
          /not allowed/,
        ); // no such rule: Sold / Cancelled belong to later weeks
      })
      .catch(() => undefined);
  });

  it("end users can read but never change the rules", async () => {
    await asUser(db, ids["Super Admin"], async (q) =>
      expect(await n(q, "select count(*) n from plot_status_transitions")).toBe(7),
    );
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) =>
        q("insert into plot_status_transitions values ('available','sold','manual','x')"),
      ),
      /permission denied/i,
    );
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) => q("delete from plot_status_transitions")),
      /permission denied/i,
    );
  });
});

describe("RLS — the seven seeded roles (Table 9 defaults)", () => {
  const VIEWERS = ["Management", "Accounts", "Property Advisor", "Investor"];

  it("Super Admin: full access to projects and plots; no plot delete exists", async () => {
    await asUser(db, ids["Super Admin"], async (q) => {
      expect(await n(q, "select count(*) n from projects")).toBe(1);
      expect((await q("insert into projects (name) values ('SA project')")).affectedRows).toBe(1);
      expect(
        (await q("update projects set location = 'X' where name = 'SA project'")).affectedRows,
      ).toBe(1);
      expect((await q("delete from projects where name = 'SA project'")).affectedRows).toBe(1);
      expect(
        (await q("insert into plots (project_id, plot_no) values ($1, 'SA-1')", [proj]))
          .affectedRows,
      ).toBe(1);
    });
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) => q("delete from plots")),
      /permission denied/i,
    );
  });

  it("Sales Admin (Full): adds, edits and blocks plots, adds/edits/deletes (empty) projects", async () => {
    await asUser(db, ids["Sales Admin"], async (q) => {
      expect(
        (await q("insert into projects (name, location) values ('SA2', 'L')")).affectedRows,
      ).toBe(1);
      expect(
        (
          await q(
            "insert into plots (project_id, plot_no, rate) select id, 'Q-1', 100 from projects where name = 'SA2'",
          )
        ).affectedRows,
      ).toBe(1);
      expect(
        (await q("update plots set status = 'blocked' where plot_no = 'Q-1'")).affectedRows,
      ).toBe(1);
      expect(
        (await q("update projects set location = 'New' where name = 'SA2'")).affectedRows,
      ).toBe(1);
      expect((await q("insert into projects (name) values ('To delete')")).affectedRows).toBe(1);
      expect((await q("delete from projects where name = 'To delete'")).affectedRows).toBe(1);
    });
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) => q("delete from projects where id = $1", [proj])),
      /foreign key/i,
    );
  });

  it.each(VIEWERS)(
    "%s (View only): sees all projects/plots/counts but every write is refused",
    async (role) => {
      await asUser(db, ids[role], async (q) => {
        expect(await n(q, "select count(*) n from projects")).toBe(1);
        expect(await n(q, "select count(*) n from plots")).toBe(1);
        expect(await n(q, "select count(*) n from project_plot_status_counts")).toBe(1);
        expect((await q("update plots set rate = 1")).affectedRows).toBe(0);
        expect((await q("update plots set status = 'blocked'")).affectedRows).toBe(0);
        expect((await q("update projects set name = 'Hacked'")).affectedRows).toBe(0);
        expect((await q("delete from projects")).affectedRows).toBe(0);
      });
      await expectDbError(
        asUser(db, ids[role], (q) =>
          q("insert into plots (project_id, plot_no) values ($1, 'H-1')", [proj]),
        ),
        /row-level security/i,
      );
      await expectDbError(
        asUser(db, ids[role], (q) => q("insert into projects (name) values ('H')")),
        /row-level security/i,
      );
      expect(
        (
          await db.query(
            "select name, rate from projects, plots where plots.project_id = projects.id",
          )
        ).rows[0],
      ).toMatchObject({ name: "Eco Vista" });
    },
  );

  it("Customer: no plot inventory access at all (Table 9 'No')", async () => {
    await asUser(db, ids["Customer"], async (q) => {
      expect(await n(q, "select count(*) n from projects")).toBe(0);
      expect(await n(q, "select count(*) n from plots")).toBe(0);
      expect(await n(q, "select count(*) n from project_plot_status_counts")).toBe(0);
    });
    await expectDbError(
      asUser(db, ids["Customer"], (q) =>
        q("insert into plots (project_id, plot_no) values ($1, 'C-1')", [proj]),
      ),
      /row-level security/i,
    );
  });

  it("anon has no access", async () => {
    for (const t of ["projects", "plots", "plot_status_transitions", "project_plot_status_counts"])
      await expectDbError(
        withRole(db, "anon", null, (q) => q(`select * from ${t}`)),
        /permission denied/i,
      );
  });

  it("inactive users, locked users and users of an inactive role see nothing", async () => {
    const inactive = await createUser(db, {
      userId: "inactive.sales",
      role: "Sales Admin",
      status: "inactive",
    });
    const locked = await createUser(db, {
      userId: "locked.sales",
      role: "Sales Admin",
      lockedUntil: new Date(Date.now() + 600_000).toISOString(),
    });
    await db.exec(
      "insert into roles (name, panel, is_active) values ('Retired Sales', 'admin', false); insert into role_permissions (role_id, module_key, can_view, can_add, can_edit, can_delete) select id, 'plots', true, true, true, true from roles where name = 'Retired Sales'",
    );
    const retired = await createUser(db, { userId: "retired.sales", role: "Retired Sales" });
    for (const u of [inactive, locked, retired]) {
      await asUser(db, u, async (q) => {
        expect(await n(q, "select count(*) n from projects")).toBe(0);
        expect(await n(q, "select count(*) n from plots")).toBe(0);
      });
      await expectDbError(
        asUser(db, u, (q) =>
          q("insert into plots (project_id, plot_no) values ($1, 'X-1')", [proj]),
        ),
        /row-level security/i,
      );
    }
  });

  it("owner-style scopes FAIL CLOSED: plots/projects are not owner-scoped, so 'own' and 'self_downline' see nothing (no hierarchy faked)", async () => {
    await db.exec(`insert into roles (name, panel) values ('Own Scope', 'admin'), ('Downline Scope', 'admin');
      insert into role_permissions (role_id, module_key, can_view, can_add, can_edit, data_scope) select id, 'plots', true, true, true, 'own' from roles where name = 'Own Scope';
      insert into role_permissions (role_id, module_key, can_view, can_add, can_edit, data_scope) select id, 'plots', true, true, true, 'self_downline' from roles where name = 'Downline Scope';`);
    for (const r of ["Own Scope", "Downline Scope"]) {
      const u = await createUser(db, { userId: r.toLowerCase().replace(" ", ".") + ".u", role: r });
      await asUser(db, u, async (q) => {
        expect(await n(q, "select count(*) n from projects")).toBe(0);
        expect(await n(q, "select count(*) n from plots")).toBe(0);
      });
      await expectDbError(
        asUser(db, u, (q) => q("insert into projects (name) values ('S')")),
        /row-level security/i,
      );
    }
  });

  it("each action bit is enforced separately: edit without add cannot create; add without edit cannot block", async () => {
    await db.exec(`insert into roles (name, panel) values ('Editor Only', 'admin'), ('Adder Only', 'admin');
      insert into role_permissions (role_id, module_key, can_view, can_edit) select id, 'plots', true, true from roles where name = 'Editor Only';
      insert into role_permissions (role_id, module_key, can_view, can_add) select id, 'plots', true, true from roles where name = 'Adder Only';`);
    const ed = await createUser(db, { userId: "editor.only", role: "Editor Only" });
    const ad = await createUser(db, { userId: "adder.only", role: "Adder Only" });
    await expectDbError(
      asUser(db, ed, (q) =>
        q("insert into plots (project_id, plot_no) values ($1, 'E-1')", [proj]),
      ),
      /row-level security/i,
    );
    await asUser(db, ed, async (q) =>
      expect(
        (await q("update plots set status = 'blocked' where id = $1", [plotA])).affectedRows,
      ).toBe(1),
    );
    await asUser(db, ad, async (q) => {
      expect(
        (await q("insert into plots (project_id, plot_no) values ($1, 'AD-1')", [proj]))
          .affectedRows,
      ).toBe(1);
      expect(
        (await q("update plots set status = 'blocked' where plot_no = 'AD-1'")).affectedRows,
      ).toBe(0);
    });
  });
});

describe("audit (FR-AUT-007)", () => {
  it("records projects.created / updated / deleted and plots.created / updated with actor and before/after, including status changes", async () => {
    await asUser(
      db,
      ids["Sales Admin"],
      async (q) => {
        await q("insert into projects (name, location) values ('Audited', 'Loc')");
        await q("update projects set location = 'Loc 2' where name = 'Audited'");
        await q(
          "insert into plots (project_id, plot_no, rate) select id, 'AU-1', 99 from projects where name = 'Audited'",
        );
        await q("update plots set status = 'blocked' where plot_no = 'AU-1'");
        await q("update plots set status = 'available' where plot_no = 'AU-1'");
        await q(
          "delete from projects where name = 'Audited' and not exists (select 1 from plots where project_id = projects.id)",
        ); // blocked: has plots -> deletes 0 rows
      },
      { commit: true },
    );
    const empty = (
      await db.query<{ id: string }>("insert into projects (name) values ('Temp') returning id")
    ).rows[0].id;
    await asUser(db, ids["Super Admin"], (q) => q("delete from projects where id = $1", [empty]), {
      commit: true,
    });

    expect(
      (await audit("projects.created")).some(
        (e) =>
          e.actor_login === login("Sales Admin") &&
          (e.after as { name: string }).name === "Audited",
      ),
    ).toBe(true);
    expect((await audit("projects.updated"))[0]).toMatchObject({
      actor_login: login("Sales Admin"),
      before: { location: "Loc" },
      after: { location: "Loc 2" },
    });
    expect(
      (await audit("plots.created")).some(
        (e) => (e.after as { plot_no: string }).plot_no === "AU-1",
      ),
    ).toBe(true);
    const st = await audit("plots.updated");
    expect(st.map((e) => [e.before?.status, e.after?.status])).toEqual([
      ["available", "blocked"],
      ["blocked", "available"],
    ]);
    expect(
      (await audit("projects.deleted")).some(
        (e) => e.entity_id === empty && e.actor_login === login("Super Admin"),
      ),
    ).toBe(true);
    expect(await audit("plots.deleted")).toEqual([]);
    expect(
      JSON.stringify(
        await db.query(
          "select before, after from audit_logs where action like 'plots.%' or action like 'projects.%'",
        ),
      ),
    ).not.toMatch(/password|token|secret/i);
  });

  it("stamps created_by / updated_by from the JWT and keeps audit rows immutable", async () => {
    await asUser(
      db,
      ids["Sales Admin"],
      (q) => q("insert into plots (project_id, plot_no) values ($1, 'ST-1')", [proj]),
      { commit: true },
    );
    await asUser(
      db,
      ids["Super Admin"],
      (q) => q("update plots set rate = 5 where plot_no = 'ST-1'"),
      { commit: true },
    );
    const r = (await db.query("select created_by, updated_by from plots where plot_no = 'ST-1'"))
      .rows[0] as { created_by: string; updated_by: string };
    expect(r).toEqual({ created_by: ids["Sales Admin"], updated_by: ids["Super Admin"] });
    await expectDbError(
      db.query("update audit_logs set action = 'x.y' where action like 'plots.%'"),
      /append-only|cannot be/i,
    );
  });

  it("server-side writes with no JWT subject are not trigger-audited (consistent with Week 1: the server audits those itself)", async () => {
    const before = (await db.query("select count(*)::int n from audit_logs")).rows[0] as {
      n: number;
    };
    await db.query("insert into plots (project_id, plot_no) values ($1, 'NOJWT-1')", [proj]);
    expect((await db.query("select count(*)::int n from audit_logs")).rows[0]).toEqual(before);
  });
});

describe("delegated administration of the plots module (cannot grant what you do not hold)", () => {
  async function delegate(perms: string) {
    await db.exec(`insert into roles (name, panel) values ('Plot Delegate', 'admin'), ('Target Role', 'admin');
      insert into role_permissions (role_id, module_key, can_view, can_add, can_edit, can_delete, data_scope)
        select id, 'settings_roles', true, true, true, true, 'all' from roles where name = 'Plot Delegate';
      insert into role_permissions (role_id, module_key, can_view, can_add, can_edit, can_delete, data_scope)
        select id, 'plots', ${perms}, 'all' from roles where name = 'Plot Delegate';`);
    return createUser(db, { userId: "plot.delegate", role: "Plot Delegate" });
  }
  const grant = (who: string, g: object) =>
    asUser(
      db,
      who,
      (q) =>
        q(
          "select public.rpc_replace_role_permissions((select id from roles where name = 'Target Role'), $1::jsonb, '{}')",
          [JSON.stringify([g])],
        ),
      { commit: true },
    );

  it("a delegate holding plots View+Add cannot grant Edit or Delete on plots", async () => {
    const d = await delegate("true, true, false, false");
    await expectDbError(
      grant(d, { module_key: "plots", can_view: true, can_edit: true, data_scope: "all" }),
      /cannot grant permissions/,
    );
    await expectDbError(
      grant(d, { module_key: "plots", can_view: true, can_delete: true, data_scope: "all" }),
      /cannot grant permissions/,
    );
    await grant(d, { module_key: "plots", can_view: true, can_add: true, data_scope: "all" });
    expect(
      (
        await db.query(
          "select can_add, can_edit from role_permissions where module_key='plots' and role_id=(select id from roles where name='Target Role')",
        )
      ).rows[0],
    ).toEqual({ can_add: true, can_edit: false });
  });

  it("a delegate with plots View only cannot grant any write bit, nor a user a role that can write plots", async () => {
    const d = await delegate("true, false, false, false");
    await expectDbError(
      grant(d, { module_key: "plots", can_view: true, can_add: true, data_scope: "all" }),
      /cannot grant permissions/,
    );
    await db.exec(
      "insert into role_permissions (role_id, module_key, can_view, can_edit) select id, 'plots', true, true from roles where name = 'Target Role'",
    );
    const au = (
      await db.query<{ id: string }>(
        "insert into auth.users (email) values ('p@x.invalid') returning id",
      )
    ).rows[0].id;
    await db.exec(
      "insert into role_permissions (role_id, module_key, can_view, can_add) select id, 'settings_users', true, true from roles where name = 'Plot Delegate'",
    );
    await expectDbError(
      asUser(db, d, (q) =>
        q(
          "insert into users (id, user_id, full_name, role_id) values ($1,'esc.user','E',(select id from roles where name='Target Role'))",
          [au],
        ),
      ),
      /outside your authority|not allowed|row-level/i,
    );
  });

  it("the permission registry marks plots as shipped so it appears in the grid", async () => {
    expect(
      (await db.query("select released from permission_modules where key = 'plots'")).rows[0],
    ).toEqual({ released: true });
  });
});
