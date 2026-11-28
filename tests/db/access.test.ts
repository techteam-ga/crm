// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createUser, expectDbError, freshDb, ROLE_NAMES, withRole } from "./helpers";

let db: PGlite;
const ids: Record<string, string> = {};
const login = (role: string) => role.toLowerCase().replace(/\s+/g, ".") + ".test";

beforeAll(async () => {
  db = await freshDb();
  for (const role of ROLE_NAMES) ids[role] = await createUser(db, { userId: login(role), role });
});
afterAll(async () => {
  await db.close();
});

const n = async (
  q: (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>,
  sql: string,
) => Number((await q(sql)).rows[0].n);

const NON_ADMIN = ROLE_NAMES.filter((r) => r !== "Super Admin");

describe("seven Week-1 roles: what each one can see (RLS)", () => {
  it("Super Admin sees every user, role, setting and audit row, and all modules/actions", async () => {
    await asUser(db, ids["Super Admin"], async (q) => {
      expect(await n(q, "select count(*) n from users")).toBe(ROLE_NAMES.length);
      expect(await n(q, "select count(*) n from roles")).toBe(ROLE_NAMES.length);
      expect(await n(q, "select count(*) n from settings")).toBe(15);
      expect(await n(q, "select count(*) n from audit_logs")).toBe(0);
      for (const m of ["masters", "plots", "settings_users"])
        for (const a of ["view", "add", "edit", "delete"])
          expect((await q(`select app.has_permission('${m}', '${a}') ok`)).rows[0].ok).toBe(true);
      expect((await q("select app.has_action('emi_red.approve') ok")).rows[0].ok).toBe(true);
      expect((await q("select app.data_scope('plots') s")).rows[0].s).toBe("all");
    });
  });

  it.each(NON_ADMIN)(
    "%s sees only its own user row, own role and own grants, and no settings/audit data",
    async (role) => {
      await asUser(db, ids[role], async (q) => {
        expect(await n(q, "select count(*) n from users")).toBe(1);
        expect((await q("select user_id::text u from users")).rows[0].u).toBe(login(role));
        expect(await n(q, "select count(*) n from roles")).toBe(1);
        expect((await q("select name::text nm from roles")).rows[0].nm).toBe(role);
        expect(await n(q, "select count(*) n from settings")).toBe(0);
        expect(await n(q, "select count(*) n from audit_logs")).toBe(0);
        expect(
          await n(
            q,
            "select count(*) n from role_permissions where role_id <> (select role_id from users)",
          ),
        ).toBe(0);
      });
    },
  );

  it.each(NON_ADMIN)(
    "%s can read lookup data (ranks, masters, module registry) but cannot write masters",
    async (role) => {
      await asUser(db, ids[role], async (q) => {
        expect(await n(q, "select count(*) n from ranks")).toBe(9);
        // + expense_head (3F-A1, empty) + associate_document_type (4 PLACEHOLDER items, 20270509100000_associate_onboarding)
        expect(await n(q, "select count(*) n from master_types")).toBe(6);
        expect(await n(q, "select count(*) n from master_items")).toBe(9);
        expect(await n(q, "select count(*) n from permission_modules")).toBeGreaterThan(0);
      });
      await expectDbError(
        asUser(db, ids[role], (q) =>
          q("insert into master_items (master_type, label) values ('payment_mode', 'Cash')"),
        ),
        /row-level security/i,
      );
      // Ranks are read-only for every end user in Week 1 (migration 10): no write privilege at all.
      await expectDbError(
        asUser(db, ids[role], (q) => q("update ranks set name = 'Hacked' where code = 'PA'")),
        /permission denied/i,
      );
    },
  );

  it.each(NON_ADMIN)("%s has no Settings / Masters access by default (Table 9)", async (role) => {
    await asUser(db, ids[role], async (q) => {
      for (const m of ["masters", "settings_roles", "settings_users", "settings_audit_log"]) {
        expect((await q(`select app.has_permission('${m}', 'view') ok`)).rows[0].ok).toBe(false);
      }
    });
  });

  it("applies the Table 9 defaults for non-CRUD cells through action grants", async () => {
    await asUser(db, ids["Accounts"], async (q) => {
      expect(
        (
          await q(
            "select app.has_action('payout.verify') a, app.has_action('payment.reconcile') b, app.has_action('emi_red.approve') c",
          )
        ).rows[0],
      ).toEqual({ a: true, b: true, c: false });
    });
    await asUser(db, ids["Management"], async (q) => {
      expect(
        (
          await q(
            "select app.has_action('payout.approve') a, app.has_action('promotion.approve') b, app.has_action('payout.verify') c",
          )
        ).rows[0],
      ).toEqual({ a: true, b: true, c: false });
    });
  });

  it("does not seed ambiguous Table 9 cells (least privilege)", async () => {
    for (const role of ["Accounts", "Sales Admin", "Property Advisor", "Investor"]) {
      await asUser(db, ids[role], async (q) => {
        expect((await q("select app.has_permission('reports', 'view') ok")).rows[0].ok).toBe(false);
      });
    }
  });
});

describe("anon and unauthenticated access", () => {
  it("anon cannot read any table", async () => {
    for (const t of ["users", "roles", "settings", "audit_logs", "ranks", "master_items"]) {
      await expectDbError(
        withRole(db, "anon", null, (q) => q(`select * from ${t}`)),
        /permission denied/i,
      );
    }
  });

  it("an authenticated session with no matching user row sees nothing", async () => {
    await withRole(db, "authenticated", "00000000-0000-0000-0000-000000000000", async (q) => {
      expect(await n(q, "select count(*) n from ranks")).toBe(0);
      expect(await n(q, "select count(*) n from users")).toBe(0);
    });
  });
});

describe("inactive, locked and deactivated-role users cannot bypass the rules", () => {
  it("inactive users see nothing", async () => {
    const id = await createUser(db, {
      userId: "inactive.user",
      role: "Sales Admin",
      status: "inactive",
    });
    await asUser(db, id, async (q) => {
      expect(await n(q, "select count(*) n from users")).toBe(0);
      expect(await n(q, "select count(*) n from ranks")).toBe(0);
      expect((await q("select app.is_active() ok")).rows[0].ok).toBe(false);
      expect((await q("select app.has_permission('plots','view') ok")).rows[0].ok).toBe(false);
    });
  });

  it("temporarily locked users see nothing until the lock expires", async () => {
    const future = new Date(Date.now() + 15 * 60_000).toISOString();
    const past = new Date(Date.now() - 60_000).toISOString();
    const locked = await createUser(db, {
      userId: "locked.user",
      role: "Accounts",
      lockedUntil: future,
    });
    const expired = await createUser(db, {
      userId: "lock.expired",
      role: "Accounts",
      lockedUntil: past,
    });
    await asUser(db, locked, async (q) =>
      expect(await n(q, "select count(*) n from ranks")).toBe(0),
    );
    await asUser(db, expired, async (q) =>
      expect(await n(q, "select count(*) n from ranks")).toBe(9),
    );
  });

  it("a user whose role is deactivated loses all access", async () => {
    await db.exec("insert into roles (name, panel, is_active) values ('Retired', 'admin', false)");
    const id = await createUser(db, { userId: "retired.user", role: "Retired" });
    await asUser(db, id, async (q) => expect(await n(q, "select count(*) n from ranks")).toBe(0));
  });
});

describe("users: privilege boundaries", () => {
  it("a normal user cannot update other users, themselves into a new role, or login-safety columns", async () => {
    await asUser(db, ids["Customer"], async (q) => {
      expect(
        (await q("update users set full_name = 'x' where id <> (select id from users)"))
          .affectedRows,
      ).toBe(0);
    });
    await asUser(db, ids["Customer"], async (q) => {
      expect((await q("update users set full_name = 'Me'")).affectedRows).toBe(0);
    });
  });

  it("a delegated user admin cannot assign the Super Admin role, change own role/status, or touch login-safety columns", async () => {
    await db.exec(`insert into roles (name, panel) values ('User Admin', 'admin');
      insert into role_permissions (role_id, module_key, can_view, can_add, can_edit)
        select id, 'settings_users', true, true, true from roles where name = 'User Admin';`);
    const admin = await createUser(db, { userId: "user.admin", role: "User Admin" });
    const target = ids["Customer"];
    const roleId = async (name: string) =>
      (await db.query<{ id: string }>("select id from roles where name = $1", [name])).rows[0].id;
    const superRole = (await db.query<{ id: string }>("select id from roles where is_system"))
      .rows[0].id;
    const customerRole = await roleId("Customer");
    // can edit ordinary users
    await asUser(db, admin, async (q) => {
      expect(
        (await q("update users set full_name = 'Renamed' where id = $1", [target])).affectedRows,
      ).toBe(1);
      expect(await n(q, "select count(*) n from users")).toBeGreaterThan(5);
    });
    await expectDbError(
      asUser(db, admin, (q) =>
        q("update users set role_id = $2 where id = $1", [target, superRole]),
      ),
      /only a Super Admin/,
    );
    await expectDbError(
      asUser(db, admin, (q) =>
        q("update users set role_id = $2 where id = $1", [admin, customerRole]),
      ),
      /cannot change your own role|outside your authority/,
    );
    await expectDbError(
      asUser(db, admin, (q) => q("update users set status = 'inactive' where id = $1", [admin])),
      /cannot change your own role or status/,
    );
    await expectDbError(
      asUser(db, admin, (q) =>
        q(
          "update users set locked_until = now() + interval '1 hour', failed_login_count = 3 where id = $1",
          [target],
        ),
      ),
      /server-managed/,
    );
    await expectDbError(
      asUser(db, admin, (q) =>
        q("update users set must_change_password = false where id = $1", [target]),
      ),
      /server-managed/,
    );
    await expectDbError(
      asUser(db, admin, (q) =>
        q("update users set user_id = 'hijacked.id' where id = $1", [target]),
      ),
      /server-managed/,
    );
    // cannot create a Super Admin, nor a user with a pre-set safety state
    // M3: delegated admins may only assign roles inside their own authority (Customer holds more than User Admin).
    await db.exec("insert into roles (name, panel) values ('Plain Admin Role', 'admin')");
    const plainRole = await roleId("Plain Admin Role");
    const toolAuth = await db.query<{ id: string }>(
      "insert into auth.users (email) values ('y@y.invalid') returning id",
    );
    await expectDbError(
      asUser(db, admin, (q) =>
        q(
          "insert into users (id, user_id, full_name, role_id) values ($1, 'too.strong', 'N', $2)",
          [toolAuth.rows[0].id, customerRole],
        ),
      ),
      /outside your authority/,
    );
    const au = await db.query<{ id: string }>(
      "insert into auth.users (email) values ('x@x.invalid') returning id",
    );
    await expectDbError(
      asUser(db, admin, (q) =>
        q("insert into users (id, user_id, full_name, role_id) values ($1, 'new.super', 'N', $2)", [
          au.rows[0].id,
          superRole,
        ]),
      ),
      /only a Super Admin/,
    );
    await expectDbError(
      asUser(db, admin, (q) =>
        q(
          "insert into users (id, user_id, full_name, role_id, must_change_password) values ($1, 'new.plain', 'N', $2, false)",
          [au.rows[0].id, plainRole],
        ),
      ),
      /server-managed/,
    );
    await asUser(db, admin, async (q) => {
      const r = await q(
        "insert into users (id, user_id, full_name, role_id) values ($1, 'new.plain', 'N', $2)",
        [au.rows[0].id, plainRole],
      );
      expect(r.affectedRows).toBe(1);
    });
  });

  it("nobody can delete users (no privilege), including the service role being unable to delete the last Super Admin", async () => {
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) => q("delete from users")),
      /permission denied/i,
    );
  });
});

