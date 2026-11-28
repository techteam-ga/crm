// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asUser, createUser, expectDbError, freshDb, withRole } from "./helpers";

/** FR-SET-008 — masters: RLS, audit, no-delete, empty lists, read-only ranks (PGlite; see supabase/README.md). */
let db: PGlite;
let sa: string;
let editor: string; // masters view+add+edit
let viewer: string; // masters view only
const items = async (type: string) =>
  (
    await db.query(
      "select label, is_active from master_items where master_type = $1 order by sort_order, label",
      [type],
    )
  ).rows as { label: string; is_active: boolean }[];

beforeEach(async () => {
  db = await freshDb();
  sa = await createUser(db, { userId: "root.admin", role: "Super Admin" });
  await db.exec(`insert into roles (name, panel) values ('Masters Editor', 'admin'), ('Masters Viewer', 'admin');
    insert into role_permissions (role_id, module_key, can_view, can_add, can_edit) select id, 'masters', true, true, true from roles where name = 'Masters Editor';
    insert into role_permissions (role_id, module_key, can_view) select id, 'masters', true from roles where name = 'Masters Viewer';`);
  editor = await createUser(db, { userId: "masters.editor", role: "Masters Editor" });
  viewer = await createUser(db, { userId: "masters.viewer", role: "Masters Viewer" });
});
afterEach(async () => {
  await db.close();
});

describe("seeded masters", () => {
  it("exposes the master types; payment modes/types, document types and expense heads are EMPTY; customer sources are the five FR-CRM-005 values", async () => {
    expect(await items("payment_mode")).toEqual([]);
    expect(await items("payment_type")).toEqual([]);
    expect(await items("document_type")).toEqual([]);
    expect(await items("expense_head")).toEqual([]);
    expect((await items("customer_source")).map((i) => i.label)).toEqual([
      "Direct Inquiry",
      "Website",
      "Channel Partner",
      "Reference",
      "Other",
    ]);
  });
  it("seeds all nine ranks with every percentage, target and review period unconfigured (NULL)", async () => {
    const r = (
      await db.query(
        "select code::text c, direct_pct, leadership_pct, review_period_months from ranks order by level",
      )
    ).rows as {
      c: string;
      direct_pct: unknown;
      leadership_pct: unknown;
      review_period_months: unknown;
    }[];
    expect(r.map((x) => x.c)).toEqual(["PA", "SPA", "TM", "AGM", "BM", "RBM", "ZBM", "EBP", "CBP"]);
    expect(
      r.every(
        (x) =>
          x.direct_pct === null && x.leadership_pct === null && x.review_period_months === null,
      ),
    ).toBe(true);
  });
});