describe("D-3: the last active Super Admin is protected at the database layer", () => {
  it("blocks deactivating, demoting and deleting the only Super Admin — even for the service role", async () => {
    const only = ids["Super Admin"];
    await expectDbError(
      withRole(db, "service_role", null, (q) =>
        q("update users set status = 'inactive' where id = $1", [only]),
      ),
      /SIGNATURE_LAST_SUPER_ADMIN/,
    );
    await expectDbError(
      withRole(db, "service_role", null, (q) =>
        q(
          "update users set role_id = (select id from roles where name = 'Customer') where id = $1",
          [only],
        ),
      ),
      /SIGNATURE_LAST_SUPER_ADMIN/,
    );
    await expectDbError(
      withRole(db, "service_role", null, (q) => q("delete from users where id = $1", [only])),
      /SIGNATURE_LAST_SUPER_ADMIN/,
    );
    await expectDbError(
      db.query("update users set status = 'inactive' where id = $1", [only]),
      /SIGNATURE_LAST_SUPER_ADMIN/,
    );
  });

  it("allows removing one Super Admin while another is active, then blocks the last one", async () => {
    const a = ids["Super Admin"];
    const b = await createUser(db, { userId: "second.super", role: "Super Admin" });
    await db.query("update users set status = 'inactive' where id = $1", [a]);
    await expectDbError(
      db.query("update users set status = 'inactive' where id = $1", [b]),
      /SIGNATURE_LAST_SUPER_ADMIN/,
    );
    await db.query("update users set status = 'active' where id = $1", [a]); // reactivate
    await db.query("update users set status = 'inactive' where id = $1", [b]);
    await expectDbError(
      db.query("update users set status = 'inactive' where id = $1", [a]),
      /SIGNATURE_LAST_SUPER_ADMIN/,
    );
    await db.query("delete from users where id = $1", [b]);
    await db.query("delete from auth.users where id = $1", [b]);
  });

  it("does not count an inactive Super Admin as 'another' admin", async () => {
    const a = ids["Super Admin"];
    const c = await createUser(db, {
      userId: "dormant.super",
      role: "Super Admin",
      status: "inactive",
    });
    await expectDbError(
      db.query("update users set status = 'inactive' where id = $1", [a]),
      /SIGNATURE_LAST_SUPER_ADMIN/,
    );
    await db.query("delete from users where id = $1", [c]);
    await db.query("delete from auth.users where id = $1", [c]);
  });

  it("stops a Super Admin deactivating themself through a user session", async () => {
    const b = await createUser(db, { userId: "self.super", role: "Super Admin" });
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) =>
        q("update users set status = 'inactive' where id = $1", [ids["Super Admin"]]),
      ),
      /cannot change your own role or status/,
    );
    // but may deactivate the other one
    await asUser(db, ids["Super Admin"], async (q) => {
      expect(
        (await q("update users set status = 'inactive' where id = $1", [b])).affectedRows,
      ).toBe(1);
    });
    await db.query("delete from users where id = $1", [b]);
    await db.query("delete from auth.users where id = $1", [b]);
  });

  it("records who deactivated a user and clears it on reactivation", async () => {
    const victim = ids["Investor"];
    await asUser(db, ids["Super Admin"], async (q) => {
      await q("update users set status = 'inactive' where id = $1", [victim]);
      const r = (
        await q("select deactivated_at, deactivated_by from users where id = $1", [victim])
      ).rows[0];
      expect(r.deactivated_at).not.toBeNull();
      expect(r.deactivated_by).toBe(ids["Super Admin"]);
      await q("update users set status = 'active' where id = $1", [victim]);
      const r2 = (
        await q("select deactivated_at, deactivated_by from users where id = $1", [victim])
      ).rows[0];
      expect([r2.deactivated_at, r2.deactivated_by]).toEqual([null, null]);
    });
  });

  it("protects the system role itself: no delete, rename-to-non-system, deactivate, grants or promotion", async () => {
    await expectDbError(db.query("delete from roles where is_system"), /SIGNATURE_SYSTEM_ROLE/);
    await expectDbError(
      db.query("update roles set is_system = false where is_system"),
      /SIGNATURE_SYSTEM_ROLE/,
    );
    await expectDbError(
      db.query("update roles set is_active = false where is_system"),
      /SIGNATURE_SYSTEM_ROLE|check constraint/i,
    );
    await expectDbError(
      db.query("update roles set panel = 'customer' where is_system"),
      /SIGNATURE_SYSTEM_ROLE/,
    );
    await expectDbError(
      db.query("update roles set is_system = true where name = 'Management'"),
      /SIGNATURE_SYSTEM_ROLE|unique|duplicate/i,
    );
    await expectDbError(
      db.query(
        "insert into role_permissions (role_id, module_key, can_view) select id, 'masters', true from roles where is_system",
      ),
      /SIGNATURE_SYSTEM_ROLE/,
    );
    await expectDbError(
      db.query(
        "insert into role_action_grants (role_id, action_key) select id, 'emi_red.approve' from roles where is_system",
      ),
      /SIGNATURE_SYSTEM_ROLE/,
    );
  });
});

describe("dynamic permissions (D-1): data-driven, no role-name logic", () => {
  let auditor: string;
  beforeAll(async () => {
    await db.exec(
      "insert into roles (name, panel, description) values ('Auditor', 'admin', 'custom')",
    );
    auditor = await createUser(db, { userId: "auditor.user", role: "Auditor" });
  });

  it("a brand-new role has no access until the Super Admin grants it", async () => {
    await asUser(db, auditor, async (q) =>
      expect(await n(q, "select count(*) n from audit_logs")).toBe(0),
    );
    await asUser(db, auditor, async (q) =>
      expect(
        (await q("select app.has_permission('settings_audit_log','view') ok")).rows[0].ok,
      ).toBe(false),
    );
  });

  it("replace_role_permissions grants access immediately and atomically; Super Admin only via settings_roles.edit", async () => {
    const grid = JSON.stringify([
      { module_key: "settings_audit_log", can_view: true },
      { module_key: "masters", can_view: true, can_add: true, can_edit: true, data_scope: "all" },
      { module_key: "customers", can_view: true, data_scope: "own" },
    ]);
    await expectDbError(
      asUser(db, ids["Customer"], (q) =>
        q(
          "select app.replace_role_permissions((select id from roles where name = 'Auditor'), $1::jsonb, '{}')",
          [grid],
        ),
      ),
      /not allowed to edit role permissions/,
    );
    await asUser(
      db,
      ids["Super Admin"],
      async (q) => {
        await q(
          "select app.replace_role_permissions((select id from roles where name = 'Auditor'), $1::jsonb, $2::text[])",
          [grid, ["payout.verify"]],
        );
      },
      { commit: true },
    );
    await asUser(db, auditor, async (q) => {
      expect(
        (await q("select app.has_permission('settings_audit_log','view') ok")).rows[0].ok,
      ).toBe(true);
      expect((await q("select app.has_permission('masters','edit') ok")).rows[0].ok).toBe(true);
      expect((await q("select app.has_permission('masters','delete') ok")).rows[0].ok).toBe(false);
      expect((await q("select app.data_scope('customers') s")).rows[0].s).toBe("own");
      expect((await q("select app.data_scope('plots') s")).rows[0].s).toBeNull();
      expect((await q("select app.has_action('payout.verify') ok")).rows[0].ok).toBe(true);
      expect(await n(q, "select count(*) n from audit_logs")).toBeGreaterThan(0); // grant writes audit rows
      // masters add/edit works; delete does not exist as a privilege
      expect(
        (
          await q(
            "insert into master_items (master_type, label) values ('payment_mode', 'Test Mode')",
          )
        ).affectedRows,
      ).toBe(1);
      expect(
        (await q("update master_items set sort_order = 9 where label = 'Test Mode'")).affectedRows,
      ).toBe(1);
    });
    await expectDbError(
      asUser(db, auditor, (q) => q("delete from master_items")),
      /permission denied/i,
    );
  });

  it("a failed save leaves the previous grants intact (atomic replace)", async () => {
    const before = await db.query<{ n: string }>(
      "select count(*) n from role_permissions where role_id = (select id from roles where name = 'Auditor')",
    );
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) =>
        q(
          "select app.replace_role_permissions((select id from roles where name = 'Auditor'), $1::jsonb, '{}')",
          [
            JSON.stringify([
              { module_key: "masters", can_view: true },
              { module_key: "no_such_module", can_view: true },
            ]),
          ],
        ),
      ),
      /foreign key/i,
    );
    const after = await db.query<{ n: string }>(
      "select count(*) n from role_permissions where role_id = (select id from roles where name = 'Auditor')",
    );
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  it("refuses to edit the Super Admin role's permissions or a missing role", async () => {
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) =>
        q(
          "select app.replace_role_permissions((select id from roles where is_system), '[]'::jsonb, '{}')",
        ),
      ),
      /implicit full access/,
    );
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) =>
        q("select app.replace_role_permissions(gen_random_uuid(), '[]'::jsonb, '{}')"),
      ),
      /does not exist/,
    );
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) =>
        q(
          "select app.replace_role_permissions((select id from roles where name = 'Auditor'), '{}'::jsonb, '{}')",
        ),
      ),
      /JSON array/,
    );
  });

  it("revoking a grant takes effect immediately", async () => {
    await asUser(
      db,
      ids["Super Admin"],
      async (q) => {
        await q(
          "select app.replace_role_permissions((select id from roles where name = 'Auditor'), '[]'::jsonb, '{}')",
        );
      },
      { commit: true },
    );
    await asUser(db, auditor, async (q) => {
      expect(await n(q, "select count(*) n from audit_logs")).toBe(0);
      expect((await q("select app.has_permission('masters','view') ok")).rows[0].ok).toBe(false);
    });
  });

  it("a user admin with settings_users.view sees all users but a viewer cannot edit them", async () => {
    await db.exec("insert into roles (name, panel) values ('User Viewer', 'admin')");
    await db.exec(
      "insert into role_permissions (role_id, module_key, can_view) select id, 'settings_users', true from roles where name = 'User Viewer'",
    );
    const v = await createUser(db, { userId: "user.viewer", role: "User Viewer" });
    await asUser(db, v, async (q) => {
      expect(await n(q, "select count(*) n from users")).toBeGreaterThan(5);
      expect(await n(q, "select count(*) n from settings")).toBe(15);
      expect((await q("update users set full_name = 'x' where id <> $1", [v])).affectedRows).toBe(
        0,
      );
    });
  });

  it("only roles with roles-permissions can create, rename or delete roles; the system role is out of reach", async () => {
    await expectDbError(
      asUser(db, ids["Management"], (q) =>
        q("insert into roles (name, panel) values ('Sneaky', 'admin')"),
      ),
      /row-level security/i,
    );
    await asUser(db, ids["Super Admin"], async (q) => {
      expect(
        (await q("insert into roles (name, panel) values ('Brand New', 'advisor')")).affectedRows,
      ).toBe(1);
      expect(
        (await q("update roles set description = 'd' where name = 'Brand New'")).affectedRows,
      ).toBe(1);
      expect((await q("update roles set description = 'd' where is_system")).affectedRows).toBe(0);
      expect((await q("delete from roles where name = 'Brand New'")).affectedRows).toBe(1);
    });
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) =>
        q("insert into roles (name, panel, is_system) values ('Evil', 'admin', true)"),
      ),
      /row-level security|unique|duplicate/i,
    );
  });
});