describe("creating, editing and (de)activating items", () => {
  it("a Super Admin and a delegated masters editor can add, edit and deactivate; changes are audited with the actor", async () => {
    for (const who of [sa, editor]) {
      await asUser(
        db,
        who,
        async (q) => {
          expect(
            (
              await q(
                "insert into master_items (master_type, label, sort_order) values ('payment_mode', $1, 1)",
                [`Test mode ${who.slice(0, 4)}`],
              )
            ).affectedRows,
          ).toBe(1);
          expect(
            (
              await q(
                "update master_items set label = label || ' (renamed)', sort_order = 5 where label like 'Test mode%'",
              )
            ).affectedRows,
          ).toBeGreaterThan(0);
          expect(
            (await q("update master_items set is_active = false where label like 'Test mode%'"))
              .affectedRows,
          ).toBeGreaterThan(0);
        },
        { commit: true },
      );
    }
    const a = (
      await db.query(
        "select action, actor_login from audit_logs where entity_type = 'master_items' order by id",
      )
    ).rows as { action: string; actor_login: string }[];
    expect(a.map((x) => x.action)).toContain("master_items.created");
    expect(a.map((x) => x.action)).toContain("master_items.updated");
    expect(a.some((x) => x.actor_login === "masters.editor")).toBe(true);
    const row = (
      await db.query(
        "select created_by, updated_by from master_items where label like 'Test mode%' limit 1",
      )
    ).rows[0] as { created_by: string };
    expect([sa, editor]).toContain(row.created_by);
  });

  it("a viewer can read but not create or change items", async () => {
    await asUser(db, viewer, async (q) =>
      // 5 customer sources + 4 associate document types (20270509100000_associate_onboarding)
      expect((await q("select count(*)::int n from master_items")).rows[0].n).toBe(9),
    );
    await expectDbError(
      asUser(db, viewer, (q) =>
        q("insert into master_items (master_type, label) values ('payment_mode', 'X')"),
      ),
      /row-level security/i,
    );
    await asUser(db, viewer, async (q) =>
      expect((await q("update master_items set label = 'Hacked'")).affectedRows).toBe(0),
    );
    expect((await items("customer_source")).map((i) => i.label)).not.toContain("Hacked");
  });

  it("rejects duplicate names within a list case-insensitively, but allows the same name in another list", async () => {
    await expectDbError(
      asUser(db, sa, (q) =>
        q("insert into master_items (master_type, label) values ('customer_source', 'website')"),
      ),
      /unique|duplicate/i,
    );
    await asUser(db, sa, async (q) =>
      expect(
        (
          await q(
            "insert into master_items (master_type, label) values ('payment_mode', 'Website')",
          )
        ).affectedRows,
      ).toBe(1),
    );
  });

  it("rejects unknown lists and blank names", async () => {
    await expectDbError(
      asUser(db, sa, (q) =>
        q("insert into master_items (master_type, label) values ('nope', 'X')"),
      ),
      /foreign key/i,
    );
    await expectDbError(
      asUser(db, sa, (q) =>
        q("insert into master_items (master_type, label) values ('payment_mode', '   ')"),
      ),
      /check constraint/i,
    );
  });

  it("nobody can hard-delete configuration data — deactivate instead (no DELETE privilege)", async () => {
    for (const who of [sa, editor]) {
      await expectDbError(
        asUser(db, who, (q) => q("delete from master_items")),
        /permission denied/i,
      );
      await expectDbError(
        asUser(db, who, (q) => q("delete from master_types")),
        /permission denied/i,
      );
    }
  });

  it("master types themselves cannot be created or renamed by end users", async () => {
    await expectDbError(
      asUser(db, sa, (q) => q("insert into master_types (key, label) values ('fake', 'Fake')")),
      /permission denied/i,
    );
    await expectDbError(
      asUser(db, sa, (q) => q("update master_types set label = 'x'")),
      /permission denied/i,
    );
  });
});

describe("ranks are read-only in Week 1 (migration 10)", () => {
  it("no end user — not even the Super Admin — can insert or update ranks, so no percentage can be fabricated", async () => {
    for (const who of [sa, editor]) {
      await expectDbError(
        asUser(db, who, (q) => q("update ranks set direct_pct = 4 where code = 'PA'")),
        /permission denied/i,
      );
      await expectDbError(
        asUser(db, who, (q) =>
          q("insert into ranks (level, code, name) values (10, 'XX', 'Extra')"),
        ),
        /permission denied/i,
      );
      await expectDbError(
        asUser(db, who, (q) => q("delete from ranks")),
        /permission denied/i,
      );
    }
    expect(
      (await db.query("select count(*)::int n from ranks where direct_pct is not null")).rows[0],
    ).toEqual({ n: 0 });
  });
  it("the server (service role) is still able to maintain ranks when a later week needs it", async () => {
    await withRole(db, "service_role", null, async (q) =>
      expect(
        (await q("update ranks set review_period_months = 6 where code = 'PA'")).affectedRows,
      ).toBe(1),
    );
  });
  it("every signed-in user can still read the ranks", async () => {
    await asUser(db, viewer, async (q) =>
      expect((await q("select count(*)::int n from ranks")).rows[0].n).toBe(9),
    );
  });
});