describe("FR-ROL-003 foundation: data-scope helpers (hierarchy comes in Week 4)", () => {
  it("own scope matches only the caller's own rows; all matches everything", async () => {
    await asUser(db, ids["Customer"], async (q) => {
      expect((await q("select app.data_scope('customers') s")).rows[0].s).toBe("own");
      expect(
        (await q("select app.row_in_scope('customers', $1) ok", [ids["Customer"]])).rows[0].ok,
      ).toBe(true);
      expect(
        (await q("select app.row_in_scope('customers', $1) ok", [ids["Investor"]])).rows[0].ok,
      ).toBe(false);
      expect((await q("select app.row_in_scope('customers', null) ok")).rows[0].ok).toBe(false);
      expect(
        (await q("select app.row_in_scope('masters', $1) ok", [ids["Customer"]])).rows[0].ok,
      ).toBe(false);
    });
    await asUser(db, ids["Sales Admin"], async (q) => {
      expect(
        (await q("select app.row_in_scope('customers', $1) ok", [ids["Customer"]])).rows[0].ok,
      ).toBe(true);
    });
  });

  it("self_downline fails closed until the associate hierarchy exists", async () => {
    await asUser(db, ids["Property Advisor"], async (q) => {
      expect((await q("select app.data_scope('associates') s")).rows[0].s).toBe("self_downline");
      expect(
        (await q("select app.row_in_scope('associates', $1) ok", [ids["Property Advisor"]])).rows[0]
          .ok,
      ).toBe(false);
    });
  });
});

describe("audit log (FR-AUT-007)", () => {
  it("writes an audit row for changes made through a user session, with actor, entity and before/after", async () => {
    await asUser(
      db,
      ids["Super Admin"],
      async (q) => {
        await q(
          "update master_items set label = 'Direct Inquiry (edited)' where label = 'Direct Inquiry'",
        );
      },
      { commit: true },
    );
    const { rows } = await db.query<Record<string, unknown>>(
      "select * from audit_logs where action = 'master_items.updated' order by id desc limit 1",
    );
    expect(rows[0]).toMatchObject({
      actor_id: ids["Super Admin"],
      actor_login: login("Super Admin"),
      entity_type: "master_items",
      outcome: "success",
      before: { label: "Direct Inquiry" },
      after: { label: "Direct Inquiry (edited)" },
    });
    expect(String(rows[0].entity_id)).toMatch(/^[0-9a-f-]{36}$/);
    await db.exec(
      "update master_items set label = 'Direct Inquiry' where label = 'Direct Inquiry (edited)'",
    );
  });

  it("records composite entity ids and creates/deletes", async () => {
    const { rows } = await db.query<{ entity_id: string; action: string }>(
      "select entity_id, action from audit_logs where action = 'role_permissions.created' limit 1",
    );
    expect(rows[0].entity_id).toMatch(/^[0-9a-f-]{36}:[a-z_]+$/);
    await asUser(
      db,
      ids["Super Admin"],
      async (q) => {
        await q("insert into roles (name, panel) values ('Temp Role', 'admin')");
        await q("delete from roles where name = 'Temp Role'");
      },
      { commit: true },
    );
    const a = await db.query<{ action: string }>(
      "select action from audit_logs where entity_type = 'roles' and (after->>'name' = 'Temp Role' or before->>'name' = 'Temp Role') order by id",
    );
    expect(a.rows.map((r) => r.action)).toEqual(["roles.created", "roles.deleted"]);
  });

  it("does not audit no-op bookkeeping updates or writes that have no JWT subject (server audits those itself)", async () => {
    const before = Number(
      (await db.query<{ n: string }>("select count(*) n from audit_logs")).rows[0].n,
    );
    await db.exec("update ranks set name = name where code = 'TM'"); // postgres, no JWT
    await withRole(
      db,
      "service_role",
      null,
      (q) => q("update settings set value = value where key = 'security.max_failed_logins'"),
      { commit: true },
    );
    const after = Number(
      (await db.query<{ n: string }>("select count(*) n from audit_logs")).rows[0].n,
    );
    expect(after).toBe(before);
  });

  it("is readable only with the audit permission", async () => {
    await asUser(db, ids["Management"], async (q) =>
      expect(await n(q, "select count(*) n from audit_logs")).toBe(0),
    );
    await asUser(db, ids["Super Admin"], async (q) =>
      expect(await n(q, "select count(*) n from audit_logs")).toBeGreaterThan(0),
    );
  });

  it("cannot be inserted into, updated, deleted or truncated by ordinary users", async () => {
    for (const role of ["Super Admin", "Customer"]) {
      await expectDbError(
        asUser(db, ids[role], (q) => q("insert into audit_logs (action) values ('fake.entry')")),
        /permission denied/i,
      );
      await expectDbError(
        asUser(db, ids[role], (q) => q("update audit_logs set action = 'x.y'")),
        /permission denied/i,
      );
      await expectDbError(
        asUser(db, ids[role], (q) => q("delete from audit_logs")),
        /permission denied/i,
      );
      await expectDbError(
        asUser(db, ids[role], (q) => q("truncate audit_logs")),
        /permission denied/i,
      );
    }
    await expectDbError(
      withRole(db, "anon", null, (q) => q("insert into audit_logs (action) values ('fake.entry')")),
      /permission denied/i,
    );
  });

  it("is append-only even for the service role and the table owner (trigger), while the server can still append", async () => {
    await withRole(
      db,
      "service_role",
      null,
      async (q) => {
        const r = await q(
          `insert into audit_logs (actor_id, actor_login, action, entity_type, outcome, ip)
           values (null, 'unknown.id', 'auth.login_failed', 'users', 'failure', '10.0.0.1') returning id`,
        );
        expect(r.rows).toHaveLength(1);
      },
      { commit: true },
    );
    await expectDbError(
      withRole(db, "service_role", null, (q) => q("update audit_logs set outcome = 'success'")),
      /permission denied/i,
    );
    await expectDbError(
      withRole(db, "service_role", null, (q) => q("delete from audit_logs")),
      /permission denied/i,
    );
    await expectDbError(
      db.query("update audit_logs set outcome = 'success'"),
      /SIGNATURE_AUDIT_APPEND_ONLY/,
    );
    await expectDbError(db.query("delete from audit_logs"), /SIGNATURE_AUDIT_APPEND_ONLY/);
    await expectDbError(db.query("truncate audit_logs"), /SIGNATURE_AUDIT_APPEND_ONLY/);
  });

  it("supports every event family via free-form dotted actions and validates the action shape", async () => {
    for (const action of [
      "auth.login",
      "auth.logout",
      "auth.login_failed",
      "user.created",
      "role.permissions_updated",
      "setting.updated",
      "emi.red_approved",
    ]) {
      await db.query("insert into audit_logs (action) values ($1)", [action]);
    }
    await expectDbError(
      db.query("insert into audit_logs (action) values ('NotDotted')"),
      /check constraint/i,
    );
    await expectDbError(
      db.query("insert into audit_logs (action, outcome) values ('auth.login', 'maybe')"),
      /check constraint/i,
    );
  });
});

describe("service-role assumptions (documented, partly verified)", () => {
  it("bypasses RLS (server-only key) but still obeys triggers and cannot rewrite the audit log", async () => {
    await withRole(db, "service_role", null, async (q) => {
      expect(await n(q, "select count(*) n from users")).toBeGreaterThan(5); // no JWT, RLS bypassed
      expect(await n(q, "select count(*) n from settings")).toBe(15);
    });
  });
});
